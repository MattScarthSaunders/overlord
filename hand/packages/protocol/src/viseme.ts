/**
 * 8-shape viseme set mapped from phonemes server-side.
 * One viseme per 40 ms frame.
 */
export const Visemes = {
  CLOSED: 0,
  SLIGHT: 1,
  OPEN: 2,
  WIDE: 3,
  ROUND: 4,
  NARROW: 5,
  TEETH: 6,
  REST: 7,
} as const;

export type VisemeId = (typeof Visemes)[keyof typeof Visemes];

export const VISEME_FRAME_MS = 40;

/** Rough phoneme → viseme map for stub TTS. */
const PHONEME_MAP: Record<string, VisemeId> = {
  silence: Visemes.CLOSED,
  pause: Visemes.REST,
  p: Visemes.CLOSED,
  b: Visemes.CLOSED,
  m: Visemes.CLOSED,
  f: Visemes.TEETH,
  v: Visemes.TEETH,
  th: Visemes.TEETH,
  t: Visemes.NARROW,
  d: Visemes.NARROW,
  n: Visemes.NARROW,
  s: Visemes.NARROW,
  z: Visemes.NARROW,
  k: Visemes.OPEN,
  g: Visemes.OPEN,
  ah: Visemes.OPEN,
  aa: Visemes.WIDE,
  ae: Visemes.WIDE,
  eh: Visemes.SLIGHT,
  ih: Visemes.SLIGHT,
  iy: Visemes.NARROW,
  oh: Visemes.ROUND,
  ow: Visemes.ROUND,
  uh: Visemes.ROUND,
  uw: Visemes.ROUND,
  er: Visemes.SLIGHT,
};

export function phonemeToViseme(phoneme: string): VisemeId {
  const key = phoneme.toLowerCase().replace(/[^a-z]/g, "");
  return PHONEME_MAP[key] ?? Visemes.SLIGHT;
}

/**
 * Build a simple viseme track from text length for the stub TTS path
 * (until ElevenLabs/Azure phoneme timestamps are wired).
 */
export function synthesizeVisemesFromText(
  text: string,
  durationMs: number,
): Uint8Array {
  const frames = Math.max(1, Math.ceil(durationMs / VISEME_FRAME_MS));
  const out = new Uint8Array(frames);
  const words = text.toLowerCase().replace(/[^a-z\s]/g, "").split(/\s+/).filter(Boolean);
  for (let i = 0; i < frames; i++) {
    const t = i / frames;
    const wordIdx = Math.min(words.length - 1, Math.floor(t * words.length));
    const word = words[wordIdx] ?? "";
    // Alternate openness based on vowels in the current word
    const vowels = (word.match(/[aeiou]/g) ?? []).length;
    if (vowels === 0) {
      out[i] = Visemes.CLOSED;
    } else if (vowels === 1) {
      out[i] = i % 3 === 0 ? Visemes.OPEN : Visemes.SLIGHT;
    } else {
      out[i] = [Visemes.OPEN, Visemes.WIDE, Visemes.ROUND, Visemes.SLIGHT][i % 4]!;
    }
  }
  // Close at the end
  if (frames > 2) {
    out[frames - 1] = Visemes.REST;
    out[frames - 2] = Visemes.CLOSED;
  }
  return out;
}

/** Mouth aperture 0–1 for a viseme (used by renderer / RMS fallback). */
export function visemeAperture(id: VisemeId): number {
  switch (id) {
    case Visemes.CLOSED:
      return 0;
    case Visemes.REST:
      return 0.05;
    case Visemes.SLIGHT:
      return 0.25;
    case Visemes.NARROW:
      return 0.35;
    case Visemes.TEETH:
      return 0.4;
    case Visemes.ROUND:
      return 0.55;
    case Visemes.OPEN:
      return 0.75;
    case Visemes.WIDE:
      return 1;
    default:
      return 0.2;
  }
}
