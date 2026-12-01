import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ThreadFeed, ThreadFeedEntry, ThreadFeedStep, WorkspaceCatalogEntry } from '../Api.js';
import type { WatchTarget } from '../LiveWatcher.js';
import type { AntigravityStartedThread } from '../personality/PersonalityStore.js';
import type { TerminalLaunch } from '../TerminalManager.js';
import { classifyActivity } from './activity.js';
import {
    AntigravityHub,
    antigravityHome,
    type AntigravityConversation,
    type AntigravityStep,
} from './AntigravityHub.js';
import { CloudChatProcess } from './CursorCloudChat.js';
import { openReadonlyDb } from './SqliteRead.js';
import { bandWorkspaceId, type ThreadRecord, type WorkspaceRecord } from './types.js';

/**
 * Antigravity: Google's agent app. Its conversations are listed from
 * `~/.gemini/antigravity/conversation_summaries.db` (title, folders, run
 * status, times), so the camps still show them while the app's closed.
 * Reading one and talking to it go through the running app (AntigravityHub),
 * so a thread opens as a chat in its terminal (there's no CLI to run), and
 * whatever's said there is said in the Antigravity app too.
 *
 * A conversation in a folder the app knows of joins that folder's camp; one
 * with none joins Antigravity's band. Antigravity can't be told a folder
 * from outside, so one started here for a folder is remembered against it
 * (the store), and the agent is told which folder it is with the first
 * message.
 */

const idPrefix = 'antigravity:';
const bandId = bandWorkspaceId('antigravity');
const listCacheMs = 1500;
// The app's own list (archived ones left out) is asked for at most this often.
const liveCacheMs = 5000;
const runningStates = new Set(['RUN_STATE_RUNNING', 'RUN_STATE_CANCELLING', 'CASCADE_RUN_STATUS_RUNNING']);

type SummaryRow = {
    id: string;
    title: string;
    preview: string;
    modified: string;
    input: string;
    uris: string;
    status: string;
    parent: string;
    busy: number;
    killed: number;
};

export class AntigravityAdapter {

    private readonly hub = new AntigravityHub();
    private started: Record<string, AntigravityStartedThread> = {};
    private rows: SummaryRow[] = [];
    private rowsAt = 0;
    private live: { at: number; byId: Map<string, AntigravityConversation> | null } = { at: 0, byId: null };

    /** @param onBriefed the agent's been told its folder: remember that (the store). */
    constructor(private readonly onBriefed: (threadId: string, thread: AntigravityStartedThread) => void) {}

    setStarted(started: Record<string, AntigravityStartedThread>) {
        this.started = started;
    }

    hubApi(): AntigravityHub {
        return this.hub;
    }

    ownsWorkspace(workspaceId: string): boolean {
        return workspaceId.startsWith(idPrefix);
    }

    ownsThread(threadId: string): boolean {
        return threadId in this.started || this.summaryRows().some((row) => row.id === threadId);
    }

    workspaceIdForPath(folder: string | null): string {
        return folder ? `${idPrefix}${createHash('md5').update(folder).digest('hex')}` : bandId;
    }

    pathForWorkspace(workspaceId: string): string | null {
        if (workspaceId === bandId) {
            return null;
        }
        for (const row of this.summaryRows()) {
            const folder = this.folderOf(row.id, row.uris);
            if (folder && this.workspaceIdForPath(folder) === workspaceId) {
                return folder;
            }
        }
        for (const thread of Object.values(this.started)) {
            if (this.workspaceIdForPath(thread.folder) === workspaceId) {
                return thread.folder;
            }
        }
        return null;
    }

    /** The summaries database changes as conversations do; each one's transcript is `conversations/<id>.pb`. */
    watchTargets(): WatchTarget[] {
        return [
            {
                root: antigravityHome(),
                recursive: true,
                match: (relativePath) => {
                    const conversation = /^conversations\/([0-9a-f-]{36})\.pb$/i.exec(relativePath);
                    if (conversation) {
                        return conversation[1]!;
                    }
                    return relativePath.startsWith('conversation_summaries.db') ? null : undefined;
                },
            },
        ];
    }

