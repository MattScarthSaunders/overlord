import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ThreadFeed, ThreadFeedEntry, WorkspaceCatalogEntry } from '../Api.js';
import type { WatchTarget } from '../LiveWatcher.js';
import type { CodexStartedThread } from '../personality/PersonalityStore.js';
import type { TerminalLaunch } from '../TerminalManager.js';
import { classifyActivity, type LiveState, type TranscriptTail } from './activity.js';
import { openReadonlyDb } from './SqliteRead.js';
import { bandWorkspaceId, type ThreadRecord, type WorkspaceRecord } from './types.js';

/**
 * Codex: the threads of the Codex CLI and the Codex desktop app (the ChatGPT
 * app), which share `~/.codex`. A thread started or resumed in a terminal
 * here is one of the app's threads too: it lists them from the same place.
 *
 * - Threads: `state_<n>.sqlite`'s `threads` table (folder, title, times),
 *   and each one's transcript, its rollout file (`sessions/…/rollout-…-<id>.jsonl`).
 * - Folders: a thread's `cwd`. One in the home folder (or a folder that's
 *   gone) has no folder of its own: it joins Codex's band.
 * - Running it: `codex resume <id>`, or `codex` for a new one (the CLI on
 *   PATH, else the one inside the app).
 *
 * Codex names a thread only once its first message is sent, so a thread
 * started here has an id of the app's own until then, kept for good and
 * matched to Codex's once it turns up (see CodexStartedThread).
 */

const idPrefix = 'codex:';
const bandId = bandWorkspaceId('codex');
// How long one read of the threads table is good for (several asks come at once).
const listCacheMs = 1500;
// Of a long transcript, only this much of its end says where the turn is.
const tailBytes = 256 * 1024;
// And the feed reads at most this much of it.
const feedBytes = 4 * 1024 * 1024;
// A session found in a started thread's folder this long before it began is someone else's.
const matchSlackMs = 5000;

// Codex's own messages to the model, not the user's: left out of the feed.
const contextPrefixes = [
    '<environment_context>',
    '<user_instructions>',
    '<turn_aborted>',
    '<skills_instructions>',
    '<subagent_notification>',
    '# AGENTS.md instructions',
];

type ThreadRow = {
    id: string;
    rollout: string;
    cwd: string;
    title: string;
    name: string | null;
    first: string;
    created: number;
    updated: number;
};

type RolloutLine = {
    timestamp?: string;
    type?: string;
    payload?: {
        type?: string;
        role?: string;
        name?: string;
        arguments?: string;
        input?: string;
        action?: { command?: string[] };
        content?: Array<{ type?: string; text?: string }>;
    };
};

/** Where Codex keeps its threads: $CODEX_HOME, else ~/.codex. */
export function codexHome(): string {
    return process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
}

/**
 * The Codex CLI: on PATH if it's installed there, else the copy inside the
 * Codex desktop app (the ChatGPT app ships it).
 */
export function codexCommand(): string {
    const dirs = [
        ...(process.env.PATH ?? '').split(':'),
        '/opt/homebrew/bin',
        '/usr/local/bin',
        path.join(os.homedir(), '.local', 'bin'),
        path.join(os.homedir(), '.npm-global', 'bin'),
    ];
    for (const dir of dirs) {
        if (dir && isExecutable(path.join(dir, 'codex'))) {
            return path.join(dir, 'codex');
        }
    }
    for (const app of ['ChatGPT.app', 'Codex.app']) {
        const bundled = path.join('/Applications', app, 'Contents', 'Resources', 'codex-cli', 'bin', 'codex');
        if (isExecutable(bundled)) {
            return bundled;
        }
    }
    return 'codex';
}

export class CodexAdapter {

    private rows: ThreadRow[] = [];
    private rowsAt = 0;
    private started: Record<string, CodexStartedThread> = {};

    /**
     * @param onMatched a started thread was matched to its Codex session:
     *   remember that (the store), so it keeps its id.
     */
    constructor(private readonly onMatched: (threadId: string, thread: CodexStartedThread) => void) {}

