import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Dev persistence for pasted A3 / Hotel Universe tokens.
 * Keyed by email so tokens survive gateway restarts + reseed (new person ids).
 * Default path: <repo>/data/vault.json (gitignored via data/).
 */
function resolveVaultPath(): string {
  if (process.env.HAND_VAULT_PATH) return resolve(process.env.HAND_VAULT_PATH);
  // packages/store/src → repo root is ../../..
  const here = dirname(fileURLToPath(import.meta.url));
  const fromPackage = resolve(here, "../../../data/vault.json");
  if (existsSync(resolve(here, "../../../pnpm-workspace.yaml"))) return fromPackage;
  return resolve(process.cwd(), "data/vault.json");
}

const VAULT_PATH = resolveVaultPath();

export type VaultByEmail = Record<string, Record<string, string>>;

export function loadVaultFile(): VaultByEmail {
  try {
    if (!existsSync(VAULT_PATH)) return {};
    const raw = readFileSync(VAULT_PATH, "utf8");
    const parsed = JSON.parse(raw) as VaultByEmail;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (err) {
    console.warn("[store] vault load failed", err);
    return {};
  }
}

export function saveVaultFile(data: VaultByEmail): void {
  try {
    mkdirSync(dirname(VAULT_PATH), { recursive: true });
    writeFileSync(VAULT_PATH, `${JSON.stringify(data, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  } catch (err) {
    console.warn("[store] vault save failed", err);
  }
}

export function vaultPath(): string {
  return VAULT_PATH;
}
