import type { Crest } from '../components/crest/crestArt.js';

/** 'band': a provider's folderless threads, huddled under its banner instead of round a campfire. */
export type CharacterKind = 'workspace' | 'band' | 'thread' | 'deadPile' | 'sleepHuddle';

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

/** One goblin sitting at a workspace's campfire (one of its threads). */
export type CampfireMember = {
    id: string;
    activity: CharacterActivity;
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
    members?: CampfireMember[];
    /** A band's provider, whose mark is on its banner. */
    crest?: Crest;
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
    members?: CampfireMember[];
    /** Getting about: walking or running instead of the activity's pose. */
    motion?: 'walk' | 'run' | null;
    /** 1 faces right (the art's way), -1 faces left. */
    facing?: 1 | -1;
    /**
     * Being handled (GoblinGrab): dangling from the scruff, swinging by
     * `angle` degrees (clockwise) about it; falling; or landing. Null: let be.
     */
    handled?: { pose: 'dangle' | 'fall' | 'land'; angle: number } | null;
};

/**
 * Where a character stands when it isn't in its usual spot in the row, in
 * stage pixels: x, the y of its feet, and how big it is (smaller is further
 * back). Characters are drawn nearest-last by feet y.
 */
export type Placement = {
    x: number;
    feetY: number;
    scale: number;
};

export type FacePersonality = {
    name: string;
    traits: string[];
    blurb: string;
    faceVariant: number;
};