    /** The threads started here (from the store). */
    setStarted(started: Record<string, CodexStartedThread>) {
        this.started = started;
    }

    ownsWorkspace(workspaceId: string): boolean {
        return workspaceId.startsWith(idPrefix);
    }

    ownsThread(threadId: string): boolean {
        return threadId in this.started || this.threadRows().some((row) => row.id === threadId);
    }

    workspaceIdForPath(folder: string): string {
        return isBandFolder(folder) ? bandId : `${idPrefix}${createHash('md5').update(folder).digest('hex')}`;
    }

    pathForWorkspace(workspaceId: string): string | null {
        if (workspaceId === bandId) {
            return null;
        }
        return this.workspaces().find((workspace) => workspace.id === workspaceId)?.path ?? null;
    }

    /** Transcripts are under `sessions/`; a new or renamed thread changes the database. */
    watchTargets(): WatchTarget[] {
        const sessionIds = new Map<string, string>();
        for (const [threadId, thread] of Object.entries(this.started)) {
            if (thread.sessionId) {
                sessionIds.set(thread.sessionId, threadId);
            }
        }
        return [
            {
                root: path.join(codexHome(), 'sessions'),
                recursive: true,
                match: (relativePath) => {
                    const id = rolloutId(relativePath);
                    if (!id) {
                        return undefined;
                    }
                    return sessionIds.get(id) ?? id;
                },
            },
        ];
    }

    async listWorkspaces(): Promise<WorkspaceRecord[]> {
        return this.workspaces();
    }

    async listCatalogWorkspaces(): Promise<WorkspaceCatalogEntry[]> {
        const counts = new Map<string, number>();
        for (const row of this.threadRows()) {
            const id = this.workspaceIdForPath(row.cwd);
            counts.set(id, (counts.get(id) ?? 0) + 1);
        }
        return this.workspaces()
            .filter((workspace) => workspace.kind !== 'band')
            .map((workspace) => ({ ...workspace, threadCount: counts.get(workspace.id) ?? 0, open: true }));
    }

    async listThreads(workspaceId: string): Promise<ThreadRecord[]> {
        const threads: ThreadRecord[] = [];
        for (const row of this.threadRows()) {
            if (this.workspaceIdForPath(row.cwd) !== workspaceId) {
                continue;
            }
            const tail = readTail(row.rollout);
            const updatedAt = tail.lastAt ?? row.updated;
            const activity = classifyActivity(tail.tail, this.liveState(row.id), updatedAt);
            threads.push({
                id: this.threadIdFor(row.id),
                workspaceId,
                name: threadTitle(row),
                thought: null,
                busy: activity === 'active' || activity === 'thinking',
                activity,
                updatedAt,
            });
        }
        threads.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
        return threads;
    }

    async getThreadThought(threadId: string): Promise<string | null> {
        const row = this.rowFor(threadId);
        if (!row) {
            return null;
        }
        const entries = parseFeed(row.rollout);
        for (let index = entries.length - 1; index >= 0; index -= 1) {
            const entry = entries[index]!;
            if (entry.role === 'assistant' && entry.text) {
                return clip(entry.text);
            }
        }
        return null;
    }

    async getThreadFeed(threadId: string, threadName: string): Promise<ThreadFeed> {
        const row = this.rowFor(threadId);
        return {
            threadId,
            threadName,
            entries: row ? parseFeed(row.rollout).slice(-16) : [],
        };
    }

    /** A new thread in `folder` (its first message, if any, is added by the caller). */
    newThreadLaunch(folder: string): TerminalLaunch {
        return { command: codexCommand(), args: [], cwd: folder };
    }

    /** Resume the thread; null while a started one hasn't been given its Codex id yet. */
    terminalLaunch(threadId: string, workspacePath: string): TerminalLaunch | null {
        const row = this.rowFor(threadId);
        if (!row) {
            return null;
        }
        const cwd = fs.existsSync(row.cwd) ? row.cwd : workspacePath;
        return { command: codexCommand(), args: ['resume', row.id], cwd };
    }

