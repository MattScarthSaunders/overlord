import { createHash } from 'node:crypto';
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type {
    ChatMessage,
    ThreadFeed,
    ThreadFeedEntry,
    ThreadFeedStep,
    WorkspaceCatalogEntry,
} from '../Api.js';
import type { WatchTarget } from '../LiveWatcher.js';
import type { CursorAppThread } from '../personality/PersonalityStore.js';
import { appHome } from '../Profile.js';
import type { TerminalLaunch } from '../TerminalManager.js';
import { CursorCloud, folderRepo, type CloudAgent } from './CursorCloud.js';
import { openReadonlyDb, readKv, type SqliteDb } from './SqliteRead.js';
import {
    ageActivity,
    classifyActivity,
    livenessMatters,
    type LiveState,
    type TranscriptTail,
} from './activity.js';
import {
    bandWorkspaceId,
    type AgentAdapter,
    type ThreadActivity,
    type ThreadRecord,
    type WorkspaceRecord,
} from './types.js';

const execFileAsync = promisify(execFile);
const focusExtensionId = 'overlord.overlord-focus';
/** The extension under the app's old name (Agent Controller): removed when the new one goes in. */
const oldFocusExtensionPrefix = 'agent-controller.agent-controller-focus-';
const focusRequestPath = path.join(os.homedir(), '.overlord', 'focus-request.json');
const editorApps = ['Visual Studio Code', 'Cursor'] as const;

/**
 * The Cursor Horde: Cursor threads with no folder of their own. Chats from an
 * editor window with no folder open (their transcripts under
 * `~/.cursor/projects/empty-window`), cloud agents on no repository we have
 * open (started as a new project, e.g. from Slack), and agents continued or
 * started from the app in its own scratch folder, `hordePath`.
 */
const bandId = bandWorkspaceId('cursor');
const hordePath = path.join(appHome, 'cursor-horde');
const emptyWindowRoot = path.join(os.homedir(), '.cursor', 'projects', 'empty-window');

type ComposerEntry = {
    composerId: string;
    name?: string;
    createdAt?: number;
    lastUpdatedAt?: number;
    isArchived?: boolean;
    isDraft?: boolean;
};

type ComposerDataFile = {
    allComposers?: ComposerEntry[];
    selectedComposerIds?: string[];
};

type BubbleJson = {
    type?: number;
    text?: string;
    rawText?: string;
    createdAt?: number | string;
};

export class CursorAdapter implements AgentAdapter {

    private focusExtensionReady = false;
    private shellPidCache = new Map<string, { pid: number; expiresAt: number }>();
    private readonly cloud = new CursorCloud();
    private appThreads: Record<string, CursorAppThread> = {};

    constructor(private cursorUserDir: string | null = null) {}

    setUserDir(cursorUserDir: string | null) {
        this.cursorUserDir = cursorUserDir;
    }

    /** The user's Cursor API key (Settings), for reading cloud agents' conversations. */
    setApiKey(apiKey: string | null) {
        this.cloud.setApiKey(apiKey);
    }

    /** Cursor threads started here that also show in the Cursor app (PersonalityStore). */
    setAppThreads(threads: Record<string, CursorAppThread>) {
        this.appThreads = threads;
    }

    /** Cursor's cloud agents API, with the user's key. */
    cloudApi(): CursorCloud {
        return this.cloud;
    }

    /** Is this a Cursor cloud agent (no local agent or transcript)? */
    isCloudThread(threadId: string): boolean {
        return this.cloud.owns(threadId);
    }

    /** The horde's scratch folder, where folderless chats are continued or started. */
    hordeFolder(): string {
        fs.mkdirSync(hordePath, { recursive: true });
        return hordePath;
    }

    /**
     * Chat metadata (`~/.cursor/chats/<hash>/<threadId>/meta.json`), transcripts
     * (`~/.cursor/projects/<project>/agent-transcripts/<threadId>/<threadId>.jsonl`)
     * and the editors' open-window list (`globalStorage/storage.json`).
     */
    watchTargets(): WatchTarget[] {
        const cursorHome = path.join(os.homedir(), '.cursor');
        const windowLists = [this.codeUserDir(), this.userDir()].map((userDir) => ({
            root: path.join(userDir, 'globalStorage'),
            recursive: false,
            match: (relativePath: string) => (relativePath === 'storage.json' ? null : undefined),
        }));
        return [
            {
                root: path.join(cursorHome, 'chats'),
                recursive: true,
                match: (relativePath) => {
                    const segments = relativePath.split('/');
                    if (segments.length === 1) {
                        return null;
                    }
                    if (segments.length === 3 && segments[2] === 'meta.json') {
                        return segments[1]!;
                    }
                    return undefined;
                },
            },
            {
                root: path.join(cursorHome, 'projects'),
                recursive: true,
                match: (relativePath) => {
                    const segments = relativePath.split('/');
                    if (segments[1] !== 'agent-transcripts' || segments.length < 3) {
                        return undefined;
                    }
                    return segments[2]!;
                },
            },
            ...windowLists,
        ];
    }

    async listWorkspaces(): Promise<WorkspaceRecord[]> {
        const workspaces: WorkspaceRecord[] = [];
        for (const folderPath of this.readOpenFolderPaths()) {
            workspaces.push(this.workspaceFromPath(folderPath));
        }
        workspaces.sort((a, b) => a.name.localeCompare(b.name));
        if ((await this.hordeThreads()).length) {
            workspaces.unshift({
                id: bandId,
                path: hordePath,
                name: 'Cursor Horde',
                provider: 'cursor',
                kind: 'band',
            });
        }
        return workspaces;
    }

    async listCatalogWorkspaces(): Promise<WorkspaceCatalogEntry[]> {
        const openPaths = new Set(this.readOpenFolderPaths());
        const byPath = new Map<string, WorkspaceRecord>();
        for (const workspace of this.workspaceIndex().values()) {
            byPath.set(workspace.path, this.workspaceFromPath(workspace.path));
        }
        for (const folderPath of this.readChatWorkspacePaths()) {
            // The horde's scratch folder isn't a workspace to pick.
            if (!byPath.has(folderPath) && !sameFolderPath(folderPath, hordePath)) {
                byPath.set(folderPath, this.workspaceFromPath(folderPath));
            }
        }
        for (const folderPath of openPaths) {
            if (!byPath.has(folderPath)) {
                byPath.set(folderPath, this.workspaceFromPath(folderPath));
            }
        }
        const catalog: WorkspaceCatalogEntry[] = [];
        for (const workspace of byPath.values()) {
            catalog.push({
                ...workspace,
                threadCount: this.countThreads(workspace.path, workspace.id),
                open: openPaths.has(workspace.path),
            });
        }
        catalog.sort((a, b) => a.name.localeCompare(b.name));
        return catalog;
    }

