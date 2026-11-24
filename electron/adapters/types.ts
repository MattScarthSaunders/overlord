export type ThreadActivity = 'idle' | 'thinking' | 'active' | 'sleeping' | 'dead';

export type ThreadCounts = {
    active: number;
    thinking: number;
    idle: number;
    sleeping: number;
    dead: number;
};

export type WorkspaceRecord = {
    id: string;
    path: string;
    name: string;
    provider: 'cursor' | 'claude';
    threadCounts?: ThreadCounts;
};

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
