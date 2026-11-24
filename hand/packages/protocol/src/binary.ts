/** Binary frame type tags (device ↔ gateway). */
export const BinaryType = {
  /** Opus audio from device mic → gateway */
  AUDIO_IN: 0x01,
  /** Opus audio + viseme track gateway → device */
  AUDIO_OUT: 0x02,
  /** Keepalive ping */
  PING: 0x03,
  /** Pong reply */
  PONG: 0x04,
} as const;

export type BinaryTypeId = (typeof BinaryType)[keyof typeof BinaryType];

/** AUDIO_OUT flag bits (frame[1]). */
export const AudioFlag = {
  VISEMES: 0x01,
  /** Payload is raw PCM, signed 16-bit little-endian, mono, 16 kHz — not Opus. */
  PCM16: 0x02,
} as const;

/** Sample rate of PCM16 audio in both directions. */
export const PCM_SAMPLE_RATE = 16000;

/**
 * AUDIO_OUT payload layout:
 *   [2 bytes type = 0x02]
 *   [4 bytes turn_id length-prefixed utf8? — no: fixed]
 * Spec: 2-byte type tag, then payload.
 * Viseme track: 2-byte header, then one byte per 40 ms frame,
 * delivered in the same binary message as the Opus chunk.
 *
 * Practical layout we use:
 *   [0]     type (0x02)
 *   [1]     flags (bit0 = has_visemes, bit1 = PCM16 payload)
 *   [2..3]  turn_id hash (uint16) — client matches active turn
 *   [4..5]  viseme_count (uint16, little-endian)
 *   [6..]   viseme bytes (count)
 *   [..]    Opus payload
 */
export function packAudioOut(opts: {
  turnIdHash: number;
  visemes: Uint8Array;
  opus: Uint8Array;
  pcm16?: boolean;
}): Uint8Array {
  const flags =
    (opts.visemes.length > 0 ? AudioFlag.VISEMES : 0) | (opts.pcm16 ? AudioFlag.PCM16 : 0);
  // Full frame: type(1) + flags(1) + turn(2) + count(2) + visemes + payload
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

export function unpackAudioOut(frame: Uint8Array): {
  turnIdHash: number;
  visemes: Uint8Array;
  opus: Uint8Array;
} | null {
  if (frame.length < 6 || frame[0] !== BinaryType.AUDIO_OUT) return null;
  const turnIdHash = frame[2]! | (frame[3]! << 8);
  const count = frame[4]! | (frame[5]! << 8);
  if (frame.length < 6 + count) return null;
  const visemes = frame.slice(6, 6 + count);
  const opus = frame.slice(6 + count);
  return { turnIdHash, visemes, opus };
}

export function packAudioIn(opus: Uint8Array): Uint8Array {
  const frame = new Uint8Array(1 + opus.length);
  frame[0] = BinaryType.AUDIO_IN;
  frame.set(opus, 1);
  return frame;
}

export function unpackAudioIn(frame: Uint8Array): Uint8Array | null {
  if (frame.length < 1 || frame[0] !== BinaryType.AUDIO_IN) return null;
  return frame.slice(1);
}

/** Simple FNV-1a style hash of turn_id string → uint16 for binary frames. */
export function hashTurnId(turnId: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < turnId.length; i++) {
    h ^= turnId.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h & 0xffff;
}
