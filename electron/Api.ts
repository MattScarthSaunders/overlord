import type { AudioSettings, CustomSoundId } from './audio.js';
import type { DevConfig } from './DevConfig.js';
import type { AgentProvider } from './adapters/types.js';
import type { HallOfFameResult } from './progress/HallOfFame.js';


export type ThreadActivity = 'idle' | 'thinking' | 'active' | 'sleeping' | 'dead';

export type ThreadCounts = {
    active: number;
    thinking: number;
    idle: number;
    sleeping: number;
    dead: number;
};

export type WorkspaceSummary = {
    id: string;
    path: string;
    name: string;
    provider: AgentProvider;
    /** A provider's folderless threads under its banner (see WorkspaceRecord). */
    kind?: 'band';
    threadCounts: ThreadCounts;
};

export type WorkspaceCatalogEntry = Omit<WorkspaceSummary, 'threadCounts'> & {
    threadCount: number;
    open: boolean;
};

export type ThreadSummary = {
    id: string;
    workspaceId: string;
    name: string;
    goblinName: string;
    thought: string | null;
    busy: boolean;
    activity: ThreadActivity;
    updatedAt: number | null;
};

/** Burying a dead thread: what went to the Trash, or why it couldn't be. */
export type BuryResult =
    | { buried: true; files: string[] }
    | { buried: false; reason: string };

/** Throwing a thread in the fire: dead now, or why it couldn't be. */
export type KillResult =
    | { killed: true }
    | { killed: false; reason: string };

export type GoblinMatch = {
    goblinName: string;
    threadId: string;
    threadTitle: string;
    workspaceId: string;
    workspacePath: string;
    workspaceName: string;
    activity: ThreadActivity;
    present: boolean;
};

export type ThreadPresence = ThreadSummary & {
    present: boolean;
};

export type ChatMessage = {
    id: string;
    role: 'user' | 'assistant';
    text: string;
    createdAt: number;
};

export type ThreadFeedStep = {
    name: string;
    detail: string;
};

export type ThreadFeedEntry = {
    id: string;
    role: 'user' | 'assistant';
    text: string | null;
    steps: ThreadFeedStep[];
};

export type ThreadFeed = {
    threadId: string;
    threadName: string;
    entries: ThreadFeedEntry[];
};

export type Personality = {
    id: string;
    name: string;
    traits: string[];
    blurb: string;
    faceVariant: number;
};

export type HoverThreadLine = {
    id: string;
    name: string;
    activity: 'active' | 'idle';
    lastMessage: string | null;
};

export type WorkspaceHoverSummary = {
    name: string;
    hobby: string;
    workspaceName: string;
    workspacePath: string;
    threads: HoverThreadLine[];
};

/** A device paired with the connection server (the overlord's bridge). */
export type ConnectionDevice = {
    id: string;
    name: string;
    kind: string;
    online: boolean;
    createdAt: number;
    lastSeenAt: number | null;
};

/** A device asking to connect; it shows `code` if it has a screen. */
export type PairRequest = {
    id: string;
    name: string;
    kind: string;
    code: string;
    address: string;
    at: number;
};

/** How devices find the connection server, and which it lets in. */
export type ConnectionsSettings = {
    /** Announced on the network as <name>.local. */
    name: string;
    port: number;
    /** Devices on this network, or only programs on this computer. */
    reach: 'network' | 'local';
    /** Announce it on the network (Bonjour), so devices can find it by name. */
    announce: boolean;
    /** A new device asking to connect: ask the user, or turn it away. */
    newDevices: 'ask' | 'closed';
};

export type ConnectionsStatus = {
    enabled: boolean;
    running: boolean;
    settings: ConnectionsSettings;
    /** Settings this run can't change (set for development, e.g. fresh mode's port). */
    fixed: Array<keyof ConnectionsSettings>;
    /** Why it isn't running, when it should be (e.g. the port is taken). */
    error: string | null;
    /** Where devices connect (by name first, then by address). */
    /** phone: the page a phone opens to talk to him (https unless the certificate failed). */
    addresses: { connect: string[]; http: string[]; phone: string[] };
    /** Speech is set up (a key is saved). */
    voice: boolean;
    devices: ConnectionDevice[];
    pending: PairRequest[];
};

