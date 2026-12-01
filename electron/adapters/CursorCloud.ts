import fs from 'node:fs';
import path from 'node:path';
import type { ThreadFeedEntry } from '../Api.js';
import { ageActivity } from './activity.js';
import { openReadonlyDb } from './SqliteRead.js';
import type { ThreadActivity } from './types.js';

/**
 * Cursor's cloud agents (started from the Cursor app, the web, Slack or a
 * phone): they run on Cursor's machines, so there is no local transcript.
 *
 * The Cursor app keeps a summary of each in its global state database
 * (`ItemTable`, key `cloudAgentRepository.agents.<account>`): name, status,
 * repository, last activity. That is read here, offline, and is as fresh as
 * the app's last sync. The conversation itself comes from Cursor's Cloud
 * Agents API with the user's own API key (Settings), only when a thread is
 * opened.
 */

export type CloudAgent = {
    /** `bc-<uuid>`. */
    id: string;
    name: string;
    createdAt: number | null;
    updatedAt: number | null;
    /** Normalised (`host/owner/repo`), or null for one started as a new project. */
    repo: string | null;
    activity: ThreadActivity;
};

export type AgentStatus = {
    /** The API's status: CREATING, RUNNING, IDLE, FINISHED, ERROR, EXPIRED… */
    state: string;
    name: string | null;
    updatedAt: number | null;
};

export class CloudApiError extends Error {
    constructor(readonly status: number, message: string, readonly code: string | null = null) {
        super(message);
    }
}

type StoredAgent = {
    bcId?: string;
    name?: string;
    createdAt?: number;
    updatedAt?: number;
    lastMessageActivityAtMs?: number;
    repoUrl?: string;
    status?: number;
    isArchived?: boolean;
    isKilled?: boolean;
    isOwnedByDifferentTeamMember?: boolean;
    hasPendingInteraction?: boolean;
    startedAsNewProject?: boolean;
};

// The app's status numbers, as seen in its store: 1 running, 2 finished,
// 3 error, 4 creating, 5 expired.
const workingStatuses = new Set([1, 4]);

// Cursor's global database is gigabytes; one small read every so often is plenty.
const cacheMs = 20_000;
const conversationCacheMs = 15_000;
const statusCacheMs = 5_000;
// The API's states for an agent that's busy.
const workingStates = new Set(['CREATING', 'RUNNING']);

export class CursorCloud {

    private cache: { dbPath: string; at: number; agents: CloudAgent[] } | null = null;
    // The hover card refreshes on a timer; ask Cursor at most this often per agent.
    private conversations = new Map<string, { at: number; entries: ThreadFeedEntry[] }>();
    private statuses = new Map<string, { at: number; status: AgentStatus }>();

    constructor(private apiKey: string | null = null) {}

    setApiKey(apiKey: string | null) {
        const next = apiKey?.trim() || null;
        if (next !== this.apiKey) {
            this.conversations.clear();
            this.statuses.clear();
        }
        this.apiKey = next;
    }

    /** Is this a cloud agent's id? */
    owns(threadId: string): boolean {
        return threadId.startsWith('bc-');
    }

    /** The user's cloud agents still around (not archived or stopped), newest first. */
    agents(globalDbPath: string): CloudAgent[] {
        const now = Date.now();
        if (this.cache && this.cache.dbPath === globalDbPath && now - this.cache.at < cacheMs) {
            return this.cache.agents;
        }
        const agents = readAgents(globalDbPath, now);
        this.cache = { dbPath: globalDbPath, at: now, agents };
        return agents;
    }

    /** Where to follow an agent in Cursor (its page on cursor.com, which opens it in the app). */
    agentUrl(threadId: string): string {
        return `https://cursor.com/agents/${encodeURIComponent(threadId)}`;
    }

    hasApiKey(): boolean {
        return Boolean(this.apiKey);
    }

    /** The agent's conversation, from the Cloud Agents API. */
    async conversation(threadId: string, maxAgeMs = conversationCacheMs): Promise<ThreadFeedEntry[]> {
        const cached = this.conversations.get(threadId);
        if (cached && Date.now() - cached.at < maxAgeMs) {
            return cached.entries;
        }
        const entries = await this.fetchConversation(threadId);
        this.conversations.set(threadId, { at: Date.now(), entries });
        return entries;
    }

