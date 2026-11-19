import type {
    AppSettings,
    BrowserOption,
    GoblinMatch,
    McpAccessToken,
    Personality,
    ThreadFeed,
    ThreadPresence,
    ThreadSummary,
    WorkspaceCatalogEntry,
    WorkspaceHoverSummary,
    WorkspaceSummary,
} from './Api.js';
import { CursorAdapter } from './adapters/CursorAdapter.js';
import type { ThreadRecord } from './adapters/types.js';
import { BrowserLauncher } from './BrowserLauncher.js';
import { nameFromSeed } from './personality/names.js';
import { PersonalityStore } from './personality/PersonalityStore.js';

export class ControllerService {

    private readonly store: PersonalityStore;
    private readonly cursorAdapter: CursorAdapter;
    private readonly browserLauncher: BrowserLauncher;
    private readonly bootstrapToken: string | null;

    constructor(
        store = new PersonalityStore(),
        bootstrapToken: string | null = null,
    ) {
        this.store = store;
        this.cursorAdapter = new CursorAdapter(store.getSettings().cursorUserDir);
        this.browserLauncher = new BrowserLauncher();
        this.bootstrapToken = bootstrapToken;
    }

    async listWorkspaces(): Promise<WorkspaceSummary[]> {
        this.syncUserDir();
        const workspaces = await this.cursorAdapter.listWorkspaces();
        const enriched: WorkspaceSummary[] = [];
        for (const workspace of workspaces) {
            const threads = await this.cursorAdapter.listThreads(workspace.id);
            const counts = {
                active: 0,
                thinking: 0,
                idle: 0,
                sleeping: 0,
                dead: 0,
            };
            for (const thread of threads) {
                if (this.store.isThreadClosed(thread.id)) {
                    continue;
                }
                counts[thread.activity] += 1;
            }
            enriched.push({
                ...workspace,
                threadCounts: counts,
            });
        }
        return enriched;
    }

    async listCatalogWorkspaces(): Promise<WorkspaceCatalogEntry[]> {
        this.syncUserDir();
        return this.cursorAdapter.listCatalogWorkspaces();
    }

    async listThreads(workspaceId: string): Promise<ThreadSummary[]> {
        this.syncUserDir();
        const threads = await this.cursorAdapter.listThreads(workspaceId);
        const present: ThreadSummary[] = [];
        for (const thread of threads) {
            if (this.store.isThreadClosed(thread.id)) {
                continue;
            }
            present.push(this.withGoblinName(thread));
        }
        return present;
    }

    async getThreadThought(
        threadId: string,
        workspacePath: string,
    ): Promise<string | null> {
        this.syncUserDir();
        return this.cursorAdapter.getThreadThought(threadId, workspacePath);
    }

    async getWorkspaceHoverSummary(
        workspaceId: string,
        workspacePath: string,
        workspaceName: string,
    ): Promise<WorkspaceHoverSummary> {
        this.syncUserDir();
        const personality = this.store.getPersonality(workspaceId);
        const hobby = personality.traits[2] ?? personality.traits.at(-1) ?? '';
        const threads = await this.cursorAdapter.listThreads(workspaceId);
        const lines = [];
        for (const thread of threads) {
            if (this.store.isThreadClosed(thread.id)) {
                continue;
            }
            if (thread.activity !== 'active' && thread.activity !== 'idle') {
                continue;
            }
            const lastMessage = await this.cursorAdapter.getThreadThought(
                thread.id,
                workspacePath,
            );
            lines.push({
                id: thread.id,
                name: nameFromSeed(thread.id),
                activity: thread.activity,
                lastMessage,
            });
        }
        return {
            name: personality.name,
            hobby,
            workspaceName,
            workspacePath,
            threads: lines,
        };
    }

    async getThreadFeed(
        threadId: string,
        threadName: string,
    ): Promise<ThreadFeed> {
        this.syncUserDir();
        return this.cursorAdapter.getThreadFeed(threadId, threadName);
    }

    getPersonality(workspaceId: string): Personality {
        return this.store.getPersonality(workspaceId);
    }

    getPersonalities(workspaceIds: string[]): Record<string, Personality> {
        return this.store.getPersonalities(workspaceIds);
    }

    regeneratePersonality(workspaceId: string): Personality {
        return this.store.regeneratePersonality(workspaceId);
    }

    closeThread(threadId: string): void {
        this.store.closeThread(threadId);
    }