    async listThreads(workspaceId: string): Promise<ThreadRecord[]> {
        if (workspaceId === bandId) {
            return this.hordeThreads();
        }
        const folderPath = this.resolveWorkspacePath(workspaceId);
        if (folderPath) {
            // Cloud agents working on this folder's repository join its camp.
            const cloudThreads = this.cloudThreadsForFolder(folderPath, workspaceId);
            const chatThreads = await this.readChatThreads(folderPath, workspaceId);
            if (chatThreads.length) {
                return byRecency([...chatThreads, ...cloudThreads]);
            }
            const cursorWorkspace = this.workspaceIndex().get(folderPath);
            if (cursorWorkspace) {
                const composerThreads = this.readComposerThreads(
                    cursorWorkspace.id,
                    workspaceId,
                );
                return byRecency([...composerThreads, ...cloudThreads]);
            }
            return byRecency(cloudThreads);
        }
        const composerThreads = this.readComposerThreads(workspaceId, workspaceId);
        composerThreads.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
        return composerThreads;
    }

    async getThreadThought(
        threadId: string,
        workspacePath: string,
    ): Promise<string | null> {
        if (this.cloud.owns(threadId)) {
            return null;
        }
        const fromTranscript = this.readTranscriptThought(workspacePath, threadId)
            ?? this.readTranscriptThought(null, threadId);
        if (fromTranscript) {
            return fromTranscript;
        }
        const globalDbPath = path.join(this.userDir(), 'globalStorage', 'state.vscdb');
        if (!fs.existsSync(globalDbPath)) {
            return null;
        }
        const globalDb = openReadonlyDb(globalDbPath);
        try {
            return this.readLastThought(globalDb, threadId);
        } finally {
            globalDb.close();
        }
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

    /** How to run this chat interactively in an embedded terminal. */
    terminalLaunch(threadId: string, workspacePath: string): TerminalLaunch {
        return {
            command: 'cursor-agent',
            args: ['--resume', threadId],
            cwd: this.findThreadWorkspacePath(threadId) ?? workspacePath,
        };
    }

    workspaceIdForPath(folderPath: string): string {
        return sameFolderPath(folderPath, hordePath) ? bandId : this.pathId(folderPath);
    }

    /** The folder a workspace id stands for, if Cursor knows it. */
    pathForWorkspace(workspaceId: string): string | null {
        return workspaceId === bandId ? hordePath : this.resolveWorkspacePath(workspaceId);
    }

    /**
     * Create an empty chat for `folderPath` and return its id. Cursor only
     * writes the chat to disk once the first message is sent.
     */
    async createChat(folderPath: string): Promise<string> {
        // Login shell so the CLI is on PATH even when the app starts from Finder.
        const shell = process.env.SHELL || '/bin/zsh';
        const { stdout } = await execFileAsync(shell, ['-l', '-c', 'cursor-agent create-chat'], {
            cwd: folderPath,
            timeout: 30_000,
        });
        const id = stdout.trim().split(/\s+/).at(-1) ?? '';
        if (!/^[0-9a-f-]{36}$/i.test(id)) {
            throw new Error(`cursor-agent create-chat returned an unexpected id: ${stdout.trim()}`);
        }
        return id;
    }

    /**
     * Everything on disk that makes up a cursor-agent chat, for burying it:
     * its chat folder (`~/.cursor/chats/<hash>/<id>`) and its transcript
     * folders (`~/.cursor/projects/<project>/agent-transcripts/<id>`). Empty
     * for a cloud agent or an editor chat, which live in Cursor's own
     * database and servers rather than in files of their own.
     */
    threadFiles(threadId: string): string[] {
        if (this.cloud.owns(threadId)) {
            return [];
        }
        const cursorHome = path.join(os.homedir(), '.cursor');
        const chatDirs = subfolders(path.join(cursorHome, 'chats'))
            .map((hashDir) => path.join(hashDir, threadId))
            .filter((dir) => isFolder(dir));
        if (!chatDirs.length) {
            return [];
        }
        const transcriptDirs = subfolders(path.join(cursorHome, 'projects'))
            .map((projectDir) => path.join(projectDir, 'agent-transcripts', threadId))
            .filter((dir) => isFolder(dir));
        return [...chatDirs, ...transcriptDirs];
    }

    /**
     * Whether `cursor-agent --resume` can pick this thread up. Only chats the
     * CLI itself recorded (with a conversation) qualify; threads from the
     * Cursor editor's agent panel live elsewhere and the CLI would start an
     * empty chat instead.
     */
    canResumeInCli(threadId: string): boolean {
        const chatsRoot = path.join(os.homedir(), '.cursor', 'chats');
        if (!fs.existsSync(chatsRoot)) {
            return false;
        }
        for (const entry of fs.readdirSync(chatsRoot, { withFileTypes: true })) {
            if (!entry.isDirectory()) {
                continue;
            }
            const metaPath = path.join(chatsRoot, entry.name, threadId, 'meta.json');
            if (!fs.existsSync(metaPath)) {
                continue;
            }
            try {
                const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as { hasConversation?: boolean };
                return meta.hasConversation !== false;
            } catch {
                return false;
            }
        }
        return false;
    }

    /**
     * Write a readable copy of a thread's transcript for a new agent to read,
     * and return its path. Falls back to the editor's stored messages when
     * there's no transcript file.
     */
    async writeHandoffTranscript(
        threadId: string,
        workspacePath: string,
        title: string,
    ): Promise<string> {
        const transcriptPath = this.transcriptPathForThread(threadId)
            ?? this.existingPath(path.join(
                this.projectRoot(workspacePath),
                'agent-transcripts',
                threadId,
                `${threadId}.jsonl`,
            ));
        let entries: ThreadFeedEntry[] = transcriptPath ? this.parseTranscriptFeed(transcriptPath) : [];
        if (!entries.length) {
            entries = (await this.listMessages(threadId)).map((message) => ({
                id: message.id,
                role: message.role,
                text: message.text,
                steps: [],
            }));
        }
        if (!entries.length) {
            throw new Error('No transcript was found for this thread, so there is nothing to continue from.');
        }
        const lines = [
            `# Earlier Cursor agent thread: ${title}`,
            '',
            `- Workspace: ${workspacePath}`,
            `- Thread id: ${threadId}`,
            '- Contains the user\'s messages, the agent\'s replies and the tools it called. Tool output was not recorded.',
            '',
        ];
        for (const entry of entries) {
            lines.push(entry.role === 'user' ? '## User' : '## Agent', '');
            if (entry.text) {
                lines.push(entry.text.replace(/<\/?user_query>/g, '').trim(), '');
            }
            for (const step of entry.steps) {
                lines.push(`- Tool: ${step.name}${step.detail ? ` — ${step.detail}` : ''}`);
            }
            if (entry.steps.length) {
                lines.push('');
            }
        }
        const dir = path.join(appHome, 'handoffs');
        fs.mkdirSync(dir, { recursive: true });
        const filePath = path.join(dir, `${threadId}.md`);
        fs.writeFileSync(filePath, lines.join('\n'));
        return filePath;
    }

    private existingPath(filePath: string): string | null {
        return fs.existsSync(filePath) ? filePath : null;
    }

    /** Pid of a running cursor-agent process that has this chat open, if any. */
    async liveAgentPid(threadId: string, ignorePids: Set<number>): Promise<number | null> {
        const agentPids = (await this.listAgentPids()).filter((pid) => !ignorePids.has(pid));
        if (!agentPids.length) {
            return null;
        }
        return this.agentPidForThread(threadId, agentPids);
    }

    async openThread(threadId: string, workspacePath: string): Promise<void> {
        if (this.cloud.owns(threadId)) {
            await execFileAsync('open', [this.cloud.agentUrl(threadId)]);
            return;
        }
        if (sameFolderPath(workspacePath, hordePath) && !this.findThreadWorkspacePath(threadId)) {
            // A chat from a window with no folder: there's no folder to open it in.
            await execFileAsync('open', ['-a', 'Cursor']).catch(() => undefined);
            return;
        }
        await this.openWorkspaceFocusing(workspacePath, threadId, this.findShellPidForThread(threadId));
    }

    /**
     * Bring up the workspace in the editor, then, if the thread's agent is
     * running in one of the editor's integrated terminals, show that terminal.
     * Opening the workspace never waits on (or fails because of) the focus step.
     */
    async openWorkspaceFocusing(
        workspacePath: string,
        threadId: string,
        shellPid: Promise<number | null>,
    ): Promise<void> {
        try {
            this.ensureFocusExtension();
        } catch {
            // Focusing is a nicety; the workspace still opens.
        }
        const focus = shellPid.catch(() => null).then((pid) => {
            if (pid) {
                this.writeFocusRequest(pid, threadId);
            }
            return pid;
        });
        await this.openWorkspace(workspacePath);
        const pid = await focus;
        // Ask again once the window is up: a freshly opened window's extension
        // only reads the request when it activates.
        if (pid) {
            this.writeFocusRequest(pid, threadId);
        }
    }

    /** Shell pid of the terminal an agent process is running in. */
    async shellPidForAgent(agentPids: number[]): Promise<number | null> {
        for (const agentPid of agentPids) {
            const shellPid = await this.parentPid(agentPid);
            if (shellPid) {
                return shellPid;
            }
        }
        return null;
    }

    async listMessages(threadId: string): Promise<ChatMessage[]> {
        const fromTranscript = this.readTranscriptMessages(threadId);
        if (fromTranscript.length) {
            return fromTranscript;
        }
        const globalDbPath = path.join(this.userDir(), 'globalStorage', 'state.vscdb');
        if (!fs.existsSync(globalDbPath)) {
            return [];
        }
        const globalDb = openReadonlyDb(globalDbPath);
        try {
            return this.readBubbleMessages(globalDb, threadId);
        } finally {
            globalDb.close();
        }
    }

    async getThreadFeed(threadId: string, threadName: string): Promise<ThreadFeed> {
        const entries = this.cloud.owns(threadId)
            ? (this.appThreads[threadId]?.started === false ? [] : await this.cloud.conversation(threadId))
            : this.readTranscriptFeed(threadId);
        return {
            threadId,
            threadName,
            entries: entries.slice(-16),
        };
    }

    /** Everything in the horde: see `bandId`. */
    private async hordeThreads(): Promise<ThreadRecord[]> {
        const openRepos = new Set(
            this.readOpenFolderPaths().map((folder) => folderRepo(folder)).filter((repo): repo is string => Boolean(repo)),
        );
        const cloud = this.cloudAgents()
            .filter((agent) => !agent.repo || !openRepos.has(agent.repo))
            .map((agent) => cloudThread(this.withLiveActivity(agent), bandId));
        return byRecency([
            ...this.readEmptyWindowThreads(),
            ...await this.readChatThreads(hordePath, bandId),
            ...cloud,
        ]);
    }

    private cloudAgents(): CloudAgent[] {
        return this.cloud.agents(path.join(this.userDir(), 'globalStorage', 'state.vscdb'));
    }

    private cloudThreadsForFolder(folderPath: string, workspaceId: string): ThreadRecord[] {
        const agents = this.cloudAgents();
        const repo = agents.some((agent) => agent.repo) ? folderRepo(folderPath) : null;
        const threads = agents
            .filter((agent) => repo && agent.repo === repo)
            .map((agent) => cloudThread(this.withLiveActivity(agent), workspaceId));
        // Started here: in the camp straight away, before Cursor's own list has them.
        const listed = new Set(agents.map((agent) => agent.id));
        for (const [id, thread] of Object.entries(this.appThreads)) {
            if (listed.has(id) || !sameFolderPath(thread.folder, folderPath)) {
                continue;
            }
            threads.push(cloudThread(this.withLiveActivity({
                id,
                name: thread.name,
                createdAt: thread.createdAt,
                updatedAt: thread.createdAt,
                repo: null,
                activity: 'idle',
            }), workspaceId));
        }
        return threads;
    }

    /**
     * Cursor's app updates its list of agents when it syncs; for the ones
     * started here, which run on this machine, ask Cursor directly instead.
     */
    private withLiveActivity(agent: CloudAgent): CloudAgent {
        const thread = this.appThreads[agent.id];
        if (!thread?.started) {
            return agent;
        }
        const live = this.cloud.activityOf(agent.id);
        return live
            ? { ...agent, activity: live.activity, updatedAt: Math.max(live.updatedAt ?? 0, agent.updatedAt ?? 0) || null }
            : agent;
    }

    /** Chats from editor windows with no folder open: transcripts only, so age decides how lively. */
    private readEmptyWindowThreads(): ThreadRecord[] {
        const root = path.join(emptyWindowRoot, 'agent-transcripts');
        if (!fs.existsSync(root)) {
            return [];
        }
        const globalDbPath = path.join(this.userDir(), 'globalStorage', 'state.vscdb');
        let globalDb: SqliteDb | null = null;
        try {
            globalDb = fs.existsSync(globalDbPath) ? openReadonlyDb(globalDbPath) : null;
        } catch {
            globalDb = null;
        }
        const threads: ThreadRecord[] = [];
        try {
            for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
                const transcriptPath = emptyWindowTranscript(entry.name);
                if (!entry.isDirectory() || !fs.existsSync(transcriptPath)) {
                    continue;
                }
                const lastMessageAt = fs.statSync(transcriptPath).mtimeMs;
                const activity = classifyActivity(this.readTranscriptTail(transcriptPath), null, lastMessageAt);
                const name = this.readComposerName(globalDb, entry.name)
                    || firstQuery(transcriptPath)
                    || 'Untitled thread';
                threads.push({
                    id: entry.name,
                    workspaceId: bandId,
                    name,
                    thought: null,
                    busy: activity === 'active' || activity === 'thinking',
                    activity,
                    updatedAt: lastMessageAt,
                });
            }
        } finally {
            globalDb?.close();
        }
        return threads;
    }

