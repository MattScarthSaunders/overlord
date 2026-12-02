import type { SoundEffectId } from '../../electron/audio';
import { soundEffectChannel, workEffect } from '../../electron/audio';
import type { GoblinWorkClipId } from '../assets/goblin-scout/GoblinSheet.js';
import { audioSettings, effectLevel, loadAudioSettings, volumeOf } from './audioSettings.js';
import { customBuffer, customBufferNow, playBuffer } from './customSounds.js';
import { audioContext, output } from './engine.js';
import { firstCueFrame, workCue, workRound, type Recipe } from './sfx.js';

/** Goblins at work play this much quieter than the other effects: they're background. */
const workLevel = 0.45;

/** Play an effect: the user's file for it if there is one, else `recipe`; unless it's off or silent. */
export async function playEffect(effect: SoundEffectId, recipe: Recipe) {
    await loadAudioSettings();
    const level = effectLevel(effect);
    if (level === 0) {
        return;
    }
    await playSound(effect, recipe, level);
}

/** Play an effect's sound for Settings' play button: even while it's turned off. */
export async function previewEffect(effect: SoundEffectId, recipe: Recipe) {
    await playSound(effect, recipe, previewLevel(effect));
}

/** How loud an effect plays in Settings: its channel and its own volume, on or off. */
export function previewLevel(effect: SoundEffectId): number {
    return volumeOf(soundEffectChannel[effect]) * audioSettings.effects[effect].volume;
}

async function playSound(effect: SoundEffectId, recipe: Recipe, level: number) {
    const custom = await customBuffer(effect);
    if (custom) {
        playBuffer(custom, output(level));
    } else {
        playRecipe(recipe, level);
    }
}

export function playRecipe(recipe: Recipe, level: number) {
    const ctx = audioContext();
    recipe(ctx, output(level), ctx.currentTime + 0.01);
}

/** Whether an element is on the screen now (and the window is showing). */
export function onScreen(el: Element): boolean {
    if (document.visibilityState !== 'visible') {
        return false;
    }
    if ((el as HTMLElement & { checkVisibility?: () => boolean }).checkVisibility?.() === false) {
        return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0
        && rect.height > 0
        && rect.right > 0
        && rect.bottom > 0
        && rect.left < window.innerWidth
        && rect.top < window.innerHeight;
}

// A camp full of busy goblins mustn't become a din.
const workGapMs = 90;
const workPerSecond = 8;
let workTimes: number[] = [];

/**
 * A goblin's animation reached this frame: play its work sound, if the frame
 * has one and the goblin is on screen. A sound file of the user's for the
 * job plays once a round, on the job's first sounding frame.
 */
export function goblinFrame(clipId: string, frameIndex: number, el: Element | null) {
    const effect = workEffect[clipId];
    const recipe = workCue(clipId, frameIndex);
    if (!effect || !recipe || !el) {
        return;
    }
    const custom = customBufferNow(effect);
    if (custom === 'loading' || (custom && frameIndex !== firstCueFrame(clipId))) {
        return;
    }
    const level = effectLevel(effect) * workLevel;
    if (level === 0 || !onScreen(el)) {
        return;
    }
    const now = performance.now();
    workTimes = workTimes.filter((at) => now - at < 1000);
    if (workTimes.length >= workPerSecond || now - (workTimes.at(-1) ?? -Infinity) < workGapMs) {
        return;
    }
    workTimes.push(now);
    if (custom) {
        playBuffer(custom, output(level));
    } else {
        playRecipe(recipe, level);
    }
}

/** Play one round of a job's sounds (Settings' play button). */
export async function previewWork(job: GoblinWorkClipId) {
    const effect = workEffect[job]!;
    await playSound(effect, workRound(job), previewLevel(effect) * workLevel);
}
