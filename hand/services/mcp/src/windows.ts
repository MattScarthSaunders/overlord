import { spawnSync } from 'node:child_process';
import { basename } from 'node:path';
import { openApp, resolveApp } from './apps.js';
import { config } from './config.js';
import { openWithCli, resolveWorkspace } from './workspaces.js';

export interface FocusHit {
  kind: 'app' | 'window' | 'workspace';
  app: string;
  title: string;
  score: number;
  windowIndex?: number;
  path?: string;
}

/**
 * Open or focus something on this Mac by spoken name:
 * - installed apps (Slack, Arc, Calendar, …) via `open -a` (focuses if running)
 * - local ubio projects via the same lookup as hand.code
 * - other app windows by System Events title (when the OS exposes one)
 */
export function resolveAndFocus(query: string): {
  spoken: string;
  data: unknown;
  refused?: boolean;
} {
  if (process.platform !== 'darwin') {
    return {
      spoken: 'Focusing windows is only wired for macOS so far.',
      data: { error: 'unsupported_platform' },
      refused: true,
    };
  }
  const trimmed = query.trim();
  if (!trimmed) {
    return { spoken: 'Which app or window?', data: { error: 'query_required' }, refused: true };
  }
  const listed = listWindows();
  if (listed.error) {
    return {
      spoken: listed.error,
      data: { error: 'accessibility', detail: listed.detail },
      refused: true,
    };
  }
  const hits = [
    ...appHits(trimmed),
    ...workspaceHits(trimmed),
    ...scoreWindows(trimmed, listed.targets),
  ]
    .sort(
      (a, b) =>
        b.score - a.score ||
        kindRank(a) - kindRank(b) ||
        a.title.length - b.title.length ||
        a.title.localeCompare(b.title),
    )
    .slice(0, 8);
  if (!hits.length) {
    return {
      spoken: `I couldn't find an app or window matching "${trimmed}".`,
      data: { candidates: [] },
      refused: true,
    };
  }
  const best = hits[0]!;
  const second = hits[1];
  const sameTitle = second && normalize(best.title) === normalize(second.title) && best.kind === second.kind;
  const clear = hits.length === 1 || sameTitle || best.score >= (second?.score ?? 0) + 15;
  if (!clear) {
    return {
      spoken: `I found a few: ${hits.slice(0, 4).map((h) => label(h)).join(', ')}. Which one?`,
      data: { candidates: hits.slice(0, 5) },
      refused: true,
    };
  }
  const focused =
    best.kind === 'app'
      ? focusApp(best)
      : best.kind === 'workspace'
        ? focusWorkspace(best)
        : focusWindow(best);
  if (!focused.ok) {
    return {
      spoken: focused.error ?? "I couldn't bring that forward.",
      data: { error: focused.error, hit: best },
      refused: true,
    };
  }
  return {
    spoken: `Focusing ${label(best)}.`,
    data: { hit: best, candidates: hits.slice(0, 5) },
  };
}

function kindRank(hit: FocusHit): number {
  if (hit.kind === 'app') return 0;
  if (hit.kind === 'workspace') return 1;
  return 2;
}

function label(hit: FocusHit): string {
  return hit.title || hit.app;
}

function appHits(query: string): FocusHit[] {
  const resolved = resolveApp(query);
  if (!resolved.name || resolved.refused) return [];
  const score = resolved.candidates?.[0]?.score ?? 100;
  return [{
    kind: 'app',
    app: resolved.name,
    title: resolved.name,
    score: Math.max(score, 90),
  }];
}

function workspaceHits(query: string): FocusHit[] {
  const resolved = resolveWorkspace(query);
  if (!resolved.path || resolved.refused) return [];
  const best = resolved.candidates?.[0];
  const score = best?.score ?? 0;
  /* Weak folder hits (e.g. "Mail" → email-service) must not beat real apps. */
  if (score < 80) return [];
  return [{
    kind: 'workspace',
    app: ideApp(),
    title: best?.name ?? basename(resolved.path),
    score,
    path: resolved.path,
  }];
}

function ideApp(): string {
  if (processRunning('Code')) return 'Code';
  if (processRunning('Cursor')) return 'Cursor';
  return 'Code';
}

function focusApp(hit: FocusHit): { ok: boolean; error?: string } {
  return openApp(hit.app);
}

function focusWorkspace(hit: FocusHit): { ok: boolean; error?: string } {
  if (!hit.path) return { ok: false, error: 'Missing project path.' };
  const app = ideApp();
  const opened =
    app === 'Cursor'
      ? openWithCli(config.agentBin, [
          '/Applications/Cursor.app/Contents/Resources/app/bin/cursor',
          '/usr/local/bin/cursor',
          '/opt/homebrew/bin/cursor',
        ], hit.path, { newWindow: false })
      : openWithCli(config.codeBin, [
          '/usr/local/bin/code',
          '/opt/homebrew/bin/code',
          '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code',
        ], hit.path, { newWindow: false });
  if (!opened.ok) {
    return { ok: false, error: opened.error ?? "I couldn't focus that project." };
  }
  return { ok: true };
}