    private userDir(): string {
        if (this.cursorUserDir) {
            return this.cursorUserDir;
        }
        return path.join(
            os.homedir(),
            'Library',
            'Application Support',
            'Cursor',
            'User',
        );
    }

    private codeUserDir(): string {
        return path.join(
            os.homedir(),
            'Library',
            'Application Support',
            'Code',
            'User',
        );
    }

    private workspaceIndex(): Map<string, WorkspaceRecord> {
        const storageRoot = path.join(this.userDir(), 'workspaceStorage');
        const byPath = new Map<string, WorkspaceRecord>();
        if (!fs.existsSync(storageRoot)) {
            return byPath;
        }
        for (const entry of fs.readdirSync(storageRoot, { withFileTypes: true })) {
            if (!entry.isDirectory()) {
                continue;
            }
            const workspaceId = entry.name;
            const folderPath = this.readWorkspaceFolder(
                path.join(storageRoot, workspaceId, 'workspace.json'),
            );
            if (!folderPath || !fs.existsSync(folderPath)) {
                continue;
            }
            if (byPath.has(folderPath)) {
                continue;
            }
            byPath.set(folderPath, {
                id: workspaceId,
                path: folderPath,
                name: path.basename(folderPath),
                provider: 'cursor',
            });
        }
        return byPath;
    }

