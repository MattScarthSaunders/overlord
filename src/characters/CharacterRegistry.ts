import type { PresenterFactory } from './presenters/CharacterPresenter.js';
import { createCubePeoplePresenter } from './presenters/CubePeoplePresenter.js';
import { createGoblinScoutPresenter } from './presenters/GoblinScoutPresenter.js';
import { createSimpleFacePresenter } from './presenters/SimpleFacePresenter.js';

const presenters: Record<string, PresenterFactory> = {
    goblinScout: createGoblinScoutPresenter,
    cubePeople: createCubePeoplePresenter,
    simpleFace: createSimpleFacePresenter,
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

export function registerPresenter(id: string, factory: PresenterFactory) {
    presenters[id] = factory;
}
