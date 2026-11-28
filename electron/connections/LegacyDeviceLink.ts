import { randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import { BinaryType, hashTurnId, packAudioOut, type FaceUpdate, type GatewayToDeviceEvent } from '@hand/protocol';
import type { PairedDevice } from '../personality/PersonalityStore.js';
import type { ConnectionServer } from './ConnectionServer.js';
import { OverlordBusyError, type DeviceLink, type OverlordState } from './OverlordBridge.js';
import { Speaker } from './Speaker.js';
import { transcribe } from './Voice.js';

/** One minute of speech: a held button past this isn't a question. */
const maxListenBytes = 16000 * 2 * 60;

/**
 * A device on the original device protocol (ws /device), kept so firmware
 * written for it keeps working unchanged: push-to-talk PCM audio, animated
 * face states, captions and speech. New devices should use the generic
 * protocol (GenericLink, ws /connect). See docs/connections.md.
 */
export class LegacyDeviceLink implements DeviceLink {
    readonly kind = 'device';
    readonly spoken = true;
    name = 'Device';
    private device: PairedDevice | null = null;
    private listening: { turnId: string; chunks: Buffer[]; bytes: number } | null = null;
    /** The request being answered, for cancels and audio frames. */
    private turnId: string | null = null;
    private readonly speaker: Speaker;
    private closed = false;
    private cancelPairing: (() => void) | null = null;
    private readonly pcm: boolean;

    constructor(
        private readonly server: ConnectionServer,
        private readonly ws: WebSocket,
        url: URL,
        address: string,
    ) {
        const firmwareId = url.searchParams.get('device_id') ?? url.searchParams.get('deviceId');
        const pathKey = decodeURIComponent(url.pathname.split('/')[2] ?? '');
        this.pcm = url.searchParams.get('audio') === 'pcm16';
        let sentence = 0;
        this.speaker = new Speaker(
            () => (this.pcm ? server.voiceKey() : null),
            {
                caption: (text) => this.send({ type: 'say', text, ...(this.turnId ? { turn_id: this.turnId } : {}) }),
                audio: (pcm, n) => {
                    sentence = n;
                    this.sendBinary(packAudioOut({
                        turnIdHash: hashTurnId(`${this.turnId ?? 'say'}:${sentence}`),
                        visemes: new Uint8Array(0),
                        opus: pcm,
                        pcm16: true,
                    }));
                },
            },
            // His voice has finished: settle the face (unless he's still at it).
            () => this.state(this.server.bridge.state),
        );
        ws.on('message', (data, isBinary) => {
            if (isBinary) {
                this.onBinary(data as Buffer);
            } else {
                void this.onEvent(data.toString());
            }
        });
        ws.on('close', () => this.onClose());
        ws.on('error', () => this.onClose());
        if (!firmwareId) {
            ws.close(4001, 'device_id required');
            return;
        }
        void this.begin(firmwareId, pathKey, address);
    }

    close(reason: string) {
        if (this.ws.readyState === this.ws.OPEN) {
            this.ws.close(4000, reason);
        }
    }

    // ── From the bridge ──────────────────────────────────────────────────

    state(state: OverlordState) {
        if (!this.device || this.listening) {
            return;
        }
        if (state === 'idle') {
            // Not while he's still speaking: the mouth would stop mid-reply.
            if (!this.speaker.speaking) {
                this.face({ state: 'idle', igor: 'ready' });
            }
        } else {
            this.face({ state: state === 'talking' ? 'speaking' : 'thinking' });
        }
    }

    replyDelta(_turnId: string, text: string) {
        this.speaker.write(text);
    }

    replyDone() {
        this.speaker.flush();
    }

    action(_turnId: string, text: string) {
        this.face({ state: 'working', say: text });
    }

    failed(turnId: string, message: string) {
        this.face({ state: 'alert' });
        this.send({ type: 'say', text: shorten(message), turn_id: turnId });
    }

    // ── Setup ────────────────────────────────────────────────────────────

    private async begin(firmwareId: string, pathKey: string, address: string) {
        this.device = (pathKey && this.server.byKey(pathKey)) || this.server.byFirmwareId(firmwareId);
        if (!this.device) {
            const pairing = this.server.requestPairing(
                { name: 'Device', kind: 'device', address, firmwareId },
                (code, expiresIn) => this.send({
                    type: 'pair_code',
                    code,
                    display: code,
                    expires_in: expiresIn,
                    claim_url: '',
                }),
            );
            this.cancelPairing = pairing.cancel;
            const paired = await pairing.done;
            this.cancelPairing = null;
            if (this.closed) {
                return;
            }
            if (!paired) {
                this.send({ type: 'error', code: 'unbound', message: 'The connection wasn\'t approved.' });
                this.close('denied');
                return;
            }
            this.device = paired.device;
            this.send({ type: 'paired', device_key: paired.key, person_name: 'master' });
        }
        this.name = this.device.name;
        this.send({
            type: 'session',
            token: randomUUID(),
            person_name: 'master',
            expires_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
        });
        this.server.setOnline(this.device, this, true);
        this.face({ state: 'idle', igor: 'wave', say: 'The Overlord hears you.' });
        console.log(`[connections] device ${firmwareId} connected${this.pcm ? ' (pcm16)' : ' (no PCM audio: captions only)'}`);
    }

    private onClose() {
        if (this.closed) {
            return;
        }
        this.closed = true;
        this.cancelPairing?.();
        this.speaker.cancel();
        if (this.device) {
            // A dropped connection doesn't cancel its request: he finishes it
            // (the bridge stops sending to this link once it's offline).
            this.server.setOnline(this.device, this, false);
        }
    }

    // ── From the device ──────────────────────────────────────────────────

    private onBinary(frame: Buffer) {
        if (frame[0] === BinaryType.PING) {
            this.sendBinary(Buffer.from([BinaryType.PONG]));
            return;
        }
        const listen = this.listening;
        if (!this.pcm || frame[0] !== BinaryType.AUDIO_IN || !listen || listen.bytes >= maxListenBytes) {
            return;
        }
        const pcm = Buffer.from(frame.subarray(1));
        listen.chunks.push(pcm);
        listen.bytes += pcm.length;
    }

    private async onEvent(raw: string) {
        if (!this.device) {
            return;
        }
        let event: { type?: string; turn_id?: string; muted?: boolean; action?: string };
        try {
            event = JSON.parse(raw) as typeof event;
        } catch {
            return;
        }
        switch (event.type) {
            case 'heartbeat':
                this.server.seen(this.device);
                break;
            case 'mute':
                this.face({ state: event.muted ? 'muted' : 'idle' });
                break;
            case 'listen_start':
                // A new question replaces one still being answered.
                this.speaker.cancel();
                this.server.bridge.cancel(this);
                this.listening = { turnId: event.turn_id ?? randomUUID(), chunks: [], bytes: 0 };
                this.face({ state: 'listening', accent: 'white', micLevel: 0.2 });
                break;
            case 'listen_end':
                await this.heard();
                break;
            case 'button':
                if (event.action === 'long' && this.listening) {
                    // The device dropped its open listen without sending it.
                    this.listening = null;
                    this.face({ state: 'idle', igor: 'ready' });
                } else if (event.action === 'press' && !this.listening) {
                    // Barge-in: stop talking, and drop a request still being worked on.
                    this.speaker.cancel();
                    if (this.turnId) {
                        this.send({ type: 'cancel', turn_id: this.turnId });
                        this.server.bridge.cancel(this);
                    }
                }
                break;
            default:
                break;
        }
    }

    private async heard() {
        const listen = this.listening;
        this.listening = null;
        if (!listen) {
            return;
        }
        this.face({ state: 'thinking' });
        const key = this.pcm ? this.server.voiceKey() : null;
        if (!key) {
            this.face({ state: 'idle', igor: 'ready' });
            this.send({ type: 'say', text: 'Voice is not set up in the app yet.', turn_id: listen.turnId });
            return;
        }
        let text = '';
        try {
            text = await transcribe(Buffer.concat(listen.chunks), key);
        } catch (caught) {
            console.warn('[connections] transcription failed:', caught instanceof Error ? caught.message : caught);
            this.face({ state: 'idle', igor: 'ready' });
            this.send({ type: 'say', text: 'I could not make that out. Try again.', turn_id: listen.turnId });
            return;
        }
        this.send({ type: 'heard', turn_id: listen.turnId, text });
        if (!text) {
            this.face({ state: 'idle', igor: 'confused', say: 'I didn\'t catch that.' });
            return;
        }
        this.turnId = listen.turnId;
        try {
            await this.server.bridge.ask(this, text, listen.turnId);
        } catch (caught) {
            if (caught instanceof OverlordBusyError) {
                this.speaker.say('Hang on, I\'m busy with something else.');
                this.speaker.flush();
            }
        } finally {
            if (this.turnId === listen.turnId) {
                this.turnId = null;
            }
        }
    }

    private face(face: FaceUpdate) {
        this.send({ type: 'face', face });
    }

    private send(event: GatewayToDeviceEvent) {
        if (this.ws.readyState === this.ws.OPEN) {
            this.ws.send(JSON.stringify(event));
        }
    }

    private sendBinary(frame: Uint8Array) {
        if (this.ws.readyState === this.ws.OPEN) {
            this.ws.send(frame);
        }
    }
}

function shorten(message: string): string {
    const first = message.split(/(?<=[.!?])\s/)[0] ?? message;
    return first.length > 120 ? `${first.slice(0, 117)}…` : first;
}
