import type { CharacterEntity, Pose } from '../types.js';

export type Behavior = {
    tick: (dt: number, entity: CharacterEntity, pose: Pose) => Partial<Pose> | void;
};
