/**
 * Canonical Igor avatar states from brand guide v1.0 (24 states).
 * The desk face speaks Igor; the device lifecycle maps onto these.
 */
export const IgorStates = [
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

export type IgorState = (typeof IgorStates)[number];

export const IGOR_GESTURES = [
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

export type IgorGesture = (typeof IGOR_GESTURES)[number];

export function isIgorState(value: string): value is IgorState {
  return (IgorStates as readonly string[]).includes(value);
}

export function isIgorGesture(value: string): value is IgorGesture {
  return (IGOR_GESTURES as readonly string[]).includes(value);
}
