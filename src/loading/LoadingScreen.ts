/**
 * The startup screen (goblins dancing round a fire) is plain HTML + CSS in
 * index.html, built by scripts/build-loading-screen.py, so it shows before any
 * of the app's code has loaded. The app only has to take it away.
 */

const fadeMs = 450;

/** The app has its first scene ready: fade the dance out and remove it. */
export function dismissLoadingScreen() {
    const screen = document.getElementById('loading-screen');
    if (!screen || screen.classList.contains('is-leaving')) {
        return;
    }
    screen.classList.add('is-leaving');
    window.setTimeout(() => screen.remove(), fadeMs);
}
