import type { HexiState } from "./hexi.js";

/**
 * Device lifecycle states used by the gateway / firmware.
 * Each maps to a Hexi expression — Hexi is never painted in a status color;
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

/** Maps aggregate ownership health → badge accent (not Hexi stroke color). */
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
 * Brand: badge carries status color; Hexi carries tone via expression.
 */
export function faceStateToHexi(
  state: FaceState,
  ownerStatus: OwnerStatusAccent = "neutral",
): HexiState {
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

/** Ownership aggregate → Hexi tone when idle (A3 status pairing from brand guide). */
export function ownershipToIdleHexi(
  health: "healthy" | "degraded" | "down" | "unknown",
): HexiState {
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
  /** Optional direct Hexi override (gesture / emotion). */
  hexi?: HexiState;
  /**
   * Owner-status accent for the rim badge only.
   * Never applied as Hexi's stroke color (brand: never in a status color).
   */
  accent?: OwnerStatusAccent | "white" | "blue" | "amber" | "red" | "grey" | "dark";
  progress?: number;
  micLevel?: number;
  say?: string;
}

export const FACE_CROSSFADE_MS = 150;

export function resolveHexi(update: FaceUpdate, ownerStatus: OwnerStatusAccent): HexiState {
  if (update.hexi) return update.hexi;
  return faceStateToHexi(update.state, ownerStatus);
}