    /** Pids of Codex CLIs running this thread (`codex resume <id>`). */
    livePids(threadId: string): number[] {
        const row = this.rowFor(threadId);
        return row ? codexPids(row.id) : [];
    }

    private liveState(sessionId: string): LiveState {
        return codexPids(sessionId).length ? 'running' : null;
    }

    /** Codex's session for a thread id of the app's own, or the id itself. */
    private rowFor(threadId: string): ThreadRow | null {
        const rows = this.threadRows();
        const sessionId = this.started[threadId]?.sessionId ?? threadId;
        return rows.find((row) => row.id === sessionId) ?? null;
    }

    /** The id the app knows a Codex session by: a started thread's own, else Codex's. */
    private threadIdFor(sessionId: string): string {
        for (const [threadId, thread] of Object.entries(this.started)) {
            if (thread.sessionId === sessionId) {
                return threadId;
            }
        }
        return sessionId;
    }

    private workspaces(): WorkspaceRecord[] {
        const byId = new Map<string, WorkspaceRecord>();
        for (const row of this.threadRows()) {
            const id = this.workspaceIdForPath(row.cwd);
            if (byId.has(id)) {
                continue;
            }
            byId.set(id, id === bandId
                ? { id, path: path.join(codexHome(), 'horde'), name: 'Codex Horde', provider: 'codex', kind: 'band' }
                : { id, path: row.cwd, name: path.basename(row.cwd) || row.cwd, provider: 'codex' });
        }
        return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
    }

    /** The threads table, newest first (sub-agents' threads left out: they're part of their parent's). */
    private threadRows(): ThreadRow[] {
        if (Date.now() - this.rowsAt < listCacheMs) {
            return this.rows;
        }
        this.rowsAt = Date.now();
        const dbPath = stateDb();
        if (!dbPath) {
            this.rows = [];
            return this.rows;
        }
        let db: ReturnType<typeof openReadonlyDb> | null = null;
        try {
            db = openReadonlyDb(dbPath);
            const hasEdges = db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'thread_spawn_edges'") !== null;
            const json = db.all(`
                SELECT json_object(
                    'id', id, 'rollout', rollout_path, 'cwd', cwd, 'title', title, 'name', name,
                    'first', first_user_message,
                    'created', COALESCE(created_at_ms, created_at * 1000),
                    'updated', COALESCE(updated_at_ms, updated_at * 1000)
                )
                FROM threads
                WHERE archived = 0
                ${hasEdges ? 'AND id NOT IN (SELECT child_thread_id FROM thread_spawn_edges)' : ''}
                ORDER BY updated_at DESC
                LIMIT 1000
            `);
            this.rows = json.map((line) => JSON.parse(line) as ThreadRow);
        } catch {
            this.rows = [];
        } finally {
            db?.close();
        }
        this.matchStarted();
        return this.rows;
    }

    /** Give each started thread still waiting for its Codex session the first new one in its folder. */
    private matchStarted() {
        const claimed = new Set(Object.values(this.started).map((thread) => thread.sessionId).filter(Boolean));
        const waiting = Object.entries(this.started)
            .filter(([, thread]) => !thread.sessionId)
            .sort(([, a], [, b]) => a.startedAt - b.startedAt);
        for (const [threadId, thread] of waiting) {
            const match = this.rows
                .filter((row) => !claimed.has(row.id)
                    && sameFolder(row.cwd, thread.folder)
                    && row.created >= thread.startedAt - matchSlackMs)
                .sort((a, b) => a.created - b.created)[0];
            if (!match) {
                continue;
            }
            claimed.add(match.id);
            const matched = { ...thread, sessionId: match.id };
            this.started = { ...this.started, [threadId]: matched };
            this.onMatched(threadId, matched);
        }
    }

}

