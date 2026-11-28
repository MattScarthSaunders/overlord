import { randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import type { PairedDevice } from '../personality/PersonalityStore.js';
import type { ConnectionServer } from './ConnectionServer.js';
import { OverlordBusyError, type DeviceLink, type OverlordState } from './OverlordBridge.js';
import { Speaker } from './Speaker.js';
import { transcribe } from './Voice.js';

/** Binary frames: one type byte, then 16 kHz mono 16-bit PCM. */
const audioIn = 0x01;
const audioOut = 0x02;
/** One minute of speech: a held button past this isn't a question. */
const maxListenBytes = 16000 * 2 * 60;

type Capabilities = { text: boolean; voiceIn: boolean; voiceOut: boolean };

type Hello = {
    type: 'hello';
    name?: string;
    kind?: string;
    key?: string;
    capabilities?: { text?: boolean; voice_in?: boolean; voice_out?: boolean };
};

/**
 * A device on the generic protocol (ws /connect): anything that can say hello
 * and send text or audio. See docs/connections.md.
 */
export class GenericLink implements DeviceLink {
    name = 'Device';
    kind = 'device';
    private device: PairedDevice | null = null;
    private caps: Capabilities = { text: true, voiceIn: false, voiceOut: false };
    private listening: { id: string; chunks: Buffer[]; bytes: number } | null = null;
    private speaker: Speaker | null = null;
    private closed = false;
    private cancelPairing: (() => void) | null = null;

    constructor(
        private readonly server: ConnectionServer,
        private readonly ws: WebSocket,
        url: URL,
        private readonly address: string,
        authorization?: string,
    ) {
        const presetKey = url.searchParams.get('key')
            ?? /^Bearer\s+(.+)$/i.exec(authorization ?? '')?.[1]?.trim()
            ?? null;
        const helloTimer = setTimeout(() => this.close('no hello'), 10_000);
        ws.once('message', (data, isBinary) => {
            clearTimeout(helloTimer);
            const hello = isBinary ? null : parse<Hello>(data.toString());
            if (hello?.type !== 'hello') {
                this.error('hello_required', 'Send {"type":"hello", ...} first.');
                this.close('no hello');
                return;
            }
            void this.begin(hello, hello.key ?? presetKey);
        });
        ws.on('close', () => this.onClose());
        ws.on('error', () => this.onClose());
    }

    get spoken(): boolean {
        return this.caps.voiceOut || (this.caps.voiceIn && !this.caps.text);
    }

    close(reason: string) {
        if (this.ws.readyState === this.ws.OPEN) {
            this.ws.close(4000, reason);
        }
    }

    // ── From the bridge ──────────────────────────────────────────────────

    state(state: OverlordState) {
        // While his voice is still playing he's talking, whatever the bridge says.
        this.send({ type: 'state', state: state === 'idle' && this.speaker?.speaking ? 'talking' : state });
    }

    replyDelta(turnId: string, text: string) {
        this.send({ type: 'reply', id: turnId, delta: text });
        this.speaker?.write(text);
    }

    replyDone(turnId: string, text: string) {
        this.send({ type: 'reply_done', id: turnId, text });
        this.speaker?.flush();
    }

    action(turnId: string, text: string) {
        this.send({ type: 'action', id: turnId, text });
    }

    failed(turnId: string, message: string) {
        this.error('failed', message, turnId);
    }

    // ── Setup ────────────────────────────────────────────────────────────

    private async begin(hello: Hello, key: string | null) {
        this.name = String(hello.name ?? 'Device').slice(0, 60);
        this.kind = String(hello.kind ?? 'device').slice(0, 30);
        this.caps = {
            text: hello.capabilities?.text !== false,
            voiceIn: hello.capabilities?.voice_in === true,
            voiceOut: hello.capabilities?.voice_out === true,
        };
        if (key) {
            this.device = this.server.byKey(key);
            if (!this.device) {
                this.error('unknown_key', 'That key isn\'t paired with this app (it may have been removed).');
                this.close('unknown key');
                return;
            }
        } else {
            const pairing = this.server.requestPairing(
                { name: this.name, kind: this.kind, address: this.address },
                (code, expiresIn) => this.send({ type: 'pairing', code, expires_in: expiresIn }),
            );
            this.cancelPairing = pairing.cancel;
            const paired = await pairing.done;
            this.cancelPairing = null;
            if (this.closed) {
                return;
            }
            if (!paired) {
                this.error('denied', 'Not allowed: the request was denied, timed out, or this app isn\'t accepting new devices.');
                this.close('denied');
                return;
            }
            this.device = paired.device;
            // Keep it: next time, send it in hello (or as ?key=).
            this.send({ type: 'paired', device_id: paired.device.id, key: paired.key });
        }
        this.name = this.device.name;
        if (this.caps.voiceOut) {
            this.speaker = new Speaker(
                () => this.server.voiceKey(),
                {
                    caption: (text) => this.send({ type: 'say', text }),
                    audio: (pcm) => this.sendBinary(Buffer.concat([Buffer.from([audioOut]), pcm])),
                },
                () => this.state(this.server.bridge.state),
            );
        }
        this.ws.on('message', (data, isBinary) => {
            if (isBinary) {
                this.onAudio(data as Buffer);
            } else {
                void this.onMessage(data.toString());
            }
        });
        this.send({
            type: 'welcome',
            device_id: this.device.id,
            name: this.device.name,
            overlord: { name: 'The Overlord', state: this.server.bridge.state },
            voice: Boolean(this.server.voiceKey()),
        });
        this.server.setOnline(this.device, this, true);
    }

    private onClose() {
        if (this.closed) {
            return;
        }
        this.closed = true;
        this.cancelPairing?.();
        this.speaker?.cancel();
        if (this.device) {
            // A dropped connection doesn't cancel its request: he finishes it
            // (the bridge stops sending to this link once it's offline).
            this.server.setOnline(this.device, this, false);
        }
    }

    // ── From the device ──────────────────────────────────────────────────

    private async onMessage(raw: string) {
        const event = parse<{ type?: string; id?: string; text?: string }>(raw);
        switch (event?.type) {
            case 'message':
                if (typeof event.text === 'string' && event.text.trim()) {
                    await this.ask(event.text, event.id ?? randomUUID());
                }
                break;
            case 'listen_start':
                this.speaker?.cancel();
                this.listening = { id: event.id ?? randomUUID(), chunks: [], bytes: 0 };
                this.send({ type: 'state', state: 'listening' });
                break;
            case 'listen_end':
                await this.heard();
                break;
            case 'cancel':
                this.speaker?.cancel();
                this.server.bridge.cancel(this);
                break;
            case 'ping':
                this.send({ type: 'pong' });
                break;
            default:
                this.error('unknown_type', `Unknown message type: ${String(event?.type)}`);
        }
    }

    private onAudio(frame: Buffer) {
        const listen = this.listening;
        if (!listen || frame[0] !== audioIn || listen.bytes >= maxListenBytes) {
            return;
        }
        const pcm = frame.subarray(1);
        listen.chunks.push(Buffer.from(pcm));
        listen.bytes += pcm.length;
    }

    private async heard() {
        const listen = this.listening;
        this.listening = null;
        if (!listen) {
            return;
        }
        const key = this.server.voiceKey();
        if (!key) {
            this.error('no_voice', 'Speech isn\'t set up: add an OpenAI key in Settings → Connections.', listen.id);
            this.state(this.server.bridge.state);
            return;
        }
        let text = '';
        try {
            text = await transcribe(Buffer.concat(listen.chunks), key);
        } catch (caught) {
            this.error('transcription_failed', caught instanceof Error ? caught.message : String(caught), listen.id);
        }
        this.send({ type: 'heard', id: listen.id, text });
        if (text) {
            await this.ask(text, listen.id);
        } else {
            this.state(this.server.bridge.state);
        }
    }

    private async ask(text: string, turnId: string) {
        try {
            await this.server.bridge.ask(this, text, turnId);
        } catch (caught) {
            // A failure the bridge already reported; only "busy" is still news.
            if (caught instanceof OverlordBusyError) {
                this.error('busy', caught.message, turnId);
            }
        }
    }

    private error(code: string, message: string, id?: string) {
        this.send({ type: 'error', code, message, ...(id ? { id } : {}) });
    }

    private send(event: Record<string, unknown>) {
        if (this.ws.readyState === this.ws.OPEN) {
            this.ws.send(JSON.stringify(event));
        }
    }

    private sendBinary(frame: Buffer) {
        if (this.ws.readyState === this.ws.OPEN) {
            this.ws.send(frame);
        }
    }
}

function parse<T>(raw: string): T | null {
    try {
        const value = JSON.parse(raw) as unknown;
        return value && typeof value === 'object' ? value as T : null;
    } catch {
        return null;
    }
}
