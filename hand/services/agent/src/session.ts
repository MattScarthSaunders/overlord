import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import type { ChatMessage } from "./llm.js";
import { appendTurn, newSession, type Session } from "./session-core.js";

export type { Session } from "./session-core.js";

export const SESSION_IDLE_MS = Number(process.env.HAND_SESSION_IDLE_MS ?? 30 * 60_000);

const sessions = new Map<string, Session>();
function sessionsPath(): string {
  return process.env.HAND_SESSIONS_PATH
    ?? join(homedir(), ".hand", "data", "sessions.json");
}
let loaded = false;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function load(): void {
  if (loaded) return;
  loaded = true;
  const path = sessionsPath();
  try {
    if (!existsSync(path)) return;
    const all = JSON.parse(readFileSync(path, "utf8")) as Session[];
    for (const s of all) sessions.set(s.person_id, { ...s, loaded: s.loaded ?? [] });
  } catch (err) {
    console.warn(`[agent] could not read ${path}`, err);
  }
}

function save(): void {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const path = sessionsPath();
    try {
      mkdirSync(dirname(path), { recursive: true });
      const now = Date.now();
      const live = [...sessions.values()].filter((s) => now - s.updated_at < SESSION_IDLE_MS);
      writeFileSync(`${path}.tmp`, JSON.stringify(live), { encoding: "utf8", mode: 0o600 });
      renameSync(`${path}.tmp`, path);
    } catch (err) {
      console.warn("[agent] session save failed", err);
    }
  }, 300);
}

/** The person's conversation, or a fresh one if the last went quiet. */
export function getSession(personId: string, now = Date.now()): Session {
  load();
  const s = sessions.get(personId);
  if (s && now - s.updated_at < SESSION_IDLE_MS) return s;
  const fresh = newSession(personId, now);
  sessions.set(personId, fresh);
  return fresh;
}

export function resetSession(personId: string): void {
  load();
  sessions.delete(personId);
  save();
}

/** Store a finished turn's messages and trim to the last MAX_TURNS user turns. */
export function commitTurn(session: Session, messages: ChatMessage[], now = Date.now()): void {
  appendTurn(session, messages, now);
  sessions.set(session.person_id, session);
  save();
}

export function touch(session: Session, now = Date.now()): void {
  session.updated_at = now;
  sessions.set(session.person_id, session);
  save();
}