export type ConnectionsEvent =
    | { type: 'pair-request'; request: PairRequest }
    | { type: 'changed' };

/** What first-run setup found on this machine. */
export type SetupCheck = {
    claude: { installed: boolean; loggedIn: boolean };
    cursor: { installed: boolean; loggedIn: boolean };
    editors: { cursor: boolean; vscode: boolean };
    /** Workspaces already known from Claude and Cursor history. */
    workspaces: number;
};

/** A fix first-run setup can start: an installer or login in Terminal, or a download page. */
export type SetupAction =
    | 'install-claude'
    | 'login-claude'
    | 'install-cursor'
    | 'login-cursor'
    | 'download-cursor'
    | 'download-vscode';

export type BrowserOption = {
    id: string;
    label: string;
};

export type AppSettings = {
    cursorUserDir: string | null;
    cursorApiKey: string | null;
    claudeEnabled: boolean;
    claudeConfigDir: string | null;
    preferredBrowser: string | null;
    /**
     * The usage orbs, each opted into by the user: reading Claude Code's
     * login (keychain) and asking Anthropic for usage; reading the Cursor
     * CLI's login (keychain) and asking Cursor. Off until turned on in
     * Settings, or by the overlord when the user asks him to.
     */
    usageClaude: boolean;
    usageCursor: boolean;
    /** Codex's limits, asked of the Codex CLI's own app server (its login stays with it). */
    usageCodex: boolean;
    /** Antigravity's quotas, asked of the Antigravity app running on this machine. */
    usageAntigravity: boolean;
    /** Show Codex (the ChatGPT app's) threads; read from ~/.codex. */
    codexEnabled: boolean;
    /** Show Antigravity's conversations; read from ~/.gemini/antigravity and the running app. */
    antigravityEnabled: boolean;
    /**
     * Whose usage each orb at the ends of the bar shows. null: none, an
     * empty orb with nothing on it.
     */
    orbs: { left: AgentProvider | null; right: AgentProvider | null };
    /** Look for a newer release on GitHub now and then (on unless turned off). */
    checkUpdates: boolean;
    /** Music and sound effects: volumes, mutes, the done sound. */
    audio: AudioSettings;
};

/** What the last look for a newer release found (electron/update/UpdateCheck.ts). */
export type UpdateStatus = {
    /** This app's version. */
    current: string;
    /** The latest release's version, once looked. */
    latest: string | null;
    /** The latest release is newer than this one. */
    available: boolean;
    /** Its installer (or, on Intel Macs, its release page), to download. */
    downloadUrl: string | null;
    /** Its release page: what's new. */
    releaseUrl: string | null;
    checkedAt: number | null;
    checking: boolean;
    error: string | null;
    /** The app can download and install the latest release itself (no "Open Anyway" needed). */
    canInstall: boolean;
    /** Why it can't, when there's a newer one and it can't: the download link is the way. */
    cantInstallReason: string | null;
    /** Installing now: how far it's got. */
    installing: { phase: 'downloading' | 'checking' | 'installing' | 'restarting'; percent: number | null } | null;
    /** The last install failed: why. */
    installError: string | null;
};

export type McpAccessToken = {
    id: string;
    label: string;
    token: string;
    createdAt: number;
};

/** Pushed from the main process when agent files change on disk. */
export type AgentChange = {
    /** Threads whose transcript or metadata was written. */
    threadIds: string[];
    /** Something not tied to one thread changed (new session, window opened/closed…). */
    structural: boolean;
};

export type TerminalOpenResult =
    | { status: 'open'; buffer: string; seq: number }
    /** The thread's agent is already running in another terminal (editor, Terminal.app…). */
    | { status: 'live-elsewhere' }
    /** The CLI can't resume this thread (a Cursor editor thread); offer continueThread. */
    | { status: 'needs-continue' }
    /** This thread was already continued in a newer one; open that instead. */
    | { status: 'continued'; threadId: string };

export type TerminalDataEvent = {
    threadId: string;
    /** Increments per chunk; chunks at or below an open() result's `seq` are already in its buffer. */
    seq: number;
    data: string;
};

export type TerminalExitEvent = {
    threadId: string;
    exitCode: number;
};

export type { AgentProvider } from './adapters/types.js';

