/**
 * End of speech to first audio, per voice turn: the spec's latency budget
 * (p50 ≤ 800 ms, p95 ≤ 1.5 s). Kept in memory for /admin/latency.
 */
const samples: { at: number; ms: number }[] = [];
const KEEP = 500;

export function recordLatency(ms: number): void {
  samples.push({ at: Date.now(), ms });
  if (samples.length > KEEP) samples.splice(0, samples.length - KEEP);
}

export function latencySummary(): { count: number; p50: number | null; p95: number | null; last: number[] } {
  const sorted = samples.map((s) => s.ms).sort((a, b) => a - b);
  const pct = (p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]! : null);
  return { count: sorted.length, p50: pct(0.5), p95: pct(0.95), last: samples.slice(-10).map((s) => s.ms) };
}
