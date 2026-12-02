import { watch } from 'vue';
import { appRevealed } from '../loading/LoadingScreen.js';
import { effectLevel, loadAudioSettings } from './audioSettings.js';
import { customBufferNow, onCustomSoundChange } from './customSounds.js';
import { audioContext, noiseBurst, output } from './engine.js';
import { onScreen, previewLevel } from './play.js';

/**
 * The camp's background sound: the forest always, a fire's crackle while a
 * campfire is on screen (louder as it roars), and the graveyard's owls and
 * eerie wind while a graveyard at its biggest is on screen.
 *
 * The steady part of each is a few seconds of sound worked out once and
 * looped; the occasional sounds (a rustle of leaves, an owl) come at random.
 */

type AmbienceId = 'forest' | 'fire' | 'graveyard';

type Bed = {
    stop: () => void;
};

type BedMaker = (ctx: AudioContext, out: AudioNode, audible: () => boolean, soon: boolean) => Bed;

// --- Baked loops -----------------------------------------------------------

/** A mono buffer `seconds` long, filled by `fill`, scaled so its loudest point is `peak`. */
function bake(ctx: BaseAudioContext, seconds: number, peak: number, fill: (data: Float32Array, rate: number) => void): AudioBuffer {
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    fill(data, ctx.sampleRate);
    let loudest = 0;
    for (const value of data) {
        loudest = Math.max(loudest, Math.abs(value));
    }
    if (loudest > 0) {
        const scale = peak / loudest;
        for (let i = 0; i < data.length; i++) {
            data[i]! *= scale;
        }
    }
    // Ease the ends together so the loop doesn't click where it joins.
    const fade = Math.floor(ctx.sampleRate * 0.05);
    for (let i = 0; i < fade; i++) {
        const mix = i / fade;
        const end = data.length - fade + i;
        data[end] = data[end]! * (1 - mix) + data[i]! * mix;
    }
    return buffer.length > fade ? trimStart(ctx, buffer, fade) : buffer;
}

function trimStart(ctx: BaseAudioContext, buffer: AudioBuffer, samples: number): AudioBuffer {
    const trimmed = ctx.createBuffer(1, buffer.length - samples, buffer.sampleRate);
    trimmed.getChannelData(0).set(buffer.getChannelData(0).subarray(samples));
    return trimmed;
}

/** A slow wave that comes back to where it began after `period` seconds: loops seamlessly. */
function swell(t: number, period: number, parts: Array<[cycles: number, depth: number, phase: number]>): number {
    let value = 0;
    for (const [cycles, depth, phase] of parts) {
        value += depth * Math.sin((2 * Math.PI * cycles * t) / period + phase);
    }
    return value;
}

function loop(ctx: AudioContext, buffer: AudioBuffer, out: AudioNode): AudioBufferSourceNode {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(out);
    source.start(ctx.currentTime, Math.random() * buffer.duration);
    return source;
}

/**
 * Fire: the snapping of burning wood. Clicks, some on their own and some in
 * little clusters (a split in a log going off along its length); under them
 * only a faint, very low rumble.
 * (A brighter, louder bed of noise just sounds like wind.)
 */
export function bakeFire(ctx: BaseAudioContext): AudioBuffer {
    const seconds = 12;
    // The gap to the next event: random, `perSecond` on average.
    const gap = (perSecond: number) => -Math.log(1 - Math.random()) / perSecond;
    return bake(ctx, seconds, 0.9, (data, rate) => {
        // The rumble: noise through two low one-pole filters (~100 Hz), kept faint.
        let a = 0;
        let b = 0;
        const alpha = 1 - Math.exp((-2 * Math.PI * 100) / rate);
        for (let i = 0; i < data.length; i++) {
            const t = i / rate;
            a += alpha * (Math.random() * 2 - 1 - a);
            b += alpha * (a - b);
            const flicker = 1 + 0.4 * swell(t, seconds, [[5, 1, 0], [11, 0.5, 2]]);
            data[i] = b * 0.5 * flicker;
        }
        /** A click: a few samples of noise, differenced so it's all edge, dying almost at once. */
        const snap = (at: number, amp: number) => {
            const start = Math.floor(at * rate);
            const count = Math.max(4, Math.floor((0.0004 + Math.random() * 0.0016) * rate));
            let previous = 0;
            for (let k = 0; k < count && start + k < data.length; k++) {
                const white = Math.random() * 2 - 1;
                data[start + k]! += (white - previous) * amp * Math.exp(-k / (count / 3));
                previous = white;
            }
        };
        // Single crackles, mostly small, a few sharp.
        for (let at = gap(5); at < seconds; at += gap(5)) {
            snap(at, 0.15 + 0.6 * Math.random() ** 3);
        }
        // Clusters: a quick run of crackles, getting quieter.
        for (let at = gap(2.5); at < seconds; at += gap(2.5)) {
            const count = 3 + Math.floor(Math.random() * 7);
            const loud = 0.3 + 0.5 * Math.random();
            let t = at;
            for (let n = 0; n < count; n++) {
                snap(t, loud * (1 - n / (count + 1)) * (0.5 + Math.random() * 0.5));
                t += 0.004 + Math.random() * 0.03;
            }
        }
    });
}

