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

/** The app has its first scene ready: fade the dance out and remove it. */
export function dismissLoadingScreen() {
    revealed.value = true;
    const screen = document.getElementById('loading-screen');
    if (!screen || screen.classList.contains('is-leaving')) {
        return;
    }
    screen.classList.add('is-leaving');
    window.setTimeout(() => screen.remove(), fadeMs);
}
