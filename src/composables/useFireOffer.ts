import { onBeforeUnmount, ref } from 'vue';
import type { KillResult } from '../../electron/Api.js';

/** A goblin let go over the fire, waiting on whether to burn its thread. */
export type FireOffer = {
    id: string;
    /** Where it hangs, in window px: the buttons go either side. */
    x: number;
    y: number;
    busy: boolean;
    error: string | null;
    resolve: (burnt: boolean) => void;
};

/**
 * The question GoblinGrab asks of a goblin dropped over the fire: save it, or
 * burn it (its thread's killed off by `kill`). Escape saves it. Shown with
 * FireChoice.
 */
export function useFireOffer(options: {
    kill: (id: string) => Promise<KillResult>;
    /** Its thread's dead now. */
    killed?: (id: string) => void;
}) {
    const offering = ref<FireOffer | null>(null);

    function offer(id: string, at: { x: number; y: number }): Promise<boolean> {
        offering.value?.resolve(false);
        return new Promise((resolve) => {
            offering.value = { id, x: at.x, y: at.y, busy: false, error: null, resolve };
        });
    }

    async function answer(burn: boolean) {
        const current = offering.value;
        if (!current || current.busy) {
            return;
        }
        if (!burn) {
            offering.value = null;
            current.resolve(false);
            return;
        }
        current.busy = true;
        try {
            const result = await options.kill(current.id);
            if (!result.killed) {
                // Can't be done: say why; it's saved when that's dismissed.
                current.busy = false;
                current.error = result.reason;
                return;
            }
        } catch (error) {
            current.busy = false;
            current.error = error instanceof Error ? error.message : String(error);
            return;
        }
        options.killed?.(current.id);
        offering.value = null;
        current.resolve(true);
    }

    function onKey(event: KeyboardEvent) {
        if (event.key === 'Escape' && offering.value) {
            void answer(false);
        }
    }
    window.addEventListener('keydown', onKey);
    onBeforeUnmount(() => {
        window.removeEventListener('keydown', onKey);
        offering.value?.resolve(false);
        offering.value = null;
    });

    return { offering, offer, answer };
}