/** The forest's wind: a soft roar that gusts and settles. */
export function bakeForestWind(ctx: BaseAudioContext): AudioBuffer {
    const seconds = 20;
    return bake(ctx, seconds, 0.5, (data, rate) => {
        let y = 0;
        let z = 0;
        for (let i = 0; i < data.length; i++) {
            const t = i / rate;
            const gust = Math.max(0.1, 0.55 + swell(t, seconds, [[1, 0.28, 0.4], [3, 0.14, 2.1], [7, 0.05, 0.9]]));
            // Gustier is brighter: the filter opens as it blows.
            const cutoff = 250 + 900 * gust * gust;
            const alpha = 1 - Math.exp((-2 * Math.PI * cutoff) / rate);
            y += alpha * (Math.random() * 2 - 1 - y);
            z += alpha * (y - z);
            data[i] = z * gust;
        }
    });
}

/** The graveyard's wind: hollow and moaning, a narrow band of it sliding up and down. */
export function bakeEerieWind(ctx: BaseAudioContext): AudioBuffer {
    const seconds = 24;
    return bake(ctx, seconds, 0.55, (data, rate) => {
        let x1 = 0;
        let x2 = 0;
        let y1 = 0;
        let y2 = 0;
        let rumble = 0;
        let b0 = 0;
        let b2 = 0;
        let a1 = 0;
        let a2 = 0;
        const q = 7;
        for (let i = 0; i < data.length; i++) {
            const t = i / rate;
            if (i % 64 === 0) {
                // A band-pass (the audio EQ cookbook's), retuned as the moan slides.
                const centre = 340 + swell(t, seconds, [[2, 150, 0], [5, 50, 1.3]]);
                const w = (2 * Math.PI * centre) / rate;
                const alpha = Math.sin(w) / (2 * q);
                const a0 = 1 + alpha;
                b0 = alpha / a0;
                b2 = -alpha / a0;
                a1 = (-2 * Math.cos(w)) / a0;
                a2 = (1 - alpha) / a0;
            }
            const x = Math.random() * 2 - 1;
            const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2;
            x2 = x1;
            x1 = x;
            y2 = y1;
            y1 = y;
            rumble += 0.01 * (Math.random() * 2 - 1 - rumble);
            const swellBy = Math.max(0.15, 0.55 + swell(t, seconds, [[3, 0.35, 1], [1, 0.1, 0]]));
            data[i] = y * swellBy + rumble * 0.6;
        }
    });
}

// --- Occasional sounds -----------------------------------------------------

/** Call `play` again and again, `gap()` seconds apart, while the bed is audible. */
function every(gap: () => number, audible: () => boolean, play: () => void, soon: boolean): () => void {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const next = (seconds: number) => {
        timer = setTimeout(() => {
            if (audible()) {
                play();
            }
            next(gap());
        }, seconds * 1000);
    };
    next(soon ? 0.8 : gap());
    return () => {
        if (timer) {
            clearTimeout(timer);
        }
    };
}

/** Leaves stirring: a flurry of soft, high rustles. */
export function rustle(ctx: BaseAudioContext, out: AudioNode, t = ctx.currentTime + 0.02) {
    const length = 0.4 + Math.random() * 0.9;
    const bursts = 8 + Math.floor(Math.random() * 10);
    for (let i = 0; i < bursts; i++) {
        noiseBurst(ctx, out, t + (i / bursts) * length + Math.random() * 0.03, {
            type: 'bandpass',
            freq: 2500 + Math.random() * 3500,
            q: 0.8,
            peak: 0.1 + Math.random() * 0.15 * Math.sin((Math.PI * i) / bursts),
            length: 0.03 + Math.random() * 0.06,
            attack: 0.006,
        });
    }
}

