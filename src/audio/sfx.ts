import { goblinSheet, type GoblinWorkClipId } from '../assets/goblin-scout/GoblinSheet.js';
import { hashOf, noise, noiseBurst, ping, thump, voice } from './engine.js';

/**
 * The one-off sounds. Each takes a context, where to play into and when, so
 * the same recipe plays live or into an offline render.
 */
export type Recipe = (ctx: BaseAudioContext, out: AudioNode, t: number) => void;

/** A button: a small, dry tick. */
export const click: Recipe = (ctx, out, t) => {
    noiseBurst(ctx, out, t, { type: 'bandpass', freq: 3800, q: 2, peak: 0.5, length: 0.018, attack: 0.001 });
    thump(ctx, out, t, 900, 0.25, 0.03);
};

/** A goblin, clicked: "hmm?", "eh?", "hm-eh?", a curious "ahh" or an excited "ooh!". Each goblin has its own pitch and mouth, from its id. */
export function goblinEh(seed: string): Recipe {
    const hash = hashOf(seed);
    const pitch = 150 + (hash % 80);
    const mouth = 0.92 + ((hash >> 8) % 16) / 100;
    return (ctx, out, t) => {
        const say = sayings[Math.floor(Math.random() * sayings.length)]!;
        utter(ctx, out, t, pitch, mouth, say);
    };
}

// The mouth's resonances (formants) for each sound, in Hz, and how strongly
// each comes through: "m" is the mouth shut (a hum through the nose), "e"
// an open "eh", "a" a wide "ahh", "u" rounded lips, "ooh".
type Mouth = { formants: [number, number, number]; levels: [number, number, number]; loud: number };
const mouths: Record<'m' | 'e' | 'a' | 'u', Mouth> = {
    m: { formants: [260, 1000, 2250], levels: [1, 0.06, 0.02], loud: 0.75 },
    e: { formants: [540, 1780, 2520], levels: [1, 0.5, 0.22], loud: 1 },
    a: { formants: [760, 1220, 2500], levels: [1, 0.65, 0.2], loud: 1 },
    u: { formants: [310, 870, 2250], levels: [1, 0.4, 0.08], loud: 0.65 },
};

/**
 * A saying: the mouth's shape at moments through it (seconds), how long it
 * lasts, and how its pitch moves (share of the way through, times the
 * goblin's pitch). Without a pitch line it holds level, then lifts at the
 * end like a question.
 */
type Saying = {
    shapes: Array<[at: number, mouth: keyof typeof mouths]>;
    length: number;
    pitch?: Array<[through: number, times: number]>;
};

const askingPitch: NonNullable<Saying['pitch']> = [[0, 0.97], [0.45, 1], [1, 1.4]];

const sayings: Saying[] = [
    // "hmm?"
    { shapes: [[0, 'm']], length: 0.42 },
    // "eh?"
    { shapes: [[0, 'e']], length: 0.3 },
    // "hm-eh?"
    { shapes: [[0, 'm'], [0.13, 'm'], [0.19, 'e']], length: 0.42 },
    // A curious "ahh": drawn out, up and then back down.
    { shapes: [[0, 'a']], length: 0.58, pitch: [[0, 0.92], [0.4, 1.28], [1, 0.86]] },
    // An excited "ooh!": high, a quick leap up, then falling away.
    { shapes: [[0, 'u']], length: 0.34, pitch: [[0, 1.2], [0.25, 1.6], [1, 1.12]] },
];

/**
 * A goblin's voice: a soft buzz (the throat) shaped by three resonant
 * filters (the mouth) that move from one shape to the next, with the pitch
 * rising at the end as a question does.
 */
