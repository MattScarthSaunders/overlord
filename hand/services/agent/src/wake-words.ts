/**
 * Did a wake-word turn start with the wake word? The model makes this call on
 * ordinary turns (instructions.md, "Wake word"). This check covers the one
 * place the model never sees: a yes or no to a waiting confirmation, which is
 * decided by fixed words before the model runs. An overheard "yes" must not
 * confirm anything.
 *
 * Loose on purpose: speech-to-text spells "Igor" many ways (Eegor, Egor, Eager,
 * Igore…), and people put "hey", "hi" or "ok" first.
 */

const LEAD = "(?:hey|hi|hiya|hello|ok|okay|oi|yo|ah|um|uh|er|so|right)";
/* eagle/egle: Whisper often hears "Igor" that way after the on-device wake. */
const WAKE = "(?:(?:ee?|i)gor(?:e|a|ah)?|eager|ego|eagle|egle)";
const STARTS = new RegExp(`^(?:${LEAD} )?${WAKE}\\b`);

function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^a-z' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function startsWithWake(text: string): boolean {
  return STARTS.test(normalise(text));
}

/** "Igor, yes please" → "yes please". Unchanged when it does not start with the wake word. */
export function stripWake(text: string): string {
  const t = normalise(text);
  const m = STARTS.exec(t);
  return m ? t.slice(m[0].length).trim() : text;
}