    /**
     * The agent's state as Cursor has it now (the app's own copy can lag), or
     * null if it couldn't be asked. Cached briefly; `activityOf` reads the cache.
     */
    async status(threadId: string, maxAgeMs = statusCacheMs): Promise<AgentStatus | null> {
        const cached = this.statuses.get(threadId);
        if (cached && Date.now() - cached.at < maxAgeMs) {
            return cached.status;
        }
        if (!this.apiKey) {
            return null;
        }
        try {
            const body = await this.request('GET', `/v1/agents/${encodeURIComponent(threadId)}`) as {
                status?: string;
                name?: string;
                updatedAt?: string;
            };
            const status: AgentStatus = {
                state: body.status ?? 'UNKNOWN',
                name: body.name?.trim() || null,
                updatedAt: body.updatedAt ? Date.parse(body.updatedAt) || null : null,
            };
            this.statuses.set(threadId, { at: Date.now(), status });
            return status;
        } catch {
            return cached?.status ?? null;
        }
    }

    /**
     * How busy the agent is, from the last status read (refreshed in the
     * background when stale), or null if never read.
     */
    activityOf(threadId: string): { activity: ThreadActivity; updatedAt: number | null } | null {
        const cached = this.statuses.get(threadId);
        if (!cached || Date.now() - cached.at >= statusCacheMs) {
            void this.status(threadId);
        }
        if (!cached) {
            return null;
        }
        const { state, updatedAt } = cached.status;
        return {
            activity: workingStates.has(state)
                ? 'active'
                : updatedAt ? ageActivity(Date.now() - updatedAt) : 'idle',
            updatedAt,
        };
    }

    /** Is the agent mid-run (so a new message joins the run rather than starting one)? */
    static isWorking(status: AgentStatus | null): boolean {
        return Boolean(status && workingStates.has(status.state));
    }

    /**
     * Start an agent with its first message. `machine` runs it on a worker on
     * this machine (see CursorWorkers), in the checkout of `repoUrl`.
     */
    async launch(options: {
        agentId: string;
        name: string;
        text: string;
        machine: string;
        repoUrl: string;
    }): Promise<void> {
        try {
            await this.request('POST', '/v1/agents', this.launchBody(options));
        } catch (caught) {
            if (caught instanceof CloudApiError && caught.code === 'repository_access') {
                throw new Error(
                    `Cursor's GitHub app can't reach ${options.repoUrl.replace(/^https:\/\//, '')}. Give it access`
                    + ' (cursor.com/dashboard → Integrations → GitHub), then send your message again.',
                );
            }
            throw caught;
        }
        this.forget(options.agentId);
    }

    private launchBody(options: { agentId: string; name: string; text: string; machine: string; repoUrl: string }) {
        return {
            agentId: options.agentId,
            name: options.name,
            prompt: { text: options.text },
            env: { type: 'machine', name: options.machine },
            repos: [{ url: options.repoUrl }],
            // Work in the folder as it is, on its current branch.
            workOnCurrentBranch: true,
        };
    }

    /** Send the agent a message: a new run, or, if it's mid-run, added to that run. */
    async send(threadId: string, text: string): Promise<void> {
        const runs = `/v1/agents/${encodeURIComponent(threadId)}/runs`;
        try {
            await this.request('POST', runs, { prompt: { text } });
        } catch (caught) {
            if (!(caught instanceof CloudApiError) || caught.status !== 409) {
                throw caught;
            }
            await this.request('POST', runs, { prompt: { text }, delivery: 'steer' });
        }
        this.forget(threadId);
    }

    private forget(threadId: string) {
        this.conversations.delete(threadId);
        this.statuses.delete(threadId);
    }

    private async request(method: 'GET' | 'POST', route: string, body?: unknown): Promise<unknown> {
        if (!this.apiKey) {
            throw new Error('Add your Cursor API key in Settings first.');
        }
        const response = await fetch(`https://api.cursor.com${route}`, {
            method,
            headers: {
                Authorization: `Bearer ${this.apiKey}`,
                ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
            },
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.timeout(30_000),
        });
        const text = await response.text();
        let parsed: unknown = null;
        try {
            parsed = text ? JSON.parse(text) : null;
        } catch {
            parsed = null;
        }
        if (!response.ok) {
            const error = (parsed as { error?: { message?: string; code?: string } } | null)?.error;
            const message = error?.message ?? (parsed as { message?: string } | null)?.message ?? text.slice(0, 200);
            throw new CloudApiError(
                response.status,
                response.status === 401
                    ? 'Cursor rejected the API key: check it in Settings.'
                    : `Cursor said ${response.status}: ${message}`,
                error?.code ?? null,
            );
        }
        return parsed;
    }

