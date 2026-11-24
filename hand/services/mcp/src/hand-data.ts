import {
  DEFAULT_PREFS,
  type Mandate,
  type MemoryNote,
  type OwnershipMap,
  type Person,
  type PersonPrefs,
  type TaskLogEntry,
} from "@hand/protocol";
import { config } from "./config.js";

/**
 * What the tool layer needs to know about, and change for, a person. The Node
 * service asks the gateway over HTTP; the Worker answers from its Directory object.
 */
export interface PersonView {
  person: Person | null;
  mandate: Mandate | null;
  prefs: PersonPrefs;
  ownership: OwnershipMap | null;
  memories: MemoryNote[];
}

export interface HandData {
  person(personId: string): Promise<PersonView>;
  /** Newest first. */
  tasks(personId: string, since: string, limit: number): Promise<TaskLogEntry[]>;
  addMemory(personId: string, text: string): Promise<MemoryNote | null>;
  forgetMemory(personId: string, match: string): Promise<MemoryNote[]>;
  setPrefs(personId: string, patch: Partial<PersonPrefs>): Promise<{ ok: true; prefs: PersonPrefs } | { ok: false; error: string }>;
  recordUsage(personId: string, browserMinutes: number): Promise<void>;
}

const EMPTY: PersonView = { person: null, mandate: null, prefs: DEFAULT_PREFS, ownership: null, memories: [] };

async function gateway<T>(path: string, init?: { method: string; body: unknown }): Promise<{ ok: boolean; json: T | null }> {
  try {
    const res = await fetch(`${config.gatewayUrl}${path}`, {
      method: init?.method ?? "GET",
      headers: init ? { "content-type": "application/json" } : undefined,
      body: init ? JSON.stringify(init.body) : undefined,
    });
    return { ok: res.ok, json: (await res.json().catch(() => null)) as T | null };
  } catch {
    return { ok: false, json: null };
  }
}

const httpData: HandData = {
  async person(personId) {
    const r = await gateway<Partial<PersonView>>(`/v1/internal/person/${personId}`);
    if (!r.ok || !r.json) return EMPTY;
    const j = r.json;
    return {
      person: j.person ?? null,
      mandate: j.mandate ?? null,
      prefs: { ...DEFAULT_PREFS, ...(j.prefs ?? {}) },
      ownership: j.ownership ?? null,
      memories: j.memories ?? [],
    };
  },
  async tasks(personId, since, limit) {
    const r = await gateway<{ tasks: TaskLogEntry[] }>(`/v1/internal/person/${personId}/tasks?limit=${limit}&since=${encodeURIComponent(since)}`);
    return r.json?.tasks ?? [];
  },
  async addMemory(personId, text) {
    const r = await gateway<MemoryNote>(`/v1/internal/person/${personId}/memory`, { method: "POST", body: { text } });
    return r.ok ? r.json : null;
  },
  async forgetMemory(personId, match) {
    const r = await gateway<{ forgotten: MemoryNote[] }>(`/v1/internal/person/${personId}/memory`, { method: "DELETE", body: { match } });
    return r.json?.forgotten ?? [];
  },
  async setPrefs(personId, patch) {
    const r = await gateway<PersonPrefs & { error?: string }>(`/v1/internal/person/${personId}/prefs`, { method: "PATCH", body: patch });
    return r.ok && r.json ? { ok: true, prefs: r.json } : { ok: false, error: r.json?.error ?? "I couldn't change that." };
  },
  async recordUsage(personId, browserMinutes) {
    await gateway(`/v1/internal/person/${personId}/usage`, { method: "POST", body: { a3_browser_minutes: browserMinutes } });
  },
};

let data: HandData = httpData;

export function setHandData(d: HandData): void {
  data = d;
}

export function handData(): HandData {
  return data;
}