function utter(ctx: BaseAudioContext, out: AudioNode, t: number, pitch: number, mouth: number, say: Saying) {
    const end = t + say.length;
    const throat = ctx.createOscillator();
    throat.type = 'sawtooth';
    for (const [index, [through, times]] of (say.pitch ?? askingPitch).entries()) {
        if (index === 0) {
            throat.frequency.setValueAtTime(pitch * times, t + say.length * through);
        } else {
            throat.frequency.exponentialRampToValueAtTime(pitch * times, t + say.length * through);
        }
    }
    // A slow, slight drift, so it's a voice and not a tone (a fast one bleats).
    const drift = ctx.createOscillator();
    drift.frequency.value = 3.2;
    const driftDepth = ctx.createGain();
    driftDepth.gain.value = pitch * 0.006;
    drift.connect(driftDepth);
    driftDepth.connect(throat.frequency);
    // Soften the buzz the way a throat does: less of the high harmonics.
    const soften = ctx.createBiquadFilter();
    soften.type = 'lowpass';
    soften.frequency.value = pitch * 7;
    soften.Q.value = 0.5;
    throat.connect(soften);

    const first = mouths[say.shapes[0]![1]];
    const loudness = ctx.createGain();
    loudness.gain.setValueAtTime(0.0001, t);
    loudness.gain.exponentialRampToValueAtTime(first.loud, t + 0.035);
    for (const [at, shape] of say.shapes.slice(1)) {
        loudness.gain.linearRampToValueAtTime(mouths[shape].loud, t + at);
    }
    loudness.gain.setValueAtTime(mouths[say.shapes.at(-1)![1]].loud, end - 0.07);
    loudness.gain.exponentialRampToValueAtTime(0.0001, end);

    for (let n = 0; n < 3; n++) {
        const band = ctx.createBiquadFilter();
        band.type = 'bandpass';
        band.Q.value = [6, 9, 11][n]!;
        const level = ctx.createGain();
        for (const [index, [at, shape]] of say.shapes.entries()) {
            const freq = mouths[shape].formants[n] * mouth;
            const gain = mouths[shape].levels[n];
            if (index === 0) {
                band.frequency.setValueAtTime(freq, t);
                level.gain.setValueAtTime(gain, t);
            } else {
                band.frequency.linearRampToValueAtTime(freq, t + at);
                level.gain.linearRampToValueAtTime(gain, t + at);
            }
        }
        soften.connect(band);
        band.connect(level);
        level.connect(loudness);
    }
    const lift = ctx.createGain();
    lift.gain.value = 0.75;
    loudness.connect(lift);
    lift.connect(out);
    throat.start(t);
    drift.start(t);
    throat.stop(end + 0.02);
    drift.stop(end + 0.02);
}

/** A level up: a short trumpet salute, "da-da-da-daaa", on a chord at the end. */
export const levelUp: Recipe = (ctx, out, t) => {
    const notes: Array<{ at: number; length: number; freqs: number[] }> = [
        { at: 0, length: 0.13, freqs: [392] },
        { at: 0.15, length: 0.13, freqs: [523.25] },
        { at: 0.3, length: 0.13, freqs: [659.25] },
        { at: 0.45, length: 0.75, freqs: [783.99, 659.25, 523.25] },
    ];
    for (const note of notes) {
        for (const [index, freq] of note.freqs.entries()) {
            brass(ctx, out, t + note.at, freq, note.length, index === 0 ? 0.22 : 0.12);
        }
    }
};

/** One trumpet note: buzzy, with the "bwah" of a filter opening as it's blown. */
function brass(ctx: BaseAudioContext, out: AudioNode, t: number, freq: number, length: number, peak: number) {
    const tone = ctx.createGain();
    for (const detune of [-6, 5]) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = freq;
        osc.detune.value = detune;
        if (length > 0.3) {
            // Vibrato on the long note, once it's settled.
            const lfo = ctx.createOscillator();
            lfo.frequency.value = 5.5;
            const depth = ctx.createGain();
            depth.gain.setValueAtTime(0, t);
            depth.gain.linearRampToValueAtTime(freq * 0.006, t + 0.25);
            lfo.connect(depth);
            depth.connect(osc.frequency);
            lfo.start(t);
            lfo.stop(t + length + 0.1);
        }
        osc.connect(tone);
        osc.start(t);
        osc.stop(t + length + 0.1);
    }
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 2;
    filter.frequency.setValueAtTime(freq * 1.2, t);
    filter.frequency.exponentialRampToValueAtTime(freq * 6, t + 0.045);
    filter.frequency.exponentialRampToValueAtTime(freq * 3.5, t + 0.15);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(peak, t + 0.025);
    env.gain.setValueAtTime(peak * 0.85, t + Math.max(0.03, length - 0.05));
    env.gain.exponentialRampToValueAtTime(0.0001, t + length + 0.08);
    tone.connect(filter);
    filter.connect(env);
    env.connect(out);
}

/**
 * Ka-ching: the till drawer's "ka" (a short knock of noise), the bell's
 * "ching", then a few coins rattling against each other as they settle.
 */
