import type {
    AppSettings,
    OverlordCommand,
    OverlordUiState,
    ThreadPresence,
    UpdateStatus,
    WorkspaceCatalogEntry,
} from '../Api.js';
import { agentProviders, isAgentProvider, providerLabel } from '../adapters/types.js';
import type { ControllerService } from '../ControllerService.js';
import type { McpToolDef } from '../mcp/AppTools.js';
import type { TerminalManager } from '../TerminalManager.js';
import { audioToolSchema, audioView, changeAudio } from './audioTool.js';

export type OverlordToolDeps = {
    service: ControllerService;
    terminals: TerminalManager;
    /** Ask the window to navigate or refresh. */
    command: (command: OverlordCommand) => void;
    ui: () => OverlordUiState;
    /** Show a line in the overlord's chat describing what it did. */
    note: (text: string) => void;
    /** Opening the app at login (a macOS login item, not a stored setting). */
    openAtLogin: { get: () => boolean; set: (on: boolean) => boolean };
    /** Look for a newer release now. */
    checkForUpdates: () => Promise<UpdateStatus>;
};

const settingsTabs = ['app', 'audio', 'connections', 'overlord'] as const;

const str = (description: string) => ({ type: 'string', description });
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({
    type: 'object',
    properties,
    required,
});

/** The overlord's permission-prompt tool (see `approveToolUse`). */
export const approvalToolName = 'approve_tool_use';

