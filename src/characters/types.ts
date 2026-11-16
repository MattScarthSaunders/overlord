export type CharacterKind = 'workspace' | 'thread';

export type CharacterActivity = 'idle' | 'thinking' | 'active' | 'sleeping' | 'dead';

export type ThreadCounts = {
    active: number;
    thinking: number;
    idle: number;
    sleeping: number;
    dead: number;
};

export type CharacterEntity = {
    id: string;
    kind: CharacterKind;
    label: string;
    personalityId: string;
    thought?: string | null;
    workspacePath?: string;
    activity?: CharacterActivity;
    open?: boolean;
    threadCounts?: ThreadCounts;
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
};

export type FacePersonality = {
    name: string;
    traits: string[];
    blurb: string;
    faceVariant: number;
};
