import type { SlackWatchState } from '../Api.js';

/**
 * The raven's two numbers. While it's a practice run they count what would
 * have been started: `working` would have a thread on the go, `needsYou` would
 * be waiting on the user (or has a key to change). Each case counts once.
 */
export function ravenCounts(state: SlackWatchState): { working: number; needsYou: number } {
    let working = 0;
    let needsYou = 0;
    for (const entry of state.cases) {
        const open = state.settings.enabled && !entry.verdict;
        if ((entry.exposed && !entry.exposed.dealtWith) || (open && entry.state === 'would-ask')) {
            needsYou += 1;
        } else if (open && entry.state === 'would-start') {
            working += 1;
        }
    }
    return { working, needsYou };
}
