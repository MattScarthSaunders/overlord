import type { AgentChange } from '../../electron/Api.js';

// File events cover every write, but some changes write nothing: a thread
// ageing into sleeping/dead, or Claude's streaming grace window expiring.
// A slow backstop tick catches those (and any event the OS dropped).
const defaultFallbackMs = 5000;

export type LiveRefresh = {
    start: () => void;
    stop: () => void;
    /** Run now (or straight after the in-flight run finishes). */
    trigger: () => void;
};

/**
 * Re-run `run` whenever agent files change on disk. Runs never overlap:
 * changes that land mid-run queue exactly one follow-up run.
 */
export function useLiveRefresh(
    run: () => Promise<void>,
    options: {
        fallbackMs?: number;
        /** Return false to ignore a change (e.g. it's for a different thread). */
        accept?: (change: AgentChange) => boolean;
    } = {},
): LiveRefresh {
    const fallbackMs = options.fallbackMs ?? defaultFallbackMs;
    let unsubscribe: (() => void) | null = null;
    let fallbackTimer: ReturnType<typeof setInterval> | null = null;
    let running = false;
    let queued = false;
    let active = false;

    async function pump() {
        if (running) {
            queued = true;
            return;
        }
        running = true;
        try {
            do {
                queued = false;
                await run();
            } while (queued && active);
        } catch (error) {
            console.warn('[live] refresh failed', error);
        } finally {
            running = false;
        }
    }

    function trigger() {
        if (active) {
            void pump();
        }
    }

    function start() {
        if (active) {
            return;
        }
        active = true;
        unsubscribe = window.agentController.onAgentChange((change) => {
            if (options.accept && !options.accept(change)) {
                return;
            }
            trigger();
        });
        fallbackTimer = setInterval(trigger, fallbackMs);
    }

    function stop() {
        active = false;
        queued = false;
        unsubscribe?.();
        unsubscribe = null;
        if (fallbackTimer) {
            clearInterval(fallbackTimer);
            fallbackTimer = null;
        }
    }

    return { start, stop, trigger };
}
