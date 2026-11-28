/**
 * "What time is it?" is never the clock — Igor puts on pink shades and says
 * it's go time. Matched before the model so the line and face stay fixed.
 */

function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^a-z' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const GO_TIME = /\bwhat time is it\b/;

export function isGoTime(text: string): boolean {
  return GO_TIME.test(normalise(text));
}

export const GO_TIME_LINE = "It's go time.";
