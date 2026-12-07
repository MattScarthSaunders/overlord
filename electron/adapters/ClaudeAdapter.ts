import { createHash } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
    ThreadFeed,
    ThreadFeedEntry,
    ThreadFeedStep,
    WorkspaceCatalogEntry,
} from '../Api.js';
import type { WatchTarget } from '../LiveWatcher.js';
import type { TerminalLaunch } from '../TerminalManager.js';
import {
    bandWorkspaceId,
    type AgentAdapter,
    type ThreadActivity,
    type ThreadRecord,
    type WorkspaceRecord,
} from './types.js';
import { classifyActivity, type LiveState, type TranscriptTail } from './activity.js';

const execFileAsync = promisify(execFile);
const editorApps = ['Visual Studio Code', 'Cursor'] as const;
const idPrefix = 'claude:';
const bandId = bandWorkspaceId('claude');
/**
 * Where the Claude desktop app makes a throwaway folder for each Code-tab
 * thread started without choosing one. Those threads have no workspace of
 * their own, so they're gathered into Claude's band instead (a thread started
 * on a chosen folder records that folder, and joins its campfire as usual).
 */
const desktopScratchRoot = path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'scratch-workspaces');
// An assistant text block with no stop_reason may still be mid-turn; trust it this long.
const streamingGraceMs = 45 * 1000;
const endedStopReasons = new Set(['end_turn', 'stop_sequence', 'max_tokens', 'refusal']);
const turnEndedUserPrefixes = [
    '[Request interrupted by user',
    '<local-command-stdout>',
    '<local-command-stderr>',
    '<local-command-caveat>',
];

type SessionLine = {
    type?: string;
    cwd?: string;
    timestamp?: string;
    uuid?: string;
    isMeta?: boolean;
    isSidechain?: boolean;
    /** On `ai-title` records: Claude Code's generated summary title. */
    aiTitle?: string;
    /** On `custom-title` records: a name set with /rename. */
    customTitle?: string;
    /** Claude Code's random whimsical session name; the last resort. */
    slug?: string;
    message?: {
        role?: string;
        stop_reason?: string | null;
        content?: string | Array<{
            type?: string;
            text?: string;
            name?: string;
            input?: Record<string, unknown>;
        }>;
    };
};

/** Title records in a transcript; the latest of each kind wins. */
const titleMarkers = ['"type":"custom-title"', '"type":"ai-title"'];
const titleScanChunk = 1024 * 1024;
/** Having found an AI title, how much further back to look for a /rename (which wins). */
const renameLookback = 2 * 1024 * 1024;

type CachedTitle = {
    /** File size when last scanned; anything after it is new. */
    size: number;
    custom: string | null;
    ai: string | null;
    /** What to show with no title records: first prompt, else the slug. */
    fallback: string | null;
};

type ProjectEntry = {
    workspace: WorkspaceRecord;
    /** One per folder; Claude's band gathers several (one per scratch folder). */
    projectDirs: string[];
};

export class ClaudeAdapter implements AgentAdapter {

    private titles = new Map<string, CachedTitle>();

    constructor(private configDir: string | null = null) {}

    setConfigDir(configDir: string | null) {
        this.configDir = configDir;
    }

    ownsWorkspace(workspaceId: string): boolean {
        return workspaceId.startsWith(idPrefix);
    }

    ownsThread(threadId: string): boolean {
        return this.sessionPathForThread(threadId) !== null;
    }

    /** Session transcripts live at `projects/<project>/<threadId>.jsonl`. */
    watchTargets(): WatchTarget[] {
        return [
            {
                root: this.projectsRoot(),
                recursive: true,
                match: (relativePath) => {
                    const segments = relativePath.split('/');
                    if (segments.length === 1) {
                        // A project folder appeared or went away.
                        return null;
                    }
                    const entry = segments[1]!;
                    if (entry.endsWith('.jsonl')) {
                        return entry.slice(0, -'.jsonl'.length);
                    }
                    // `<threadId>/subagents/*.jsonl`: the parent thread is working.
                    if (segments.length > 2 && relativePath.endsWith('.jsonl')) {
                        return entry;
                    }
                    return undefined;
                },
            },
        ];
    }

