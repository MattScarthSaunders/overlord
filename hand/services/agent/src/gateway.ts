import type {
  FaceUpdate,
  Mandate,
  MemoryNote,
  OwnershipMap,
  PersonPrefs,
  TaskLogEntry,
} from "@hand/protocol";
import { DEFAULT_PREFS } from "@hand/protocol";
import { config } from "./config.js";

export interface PersonCtx {
  person: { id: string; name: string; email: string; role_group?: string; title?: string; team?: string };
  mandate: Mandate | null;
  ownership: OwnershipMap | null;
  tasks: TaskLogEntry[];
  prefs: PersonPrefs;
  memories: MemoryNote[];
  connected: Record<string, boolean>;
  device_online: boolean;
  credentials: Record<string, string>;
}

/** Returns false when the gateway did not take it (offline device, gateway down). */
export async function pushToGateway(body: {
  person_id: string;
  face?: FaceUpdate;
  say?: string;
  turn_id?: string;
  audio?: { visemes: number[]; opus_b64?: string; pcm_b64?: string };
}): Promise<boolean> {
  try {
    const res = await fetch(`${config.gatewayUrl}/v1/internal/push`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok && res.status !== 404) {
      const err = await res.text().catch(() => res.statusText);
      console.warn(`[agent] push ${res.status}: ${err}`);
    }
    return res.ok;
  } catch (err) {
    console.warn("[agent] push failed", err);
    return false;
  }
}

export async function fetchPerson(personId: string): Promise<PersonCtx | null> {
  try {
    const res = await fetch(`${config.gatewayUrl}/v1/internal/person/${personId}`);
    if (!res.ok) return null;
    const json = (await res.json()) as Partial<PersonCtx> & { person: PersonCtx["person"] };
    return {
      person: json.person,
      mandate: json.mandate ?? null,
      ownership: json.ownership ?? null,
      tasks: json.tasks ?? [],
      prefs: { ...DEFAULT_PREFS, ...(json.prefs ?? {}) },
      memories: json.memories ?? [],
      connected: json.connected ?? {},
      device_online: json.device_online ?? false,
      credentials: json.credentials ?? {},
    };
  } catch {
    return null;
  }
}

export async function findPersonByEmail(email: string): Promise<{ id: string; name: string; email: string } | null> {
  try {
    const res = await fetch(`${config.gatewayUrl}/v1/internal/person-by-email/${encodeURIComponent(email)}`);
    return res.ok ? ((await res.json()) as { id: string; name: string; email: string }) : null;
  } catch {
    return null;
  }
}

export async function listPeople(): Promise<{ id: string; name: string; email: string; prefs: PersonPrefs }[]> {
  try {
    const res = await fetch(`${config.gatewayUrl}/v1/internal/people`);
    return res.ok ? ((await res.json()) as { id: string; name: string; email: string; prefs: PersonPrefs }[]) : [];
  } catch {
    return [];
  }
}

export async function setPrefs(personId: string, patch: Partial<PersonPrefs>): Promise<void> {
  await fetch(`${config.gatewayUrl}/v1/internal/person/${personId}/prefs`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(patch),
  }).catch(() => undefined);
}

export async function appendTaskLog(entry: Omit<TaskLogEntry, "id" | "created_at">): Promise<void> {
  await fetch(`${config.gatewayUrl}/v1/internal/task-log`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(entry),
  }).catch(() => undefined);
}
