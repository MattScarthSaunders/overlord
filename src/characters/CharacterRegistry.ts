import type { CharacterKind } from './types.js';
import type { PresenterFactory } from './presenters/CharacterPresenter.js';
import { createBannerPresenter } from './presenters/BannerPresenter.js';
import { createCampfirePresenter } from './presenters/CampfirePresenter.js';
import { createCubePeoplePresenter } from './presenters/CubePeoplePresenter.js';
import { createGoblinScoutPresenter } from './presenters/GoblinScoutPresenter.js';
import { createHutPresenter } from './presenters/HutPresenter.js';
import { createSimpleFacePresenter } from './presenters/SimpleFacePresenter.js';
import { createSkeletonPilePresenter } from './presenters/SkeletonPilePresenter.js';
import { createSleepHuddlePresenter } from './presenters/SleepHuddlePresenter.js';

const presenters: Record<string, PresenterFactory> = {
    goblinScout: createGoblinScoutPresenter,
    hut: createHutPresenter,
    cubePeople: createCubePeoplePresenter,
    simpleFace: createSimpleFacePresenter,
    skeletonPile: createSkeletonPilePresenter,
    campfire: createCampfirePresenter,
    banner: createBannerPresenter,
    sleepHuddle: createSleepHuddlePresenter,
};

const presenterByKind: Record<CharacterKind, string> = {
    // Huts (presenter 'hut') are still registered; workspaces are campfires now.
    workspace: 'campfire',
    band: 'banner',
    thread: 'goblinScout',
    // Unused by the thread view now: its dead lie in a graveyard (GraveyardLayer).
    deadPile: 'skeletonPile',
    sleepHuddle: 'sleepHuddle',
};

let activePresenterId = 'goblinScout';

export function setActivePresenter(id: string) {
    if (!presenters[id]) {
        throw new Error(`Unknown presenter: ${id}`);
    }
    activePresenterId = id;
}

export function createActivePresenter() {
    return presenters[activePresenterId]!();
}

export function createPresenterForKind(kind: CharacterKind) {
    const id = presenterByKind[kind] ?? activePresenterId;
    return presenters[id]!();
}

export function registerPresenter(id: string, factory: PresenterFactory) {
    presenters[id] = factory;
}
