export type CharacterKind = 'workspace' | 'thread' | 'deadPile';

export type CharacterActivity = 'idle' | 'thinking' | 'active' | 'sleeping' | 'dead';

export type ThreadCounts = {
    active: number;
    thinking: number;
    idle: number;
    sleeping: number;
    dead: number;
};

export type PileThread = {
    id: string;
    label: string;
    detail: string;
};

export type CharacterEntity = {
    id: string;
    kind: CharacterKind;
    label: string;
    detail?: string;
    personalityId: string;
    thought?: string | null;
    workspacePath?: string;
    activity?: CharacterActivity;
    open?: boolean;
    threadCounts?: ThreadCounts;
    pileThreads?: PileThread[];
};

export type Pose = {
    x: number;
    y: number;
    scale: number;
    bob: number;
};

export type PresenterSignals = {
    hover?: boolean;
    selected?: boolean;
    needsWave?: boolean;
    activity?: CharacterActivity;
    threadCounts?: ThreadCounts;
    label?: string;
    detail?: string;
};

export type FacePersonality = {
    name: string;
    traits: string[];
    blurb: string;
    faceVariant: number;
};
