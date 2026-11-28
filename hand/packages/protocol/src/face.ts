import type { IgorState } from "./igor.js";

/**
 * Device lifecycle states used by the gateway / firmware.
 * Each maps to an Igor expression — Igor is never painted in a status color;
 * ownership health is a separate rim badge.
 */
export const FaceStates = [
  "idle",
  "listening",
  "thinking",
  "speaking",
  "working",
  "attention",
  "alert",
  "muted",
  "sleeping",
] as const;

export type FaceState = (typeof FaceStates)[number];

export const OwnerStatusAccents = ["good", "degraded", "down", "neutral"] as const;
export type OwnerStatusAccent = (typeof OwnerStatusAccents)[number];

/** Maps aggregate ownership health → badge accent (not Igor stroke color). */
export function accentFromHealth(
  health: "healthy" | "degraded" | "down" | "unknown",
): OwnerStatusAccent {
  switch (health) {
    case "healthy":
      return "good";
    case "degraded":
      return "degraded";
    case "down":
      return "down";
    default:
      return "neutral";
  }
}

/**
 * Device lifecycle → face state.
 * Brand: badge carries status color; Igor carries tone via expression.
 */
export function faceStateToIgor(
  state: FaceState,
  ownerStatus: OwnerStatusAccent = "neutral",
): IgorState {
  switch (state) {
    case "idle":
      if (ownerStatus === "down") return "curious";
      if (ownerStatus === "degraded") return "curious";
      return "ready";
    case "listening":
      return "listening";
    case "thinking":
      return "thinking";
    case "speaking":
      return "talking";
    case "working":
      return "focus";
    case "attention":
      return "reassuring";
    case "alert":
      return "error";
    case "muted":
      return "sleeping";
    case "sleeping":
      return "sleeping";
    default:
      return "ready";
  }
}

/** Ownership aggregate → Igor tone when idle (status pairing from brand guide). */
export function ownershipToIdleIgor(
  health: "healthy" | "degraded" | "down" | "unknown",
): IgorState {
  switch (health) {
    case "healthy":
      return "ready"; // quiet; agree is for explicit pass moments
    case "degraded":
      return "reassuring";
    case "down":
      return "error";
    default:
      return "ready";
  }
}

export interface FaceUpdate {
  state: FaceState;
  /** Optional direct Igor override (gesture / emotion). */
  igor?: IgorState;
  /**
   * Owner-status accent for the rim badge only.
   * Never applied as Igor's stroke color (brand: never in a status color).
   */
  accent?: OwnerStatusAccent | "white" | "blue" | "amber" | "red" | "grey" | "dark";
  progress?: number;
  micLevel?: number;
  say?: string;
}

export const FACE_CROSSFADE_MS = 150;

export function resolveIgor(update: FaceUpdate, ownerStatus: OwnerStatusAccent): IgorState {
  if (update.igor) return update.igor;
  return faceStateToIgor(update.state, ownerStatus);
}
