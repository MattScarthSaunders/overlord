import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
    ConnectionsSettings,
    AppSettings,
    ChatMessage,
    McpAccessToken,
    Personality,
} from '../Api.js';
import { generatePersonality } from './generatePersonality.js';
import { isAgentProvider, type AgentProvider } from '../adapters/types.js';
import { appHome } from '../Profile.js';
import { readAudioSettings } from '../audio.js';

type StoreFile = {
    personalities: Record<string, Personality>;
    settings: AppSettings;
    closedThreads: string[];
    /**
     * Threads thrown in the fire: dead from then on (in the graveyard, to be
     * buried for good from there), by when. Alive again if they carry on after.
     */
    killedThreads: Record<string, number>;
    /** Threads that finish without the done sound. */
    mutedThreads: string[];
    threadMessages: Record<string, ChatMessage[]>;
    mcpTokens: McpAccessToken[];
    /** Old thread id → the new thread that continued it from its transcript. */
    continuations: Record<string, string>;
    /**
     * Claude threads that also show in the Claude app (Remote Control): thread
     * id → the name they show under there.
     */
    remoteThreads: Record<string, string>;
    /**
     * Cursor threads started here that also show in the Cursor app: cloud
     * agents (`bc-<uuid>`) run by a worker on this machine, in their folder.
     */
    cursorAppThreads: Record<string, CursorAppThread>;
    /** Codex threads started here (see CodexStartedThread). */
    codexThreads: Record<string, CodexStartedThread>;
    /** Antigravity conversations started here: the folder each was started for. */
    antigravityThreads: Record<string, AntigravityStartedThread>;
    /**
     * First-run setup (the overlord's greeting). Null until finished or
     * skipped. A store from before onboarding existed counts as done.
     */
    onboarding: { completedVersion: number | null };
    /** The connection server: devices that bridge to the overlord. */
    connections: ConnectionsFile;
};

export type CursorAppThread = {
    folder: string;
    name: string;
    createdAt: number;
    /** False until the first message starts the agent (Cursor only creates it then). */
    started: boolean;
};

/**
 * A Codex thread started here. Codex only names a thread once its first
 * message is sent, so the app's id for it is its own, matched to Codex's
 * session (`sessionId`) when that turns up in the folder.
 */
export type CodexStartedThread = {
    folder: string;
    startedAt: number;
    sessionId: string | null;
};

/**
 * An Antigravity conversation started here, for a folder. Antigravity can't
 * be pointed at a folder from outside, so the folder is told to the agent with
 * the first message (`briefed` once it has been).
 */
export type AntigravityStartedThread = {
    folder: string;
    createdAt: number;
    briefed: boolean;
};

export type PairedDevice = {
    id: string;
    name: string;
    /** What it is, as the device said (e.g. "puck", "phone", "script"). */
    kind: string;
    /** sha256 of its key, hex. The key itself is only ever on the device. */
    keyHash: string | null;
    /** Its firmware id, for devices on the original device protocol (known by it, not a key). */
    firmwareId: string | null;
    createdAt: number;
    lastSeenAt: number | null;
};

export type ConnectionsFile = ConnectionsSettings & {
    /** Start the server when the app starts. */
    enabled: boolean;
    /** OpenAI key for speech (voice in and out). */
    voiceApiKey: string | null;
    devices: PairedDevice[];
    /** An earlier setup's devices and speech key have been carried over (once). */
    migrated: boolean;
};

export const defaultConnectionsSettings: ConnectionsSettings = {
    name: 'overlord',
    port: 7801,
    reach: 'network',
    announce: true,
    newDevices: 'ask',
};

export class PersonalityStore {

    private filePath: string;

    constructor(appDir?: string) {
        const root = appDir ?? appHome;
        this.filePath = path.join(root, 'store.json');
    }

    getPersonality(workspaceId: string): Personality {
        return this.getPersonalities([workspaceId])[workspaceId]!;
    }

    getPersonalities(workspaceIds: string[]): Record<string, Personality> {
        const store = this.read();
        let changed = false;
        const result: Record<string, Personality> = {};
        for (const workspaceId of workspaceIds) {
            const existing = store.personalities[workspaceId];
            if (existing) {
                result[workspaceId] = existing;
                continue;
            }
            const created = generatePersonality(workspaceId);
            store.personalities[workspaceId] = created;
            result[workspaceId] = created;
            changed = true;
        }
        if (changed) {
            this.write(store);
        }
        return result;
    }

    regeneratePersonality(workspaceId: string): Personality {
        const store = this.read();
        const created = generatePersonality();
        store.personalities[workspaceId] = created;
        this.write(store);
        return created;
    }

    getSettings(): AppSettings {
        return this.read().settings;
    }

