import { RoleGroups, type RoleGroup } from "./mandate.js";

export interface Person {
  id: string;
  email: string;
  name: string;
  /** Unset ("Unassigned") until an admin picks one; people who sign in first start without. */
  role_group?: RoleGroup;
  slack_user_id?: string;
  /** Job title / team, for context ("Engineer, Smart Feed"). */
  title?: string;
  team?: string;
  created_at: string;
  offboarded_at?: string;
}

/** A name for someone signing in for the first time: Google's, else the email's local part. */
export function nameFromIdentity(name: string | undefined, email: string): string {
  const n = (name ?? "").trim();
  if (n) return n.slice(0, 80);
  const local = email.split("@")[0] ?? email;
  return local.replace(/[._-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).trim() || email;
}

/** What an admin may change on a person. role_group null or "" unassigns. */
export type PersonPatch = { name?: string; role_group?: RoleGroup | null };

export function parsePersonPatch(body: unknown): { ok: true; patch: PersonPatch } | { ok: false; error: string } {
  const b = (body ?? {}) as { name?: unknown; role_group?: unknown };
  const patch: PersonPatch = {};
  if (b.name !== undefined) {
    if (typeof b.name !== "string" || !b.name.trim()) return { ok: false, error: "name must be a non-empty string" };
    patch.name = b.name.trim().slice(0, 80);
  }
  if (b.role_group !== undefined) {
    if (b.role_group === null || b.role_group === "") patch.role_group = null;
    else if (typeof b.role_group === "string" && (RoleGroups as readonly string[]).includes(b.role_group)) patch.role_group = b.role_group as RoleGroup;
    else return { ok: false, error: `role_group must be one of ${RoleGroups.join(", ")}, or null` };
  }
  if (patch.name === undefined && patch.role_group === undefined) return { ok: false, error: "name or role_group required" };
  return { ok: true, patch };
}

/** Settings a person changes by asking Hexi. */
export interface PersonPrefs {
  /** IANA zone, e.g. Europe/London. */
  timezone: string;
  /** Morning brief as a Slack DM on working days. */
  brief_dm: boolean;
  /** Local time for the brief, HH:MM. */
  brief_time: string;
  /** Local date (YYYY-MM-DD) the last brief went out. */
  brief_last_sent?: string;
}

export const DEFAULT_PREFS: PersonPrefs = {
  timezone: "Europe/London",
  brief_dm: false,
  brief_time: "08:30",
};

/** Something the person asked Hexi to remember. Private to them. */
export interface MemoryNote {
  id: string;
  text: string;
  created_at: string;
}

export interface Device {
  id: string;
  /** Ed25519 public key (hex or base64) registered at flash time */
  public_key: string;
  person_id?: string;
  firmware_version: string;
  last_heartbeat_at?: string;
  last_rssi?: number;
  last_free_heap?: number;
  last_uptime_s?: number;
  provisioned: boolean;
  created_at: string;
}

export interface TaskLogEntry {
  id: string;
  person_id: string;
  turn_id: string;
  summary: string;
  tool?: string;
  /** Every tool the turn called, in order. */
  tools?: string[];
  /** What Hexi answered, trimmed. */
  reply?: string;
  /** "device" or "slack". */
  channel?: string;
  /** Stage timings for the turn, ms. */
  timing?: Record<string, number>;
  trace_ref?: string;
  recipe?: Recipe;
  created_at: string;
  shared_with?: string[];
}

export interface Recipe {
  id: string;
  title: string;
  /** Exported A3 workflow fragment (opaque JSON for v1 stub) */
  workflow_fragment: unknown;
  /** Conversation that produced it (owner-visible) */
  conversation_excerpt: string;
  created_at: string;
}

export interface TurnRecord {
  id: string;
  person_id: string;
  device_id: string;
  transcript?: string;
  started_at: string;
  ended_at?: string;
  latency_first_audio_ms?: number;
}
