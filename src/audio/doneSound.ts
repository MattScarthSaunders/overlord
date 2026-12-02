import { effectLevel, loadAudioSettings } from './audioSettings.js';
import { playEffect, previewEffect } from './play.js';
import { kaChing } from './sfx.js';

/**
 * The sound a thread makes when it finishes and waits on the user: the
 * user's own file from Settings, or a built-in ka-ching. It plays on the
 * sound effects channel (Settings → Audio).
 */

// Several threads finishing in one refresh make one sound.
const quietForMs = 1500;

let muted = new Set<string>();
let mutedLoading: Promise<void> | null = null;
let lastPlayedAt = 0;

function ensureMutedLoaded(): Promise<void> {
    mutedLoading ??= window.overlordApp.mutedThreads()
        .then((ids) => {
            muted = new Set(ids);
        })
        .catch(() => {});
    return mutedLoading;
}

export async function isThreadMuted(threadId: string): Promise<boolean> {
    await ensureMutedLoaded();
    return muted.has(threadId);
}

/** Mute (or unmute) one thread's done sound. */
export async function setThreadMuted(threadId: string, mute: boolean) {
    await ensureMutedLoaded();
    if (mute) {
        muted.add(threadId);
    } else {
        muted.delete(threadId);
    }
    await window.overlordApp.setThreadMuted(threadId, mute);
}

/**
 * A thread is done: play its sound, unless it's off or silent in Settings,
 * the thread is muted, or one just played.
 */
export async function playDoneSound(threadId: string) {
    await Promise.all([loadAudioSettings(), ensureMutedLoaded()]);
    if (effectLevel('threadDone') === 0 || muted.has(threadId)) {
        return;
    }
    const now = Date.now();
    if (now - lastPlayedAt < quietForMs) {
        return;
    }
    lastPlayedAt = now;
    await playEffect('threadDone', kaChing);
}

/** Play it now (the Settings play button), even with it turned off. */
export async function previewDoneSound() {
    await previewEffect('threadDone', kaChing);
}
