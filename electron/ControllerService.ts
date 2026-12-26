import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
    AddedWorkspace,
    AgentProvider,
    AppSettings,
    BrowserOption,
    BuryResult,
    KillResult,
    GoblinMatch,
    McpAccessToken,
    Personality,
    ThreadFeed,
    ThreadPresence,
    StartThreadOptions,
    StartThreadResult,
    ThreadSummary,
    WorkspaceCatalogEntry,
    WorkspaceHoverSummary,
    WorkspaceSummary,
} from './Api.js';
import { AntigravityAdapter } from './adapters/AntigravityAdapter.js';
import { ClaudeAdapter } from './adapters/ClaudeAdapter.js';
import { CodexAdapter } from './adapters/CodexAdapter.js';
import { CursorAdapter } from './adapters/CursorAdapter.js';
import { CursorCloud, folderRepo, folderRepoUrl } from './adapters/CursorCloud.js';
import { CloudChatProcess } from './adapters/CursorCloudChat.js';
import { CursorWorkers } from './adapters/CursorWorkers.js';
import { bandProvider, isBandWorkspace, type ThreadRecord } from './adapters/types.js';
import { BrowserLauncher } from './BrowserLauncher.js';
import type { WatchTarget } from './LiveWatcher.js';
import type { TerminalLaunch } from './TerminalManager.js';
import { nameFromSeed } from './personality/names.js';
import { PersonalityStore } from './personality/PersonalityStore.js';
import type { ConnectionsStore } from './connections/ConnectionServer.js';

export class ControllerService {

    private readonly store: PersonalityStore;
    private readonly cursorAdapter: CursorAdapter;
    private readonly claudeAdapter: ClaudeAdapter;
    private readonly codexAdapter: CodexAdapter;
    private readonly antigravityAdapter: AntigravityAdapter;
    private readonly browserLauncher: BrowserLauncher;
    private readonly bootstrapToken: string | null;
    // Threads started from the app, until their agent writes them to disk.
    private readonly startedThreads = new Map<string, TerminalLaunch>();
    // Run Cursor threads that also show in the Cursor app, on this machine.
    private readonly cursorWorkers = new CursorWorkers();

    constructor(
        store = new PersonalityStore(),
        bootstrapToken: string | null = null,
    ) {
        this.store = store;
        const settings = store.getSettings();
        this.cursorAdapter = new CursorAdapter(settings.cursorUserDir);
        this.claudeAdapter = new ClaudeAdapter(settings.claudeConfigDir);
        this.codexAdapter = new CodexAdapter((threadId, thread) => store.setCodexThread(threadId, thread));
        this.antigravityAdapter = new AntigravityAdapter((threadId, thread) => store.setAntigravityThread(threadId, thread));
        this.browserLauncher = new BrowserLauncher();
        this.bootstrapToken = bootstrapToken;
    }

    /** Folders whose agent sessions belong to the app itself (the overlord's harness). */
    private readonly privateFolders = new Set<string>();

    /** Keep a folder's sessions out of every workspace list. */
    hideFolder(folder: string) {
        this.privateFolders.add(path.resolve(folder));
        try {
            this.privateFolders.add(fs.realpathSync(folder));
        } catch {
            // Not created yet; the resolved path is enough.
        }
    }

    private isPrivateFolder(folder: string): boolean {
        return this.privateFolders.has(path.resolve(folder));
    }

