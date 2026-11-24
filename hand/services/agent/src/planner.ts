import { WAKE_WORD_DISPLAY } from "@hand/brand";
import {
  formatMandateSpoken,
  ownershipSummarySpoken,
  type FaceUpdate,
  type HexiState,
  type Mandate,
  type OwnershipMap,
} from "@hand/protocol";

export interface Plan {
  summary: string;
  reply: string;
  tool?: { name: string; args: Record<string, unknown> };
  face?: FaceUpdate;
  hexi?: HexiState;
  returnHexi?: HexiState;
}

/**
 * Deterministic stub planner until Claude tool-use is wired.
 * Covers the v1 voice intents from the Hexi spec.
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
      hexi: "explaining",
      returnHexi: "ready",
    };
  }

  if (/status|healthy|pipeline|own|skyscanner|booking/.test(t) && /status|healthy|how|is|own/.test(t)) {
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
      returnHexi:
        ownership?.aggregate === "down"
          ? "error"
          : ownership?.aggregate === "degraded"
            ? "reassuring"
            : "agree",
    };
  }

  if (/re-?run|rerun|failures/.test(t)) {
    return {
      summary: "Rerun failures",
      reply: "Re-queuing the last failures now.",
      tool: {
        name: "a3.rerun_failures",
        args: { workflow_id: "wf-booking-price", limit: 50, browser_minutes_estimate: 25 },
      },
      hexi: "focus",
      returnHexi: "agree",
    };
  }

  if (/scaffold|build.*(automation|workflow)|pull.*hotel/.test(t)) {
    return {
      summary: "Scaffold workflow",
      reply: "I opened a draft A3 project and scaffolded the workflow.",
      tool: {
        name: "a3.scaffold_workflow",
        args: { brief: transcript, project_name: "hand-draft" },
      },
      hexi: "explaining",
      returnHexi: "thanks",
    };
  }

  if (/hotel|hotels|stay|accommodation|book.*desk|lunch|hold it|order|kiwi office/.test(t)) {
    if (/book|order|pay/.test(t) && !/hold/.test(t)) {
      return {
        summary: "Commerce book/order (needs confirm)",
        reply: "That spends real money. I will confirm the amount before I proceed.",
        tool: {
          name: "commerce.find_options",
          args: { intent: transcript },
        },
        hexi: "curious",
        returnHexi: "ready",
      };
    }
    return {
      summary: "Hotel / commerce search",
      reply: "Searching options now.",
      tool: {
        name: "hotel.search_hotels",
        args: { near: "Kiwi office", check_in: "2026-12-12", max_gbp: 150 },
      },
      hexi: "focus",
      returnHexi: "happy",
    };
  }

  if (/hello|hi |hey igor|hey eegor|good morning/.test(t)) {
    return {
      summary: "Greeting",
      reply: `Hi ${ctx.name}. Push to talk, or say ${WAKE_WORD_DISPLAY} when wake word is on.`,
      hexi: "wave",
      returnHexi: "ready",
    };
  }

  if (/mute|privacy/.test(t)) {
    return {
      summary: "Privacy reminder",
      reply: "Long-press mutes the mic in hardware. I never keep your audio.",
      hexi: "reassuring",
      returnHexi: "ready",
    };
  }

  return {
    summary: `Chat: ${transcript.slice(0, 80)}`,
    reply: `Got it, ${ctx.name}. I can check what you own, run A3 work, or dogfood a booking. What should I do?`,
    hexi: "listening",
    returnHexi: "ready",
  };
}
