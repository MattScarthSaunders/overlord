import { WAKE_WORD_DISPLAY } from "@hand/brand";
import {
  formatMandateSpoken,
  ownershipSummarySpoken,
  type FaceUpdate,
  type IgorState,
  type Mandate,
  type OwnershipMap,
} from "@hand/protocol";

export interface Plan {
  summary: string;
  reply: string;
  tool?: { name: string; args: Record<string, unknown> };
  face?: FaceUpdate;
  igor?: IgorState;
  returnIgor?: IgorState;
}

/**
 * Deterministic stub planner until Claude tool-use is wired.
 * Covers the v1 voice intents from the Igor spec.
 */
export function planTurn(
  transcript: string,
  ctx: {
    name: string;
    mandate: unknown;
    ownership: { aggregate: string; resources: unknown[] } | null;
  },
): Plan {
  const t = transcript.toLowerCase();
  const mandate = ctx.mandate as Mandate | null;
  const ownership = ctx.ownership as OwnershipMap | null;

  if (/what can i do|my mandate|permissions|budget/.test(t)) {
    return {
      summary: "Read mandate",
      reply: mandate
        ? formatMandateSpoken(mandate)
        : "I do not have a mandate on file yet.",
      tool: { name: "hand.my_mandate", args: {} },
      igor: "explaining",
      returnIgor: "ready",
    };
  }

  if (/status|healthy|pipeline|own/.test(t) && /status|healthy|how|is|own/.test(t)) {
    return {
      summary: "Ownership status",
      reply: ownership
        ? ownershipSummarySpoken(ownership)
        : "I do not have an ownership map yet.",
      face: ownership?.aggregate === "down"
        ? { state: "alert" }
        : ownership?.aggregate === "degraded"
          ? { state: "attention" }
          : { state: "idle" },
      returnIgor:
        ownership?.aggregate === "down"
          ? "error"
          : ownership?.aggregate === "degraded"
            ? "reassuring"
            : "agree",
    };
  }

  if (/book|order|pay|lunch|hold it/.test(t) && !/hold$/.test(t)) {
    return {
      summary: "Commerce book/order (needs confirm)",
      reply: "That spends real money. I will confirm the amount before I proceed.",
      tool: {
        name: "commerce.find_options",
        args: { intent: transcript },
      },
      igor: "curious",
      returnIgor: "ready",
    };
  }

  if (/hello|hi |hey igor|hey eegor|good morning/.test(t)) {
    return {
      summary: "Greeting",
      reply: `Hi ${ctx.name}. Push to talk, or say ${WAKE_WORD_DISPLAY} when wake word is on.`,
      igor: "wave",
      returnIgor: "ready",
    };
  }

  if (/mute|privacy/.test(t)) {
    return {
      summary: "Privacy reminder",
      reply: "Long-press mutes the mic in hardware. I never keep your audio.",
      igor: "reassuring",
      returnIgor: "ready",
    };
  }

  return {
    summary: `Chat: ${transcript.slice(0, 80)}`,
    reply: `Got it, ${ctx.name}. I can check what you own, look things up, or help with a booking. What should I do?`,
    igor: "listening",
    returnIgor: "ready",
  };
}