    async listWorkspaces(): Promise<WorkspaceSummary[]> {
        this.syncAdapters();
        // A folder used from both Cursor and Claude is one workspace.
        const workspaces = byFolder([
            ...await this.cursorAdapter.listWorkspaces(),
            ...await this.claudeWorkspaces(),
            ...(this.codexEnabled() ? await this.codexAdapter.listWorkspaces() : []),
            ...(this.antigravityEnabled() ? await this.antigravityAdapter.listWorkspaces() : []),
        ].filter((workspace) => !this.isPrivateFolder(workspace.path)));
        const enriched: WorkspaceSummary[] = [];
        for (const workspace of workspaces) {
            const threads = await this.listAdapterThreads(workspace.id);
            const counts = {
                active: 0,
                thinking: 0,
                idle: 0,
                sleeping: 0,
                dead: 0,
            };
            for (const thread of threads) {
                if (this.isHidden(thread.id)) {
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

    /** Everything on disk the adapters read, for the live file watcher. */
    watchTargets(): WatchTarget[] {
        this.syncAdapters();
        return [
            ...this.cursorAdapter.watchTargets(),
            ...(this.claudeEnabled() ? this.claudeAdapter.watchTargets() : []),
            ...(this.codexEnabled() ? this.codexAdapter.watchTargets() : []),
            ...(this.antigravityEnabled() ? this.antigravityAdapter.watchTargets() : []),
        ];
    }

    async listCatalogWorkspaces(): Promise<WorkspaceCatalogEntry[]> {
        this.syncAdapters();
        const catalog = byFolder([
            ...await this.cursorAdapter.listCatalogWorkspaces(),
            ...await this.claudeCatalog(),
            ...(this.codexEnabled() ? await this.codexAdapter.listCatalogWorkspaces() : []),
            ...(this.antigravityEnabled() ? await this.antigravityAdapter.listCatalogWorkspaces() : []),
        ].filter((workspace) => !this.isPrivateFolder(workspace.path)), (kept, other) => ({
            ...kept,
            threadCount: kept.threadCount + other.threadCount,
            open: kept.open || other.open,
        }));
        catalog.sort((a, b) => a.name.localeCompare(b.name));
        return catalog;
    }

    /** Every known workspace that is a git repository, once per folder. */
    async gitWorkspaces(): Promise<Array<{ name: string; path: string }>> {
        const found = new Map<string, { name: string; path: string }>();
        for (const { name, path: folder } of await this.listCatalogWorkspaces()) {
            if (!found.has(name) && fs.existsSync(path.join(folder, '.git', 'HEAD'))) {
                found.set(name, { name, path: folder });
            }
        }
        return [...found.values()];
    }

    async listThreads(workspaceId: string): Promise<ThreadSummary[]> {
        this.syncAdapters();
        const threads = await this.listAdapterThreads(workspaceId);
        const present: ThreadSummary[] = [];
        for (const thread of threads) {
            if (this.isHidden(thread.id)) {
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
        this.syncAdapters();
        if (this.claudeEnabled() && this.claudeAdapter.ownsThread(threadId)) {
            return this.claudeAdapter.getThreadThought(threadId, workspacePath);
        }
        if (this.ownsCodexThread(threadId)) {
            return this.codexAdapter.getThreadThought(threadId);
        }
        if (this.ownsAntigravityThread(threadId)) {
            return this.antigravityAdapter.getThreadThought(threadId);
        }
        return this.cursorAdapter.getThreadThought(threadId, workspacePath);
    }

    async getWorkspaceHoverSummary(
        workspaceId: string,
        workspacePath: string,
        workspaceName: string,
    ): Promise<WorkspaceHoverSummary> {
        this.syncAdapters();
        const personality = this.store.getPersonality(workspaceId);
        const hobby = personality.traits[2] ?? personality.traits.at(-1) ?? '';
        const threads = await this.listAdapterThreads(workspaceId);
        const lines = [];
        for (const thread of threads) {
            if (this.store.isThreadClosed(thread.id)) {
                continue;
            }
            if (thread.activity !== 'active' && thread.activity !== 'idle') {
                continue;
            }
            const lastMessage = await this.getThreadThought(thread.id, workspacePath);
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
        this.syncAdapters();
        if (this.claudeEnabled() && this.claudeAdapter.ownsThread(threadId)) {
            return this.claudeAdapter.getThreadFeed(threadId, threadName);
        }
        if (this.ownsCodexThread(threadId)) {
            return this.codexAdapter.getThreadFeed(threadId, threadName);
        }
        if (this.ownsAntigravityThread(threadId)) {
            return this.antigravityAdapter.getThreadFeed(threadId, threadName);
        }
        return this.cursorAdapter.getThreadFeed(threadId, threadName);
    }

    terminalLaunch(threadId: string, workspacePath: string): TerminalLaunch {
        this.syncAdapters();
        if (this.cursorAdapter.isCloudThread(threadId)) {
            return this.cloudChatLaunch(threadId);
        }
        if (this.claudeEnabled() && this.claudeAdapter.ownsThread(threadId)) {
            return this.claudeAdapter.terminalLaunch(threadId, workspacePath, this.store.remoteName(threadId));
        }
        if (this.ownsAntigravityThread(threadId)) {
            return this.antigravityAdapter.terminalLaunch(threadId, workspacePath);
        }
        const codex = this.ownsCodexThread(threadId) ? this.codexAdapter.terminalLaunch(threadId, workspacePath) : null;
        if (codex) {
            return codex;
        }
        // Started here but nothing on disk yet (no message sent): launch it the
        // same way again rather than guessing the provider.
        const started = this.startedThreads.get(threadId);
        if (started) {
            return started;
        }
        return this.cursorAdapter.terminalLaunch(threadId, workspacePath);
    }

    /**
     * Prepare a new thread in `directory` (created if missing). Returns the
     * thread details plus how to launch its agent. With `showInApp`, the
     * thread also shows in its provider's own app: a Claude one through Remote
     * Control, then and whenever it's resumed; a Cursor one as a Cursor agent
     * run on this machine by a worker (see cursorAppThread). Codex and
     * Antigravity threads always show in their apps: Codex's app lists the
     * CLI's threads, and an Antigravity thread is one of the app's
     * conversations.
     */
    async startThread(
        provider: AgentProvider,
        directory: string,
        initialPrompt: string | null = null,
        options: StartThreadOptions = {},
    ): Promise<StartThreadResult & { launch: TerminalLaunch }> {
        this.syncAdapters();
        const workspacePath = this.prepareDirectory(directory);
        let threadId: string;
        let workspaceId: string;
        let launch: TerminalLaunch;
        if (provider === 'claude') {
            if (!this.claudeEnabled()) {
                throw new Error('Claude is turned off in Settings.');
            }
            threadId = randomUUID();
            workspaceId = this.claudeAdapter.workspaceIdForPath(workspacePath);
            const remoteName = options.showInApp ? remoteThreadName(workspacePath, initialPrompt) : null;
            if (remoteName) {
                this.store.setRemoteName(threadId, remoteName);
            }
            launch = this.claudeAdapter.newSessionLaunch(threadId, workspacePath, remoteName);
        } else if (provider === 'codex') {
            if (!this.codexEnabled()) {
                throw new Error('Codex is turned off in Settings.');
            }
            threadId = randomUUID();
            this.store.setCodexThread(threadId, { folder: workspacePath, startedAt: Date.now(), sessionId: null });
            this.syncAdapters();
            workspaceId = this.codexAdapter.workspaceIdForPath(workspacePath);
            launch = this.codexAdapter.newThreadLaunch(workspacePath);
        } else if (provider === 'antigravity') {
            if (!this.antigravityEnabled()) {
                throw new Error('Antigravity is turned off in Settings.');
            }
            threadId = await this.antigravityAdapter.createThread(remoteThreadName(workspacePath, initialPrompt));
            this.store.setAntigravityThread(threadId, { folder: workspacePath, createdAt: Date.now(), briefed: false });
            this.syncAdapters();
            workspaceId = this.antigravityAdapter.workspaceIdForPath(workspacePath);
            launch = this.antigravityAdapter.terminalLaunch(threadId, workspacePath, initialPrompt);
        } else if (options.showInApp) {
            threadId = this.cursorAppThread(workspacePath, initialPrompt);
            workspaceId = this.cursorAdapter.workspaceIdForPath(workspacePath);
            launch = this.cloudChatLaunch(threadId, initialPrompt);
        } else {
            threadId = await this.cursorAdapter.createChat(workspacePath);
            workspaceId = this.cursorAdapter.workspaceIdForPath(workspacePath);
            launch = this.cursorAdapter.terminalLaunch(threadId, workspacePath);
            launch.cwd = workspacePath;
        }
        // The folder may already be a workspace under the other provider's id.
        const known = await this.knownWorkspace(workspacePath);
        if (known) {
            workspaceId = known.id;
        }
        // Later restarts resume the thread; only this first launch sends the prompt.
        if (!launch.virtual) {
            this.startedThreads.set(threadId, { ...launch, args: [...launch.args] });
        }
        if (initialPrompt?.trim() && !launch.virtual) {
            launch = { ...launch, args: [...launch.args, initialPrompt.trim()] };
        }
        return {
            threadId,
            provider,
            workspaceId,
            workspacePath,
            workspaceName: path.basename(workspacePath) || workspacePath,
            launch,
        };
    }

    /**
     * A new Cursor thread that also shows in the Cursor app: a Cursor agent
     * run on this machine, in `folder`, by a worker there. Cursor creates the
     * agent with its first message, so until then it's only a promise (an id
     * Cursor will accept, and where to run it). Cursor needs the folder to be
     * a GitHub repository it can reach.
     */
    private cursorAppThread(folder: string, initialPrompt: string | null): string {
        if (!this.store.getSettings().cursorApiKey?.trim()) {
            throw new Error('Add your Cursor API key in Settings to show Cursor threads in the Cursor app.');
        }
        const repo = folderRepo(folder);
        if (!repo?.startsWith('github.com/')) {
            throw new Error(
                'To show a Cursor thread in the Cursor app, its folder must be a GitHub repository'
                + ' (with an origin remote) that Cursor\'s GitHub app can reach.',
            );
        }
        const threadId = `bc-${randomUUID()}`;
        this.store.setCursorAppThread(threadId, {
            folder,
            name: remoteThreadName(folder, initialPrompt),
            createdAt: Date.now(),
            started: false,
        });
        this.syncAdapters();
        return threadId;
    }

    /**
     * A cloud agent's thread in the terminal: its conversation, and a line to
     * reply on (CloudChatProcess). One started here runs on this machine, so
     * its worker is started first if it isn't running.
     */
    private cloudChatLaunch(threadId: string, firstMessage: string | null = null): TerminalLaunch {
        const cloud = this.cursorAdapter.cloudApi();
        const appThread = this.store.cursorAppThread(threadId);
        const ensureWorker = async (folder: string) => {
            const apiKey = this.store.getSettings().cursorApiKey?.trim();
            if (!apiKey) {
                throw new Error('Add your Cursor API key in Settings first.');
            }
            return this.cursorWorkers.ensure(folder, apiKey);
        };
        const start = appThread && !appThread.started
            ? async (text: string) => {
                const repoUrl = folderRepoUrl(appThread.folder);
                if (!repoUrl) {
                    throw new Error(`${appThread.folder} no longer has a git origin for Cursor to work on.`);
                }
                const name = remoteThreadName(appThread.folder, text);
                await cloud.launch({
                    agentId: threadId,
                    name,
                    text,
                    machine: await ensureWorker(appThread.folder),
                    repoUrl,
                });
                this.store.setCursorAppThread(threadId, { ...appThread, name, started: true });
                this.syncAdapters();
            }
            : undefined;
        return {
            command: '',
            args: [],
            cwd: appThread?.folder ?? os.homedir(),
            virtual: (cols) => new CloudChatProcess({
                title: appThread?.name ?? 'Cursor cloud agent',
                where: appThread
                    ? `Runs on this machine in ${tildePath(appThread.folder)}, and shows in the Cursor app.`
                    : 'A Cursor cloud agent: replies here or in the Cursor app go to the same conversation.',
                url: cloud.agentUrl(threadId),
                backend: {
                    status: async (fresh) => {
                        const status = await cloud.status(threadId, fresh ? 0 : 2_000);
                        return status ? { name: status.name, working: CursorCloud.isWorking(status) } : null;
                    },
                    conversation: (fresh) => cloud.conversation(threadId, fresh ? 0 : 2_000),
                    send: (text) => cloud.send(threadId, text),
                },
                prepare: appThread?.started ? async () => { await ensureWorker(appThread.folder); } : undefined,
                start,
                startHint: 'Type the first message to start the agent. It shows in the Cursor app too.',
                firstMessage,
            }, cols),
        };
    }

    /** Stop the workers running Cursor app threads (the app is quitting). */
    stopCursorWorkers() {
        this.cursorWorkers.stopAll();
    }

    /**
     * Make `directory` (created if missing) a workspace in the app. The camp
     * shows the folders open in the editor, so open it there unless it is
     * already (or Claude has sessions in it, which puts it in the camp too).
     */
    async addWorkspace(directory: string): Promise<AddedWorkspace> {
        this.syncAdapters();
        const workspacePath = this.prepareDirectory(directory);
        const known = await this.knownWorkspace(workspacePath);
        if (!known?.open) {
            await this.openWorkspace(workspacePath);
        }
        return {
            workspaceId: known?.id ?? this.cursorAdapter.workspaceIdForPath(workspacePath),
            workspacePath,
            workspaceName: path.basename(workspacePath) || workspacePath,
        };
    }

    /** The catalog's entry for a folder, under whichever provider's id it has. */
    private async knownWorkspace(folder: string): Promise<WorkspaceCatalogEntry | undefined> {
        return (await this.listCatalogWorkspaces()).find((workspace) => sameFolder(workspace.path, folder));
    }

    private prepareDirectory(directory: string): string {
        const trimmed = directory.trim();
        if (!trimmed) {
            throw new Error('Choose a folder to start the thread in.');
        }
        const expanded = trimmed === '~' || trimmed.startsWith('~/')
            ? path.join(os.homedir(), trimmed.slice(1))
            : trimmed;
        if (!path.isAbsolute(expanded)) {
            throw new Error('Use a full path, e.g. ~/code/my-project.');
        }
        if (fs.existsSync(expanded) && !fs.statSync(expanded).isDirectory()) {
            throw new Error(`${expanded} is a file, not a folder.`);
        }
        fs.mkdirSync(expanded, { recursive: true });
        // Agents record the real path (/tmp → /private/tmp); match their ids.
        return fs.realpathSync(expanded);
    }

    /**
     * Can the thread's own CLI resume it, or does it need continuing from its
     * transcript in a new chat (Cursor editor threads the CLI can't open)?
     */
    resumePlan(threadId: string): 'resume' | 'continue' {
        this.syncAdapters();
        if ((this.claudeEnabled() && this.claudeAdapter.ownsThread(threadId))
            || this.ownsCodexThread(threadId) || this.ownsAntigravityThread(threadId)) {
            return 'resume';
        }
        if (this.startedThreads.has(threadId) || this.cursorAdapter.isCloudThread(threadId)
            || this.cursorAdapter.canResumeInCli(threadId)) {
            return 'resume';
        }
        return 'continue';
    }

    /** The thread that continued this one from its transcript, if any. */
    continuationOf(threadId: string): string | null {
        return this.store.continuationOf(threadId);
    }

    /**
     * Start a new Cursor agent chat that reads `threadId`'s transcript and
     * carries on from it. The old thread is then hidden in favour of the new.
     */
    async continueThread(
        threadId: string,
        workspacePath: string,
        title: string,
    ): Promise<{ threadId: string; launch: TerminalLaunch }> {
        this.syncAdapters();
        // A folderless thread (the Cursor Horde) carries on in the horde's own folder.
        const cwd = isBandWorkspace(this.cursorAdapter.workspaceIdForPath(workspacePath))
            ? this.cursorAdapter.hordeFolder()
            : this.prepareDirectory(workspacePath);
        const handoff = await this.cursorAdapter.writeHandoffTranscript(threadId, cwd, title);
        const newThreadId = await this.cursorAdapter.createChat(cwd);
        const prompt = [
            `This chat continues an earlier Cursor agent thread ("${title}") that can't be resumed directly.`,
            `Its transcript is at ${handoff}.`,
            'Read it first, then briefly summarise where we left off and what was still open,',
            'and wait for my next instruction before doing anything else.',
        ].join(' ');
        const resume = this.cursorAdapter.terminalLaunch(newThreadId, cwd);
        resume.cwd = cwd;
        // If the agent is restarted later it should resume, not re-send the handoff.
        this.startedThreads.set(newThreadId, resume);
        this.store.setContinuation(threadId, newThreadId);
        return {
            threadId: newThreadId,
            launch: { ...resume, args: [...resume.args, prompt] },
        };
    }

    /** Is this thread's agent already running somewhere other than our own terminals? */
    async isThreadLiveElsewhere(threadId: string, ownPids: Set<number>): Promise<boolean> {
        this.syncAdapters();
        if (this.cursorAdapter.isCloudThread(threadId)) {
            // Its chat lives in Cursor; any number of windows can follow it.
            return false;
        }
        if (this.claudeEnabled() && this.claudeAdapter.ownsThread(threadId)) {
            return this.claudeAdapter.livePids(threadId).some((pid) => !ownPids.has(pid));
        }
        if (this.ownsAntigravityThread(threadId)) {
            // A chat through the Antigravity app; any number can follow it.
            return false;
        }
        if (this.ownsCodexThread(threadId)) {
            return this.codexAdapter.livePids(threadId).some((pid) => !ownPids.has(pid));
        }
        return (await this.cursorAdapter.liveAgentPid(threadId, ownPids)) !== null;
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

    mutedThreads(): string[] {
        return this.store.mutedThreads();
    }

    setThreadMuted(threadId: string, muted: boolean): void {
        this.store.setThreadMuted(threadId, muted);
    }

    closeThread(threadId: string): void {
        this.store.closeThread(threadId);
    }

    reopenThread(threadId: string): void {
        this.store.reopenThread(threadId);
    }

    /**
     * Thrown in the fire: an idle or sleeping thread is dead from now on (the
     * app's own say-so: its agent's history is untouched). It lies in the
     * graveyard, to be buried for good from there, unless it's carried on
     * with again (then it's alive again).
     */
    async killThread(workspaceId: string, threadId: string): Promise<KillResult> {
        this.syncAdapters();
        const thread = (await this.listAdapterThreads(workspaceId)).find((each) => each.id === threadId);
        if (!thread) {
            return { killed: false, reason: 'That thread is no longer in this camp.' };
        }
        if (thread.activity === 'active' || thread.activity === 'thinking') {
            return { killed: false, reason: 'That goblin is still at work.' };
        }
        this.store.killThread(threadId, Date.now());
        return { killed: true };
    }

    /**
     * Bury a dead thread: take it out of its provider's history for good, by
     * handing everything on disk that makes it up to `discard` (the app moves
     * it to the Trash). Only a thread listed dead in this workspace (dead of
     * age, or thrown in the fire), never one whose agent is still running
     * anywhere (this app's terminals included), and only where the thread is
     * files of its own: Claude Code sessions and cursor-agent chats. Cursor's editor and cloud chats, Codex and
     * Antigravity keep their threads in their own databases, which aren't
     * the app's to change.
     */
    async buryThread(
        workspaceId: string,
        threadId: string,
        discard: (filePath: string) => Promise<void>,
    ): Promise<BuryResult> {
        this.syncAdapters();
        const thread = (await this.listAdapterThreads(workspaceId)).find((each) => each.id === threadId);
        if (!thread) {
            return { buried: false, reason: 'That thread is no longer in this camp.' };
        }
        if (thread.activity !== 'dead') {
            return { buried: false, reason: 'Only the dead can be buried.' };
        }
        if (await this.isThreadLiveElsewhere(threadId, new Set())) {
            return { buried: false, reason: "That thread's agent is still running: close it first." };
        }
        let files: string[] = [];
        if (this.claudeEnabled() && this.claudeAdapter.ownsThread(threadId)) {
            files = this.claudeAdapter.threadFiles(threadId);
        } else if (this.ownsCodexThread(threadId) || this.ownsAntigravityThread(threadId)) {
            files = [];
        } else {
            files = this.cursorAdapter.threadFiles(threadId);
        }
        if (!files.length) {
            return { buried: false, reason: "That thread lives in its app's own records; it can't be buried from here." };
        }
        for (const filePath of files) {
            await discard(filePath);
        }
        this.store.forgetThread(threadId);
        return { buried: true, files };
    }

    async listWorkspaceThreads(workspaceId: string): Promise<ThreadPresence[]> {
        this.syncAdapters();
        const threads = await this.listAdapterThreads(workspaceId);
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
        this.syncAdapters();
        const needle = name.trim().toLowerCase();
        if (!needle) {
            return [];
        }
        const workspaces = await this.listCatalogWorkspaces();
        const exact: GoblinMatch[] = [];
        const partial: GoblinMatch[] = [];
        for (const workspace of workspaces) {
            const threads = await this.listAdapterThreads(workspace.id);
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
        await this.openThread(match.threadId, match.workspacePath);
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
        this.syncAdapters();
        await this.cursorAdapter.openWorkspace(workspacePath);
    }

    async openThread(threadId: string, workspacePath: string): Promise<void> {
        this.syncAdapters();
        if (this.claudeEnabled() && this.claudeAdapter.ownsThread(threadId)) {
            // Take the user to the workspace; if the session is live in one of
            // the editor's terminals, show that terminal too.
            const livePids = this.claudeAdapter.livePids(threadId);
            await this.cursorAdapter.openWorkspaceFocusing(
                workspacePath,
                threadId,
                this.cursorAdapter.shellPidForAgent(livePids),
            );
            return;
        }
        if (this.ownsCodexThread(threadId)) {
            await openApp('com.openai.codex');
            return;
        }
        if (this.ownsAntigravityThread(threadId)) {
            await openApp('com.google.antigravity');
            return;
        }
        await this.cursorAdapter.openThread(threadId, workspacePath);
    }

    getSettings(): AppSettings {
        return this.store.getSettings();
    }

    /** The connection server's devices and settings (it reads and writes them itself). */
    connectionsStore(): ConnectionsStore {
        return this.store;
    }

    /** The first-run setup version finished (or skipped), or null for none yet. */
    onboardingVersion(): number | null {
        return this.store.onboardingVersion();
    }

    setOnboardingVersion(version: number | null) {
        this.store.setOnboardingVersion(version);
    }

    saveSettings(settings: Partial<AppSettings>): AppSettings {
        const saved = this.store.saveSettings(settings);
        this.cursorAdapter.setUserDir(saved.cursorUserDir);
        this.claudeAdapter.setConfigDir(saved.claudeConfigDir);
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

    /** Left out of the cast: closed by the user, or continued in a newer thread. */
    private isHidden(threadId: string): boolean {
        return this.store.isThreadClosed(threadId) || this.store.continuationOf(threadId) !== null;
    }

    private withGoblinName(thread: ThreadRecord): ThreadSummary {
        return {
            ...thread,
            goblinName: nameFromSeed(thread.id),
        };
    }

    private syncAdapters(): void {
        const settings = this.store.getSettings();
        this.cursorAdapter.setUserDir(settings.cursorUserDir);
        this.cursorAdapter.setApiKey(settings.cursorApiKey);
        this.cursorAdapter.setAppThreads(this.store.cursorAppThreads());
        this.claudeAdapter.setConfigDir(settings.claudeConfigDir);
        this.codexAdapter.setStarted(this.store.codexThreads());
        this.antigravityAdapter.setStarted(this.store.antigravityThreads());
    }

    private claudeEnabled(): boolean {
        return this.store.getSettings().claudeEnabled;
    }

    private codexEnabled(): boolean {
        return this.store.getSettings().codexEnabled;
    }

    private antigravityEnabled(): boolean {
        return this.store.getSettings().antigravityEnabled;
    }

    private ownsCodexThread(threadId: string): boolean {
        return this.codexEnabled() && this.codexAdapter.ownsThread(threadId);
    }

    private ownsAntigravityThread(threadId: string): boolean {
        return this.antigravityEnabled() && this.antigravityAdapter.ownsThread(threadId);
    }

    private async claudeWorkspaces() {
        if (!this.claudeEnabled()) {
            return [];
        }
        return this.claudeAdapter.listWorkspaces();
    }

    private async claudeCatalog() {
        if (!this.claudeEnabled()) {
            return [];
        }
        return this.claudeAdapter.listCatalogWorkspaces();
    }

    /**
     * Every thread in a workspace's folder, from every provider, under the id
     * the workspace was asked for. A band's are only its own provider's.
     */
    /** A workspace's threads, those thrown in the fire listed dead (see killThread). */
    private async listAdapterThreads(workspaceId: string): Promise<ThreadRecord[]> {
        const threads = await this.listProviderThreads(workspaceId);
        const killed = this.store.killedThreads();
        return threads.map((thread) => {
            const killedAt = killed[thread.id];
            if (killedAt === undefined) {
                return thread;
            }
            // Carried on with since (a moment's grace for the clocks): alive again.
            if ((thread.updatedAt ?? 0) > killedAt + 2000) {
                this.store.reviveThread(thread.id);
                return thread;
            }
            return { ...thread, activity: 'dead', busy: false };
        });
    }

    private async listProviderThreads(workspaceId: string): Promise<ThreadRecord[]> {
        const band = bandProvider(workspaceId);
        if (band === 'codex') {
            return this.codexEnabled() ? this.codexAdapter.listThreads(workspaceId) : [];
        }
        if (band === 'antigravity') {
            return this.antigravityEnabled() ? this.antigravityAdapter.listThreads(workspaceId) : [];
        }
        const owner = this.claudeAdapter.ownsWorkspace(workspaceId)
            ? 'claude'
            : this.codexAdapter.ownsWorkspace(workspaceId)
                ? 'codex'
                : this.antigravityAdapter.ownsWorkspace(workspaceId) ? 'antigravity' : 'cursor';
        const folder = {
            claude: () => this.claudeAdapter.pathForWorkspace(workspaceId),
            codex: () => this.codexAdapter.pathForWorkspace(workspaceId),
            antigravity: () => this.antigravityAdapter.pathForWorkspace(workspaceId),
            cursor: () => this.cursorAdapter.pathForWorkspace(workspaceId),
        }[owner]();
        // The workspace's own provider by its id; the others by its folder
        // (a band's folder is its own, so they find nothing there).
        const idFor = (provider: typeof owner, forPath: (folder: string) => string) => (
            owner === provider ? workspaceId : folder ? forPath(folder) : null
        );
        const cursorId = idFor('cursor', (dir) => this.cursorAdapter.workspaceIdForPath(dir));
        const claudeId = this.claudeEnabled() ? idFor('claude', (dir) => this.claudeAdapter.workspaceIdForPath(dir)) : null;
        const inBand = isBandWorkspace(workspaceId);
        const codexId = this.codexEnabled() && !inBand ? idFor('codex', (dir) => this.codexAdapter.workspaceIdForPath(dir)) : null;
        const antigravityId = this.antigravityEnabled() && !inBand
            ? idFor('antigravity', (dir) => this.antigravityAdapter.workspaceIdForPath(dir))
            : null;
        const lists = await Promise.all([
            cursorId ? this.cursorAdapter.listThreads(cursorId) : [],
            claudeId ? this.claudeAdapter.listThreads(claudeId) : [],
            codexId && !isBandWorkspace(codexId) ? this.codexAdapter.listThreads(codexId) : [],
            antigravityId && !isBandWorkspace(antigravityId) ? this.antigravityAdapter.listThreads(antigravityId) : [],
        ]);
        const nonEmpty = lists.filter((list) => list.length);
        if (nonEmpty.length <= 1) {
            return nonEmpty[0] ?? [];
        }
        return nonEmpty.flat()
            .map((thread) => ({ ...thread, workspaceId }))
            .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
    }

}

/** Bring an app to the front (macOS), by its bundle id. */
async function openApp(bundleId: string): Promise<void> {
    if (process.platform !== 'darwin') {
        return;
    }
    await new Promise<void>((resolve) => {
        execFile('open', ['-b', bundleId], () => resolve());
    });
}

function folderKey(folder: string): string {
    return path.resolve(folder).replace(/[\\/]+$/, '');
}

function sameFolder(a: string, b: string): boolean {
    return folderKey(a) === folderKey(b);
}

/**
 * One entry per folder. Cursor's entry wins (it's listed first), so a
 * workspace keeps its id, and its goblin, once Claude is used there too.
 */
function byFolder<T extends { path: string }>(
    workspaces: T[],
    merge: (kept: T, other: T) => T = (kept) => kept,
): T[] {
    const seen = new Map<string, T>();
    for (const workspace of workspaces) {
        const key = folderKey(workspace.path);
        const kept = seen.get(key);
        seen.set(key, kept ? merge(kept, workspace) : workspace);
    }
    return [...seen.values()];
}

/**
 * What a thread is called in the Claude app until it names itself: its
 * folder, and the start of its first prompt if it has one.
 */
function tildePath(folder: string): string {
    const home = os.homedir();
    return folder === home || folder.startsWith(`${home}/`) ? `~${folder.slice(home.length)}` : folder;
}

function remoteThreadName(workspacePath: string, initialPrompt: string | null): string {
    const folder = path.basename(workspacePath) || workspacePath;
    const prompt = initialPrompt?.trim().replace(/\s+/g, ' ') ?? '';
    if (!prompt) {
        return folder;
    }
    return `${folder}: ${prompt.length > 40 ? `${prompt.slice(0, 39)}…` : prompt}`;
}
