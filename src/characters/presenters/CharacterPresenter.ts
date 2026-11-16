import type { CharacterEntity, FacePersonality, PresenterSignals } from '../types.js';

export type CharacterPresenter = {
    mount: (
        host: HTMLElement,
        entity: CharacterEntity,
        personality: FacePersonality,
    ) => void;
    update: (signals: PresenterSignals) => void;
    unmount: () => void;
};

export type PresenterFactory = () => CharacterPresenter;