    async listWorkspaces(): Promise<WorkspaceRecord[]> {
        const workspaces: WorkspaceRecord[] = [];
        for (const entry of this.projectIndex().values()) {
            workspaces.push(entry.workspace);
        }
        workspaces.sort((a, b) => a.name.localeCompare(b.name));
        return workspaces;
    }

    async listCatalogWorkspaces(): Promise<WorkspaceCatalogEntry[]> {
        const catalog: WorkspaceCatalogEntry[] = [];
        for (const entry of this.projectIndex().values()) {
            // Not a folder anyone would pick to work in.
            if (entry.workspace.kind === 'band') {
                continue;
            }
            catalog.push({
                ...entry.workspace,
                threadCount: entry.projectDirs.flatMap((dir) => this.sessionFiles(dir)).length,
                open: true,
            });
        }
        catalog.sort((a, b) => a.name.localeCompare(b.name));
        return catalog;
    }

    async listThreads(workspaceId: string): Promise<ThreadRecord[]> {
        const entry = this.projectIndex().get(workspaceId);
        if (!entry) {
            return [];
        }
        const threads: ThreadRecord[] = [];
        const files = entry.projectDirs.flatMap((dir) => this.sessionFiles(dir));
        const threadIds = new Set(files.map((filePath) => path.basename(filePath, '.jsonl')));
        for (const filePath of files) {
            const threadId = path.basename(filePath, '.jsonl');
            // Sent to the background (or otherwise carried on) as another session,
            // which has the whole conversation: that one is the thread now.
            const successor = this.continuedIn(filePath);
            if (successor && successor !== threadId && threadIds.has(successor)) {
                continue;
            }
            const updatedAt = fs.statSync(filePath).mtimeMs;
            const activity = this.threadActivity(filePath, threadId, updatedAt);
            threads.push({
                id: threadId,
                workspaceId,
                name: this.sessionTitle(filePath, threadId),
                thought: null,
                busy: activity === 'active' || activity === 'thinking',
                activity,
                updatedAt,
            });
        }
        threads.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
        return threads;
    }

    /**
     * Everything on disk that makes up a thread, for burying it: its
     * transcript, the folder beside it (subagents, tool results), and the
     * sessions it carried on from (hidden behind it in the list; with it gone
     * they'd rise again). Empty when Claude has no such thread.
     */
    threadFiles(threadId: string): string[] {
        const sessionPath = this.sessionPathForThread(threadId);
        if (!sessionPath) {
            return [];
        }
        const projectDir = path.dirname(sessionPath);
        const buried = new Set([threadId]);
        const others = this.sessionFiles(projectDir).filter((filePath) => filePath !== sessionPath);
        for (let found = true; found;) {
            found = false;
            for (const filePath of others) {
                const id = path.basename(filePath, '.jsonl');
                const successor = buried.has(id) ? null : this.continuedIn(filePath);
                if (successor && buried.has(successor)) {
                    buried.add(id);
                    found = true;
                }
            }
        }
        const files: string[] = [];
        for (const id of buried) {
            for (const candidate of [path.join(projectDir, `${id}.jsonl`), path.join(projectDir, id)]) {
                if (fs.existsSync(candidate)) {
                    files.push(candidate);
                }
            }
        }
        return files;
    }

    async getThreadThought(
        threadId: string,
        _workspacePath: string,
    ): Promise<string | null> {
        const sessionPath = this.sessionPathForThread(threadId);
        if (!sessionPath) {
            return null;
        }
        return this.readLastAssistantText(sessionPath);
    }

    async getThreadFeed(
        threadId: string,
        threadName: string,
    ): Promise<ThreadFeed> {
        const sessionPath = this.sessionPathForThread(threadId);
        const entries = sessionPath ? this.parseFeed(sessionPath) : [];
        return {
            threadId,
            threadName,
            entries: entries.slice(-16),
        };
    }

    async openWorkspace(workspacePath: string): Promise<void> {
        if (process.platform === 'darwin') {
            for (const app of editorApps) {
                try {
                    await execFileAsync('open', ['-a', app, workspacePath]);
                    return;
                } catch {
                    continue;
                }
            }
            await execFileAsync('open', [workspacePath]);
            return;
        }
        for (const cli of ['code', 'cursor']) {
            try {
                await execFileAsync(cli, ['-r', workspacePath]);
                return;
            } catch {
                continue;
            }
        }
    }

    workspaceIdForPath(folderPath: string): string {
        return isDesktopScratch(folderPath) ? bandId : this.workspaceFromPath(folderPath).id;
    }

