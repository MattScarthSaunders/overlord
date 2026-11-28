import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { nameFromSeed } from '../personality/names.js';
import { messageCost } from './ClaudeUsage.js';
import { xpFor } from './Pricing.js';

/**
 * The hall of fame (a level 25 reward): the camp's most remarkable threads,
 * read from every transcript on disk, Claude Code's and the Cursor CLI's.
 *
 * - Longest: thread start to its last interaction (a prompt or a reply,
 *   either way), so a thread left open for a week doesn't count the week.
 * - Priciest: its tokens at list price, subagents included (Claude only:
 *   Cursor keeps no token counts on disk).
 * - Shortest: the same span, for threads that got at least one reply.
 * - Chattiest: how many times the human spoke and the agent answered.
 * - The Spider: the most workspaces touched (folders agents were started
 *   in), then the most directories (its working folders and every folder
 *   holding a file it read, wrote or searched).
 *
 * Reading everything takes a few seconds, so each thread's numbers are kept
 * in `hall-of-fame.json` and only read again when its files change.
 */

export type AwardId = 'longest' | 'priciest' | 'shortest' | 'chattiest' | 'spider';

export type Award = {
    id: AwardId;
    /** The goofy title it's awarded under. */
    title: string;
    /** What it's for, in a few words. */
    for: string;
    goblinName: string;
    threadId: string;
    threadTitle: string | null;
    provider: 'claude' | 'cursor';
    /** The folder its agent ran in (the last part of the path). */
    workspace: string | null;
    stats: Array<{ label: string; value: string }>;
};

export type HallOfFameResult = {
    awards: Award[];
    /** How many threads were in the running. */
    threads: number;
    at: number;
};

type ThreadStats = {
    id: string;
    provider: 'claude' | 'cursor';
    title: string | null;
    cwd: string | null;
    startedAt: number | null;
    lastAt: number | null;
    /** Null for Cursor: no token counts on disk. */
    dollars: number | null;
    /** The human said something and the agent answered. */
    exchanges: number;
    directories: string[];
};

type Cache = {
    version: number;
    threads: Record<string, { signature: string; stats: ThreadStats }>;
};

const cacheVersion = 3;
const freshForMs = 5 * 60_000;

export class HallOfFame {
    private last: HallOfFameResult | null = null;
    private running: Promise<HallOfFameResult> | null = null;

    constructor(
        private cacheFile: string,
        /** Where Claude Code keeps its transcripts (null while Claude is off in Settings). */
        private claudeProjectsRoot: () => string | null,
        /** Folders whose threads aren't goblins (the overlord's own). */
        private hiddenFolders: () => string[],
    ) {}

    /** The awards, read again if they're more than a few minutes old. */
    get(): Promise<HallOfFameResult> {
        if (this.last && Date.now() - this.last.at < freshForMs) {
            return Promise.resolve(this.last);
        }
        this.running ??= this.compute().then((result) => {
            this.last = result;
            return result;
        }).finally(() => {
            this.running = null;
        });
        return this.running;
    }

    private async compute(): Promise<HallOfFameResult> {
        const cache = this.readCache();
        const next: Cache = { version: cacheVersion, threads: {} };
        const threads: ThreadStats[] = [];
        const unplaced = new Map<ThreadStats, string>();
        const claudeRoot = this.claudeProjectsRoot();
        const sources = [...(claudeRoot ? claudeThreadFiles(claudeRoot) : []), ...cursorThreadFiles()];
        const cursorMeta = sources.some((source) => source.provider === 'cursor') ? readCursorMeta() : new Map<string, CursorMeta>();
        for (const source of sources) {
            const signature = [
                ...source.files.map((file) => `${file.size}:${Math.round(file.mtimeMs)}`),
                // A Cursor chat's record (its title and times) can change on its own.
                ...(source.provider === 'cursor' ? [JSON.stringify(cursorMeta.get(source.id) ?? null)] : []),
            ].join(',');
            const key = `${source.provider}:${source.id}`;
            let stats = cache.threads[key]?.signature === signature ? cache.threads[key]!.stats : null;
            if (!stats) {
                try {
                    stats = source.provider === 'claude'
                        ? await readClaudeThread(source)
                        : await readCursorThread(source, cursorMeta.get(source.id));
                } catch {
                    continue;
                }
            }
            next.threads[key] = { signature, stats };
            threads.push(stats);
            if (!stats.cwd && source.project) {
                unplaced.set(stats, source.project);
            }
        }
        this.writeCache(next);
        // Cursor chats with no record of their folder: their transcripts'
        // project folder is named after it (slashes as dashes), so match it
        // against the folders other threads ran in.
        const byProject = new Map(threads.filter((t) => t.cwd).map((t) => [cursorProjectName(t.cwd!), t.cwd!]));
        for (const [stats, project] of unplaced) {
            stats.cwd = byProject.get(project) ?? null;
        }
        const hidden = this.hiddenFolders().map((folder) => path.resolve(folder));
        const goblins = threads.filter((thread) => !thread.cwd || !hidden.some((folder) => isUnder(thread.cwd!, folder)));
        return { awards: pickAwards(goblins), threads: goblins.length, at: Date.now() };
    }