    /** Saves what's given; settings a caller leaves out keep their values. */
    saveSettings(settings: Partial<AppSettings>): AppSettings {
        const store = this.read();
        store.settings = { ...store.settings, ...settings };
        store.settings.orbs = readOrbs(store.settings.orbs);
        store.settings.audio = readAudioSettings(store.settings.audio);
        this.write(store);
        return store.settings;
    }

    connections(): ConnectionsFile {
        return this.read().connections;
    }

    updateConnections(change: (connections: ConnectionsFile) => void): ConnectionsFile {
        const store = this.read();
        change(store.connections);
        this.write(store);
        return store.connections;
    }

    onboardingVersion(): number | null {
        return this.read().onboarding.completedVersion;
    }

    setOnboardingVersion(version: number | null) {
        const store = this.read();
        store.onboarding = { completedVersion: version };
        this.write(store);
    }

    closeThread(threadId: string) {
        const store = this.read();
        if (store.closedThreads.includes(threadId)) {
            return;
        }
        store.closedThreads.push(threadId);
        this.write(store);
    }

    reopenThread(threadId: string) {
        const store = this.read();
        store.closedThreads = store.closedThreads.filter((id) => id !== threadId);
        this.write(store);
    }

    /** Thrown in the fire: dead from now (see killedThreads). */
    killThread(threadId: string, at: number) {
        const store = this.read();
        store.killedThreads[threadId] = at;
        this.write(store);
    }

    /** Every thread thrown in the fire, by when (read once for a whole list). */
    killedThreads(): Record<string, number> {
        return this.read().killedThreads;
    }

    /** Carried on since it was killed: alive again. */
    reviveThread(threadId: string) {
        const store = this.read();
        if (threadId in store.killedThreads) {
            delete store.killedThreads[threadId];
            this.write(store);
        }
    }

    /** A buried thread: nothing to remember about it any more. */
    forgetThread(threadId: string) {
        const store = this.read();
        delete store.killedThreads[threadId];
        store.closedThreads = store.closedThreads.filter((id) => id !== threadId);
        store.mutedThreads = store.mutedThreads.filter((id) => id !== threadId);
        this.write(store);
    }

    mutedThreads(): string[] {
        return this.read().mutedThreads;
    }

    setThreadMuted(threadId: string, muted: boolean) {
        const store = this.read();
        const rest = store.mutedThreads.filter((id) => id !== threadId);
        store.mutedThreads = muted ? [...rest, threadId] : rest;
        this.write(store);
    }

    isThreadClosed(threadId: string): boolean {
        return this.read().closedThreads.includes(threadId);
    }

    setContinuation(oldThreadId: string, newThreadId: string) {
        const store = this.read();
        store.continuations[oldThreadId] = newThreadId;
        this.write(store);
    }

    continuationOf(threadId: string): string | null {
        return this.read().continuations[threadId] ?? null;
    }

    /** Show a Claude thread in the Claude app too, under this name. */
    setRemoteName(threadId: string, name: string) {
        const store = this.read();
        store.remoteThreads[threadId] = name;
        this.write(store);
    }

    /** The name a thread shows under in the Claude app, if it's shown there. */
    remoteName(threadId: string): string | null {
        return this.read().remoteThreads[threadId] ?? null;
    }

    setCursorAppThread(threadId: string, thread: CursorAppThread) {
        const store = this.read();
        store.cursorAppThreads[threadId] = thread;
        this.write(store);
    }

    cursorAppThread(threadId: string): CursorAppThread | null {
        return this.read().cursorAppThreads[threadId] ?? null;
    }

    cursorAppThreads(): Record<string, CursorAppThread> {
        return this.read().cursorAppThreads;
    }

    setCodexThread(threadId: string, thread: CodexStartedThread) {
        const store = this.read();
        store.codexThreads[threadId] = thread;
        this.write(store);
    }

    codexThreads(): Record<string, CodexStartedThread> {
        return this.read().codexThreads;
    }

    setAntigravityThread(threadId: string, thread: AntigravityStartedThread) {
        const store = this.read();
        store.antigravityThreads[threadId] = thread;
        this.write(store);
    }

    antigravityThreads(): Record<string, AntigravityStartedThread> {
        return this.read().antigravityThreads;
    }

    getThreadMessages(threadId: string): ChatMessage[] {
        return this.read().threadMessages[threadId] ?? [];
    }

    appendThreadMessage(threadId: string, message: ChatMessage) {
        const store = this.read();
        const existing = store.threadMessages[threadId] ?? [];
        store.threadMessages[threadId] = [...existing, message];
        this.write(store);
    }

    listMcpTokens(): McpAccessToken[] {
        return this.read().mcpTokens;
    }

    createMcpToken(label: string): McpAccessToken {
        const trimmed = label.trim();
        if (!trimmed) {
            throw new Error('Token label is required');
        }
        const store = this.read();
        const created: McpAccessToken = {
            id: randomUUID(),
            label: trimmed,
            token: randomBytes(32).toString('hex'),
            createdAt: Date.now(),
        };
        store.mcpTokens.push(created);
        this.write(store);
        return created;
    }

