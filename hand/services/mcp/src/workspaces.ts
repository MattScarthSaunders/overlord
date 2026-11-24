import { spawn } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { config } from "./config.js";

export interface WorkspaceHit {
  name: string;
  path: string;
  score: number;
}

/** Directories Hexi can open in VS Code / Cursor. */
export function workspaceRoots(): string[] {
  const raw = config.workspaceRoots.trim();
  const listed = raw
    ? raw.split(",").map((p) => resolve(expandHome(p.trim()))).filter(Boolean)
    : [resolve(homedir(), "Documents/ubio")];
  return listed.filter((p) => existsSync(p));
}

export function findWorkspaces(query: string, limit = 5): WorkspaceHit[] {
  const needle = normalize(query);
  if (!needle) return [];
  const tokens = needle.split(" ").filter(Boolean);
  const hits: WorkspaceHit[] = [];
  for (const root of workspaceRoots()) {
    let names: string[] = [];
    try {
      names = readdirSync(root);
    } catch {
      continue;
    }
    for (const name of names) {
      const path = join(root, name);
      let isDir = false;
      try {
        isDir = statSync(path).isDirectory();
      } catch {
        continue;
      }
      if (!isDir || name.startsWith(".")) continue;
      const score = scoreName(name, needle, tokens);
      if (score <= 0) continue;
      hits.push({ name, path, score });
    }
  }
  hits.sort((a, b) => b.score - a.score || a.name.length - b.name.length || a.name.localeCompare(b.name));
  return hits.slice(0, limit);
}

/** Resolve a spoken or typed project name to one folder, or explain ambiguity. */
export function resolveWorkspace(query: string): {
  path?: string;
  spoken: string;
  candidates?: WorkspaceHit[];
  refused?: boolean;
} {
  const trimmed = query.trim();
  if (!trimmed) return { spoken: "Which project?", refused: true };
  if (existsSync(trimmed) && statSync(trimmed).isDirectory()) {
    return { path: resolve(trimmed), spoken: `Opening ${basename(resolve(trimmed))}.` };
  }
  const expanded = resolve(expandHome(trimmed));
  if (existsSync(expanded) && statSync(expanded).isDirectory()) {
    return { path: expanded, spoken: `Opening ${basename(expanded)}.` };
  }
  const hits = findWorkspaces(trimmed);
  if (!hits.length) {
    const roots = workspaceRoots().map((r) => r.replace(homedir(), "~")).join(", ") || "nowhere configured";
    return {
      spoken: `I couldn't find a project matching "${trimmed}" under ${roots}.`,
      refused: true,
      candidates: [],
    };
  }
  const best = hits[0]!;
  const clearWinner = hits.length === 1 || best.score >= (hits[1]?.score ?? 0) + 20;
  if (!clearWinner) {
    return {
      spoken: `I found a few: ${hits.map((h) => h.name).join(", ")}. Which one?`,
      refused: true,
      candidates: hits,
    };
  }
  return { path: best.path, spoken: `Opening ${best.name}.`, candidates: hits };
}

export function openWithCli(
  bin: string,
  fallbacks: string[],
  folder: string,
  opts?: { newWindow?: boolean },
): { ok: boolean; bin?: string; error?: string } {
  const resolved = resolveBin(bin, fallbacks);
  if (!resolved) return { ok: false, error: `Couldn't find ${bin} on this machine.` };
  const args = opts?.newWindow === false ? [folder] : ["-n", folder];
  try {
    spawn(resolved, args, {
      detached: true,
      stdio: "ignore",
      env: { ...process.env, PATH: enrichedPath() },
    }).unref();
    return { ok: true, bin: resolved };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function resolveBin(preferred: string, fallbacks: string[]): string | null {
  // Absolute paths first so IDE app bundles beat PATH shims (e.g. ~/.local/bin/cursor → agent).
  const absolute = [preferred, ...fallbacks].filter((c) => c.includes("/"));
  const bare = [preferred, ...fallbacks].filter((c) => c && !c.includes("/"));
  for (const c of absolute) {
    if (existsSync(c)) return c;
  }
  for (const c of bare) {
    const fromPath = which(c);
    if (fromPath) return fromPath;
  }
  return null;
}

function which(name: string): string | null {
  const path = enrichedPath();
  for (const dir of path.split(":")) {
    const full = join(dir, name);
    if (existsSync(full)) return full;
  }
  return null;
}

function enrichedPath(): string {
  const extras = [
    "/usr/local/bin",
    "/opt/homebrew/bin",
    join(homedir(), ".local/bin"),
    "/Applications/Visual Studio Code.app/Contents/Resources/app/bin",
    "/Applications/Cursor.app/Contents/Resources/app/bin",
  ];
  return [...extras, process.env.PATH ?? "/usr/bin:/bin"].join(":");
}

function expandHome(path: string): string {
  if (path === "~") return homedir();
  if (path.startsWith("~/")) return join(homedir(), path.slice(2));
  return path;
}

function normalize(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

function compact(text: string): string {
  return normalize(text).replace(/ /g, "");
}

function scoreName(name: string, needle: string, tokens: string[]): number {
  const norm = normalize(name);
  const flat = compact(name);
  const needleFlat = compact(needle);
  if (flat === needleFlat) return 100;
  if (norm === needle) return 95;
  if (flat.startsWith(needleFlat) || needleFlat.startsWith(flat)) return 80;
  if (flat.includes(needleFlat)) return 70;
  if (!tokens.length) return 0;
  let hit = 0;
  for (const token of tokens) {
    if (flat.includes(token) || norm.split(" ").includes(token)) hit += 1;
  }
  if (hit === 0) return 0;
  const coverage = hit / tokens.length;
  if (coverage < 1 && hit < 2) return 0;
  return Math.round(40 * coverage + (coverage === 1 ? 25 : 0) + Math.min(10, hit));
}