    async listWorkspaces(): Promise<WorkspaceRecord[]> {
        const byId = new Map<string, WorkspaceRecord>();
        for (const thread of await this.threads()) {
            const id = this.workspaceIdForPath(thread.folder);
            if (byId.has(id)) {
                continue;
            }
            byId.set(id, thread.folder
                ? { id, path: thread.folder, name: path.basename(thread.folder) || thread.folder, provider: 'antigravity' }
                : { id, path: path.join(antigravityHome(), 'horde'), name: 'Antigravity Horde', provider: 'antigravity', kind: 'band' });
        }
        return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
    }

    async listCatalogWorkspaces(): Promise<WorkspaceCatalogEntry[]> {
        const threads = await this.threads();
        return (await this.listWorkspaces())
            .filter((workspace) => workspace.kind !== 'band')
            .map((workspace) => ({
                ...workspace,
                threadCount: threads.filter((thread) => this.workspaceIdForPath(thread.folder) === workspace.id).length,
                open: true,
            }));
    }

    async listThreads(workspaceId: string): Promise<ThreadRecord[]> {
        return (await this.threads())
            .filter((thread) => this.workspaceIdForPath(thread.folder) === workspaceId)
            .map((thread) => ({ ...thread.record, workspaceId }))
            .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
    }

    async getThreadThought(threadId: string): Promise<string | null> {
        if (!this.hub.isOpen()) {
            return null;
        }
        try {
            const entries = feedFromSteps(await this.hub.steps(threadId));
            const last = [...entries].reverse().find((entry) => entry.role === 'assistant' && entry.text);
            return last?.text ? clip(last.text) : null;
        } catch {
            return null;
        }
    }

    async getThreadFeed(threadId: string, threadName: string): Promise<ThreadFeed> {
        let entries: ThreadFeedEntry[] = [];
        if (this.hub.isOpen()) {
            entries = feedFromSteps(await this.hub.steps(threadId).catch(() => []));
        }
        return { threadId, threadName, entries: entries.slice(-16) };
    }

    /** A new conversation in the Antigravity app; returns its id. */
    async createThread(title: string): Promise<string> {
        const conversation = await this.hub.createConversation(title);
        return conversation.id;
    }

    /** The conversation in the thread's terminal: a chat with it, through the app. */
    terminalLaunch(threadId: string, workspacePath: string, firstMessage: string | null = null): TerminalLaunch {
        const row = this.summaryRows().find((entry) => entry.id === threadId);
        const folder = this.folderOf(threadId, row?.uris ?? '');
        const startedHere = this.started[threadId];
        const hub = this.hub;
        return {
            command: '',
            args: [],
            cwd: folder ?? os.homedir(),
            virtual: (cols) => new CloudChatProcess({
                title: row?.title || 'Antigravity conversation',
                where: startedHere
                    ? `For ${tildePath(startedHere.folder)} (told to the agent with your first message). It shows in the Antigravity app too.`
                    : 'An Antigravity conversation: replies here or in the Antigravity app go to the same conversation.',
                url: null,
                backend: {
                    status: async () => {
                        const conversation = await hub.getConversation(threadId);
                        return {
                            name: conversation.annotations?.title || conversation.state?.summary || null,
                            working: runningStates.has(conversation.state?.runState ?? ''),
                        };
                    },
                    conversation: async () => feedFromSteps(await hub.steps(threadId)),
                    send: async (text) => {
                        const thread = this.started[threadId];
                        const brief = thread && !thread.briefed
                            ? `(Work in the folder ${thread.folder}.)\n\n`
                            : '';
                        await hub.send(threadId, `${brief}${text}`);
                        if (thread && brief) {
                            const briefed = { ...thread, briefed: true };
                            this.started = { ...this.started, [threadId]: briefed };
                            this.onBriefed(threadId, briefed);
                        }
                    },
                },
                startHint: startedHere && !startedHere.briefed
                    ? 'Type the first message to start the agent. It shows in the Antigravity app too.'
                    : undefined,
                firstMessage,
            }, cols),
        };
    }

