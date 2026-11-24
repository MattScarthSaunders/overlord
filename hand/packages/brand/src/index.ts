/** UBIO brand tokens from the standalone brand guide (Oct 2026). */

export const colors = {
  ink: "#1A1816",
  inkSoft: "#5C574E",
  inkMuted: "#A69F92",
  parchment: "#F7F4EF",
  parchmentDeep: "#F0ECE4",
  line: "#D8D3CB",
  lineSoft: "#E8E4DD",
  white: "#FFFFFF",
  neutral: "#F6F6F4",
  cool: "#F7F7FA",

  indigo500: "#4F46E5",
  indigo600: "#4F46E5", // text indigo — guide uses 600 label with #4F46E5 in places; keep 500 as brand
  indigo400: "#6366F1",
  indigoTint: "#EEF0FE",

  coral: "#D9573A",
  coralDark: "#F0896F",

  statusPass: "#15803D",
  statusPassBg: "#DCFCE7",
  statusDrift: "#B45309",
  statusDriftBg: "#FEF3C7",
  statusFail: "#DC2626",
  statusFailBg: "#FEE2E2",
  statusRun: "#4F46E5",
  statusRunBg: "#EEF0FE",

  darkBg: "#17140F",
  darkInk: "#F0ECE4",
  sky: "#7DD3FC",
} as const;

export const fonts = {
  sans: "'Source Sans 3', 'Source Sans Pro', ui-sans-serif, system-ui, sans-serif",
  mono: "'Source Code Pro', ui-monospace, monospace",
} as const;

/** Desk agent name — spoken as ee-gore. */
export const AGENT_NAME = "Igor";
/** Wake word — on-device via ESP-SR MultiNet when enabled. */
export const WAKE_WORD = "hey igor";
export const WAKE_WORD_DISPLAY = "Hey Igor";

/**
 * Avatar rules (brand guide §08):
 * - One color only; follows surrounding text (ink / indigo / coral / light-on-dark).
 * - Never painted in a status color — badge carries status, the face carries tone.
 * - No fills, circles or gradients behind the face.
 * - Talking mouth is expressive, not phoneme-accurate.
 * - After one-shot gestures, return to ready.
 */
export const hexiRules = {
  neverStatusColor: true,
  noBackgroundFill: true,
  mouthIsExpressiveNotLipSync: true,
  returnToReadyAfterGesture: true,
  oneAnimatedPerView: true,
} as const;