    private readCache(): Cache {
        try {
            const cache = JSON.parse(fs.readFileSync(this.cacheFile, 'utf8')) as Cache;
            if (cache.version === cacheVersion && cache.threads) {
                return cache;
            }
        } catch {
            // None yet, or unreadable: read everything.
        }
        return { version: cacheVersion, threads: {} };
    }

    private writeCache(cache: Cache) {
        try {
            fs.writeFileSync(this.cacheFile, JSON.stringify(cache));
        } catch {
            // Read it all again next time.
        }
    }
}

// ---------------------------------------------------------------------------
// Picking the winners.

function pickAwards(threads: ThreadStats[]): Award[] {
    const span = (thread: ThreadStats) => (thread.startedAt !== null && thread.lastAt !== null ? thread.lastAt - thread.startedAt : null);
    const answered = threads.filter((thread) => thread.exchanges > 0 && (span(thread) ?? 0) > 0);
    const best = <T>(list: T[], score: (item: T) => number): T | null => list.reduce<T | null>(
        (top, item) => (top === null || score(item) > score(top) ? item : top),
        null,
    );
    const roots = workspaceRoots(threads);
    const awards: Award[] = [];
    const award = (id: AwardId, title: string, what: string, thread: ThreadStats | null, stats: (thread: ThreadStats) => Award['stats']) => {
        if (!thread) {
            return;
        }
        awards.push({
            id,
            title,
            for: what,
            goblinName: nameFromSeed(thread.id),
            threadId: thread.id,
            threadTitle: thread.title,
            provider: thread.provider,
            workspace: thread.cwd ? path.basename(thread.cwd) : null,
            stats: stats(thread),
        });
    };

    award('longest', 'Old Ironbottom', 'The longest-running thread', best(answered, (t) => span(t)!), (t) => [
        { label: 'Ran for', value: duration(span(t)!) },
        day(t.startedAt!) === day(t.lastAt!)
            ? { label: 'On', value: day(t.startedAt!) }
            : { label: 'From', value: `${day(t.startedAt!)} to ${day(t.lastAt!)}` },
        { label: 'Back-and-forths', value: count(t.exchanges) },
    ]);
    award('priciest', 'The Golden Gullet', 'The most expensive thread', best(threads.filter((t) => (t.dollars ?? 0) > 0), (t) => t.dollars!), (t) => [
        { label: 'Ate', value: `$${t.dollars!.toFixed(2)} of tokens` },
        { label: 'Worth', value: `${count(Math.round(xpFor(t.dollars!)))} XP` },
        ...(span(t) !== null ? [{ label: 'Over', value: duration(span(t)!) }] : []),
    ]);
    award('shortest', 'Speedy Blinkwick', 'The shortest thread', best(answered, (t) => -span(t)!), (t) => [
        { label: 'Done in', value: duration(span(t)!) },
        { label: 'Back-and-forths', value: count(t.exchanges) },
        ...(t.dollars !== null ? [{ label: 'Cost', value: `$${t.dollars.toFixed(2)}` }] : []),
    ]);
    award('chattiest', 'Chatterfangs the Gabbler', 'The most back-and-forth', best(threads.filter((t) => t.exchanges > 0), (t) => t.exchanges), (t) => [
        { label: 'Back-and-forths', value: count(t.exchanges) },
        ...(span(t) ? [{ label: 'Over', value: duration(span(t)!) }] : []),
    ]);
    const reach = (t: ThreadStats) => workspacesTouched(t, roots).size;
    award('spider', 'The Spider', 'Touched the most workspaces and directories',
        best(threads.filter((t) => t.directories.length > 0), (t) => reach(t) * 1e6 + t.directories.length),
        (t) => {
            const touched = [...workspacesTouched(t, roots)].map((root) => path.basename(root));
            return [
                { label: 'Workspaces', value: count(touched.length) },
                { label: 'Directories', value: count(t.directories.length) },
                ...(touched.length > 1 ? [{ label: 'Including', value: listSome(touched) }] : []),
            ];
        });
    return awards;
}

