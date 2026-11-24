import type { Channel } from "@hand/protocol";
import type { ChatMessage } from "./llm.js";

/**
 * One running conversation per person, shared by the puck and Slack, so a follow-up
 * ("and the one before?") or an answer to a question ("yes") lands in context.
 * It ends after a quiet spell; the task log carries anything older.
 */
export interface Session {
  person_id: string;
  /** User, assistant and tool messages. System prompt and per-turn context are rebuilt each turn. */
  history: ChatMessage[];
  updated_at: number;
  /** An action waiting for the person's yes. The id never reaches the model. */
  pending?: {
    id: string;
    tool: string;
    summary: string;
    expires_at: number;
    channel: Channel;
  };
  /** Deferred tools hand.find_tools has surfaced in this conversation. */
  loaded: string[];
}

/** User turns kept. */
const MAX_TURNS = 12;
/** Older tool results are cut to this; the current turn's are kept whole. */
const OLD_TOOL_CHARS = 1500;

export function newSession(personId: string, now = Date.now()): Session {
  return { person_id: personId, history: [], updated_at: now, loaded: [] };
}

/** Add a finished turn's messages and trim to the last MAX_TURNS user turns. No I/O. */
export function appendTurn(session: Session, messages: ChatMessage[], now = Date.now()): void {
  for (const m of session.history) {
    if (m.role === "tool" && m.content && m.content.length > OLD_TOOL_CHARS) {
      m.content = `${m.content.slice(0, OLD_TOOL_CHARS)}…(trimmed)`;
    }
  }
  session.history.push(...messages);
  const userIdx = session.history.flatMap((m, i) => (m.role === "user" ? [i] : []));
  if (userIdx.length > MAX_TURNS) session.history = session.history.slice(userIdx[userIdx.length - MAX_TURNS]);
  session.updated_at = now;
}
