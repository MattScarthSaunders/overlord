import type { CampfireClipId } from '../assets/campfire/CampfireSheet.js';

/**
 * The fire drawn in the forest backdrop. The thread view sets it to its
 * workspace's campfire mode ("we've walked up to the fire"); null hides it.
 */
type Listener = (mode: CampfireClipId | null) => void;

const listeners = new Set<Listener>();
let mode: CampfireClipId | null = null;

/** Whole-number scale for the large fire, from the app's height. */
export function backdropFireScale(height: number): number {
    return Math.max(2, Math.min(4, Math.round(height / 300)));
}

export function setBackdropFire(next: CampfireClipId | null) {
    if (next === mode) {
        return;
    }
    mode = next;
    for (const listener of listeners) {
        listener(mode);
    }
}

export function onBackdropFire(listener: Listener) {
    listeners.add(listener);
    listener(mode);
    return () => {
        listeners.delete(listener);
    };
}