export const overlordToolDefs: McpToolDef[] = [
    {
        name: 'get_app_state',
        description: 'What the app is showing right now: view, workspace, open thread, open panels.',
        inputSchema: obj({}),
    },
    {
        name: 'list_workspaces',
        description: 'Workspaces currently in the cast (open in an editor), with thread counts by activity.',
        inputSchema: obj({}),
    },
    {
        name: 'list_all_workspaces',
        description: 'Every known workspace with agent history, including ones not open in an editor.',
        inputSchema: obj({}),
    },
    {
        name: 'list_threads',
        description: 'Threads in a workspace: id, title, goblin name, activity, last update, and whether hidden.',
        inputSchema: obj({ workspaceId: str('Workspace id from list_workspaces') }, ['workspaceId']),
    },
    {
        name: 'find_threads',
        description: 'Search all workspaces for threads whose title, goblin name or workspace name contains the query.',
        inputSchema: obj({ query: str('Words to look for, e.g. "deeplink" or a goblin name') }, ['query']),
    },
    {
        name: 'read_thread',
        description: 'The latest messages and tool steps of a thread.',
        inputSchema: obj({
            threadId: str('Thread id'),
            limit: { type: 'number', description: 'How many recent entries (default 12)' },
        }, ['threadId']),
    },
    {
        name: 'show_home',
        description: 'Navigate to the camp: every workspace round the fire. Hides the overlord afterwards.',
        inputSchema: obj({}),
    },
    {
        name: 'show_open_threads',
        description: 'Navigate to the open threads view (active and idle threads everywhere; the view the app opens on). Hides the overlord afterwards.',
        inputSchema: obj({}),
    },
    {
        name: 'show_workspace',
        description: 'Navigate to a workspace\'s threads view. Hides the overlord afterwards.',
        inputSchema: obj({ workspaceId: str('Workspace id') }, ['workspaceId']),
    },
    {
        name: 'show_thread',
        description: 'Navigate to a thread and open its terminal scroll. Hides the overlord afterwards.',
        inputSchema: obj({ threadId: str('Thread id') }, ['threadId']),
    },
    {
        name: 'show_settings',
        description: 'Open the settings panel for the user to look at, on a tab: app (agents, folders, browser, usage orbs, '
            + 'MCP tokens, updates), audio (volumes, mutes, each sound, sound files), connections (phones and devices) or '
            + 'overlord (your own setup). section "updates" scrolls the app tab to updates. Hides the overlord afterwards.',
        inputSchema: obj({
            tab: { type: 'string', enum: [...settingsTabs], description: 'Which tab (default app)' },
            section: { type: 'string', enum: ['updates'], description: 'Scroll to this section of the app tab' },
        }),
    },
    {
        name: 'get_settings',
        description: 'Every setting the user can change, as they stand: agents and folders, browser, usage orbs, '
            + 'updates, open at login, and all of the audio (secrets are masked). The audio is in the same terms '
            + 'update_audio takes.',
        inputSchema: obj({}),
    },
    {
        name: 'update_settings',
        description: 'Change app settings (the app tab of Settings). Only the fields given are changed.',
        inputSchema: obj({
            cursorUserDir: { type: ['string', 'null'], description: 'Cursor user data folder; null for default' },
            cursorApiKey: { type: ['string', 'null'], description: 'Cursor API key' },
            claudeEnabled: { type: 'boolean', description: 'Show Claude Code workspaces' },
            claudeConfigDir: { type: ['string', 'null'], description: 'Claude config folder; null for ~/.claude' },
            codexEnabled: { type: 'boolean', description: 'Show Codex (ChatGPT app) threads' },
            antigravityEnabled: { type: 'boolean', description: 'Show Antigravity conversations' },
            preferredBrowser: { type: ['string', 'null'], description: 'Browser id; null for the system default' },
            orbLeft: { type: ['string', 'null'], enum: [...agentProviders, null], description: 'Whose usage the left orb of the bottom bar shows; null for an empty orb' },
            orbRight: { type: ['string', 'null'], enum: [...agentProviders, null], description: 'Whose usage the right orb shows; null for an empty orb' },
            usageClaude: { type: 'boolean', description: 'Read Claude usage for the orbs: reads Claude Code\'s login from the keychain and asks Anthropic. macOS asks the user to allow it. Only when the user asks.' },
            usageCursor: { type: 'boolean', description: 'Read Cursor usage: reads the Cursor CLI\'s login from the keychain and asks Cursor. macOS asks the user to allow it. Only when the user asks.' },
            usageCodex: { type: 'boolean', description: 'Read Codex usage, asked of the Codex CLI (its login stays with it). Only when the user asks.' },
            usageAntigravity: { type: 'boolean', description: 'Read Antigravity quotas from the Antigravity app while it\'s open. Only when the user asks.' },
            checkUpdates: { type: 'boolean', description: 'Look for a new version every few hours' },
            openAtLogin: { type: 'boolean', description: 'Open Overlord when the user logs in to their Mac' },
        }),
    },
    {
        name: 'update_audio',
        description: 'Change Settings → Audio: master, music, sound effects and ambience volumes and mutes, music '
            + 'looping and fading, any one sound\'s volume or mute, and sound files of the user\'s in place of a '
            + 'built-in sound. Volumes are 0-100 (%). A sound plays at master × its channel × its own volume. '
            + 'Only the fields given are changed; it takes effect at once.',
        inputSchema: audioToolSchema,
    },
    {
        name: 'check_for_updates',
        description: 'Look for a newer version of Overlord now. Installing it is the user\'s: point them to Settings → Updates (show_settings section "updates").',
        inputSchema: obj({}),
    },
    {
        name: 'regenerate_personality',
        description: 'Give a workspace\'s goblins a new personality and look.',
        inputSchema: obj({ workspaceId: str('Workspace id') }, ['workspaceId']),
    },
    {
        name: 'hide_thread',
        description: 'Hide a thread\'s goblin from the cast (it can be restored).',
        inputSchema: obj({ threadId: str('Thread id') }, ['threadId']),
    },
    {
        name: 'restore_thread',
        description: 'Bring a hidden thread\'s goblin back into the cast.',
        inputSchema: obj({ threadId: str('Thread id') }, ['threadId']),
    },
    {
        name: 'send_to_thread',
        description: 'Type a message into a thread\'s agent and press enter, on the user\'s behalf. Starts the thread\'s agent in the app if it isn\'t running.',
        inputSchema: obj({
            threadId: str('Thread id'),
            message: str('Exactly what to send to the agent'),
        }, ['threadId', 'message']),
    },
    {
        name: 'start_thread',
        description: 'Start a new agent thread in a folder (created if missing), optionally with a first prompt.',
        inputSchema: obj({
            provider: { type: 'string', enum: [...agentProviders], description: 'Which agent: claude, cursor, codex (the Codex CLI; its threads show in the ChatGPT app) or antigravity (a conversation in the Antigravity app, which must be open)' },
            directory: str('Absolute folder path or ~/path'),
            prompt: str('Optional first message for the agent'),
            show: { type: 'boolean', description: 'Also navigate to the new thread (hides the overlord)' },
            showInApp: { type: 'boolean', description: 'Also show the thread in the agent\'s own app: the Claude desktop app (Remote Control), or the Cursor app (a Cursor agent run on this machine; needs the Cursor API key, and a folder that is a GitHub repo Cursor can reach). Codex and Antigravity threads always show in their apps. Only when the user asks for it.' },
        }, ['provider', 'directory']),
    },
    {
        name: 'stop_thread',
        description: 'Stop a thread\'s agent process running in the app.',
        inputSchema: obj({ threadId: str('Thread id') }, ['threadId']),
    },
    {
        name: 'open_in_editor',
        description: 'Open a workspace folder in the user\'s editor (Cursor / VS Code).',
        inputSchema: obj({ workspaceId: str('Workspace id') }, ['workspaceId']),
    },
    {
        name: approvalToolName,
        description: 'Internal: Claude Code asks this whether a tool may run. Never call it yourself.',
        inputSchema: {
            type: 'object',
            properties: {
                tool_name: { type: 'string' },
                input: { type: 'object' },
                tool_use_id: { type: 'string' },
            },
            required: ['tool_name'],
        },
    },
];