    revokeMcpToken(tokenId: string): void {
        const store = this.read();
        store.mcpTokens = store.mcpTokens.filter((entry) => entry.id !== tokenId);
        this.write(store);
    }

    hasMcpToken(token: string): boolean {
        for (const entry of this.read().mcpTokens) {
            if (entry.token === token) {
                return true;
            }
        }
        return false;
    }

    private read(): StoreFile {
        if (!fs.existsSync(this.filePath)) {
            return this.emptyStore();
        }
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<StoreFile>;
        return {
            personalities: parsed.personalities ?? {},
            settings: {
                cursorUserDir: parsed.settings?.cursorUserDir ?? null,
                cursorApiKey: parsed.settings?.cursorApiKey ?? null,
                claudeEnabled: parsed.settings?.claudeEnabled !== false,
                claudeConfigDir: parsed.settings?.claudeConfigDir ?? null,
                preferredBrowser: parsed.settings?.preferredBrowser ?? null,
                // Opt-in only: anything but an explicit true is off.
                usageClaude: parsed.settings?.usageClaude === true,
                usageCursor: parsed.settings?.usageCursor === true,
                usageCodex: parsed.settings?.usageCodex === true,
                usageAntigravity: parsed.settings?.usageAntigravity === true,
                codexEnabled: parsed.settings?.codexEnabled !== false,
                antigravityEnabled: parsed.settings?.antigravityEnabled !== false,
                orbs: readOrbs(parsed.settings?.orbs),
                checkUpdates: parsed.settings?.checkUpdates !== false,
                audio: readAudioSettings(parsed.settings?.audio),
            },
            closedThreads: parsed.closedThreads ?? [],
            killedThreads: parsed.killedThreads && typeof parsed.killedThreads === 'object' ? parsed.killedThreads : {},
            mutedThreads: Array.isArray(parsed.mutedThreads) ? parsed.mutedThreads : [],
            threadMessages: parsed.threadMessages ?? {},
            mcpTokens: Array.isArray(parsed.mcpTokens) ? parsed.mcpTokens : [],
            continuations: parsed.continuations ?? {},
            remoteThreads: parsed.remoteThreads ?? {},
            cursorAppThreads: parsed.cursorAppThreads ?? {},
            codexThreads: parsed.codexThreads ?? {},
            antigravityThreads: parsed.antigravityThreads ?? {},
            // Written by an app from before onboarding: already set up.
            onboarding: parsed.onboarding ?? { completedVersion: 1 },
            connections: {
                ...defaultConnectionsSettings,
                ...parsed.connections,
                // Before this existed, the old "start the local server at launch" setting meant the same.
                enabled: parsed.connections?.enabled ?? (parsed.settings as { handStartOnLaunch?: boolean } | undefined)?.handStartOnLaunch === true,
                voiceApiKey: parsed.connections?.voiceApiKey ?? null,
                devices: parsed.connections?.devices ?? [],
                migrated: parsed.connections?.migrated ?? false,
            },
        };
    }

    private write(store: StoreFile) {
        const dir = path.dirname(this.filePath);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        fs.writeFileSync(this.filePath, JSON.stringify(store, null, 4));
    }

    private emptyStore(): StoreFile {
        return {
            personalities: {},
            settings: {
                cursorUserDir: null,
                cursorApiKey: null,
                claudeEnabled: true,
                claudeConfigDir: null,
                preferredBrowser: null,
                usageClaude: false,
                usageCursor: false,
                usageCodex: false,
                usageAntigravity: false,
                codexEnabled: true,
                antigravityEnabled: true,
                orbs: { ...defaultOrbs },
                checkUpdates: true,
                audio: readAudioSettings(null),
            },
            closedThreads: [],
            killedThreads: {},
            mutedThreads: [],
            threadMessages: {},
            mcpTokens: [],
            continuations: {},
            remoteThreads: {},
            cursorAppThreads: {},
            codexThreads: {},
            antigravityThreads: {},
            onboarding: { completedVersion: null },
            connections: {
                ...defaultConnectionsSettings,
                enabled: false,
                voiceApiKey: null,
                devices: [],
                migrated: false,
            },
        };
    }

}

/** Claude's orb on the left and Cursor's on the right, as before there was a choice. */
const defaultOrbs: AppSettings['orbs'] = { left: 'claude', right: 'cursor' };

function readOrbs(saved: unknown): AppSettings['orbs'] {
    if (!saved || typeof saved !== 'object') {
        return { ...defaultOrbs };
    }
    const slot = (value: unknown, fallback: AgentProvider | null): AgentProvider | null => {
        if (value === null) {
            return null;
        }
        return isAgentProvider(value) ? value : fallback;
    };
    const orbs = saved as Record<string, unknown>;
    return {
        left: slot(orbs.left, defaultOrbs.left),
        right: slot(orbs.right, defaultOrbs.right),
    };
}
