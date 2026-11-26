import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
    AppSettings,
    ChatMessage,
    McpAccessToken,
    Personality,
} from '../Api.js';
import { generatePersonality } from './generatePersonality.js';

type StoreFile = {
    personalities: Record<string, Personality>;
    settings: AppSettings;
    closedThreads: string[];
    threadMessages: Record<string, ChatMessage[]>;
    mcpTokens: McpAccessToken[];
    /** Old thread id → the new thread that continued it from its transcript. */
    continuations: Record<string, string>;
};

export class PersonalityStore {

    private filePath: string;

    constructor(appDir?: string) {
        const root = appDir ?? path.join(os.homedir(), '.agent-controller');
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

    saveSettings(settings: AppSettings): AppSettings {
        const store = this.read();
        store.settings = settings;
        this.write(store);
        return store.settings;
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
                handStartOnLaunch: parsed.settings?.handStartOnLaunch === true,
                // Opt-in only: anything but an explicit true is off.
                usageClaude: parsed.settings?.usageClaude === true,
                usageCursor: parsed.settings?.usageCursor === true,
            },
            closedThreads: parsed.closedThreads ?? [],
            threadMessages: parsed.threadMessages ?? {},
            mcpTokens: Array.isArray(parsed.mcpTokens) ? parsed.mcpTokens : [],
            continuations: parsed.continuations ?? {},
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
                handStartOnLaunch: false,
                usageClaude: false,
                usageCursor: false,
            },
            closedThreads: [],
            threadMessages: {},
            mcpTokens: [],
            continuations: {},
        };
    }

}
