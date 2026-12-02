import { watch } from 'vue';
import { currentLevel, levelKnown } from '../progress/level.js';
import { playEffect } from './play.js';
import { click, levelUp } from './sfx.js';

// What counts as a button for the click sound.
const clickable = 'button, [role="button"], select, summary, input[type="checkbox"], input[type="radio"]';

/** The sounds the whole app makes: a click on buttons, trumpets on a level up (once, at startup). */
export function installSoundTriggers() {
    document.addEventListener('click', (event) => {
        const target = event.target instanceof Element ? event.target.closest(clickable) : null;
        if (target && !(target as HTMLButtonElement).disabled) {
            void playEffect('click', click);
        }
    }, { capture: true });

    // Only a rise seen while the app is open: not the level it starts at.
    let baseline: number | null = levelKnown.value ? currentLevel.value : null;
    watch(levelKnown, (known) => {
        if (known && baseline === null) {
            baseline = currentLevel.value;
        }
    });
    watch(currentLevel, (level) => {
        if (baseline === null) {
            return;
        }
        if (level > baseline) {
            void playEffect('levelUp', levelUp);
        }
        baseline = level;
    });
}
