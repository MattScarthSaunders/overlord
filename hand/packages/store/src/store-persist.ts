import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type {
  Device,
  Mandate,
  MemoryNote,
  OwnershipMap,
  Person,
  PersonPrefs,
  TaskLogEntry,
} from "@hand/protocol";
import { vaultPath } from "./vault-persist.js";

/**
 * The gateway's state on disk, as one JSON file next to the vault
 * (<repo>/data/store.json unless HAND_STORE_PATH says otherwise).
 * A stand-in for the spec's Postgres that is plenty for a pilot of five to twenty-five.
 */
export interface StoreFile {
  version: 1;
  people: Person[];
  devices: Device[];
  mandates: Mandate[];
  ownership: OwnershipMap[];
  taskLog: TaskLogEntry[];
  prefs: Record<string, Partial<PersonPrefs>>;
  memories: Record<string, MemoryNote[]>;
}

export function defaultStorePath(): string {
  if (process.env.HAND_STORE_PATH) return resolve(process.env.HAND_STORE_PATH);
  return resolve(dirname(vaultPath()), "store.json");
}

export function loadStoreFile(path = defaultStorePath()): { path: string; data: StoreFile | null } {
  try {
    if (!existsSync(path)) return { path, data: null };
    const parsed = JSON.parse(readFileSync(path, "utf8")) as StoreFile;
    return { path, data: parsed?.version === 1 ? parsed : null };
  } catch (err) {
    console.warn(`[store] could not read ${path}; starting empty`, err);
    return { path, data: null };
  }
}

/** Write to a temp file and rename, so a crash mid-write never leaves half a file. */
export function saveStoreFile(path: string, data: StoreFile): void {
  try {
    mkdirSync(dirname(path), { recursive: true });
    const tmp = `${path}.tmp`;
    writeFileSync(tmp, JSON.stringify(data), "utf8");
    renameSync(tmp, path);
  } catch (err) {
    console.warn("[store] save failed", err);
  }
}