/** A tawny owl, far off: "hoo… hu-hoooo". */
export function owl(ctx: BaseAudioContext, out: AudioNode, t = ctx.currentTime + 0.02) {
    const pitch = 360 + Math.random() * 60;
    const hoot = (at: number, length: number, rise: number, quaver: boolean) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(pitch * 0.94, t + at);
        osc.frequency.linearRampToValueAtTime(pitch * rise, t + at + length * 0.3);
        osc.frequency.linearRampToValueAtTime(pitch * 0.9, t + at + length);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, t + at);
        env.gain.exponentialRampToValueAtTime(0.22, t + at + 0.06);
        env.gain.setValueAtTime(0.2, t + at + length * 0.7);
        env.gain.exponentialRampToValueAtTime(0.0001, t + at + length);
        if (quaver) {
            const lfo = ctx.createOscillator();
            lfo.frequency.value = 9;
            const depth = ctx.createGain();
            depth.gain.value = 0.07;
            lfo.connect(depth);
            depth.connect(env.gain);
            lfo.start(t + at);
            lfo.stop(t + at + length);
        }
        osc.connect(env);
        env.connect(out);
        osc.start(t + at);
        osc.stop(t + at + length + 0.02);
    };
    hoot(0, 0.38, 1.04, false);
    hoot(1.0, 0.14, 1.02, false);
    hoot(1.2, 0.85, 1.06, true);
}

/** An echo, for sounds far off among the stones. */
function distance(ctx: BaseAudioContext, out: AudioNode): AudioNode {
    const input = ctx.createGain();
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.31;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.32;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 1400;
    input.connect(out);
    input.connect(delay);
    delay.connect(tone);
    tone.connect(feedback);
    feedback.connect(delay);
    tone.connect(out);
    return input;
}

// --- The beds --------------------------------------------------------------

const baked = new Map<string, AudioBuffer>();

function bakedOnce(key: string, ctx: AudioContext, make: (ctx: AudioContext) => AudioBuffer): AudioBuffer {
    let buffer = baked.get(key);
    if (!buffer) {
        buffer = make(ctx);
        baked.set(key, buffer);
    }
    return buffer;
}

const beds: Record<AmbienceId, BedMaker> = {
    forest(ctx, out, audible, soon) {
        const wind = loop(ctx, bakedOnce('forest', ctx, bakeForestWind), out);
        const stopLeaves = every(() => 1.2 + Math.random() * 3.5, audible, () => rustle(ctx, out), soon);
        return {
            stop() {
                wind.stop();
                stopLeaves();
            },
        };
    },
    fire(ctx, out) {
        const crackle = loop(ctx, bakedOnce('fire', ctx, bakeFire), out);
        return { stop: () => crackle.stop() };
    },
    graveyard(ctx, out, audible, soon) {
        const wind = loop(ctx, bakedOnce('graveyard', ctx, bakeEerieWind), out);
        const far = distance(ctx, out);
        const stopOwls = every(() => 6 + Math.random() * 10, audible, () => owl(ctx, far), soon);
        return {
            stop() {
                wind.stop();
                stopOwls();
            },
        };
    },
};

// --- What's on screen ------------------------------------------------------

// How loud each kind of fire crackles.
const fireLoudness: Record<string, number> = { roaring: 1, small: 0.6, smoking: 0.12, charcoal: 0 };

/** 0 to 1: how much fire is on screen (the loudest one, and a little more for each other). */
function fireOnScreen(): number {
    const levels: number[] = [];
    const fires = document.querySelectorAll<HTMLElement>('.campfire-presenter, .forest-backdrop.has-fire .backdrop-fire');
    for (const el of fires) {
        if (!onScreen(el)) {
            continue;
        }
        const holder = el.classList.contains('campfire-presenter') ? el : el.closest('.forest-backdrop');
        const mode = Object.keys(fireLoudness).find((id) => holder?.classList.contains(`fire-${id}`));
        levels.push(mode ? fireLoudness[mode]! : 0.6);
    }
    if (!levels.length) {
        return 0;
    }
    levels.sort((a, b) => b - a);
    return Math.min(1, levels[0]! + 0.12 * (levels.length - 1));
}