/**
 * Answers Claude Code's permission prompts for the overlord (it runs headless,
 * so nobody is there to click "allow"). Anything the user's own rules already
 * allow never gets here. The user's connectors and MCP servers may run; shell
 * commands, edits and anything else are refused with a note to hand them back.
 */
export function approveToolUse(toolName: string, input: Record<string, unknown>) {
    if (toolName.startsWith('mcp__') || readOnlyTools.has(toolName)) {
        return { behavior: 'allow', updatedInput: input };
    }
    return {
        behavior: 'deny',
        message: `The overlord isn't allowed to run ${toolName} on its own. Tell the user exactly `
            + 'what you wanted to do so they can do it (or allow it in their Claude Code permissions).',
    };
}

const readOnlyTools = new Set(['Read', 'Glob', 'Grep', 'LS', 'WebSearch', 'WebFetch', 'ToolSearch', 'Skill']);

type WorkspaceRef = Pick<WorkspaceCatalogEntry, 'id' | 'name' | 'path'>;

export class OverlordTools {

    constructor(private readonly deps: OverlordToolDeps) {}

    async call(name: string, args: Record<string, unknown>): Promise<unknown> {
        const { service, command, note } = this.deps;
        switch (name) {
            case 'get_app_state':
                return this.deps.ui();
            case 'list_workspaces':
                return (await service.listWorkspaces()).map((workspace) => ({
                    id: workspace.id,
                    name: workspace.name,
                    path: workspace.path,
                    provider: workspace.provider,
                    threads: workspace.threadCounts,
                }));
            case 'list_all_workspaces':
                return (await service.listCatalogWorkspaces()).map((workspace) => ({
                    id: workspace.id,
                    name: workspace.name,
                    path: workspace.path,
                    provider: workspace.provider,
                    threadCount: workspace.threadCount,
                    inCast: workspace.open,
                }));
            case 'list_threads':
                return (await service.listWorkspaceThreads(text(args, 'workspaceId'))).map(threadView);
            case 'find_threads':
                return this.findThreads(text(args, 'query'));
            case 'read_thread': {
                const threadId = text(args, 'threadId');
                const limit = typeof args.limit === 'number' ? Math.max(1, Math.min(40, args.limit)) : 12;
                const feed = await service.getThreadFeed(threadId, '');
                return feed.entries.slice(-limit).map((entry) => ({
                    role: entry.role,
                    text: entry.text ? clip(entry.text, 800) : null,
                    steps: entry.steps.map((step) => `${step.name}${step.detail ? ` ${clip(step.detail, 80)}` : ''}`),
                }));
            }
            case 'show_home':
                command({ type: 'showView', view: 'workspaces' });
                note('Opened the camp (all workspaces).');
                return { ok: true };
            case 'show_open_threads':
                command({ type: 'showView', view: 'open' });
                note('Opened the open threads view.');
                return { ok: true };
            case 'show_workspace': {
                const workspace = await this.workspace(text(args, 'workspaceId'));
                command({
                    type: 'showWorkspace',
                    workspaceId: workspace.id,
                    workspaceName: workspace.name,
                    workspacePath: workspace.path,
                    threadId: null,
                    threadTitle: null,
                });
                note(`Opened ${workspace.name}.`);
                return { ok: true, workspace };
            }
            case 'show_thread': {
                const { workspace, thread } = await this.locateThread(text(args, 'threadId'));
                if (!thread.present) {
                    service.reopenThread(thread.id);
                }
                command({
                    type: 'showWorkspace',
                    workspaceId: workspace.id,
                    workspaceName: workspace.name,
                    workspacePath: workspace.path,
                    threadId: thread.id,
                    threadTitle: thread.name,
                });
                note(`Opened ${thread.goblinName}'s thread “${thread.name}” in ${workspace.name}.`);
                return { ok: true, workspace: workspace.name, thread: threadView(thread) };
            }
            case 'show_settings': {
                const tab = typeof args.tab === 'string' ? args.tab : 'app';
                if (!(settingsTabs as readonly string[]).includes(tab)) {
                    throw new Error(`tab must be one of: ${settingsTabs.join(', ')}`);
                }
                const section = args.section === 'updates' ? 'updates' : null;
                command({ type: 'showSettings', tab: tab as typeof settingsTabs[number], section });
                note(`Opened the settings${tab === 'app' ? '' : ` (${tab})`}.`);
                return { ok: true };
            }
            case 'get_settings': {
                const settings = service.getSettings();
                return {
                    ...masked(settings),
                    audio: audioView(settings.audio),
                    openAtLogin: this.deps.openAtLogin.get(),
                };
            }
            case 'update_audio': {
                const { next, changed } = await changeAudio(service.getSettings().audio, args);
                service.saveSettings({ audio: next });
                command({ type: 'settingsChanged' });
                note(`Changed the audio: ${changed.join(', ')}.`);
                return { ok: true, audio: audioView(next) };
            }
            case 'check_for_updates': {
                const status = await this.deps.checkForUpdates();
                return {
                    current: status.current,
                    latest: status.latest,
                    newerVersionOut: status.available,
                    canInstallFromSettings: status.canInstall,
                    whyNot: status.cantInstallReason,
                    error: status.error,
                };
            }
            case 'update_settings': {
                const current = service.getSettings();
                const next: AppSettings = { ...current, orbs: { ...current.orbs } };
                const changed: string[] = [];
                for (const side of ['left', 'right'] as const) {
                    const key = side === 'left' ? 'orbLeft' : 'orbRight';
                    if (!(key in args)) {
                        continue;
                    }
                    const value = args[key];
                    if (value !== null && !(typeof value === 'string' && isAgentProvider(value))) {
                        throw new Error(`${key} must be one of ${agentProviders.join(', ')}, or null`);
                    }
                    next.orbs[side] = value;
                    changed.push(key);
                }
                let loginChanged = false;
                if ('openAtLogin' in args) {
                    if (typeof args.openAtLogin !== 'boolean') {
                        throw new Error('openAtLogin must be true or false');
                    }
                    loginChanged = true;
                    changed.push('openAtLogin');
                }
                for (const key of settingKeys) {
                    if (!(key in args)) {
                        continue;
                    }
                    const value = args[key];
                    if (booleanKeys.has(key)) {
                        if (typeof value !== 'boolean') {
                            throw new Error(`${key} must be true or false`);
                        }
                        (next as Record<string, unknown>)[key] = value;
                    } else {
                        if (value !== null && typeof value !== 'string') {
                            throw new Error(`${key} must be text or null`);
                        }
                        (next as Record<string, unknown>)[key] = typeof value === 'string' && value.trim()
                            ? value.trim()
                            : null;
                    }
                    changed.push(key);
                }
                if (!changed.length) {
                    throw new Error('No settings given to change.');
                }
                service.saveSettings(next);
                const openAtLogin = loginChanged
                    ? this.deps.openAtLogin.set(args.openAtLogin === true)
                    : this.deps.openAtLogin.get();
                command({ type: 'settingsChanged' });
                note(`Changed settings: ${changed.join(', ')}.`);
                return { ok: true, settings: { ...masked(next), openAtLogin } };
            }
            case 'regenerate_personality': {
                const workspace = await this.workspace(text(args, 'workspaceId'));
                const personality = service.regeneratePersonality(workspace.id);
                command({ type: 'settingsChanged' });
                note(`Gave ${workspace.name}'s goblins a new personality.`);
                return personality;
            }
            case 'hide_thread': {
                const { thread } = await this.locateThread(text(args, 'threadId'));
                service.closeThread(thread.id);
                command({ type: 'refresh' });
                note(`Hid ${thread.goblinName} (“${thread.name}”).`);
                return { ok: true };
            }
            case 'restore_thread': {
                const { thread } = await this.locateThread(text(args, 'threadId'));
                service.reopenThread(thread.id);
                command({ type: 'refresh' });
                note(`Brought back ${thread.goblinName} (“${thread.name}”).`);
                return { ok: true };
            }
            case 'send_to_thread':
                return this.sendToThread(text(args, 'threadId'), text(args, 'message'));
            case 'start_thread':
                return this.startThread(args);
            case 'stop_thread': {
                const threadId = text(args, 'threadId');
                if (!this.deps.terminals.isRunning(threadId)) {
                    return { ok: true, note: 'It was not running in the app.' };
                }
                this.deps.terminals.close(threadId);
                note('Stopped a thread\'s agent.');
                return { ok: true };
            }
            case approvalToolName:
                return approveToolUse(
                    text(args, 'tool_name'),
                    args.input && typeof args.input === 'object' ? args.input as Record<string, unknown> : {},
                );
            case 'open_in_editor': {
                const workspace = await this.workspace(text(args, 'workspaceId'));
                await service.openWorkspace(workspace.path);
                note(`Opened ${workspace.name} in the editor.`);
                return { ok: true };
            }
            default:
                throw new Error(`Unknown tool: ${name}`);
        }
    }

