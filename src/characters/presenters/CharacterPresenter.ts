import type { CharacterEntity, FacePersonality, PresenterSignals } from '../types.js';

export type CharacterPresenter = {
    mount: (
        host: HTMLElement,
        entity: CharacterEntity,
        personality: FacePersonality,
    ) => void;
    update: (signals: PresenterSignals) => void;
    /** The entity changed on a refresh (e.g. who's in a heap); optional. */
    updateEntity?: (entity: CharacterEntity) => void;
    unmount: () => void;
};

export type PresenterFactory = () => CharacterPresenter;