/** One provider's share of the XP (see docs/progress.md). */
export type ProgressProvider = {
    provider: AgentProvider;
    xp: number;
    /** What its tokens cost at list API prices (what the XP is). */
    dollars: number;
    tokens: { input: number; output: number; cacheWrite: number; cacheRead: number };
    /** Whether its usage is being counted right now. */
    counting: boolean;
    /** Why not, or a problem reading it. */
    note: string | null;
};

/** The XP bar: level 0-100 from the tokens burned since it started. */
export type ProgressStatus = {
    level: number;
    maxLevel: number;
    /** XP into the current level, and what the level takes (0 at the top). */
    intoLevel: number;
    levelSize: number;
    xp: number;
    todayXp: number;
    /** When XP started counting (ms). */
    startedAt: number;
    /** When a thread first finished a task: level 1. */
    firstTaskAt: number | null;
    /** Rewards claimed so far (ids from electron/progress/Unlocks.ts). */
    claimed: string[];
    /** Claimed rewards the user has switched off (not drawn until switched back on). */
    disabled: string[];
    /** The level set in dev.json (dev only), in place of the XP's; null normally. */
    forcedLevel: number | null;
    /** Either usage tracker (the orbs in Settings) is on, so XP is being earned. */
    tracking: boolean;
    providers: ProgressProvider[];
};

export type ProgressEvent =
    | { type: 'changed'; status: ProgressStatus }
    /** `from`: the level before (several can come at once). */
    | { type: 'level-up'; level: number; from: number; status: ProgressStatus };

/** One usage limit: how much of it is used, and when it starts afresh. */
export type UsageMeter = {
    /** e.g. "Session", "Weekly", "Monthly". */
    label: string;
    /** 0-100, or null when unknown. */
    usedPercent: number | null;
    /** When it resets (ms since epoch), if known. */
    resetsAt: number | null;
};

/** A provider's usage limits, for the bar's orbs. */
export type ProviderUsage = {
    provider: AgentProvider;
    meters: UsageMeter[];
    /** Why there's nothing to show, if there isn't. */
    error: string | null;
    /**
     * Usage was asked for but couldn't be had (rate-limited, offline, login
     * trouble...), as opposed to switched off: the orb shows cracked.
     */
    failed?: boolean;
};

/** A folder added as a workspace (see addWorkspace). */
export type AddedWorkspace = {
    workspaceId: string;
    workspacePath: string;
    workspaceName: string;
};

export type StartThreadOptions = {
    /**
     * Also show the thread in its provider's own app: Claude's through Remote
     * Control; Cursor's as a Cursor agent run on this machine (the folder must
     * be a GitHub repository Cursor can reach, and needs the Cursor API key).
     */
    showInApp?: boolean;
};

export type StartThreadResult = {
    threadId: string;
    provider: AgentProvider;
    workspaceId: string;
    workspacePath: string;
    workspaceName: string;
};

export type OverlordProvider = 'claude' | 'cursor';

/**
 * What the overlord can reach beyond the app:
 * - `app`: only its app-control tools (cheapest; nothing else loaded).
 * - `full`: everything the provider CLI has for the user too: their settings,
 *   plugins, skills, MCP servers and connectors (e.g. Slack via claude.ai).
 */
export type OverlordAccess = 'app' | 'full';

export type OverlordConfig = {
    /** False until the user has chosen a provider (first run). */
    configured: boolean;
    provider: OverlordProvider;
    /** Model name passed to the CLI; empty for the CLI's default. */
    model: string;
    access: OverlordAccess;
    /** Folder holding the overlord's instructions and tool wiring. */
    harnessDir: string;
};

export type OverlordChatEntry = {
    id: string;
    /** `action`: something the overlord did in the app, in plain words. */
    role: 'user' | 'overlord' | 'action' | 'error';
    text: string;
    at: number;
    /** A user message sent from a connected device (its name). */
    via?: string;
};

export type OverlordEvent =
    /** A turn started or finished. */
    | { type: 'busy'; busy: boolean }
    | { type: 'entry'; entry: OverlordChatEntry }
    /** More streamed text for an existing entry. */
    | { type: 'append'; id: string; text: string }
    /** The model is reasoning (no text yet). */
    | { type: 'thinking' }
    | { type: 'reset' };