    private async fetchConversation(threadId: string): Promise<ThreadFeedEntry[]> {
        if (!this.apiKey) {
            return [note(threadId, 'This agent runs in Cursor\'s cloud. Add your Cursor API key in Settings to read its conversation here.')];
        }
        try {
            const response = await fetch(
                `https://api.cursor.com/v0/agents/${encodeURIComponent(threadId)}/conversation`,
                {
                    headers: { Authorization: `Bearer ${this.apiKey}` },
                    signal: AbortSignal.timeout(15_000),
                },
            );
            if (!response.ok) {
                return [note(threadId, `Couldn't read this cloud agent's conversation (Cursor said ${response.status}${response.status === 401 ? ': check the API key in Settings' : ''}).`)];
            }
            const body = await response.json() as {
                messages?: Array<{ id?: string; type?: string; text?: string }>;
            };
            return (body.messages ?? []).map((message, index) => ({
                id: message.id ?? `${threadId}-${index}`,
                role: message.type === 'user_message' ? 'user' : 'assistant',
                text: message.text?.trim() || null,
                steps: [],
            }));
        } catch (caught) {
            return [note(threadId, `Couldn't reach Cursor for this cloud agent's conversation: ${caught instanceof Error ? caught.message : String(caught)}`)];
        }
    }

}

function note(threadId: string, text: string): ThreadFeedEntry {
    return { id: `${threadId}-note`, role: 'assistant', text, steps: [] };
}

function readAgents(globalDbPath: string, now: number): CloudAgent[] {
    if (!fs.existsSync(globalDbPath)) {
        return [];
    }
    let values: string[];
    try {
        const db = openReadonlyDb(globalDbPath);
        try {
            values = db.all(
                'SELECT value AS value FROM ItemTable WHERE key LIKE ?',
                'cloudAgentRepository.agents.%',
            );
        } finally {
            db.close();
        }
    } catch {
        return [];
    }
    const agents: CloudAgent[] = [];
    for (const value of values) {
        let stored: StoredAgent[];
        try {
            const parsed = JSON.parse(value) as unknown;
            stored = Array.isArray(parsed) ? parsed as StoredAgent[] : [];
        } catch {
            continue;
        }
        for (const agent of stored) {
            if (!agent.bcId || agent.isArchived || agent.isKilled || agent.isOwnedByDifferentTeamMember) {
                continue;
            }
            const updatedAt = agent.lastMessageActivityAtMs ?? agent.updatedAt ?? agent.createdAt ?? null;
            const working = agent.status !== undefined && workingStatuses.has(agent.status);
            agents.push({
                id: agent.bcId,
                name: agent.name?.trim() || 'Cloud agent',
                createdAt: agent.createdAt ?? null,
                updatedAt,
                repo: agent.startedAsNewProject ? null : normaliseRepo(agent.repoUrl ?? ''),
                activity: working
                    ? 'active'
                    : updatedAt ? ageActivity(now - updatedAt) : 'dead',
            });
        }
    }
    agents.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
    return agents;
}

/** `git@github.com:Owner/Repo.git`, `https://github.com/owner/repo` … → `github.com/owner/repo`. */
export function normaliseRepo(url: string): string | null {
    const trimmed = url.trim();
    if (!trimmed) {
        return null;
    }
    const withoutScheme = trimmed
        .replace(/^[a-z+]+:\/\//i, '')
        .replace(/^[^@/]+@/, '')
        .replace(/^([^/:]+):(?!\d)/, '$1/');
    return withoutScheme.replace(/\.git$/i, '').replace(/\/+$/, '').toLowerCase() || null;
}

/** The repository a local folder's git `origin` (or first remote) points at, normalised. */
export function folderRepo(folderPath: string): string | null {
    const url = folderRemoteUrl(folderPath);
    return url ? normaliseRepo(url) : null;
}

/**
 * The folder's `origin` as an https URL with its own capitals, as Cursor
 * matches it against the repository its worker registered from the same remote.
 */
export function folderRepoUrl(folderPath: string): string | null {
    const url = folderRemoteUrl(folderPath);
    const repo = url ? normaliseRepo(url) : null;
    if (!url || !repo) {
        return null;
    }
    const kept = url.trim()
        .replace(/^[a-z+]+:\/\//i, '')
        .replace(/^[^@/]+@/, '')
        .replace(/^([^/:]+):(?!\d)/, '$1/')
        .replace(/\.git$/i, '')
        .replace(/\/+$/, '');
    return `https://${kept}`;
}

function folderRemoteUrl(folderPath: string): string | null {
    const configPath = path.join(folderPath, '.git', 'config');
    let config: string;
    try {
        config = fs.readFileSync(configPath, 'utf8');
    } catch {
        return null;
    }
    const remotes = [...config.matchAll(/\[remote "([^"]+)"\][^[]*?url\s*=\s*(\S+)/g)];
    const origin = remotes.find((match) => match[1] === 'origin') ?? remotes[0];
    return origin?.[2] ?? null;
}