/** Every folder an agent was started in: what counts as a workspace. */
function workspaceRoots(threads: ThreadStats[]): string[] {
    const home = os.homedir();
    const roots = new Set<string>();
    for (const thread of threads) {
        // The home folder isn't a workspace (everything's under it).
        if (thread.cwd && thread.cwd !== home && thread.cwd !== '/') {
            roots.add(thread.cwd);
        }
    }
    return [...roots];
}

/** The workspaces a thread reached into: the deepest root above each directory it touched. */
function workspacesTouched(thread: ThreadStats, roots: string[]): Set<string> {
    const touched = new Set<string>();
    for (const dir of thread.directories) {
        let deepest: string | null = null;
        for (const root of roots) {
            if (isUnder(dir, root) && (!deepest || root.length > deepest.length)) {
                deepest = root;
            }
        }
        if (deepest) {
            touched.add(deepest);
        }
    }
    return touched;
}

/** How the Cursor CLI names a folder's project (`projects/<name>/agent-transcripts`). */
function cursorProjectName(folder: string): string {
    return folder.replace(/^\//, '').replaceAll('/', '-');
}

/** A title from the first thing asked, when the thread has none. */
function titleFrom(prompt: string): string {
    // Cursor wraps the prompt: <timestamp>...</timestamp><user_query>...</user_query>.
    const query = /<user_query>([\s\S]*?)<\/user_query>/.exec(prompt)?.[1] ?? prompt.replace(/<timestamp>[\s\S]*?<\/timestamp>/g, '');
    const text = query.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return text.length > 60 ? `${text.slice(0, 57).trimEnd()}...` : text;
}

function isUnder(dir: string, root: string): boolean {
    return dir === root || dir.startsWith(root.endsWith(path.sep) ? root : root + path.sep);
}

function duration(ms: number): string {
    const seconds = Math.round(ms / 1000);
    if (seconds < 90) {
        return `${seconds} second${seconds === 1 ? '' : 's'}`;
    }
    const minutes = Math.round(seconds / 60);
    if (minutes < 90) {
        return `${minutes} minutes`;
    }
    const hours = ms / 3_600_000;
    if (hours < 48) {
        return `${hours.toFixed(1).replace(/\.0$/, '')} hours`;
    }
    return `${(hours / 24).toFixed(1).replace(/\.0$/, '')} days`;
}

function day(at: number): string {
    return new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function count(n: number): string {
    return n.toLocaleString('en-US');
}

function listSome(names: string[]): string {
    const shown = names.slice(0, 4).join(', ');
    return names.length > 4 ? `${shown} and ${names.length - 4} more` : shown;
}

// ---------------------------------------------------------------------------
// Reading threads.

type SourceFile = { path: string; size: number; mtimeMs: number; birthtimeMs: number };
type ThreadSource = { id: string; provider: 'claude' | 'cursor'; files: SourceFile[]; project?: string };

function statFile(filePath: string): SourceFile | null {
    try {
        const stat = fs.statSync(filePath);
        return { path: filePath, size: stat.size, mtimeMs: stat.mtimeMs, birthtimeMs: stat.birthtimeMs };
    } catch {
        return null;
    }
}

function listDir(dir: string): fs.Dirent[] {
    try {
        return fs.readdirSync(dir, { withFileTypes: true });
    } catch {
        return [];
    }
}

/** `projects/<project>/<id>.jsonl`, plus its subagents' `<id>/subagents/*.jsonl`. */
function claudeThreadFiles(root: string): ThreadSource[] {
    const sources: ThreadSource[] = [];
    for (const project of listDir(root)) {
        if (!project.isDirectory()) {
            continue;
        }
        const projectDir = path.join(root, project.name);
        for (const entry of listDir(projectDir)) {
            if (!entry.isFile() || !entry.name.endsWith('.jsonl')) {
                continue;
            }
            const id = entry.name.slice(0, -'.jsonl'.length);
            const main = statFile(path.join(projectDir, entry.name));
            if (!main) {
                continue;
            }
            const subagentDir = path.join(projectDir, id, 'subagents');
            const subagents = listDir(subagentDir)
                .filter((sub) => sub.isFile() && sub.name.endsWith('.jsonl'))
                .map((sub) => statFile(path.join(subagentDir, sub.name)))
                .filter((file): file is SourceFile => file !== null)
                .sort((a, b) => a.path.localeCompare(b.path));
            sources.push({ id, provider: 'claude', files: [main, ...subagents] });
        }
    }
    return sources;
}

/** The Cursor CLI's `~/.cursor/projects/<project>/agent-transcripts/<id>/<id>.jsonl`. */
function cursorThreadFiles(): ThreadSource[] {
    const root = path.join(os.homedir(), '.cursor', 'projects');
    const sources: ThreadSource[] = [];
    for (const project of listDir(root)) {
        const transcripts = path.join(root, project.name, 'agent-transcripts');
        for (const entry of listDir(transcripts)) {
            const file = entry.isDirectory()
                ? statFile(path.join(transcripts, entry.name, `${entry.name}.jsonl`))
                : entry.name.endsWith('.jsonl') ? statFile(path.join(transcripts, entry.name)) : null;
            if (file) {
                sources.push({ id: entry.name.replace(/\.jsonl$/, ''), provider: 'cursor', files: [file], project: project.name });
            }
        }
    }
    return sources;
}

type CursorMeta = { title?: string; createdAtMs?: number; updatedAtMs?: number; cwd?: string };

/** `~/.cursor/chats/<hash>/<id>/meta.json`: each chat's title, times and folder. */
function readCursorMeta(): Map<string, CursorMeta> {
    const root = path.join(os.homedir(), '.cursor', 'chats');
    const metas = new Map<string, CursorMeta>();
    for (const hash of listDir(root)) {
        for (const chat of listDir(path.join(root, hash.name))) {
            try {
                const meta = JSON.parse(fs.readFileSync(path.join(root, hash.name, chat.name, 'meta.json'), 'utf8')) as CursorMeta;
                metas.set(chat.name, meta);
            } catch {
                // No meta for this one.
            }
        }
    }
    return metas;
}

async function eachLine(file: string, onLine: (line: string) => void) {
    const stream = fs.createReadStream(file, { encoding: 'utf8' });
    const lines = readline.createInterface({ input: stream, crlfDelay: Infinity });
    try {
        for await (const line of lines) {
            onLine(line);
        }
    } finally {
        lines.close();
        stream.destroy();
    }
}

/** Where a tool reached: the folder of a file, or a folder searched. */
function toolDirectory(input: Record<string, unknown> | undefined, cwd: string | null): string[] {
    if (!input) {
        return [];
    }
    const dirs: string[] = [];
    for (const [key, isFile] of [['file_path', true], ['notebook_path', true], ['path', null], ['target_directory', false]] as const) {
        const value = input[key];
        if (typeof value !== 'string' || !value) {
            continue;
        }
        const full = path.isAbsolute(value) ? value : cwd ? path.resolve(cwd, value) : null;
        if (!full) {
            continue;
        }
        // `path` is a file or a folder: a dot in the last part means a file.
        const file = isFile ?? /\.[^/]+$/.test(path.basename(full));
        dirs.push(path.normalize(file ? path.dirname(full) : full));
    }
    return dirs;
}

type ClaudeLine = {
    type?: string;
    timestamp?: string;
    cwd?: string;
    isMeta?: boolean;
    isSidechain?: boolean;
    requestId?: string;
    aiTitle?: string;
    customTitle?: string;
    message?: {
        id?: string;
        model?: string;
        usage?: Record<string, unknown>;
        content?: string | Array<{ type?: string; text?: string; input?: Record<string, unknown> }>;
    };
};

/** Something the human typed (not a tool's result, a slash command's output or a notice). */
function isHumanPrompt(line: ClaudeLine): boolean {
    if (line.type !== 'user' || line.isMeta || line.isSidechain) {
        return false;
    }
    const content = line.message?.content;
    const text = typeof content === 'string'
        ? content
        : content?.find((block) => block.type === 'text')?.text ?? null;
    if (text === null || (Array.isArray(content) && content.some((block) => block.type === 'tool_result'))) {
        return false;
    }
    const trimmed = text.trimStart();
    return trimmed.length > 0 && !/^<(command-|local-command|task-notification|system-reminder)/.test(trimmed)
        && !trimmed.startsWith('[Request interrupted');
}

async function readClaudeThread(source: ThreadSource): Promise<ThreadStats> {
    const stats: ThreadStats = {
        id: source.id, provider: 'claude', title: null, cwd: null,
        startedAt: null, lastAt: null, dollars: 0, exchanges: 0, directories: [],
    };
    const directories = new Set<string>();
    const priced = new Set<string>();
    let aiTitle: string | null = null;
    let customTitle: string | null = null;
    let firstPrompt: string | null = null;
    const [main, ...subagents] = source.files;

    const price = (line: ClaudeLine) => {
        const message = line.message;
        if (line.type !== 'assistant' || !message?.usage || !message.model || message.model === '<synthetic>') {
            return;
        }
        // A reply is written as several lines sharing its usage: count it once.
        const key = `${message.id ?? ''}:${line.requestId ?? ''}`;
        if (key !== ':' && priced.has(key)) {
            return;
        }
        priced.add(key);
        stats.dollars! += messageCost(message as Parameters<typeof messageCost>[0]).dollars;
    };
    const reach = (line: ClaudeLine) => {
        if (line.cwd) {
            directories.add(path.normalize(line.cwd));
        }
        const content = line.message?.content;
        if (line.type === 'assistant' && Array.isArray(content)) {
            for (const block of content) {
                if (block.type === 'tool_use') {
                    for (const dir of toolDirectory(block.input, line.cwd ?? stats.cwd)) {
                        directories.add(dir);
                    }
                }
            }
        }
    };

    let lastSpeaker: 'human' | 'agent' | null = null;
    await eachLine(main!.path, (raw) => {
        if (!raw.startsWith('{')) {
            return;
        }
        let line: ClaudeLine;
        try {
            line = JSON.parse(raw) as ClaudeLine;
        } catch {
            return;
        }
        if (line.type === 'ai-title' && line.aiTitle) {
            aiTitle = line.aiTitle.trim();
        } else if (line.type === 'custom-title' && line.customTitle) {
            customTitle = line.customTitle.trim();
        }
        if (line.type !== 'user' && line.type !== 'assistant') {
            return;
        }
        if (line.cwd && !stats.cwd) {
            stats.cwd = line.cwd;
        }
        price(line);
        reach(line);
        const human = isHumanPrompt(line);
        const agent = line.type === 'assistant' && line.message?.model !== '<synthetic>';
        if (!human && !agent) {
            return;
        }
        if (agent && lastSpeaker === 'human') {
            stats.exchanges += 1;
        }
        if (human && firstPrompt === null) {
            const content = line.message?.content;
            firstPrompt = typeof content === 'string' ? content : content?.find((block) => block.type === 'text')?.text ?? null;
        }
        lastSpeaker = human ? 'human' : 'agent';
        const at = Date.parse(line.timestamp ?? '');
        if (Number.isFinite(at)) {
            stats.startedAt ??= at;
            stats.lastAt = at;
        }
    });
    // Its subagents' work is its work: their cost and their reach.
    for (const file of subagents) {
        await eachLine(file.path, (raw) => {
            if (!raw.includes('"assistant"') && !raw.includes('"cwd"')) {
                return;
            }
            try {
                const line = JSON.parse(raw) as ClaudeLine;
                price(line);
                reach(line);
            } catch {
                // Half-written.
            }
        });
    }
    stats.title = customTitle ?? aiTitle ?? (firstPrompt ? titleFrom(firstPrompt) : null);
    stats.directories = [...directories];
    return stats;
}

type CursorLine = {
    role?: string;
    message?: { content?: Array<{ type?: string; text?: string; input?: Record<string, unknown> }> };
};

async function readCursorThread(source: ThreadSource, meta: CursorMeta | undefined): Promise<ThreadStats> {
    const file = source.files[0]!;
    // Cursor's transcript lines carry no times: only the chat's own record
    // does (without one, it's left out of the awards that need times).
    const timed = Boolean(meta?.createdAtMs && meta.updatedAtMs);
    const stats: ThreadStats = {
        id: source.id, provider: 'cursor', title: meta?.title?.trim() || null, cwd: meta?.cwd ?? null,
        startedAt: timed ? meta!.createdAtMs! : null,
        lastAt: timed ? meta!.updatedAtMs! : null,
        dollars: null, exchanges: 0, directories: [],
    };
    let firstPrompt: string | null = null;
    const directories = new Set<string>(stats.cwd ? [path.normalize(stats.cwd)] : []);
    let lastSpeaker: 'human' | 'agent' | null = null;
    await eachLine(file.path, (raw) => {
        let line: CursorLine;
        try {
            line = JSON.parse(raw) as CursorLine;
        } catch {
            return;
        }
        if (line.role === 'user') {
            lastSpeaker = 'human';
            firstPrompt ??= line.message?.content?.find((block) => block.type === 'text')?.text ?? null;
        } else if (line.role === 'assistant') {
            if (lastSpeaker === 'human') {
                stats.exchanges += 1;
            }
            lastSpeaker = 'agent';
            for (const block of line.message?.content ?? []) {
                if (block.type === 'tool_use') {
                    for (const dir of toolDirectory(block.input, stats.cwd)) {
                        directories.add(dir);
                    }
                }
            }
        }
    });
    stats.directories = [...directories];
    stats.title ??= firstPrompt ? titleFrom(firstPrompt) : null;
    return stats;
}