/** The newest state database (its name carries a schema version). */
function stateDb(): string | null {
    const home = codexHome();
    let names: string[];
    try {
        names = fs.readdirSync(home);
    } catch {
        return null;
    }
    const versions = names
        .map((name) => /^state_(\d+)\.sqlite$/.exec(name))
        .filter((match): match is RegExpExecArray => match !== null)
        .sort((a, b) => Number(b[1]) - Number(a[1]));
    return versions[0] ? path.join(home, versions[0][0]) : null;
}

/** `…/rollout-2026-12-01T15-40-31-<uuid>.jsonl` → the uuid. */
function rolloutId(relativePath: string): string | null {
    const match = /rollout-.*-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/i.exec(relativePath);
    return match ? match[1]!.toLowerCase() : null;
}

/** A thread in the home folder, or one whose folder is gone, has no folder of its own. */
function isBandFolder(folder: string): boolean {
    return !folder || sameFolder(folder, os.homedir()) || !fs.existsSync(folder);
}

function sameFolder(a: string, b: string): boolean {
    return path.resolve(a).replace(/[\\/]+$/, '') === path.resolve(b).replace(/[\\/]+$/, '');
}

function threadTitle(row: ThreadRow): string {
    const title = row.name?.trim() || row.title?.trim() || row.first?.trim();
    return title ? clip(title, 80) : 'Codex thread';
}

function clip(text: string, max = 160): string {
    const compact = text.replace(/\s+/g, ' ').trim();
    return compact.length <= max ? compact : `${compact.slice(0, max - 3)}...`;
}

function isExecutable(file: string): boolean {
    try {
        fs.accessSync(file, fs.constants.X_OK);
        return fs.statSync(file).isFile();
    } catch {
        return false;
    }
}

let pidCache: { at: number; lines: string[] } = { at: 0, lines: [] };

/** Running Codex CLIs whose command line names this session. */
function codexPids(sessionId: string): number[] {
    if (process.platform === 'win32') {
        return [];
    }
    if (Date.now() - pidCache.at > 2000) {
        try {
            const out = execFileSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8', timeout: 3000 });
            pidCache = { at: Date.now(), lines: out.split('\n').filter((line) => /\bcodex\b/.test(line)) };
        } catch {
            pidCache = { at: Date.now(), lines: [] };
        }
    }
    return pidCache.lines
        .filter((line) => line.includes(sessionId))
        .map((line) => Number.parseInt(line.trim(), 10))
        .filter((pid) => Number.isFinite(pid) && pid !== process.pid);
}

function readLines(file: string, maxBytes: number): string[] {
    let fd: number | null = null;
    try {
        fd = fs.openSync(file, 'r');
        const size = fs.fstatSync(fd).size;
        const start = Math.max(0, size - maxBytes);
        const buffer = Buffer.alloc(size - start);
        fs.readSync(fd, buffer, 0, buffer.length, start);
        const lines = buffer.toString('utf8').split('\n');
        // Started mid-line: the first is a fragment.
        if (start > 0) {
            lines.shift();
        }
        return lines;
    } catch {
        return [];
    } finally {
        if (fd !== null) {
            fs.closeSync(fd);
        }
    }
}

function parse(line: string): RolloutLine | null {
    if (!line.trim()) {
        return null;
    }
    try {
        return JSON.parse(line) as RolloutLine;
    } catch {
        return null;
    }
}

function messageText(payload: NonNullable<RolloutLine['payload']>): string {
    return (payload.content ?? [])
        .filter((part) => (part.type === 'input_text' || part.type === 'output_text' || part.type === 'text') && part.text?.trim())
        .map((part) => part.text!.trim())
        .join('\n');
}

function isUserMessage(payload: NonNullable<RolloutLine['payload']>): string | null {
    if (payload.type !== 'message' || payload.role !== 'user') {
        return null;
    }
    const text = messageText(payload);
    if (!text || contextPrefixes.some((prefix) => text.startsWith(prefix))) {
        return null;
    }
    return text;
}

const toolCallTypes = new Set(['function_call', 'custom_tool_call', 'local_shell_call', 'web_search_call', 'tool_search_call']);