    reopenThread(threadId: string): void {
        this.store.reopenThread(threadId);
    }

    async listWorkspaceThreads(workspaceId: string): Promise<ThreadPresence[]> {
        this.syncUserDir();
        const threads = await this.cursorAdapter.listThreads(workspaceId);
        const result: ThreadPresence[] = [];
        for (const thread of threads) {
            result.push({
                ...this.withGoblinName(thread),
                present: !this.store.isThreadClosed(thread.id),
            });
        }
        return result;
    }

    async findGoblins(name: string): Promise<GoblinMatch[]> {
        this.syncUserDir();
        const needle = name.trim().toLowerCase();
        if (!needle) {
            return [];
        }
        const workspaces = await this.cursorAdapter.listCatalogWorkspaces();
        const exact: GoblinMatch[] = [];
        const partial: GoblinMatch[] = [];
        for (const workspace of workspaces) {
            const threads = await this.cursorAdapter.listThreads(workspace.id);
            for (const thread of threads) {
                const goblinName = nameFromSeed(thread.id);
                const goblinKey = goblinName.toLowerCase();
                const isExact = goblinKey === needle;
                const isPartial = !isExact && goblinKey.includes(needle);
                if (!isExact && !isPartial) {
                    continue;
                }
                const match: GoblinMatch = {
                    goblinName,
                    threadId: thread.id,
                    threadTitle: thread.name,
                    workspaceId: workspace.id,
                    workspacePath: workspace.path,
                    workspaceName: workspace.name,
                    activity: thread.activity,
                    present: !this.store.isThreadClosed(thread.id),
                };
                if (isExact) {
                    exact.push(match);
                } else {
                    partial.push(match);
                }
            }
        }
        return [...exact, ...partial];
    }

    async openGoblin(name: string): Promise<{
        ok: boolean;
        match?: GoblinMatch;
        matches: GoblinMatch[];
    }> {
        const matches = await this.findGoblins(name);
        const needle = name.trim().toLowerCase();
        const exact = matches.filter(
            (match) => match.goblinName.toLowerCase() === needle,
        );
        const candidates = exact.length ? exact : matches;
        if (candidates.length !== 1) {
            return {
                ok: false,
                matches: candidates,
            };
        }
        const match = candidates[0]!;
        if (!match.present) {
            this.store.reopenThread(match.threadId);
        }
        await this.cursorAdapter.openThread(match.threadId, match.workspacePath);
        return {
            ok: true,
            match: {
                ...match,
                present: true,
            },
            matches: candidates,
        };
    }

    async openWorkspace(workspacePath: string): Promise<void> {
        await this.cursorAdapter.openWorkspace(workspacePath);
    }

    async openThread(threadId: string, workspacePath: string): Promise<void> {
        await this.cursorAdapter.openThread(threadId, workspacePath);
    }

    getSettings(): AppSettings {
        return this.store.getSettings();
    }

    saveSettings(settings: AppSettings): AppSettings {
        const saved = this.store.saveSettings(settings);
        this.cursorAdapter.setUserDir(saved.cursorUserDir);
        return saved;
    }

    listBrowsers(): Promise<BrowserOption[]> {
        return this.browserLauncher.listBrowsers();
    }

    openBrowser(): Promise<void> {
        return this.browserLauncher.openBrowser(
            this.store.getSettings().preferredBrowser,
        );
    }

    listMcpTokens(): McpAccessToken[] {
        return this.store.listMcpTokens();
    }

    createMcpToken(label: string): McpAccessToken {
        return this.store.createMcpToken(label);
    }

    revokeMcpToken(tokenId: string): void {
        this.store.revokeMcpToken(tokenId);
    }

    isMcpAuthorized(bearerToken: string | null): boolean {
        const hasIssuedTokens = this.store.listMcpTokens().length > 0;
        const hasBootstrap = Boolean(this.bootstrapToken);
        if (!hasIssuedTokens && !hasBootstrap) {
            return true;
        }
        if (!bearerToken) {
            return false;
        }
        if (this.bootstrapToken && bearerToken === this.bootstrapToken) {
            return true;
        }
        return this.store.hasMcpToken(bearerToken);
    }

    private withGoblinName(thread: ThreadRecord): ThreadSummary {
        return {
            ...thread,
            goblinName: nameFromSeed(thread.id),
        };
    }

    private syncUserDir(): void {
        this.cursorAdapter.setUserDir(this.store.getSettings().cursorUserDir);
    }

}
