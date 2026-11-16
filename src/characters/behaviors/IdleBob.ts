import type { Behavior } from './Behavior.js';

export function createIdleBob(phase = 0): Behavior {
    let t = phase;
    return {
        tick(dt, entity) {
            t += dt;
            const activity = entity.activity ?? 'idle';
            if (activity === 'dead') {
                return {
                    bob: 0,
                };
            }
            if (activity === 'sleeping') {
                return {
                    bob: Math.sin(t * 0.9) * 1.2,
                };
            }
            if (activity === 'active') {
                return {
                    bob: Math.sin(t * 4.2) * 5,
                };
            }
            if (activity === 'thinking') {
                return {
                    bob: Math.sin(t * 1.6) * 3,
                };
            }
            return {
                bob: Math.sin(t * 2.2) * 4,
            };
        },
    };
}
