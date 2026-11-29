/**
 * The wire format of the original desk-device protocol (ws://<host>:7801/device),
 * as LegacyDeviceLink speaks it. Byte layouts and field names are fixed by the
 * devices' firmware: change one here and those devices stop understanding the
 * app. See docs/connections.md.
 */

/** Binary frame type tags (first byte). */
export const BinaryType = {
    /** Audio from the device's mic. */
    AUDIO_IN: 0x01,
    /** Speech for the device to play, with a mouth-shape track. */
    AUDIO_OUT: 0x02,
    PING: 0x03,
    PONG: 0x04,
} as const;

/** AUDIO_OUT flag bits (second byte). */
const AudioFlag = {
    VISEMES: 0x01,
    /** Payload is raw PCM, signed 16-bit little-endian, mono, 16 kHz (not Opus). */
    PCM16: 0x02,
} as const;

/**
 * An AUDIO_OUT frame:
 *   [0]     type (0x02)
 *   [1]     flags (bit0 = has mouth shapes, bit1 = PCM16 payload)
 *   [2..3]  turn id hash (uint16, little-endian): the device matches its turn
 *   [4..5]  mouth-shape count (uint16, little-endian)
 *   [6..]   mouth shapes, one byte per 40 ms
 *   [..]    audio
 */
export function packAudioOut(opts: { turnIdHash: number; visemes: Uint8Array; opus: Uint8Array; pcm16?: boolean }): Uint8Array {
    const flags = (opts.visemes.length > 0 ? AudioFlag.VISEMES : 0) | (opts.pcm16 ? AudioFlag.PCM16 : 0);
    const frame = new Uint8Array(6 + opts.visemes.length + opts.opus.length);
    frame[0] = BinaryType.AUDIO_OUT;
    frame[1] = flags;
    frame[2] = opts.turnIdHash & 0xff;
    frame[3] = (opts.turnIdHash >> 8) & 0xff;
    frame[4] = opts.visemes.length & 0xff;
    frame[5] = (opts.visemes.length >> 8) & 0xff;
    frame.set(opts.visemes, 6);
    frame.set(opts.opus, 6 + opts.visemes.length);
    return frame;
}

/** FNV-1a hash of a turn id, cut to a uint16, for binary frames. */
export function hashTurnId(turnId: string): number {
    let h = 0x811c9dc5;
    for (let i = 0; i < turnId.length; i++) {
        h ^= turnId.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return h & 0xffff;
}

/** What the device is doing: it picks a face to match. */
export type FaceState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'working' | 'attention' | 'alert' | 'muted' | 'sleeping';

/** Expressions and gestures the device can draw (names fixed by the firmware). */
export type Expression =
    | 'ready' | 'listening' | 'thinking' | 'talking' | 'explaining' | 'waiting' | 'focus' | 'error' | 'sleeping' | 'asleep'
    | 'wink' | 'point-left' | 'point-right' | 'point-up' | 'agree' | 'disagree' | 'wave' | 'thanks' | 'sunglasses'
    | 'happy' | 'sad' | 'celebrate' | 'confused' | 'surprised' | 'reassuring' | 'curious';

export interface FaceUpdate {
    state: FaceState;
    /** A particular expression, over the state's own (the firmware calls this field `igor`). */
    igor?: Expression;
    /** The colour of the rim round the face. */
    accent?: 'good' | 'degraded' | 'down' | 'neutral' | 'white' | 'blue' | 'amber' | 'red' | 'grey' | 'dark';
    progress?: number;
    micLevel?: number;
    say?: string;
}

/** App to device JSON messages. */
export type AppToDeviceEvent =
    | { type: 'face'; face: FaceUpdate }
    | { type: 'say'; text: string; turn_id?: string }
    | { type: 'error'; code: string; message: string }
    | { type: 'session'; token: string; person_name: string; expires_at: string }
    | { type: 'cancel'; turn_id: string }
    /** What speech-to-text heard on a voice turn. */
    | { type: 'heard'; turn_id: string; text: string }
    /** A device that connected without a key: show this code until it's allowed in the app. */
    | { type: 'pair_code'; code: string; display: string; expires_in: number; claim_url: string }
    /** Allowed: the device saves device_key into its URL (…/device/<key>) and reconnects. */
    | { type: 'paired'; device_key: string; person_name: string };