    private readOpenFolderPaths(): string[] {
        const paths: string[] = [];
        const seen = new Set<string>();
        for (const userDir of [this.codeUserDir(), this.userDir()]) {
            for (const folderPath of this.readOpenedWindowFolders(userDir)) {
                if (seen.has(folderPath) || !fs.existsSync(folderPath)) {
                    continue;
                }
                seen.add(folderPath);
                paths.push(folderPath);
            }
        }
        return paths;
    }

    private readOpenedWindowFolders(userDir: string): string[] {
        const storagePath = path.join(userDir, 'globalStorage', 'storage.json');
        if (!fs.existsSync(storagePath)) {
            return [];
        }
        const raw = fs.readFileSync(storagePath, 'utf8');
        const parsed = JSON.parse(raw) as {
            windowsState?: {
                openedWindows?: Array<{ folder?: string }>;
                lastActiveWindow?: { folder?: string };
            };
        };
        const folders: string[] = [];
        const seen = new Set<string>();
        const windows = [
            ...(parsed.windowsState?.openedWindows ?? []),
            parsed.windowsState?.lastActiveWindow,
        ];
        for (const window of windows) {
            if (!window?.folder) {
                continue;
            }
            const folderPath = this.uriToPath(window.folder);
            if (seen.has(folderPath)) {
                continue;
            }
            seen.add(folderPath);
            folders.push(folderPath);
        }
        return folders;
    }