    private async sendToThread(threadId: string, message: string) {
        const { service, terminals } = this.deps;
        const { workspace, thread } = await this.locateThread(threadId);
        let target = thread.id;
        const continued = service.continuationOf(target);
        if (continued) {
            target = continued;
        }
        if (!terminals.isRunning(target)) {
            if (service.resumePlan(target) === 'continue') {
                throw new Error('That thread was started in the Cursor editor, so it can\'t be resumed here. Ask the user to open it and choose “Continue from transcript”, or send it from the editor.');
            }
            if (await service.isThreadLiveElsewhere(target, terminals.ownPids())) {
                throw new Error('That thread\'s agent is already running in another terminal; sending here would start a second copy. Ask the user to send it there.');
            }
            terminals.open(target, () => service.terminalLaunch(target, workspace.path), 120, 36);
            await terminals.waitForQuiet(target);
        }
        // Paste as one block so newlines don't submit early, then press enter.
        terminals.write(target, `\x1b[200~${message}\x1b[201~`);
        await new Promise((resolve) => setTimeout(resolve, 120));
        terminals.write(target, '\r');
        this.deps.command({ type: 'refresh' });
        this.deps.note(`Told ${thread.goblinName} (“${thread.name}”): ${clip(message, 160)}`);
        return { ok: true, sentTo: threadView(thread), workspace: workspace.name };
    }

