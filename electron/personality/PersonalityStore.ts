import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AppSettings, ChatMessage, Personality } from '../Api.js';
import { generatePersonality } from './generatePersonality.js';

type StoreFile = {
    personalities: Record<string, Personality>;
    settings: AppSettings;
    closedThreads: string[];
    threadMessages: Record<string, ChatMessage[]>;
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

    getThreadMessages(threadId: string): ChatMessage[] {
        return this.read().threadMessages[threadId] ?? [];
    }

    appendThreadMessage(threadId: string, message: ChatMessage) {
        const store = this.read();
        const existing = store.threadMessages[threadId] ?? [];
        store.threadMessages[threadId] = [...existing, message];
        this.write(store);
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
            },
            closedThreads: parsed.closedThreads ?? [],
            threadMessages: parsed.threadMessages ?? {},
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
            },
            closedThreads: [],
            threadMessages: {},
        };
    }

}