    private uriToPath(uri: string): string {
        return decodeURIComponent(uri.replace(/^file:\/\//, ''));
    }

    private pathId(folderPath: string): string {
        return createHash('md5').update(folderPath).digest('hex');
    }

    private workspaceFromPath(folderPath: string): WorkspaceRecord {
        return {
            id: this.pathId(folderPath),
            path: folderPath,
            name: path.basename(folderPath),
            provider: 'cursor',
        };
    }

    private resolveWorkspacePath(workspaceId: string): string | null {
        for (const folderPath of this.readOpenFolderPaths()) {
            if (this.pathId(folderPath) === workspaceId) {
                return folderPath;
            }
        }
        for (const [folderPath, workspace] of this.workspaceIndex()) {
            if (workspace.id === workspaceId || this.pathId(folderPath) === workspaceId) {
                return folderPath;
            }
        }
        const chatsRoot = path.join(os.homedir(), '.cursor', 'chats', workspaceId);
        if (!fs.existsSync(chatsRoot)) {
            return null;
        }
        for (const entry of fs.readdirSync(chatsRoot, { withFileTypes: true })) {
            if (!entry.isDirectory()) {
                continue;
            }
            const metaPath = path.join(chatsRoot, entry.name, 'meta.json');
            if (!fs.existsSync(metaPath)) {
                continue;
            }
            const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as { cwd?: string };
            if (meta.cwd) {
                return meta.cwd;
            }
        }
        return null;
    }

    private chatsRoot(folderPath: string): string {
        return path.join(os.homedir(), '.cursor', 'chats', this.pathId(folderPath));
    }

    private projectRoot(folderPath: string): string {
        const encoded = folderPath.replace(/^\//, '').replaceAll('/', '-');
        return path.join(os.homedir(), '.cursor', 'projects', encoded);
    }

    private readChatWorkspacePaths(): string[] {
        const chatsRoot = path.join(os.homedir(), '.cursor', 'chats');
        if (!fs.existsSync(chatsRoot)) {
            return [];
        }
        const paths: string[] = [];
        const seen = new Set<string>();
        for (const entry of fs.readdirSync(chatsRoot, { withFileTypes: true })) {
            if (!entry.isDirectory()) {
                continue;
            }
            const hashDir = path.join(chatsRoot, entry.name);
            for (const chat of fs.readdirSync(hashDir, { withFileTypes: true })) {
                if (!chat.isDirectory()) {
                    continue;
                }
                const metaPath = path.join(hashDir, chat.name, 'meta.json');
                if (!fs.existsSync(metaPath)) {
                    continue;
                }
                const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as { cwd?: string };
                if (!meta.cwd || seen.has(meta.cwd) || !fs.existsSync(meta.cwd)) {
                    continue;
                }
                seen.add(meta.cwd);
                paths.push(meta.cwd);
                break;
            }
        }
        return paths;
    }

    private countThreads(folderPath: string, _workspaceId: string): number {
        const root = this.chatsRoot(folderPath);
        if (!fs.existsSync(root)) {
            return 0;
        }
        let count = 0;
        for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
            if (!entry.isDirectory()) {
                continue;
            }
            const metaPath = path.join(root, entry.name, 'meta.json');
            if (!fs.existsSync(metaPath)) {
                continue;
            }
            const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as {
                hasConversation?: boolean;
            };
            if (meta.hasConversation === false) {
                continue;
            }
            count += 1;
        }
        return count;
    }

    private async readChatThreads(folderPath: string, workspaceId: string): Promise<ThreadRecord[]> {
        const root = this.chatsRoot(folderPath);
        if (!fs.existsSync(root)) {
            return [];
        }
        const chats: Array<{
            id: string;
            name: string;
            updatedAt: number | null;
            tail: TranscriptTail;
            lastMessageAt: number | null;
        }> = [];
        for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
            if (!entry.isDirectory()) {
                continue;
            }
            const metaPath = path.join(root, entry.name, 'meta.json');
            if (!fs.existsSync(metaPath)) {
                continue;
            }
            const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as {
                title?: string | null;
                updatedAtMs?: number;
                createdAtMs?: number;
                hasConversation?: boolean;
            };
            if (meta.hasConversation === false) {
                continue;
            }
            const updatedAt = meta.updatedAtMs ?? meta.createdAtMs ?? null;
            const transcriptPath = path.join(
                this.projectRoot(folderPath),
                'agent-transcripts',
                entry.name,
                `${entry.name}.jsonl`,
            );
            let tail: TranscriptTail = { kind: 'unknown' };
            // Cursor's transcript lines carry no timestamps, but nothing else
            // writes to the file, so its mtime is when the last message landed.
            let lastMessageAt = updatedAt;
            if (fs.existsSync(transcriptPath)) {
                lastMessageAt = Math.max(lastMessageAt ?? 0, fs.statSync(transcriptPath).mtimeMs);
                tail = this.readTranscriptTail(transcriptPath);
            }
            chats.push({
                id: entry.name,
                name: meta.title?.trim() || 'Untitled thread',
                updatedAt,
                tail,
                lastMessageAt,
            });
        }
        // Only look for running agents (ps + lsof) when it could change an answer:
        // a chat that stopped mid-turn a while ago is either still working on a
        // long step or was cut off.
        const running = chats.some((chat) => livenessMatters(chat.tail, chat.lastMessageAt))
            ? await this.runningChatIds(chats.map((chat) => chat.id))
            : null;
        return chats.map((chat) => {
            const live: LiveState = running?.has(chat.id) ? 'running' : null;
            const activity = classifyActivity(chat.tail, live, chat.lastMessageAt);
            return {
                id: chat.id,
                workspaceId,
                name: chat.name,
                thought: null,
                busy: activity === 'active' || activity === 'thinking',
                activity,
                updatedAt: chat.updatedAt,
            };
        });
    }

    /**
     * Which of these chats a cursor-agent process is running right now: it holds
     * files under its chat's folder open (as agentPidForThread checks for one).
     */
    private async runningChatIds(chatIds: string[]): Promise<Set<string>> {
        const running = new Set<string>();
        const agentPids = await this.listAgentPids();
        if (!agentPids.length) {
            return running;
        }
        try {
            const { stdout } = await execFileAsync('lsof', ['-p', agentPids.join(','), '-Fn']);
            const openFiles = stdout.split('\n').filter((line) => line.startsWith('n'));
            for (const chatId of chatIds) {
                if (openFiles.some((line) => line.includes(chatId))) {
                    running.add(chatId);
                }
            }
        } catch {
            // lsof failing just means we can't tell; treat them as not running.
        }
        return running;
    }

    private readTranscriptTail(transcriptPath: string): TranscriptTail {
        const stat = fs.statSync(transcriptPath);
        const size = Math.min(stat.size, 48 * 1024);
        const buffer = Buffer.alloc(size);
        const fd = fs.openSync(transcriptPath, 'r');
        fs.readSync(fd, buffer, 0, size, Math.max(0, stat.size - size));
        fs.closeSync(fd);
        const lines = buffer.toString('utf8').split('\n');
        for (let index = lines.length - 1; index >= 0; index -= 1) {
            const line = lines[index]?.trim();
            if (!line) {
                continue;
            }
            let parsed: {
                type?: string;
                role?: string;
                message?: {
                    content?: Array<{ type?: string }>;
                };
            };
            try {
                parsed = JSON.parse(line) as typeof parsed;
            } catch {
                continue;
            }
            if (parsed.type === 'turn_ended') {
                return {
                    kind: 'turn_ended',
                };
            }
            if (parsed.role === 'user') {
                return {
                    kind: 'user',
                };
            }
            if (parsed.role === 'assistant') {
                const parts = parsed.message?.content ?? [];
                let working = false;
                for (const part of parts) {
                    if (part.type === 'tool_use') {
                        working = true;
                        break;
                    }
                }
                return {
                    kind: 'assistant',
                    working,
                };
            }
        }
        return {
            kind: 'unknown',
        };
    }

    private readComposerThreads(cursorWorkspaceId: string, workspaceId: string): ThreadRecord[] {
        const composers = this.readComposers(cursorWorkspaceId);
        const globalDbPath = path.join(this.userDir(), 'globalStorage', 'state.vscdb');
        const hasGlobal = fs.existsSync(globalDbPath);
        const globalDb = hasGlobal ? openReadonlyDb(globalDbPath) : null;
        const threads: ThreadRecord[] = [];
        for (const composer of composers) {
            if (composer.isArchived || composer.isDraft) {
                continue;
            }
            const name = composer.name
                || this.readComposerName(globalDb, composer.composerId)
                || 'Untitled thread';
            const updatedAt = composer.lastUpdatedAt ?? composer.createdAt ?? null;
            // Editor chats have no transcript or process to ask: age only.
            const activity: ThreadActivity = updatedAt ? ageActivity(Date.now() - updatedAt) : 'dead';
            threads.push({
                id: composer.composerId,
                workspaceId,
                name,
                thought: null,
                busy: false,
                activity,
                updatedAt,
            });
        }
        globalDb?.close();
        return threads;
    }

    private async findShellPidForThread(threadId: string): Promise<number | null> {
        const cached = this.shellPidCache.get(threadId);
        if (cached && cached.expiresAt > Date.now() && this.isPidAlive(cached.pid)) {
            return cached.pid;
        }
        const agentPids = await this.listAgentPids();
        if (!agentPids.length) {
            return null;
        }
        const agentPid = await this.agentPidForThread(threadId, agentPids);
        if (!agentPid) {
            return null;
        }
        const shellPid = await this.parentPid(agentPid);
        if (!shellPid) {
            return null;
        }
        this.shellPidCache.set(threadId, {
            pid: shellPid,
            expiresAt: Date.now() + 60_000,
        });
        return shellPid;
    }

    private async listAgentPids(): Promise<number[]> {
        try {
            const { stdout } = await execFileAsync('ps', ['-ax', '-o', 'pid=,command=']);
            const pids: number[] = [];
            for (const line of stdout.split('\n')) {
                const isAgentLine = line.includes('share/cursor-agent')
                    || line.includes('/.local/bin/agent ');
                if (!isAgentLine) {
                    continue;
                }
                const pid = Number(line.trim().split(/\s+/)[0]);
                if (pid) {
                    pids.push(pid);
                }
            }
            return pids;
        } catch {
            return [];
        }
    }

    private async agentPidForThread(
        threadId: string,
        agentPids: number[],
    ): Promise<number | null> {
        try {
            const { stdout } = await execFileAsync('lsof', [
                '-p',
                agentPids.join(','),
                '-Fn',
            ]);
            let currentPid: number | null = null;
            for (const line of stdout.split('\n')) {
                if (line.startsWith('p')) {
                    currentPid = Number(line.slice(1));
                    continue;
                }
                if (line.startsWith('n') && line.includes(threadId) && currentPid) {
                    return currentPid;
                }
            }
            return null;
        } catch {
            return null;
        }
    }

    private async parentPid(pid: number): Promise<number | null> {
        try {
            const { stdout } = await execFileAsync('ps', [
                '-p',
                String(pid),
                '-o',
                'ppid=',
            ]);
            const parent = Number(stdout.trim());
            return parent || null;
        } catch {
            return null;
        }
    }

    private isPidAlive(pid: number): boolean {
        try {
            process.kill(pid, 0);
            return true;
        } catch {
            return false;
        }
    }

    private writeFocusRequest(shellPid: number, threadId: string) {
        fs.mkdirSync(path.dirname(focusRequestPath), { recursive: true });
        fs.writeFileSync(
            focusRequestPath,
            `${JSON.stringify({
                shellPid,
                threadId,
                ts: Date.now(),
            })}\n`,
        );
    }

    private ensureFocusExtension() {
        if (this.focusExtensionReady) {
            return;
        }
        const extensionDir = this.focusExtensionDir();
        if (!fs.existsSync(path.join(extensionDir, 'package.json'))) {
            this.focusExtensionReady = true;
            return;
        }
        const version = this.focusExtensionVersion(extensionDir);
        this.mirrorFocusExtension(extensionDir, version, path.join(
            os.homedir(),
            '.vscode',
            'extensions',
        ));
        this.mirrorFocusExtension(extensionDir, version, path.join(
            os.homedir(),
            '.cursor',
            'extensions',
        ));
        this.focusExtensionReady = true;
    }

    private mirrorFocusExtension(
        extensionDir: string,
        version: string,
        extensionsRoot: string,
    ) {
        if (!fs.existsSync(path.dirname(extensionsRoot))) {
            return;
        }
        fs.mkdirSync(extensionsRoot, { recursive: true });
        for (const entry of fs.readdirSync(extensionsRoot)) {
            if (entry.startsWith(oldFocusExtensionPrefix)) {
                fs.rmSync(path.join(extensionsRoot, entry), { recursive: true, force: true });
            }
        }
        const target = path.join(
            extensionsRoot,
            `${focusExtensionId}-${version}`,
        );
        fs.mkdirSync(target, { recursive: true });
        for (const fileName of ['package.json', 'extension.js']) {
            const from = path.join(extensionDir, fileName);
            if (!fs.existsSync(from)) {
                continue;
            }
            fs.copyFileSync(from, path.join(target, fileName));
        }
    }

    private focusExtensionVersion(extensionDir: string): string {
        try {
            const raw = JSON.parse(
                fs.readFileSync(path.join(extensionDir, 'package.json'), 'utf8'),
            ) as { version?: string };
            return raw.version || '0.1.0';
        } catch {
            return '0.1.0';
        }
    }

    private focusExtensionDir(): string {
        const here = path.dirname(fileURLToPath(import.meta.url));
        const candidates = [
            path.join(process.cwd(), 'extensions', 'overlord-focus'),
            path.join(here, '..', 'extensions', 'overlord-focus'),
            path.join(here, '..', '..', 'extensions', 'overlord-focus'),
        ];
        for (const candidate of candidates) {
            if (fs.existsSync(path.join(candidate, 'package.json'))) {
                return candidate;
            }
        }
        return candidates[0];
    }

    /** The agent's last words, from its transcript (in `folderPath`'s project, or with no folder, an editor window with no folder open). */
    private readTranscriptThought(folderPath: string | null, threadId: string): string | null {
        const transcriptPath = folderPath
            ? path.join(this.projectRoot(folderPath), 'agent-transcripts', threadId, `${threadId}.jsonl`)
            : emptyWindowTranscript(threadId);
        if (!fs.existsSync(transcriptPath)) {
            return null;
        }
        const stat = fs.statSync(transcriptPath);
        const size = Math.min(stat.size, 48 * 1024);
        const buffer = Buffer.alloc(size);
        const fd = fs.openSync(transcriptPath, 'r');
        fs.readSync(fd, buffer, 0, size, Math.max(0, stat.size - size));
        fs.closeSync(fd);
        const lines = buffer.toString('utf8').split('\n');
        for (let index = lines.length - 1; index >= 0; index -= 1) {
            const line = lines[index]?.trim();
            if (!line) {
                continue;
            }
            try {
                const parsed = JSON.parse(line) as {
                    role?: string;
                    message?: { content?: Array<{ type?: string; text?: string }> };
                };
                if (parsed.role !== 'assistant') {
                    continue;
                }
                const texts: string[] = [];
                for (const part of parsed.message?.content ?? []) {
                    if (part.type === 'text' && part.text?.trim()) {
                        texts.push(part.text.trim());
                    }
                }
                const text = texts.join('\n').trim();
                if (text) {
                    return this.clipThought(text);
                }
            } catch {
                continue;
            }
        }
        return null;
    }

    private readTranscriptMessages(threadId: string): ChatMessage[] {
        const transcriptPath = this.transcriptPathForThread(threadId);
        if (!transcriptPath) {
            return [];
        }
        return this.parseTranscriptFile(transcriptPath);
    }

    private readTranscriptFeed(threadId: string): ThreadFeedEntry[] {
        const transcriptPath = this.transcriptPathForThread(threadId);
        if (!transcriptPath) {
            return [];
        }
        return this.parseTranscriptFeed(transcriptPath);
    }

    private transcriptPathForThread(threadId: string): string | null {
        const folderPath = this.findThreadWorkspacePath(threadId);
        if (!folderPath) {
            // A chat from an editor window with no folder open.
            return this.existingPath(emptyWindowTranscript(threadId));
        }
        const transcriptPath = path.join(
            this.projectRoot(folderPath),
            'agent-transcripts',
            threadId,
            `${threadId}.jsonl`,
        );
        if (!fs.existsSync(transcriptPath)) {
            return null;
        }
        return transcriptPath;
    }

    private findThreadWorkspacePath(threadId: string): string | null {
        const chatsRoot = path.join(os.homedir(), '.cursor', 'chats');
        if (!fs.existsSync(chatsRoot)) {
            return null;
        }
        for (const entry of fs.readdirSync(chatsRoot, { withFileTypes: true })) {
            if (!entry.isDirectory()) {
                continue;
            }
            const metaPath = path.join(chatsRoot, entry.name, threadId, 'meta.json');
            if (!fs.existsSync(metaPath)) {
                continue;
            }
            const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as { cwd?: string };
            if (meta.cwd) {
                return meta.cwd;
            }
        }
        return null;
    }

    private readTranscriptFile(folderPath: string, threadId: string): ChatMessage[] {
        const transcriptPath = path.join(
            this.projectRoot(folderPath),
            'agent-transcripts',
            threadId,
            `${threadId}.jsonl`,
        );
        if (!fs.existsSync(transcriptPath)) {
            return [];
        }
        return this.parseTranscriptFile(transcriptPath);
    }

    private parseTranscriptFile(transcriptPath: string): ChatMessage[] {
        const messages: ChatMessage[] = [];
        for (const entry of this.parseTranscriptFeed(transcriptPath)) {
            if (!entry.text) {
                continue;
            }
            messages.push({
                id: entry.id,
                role: entry.role,
                text: entry.text,
                createdAt: Number(entry.id.split('-').at(-1) ?? 0) || 0,
            });
        }
        return messages;
    }

    private parseTranscriptFeed(transcriptPath: string): ThreadFeedEntry[] {
        const entries: ThreadFeedEntry[] = [];
        const lines = fs.readFileSync(transcriptPath, 'utf8').split('\n');
        for (const [index, line] of lines.entries()) {
            if (!line.trim()) {
                continue;
            }
            let parsed: {
                role?: string;
                message?: {
                    content?: Array<{
                        type?: string;
                        text?: string;
                        name?: string;
                        input?: Record<string, unknown>;
                    }>;
                };
            };
            try {
                parsed = JSON.parse(line) as typeof parsed;
            } catch {
                continue;
            }
            if (parsed.role !== 'user' && parsed.role !== 'assistant') {
                continue;
            }
            const parts = parsed.message?.content ?? [];
            const texts: string[] = [];
            const steps: ThreadFeedStep[] = [];
            for (const part of parts) {
                if (part.type === 'text' && part.text?.trim()) {
                    const text = part.text.trim();
                    if (text !== '[REDACTED]') {
                        texts.push(text);
                    }
                    continue;
                }
                if (part.type === 'tool_use' && part.name) {
                    steps.push(this.toolStep(part.name, part.input ?? {}));
                }
            }
            const text = texts.join('\n').trim() || null;
            if (!text && !steps.length) {
                continue;
            }
            entries.push({
                id: `${path.basename(transcriptPath)}-${index}`,
                role: parsed.role,
                text,
                steps,
            });
        }
        return entries;
    }

    private toolStep(name: string, input: Record<string, unknown>): ThreadFeedStep {
        // MCP calls are all logged as `CallDynamicTool`; the real server and
        // tool live in the input. Show them the way Cursor's terminal does.
        if (name === 'CallDynamicTool') {
            const server = typeof input.namespace === 'string' ? input.namespace : '';
            const tool = typeof input.toolName === 'string' ? input.toolName : '';
            const details = input.mcpDetails as { description?: unknown } | undefined;
            const description = typeof details?.description === 'string'
                ? details.description
                : '';
            return {
                name: [server, tool].filter(Boolean).join(' ') || name,
                detail: this.clipThought(description),
            };
        }
        if (name === 'GetDynamicTools') {
            const server = typeof input.namespace === 'string' ? input.namespace : '';
            return {
                name: 'List MCP tools',
                detail: server,
            };
        }
        return {
            name,
            detail: this.toolStepDetail(name, input),
        };
    }

    private toolStepDetail(name: string, input: Record<string, unknown>): string {
        if (name === 'Shell') {
            const description = typeof input.description === 'string' ? input.description : '';
            const command = typeof input.command === 'string' ? input.command : '';
            return this.clipThought(description || command);
        }
        if (name === 'Read' || name === 'Write' || name === 'StrReplace' || name === 'Delete') {
            const filePath = typeof input.path === 'string' ? input.path : '';
            return filePath ? path.basename(filePath) : '';
        }
        if (name === 'Grep') {
            const pattern = typeof input.pattern === 'string' ? input.pattern : '';
            return this.clipThought(pattern);
        }
        if (name === 'Glob') {
            const pattern = typeof input.glob_pattern === 'string' ? input.glob_pattern : '';
            return this.clipThought(pattern);
        }
        if (typeof input.path === 'string') {
            return path.basename(input.path);
        }
        return '';
    }

    private readBubbleMessages(globalDb: SqliteDb, threadId: string): ChatMessage[] {
        // A key range (indexed) rather than LIKE (a scan of a gigabyte table).
        const rows = globalDb.all(
            `SELECT value FROM cursorDiskKV WHERE key >= ? AND key < ?`,
            `bubbleId:${threadId}:`,
            `bubbleId:${threadId};`,
        );
        const messages: ChatMessage[] = [];
        for (const raw of rows) {
            let bubble: BubbleJson & { bubbleId?: string };
            try {
                bubble = JSON.parse(raw) as BubbleJson & { bubbleId?: string };
            } catch {
                continue;
            }
            if (bubble.type !== 1 && bubble.type !== 2) {
                continue;
            }
            const text = (bubble.text || bubble.rawText || '').trim();
            if (!text) {
                continue;
            }
            messages.push({
                id: bubble.bubbleId ?? `${threadId}-${messages.length}`,
                role: bubble.type === 1 ? 'user' : 'assistant',
                text,
                createdAt: this.bubbleTime(bubble.createdAt),
            });
        }
        messages.sort((a, b) => a.createdAt - b.createdAt);
        return messages;
    }

    private readWorkspaceFolder(workspaceJsonPath: string): string | null {
        if (!fs.existsSync(workspaceJsonPath)) {
            return null;
        }
        const raw = fs.readFileSync(workspaceJsonPath, 'utf8');
        const parsed = JSON.parse(raw) as { folder?: string };
        if (!parsed.folder) {
            return null;
        }
        return decodeURIComponent(parsed.folder.replace(/^file:\/\//, ''));
    }

    private readComposers(workspaceId: string): ComposerEntry[] {
        const dbPath = path.join(
            this.userDir(),
            'workspaceStorage',
            workspaceId,
            'state.vscdb',
        );
        if (!fs.existsSync(dbPath)) {
            return [];
        }
        const db = openReadonlyDb(dbPath);
        try {
            const raw = readKv(db, 'ItemTable', 'key', 'value', 'composer.composerData');
            if (!raw) {
                return [];
            }
            const data = JSON.parse(raw) as ComposerDataFile;
            if (data.allComposers?.length) {
                return data.allComposers;
            }
            if (data.selectedComposerIds?.length) {
                return data.selectedComposerIds.map((composerId) => ({ composerId }));
            }
            return [];
        } finally {
            db.close();
        }
    }

    private readComposerName(globalDb: SqliteDb | null, composerId: string): string | null {
        if (!globalDb) {
            return null;
        }
        const raw = readKv(
            globalDb,
            'cursorDiskKV',
            'key',
            'value',
            `composerData:${composerId}`,
        );
        if (!raw) {
            return null;
        }
        const data = JSON.parse(raw) as { name?: string; text?: string };
        if (data.name) {
            return data.name;
        }
        if (data.text?.trim()) {
            return data.text.trim().slice(0, 60);
        }
        return null;
    }

    private readLastThought(globalDb: SqliteDb, composerId: string): string | null {
        // A key range (indexed) rather than LIKE (a scan of a gigabyte table).
        const rows = globalDb.all(
            `SELECT value FROM cursorDiskKV WHERE key >= ? AND key < ?`,
            `bubbleId:${composerId}:`,
            `bubbleId:${composerId};`,
        );
        let bestText: string | null = null;
        let bestTime = -1;
        for (const raw of rows) {
            let bubble: BubbleJson;
            try {
                bubble = JSON.parse(raw) as BubbleJson;
            } catch {
                continue;
            }
            if (bubble.type !== 2) {
                continue;
            }
            const text = (bubble.text || bubble.rawText || '').trim();
            if (!text) {
                continue;
            }
            const createdAt = this.bubbleTime(bubble.createdAt);
            if (createdAt >= bestTime) {
                bestTime = createdAt;
                bestText = text;
            }
        }
        if (!bestText) {
            return null;
        }
        return this.clipThought(bestText);
    }

    private clipThought(text: string): string {
        const flat = text.replace(/\s+/g, ' ').trim();
        if (flat.length <= 120) {
            return flat;
        }
        return `${flat.slice(0, 117)}...`;
    }

    private bubbleTime(createdAt: number | string | undefined): number {
        if (typeof createdAt === 'number') {
            return createdAt;
        }
        if (typeof createdAt === 'string') {
            const parsed = Date.parse(createdAt);
            if (!Number.isNaN(parsed)) {
                return parsed;
            }
        }
        return 0;
    }

}

function byRecency(threads: ThreadRecord[]): ThreadRecord[] {
    return threads.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
}

function cloudThread(agent: CloudAgent, workspaceId: string): ThreadRecord {
    return {
        id: agent.id,
        workspaceId,
        name: agent.name,
        thought: null,
        busy: agent.activity === 'active',
        activity: agent.activity,
        updatedAt: agent.updatedAt,
    };
}

function emptyWindowTranscript(threadId: string): string {
    return path.join(emptyWindowRoot, 'agent-transcripts', threadId, `${threadId}.jsonl`);
}

function sameFolderPath(a: string, b: string): boolean {
    return path.resolve(a) === path.resolve(b);
}

/** A thread's first message, as a name for a chat Cursor never named. */
function firstQuery(transcriptPath: string): string | null {
    try {
        const fd = fs.openSync(transcriptPath, 'r');
        const buffer = Buffer.alloc(4096);
        const read = fs.readSync(fd, buffer, 0, buffer.length, 0);
        fs.closeSync(fd);
        const firstLine = buffer.subarray(0, read).toString('utf8').split('\n')[0] ?? '';
        const parsed = JSON.parse(firstLine) as { message?: { content?: Array<{ text?: string }> } };
        const text = (parsed.message?.content?.[0]?.text ?? '')
            .replace(/<timestamp>[\s\S]*?<\/timestamp>/g, '')
            .replace(/<\/?user_query>/g, '')
            .replace(/\s+/g, ' ')
            .trim();
        if (!text) {
            return null;
        }
        return text.length > 60 ? `${text.slice(0, 59)}…` : text;
    } catch {
        return null;
    }
}

/** The folders directly inside `root` (none if it isn't there). */
function subfolders(root: string): string[] {
    if (!fs.existsSync(root)) {
        return [];
    }
    return fs.readdirSync(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => path.join(root, entry.name));
}

function isFolder(dir: string): boolean {
    try {
        return fs.statSync(dir).isDirectory();
    } catch {
        return false;
    }
}