    /** Every conversation's thread and folder (null: none, so the band's). */
    private async threads(): Promise<Array<{ folder: string | null; record: Omit<ThreadRecord, 'workspaceId'> }>> {
        const live = await this.liveConversations();
        const rows = this.summaryRows();
        const seen = new Set<string>();
        const threads: Array<{ folder: string | null; record: Omit<ThreadRecord, 'workspaceId'> }> = [];
        for (const row of rows) {
            // The app's own list leaves out archived conversations.
            if (row.parent || (live && !live.has(row.id))) {
                continue;
            }
            seen.add(row.id);
            const state = live?.get(row.id)?.state;
            const running = runningStates.has(state?.runState ?? row.status) || row.busy === 1;
            const updatedAt = Math.max(when(row.modified), when(row.input), when(state?.updateTime)) || null;
            const activity = classifyActivity(
                running ? { kind: 'assistant', working: true } : { kind: 'turn_ended' },
                running ? 'busy' : null,
                updatedAt,
            );
            threads.push({
                folder: this.folderOf(row.id, row.uris),
                record: {
                    id: row.id,
                    name: clip(row.title || row.preview || 'Antigravity conversation', 80),
                    thought: null,
                    busy: running,
                    activity,
                    updatedAt,
                },
            });
        }
        // Started here, but not written to the summaries yet.
        for (const [id, thread] of Object.entries(this.started)) {
            if (seen.has(id) || (live && !live.has(id))) {
                continue;
            }
            threads.push({
                folder: thread.folder,
                record: { id, name: 'Antigravity conversation', thought: null, busy: false, activity: 'idle', updatedAt: thread.createdAt },
            });
        }
        return threads;
    }

    /** The app's list of conversations, when it's running; null when it isn't. */
    private async liveConversations(): Promise<Map<string, AntigravityConversation> | null> {
        if (Date.now() - this.live.at < liveCacheMs) {
            return this.live.byId;
        }
        let byId: Map<string, AntigravityConversation> | null = null;
        if (this.hub.isOpen()) {
            try {
                byId = new Map((await this.hub.listConversations()).map((conversation) => [conversation.id, conversation]));
            } catch {
                byId = null;
            }
        }
        this.live = { at: Date.now(), byId };
        return byId;
    }

    /** A conversation's folder: the one it was started for here, else the first the app gave it. */
    private folderOf(id: string, uris: string): string | null {
        const startedFor = this.started[id]?.folder;
        if (startedFor) {
            return startedFor;
        }
        for (const uri of uris.split(/[\s,]+/)) {
            if (uri.startsWith('file://')) {
                try {
                    return fileURLToPath(uri);
                } catch {
                    continue;
                }
            }
        }
        return null;
    }

    private summaryRows(): SummaryRow[] {
        if (Date.now() - this.rowsAt < listCacheMs) {
            return this.rows;
        }
        this.rowsAt = Date.now();
        let db: ReturnType<typeof openReadonlyDb> | null = null;
        try {
            db = openReadonlyDb(path.join(antigravityHome(), 'conversation_summaries.db'));
            this.rows = db.all(`
                SELECT json_object(
                    'id', conversation_id, 'title', title, 'preview', preview,
                    'modified', last_modified_time, 'input', last_user_input_time,
                    'uris', workspace_uris, 'status', status, 'parent', parent_conversation_id,
                    'busy', CAST(not_fully_idle AS INTEGER), 'killed', CAST(killed AS INTEGER)
                )
                FROM conversation_summaries
                ORDER BY last_modified_time DESC
                LIMIT 1000
            `).map((line) => JSON.parse(line) as SummaryRow).filter((row) => row.id && !row.killed);
        } catch {
            this.rows = [];
        } finally {
            db?.close();
        }
        return this.rows;
    }

}