export const kaChing: Recipe = (ctx, out, t) => {
    noiseBurst(ctx, out, t, { type: 'bandpass', freq: 1800, q: 1.2, peak: 0.7, length: 0.05, attack: 0.001 });
    // The bell: a bright, slightly clashing pair that rings out.
    ping(ctx, out, t + 0.06, 2640, 0.9, 0.32);
    ping(ctx, out, t + 0.06, 3960, 0.7, 0.2);
    // The coins: quick, uneven clinks, quieter as they settle.
    let at = t + 0.13;
    for (let i = 0; i < 7; i++) {
        const pitch = 3400 + Math.random() * 2600;
        ping(ctx, out, at, pitch, 0.08 + Math.random() * 0.1, 0.16 * (1 - i * 0.09));
        at += 0.035 + Math.random() * 0.06;
    }
};

// Goblins at work. Each sound belongs to a frame of the job's animation (its
// index in the clip, src/assets/goblin-scout/sheet.json), so it lands on the
// blow, the page turn, the stroke of the quill.

/** The axe biting the log, and the split halves knocking apart. */
const axeHit: Recipe = (ctx, out, t) => {
    thump(ctx, out, t, 110, 0.6, 0.12);
    noiseBurst(ctx, out, t, { type: 'bandpass', freq: 700, q: 1.5, peak: 0.6, length: 0.09, attack: 0.001 });
    noiseBurst(ctx, out, t + 0.005, { type: 'highpass', freq: 3000, peak: 0.25, length: 0.03, attack: 0.001 });
};

const logsFall: Recipe = (ctx, out, t) => {
    noiseBurst(ctx, out, t, { type: 'bandpass', freq: 420, q: 3, peak: 0.35, length: 0.06 });
    noiseBurst(ctx, out, t + 0.09, { type: 'bandpass', freq: 520, q: 3, peak: 0.22, length: 0.05 });
};

const logDown: Recipe = (ctx, out, t) => {
    thump(ctx, out, t, 140, 0.35, 0.08);
    noiseBurst(ctx, out, t, { type: 'bandpass', freq: 500, q: 2, peak: 0.25, length: 0.05 });
};

/** The hammer on hot iron at the anvil: a clang that rings a little. */
const anvilStrike: Recipe = (ctx, out, t) => {
    const pitch = 1050 + Math.random() * 120;
    ping(ctx, out, t, pitch, 0.55, 0.3);
    ping(ctx, out, t, pitch * 1.48, 0.35, 0.12);
    noiseBurst(ctx, out, t, { type: 'highpass', freq: 2500, peak: 0.4, length: 0.04, attack: 0.001 });
};

/**
 * The welding arc: a harsh electric buzz (the mains hum, clipped hard so it
 * rasps) that sputters as the arc catches and drops, with dense, sharp
 * crackle over it.
 */
const weldArc: Recipe = (ctx, out, t) => {
    const length = 0.62;
    const end = t + length;
    // The buzz: two square waves a hair apart, driven into a hard clip.
    const buzz = ctx.createGain();
    for (const [freq, detune] of [[100, 0], [200, 7]] as const) {
        const osc = ctx.createOscillator();
        osc.type = 'square';
        osc.frequency.value = freq;
        osc.detune.value = detune;
        osc.connect(buzz);
        osc.start(t);
        osc.stop(end + 0.02);
    }
    const clip = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) {
        const x = (i / (curve.length - 1)) * 2 - 1;
        curve[i] = Math.tanh(x * 9);
    }
    clip.curve = curve;
    // Keep the rasp in the middle: no boom, no whistle.
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1400;
    band.Q.value = 0.6;
    // The sputter: the arc's level jumping about every few milliseconds.
    const sputter = ctx.createGain();
    sputter.gain.setValueAtTime(0.0001, t);
    sputter.gain.exponentialRampToValueAtTime(0.26, t + 0.015);
    for (let at = 0.02; at < length - 0.06; at += 0.012 + Math.random() * 0.025) {
        sputter.gain.setValueAtTime(Math.random() < 0.15 ? 0.05 : 0.13 + Math.random() * 0.16, t + at);
    }
    sputter.gain.setValueAtTime(0.16, end - 0.05);
    sputter.gain.exponentialRampToValueAtTime(0.0001, end);
    buzz.connect(clip);
    clip.connect(band);
    band.connect(sputter);
    sputter.connect(out);
    // The crackle: many short, sharp bursts, some loud.
    for (let at = 0; at < length - 0.02; at += 0.006 + Math.random() * 0.018) {
        noiseBurst(ctx, out, t + at, {
            type: 'highpass',
            freq: 2500 + Math.random() * 3000,
            peak: 0.06 + 0.3 * Math.random() ** 2,
            length: 0.004 + Math.random() * 0.012,
            attack: 0.001,
        });
    }
};

