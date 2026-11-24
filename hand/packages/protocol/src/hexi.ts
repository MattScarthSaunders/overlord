/**
 * Canonical Hexi avatar states from UBIO brand guide v1.0 (24 states).
 * The desk face speaks Hexi; the device lifecycle maps onto these.
 */
export const HexiStates = [
  // Conversation
  "ready",
  "listening",
  "thinking",
  "talking",
  "explaining",
  "waiting",
  "focus",
  "error",
  "sleeping",
  "asleep",
  // Gestures
  "wink",
  "point-left",
  "point-right",
  "point-up",
  "agree",
  "disagree",
  "wave",
  "thanks",
  "sunglasses",
  // Emotions
  "happy",
  "sad",
  "celebrate",
  "confused",
  "surprised",
  "reassuring",
  "curious",
] as const;

export type HexiState = (typeof HexiStates)[number];

export const HEXI_GESTURES = [
  "wink",
  "point-left",
  "point-right",
  "point-up",
  "agree",
  "disagree",
  "wave",
  "thanks",
  "sunglasses",
  "celebrate",
  "happy",
  "surprised",
] as const;

export type HexiGesture = (typeof HEXI_GESTURES)[number];

export function isHexiState(value: string): value is HexiState {
  return (HexiStates as readonly string[]).includes(value);
}

export function isHexiGesture(value: string): value is HexiGesture {
  return (HEXI_GESTURES as readonly string[]).includes(value);
}