/** Where the transcript's last turn is, and when it last said anything. */
function readTail(rollout: string): { tail: TranscriptTail; lastAt: number | null } {
    let tail: TranscriptTail = { kind: 'unknown' };
    let lastAt: number | null = null;
    for (const line of readLines(rollout, tailBytes)) {
        const parsed = parse(line);
        const payload = parsed?.payload;
        if (!parsed || !payload) {
            continue;
        }
        const at = parsed.timestamp ? Date.parse(parsed.timestamp) : NaN;
        if (parsed.type === 'event_msg') {
            if (payload.type === 'task_started') {
                tail = { kind: 'user' };
            } else if (payload.type === 'task_complete' || payload.type === 'turn_aborted') {
                tail = { kind: 'turn_ended' };
            } else {
                continue;
            }
        } else if (parsed.type === 'response_item') {
            if (isUserMessage(payload) !== null) {
                tail = { kind: 'user' };
            } else if (payload.type === 'message' && payload.role === 'assistant') {
                tail = { kind: 'assistant', working: tail.kind !== 'turn_ended' };
            } else if (toolCallTypes.has(payload.type ?? '') || payload.type?.endsWith('_output')) {
                tail = { kind: 'assistant', working: true };
            } else {
                continue;
            }
        } else {
            continue;
        }
        if (Number.isFinite(at)) {
            lastAt = at;
        }
    }
    return { tail, lastAt };
}

/** The conversation: the user's messages, Codex's replies, and the tools it used between. */
function parseFeed(rollout: string): ThreadFeedEntry[] {
    const entries: ThreadFeedEntry[] = [];
    let current: ThreadFeedEntry | null = null;
    for (const [index, line] of readLines(rollout, feedBytes).entries()) {
        const parsed = parse(line);
        const payload = parsed?.payload;
        if (parsed?.type !== 'response_item' || !payload) {
            continue;
        }
        const userText = isUserMessage(payload);
        if (userText !== null) {
            entries.push({ id: `u${index}`, role: 'user', text: userText, steps: [] });
            current = null;
            continue;
        }
        if (payload.type === 'message' && payload.role === 'assistant') {
            const text = messageText(payload);
            if (!text) {
                continue;
            }
            if (current && !current.text) {
                current.text = text;
            } else {
                current = { id: `a${index}`, role: 'assistant', text, steps: [] };
                entries.push(current);
            }
            continue;
        }
        if (toolCallTypes.has(payload.type ?? '')) {
            if (!current) {
                current = { id: `a${index}`, role: 'assistant', text: null, steps: [] };
                entries.push(current);
            }
            current.steps.push(toolStep(payload));
        }
    }
    return entries;
}

function toolStep(payload: NonNullable<RolloutLine['payload']>): { name: string; detail: string } {
    const name = payload.name ?? (payload.type === 'local_shell_call' ? 'shell' : (payload.type ?? 'tool').replace(/_call$/, ''));
    if (payload.action?.command?.length) {
        return { name, detail: clip(payload.action.command.join(' '), 120) };
    }
    let input: Record<string, unknown> = {};
    try {
        input = JSON.parse(payload.arguments ?? '{}') as Record<string, unknown>;
    } catch {
        // custom tools take free text (apply_patch's patch, exec's script).
    }
    const command = input.cmd ?? input.command;
    if (typeof command === 'string') {
        return { name, detail: clip(command, 120) };
    }
    if (Array.isArray(command)) {
        return { name, detail: clip(command.join(' '), 120) };
    }
    for (const key of ['path', 'file_path', 'query', 'url']) {
        if (typeof input[key] === 'string') {
            return { name, detail: clip(key.includes('path') ? path.basename(input[key] as string) : (input[key] as string), 120) };
        }
    }
    if (payload.input && name === 'apply_patch') {
        const files = [...payload.input.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$/gm)].map((match) => path.basename(match[1]!));
        return { name, detail: files.join(', ') };
    }
    return { name, detail: '' };
}