    private async startThread(args: Record<string, unknown>) {
        const provider = text(args, 'provider');
        if (!isAgentProvider(provider)) {
            throw new Error(`provider must be one of: ${agentProviders.join(', ')}`);
        }
        const prompt = typeof args.prompt === 'string' ? args.prompt : null;
        const { launch, ...result } = await this.deps.service.startThread(
            provider,
            text(args, 'directory'),
            prompt,
            { showInApp: args.showInApp === true },
        );
        this.deps.terminals.open(result.threadId, () => launch, 120, 36);
        if (args.show === true) {
            this.deps.command({
                type: 'showWorkspace',
                workspaceId: result.workspaceId,
                workspaceName: result.workspaceName,
                workspacePath: result.workspacePath,
                threadId: result.threadId,
                threadTitle: 'New thread',
            });
        } else {
            this.deps.command({ type: 'refresh' });
        }
        this.deps.note(`Started a new ${providerLabel[provider]} thread in ${result.workspaceName}${prompt ? `: ${clip(prompt, 120)}` : ''}.`);
        return result;
    }

    private async findThreads(query: string) {
        const needle = query.trim().toLowerCase();
        if (!needle) {
            throw new Error('Give some words to search for.');
        }
        const results: Array<Record<string, unknown>> = [];
        for (const workspace of await this.allWorkspaces()) {
            const workspaceMatches = workspace.name.toLowerCase().includes(needle);
            const threads = await this.deps.service.listWorkspaceThreads(workspace.id);
            for (const thread of threads) {
                const hit = workspaceMatches
                    || thread.name.toLowerCase().includes(needle)
                    || thread.goblinName.toLowerCase().includes(needle);
                if (hit) {
                    results.push({ ...threadView(thread), workspaceId: workspace.id, workspace: workspace.name });
                }
            }
            if (results.length >= 40) {
                break;
            }
        }
        const rank: Record<string, number> = { active: 0, thinking: 0, idle: 1, sleeping: 2, dead: 3 };
        results.sort((a, b) => (rank[a.activity as string] ?? 4) - (rank[b.activity as string] ?? 4)
            || Number(b.updatedAt ?? 0) - Number(a.updatedAt ?? 0));
        return results.slice(0, 25);
    }

