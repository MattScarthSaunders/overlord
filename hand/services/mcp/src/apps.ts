import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";

/** Spoken / short names → macOS app names (no .app). */
const ALIASES: Record<string, string> = {
  slack: "Slack",
  arc: "Arc",
  chrome: "Google Chrome",
  "google chrome": "Google Chrome",
  safari: "Safari",
  cursor: "Cursor",
  code: "Visual Studio Code",
  vscode: "Visual Studio Code",
  "vs code": "Visual Studio Code",
  "visual studio code": "Visual Studio Code",
  alacritty: "Alacritty",
  terminal: "Terminal",
  iterm: "iTerm",
  iterm2: "iTerm",
  finder: "Finder",
  mail: "Mail",
  messages: "Messages",
  notes: "Notes",
  music: "Music",
  spotify: "Spotify",
  figma: "Figma",
  notion: "Notion",
  zoom: "zoom.us",
  discord: "Discord",
  calendar: "Calendar",
};

export interface AppHit {
  name: string;
  path: string;
  score: number;
}

export function resolveApp(query: string): {
  name?: string;
  spoken: string;
  candidates?: AppHit[];
  refused?: boolean;
} {
  const trimmed = query.trim();
  if (!trimmed) return { spoken: "Which app?", refused: true };
  const alias = ALIASES[normalize(trimmed)];
  if (alias && appExists(alias)) {
    return { name: alias, spoken: `Opening ${alias}.` };
  }
  const hits = findApps(trimmed);
  if (!hits.length) {
    return { spoken: `I couldn't find an app called "${trimmed}".`, refused: true, candidates: [] };
  }
  const best = hits[0]!;
  const clear = hits.length === 1 || best.score >= (hits[1]?.score ?? 0) + 15;
  if (!clear) {
    return {
      spoken: `I found a few: ${hits.map((h) => h.name).join(", ")}. Which one?`,
      refused: true,
      candidates: hits,
    };
  }
  return { name: best.name, spoken: `Opening ${best.name}.`, candidates: hits };
}

export function openApp(name: string): { ok: boolean; error?: string } {
  if (process.platform !== "darwin") {
    return { ok: false, error: "Opening apps is only wired for macOS so far." };
  }
  const result = spawnSync("open", ["-a", name], { encoding: "utf8" });
  if (result.status !== 0) {
    return { ok: false, error: (result.stderr || result.stdout || "open failed").trim() };
  }
  return { ok: true };
}

function findApps(query: string, limit = 5): AppHit[] {
  const needle = normalize(query);
  const tokens = needle.split(" ").filter(Boolean);
  const needleFlat = needle.replace(/ /g, "");
  const hits: AppHit[] = [];
  for (const path of installedApps()) {
    const name = basename(path, ".app");
    const score = scoreApp(name, needle, needleFlat, tokens);
    if (score <= 0) continue;
    hits.push({ name, path, score });
  }
  hits.sort((a, b) => b.score - a.score || a.name.length - b.name.length || a.name.localeCompare(b.name));
  return hits.slice(0, limit);
}

function installedApps(): string[] {
  const dirs = ["/Applications", "/System/Applications", join(process.env.HOME ?? "", "Applications")];
  const out: string[] = [];
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    try {
      for (const name of readdirSync(dir)) {
        if (!name.endsWith(".app")) continue;
        out.push(join(dir, name));
      }
    } catch {
      // ignore unreadable dirs
    }
  }
  return out;
}

function appExists(name: string): boolean {
  if (existsSync(`/Applications/${name}.app`)) return true;
  if (existsSync(`/System/Applications/${name}.app`)) return true;
  if (existsSync(join(process.env.HOME ?? "", "Applications", `${name}.app`))) return true;
  // `open -a` can resolve some system apps we don't list; probe with mdfind-less check via open dry-run isn't available.
  const probe = spawnSync("osascript", ["-e", `id of application "${name.replace(/"/g, "")}"`], { encoding: "utf8" });
  return probe.status === 0;
}

function scoreApp(name: string, needle: string, needleFlat: string, tokens: string[]): number {
  const norm = normalize(name);
  const flat = norm.replace(/ /g, "");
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
  if (coverage < 1) return Math.round(35 * coverage);
  return 60 + Math.min(15, hit);
}

function normalize(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}
