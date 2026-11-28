import bagUrl from '../assets/goblin-scout/sleeping-bag.png';
import { hasUnlocked } from '../progress/level.js';

/**
 * The sleeping bag (unlocked at level 9): drawn over a goblin sprite's
 * 'sleeping' frames, inside the sprite so it flips and scales with it.
 * Drawn by scripts/build-sleeping-bag.py.
 */
export function addSleepingBag(sprite: HTMLElement): HTMLElement {
    const bag = document.createElement('span');
    bag.className = 'sleeping-bag';
    bag.style.backgroundImage = `url(${bagUrl})`;
    bag.hidden = true;
    sprite.appendChild(bag);
    return bag;
}

/** Show the bag while the goblin's asleep, once it's unlocked. */
export function syncSleepingBag(bag: HTMLElement | null | undefined, sleeping: boolean) {
    if (!bag) {
        return;
    }
    const shown = sleeping && hasUnlocked('sleepingBag');
    if (bag.hidden === shown) {
        bag.hidden = !shown;
    }
}
