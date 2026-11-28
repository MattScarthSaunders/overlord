/**
 * The startup screen (goblins dancing round a fire) is plain HTML + CSS in
 * index.html, built by scripts/build-loading-screen.py, so it shows before any
 * of the app's code has loaded. The app only has to take it away.
 */
import { readonly, ref } from 'vue';

const fadeMs = 450;
const revealed = ref(false);

/**
 * Whether the loading screen has started to lift. Things that arrive with the
 * app (the bar, the title pennant, the overlord's rope) wait for this, so
 * their entrances are seen rather than played behind the dance.
 */
export const appRevealed = readonly(revealed);

// In dev, dev.json's loadTime can hold the screen up for a while (ms since the
// page started), or for good (0).
const held: Promise<void> = window.agentController
    ? window.agentController.devConfig().then((config) => {
        if (config.loadTime === undefined) {
            return;
        }
        if (config.loadTime === 0) {
            return new Promise<void>(() => {});
        }
        const wait = config.loadTime - performance.now();
        return wait > 0 ? new Promise<void>((resolve) => { window.setTimeout(resolve, wait); }) : undefined;
    }).catch(() => undefined)
    : Promise.resolve();

/** The app has its first scene ready: fade the dance out and remove it (once any dev hold is over). */
export function dismissLoadingScreen() {
    void held.then(lift);
}

function lift() {
    revealed.value = true;
    const screen = document.getElementById('loading-screen');
    if (!screen || screen.classList.contains('is-leaving')) {
        return;
    }
    screen.classList.add('is-leaving');
    window.setTimeout(() => screen.remove(), fadeMs);
}