function listWindows(): { targets: FocusHit[]; error?: string; detail?: string } {
  const win = runOsascript(LIST_WINDOWS);
  if (!win.ok) {
    return {
      targets: [],
      error: accessibilityHint(win.error),
      detail: win.error,
    };
  }
  const targets: FocusHit[] = [];
  for (const line of win.stdout.split('\n')) {
    if (!line.startsWith('W||')) continue;
    const parts = line.split('||');
    if (parts.length < 4) continue;
    const app = parts[1] ?? '';
    const windowIndex = Number(parts[2]);
    const title = parts.slice(3).join('||').trim();
    if (!app || !windowIndex || !title || title === '(untitled)') continue;
    /* Browsers don't expose real window names here (Arc is empty; Chrome titles are tabs). */
    if (BROWSERS.has(app)) continue;
    targets.push({
      kind: 'window',
      app,
      title,
      score: 0,
      windowIndex,
    });
  }
  return { targets };
}

function scoreWindows(query: string, targets: FocusHit[]): FocusHit[] {
  const needle = normalize(query);
  const tokens = needle.split(' ').filter(Boolean);
  const hits: FocusHit[] = [];
  for (const target of targets) {
    const score = scoreTitle(target.title, needle, tokens);
    if (score <= 0) continue;
    hits.push({ ...target, score });
  }
  return hits;
}

function focusWindow(hit: FocusHit): { ok: boolean; error?: string } {
  const app = escapeAs(hit.app);
  const title = escapeAs(hit.title);
  const index = hit.windowIndex ?? 1;
  const result = runOsascript(`
tell application "System Events"
  tell process "${app}"
    set frontmost to true
    set raised to false
    repeat with w in windows
      try
        if (name of w as text) is "${title}" then
          perform action "AXRaise" of w
          set raised to true
          exit repeat
        end if
      end try
    end repeat
    if raised is false then
      try
        perform action "AXRaise" of window ${index}
      end try
    end if
  end tell
end tell
`);
  if (result.ok) return { ok: true };
  return { ok: false, error: accessibilityHint(result.error) };
}

const BROWSERS = new Set([
  'Google Chrome',
  'Arc',
  'Safari',
  'Chromium',
  'Microsoft Edge',
  'Brave Browser',
  'Firefox',
]);

const LIST_WINDOWS = `
tell application "System Events"
  set out to {}
  repeat with p in (every process whose background only is false)
    try
      set pname to name of p as text
      set i to 0
      repeat with w in windows of p
        set i to i + 1
        try
          set t to name of w as text
          if t is "" then set t to "(untitled)"
          set end of out to "W||" & pname & "||" & (i as text) & "||" & t
        end try
      end repeat
    end try
  end repeat
  set AppleScript's text item delimiters to linefeed
  return out as text
end tell
`;

function processRunning(name: string): boolean {
  const result = spawnSync('pgrep', ['-x', name], { encoding: 'utf8' });
  return result.status === 0;
}

function runOsascript(source: string): { ok: true; stdout: string } | { ok: false; error: string } {
  const result = spawnSync('osascript', ['-e', source], {
    encoding: 'utf8',
    timeout: 20_000,
    maxBuffer: 2 * 1024 * 1024,
  });
  if (result.status !== 0) {
    const error = (result.stderr || result.stdout || 'osascript failed').trim();
    return { ok: false, error };
  }
  return { ok: true, stdout: (result.stdout ?? '').trim() };
}

function accessibilityHint(detail?: string): string {
  const text = (detail ?? '').toLowerCase();
  if (text.includes('not allowed') || text.includes('1002') || text.includes('assistive') || text.includes('-1719')) {
    return 'I need Accessibility permission for this Mac (System Settings → Privacy & Security → Accessibility → allow Hexi / node), then try again.';
  }
  if (!detail) return "I couldn't talk to the window manager.";
  return `I couldn't do that: ${detail.slice(0, 120)}`;
}

function escapeAs(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function normalize(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

function compact(text: string): string {
  return normalize(text).replace(/ /g, '');
}

function scoreTitle(title: string, needle: string, tokens: string[]): number {
  if (!title) return 0;
  const norm = normalize(title);
  const words = norm.split(' ').filter(Boolean);
  const flat = compact(title);
  const needleFlat = compact(needle);
  if (flat === needleFlat) return 100;
  if (norm === needle) return 95;
  if (flat.startsWith(needleFlat) || needleFlat.startsWith(flat)) return 80;
  if (tokens.length && words.length === tokens.length && phraseIn(words, tokens)) return 75;
  if (tokens.length && phraseIn(words.slice(-tokens.length), tokens)) return 85;
  if (flat.includes(needleFlat)) {
    const ratio = needleFlat.length / Math.max(flat.length, 1);
    if (ratio >= 0.85) return 70;
    if (ratio >= 0.55) return 55;
  }
  if (!tokens.length) return 0;
  let hit = 0;
  for (const token of tokens) {
    if (tokenIn(flat, words, token)) hit += 1;
  }
  if (hit === 0) return 0;
  const coverage = hit / tokens.length;
  if (coverage < 1 && hit < 2) return 0;
  return Math.round(40 * coverage + (coverage === 1 ? 25 : 0) + Math.min(10, hit));
}

function tokenIn(flat: string, words: string[], token: string): boolean {
  if (flat.includes(token) || words.includes(token)) return true;
  if (token.length > 3 && token.endsWith('s')) {
    const stem = token.slice(0, -1);
    return flat.includes(stem) || words.includes(stem);
  }
  return flat.includes(`${token}s`) || words.includes(`${token}s`);
}

function phraseIn(words: string[], tokens: string[]): boolean {
  if (!tokens.length || tokens.length > words.length) return false;
  for (let i = 0; i <= words.length - tokens.length; i++) {
    let matched = true;
    for (let j = 0; j < tokens.length; j++) {
      const word = words[i + j]!;
      const token = tokens[j]!;
      if (word !== token && word !== `${token}s` && token !== `${word}s`) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return false;
}