/** A stroke of the quill on paper. */
const quillScratch: Recipe = (ctx, out, t) => {
    noiseBurst(ctx, out, t, { type: 'bandpass', freq: 4200 + Math.random() * 800, q: 4, peak: 0.18, length: 0.14, attack: 0.03 });
};

/** The quill dipped in the ink pot: a tiny glassy tink. */
const inkDip: Recipe = (ctx, out, t) => {
    ping(ctx, out, t, 3300, 0.12, 0.08);
};

/**
 * A page turned: the paper lifting (a soft rush that brightens as it goes
 * over), crinkling on the way, then a quiet flap as it settles.
 */
const pageTurn: Recipe = (ctx, out, t) => {
    const length = 0.32;
    const source = ctx.createBufferSource();
    source.buffer = noise(ctx);
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 0.9;
    band.frequency.setValueAtTime(1300, t);
    band.frequency.exponentialRampToValueAtTime(3800, t + length * 0.6);
    band.frequency.exponentialRampToValueAtTime(2200, t + length);
    const level = ctx.createGain();
    level.gain.setValueAtTime(0.0001, t);
    level.gain.exponentialRampToValueAtTime(0.17, t + 0.06);
    // The crinkle: the level flickering quickly as the sheet bends.
    for (let at = 0.07; at < length - 0.05; at += 0.008 + Math.random() * 0.014) {
        level.gain.setValueAtTime(0.08 + Math.random() * 0.22, t + at);
    }
    level.gain.setValueAtTime(0.14, t + length - 0.05);
    level.gain.exponentialRampToValueAtTime(0.0001, t + length);
    source.connect(band);
    band.connect(level);
    level.connect(out);
    source.start(t, Math.random() * 1.5, length + 0.05);
    // The flap: the page landing.
    noiseBurst(ctx, out, t + length - 0.03, { type: 'lowpass', freq: 900, peak: 0.18, length: 0.05, attack: 0.002 });
};

/** Pondering: a low, closed-mouth "hmm". */
const hmm: Recipe = (ctx, out, t) => {
    voice(ctx, out, t, {
        pitch: [150, 135],
        formants: [[260, 4, 1], [900, 8, 0.15]],
        length: 0.45,
        peak: 1.1,
    });
};

/** The idea arriving: a little lightbulb "bing". */
const idea: Recipe = (ctx, out, t) => {
    ping(ctx, out, t, 1568, 0.35, 0.12);
    ping(ctx, out, t + 0.07, 2093, 0.4, 0.1);
};

/** For each job, the sound on each frame that makes one. */
const workCues: Record<GoblinWorkClipId, Record<number, Recipe>> = {
    chop: { 3: axeHit, 5: logsFall, 9: logDown },
    anvil: { 2: anvilStrike },
    weld: { 0: weldArc },
    write: { 0: quillScratch, 1: quillScratch, 2: quillScratch, 4: quillScratch, 5: quillScratch, 6: quillScratch, 7: inkDip },
    read: { 3: pageTurn, 7: pageTurn, 14: pageTurn, 18: pageTurn },
    think: { 0: hmm, 5: idea },
};

export const workLabels: Record<GoblinWorkClipId, string> = {
    chop: 'Chopping wood',
    anvil: 'At the anvil',
    weld: 'Welding',
    write: 'Writing',
    read: 'Reading',
    think: 'Thinking',
};

/** The first frame of a job that makes a sound: where a sound file of the user's plays, once a round. */
export function firstCueFrame(job: string): number | null {
    const cues = (workCues as Record<string, Record<number, Recipe>>)[job];
    if (!cues) {
        return null;
    }
    const frames = Object.keys(cues).map(Number);
    return frames.length ? Math.min(...frames) : null;
}

/** The sound for this frame of a goblin's animation, if it makes one. */
export function workCue(clipId: string, frameIndex: number): Recipe | null {
    return (workCues as Record<string, Record<number, Recipe>>)[clipId]?.[frameIndex] ?? null;
}

/** One time through a job's animation, its sounds where its frames fall. */
export function workRound(job: GoblinWorkClipId): Recipe {
    return (ctx, out, t) => {
        let at = 0;
        for (const [index, frame] of goblinSheet.clips[job].frames.entries()) {
            workCues[job][index]?.(ctx, out, t + at / 1000);
            at += frame.duration;
        }
    };
}