    /** Open workspaces first (cheap, likely), then the rest of the catalog. */
    private async allWorkspaces(): Promise<WorkspaceRef[]> {
        const seen = new Set<string>();
        const all: WorkspaceRef[] = [];
        for (const workspace of [
            ...await this.deps.service.listWorkspaces(),
            ...await this.deps.service.listCatalogWorkspaces(),
        ]) {
            if (!seen.has(workspace.id)) {
                seen.add(workspace.id);
                all.push({ id: workspace.id, name: workspace.name, path: workspace.path });
            }
        }
        return all;
    }

    private async workspace(workspaceId: string): Promise<WorkspaceRef> {
        const match = (await this.allWorkspaces()).find((workspace) => workspace.id === workspaceId);
        if (!match) {
            throw new Error(`No workspace with id ${workspaceId}. Use list_workspaces or list_all_workspaces.`);
        }
        return match;
    }

    private async locateThread(threadId: string): Promise<{ workspace: WorkspaceRef; thread: ThreadPresence }> {
        const ui = this.deps.ui();
        const workspaces = await this.allWorkspaces();
        // Check the workspace on screen first.
        workspaces.sort((a, b) => Number(b.id === ui.workspaceId) - Number(a.id === ui.workspaceId));
        for (const workspace of workspaces) {
            const threads = await this.deps.service.listWorkspaceThreads(workspace.id);
            const thread = threads.find((candidate) => candidate.id === threadId);
            if (thread) {
                return { workspace, thread };
            }
        }
        throw new Error(`No thread with id ${threadId}. Use find_threads to look it up.`);
    }

}

// The usage orbs' opt-ins let the app read logins and ask providers about the
// user's account: the overlord turns them on only when the user asks (his
// instructions and the tool say so), and for Claude and Cursor macOS still
// asks the user to allow the keychain read.
const settingKeys = [
    'cursorUserDir',
    'cursorApiKey',
    'claudeEnabled',
    'claudeConfigDir',
    'codexEnabled',
    'antigravityEnabled',
    'preferredBrowser',
    'usageClaude',
    'usageCursor',
    'usageCodex',
    'usageAntigravity',
    'checkUpdates',
] as const;
const booleanKeys = new Set<string>([
    'claudeEnabled',
    'codexEnabled',
    'antigravityEnabled',
    'usageClaude',
    'usageCursor',
    'usageCodex',
    'usageAntigravity',
    'checkUpdates',
]);

function masked(settings: AppSettings) {
    return { ...settings, cursorApiKey: settings.cursorApiKey ? '(set)' : null };
}

function threadView(thread: ThreadPresence) {
    return {
        id: thread.id,
        title: thread.name,
        goblin: thread.goblinName,
        activity: thread.activity,
        updatedAt: thread.updatedAt,
        hidden: !thread.present,
    };
}

function text(args: Record<string, unknown>, key: string): string {
    const value = args[key];
    if (typeof value !== 'string' || !value.trim()) {
        throw new Error(`Missing ${key}`);
    }
    return value.trim();
}

function clip(value: string, max: number): string {
    const flat = value.replace(/\s+/g, ' ').trim();
    return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`;
}