/** The conversation as the feed shows it: what the user said, the agent's replies, and the tools it used. */
export function feedFromSteps(steps: AntigravityStep[]): ThreadFeedEntry[] {
    const entries: ThreadFeedEntry[] = [];
    let current: ThreadFeedEntry | null = null;
    for (const [index, step] of steps.entries()) {
        if (step.type === 'CORTEX_STEP_TYPE_USER_INPUT') {
            const text = step.userInput?.items?.map((item) => item.text ?? '').join('\n').trim()
                || step.userInput?.userResponse?.trim()
                || '';
            if (text) {
                entries.push({ id: `u${index}`, role: 'user', text: unbrief(text), steps: [] });
                current = null;
            }
            continue;
        }
        if (step.type === 'CORTEX_STEP_TYPE_PLANNER_RESPONSE') {
            const text = (step.plannerResponse?.modifiedResponse ?? step.plannerResponse?.response ?? '').trim();
            const tools = (step.plannerResponse?.toolCalls ?? []).map(toolStep);
            if (!text && !tools.length) {
                continue;
            }
            if (current && (!current.text || !text)) {
                current.text = current.text ?? (text || null);
                current.steps.push(...tools);
            } else {
                current = { id: `a${index}`, role: 'assistant', text: text || null, steps: tools };
                entries.push(current);
            }
            continue;
        }
        if (step.type === 'CORTEX_STEP_TYPE_ERROR_MESSAGE') {
            const error = step.errorMessage?.error;
            const detail = error?.userErrorMessage || error?.shortError || 'Something went wrong';
            if (!current) {
                current = { id: `a${index}`, role: 'assistant', text: null, steps: [] };
                entries.push(current);
            }
            current.steps.push({ name: 'error', detail: clip(detail, 160) });
        }
    }
    return entries;
}

/** The folder note added to a first message here isn't part of what the user said. */
function unbrief(text: string): string {
    return text.replace(/^\(Work in the folder [^\n]*\)\n\n/, '');
}

function toolStep(call: { name?: string; argumentsJson?: string }): ThreadFeedStep {
    const name = call.name ?? 'tool';
    let args: Record<string, unknown> = {};
    try {
        args = JSON.parse(call.argumentsJson ?? '{}') as Record<string, unknown>;
    } catch {
        // Not JSON: no detail.
    }
    for (const key of ['CommandLine', 'command', 'Command']) {
        if (typeof args[key] === 'string') {
            return { name, detail: clip(args[key] as string, 120) };
        }
    }
    for (const key of ['AbsolutePath', 'TargetFile', 'path', 'file_path', 'DirectoryPath']) {
        if (typeof args[key] === 'string') {
            return { name, detail: path.basename(args[key] as string) };
        }
    }
    for (const key of ['Query', 'query', 'Url', 'url']) {
        if (typeof args[key] === 'string') {
            return { name, detail: clip(args[key] as string, 120) };
        }
    }
    return { name, detail: '' };
}

/** A summary time (`2026-12-01 15:43:38.75+00:00`, or year 1 for none), in ms; 0 when there isn't one. */
function when(value: string | undefined): number {
    if (!value || value.startsWith('0001')) {
        return 0;
    }
    const parsed = Date.parse(value.replace(' ', 'T'));
    return Number.isFinite(parsed) ? parsed : 0;
}

function clip(text: string, max = 160): string {
    const compact = text.replace(/\s+/g, ' ').trim();
    return compact.length <= max ? compact : `${compact.slice(0, max - 3)}...`;
}

function tildePath(folder: string): string {
    const home = os.homedir();
    return folder === home || folder.startsWith(`${home}/`) ? `~${folder.slice(home.length)}` : folder;
}