function graveyardOnScreen(): number {
    const stones = document.querySelectorAll('.graveyard-layer.is-biggest .graveyard-stone');
    for (const stone of stones) {
        if (onScreen(stone)) {
            return 1;
        }
    }
    return 0;
}

function forestOnScreen(): number {
    return document.visibilityState === 'visible' ? 1 : 0;
}

const presence: Record<AmbienceId, () => number> = {
    forest: forestOnScreen,
    fire: fireOnScreen,
    graveyard: graveyardOnScreen,
};

// --- Running it ------------------------------------------------------------

type Running = { gain: GainNode; target: number; bed: Bed | null };

const running = new Map<AmbienceId, Running>();
const ambienceIds: AmbienceId[] = ['forest', 'fire', 'graveyard'];
const fadeSeconds = 0.8;
let started = false;

/** The bed for this: the user's sound file looped, if Settings has one; else the built-in one. Null while the file's being read. */
function makeBed(id: AmbienceId, ctx: AudioContext, out: AudioNode, audible: () => boolean, soon: boolean): Bed | null {
    const custom = customBufferNow(id);
    if (custom === 'loading') {
        return null;
    }
    if (custom) {
        const source = loop(ctx, custom, out);
        return { stop: () => source.stop() };
    }
    return beds[id](ctx, out, audible, soon);
}

function update() {
    const ctx = audioContext();
    for (const id of ambienceIds) {
        const target = presence[id]() * effectLevel(id);
        let entry = running.get(id);
        if (!entry) {
            if (target === 0) {
                continue;
            }
            const gain = output(0);
            const live: Running = { gain, target: 0, bed: null };
            live.bed = makeBed(id, ctx, gain, () => live.target > 0, false);
            if (!live.bed) {
                // Its file is still being read: try again on the next look.
                gain.disconnect();
                continue;
            }
            entry = live;
            running.set(id, entry);
        }
        entry.target = target;
        entry.gain.gain.setTargetAtTime(target, ctx.currentTime, fadeSeconds / 3);
    }
}

/** Start the camp's background sound once the loading screen lifts (once, at startup). */
export async function startAmbience() {
    if (started) {
        return;
    }
    started = true;
    await loadAudioSettings();
    await new Promise<void>((resolve) => {
        const stop = watch(appRevealed, (revealed) => {
            if (revealed) {
                queueMicrotask(() => stop());
                resolve();
            }
        }, { immediate: true });
    });
    // Working out the loops takes a moment: leave the app's entrance to play first.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    update();
    setInterval(update, 800);
    document.addEventListener('visibilitychange', update);
    watch(() => [effectLevel('forest'), effectLevel('fire'), effectLevel('graveyard')], update);
    // A new sound file (or back to the built-in sound): fade the old bed out and start again.
    onCustomSoundChange((id) => {
        const entry = running.get(id as AmbienceId);
        if (!entry) {
            return;
        }
        running.delete(id as AmbienceId);
        retire(entry.gain, entry.bed);
        update();
    });
}

function retire(gain: GainNode, bed: Bed | null) {
    gain.gain.setTargetAtTime(0, audioContext().currentTime, 0.15);
    setTimeout(() => {
        bed?.stop();
        gain.disconnect();
    }, 900);
}

/** Play some seconds of one, for Settings' play button. Returns a way to stop it early. */
export function previewAmbience(id: AmbienceId, seconds = 7, onEnd?: () => void): () => void {
    // A file that's still being read plays the built-in sound this time.
    const ctx = audioContext();
    const gain = output(0);
    // Follows the sliders while it plays.
    const stopFollowing = watch(() => previewLevel(id), (level) => {
        gain.gain.setTargetAtTime(level, ctx.currentTime, 0.05);
    });
    gain.gain.setTargetAtTime(previewLevel(id), ctx.currentTime, 0.15);
    let on = true;
    const bed = makeBed(id, ctx, gain, () => on, true) ?? beds[id](ctx, gain, () => on, true);
    const finish = () => {
        if (!on) {
            return;
        }
        on = false;
        stopFollowing();
        clearTimeout(timer);
        retire(gain, bed);
        onEnd?.();
    };
    const timer = setTimeout(finish, seconds * 1000);
    return finish;
}
