/** Stub TTS: estimate duration and return a tiny PCM marker (sim plays browser speech optionally). */
export function stubTts(text: string): { durationMs: number; pcm_b64: string } {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const durationMs = Math.max(600, Math.min(8000, words * 320));
  const pcm_b64 = Buffer.from(`SIM_TTS:${text.slice(0, 64)}`).toString("base64");
  return { durationMs, pcm_b64 };
}