/** What the app is showing, reported to the overlord's tools. */
export type OverlordUiState = {
    view: 'workspaces' | 'threads' | 'open';
    workspaceId: string | null;
    workspaceName: string | null;
    workspacePath: string | null;
    threadId: string | null;
    settingsOpen: boolean;
    overlordOpen: boolean;
};

/** Things the overlord asks the window to do. */
export type OverlordCommand =
    | { type: 'showView'; view: 'workspaces' | 'open' }
    | {
        type: 'showWorkspace';
        workspaceId: string;
        workspaceName: string;
        workspacePath: string;
        threadId: string | null;
        threadTitle: string | null;
    }
    | { type: 'showSettings'; tab?: 'app' | 'audio' | 'connections' | 'overlord'; section?: 'updates' | null }
    /** Settings or personalities changed: refresh, and keep the overlord open. */
    | { type: 'settingsChanged' }
    /** Threads changed (hidden, restored, started): refresh what's shown. */
    | { type: 'refresh' };

/** One Slack message, after the secret filter (electron/slack/plugin/redact.ts). */
export type SlackMessage = {
    ts: string;
    link: string;
    from: string;
    mine: boolean;
    /** Empty when withheld. */
    text: string;
    /** Why it was withheld: it may hold a key or password. */
    withheld: string | null;
    /** How many possible keys were taken out of the text. */
    hidden: number;
    seenAt: number;
};

/** What the small model made of a conversation. */
export type SlackTriage = {
    at: number;
    /** 0-100: how likely it needs work from the user. */
    score: number;
    kind: 'bug' | 'incident' | 'question' | 'request' | 'review' | 'chat' | 'other';
    summary: string;
    reason: string;
    /** Where the work would start. */
    workspace: { name: string; path: string } | null;
    /** The open case this is really part of. */
    sameAs: string | null;
};

/** The user's opinion of a judgement (`on`: which one, by its time). */
export type SlackVerdict = { call: 'right' | 'wrong'; on: number };

/** A Slack thread, or a stretch of a DM, that involves the user. */
export type SlackCase = {
    id: string;
    channel: string;
    channelName: string;
    root: string;
    kind: 'dm' | 'mention' | 'thread';
    link: string;
    messages: SlackMessage[];
    openedAt: number;
    updatedAt: number;
    /** Since when something new has been waiting to be judged. */
    waitingSince: number | null;
    triage: SlackTriage | null;
    triageCount: number;
    failures: number;
    retryAt: number;
    verdict: SlackVerdict | null;
    /** The model spotted what looks like a key the filter let through: when, and in which messages. */
    exposed?: { at: number; links: string[]; times: number; dealtWith: boolean };
};

export type SlackCaseState =
    | 'waiting' | 'would-start' | 'would-ask' | 'not-started' | 'same-as' | 'withheld' | 'failed';

export type SlackWatchSettings = {
    enabled: boolean;
    /** A case scoring this or more would start a thread. */
    threshold: number;
    /** The model that judges, as the claude CLI knows it. */
    model: string;
};

export type SlackWatchState = {
    settings: SlackWatchSettings;
    health: 'off' | 'starting' | 'watching' | 'trouble';
    detail: string | null;
    lastPollAt: number | null;
    cases: Array<SlackCase & { state: SlackCaseState; judging: boolean }>;
    triagesToday: number;
    triagesPerDay: number;
    /** Seconds from a message being sent to being seen. */
    delay: { typical: number; longest: number } | null;
    /** Links the user checked that it had never seen. */
    missed: number;
};

/** `case`: it's in one; `seen`: seen, but not for the user; `missed`: never seen. */
export type SlackLinkCheck = { result: 'case' | 'seen' | 'missed'; caseId: string | null };

