import { onBeforeUnmount, ref } from 'vue';
import type { OverlordEvent } from '../../../electron/Api.js';

/** How long after the last streamed words he keeps talking (text arrives in bursts). */
const trailMs = 600;

/**
 * Whether the overlord is writing to the user right now: only while reply text
 * streams in. Thinking, tool calls and actions keep him quiet.
 */
export function useOverlordSpeaking() {
    const speaking = ref(false);
    let timer: number | null = null;

    function quiet() {
        if (timer !== null) {
            window.clearTimeout(timer);
            timer = null;
        }
        speaking.value = false;
    }

    function onEvent(event: OverlordEvent) {
        const words = event.type === 'append'
            || (event.type === 'entry' && event.entry.role === 'overlord');
        if (words) {
            speaking.value = true;
            if (timer !== null) {
                window.clearTimeout(timer);
            }
            timer = window.setTimeout(quiet, trailMs);
        } else if (event.type === 'thinking' || event.type === 'entry' || event.type === 'reset'
            || (event.type === 'busy' && !event.busy)) {
            quiet();
        }
    }

    onBeforeUnmount(quiet);
    return { speaking, onEvent };
}
