export type ThreadActivity = 'idle' | 'thinking' | 'active' | 'sleeping' | 'dead';

export type ThreadCounts = {
    active: number;
    thinking: number;
    idle: number;
    sleeping: number;
    dead: number;
};

/** Every agent the app follows, in the order they're listed. */
export const agentProviders = ['claude', 'cursor', 'codex', 'antigravity'] as const;

export type AgentProvider = typeof agentProviders[number];

export function isAgentProvider(value: unknown): value is AgentProvider {
    return typeof value === 'string' && (agentProviders as readonly string[]).includes(value);
}

/** How each provider is named to the user. */
export const providerLabel: Record<AgentProvider, string> = {
    claude: 'Claude',
    cursor: 'Cursor',
    codex: 'Codex',
    antigravity: 'Antigravity',
};

export type WorkspaceRecord = {
    id: string;
    path: string;
    name: string;
    provider: AgentProvider;
    /**
     * 'band': not a folder of the user's but a provider's threads with no
     * folder of their own (e.g. a Claude desktop thread started without one),
     * gathered under the provider's banner instead of round a campfire.
     */
    kind?: 'band';
    threadCounts?: ThreadCounts;
};

/** A band's workspace id: `<provider>:band`. */
export function bandWorkspaceId(provider: WorkspaceRecord['provider']): string {
    return `${provider}:band`;
}

export function isBandWorkspace(workspaceId: string): boolean {
    return workspaceId.endsWith(':band');
}

/** Whose band a workspace is, or null when it's a folder's. */
export function bandProvider(workspaceId: string): WorkspaceRecord['provider'] | null {
    if (!isBandWorkspace(workspaceId)) {
        return null;
    }
    const provider = workspaceId.slice(0, -':band'.length);
    return isAgentProvider(provider) ? provider : null;
}

export type ThreadRecord = {
    id: string;
    workspaceId: string;
    name: string;
    thought: string | null;
    busy: boolean;
    activity: ThreadActivity;
    updatedAt: number | null;
};

export type AgentAdapter = {
    listWorkspaces: () => Promise<WorkspaceRecord[]>;
    listThreads: (workspaceId: string) => Promise<ThreadRecord[]>;
    openWorkspace: (workspacePath: string) => Promise<void>;
    openThread: (threadId: string, workspacePath: string) => Promise<void>;
};