export type OverlordAppApi = {
    slackState: () => Promise<SlackWatchState>;
    slackConfigure: (change: Partial<SlackWatchSettings>) => Promise<SlackWatchState>;
    slackVerdict: (id: string, call: SlackVerdict['call'] | null) => Promise<SlackWatchState>;
    /** The user has changed the key (or it wasn't one). */
    slackDealtWith: (id: string) => Promise<SlackWatchState>;
    slackCheckLink: (link: string) => Promise<SlackLinkCheck>;
    onSlackState: (listener: (state: SlackWatchState) => void) => () => void;
    overlordGetConfig: () => Promise<OverlordConfig>;
    /** Choose the overlord's provider and model and (re)write its harness. */
    overlordConfigure: (provider: OverlordProvider, model: string, access: OverlordAccess) => Promise<OverlordConfig>;
    /** Open the harness folder in the editor so its instructions can be edited. */
    overlordOpenHarness: () => Promise<void>;
    overlordHistory: () => Promise<{ entries: OverlordChatEntry[]; busy: boolean }>;
    overlordSend: (text: string) => Promise<void>;
    overlordStop: () => Promise<void>;
    /** Forget the conversation and start a fresh session. */
    overlordReset: () => Promise<void>;
    overlordReportUi: (state: OverlordUiState) => Promise<void>;
    onOverlordEvent: (listener: (event: OverlordEvent) => void) => () => void;
    onOverlordCommand: (listener: (command: OverlordCommand) => void) => () => void;
    /**
     * Create `directory` if needed and start a new agent thread there in an
     * embedded terminal (attach with terminalOpen).
     */
    startThread: (provider: AgentProvider, directory: string, options?: StartThreadOptions) => Promise<StartThreadResult>;
    /**
     * Make `directory` (created if missing) a workspace in the app: opens it in
     * the editor unless it's open there already.
     */
    addWorkspace: (directory: string) => Promise<AddedWorkspace>;
    /** Native folder picker (can create folders); null if cancelled. */
    chooseDirectory: () => Promise<string | null>;
    /** Native picker for an audio file; null if cancelled. */
    chooseSoundFile: () => Promise<string | null>;
    /** The bytes of the sound file Settings has for this sound (audio.customFiles); null when there's none or it can't be read. */
    readSoundFile: (id: CustomSoundId) => Promise<Uint8Array | null>;
    /**
     * Attach to (or start) the thread's agent in an embedded terminal. Unless
     * `force`, refuses with `live-elsewhere` when another terminal already runs it.
     */
    terminalOpen: (
        threadId: string,
        workspacePath: string,
        cols: number,
        rows: number,
        force: boolean,
    ) => Promise<TerminalOpenResult>;
    terminalWrite: (threadId: string, data: string) => Promise<void>;
    terminalResize: (threadId: string, cols: number, rows: number) => Promise<void>;
    /**
     * Start a new agent chat that reads this thread's transcript and picks up
     * where it left off; returns the new thread (attach with terminalOpen).
     */
    continueThread: (
        threadId: string,
        workspacePath: string,
        title: string,
    ) => Promise<{ threadId: string }>;
    /** Stop the thread's embedded agent process. */
    terminalClose: (threadId: string) => Promise<void>;
    onTerminalData: (listener: (event: TerminalDataEvent) => void) => () => void;
    onTerminalExit: (listener: (event: TerminalExitEvent) => void) => () => void;
    /** Subscribe to live agent file changes; returns an unsubscribe function. */
    onAgentChange: (listener: (change: AgentChange) => void) => () => void;
    listWorkspaces: () => Promise<WorkspaceSummary[]>;
    listCatalogWorkspaces: () => Promise<WorkspaceCatalogEntry[]>;
    listThreads: (workspaceId: string) => Promise<ThreadSummary[]>;
    getThreadThought: (
        threadId: string,
        workspacePath: string,
    ) => Promise<string | null>;
    getWorkspaceHoverSummary: (
        workspaceId: string,
        workspacePath: string,
        workspaceName: string,
    ) => Promise<WorkspaceHoverSummary>;
    getThreadFeed: (
        threadId: string,
        threadName: string,
    ) => Promise<ThreadFeed>;
    getPersonality: (workspaceId: string) => Promise<Personality>;
    getPersonalities: (
        workspaceIds: string[],
    ) => Promise<Record<string, Personality>>;
    regeneratePersonality: (workspaceId: string) => Promise<Personality>;
    closeThread: (threadId: string) => Promise<void>;
    reopenThread: (threadId: string) => Promise<void>;
    /** Throw an idle or sleeping thread in the fire: dead from now on (it's buried from the graveyard). */
    killThread: (workspaceId: string, threadId: string) => Promise<KillResult>;
    /** Take a dead thread out of its provider's history for good (to the Trash). */
    buryThread: (workspaceId: string, threadId: string) => Promise<BuryResult>;
    /** Threads whose done sound is muted. */
    mutedThreads: () => Promise<string[]>;
    setThreadMuted: (threadId: string, muted: boolean) => Promise<void>;
    listWorkspaceThreads: (workspaceId: string) => Promise<ThreadPresence[]>;
    openWorkspace: (workspacePath: string) => Promise<void>;
    openThread: (threadId: string, workspacePath: string) => Promise<void>;
    getSettings: () => Promise<AppSettings>;
    /** Saves the settings given; any left out keep their values. */
    saveSettings: (settings: Partial<AppSettings>) => Promise<AppSettings>;
    listBrowsers: () => Promise<BrowserOption[]>;
    openBrowser: () => Promise<void>;
    listMcpTokens: () => Promise<McpAccessToken[]>;
    createMcpToken: (label: string) => Promise<McpAccessToken>;
    revokeMcpToken: (tokenId: string) => Promise<void>;
    /** Open a web or mail link in the user's default app (http, https and mailto only). */
    openExternal: (url: string) => Promise<void>;
    getOpenAtLogin: () => Promise<boolean>;
    /** Claude's and Cursor's usage limits, for the orbs in the bottom bar. */
    getUsageLimits: () => Promise<ProviderUsage[]>;
    progressStatus: () => Promise<ProgressStatus>;
    /** A thread finished a task (it went from working to idle). */
    progressTaskFinished: () => Promise<void>;
    /** Claim a reward whose level has been reached. */
    progressClaim: (id: string) => Promise<ProgressStatus>;
    /** Switch a claimed reward off, or back on. */
    progressSetEnabled: (id: string, enabled: boolean) => Promise<ProgressStatus>;
    /** The hall of fame's awards (read from every transcript; a level 25 reward). */
    hallOfFame: () => Promise<HallOfFameResult>;
    /** dev.json's settings in `npm run dev` (docs/dev-config.md); empty otherwise. */
    devConfig: () => Promise<DevConfig>;
    onProgressEvent: (listener: (event: ProgressEvent) => void) => () => void;
    /** What the last look for a newer release found. */
    updateStatus: () => Promise<UpdateStatus>;
    /** Look for a newer release now. */
    checkForUpdates: () => Promise<UpdateStatus>;
    /** Download, check and install the latest release, then restart into it. */
    installUpdate: () => Promise<void>;
    /** Pushed whenever a look starts or finishes. */
    onUpdateStatus: (listener: (status: UpdateStatus) => void) => () => void;
    setOpenAtLogin: (enabled: boolean) => Promise<boolean>;
    openLoginItemsSettings: () => Promise<void>;
    connectionsStatus: () => Promise<ConnectionsStatus>;
    /** Turn the connection server on or off (and remember it for next launch). */
    connectionsSetEnabled: (enabled: boolean) => Promise<ConnectionsStatus>;
    /** OpenAI key for device speech; null clears it. */
    connectionsSetVoiceKey: (key: string | null) => Promise<ConnectionsStatus>;
    /** Change how devices find it and which it lets in (restarts it if running). */
    connectionsConfigure: (settings: Partial<ConnectionsSettings>) => Promise<ConnectionsStatus>;
    connectionsApprove: (requestId: string) => Promise<void>;
    connectionsDeny: (requestId: string) => Promise<void>;
    /** A key for a script or integration. The key is only ever returned here. */
    connectionsCreateKey: (name: string) => Promise<{ device: ConnectionDevice; key: string }>;
    connectionsRemoveDevice: (deviceId: string) => Promise<void>;
    onConnectionsEvent: (listener: (event: ConnectionsEvent) => void) => () => void;
    /** Whether the overlord's first-run greeting still needs to happen. */
    onboardingPending: () => Promise<boolean>;
    checkSetup: () => Promise<SetupCheck>;
    runSetupAction: (action: SetupAction) => Promise<void>;
    /** First-run setup finished or skipped. */
    finishOnboarding: () => Promise<void>;
    /** Show the greeting again (Settings). */
    restartOnboarding: () => Promise<void>;
};
