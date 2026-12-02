import { computed, ref } from 'vue';
import type { ProgressStatus } from '../../electron/Api.js';
import { goblinClipUnlocks, isUnlocked, readyToClaim, type UnlockId } from '../../electron/progress/Unlocks.js';

/**
 * The XP level and the rewards claimed, for whatever draws unlocks (goblin
 * animations, the overlord's finery). Plain code can call `hasUnlocked`; Vue
 * code can watch `currentLevel` and `claimed`. Nothing until the app says.
 */
export const currentLevel = ref(0);
/** The app has said what the level is (until then, currentLevel's 0 means nothing). */
export const levelKnown = ref(false);
export const claimed = ref<string[]>([]);
/** Claimed rewards switched off on the rewards page. */
export const disabled = ref<string[]>([]);
/** Rewards whose level is reached but that haven't been claimed. */
export const rewardsReady = computed(() => readyToClaim(currentLevel.value, claimed.value));

function take(status: ProgressStatus) {
    currentLevel.value = status.level;
    levelKnown.value = true;
    claimed.value = status.claimed ?? [];
    disabled.value = status.disabled ?? [];
}

/** Switch a claimed reward off, or back on. */
export async function setRewardEnabled(id: UnlockId, enabled: boolean) {
    take(await window.overlordApp.progressSetEnabled(id, enabled));
}

/** Claim a reward (it's in use from then on). */
export async function claimReward(id: UnlockId) {
    take(await window.overlordApp.progressClaim(id));
}

let tracking = false;

/** Start following the level (once, at startup). */
export function trackLevel() {
    if (tracking || !window.overlordApp) {
        return;
    }
    tracking = true;
    window.overlordApp.onProgressEvent((event) => {
        take(event.status);
    });
    void window.overlordApp.progressStatus().then(take);
}

/** Unlocked, claimed, and not switched off. */
export function hasUnlocked(id: UnlockId): boolean {
    return isUnlocked(id, currentLevel.value, claimed.value) && !disabled.value.includes(id);
}

/** Whether a goblin may play this animation yet. */
export function goblinCanPlay(clipId: string): boolean {
    const unlock = goblinClipUnlocks[clipId];
    return !unlock || hasUnlocked(unlock);
}

/**
 * One of `choices` the goblin can play, other than `previous` where there's
 * another to be had.
 */
export function pickUnlocked<T extends string>(choices: readonly T[], previous?: string | null): T {
    const open = choices.filter(goblinCanPlay);
    const pool = open.length ? open : [choices[0]!];
    const fresh = pool.filter((id) => id !== previous);
    const from = fresh.length ? fresh : pool;
    return from[Math.floor(Math.random() * from.length)]!;
}
