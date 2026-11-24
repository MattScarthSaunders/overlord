import {
  createMandate,
  DEFAULT_PREFS,
  mergeOwnershipMaps,
  type Device,
  type MemoryNote,
  type PersonPrefs,
  type Mandate,
  type OwnershipMap,
  type OwnedResource,
  type Person,
  type Recipe,
  type PersonPatch,
  type RoleGroup,
  type TaskLogEntry,
} from "@hand/protocol";
import { randomUUID } from "node:crypto";
import { loadVaultFile, saveVaultFile, vaultPath } from "./vault-persist.js";
import { loadStoreFile, saveStoreFile, type StoreFile } from "./store-persist.js";

/** Task log entries kept across restarts. Older ones roll off. */
const TASK_LOG_MAX = 5000;
/** Memories per person. The prompt carries all of them, so keep it modest. */
const MEMORY_MAX = 40;

/** In-memory stand-in for Postgres + Redis until K8s deploy. */
export class MemoryStore {
  people = new Map<string, Person>();
  devices = new Map<string, Device>();
  mandates = new Map<string, Mandate>();
  ownership = new Map<string, OwnershipMap>();
  taskLog: TaskLogEntry[] = [];
  recipes = new Map<string, Recipe>();
  /** person_id → session token */
  sessions = new Map<string, { token: string; device_id: string; expires_at: number }>();
  /** device_id → live face cache */
  faceCache = new Map<string, unknown>();
  /** encrypted-at-rest vault stub: person_id → service → credential */
  vault = new Map<string, Record<string, string>>();
  /** pending spoken confirmations */
  pendingConfirm = new Map<
    string,
    { turn_id: string; tool: string; args: unknown; expires_at: number }
  >();
  prefs = new Map<string, PersonPrefs>();
  memories = new Map<string, MemoryNote[]>();

  private persistPath: string | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Keep people, devices, mandates, ownership, the task log, prefs and memories on
   * disk so a restart loses nothing. Secrets stay in the vault file, never here.
   */
  enablePersistence(path?: string): string {
    const loaded = loadStoreFile(path);
    this.persistPath = loaded.path;
    const f = loaded.data;
    if (f) {
      for (const p of f.people ?? []) this.people.set(p.id, p);
      for (const d of f.devices ?? []) this.devices.set(d.id, d);
      for (const m of f.mandates ?? []) this.mandates.set(m.person_id, m);
      for (const o of f.ownership ?? []) this.ownership.set(o.person_id, o);
      this.taskLog = f.taskLog ?? [];
      for (const [id, pr] of Object.entries(f.prefs ?? {})) this.prefs.set(id, { ...DEFAULT_PREFS, ...pr });
      for (const [id, notes] of Object.entries(f.memories ?? {})) this.memories.set(id, notes);
      for (const p of this.people.values()) {
        if (!p.offboarded_at) this.vault.set(p.id, { ...(loadVaultFile()[p.email] ?? {}) });
      }
      console.log(`[store] loaded ${this.people.size} people, ${this.taskLog.length} tasks from ${loaded.path}`);
    }
    return loaded.path;
  }