    /** The folder a workspace id stands for, if it has sessions here. */
    pathForWorkspace(workspaceId: string): string | null {
        return this.projectIndex().get(workspaceId)?.workspace.path ?? null;
    }

    /**
     * Start a brand-new interactive session with an id chosen up front. With a
     * remote name it also shows in the Claude app (Remote Control), under
     * that name.
     */
    newSessionLaunch(sessionId: string, folderPath: string, remoteName: string | null = null): TerminalLaunch {
        return {
            command: 'claude',
            args: ['--session-id', sessionId, ...remoteControlArgs(remoteName)],
            cwd: folderPath,
            env: this.configDir ? { CLAUDE_CONFIG_DIR: this.configDir } : {},
        };
    }

    /** How to run this session interactively in an embedded terminal. */
    terminalLaunch(threadId: string, workspacePath: string, remoteName: string | null = null): TerminalLaunch {
        const sessionPath = this.sessionPathForThread(threadId);
        const cwd = (sessionPath && this.cwdFromSession(sessionPath)) || workspacePath;
        return {
            command: 'claude',
            args: ['--resume', threadId, ...remoteControlArgs(remoteName)],
            cwd,
            env: this.configDir ? { CLAUDE_CONFIG_DIR: this.configDir } : {},
        };
    }

    /**
     * Pids of running Claude processes attached to this session. Claude Code
     * writes `<config>/sessions/<pid>.json` with the session id for each one.
     */
    livePids(threadId: string): number[] {
        return this.liveSessions(threadId).map((record) => record.pid);
    }

    /**
     * What the running Claude process says it's doing: 'busy' mid-turn, 'idle'
     * at its prompt, 'running' when it doesn't say (older versions), or null
     * when nothing is running this session.
     */
    private liveState(threadId: string): LiveState {
        const records = this.liveSessions(threadId);
        if (records.length === 0) {
            return null;
        }
        if (records.some((record) => record.status === 'busy')) {
            return 'busy';
        }
        if (records.every((record) => record.status === 'idle')) {
            return 'idle';
        }
        return 'running';
    }

