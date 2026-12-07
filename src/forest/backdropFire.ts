import type { CampfireClipId } from '../assets/campfire/CampfireSheet.js';
import type { Crest } from '../components/crest/crestArt.js';

/**
 * The fire drawn in the forest backdrop. The thread view sets it to its
 * workspace's campfire mode ("we've walked up to the fire"); null hides it.
 */
type Listener = (mode: CampfireClipId | null) => void;

const listeners = new Set<Listener>();
let mode: CampfireClipId | null = null;

// The fire sits back from the goblin row (their feet are ~52px off the bottom).
export const fireBaseFromBottomPx = 96;
// Slightly slower than the goblin row, so it reads as further back.
export const fireParallax = 0.85;
// Rows of empty pixels under the stone ring in the large sheet.
export const fireSheetFootRows = 4;
// The stone ring in the large sheet: its middle is this many art rows above
// the frame's bottom, and it reaches this far either side of centre.
export const fireRingRowsUp = 20;
export const fireRingHalfWidth = 48;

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

/**
 * A horde's banner, standing where the fire would be (its pole's foot in the
 * middle of the fire's stone ring), for a horde's thread view: the fire's mode
 * still sets the evening's mood, but no fire is drawn, nor its light. Null
 * for a campfire.
 */
type BannerListener = (crest: Crest | null) => void;
const bannerListeners = new Set<BannerListener>();
let bannerCrest: Crest | null = null;

export function setBackdropBanner(next: Crest | null) {
    if (next === bannerCrest) {
        return;
    }
    bannerCrest = next;
    for (const listener of bannerListeners) {
        listener(next);
    }
}

export function onBackdropBanner(listener: BannerListener) {
    bannerListeners.add(listener);
    listener(bannerCrest);
    return () => {
        bannerListeners.delete(listener);
    };
}

/**
 * The overlord's statue (level 100) stands behind the fire on the open
 * threads page only: that scene turns this on while it's showing.
 */
type StatueListener = (shown: boolean) => void;
const statueListeners = new Set<StatueListener>();
let statueShown = false;

export function setBackdropStatue(shown: boolean) {
    if (shown === statueShown) {
        return;
    }
    statueShown = shown;
    for (const listener of statueListeners) {
        listener(shown);
    }
}

export function onBackdropStatue(listener: StatueListener) {
    statueListeners.add(listener);
    listener(statueShown);
    return () => {
        statueListeners.delete(listener);
    };
}

export function onBackdropFire(listener: Listener) {
    listeners.add(listener);
    listener(mode);
    return () => {
        listeners.delete(listener);
    };
}

/**
 * The fire marked as a goblin's held over it (a red outline: let go and it's
 * offered to the flames), and the fire flaring up as one goes in (GoblinGrab).
 */
type FireEffect = { targeted: boolean; flare: number };
type FireEffectListener = (effect: FireEffect) => void;
const effectListeners = new Set<FireEffectListener>();
let effect: FireEffect = { targeted: false, flare: 0 };

function emitEffect() {
    for (const listener of effectListeners) {
        listener(effect);
    }
}

export function setBackdropFireTargeted(targeted: boolean) {
    if (targeted !== effect.targeted) {
        effect = { ...effect, targeted };
        emitEffect();
    }
}

/** The fire flares up once (each call a new flare). */
export function flareBackdropFire() {
    effect = { ...effect, flare: effect.flare + 1 };
    emitEffect();
}

export function onBackdropFireEffect(listener: FireEffectListener) {
    effectListeners.add(listener);
    listener(effect);
    return () => {
        effectListeners.delete(listener);
    };
}