  /** Write soon; bursts of changes become one write. */
  changed(): void {
    if (!this.persistPath || this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.flush();
    }, 250);
  }

  flush(): void {
    if (!this.persistPath) return;
    const file: StoreFile = {
      version: 1,
      people: [...this.people.values()],
      devices: [...this.devices.values()],
      mandates: [...this.mandates.values()],
      ownership: [...this.ownership.values()],
      taskLog: this.taskLog.slice(-TASK_LOG_MAX),
      prefs: Object.fromEntries(this.prefs),
      memories: Object.fromEntries(this.memories),
    };
    saveStoreFile(this.persistPath, file);
  }

  prefsFor(personId: string): PersonPrefs {
    return { ...DEFAULT_PREFS, ...(this.prefs.get(personId) ?? {}) };
  }

  setPrefs(personId: string, patch: Partial<PersonPrefs>): PersonPrefs {
    const next = { ...this.prefsFor(personId), ...patch };
    this.prefs.set(personId, next);
    this.changed();
    return next;
  }

  memoriesFor(personId: string): MemoryNote[] {
    return this.memories.get(personId) ?? [];
  }

  addMemory(personId: string, text: string): MemoryNote {
    const note: MemoryNote = { id: randomUUID().slice(0, 8), text: text.trim(), created_at: new Date().toISOString() };
    const notes = [...this.memoriesFor(personId), note].slice(-MEMORY_MAX);
    this.memories.set(personId, notes);
    this.changed();
    return note;
  }

  /** Remove by id, or every note containing the text. Returns what went. */
  forgetMemory(personId: string, idOrText: string): MemoryNote[] {
    const needle = idOrText.trim().toLowerCase();
    const notes = this.memoriesFor(personId);
    const gone = notes.filter((n) => n.id === idOrText || (needle.length > 2 && n.text.toLowerCase().includes(needle)));
    this.memories.set(personId, notes.filter((n) => !gone.includes(n)));
    if (gone.length) this.changed();
    return gone;
  }

  onboard(opts: {
    email: string;
    name: string;
    role_group?: RoleGroup;
    device_id?: string;
  }): { person: Person; mandate: Mandate; device?: Device } {
    const id = randomUUID();
    const person: Person = {
      id,
      email: opts.email.toLowerCase(),
      name: opts.name,
      ...(opts.role_group ? { role_group: opts.role_group } : {}),
      created_at: new Date().toISOString(),
    };
    this.people.set(id, person);
    const mandate = createMandate(id, opts.role_group);
    this.mandates.set(id, mandate);
    // Interim: A3 + Hotel Universe tokens are pasted by the person at hand.ubio.dev.
    // Auto-issue APIs do not exist yet on those products. Rehydrate from disk if present.
    const saved = loadVaultFile()[person.email] ?? {};
    this.vault.set(id, { ...saved });
    this.ownership.set(
      id,
      mergeOwnershipMaps(id, [
        {
          id: `proj-demo-${id.slice(0, 6)}`,
          kind: "project",
          name: "Demo pipelines",
          health: "healthy",
          source: "a3_project",
          updated_at: new Date().toISOString(),
        },
      ]),
    );

    let device: Device | undefined;
    if (opts.device_id) {
      device = this.bindDevice(opts.device_id, id);
    }
    this.changed();
    return { person, mandate, device };
  }

  offboard(personId: string): void {
    const person = this.people.get(personId);
    if (!person) return;
    person.offboarded_at = new Date().toISOString();
    this.vault.delete(personId);
    this.sessions.delete(personId);
    this.pendingConfirm.delete(personId);
    for (const [did, d] of this.devices) {
      if (d.person_id === personId) {
        d.person_id = undefined;
        d.provisioned = false;
        this.devices.set(did, d);
      }
    }
    this.changed();
  }

  registerDevice(opts: { id: string; public_key: string }): Device {
    const existing = this.devices.get(opts.id);
    if (existing) return existing;
    const device: Device = {
      id: opts.id,
      public_key: opts.public_key,
      firmware_version: "sim-0.1.0",
      provisioned: false,
      created_at: new Date().toISOString(),
    };
    this.devices.set(opts.id, device);
    this.changed();
    return device;
  }

  bindDevice(deviceId: string, personId: string): Device {
    let device = this.devices.get(deviceId);
    if (!device) {
      device = this.registerDevice({ id: deviceId, public_key: `sim-pub-${deviceId}` });
    }
    device.person_id = personId;
    device.provisioned = true;
    this.devices.set(deviceId, device);
    this.changed();
    return device;
  }

  personByEmail(email: string): Person | undefined {
    const e = email.toLowerCase();
    return [...this.people.values()].find((p) => p.email === e && !p.offboarded_at);
  }

  personForDevice(deviceId: string): Person | undefined {
    const d = this.devices.get(deviceId);
    if (!d?.person_id) return undefined;
    const p = this.people.get(d.person_id);
    if (!p || p.offboarded_at) return undefined;
    return p;
  }

  updateHeartbeat(
    deviceId: string,
    hb: { firmware: string; rssi: number; free_heap: number; uptime_s: number },
  ): void {
    const d = this.devices.get(deviceId);
    if (!d) return;
    d.firmware_version = hb.firmware;
    d.last_rssi = hb.rssi;
    d.last_free_heap = hb.free_heap;
    d.last_uptime_s = hb.uptime_s;
    d.last_heartbeat_at = new Date().toISOString();
    this.devices.set(deviceId, d);
  }

  appendTask(entry: Omit<TaskLogEntry, "id" | "created_at">): TaskLogEntry {
    const full: TaskLogEntry = {
      ...entry,
      id: randomUUID(),
      created_at: new Date().toISOString(),
    };
    this.taskLog.push(full);
    if (this.taskLog.length > TASK_LOG_MAX * 1.2) this.taskLog = this.taskLog.slice(-TASK_LOG_MAX);
    this.changed();
    return full;
  }

  /** Newest first. `since` is an ISO time. */
  tasksFor(personId: string, limit = 20, since?: string): TaskLogEntry[] {
    return this.taskLog
      .filter((t) => t.person_id === personId && (!since || t.created_at >= since))
      .slice(-limit)
      .reverse();
  }

  setOwnership(personId: string, resources: OwnedResource[]): OwnershipMap {
    const map = mergeOwnershipMaps(personId, resources);
    this.ownership.set(personId, map);
    this.changed();
    return map;
  }

  /** Rename, or set or clear the role group on both the person and their mandate. */
  updatePerson(personId: string, patch: PersonPatch): { person: Person; mandate: Mandate | null } | undefined {
    const p = this.people.get(personId);
    if (!p || p.offboarded_at) return undefined;
    if (patch.name !== undefined) p.name = patch.name;
    const m = this.mandates.get(personId) ?? null;
    if (patch.role_group !== undefined) {
      if (patch.role_group) p.role_group = patch.role_group;
      else delete p.role_group;
      if (m) {
        if (patch.role_group) m.role_group = patch.role_group;
        else delete m.role_group;
        m.updated_at = new Date().toISOString();
      }
    }
    this.changed();
    return { person: p, mandate: m };
  }

  updateMandate(personId: string, patch: Partial<Mandate["limits"]>): Mandate | undefined {
    const m = this.mandates.get(personId);
    if (!m) return undefined;
    m.limits = { ...m.limits, ...patch };
    m.updated_at = new Date().toISOString();
    this.mandates.set(personId, m);
    this.changed();
    return m;
  }

  issueSession(personId: string, deviceId: string): { token: string; expires_at: string } {
    const token = `sess_${randomUUID().replace(/-/g, "")}`;
    const expires_at = Date.now() + 24 * 60 * 60 * 1000;
    this.sessions.set(personId, { token, device_id: deviceId, expires_at });
    return { token, expires_at: new Date(expires_at).toISOString() };
  }

  /** Portal / web sessions (person-facing, not device). */
  portalSessions = new Map<string, { person_id: string; expires_at: number }>();

  issuePortalSession(personId: string): { token: string; expires_at: string } {
    const token = `portal_${randomUUID().replace(/-/g, "")}`;
    const expires_at = Date.now() + 12 * 60 * 60 * 1000;
    this.portalSessions.set(token, { person_id: personId, expires_at });
    return { token, expires_at: new Date(expires_at).toISOString() };
  }

  personForPortalToken(token: string): Person | undefined {
    const s = this.portalSessions.get(token);
    if (!s || s.expires_at < Date.now()) {
      if (s) this.portalSessions.delete(token);
      return undefined;
    }
    const p = this.people.get(s.person_id);
    if (!p || p.offboarded_at) return undefined;
    return p;
  }

  /** Services the person pastes themselves until product admin APIs exist. */
  static readonly PASTEABLE_SERVICES = ["a3", "hotel"] as const;

  vaultStatus(personId: string): Record<string, { configured: boolean; hint: string | null }> {
    const v = this.vault.get(personId) ?? {};
    const status: Record<string, { configured: boolean; hint: string | null }> = {};
    for (const key of MemoryStore.PASTEABLE_SERVICES) {
      const raw = v[key]?.trim() ?? "";
      status[key] = {
        configured: raw.length > 0,
        hint: raw ? maskSecret(raw) : null,
      };
    }
    return status;
  }

  setVaultTokens(
    personId: string,
    tokens: Partial<Record<(typeof MemoryStore.PASTEABLE_SERVICES)[number], string>>,
  ): Record<string, { configured: boolean; hint: string | null }> {
    const current = { ...(this.vault.get(personId) ?? {}) };
    for (const key of MemoryStore.PASTEABLE_SERVICES) {
      if (tokens[key] === undefined) continue;
      const value = tokens[key]!.trim();
      if (value === "") {
        delete current[key];
      } else {
        current[key] = value;
      }
    }
    this.vault.set(personId, current);
    this.persistVaultForPerson(personId);
    return this.vaultStatus(personId);
  }

  /**
   * Accounts connected by OAuth at the portal (not pasted): Google Calendar and the
   * person's own Slack. Stored beside the pasted tokens in the vault file.
   */
  static readonly CONNECTED_SERVICES = ["google", "slack_user"] as const;

  setVaultSecret(personId: string, key: (typeof MemoryStore.CONNECTED_SERVICES)[number], value: string | null): void {
    const current = { ...(this.vault.get(personId) ?? {}) };
    if (value) current[key] = value;
    else delete current[key];
    this.vault.set(personId, current);
    this.persistVaultForPerson(personId);
  }

  connectedStatus(personId: string): Record<string, boolean> {
    const v = this.vault.get(personId) ?? {};
    return Object.fromEntries(MemoryStore.CONNECTED_SERVICES.map((k) => [k, Boolean(v[k])]));
  }

  /** Restore disk vault into an already-onboarded person (e.g. after reseed bind). */
  rehydrateVault(personId: string): void {
    const person = this.people.get(personId);
    if (!person) return;
    const saved = loadVaultFile()[person.email];
    if (saved && Object.keys(saved).length > 0) {
      this.vault.set(personId, { ...saved });
      console.log(`[store] rehydrated vault for ${person.email} from ${vaultPath()}`);
    }
  }

  private persistVaultForPerson(personId: string): void {
    const person = this.people.get(personId);
    if (!person) return;
    const all = loadVaultFile();
    const current = this.vault.get(personId) ?? {};
    if (Object.keys(current).length === 0) delete all[person.email];
    else all[person.email] = { ...current };
    saveVaultFile(all);
  }

  snapshot() {
    return {
      people: [...this.people.values()],
      devices: [...this.devices.values()],
      mandates: [...this.mandates.values()],
      ownership: [...this.ownership.values()],
      taskLogCount: this.taskLog.length,
    };
  }
}

function maskSecret(value: string): string {
  if (value.length <= 8) return "••••";
  return `${value.slice(0, 4)}…${value.slice(-4)}`;
}

/** Process-wide singleton for local multi-service use via shared file… 
 *  Services import this module; in prod each service has its own DB.
 *  For local sim we share one instance through the gateway HTTP admin API.
 */
export const store = new MemoryStore();