    private liveSessions(threadId: string): Array<{ pid: number; status?: string }> {
        const dir = path.join(this.rootDir(), 'sessions');
        if (!fs.existsSync(dir)) {
            return [];
        }
        const records: Array<{ pid: number; status?: string }> = [];
        for (const name of fs.readdirSync(dir)) {
            if (!name.endsWith('.json')) {
                continue;
            }
            try {
                const record = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) as {
                    pid?: number;
                    sessionId?: string;
                    status?: string;
                    /** Handed off to a background job (another session): no longer running this one. */
                    parkedJobId?: string;
                };
                if (record.parkedJobId) {
                    continue;
                }
                if (record.sessionId === threadId && record.pid && isPidAlive(record.pid)) {
                    records.push({ pid: record.pid, status: record.status });
                }
            } catch {
                continue;
            }
        }
        return records;
    }

    async openThread(threadId: string, workspacePath: string): Promise<void> {
        // The session's own folder: a band thread's isn't the band's.
        const sessionPath = this.sessionPathForThread(threadId);
        workspacePath = (sessionPath && this.cwdFromSession(sessionPath)) || workspacePath;
        if (process.platform === 'darwin') {
            const command = `cd ${shellQuote(workspacePath)} && claude --resume ${shellQuote(threadId)}`;
            await execFileAsync('osascript', [
                '-e',
                `tell application "Terminal" to do script ${shellQuote(command)}`,
                '-e',
                'tell application "Terminal" to activate',
            ]);
            return;
        }
        const child = spawn('claude', ['--resume', threadId], {
            cwd: workspacePath,
            detached: true,
            stdio: 'ignore',
        });
        child.unref();
    }

    private rootDir(): string {
        if (this.configDir) {
            return this.configDir;
        }
        if (process.env.CLAUDE_CONFIG_DIR) {
            return process.env.CLAUDE_CONFIG_DIR;
        }
        return path.join(os.homedir(), '.claude');
    }

    private projectsRoot(): string {
        return path.join(this.rootDir(), 'projects');
    }

    private projectIndex(): Map<string, ProjectEntry> {
        const byId = new Map<string, ProjectEntry>();
        const root = this.projectsRoot();
        if (!fs.existsSync(root)) {
            return byId;
        }
        for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
            if (!entry.isDirectory()) {
                continue;
            }
            const projectDir = path.join(root, entry.name);
            const sessions = this.sessionFiles(projectDir);
            if (!sessions.length) {
                continue;
            }
            const folderPath = this.cwdFromSession(sessions[0]!) ?? this.decodeProjectName(entry.name);
            if (isDesktopScratch(folderPath)) {
                const band = byId.get(bandId);
                if (band) {
                    band.projectDirs.push(projectDir);
                } else {
                    byId.set(bandId, {
                        workspace: {
                            id: bandId,
                            path: desktopScratchRoot,
                            name: 'Claude Horde',
                            provider: 'claude',
                            kind: 'band',
                        },
                        projectDirs: [projectDir],
                    });
                }
                continue;
            }
            const workspace = this.workspaceFromPath(folderPath);
            byId.set(workspace.id, {
                workspace,
                projectDirs: [projectDir],
            });
        }
        return byId;
    }

    private workspaceFromPath(folderPath: string): WorkspaceRecord {
        return {
            id: `${idPrefix}${createHash('md5').update(folderPath).digest('hex')}`,
            path: folderPath,
            name: path.basename(folderPath) || folderPath,
            provider: 'claude',
        };
    }

    private sessionFiles(projectDir: string): string[] {
        if (!fs.existsSync(projectDir)) {
            return [];
        }
        const files: string[] = [];
        for (const entry of fs.readdirSync(projectDir, { withFileTypes: true })) {
            if (!entry.isFile() || !entry.name.endsWith('.jsonl')) {
                continue;
            }
            files.push(path.join(projectDir, entry.name));
        }
        return files;
    }

    private sessionPathForThread(threadId: string): string | null {
        const root = this.projectsRoot();
        if (!fs.existsSync(root)) {
            return null;
        }
        for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
            if (!entry.isDirectory()) {
                continue;
            }
            const sessionPath = path.join(root, entry.name, `${threadId}.jsonl`);
            if (fs.existsSync(sessionPath)) {
                return sessionPath;
            }
        }
        return null;
    }

    private cwdFromSession(sessionPath: string): string | null {
        for (const line of this.readTailLines(sessionPath, 8 * 1024)) {
            const parsed = this.parseLine(line);
            if (parsed?.cwd) {
                return parsed.cwd;
            }
        }
        for (const line of this.readHeadLines(sessionPath, 8 * 1024)) {
            const parsed = this.parseLine(line);
            if (parsed?.cwd) {
                return parsed.cwd;
            }
        }
        return null;
    }

    private decodeProjectName(encoded: string): string {
        if (encoded.startsWith('-')) {
            return `/${encoded.slice(1).replaceAll('-', '/')}`;
        }
        return encoded.replaceAll('-', '/');
    }

    /**
     * A useful name for a session: one set with /rename, else Claude Code's
     * generated title, else the first thing asked, else its whimsical slug.
     * Titles are cached per file; later calls only read what was appended.
     */
    private sessionTitle(sessionPath: string, threadId: string): string {
        let size: number;
        try {
            size = fs.statSync(sessionPath).size;
        } catch {
            return `Session ${threadId.slice(0, 8)}`;
        }
        let cached = this.titles.get(sessionPath);
        if (!cached || size < cached.size) {
            // First look (or the file was rewritten): newest title records,
            // reading backwards until one turns up.
            cached = { size, ...this.latestTitles(sessionPath, size), fallback: null };
            if (!cached.custom && !cached.ai) {
                cached.fallback = this.fallbackTitle(sessionPath);
            }
            this.titles.set(sessionPath, cached);
        } else if (size > cached.size) {
            // Only the appended part can hold newer titles.
            for (const line of this.linesInRange(sessionPath, cached.size, size)) {
                this.noteTitle(line, cached, true);
            }
            cached.size = size;
        }
        return cached.custom ?? cached.ai ?? cached.fallback ?? `Session ${threadId.slice(0, 8)}`;
    }

    /**
     * Read whole lines backwards from `end`, a chunk at a time, until a title
     * turns up. A /rename beats an AI title even if older, so after an AI
     * title keep looking a little further back for one (Claude Code re-writes
     * renames as it goes, so a live one is normally close by).
     */
    private latestTitles(filePath: string, end: number): { custom: string | null; ai: string | null } {
        const found = { custom: null as string | null, ai: null as string | null };
        let fd: number;
        try {
            fd = fs.openSync(filePath, 'r');
        } catch {
            return found;
        }
        try {
            let pos = end;
            let carry = Buffer.alloc(0);
            let aiFoundAt: number | null = null;
            while (pos > 0 && !found.custom && (aiFoundAt === null || aiFoundAt - pos < renameLookback)) {
                const start = Math.max(0, pos - titleScanChunk);
                const chunk = Buffer.alloc(pos - start);
                fs.readSync(fd, chunk, 0, chunk.length, start);
                const joined = Buffer.concat([chunk, carry]);
                // The first line may be cut off; it's finished in the next chunk.
                const cut = start > 0 ? joined.indexOf(0x0a) : -1;
                const whole = cut >= 0 ? joined.subarray(cut + 1) : start > 0 ? Buffer.alloc(0) : joined;
                carry = cut >= 0 ? joined.subarray(0, cut) : start > 0 ? joined : Buffer.alloc(0);
                if (titleMarkers.some((marker) => whole.includes(marker))) {
                    const lines = whole.toString('utf8').split('\n');
                    for (let i = lines.length - 1; i >= 0 && !found.custom; i -= 1) {
                        this.noteTitle(lines[i]!, found, false);
                    }
                    if (found.ai && aiFoundAt === null) {
                        aiFoundAt = pos;
                    }
                }
                pos = start;
            }
        } finally {
            fs.closeSync(fd);
        }
        return found;
    }

    /** Record a title from one transcript line; `newer` lines replace older titles. */
    private noteTitle(line: string, into: { custom: string | null; ai: string | null }, newer: boolean) {
        if (!titleMarkers.some((marker) => line.includes(marker))) {
            return;
        }
        const parsed = this.parseLine(line);
        const custom = parsed?.type === 'custom-title' ? parsed.customTitle?.trim() : undefined;
        const ai = parsed?.type === 'ai-title' ? parsed.aiTitle?.trim() : undefined;
        if (custom && (newer || !into.custom)) {
            into.custom = custom;
        }
        if (ai && (newer || !into.ai)) {
            into.ai = ai;
        }
    }

    private linesInRange(filePath: string, start: number, end: number): string[] {
        const buffer = Buffer.alloc(end - start);
        const fd = fs.openSync(filePath, 'r');
        try {
            fs.readSync(fd, buffer, 0, buffer.length, start);
        } finally {
            fs.closeSync(fd);
        }
        return buffer.toString('utf8').split('\n');
    }

    /** No title yet: the first thing asked (one line, clipped), else the slug. */
    private fallbackTitle(sessionPath: string): string | null {
        let slug: string | null = null;
        for (const line of this.readHeadLines(sessionPath, 256 * 1024)) {
            const parsed = this.parseLine(line);
            if (!parsed) {
                continue;
            }
            slug ??= parsed.slug?.trim() ? parsed.slug.trim().replaceAll('-', ' ') : null;
            if (parsed.type !== 'user' || parsed.isMeta || parsed.isSidechain) {
                continue;
            }
            const text = this.contentText(parsed.message?.content).replace(/\s+/g, ' ').trim();
            if (text && !text.startsWith('<') && !text.startsWith('[Request interrupted')) {
                return text.length <= 70 ? text : `${text.slice(0, 67).trimEnd()}...`;
            }
        }
        return slug;
    }

    private threadActivity(sessionPath: string, threadId: string, updatedAt: number): ThreadActivity {
        const tail = this.readTranscriptTail(sessionPath, updatedAt);
        // Age from the last message, not the file: a running or resumed session
        // keeps appending bookkeeping lines that bump its mtime.
        return classifyActivity(tail, this.liveState(threadId), tail.at ?? updatedAt);
    }

    /**
     * Claude Code transcripts differ from Cursor's: tool results come back as
     * `user` lines, each content block is its own line, and slash commands /
     * interrupts are logged as user text. Normalise to Cursor's tail kinds.
     */
    private readTranscriptTail(sessionPath: string, updatedAt: number): TranscriptTail & {
        /** When the deciding message was written (ms), if the line says. */
        at?: number;
    } {
        for (const line of this.readTailLines(sessionPath, 48 * 1024)) {
            const parsed = this.parseLine(line);
            if (!parsed || parsed.isMeta || parsed.isSidechain) {
                continue;
            }
            const role = parsed.message?.role;
            const content = parsed.message?.content;
            const stamp = parsed.timestamp ? Date.parse(parsed.timestamp) : NaN;
            const at = Number.isFinite(stamp) ? stamp : undefined;
            if (parsed.type === 'user' || role === 'user') {
                if (this.hasPart(content, 'tool_result')) {
                    // Tool finished; the agent is mid-turn and about to continue.
                    return { kind: 'assistant', working: true, at };
                }
                const text = this.contentText(content).trim();
                if (turnEndedUserPrefixes.some((prefix) => text.startsWith(prefix))) {
                    return { kind: 'turn_ended', at };
                }
                return { kind: 'user', at };
            }
            if (parsed.type === 'assistant' || role === 'assistant') {
                if (this.hasToolUse(content)) {
                    return { kind: 'assistant', working: true, at };
                }
                const stopReason = parsed.message?.stop_reason;
                if (stopReason && endedStopReasons.has(stopReason)) {
                    return { kind: 'assistant', working: false, at };
                }
                const lastPart = Array.isArray(content) ? content.at(-1)?.type : undefined;
                if (lastPart === 'thinking' || lastPart === 'redacted_thinking') {
                    return { kind: 'assistant', working: true, at };
                }
                return {
                    kind: 'assistant',
                    working: !stopReason && Date.now() - (at ?? updatedAt) < streamingGraceMs,
                    at,
                };
            }
        }
        return { kind: 'unknown' };
    }

    private hasPart(
        content: string | Array<{ type?: string }> | undefined,
        type: string,
    ): boolean {
        return Array.isArray(content) && content.some((part) => part.type === type);
    }

    private readLastAssistantText(sessionPath: string): string | null {
        for (const line of this.readTailLines(sessionPath, 48 * 1024)) {
            const parsed = this.parseLine(line);
            if (!parsed) {
                continue;
            }
            const isAssistant = parsed.type === 'assistant'
                || parsed.message?.role === 'assistant';
            if (!isAssistant) {
                continue;
            }
            const text = this.contentText(parsed.message?.content).trim();
            if (text) {
                return this.clipThought(text);
            }
        }
        return null;
    }

    private parseFeed(sessionPath: string): ThreadFeedEntry[] {
        const entries: ThreadFeedEntry[] = [];
        const lines = fs.readFileSync(sessionPath, 'utf8').split('\n');
        for (const [index, line] of lines.entries()) {
            const parsed = this.parseLine(line);
            if (!parsed) {
                continue;
            }
            const role = parsed.type === 'user' || parsed.message?.role === 'user'
                ? 'user'
                : parsed.type === 'assistant' || parsed.message?.role === 'assistant'
                    ? 'assistant'
                    : null;
            if (!role) {
                continue;
            }
            if (role === 'user' && parsed.isMeta) {
                continue;
            }
            const parts = Array.isArray(parsed.message?.content)
                ? parsed.message.content
                : [];
            const texts: string[] = [];
            const steps: ThreadFeedStep[] = [];
            if (typeof parsed.message?.content === 'string') {
                const text = parsed.message.content.trim();
                if (text) {
                    texts.push(text);
                }
            }
            for (const part of parts) {
                if (part.type === 'text' && part.text?.trim()) {
                    texts.push(part.text.trim());
                    continue;
                }
                if (part.type === 'tool_use' && part.name) {
                    steps.push({
                        name: this.toolStepName(part.name),
                        detail: this.toolStepDetail(part.name, part.input ?? {}),
                    });
                }
            }
            const text = texts.join('\n').trim() || null;
            if (!text && !steps.length) {
                continue;
            }
            entries.push({
                id: `${path.basename(sessionPath)}-${index}`,
                role,
                text,
                steps,
            });
        }
        return entries;
    }

    /** `mcp__flight-booking__get_session` → `flight-booking get_session`. */
    private toolStepName(name: string): string {
        const match = /^mcp__(.+?)__(.+)$/.exec(name);
        return match ? `${match[1]} ${match[2]}` : name;
    }

    private toolStepDetail(name: string, input: Record<string, unknown>): string {
        if (name === 'Bash' || name === 'Shell') {
            const description = typeof input.description === 'string' ? input.description : '';
            const command = typeof input.command === 'string' ? input.command : '';
            return this.clipThought(description || command);
        }
        if (name === 'Read' || name === 'Write' || name === 'Edit' || name === 'NotebookEdit') {
            const filePath = typeof input.file_path === 'string'
                ? input.file_path
                : typeof input.path === 'string'
                    ? input.path
                    : '';
            return filePath ? path.basename(filePath) : '';
        }
        if (name === 'Grep') {
            const pattern = typeof input.pattern === 'string' ? input.pattern : '';
            return this.clipThought(pattern);
        }
        if (name === 'Glob') {
            const pattern = typeof input.pattern === 'string'
                ? input.pattern
                : typeof input.glob_pattern === 'string'
                    ? input.glob_pattern
                    : '';
            return this.clipThought(pattern);
        }
        if (typeof input.path === 'string') {
            return path.basename(input.path);
        }
        if (typeof input.file_path === 'string') {
            return path.basename(input.file_path);
        }
        return '';
    }

    private contentText(
        content: string | Array<{ type?: string; text?: string }> | undefined,
    ): string {
        if (!content) {
            return '';
        }
        if (typeof content === 'string') {
            return content;
        }
        const texts: string[] = [];
        for (const part of content) {
            if (part.type === 'text' && part.text?.trim()) {
                texts.push(part.text.trim());
            }
        }
        return texts.join('\n');
    }

    private hasToolUse(
        content: string | Array<{ type?: string }> | undefined,
    ): boolean {
        if (!Array.isArray(content)) {
            return false;
        }
        for (const part of content) {
            if (part.type === 'tool_use') {
                return true;
            }
        }
        return false;
    }

    private parseLine(line: string): SessionLine | null {
        const trimmed = line.trim();
        if (!trimmed) {
            return null;
        }
        try {
            return JSON.parse(trimmed) as SessionLine;
        } catch {
            return null;
        }
    }

    /**
     * The session this one carried on in, if it was handed off: Claude Code ends a
     * session it sends to the background (or forks to continue) with a
     * `continued-in` record naming the new session.
     */
    private continuedIn(sessionPath: string): string | null {
        for (const line of this.readTailLines(sessionPath, 16 * 1024)) {
            if (!line.includes('"continued-in"')) {
                continue;
            }
            try {
                const record = JSON.parse(line) as { type?: string; continuedInSessionId?: string };
                if (record.type === 'continued-in' && record.continuedInSessionId) {
                    return record.continuedInSessionId;
                }
            } catch {
                continue;
            }
        }
        return null;
    }

    private readTailLines(filePath: string, maxBytes: number): string[] {
        const stat = fs.statSync(filePath);
        const size = Math.min(stat.size, maxBytes);
        const buffer = Buffer.alloc(size);
        const fd = fs.openSync(filePath, 'r');
        fs.readSync(fd, buffer, 0, size, Math.max(0, stat.size - size));
        fs.closeSync(fd);
        const lines = buffer.toString('utf8').split('\n');
        const result: string[] = [];
        for (let index = lines.length - 1; index >= 0; index -= 1) {
            const line = lines[index];
            if (line?.trim()) {
                result.push(line);
            }
        }
        return result;
    }

    private readHeadLines(filePath: string, maxBytes: number): string[] {
        const stat = fs.statSync(filePath);
        const size = Math.min(stat.size, maxBytes);
        const buffer = Buffer.alloc(size);
        const fd = fs.openSync(filePath, 'r');
        fs.readSync(fd, buffer, 0, size, 0);
        fs.closeSync(fd);
        return buffer.toString('utf8').split('\n').filter((line) => line.trim());
    }

    private clipThought(text: string): string {
        const compact = text.replace(/\s+/g, ' ').trim();
        if (compact.length <= 160) {
            return compact;
        }
        return `${compact.slice(0, 157)}...`;
    }

}

function isDesktopScratch(folderPath: string): boolean {
    return folderPath.startsWith(desktopScratchRoot + path.sep);
}

function shellQuote(value: string): string {
    return `'${value.replaceAll("'", `'"'"'`)}'`;
}

function isPidAlive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

/** Remote Control: the session also shows in the Claude app (and on claude.ai/code), under this name. */
function remoteControlArgs(remoteName: string | null): string[] {
    return remoteName ? ['--remote-control', remoteName] : [];
}
