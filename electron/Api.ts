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
    provider: 'cursor';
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

export type BrowserOption = {
    id: string;
    label: string;
};

export type AppSettings = {
    cursorUserDir: string | null;
    cursorApiKey: string | null;
    preferredBrowser: string | null;
};

export type McpAccessToken = {
    id: string;
    label: string;
    token: string;
    createdAt: number;
};

export type AgentControllerApi = {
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
    listWorkspaceThreads: (workspaceId: string) => Promise<ThreadPresence[]>;
    openWorkspace: (workspacePath: string) => Promise<void>;
    openThread: (threadId: string, workspacePath: string) => Promise<void>;
    getSettings: () => Promise<AppSettings>;
    saveSettings: (settings: AppSettings) => Promise<AppSettings>;
    listBrowsers: () => Promise<BrowserOption[]>;
    openBrowser: () => Promise<void>;
    listMcpTokens: () => Promise<McpAccessToken[]>;
    createMcpToken: (label: string) => Promise<McpAccessToken>;
    revokeMcpToken: (tokenId: string) => Promise<void>;
};
