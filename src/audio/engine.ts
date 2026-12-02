/**
 * The one audio context every sound plays through, and the building blocks
 * the sounds are made of. Nothing here is a recording: each sound is made
 * from oscillators and noise as it plays.
 */

let context: AudioContext | null = null;
let whiteNoise: AudioBuffer | null = null;

export function audioContext(): AudioContext {
    context ??= new AudioContext();
    if (context.state === 'suspended') {
        void context.resume();
    }
    return context;
}

/** A gain at `volume` into the speakers, for one sound to play into. */
export function output(volume: number): GainNode {
    const ctx = audioContext();
    const gain = ctx.createGain();
    gain.gain.value = Math.min(1, Math.max(0, volume));
    gain.connect(ctx.destination);
    return gain;
}

/** Two seconds of white noise, shared by every sound that needs some. */
export function noise(ctx: BaseAudioContext): AudioBuffer {
    if (whiteNoise && whiteNoise.sampleRate === ctx.sampleRate) {
        return whiteNoise;
    }
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
    }
    whiteNoise = buffer;
    return buffer;
}

/** A gain node whose level rises fast to `peak` at `t` and dies away over `length`. */
export function envelope(ctx: BaseAudioContext, t: number, peak: number, length: number, attack = 0.004): GainNode {
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(length, attack + 0.005));
    return env;
}

/** A burst of noise through a filter: knocks, thuds, scratches, sizzles. */
export function noiseBurst(
    ctx: BaseAudioContext,
    out: AudioNode,
    t: number,
    options: { type: BiquadFilterType; freq: number; q?: number; peak: number; length: number; attack?: number },
) {
    const source = ctx.createBufferSource();
    source.buffer = noise(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = options.type;
    filter.frequency.value = options.freq;
    filter.Q.value = options.q ?? 1;
    const env = envelope(ctx, t, options.peak, options.length, options.attack);
    source.connect(filter);
    filter.connect(env);
    env.connect(out);
    const offset = Math.random() * 1.5;
    source.start(t, offset, options.length + 0.05);
}

/** A sine that drops in pitch as it fades: the body of a thump. */
export function thump(ctx: BaseAudioContext, out: AudioNode, t: number, freq: number, peak: number, length: number) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 1.6, t);
    osc.frequency.exponentialRampToValueAtTime(freq, t + length * 0.4);
    const env = envelope(ctx, t, peak, length);
    osc.connect(env);
    env.connect(out);
    osc.start(t);
    osc.stop(t + length + 0.02);
}

// A struck metal disc's overtones aren't whole multiples of its pitch: that's
// what makes it ring like metal rather than sing like a flute.
const metalPartials = [
    { ratio: 1, level: 1 },
    { ratio: 2.32, level: 0.55 },
    { ratio: 4.25, level: 0.3 },
    { ratio: 6.63, level: 0.15 },
];

/** One metallic strike at `freq`, dying away over `decay` seconds. */
export function ping(ctx: BaseAudioContext, out: AudioNode, t: number, freq: number, decay: number, level: number) {
    for (const partial of metalPartials) {
        const pitch = freq * partial.ratio;
        if (pitch > ctx.sampleRate / 2.2) {
            continue;
        }
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = pitch;
        // Higher overtones die faster.
        const fade = decay / partial.ratio ** 0.5;
        const env = envelope(ctx, t, level * partial.level, fade, 0.003);
        osc.connect(env);
        env.connect(out);
        osc.start(t);
        osc.stop(t + fade + 0.02);
    }
}

/**
 * A voice saying a vowel: a buzzy tone (the throat) through resonant filters
 * at the vowel's formants (the mouth). `pitch` is [start, end] in Hz.
 */
export function voice(
    ctx: BaseAudioContext,
    out: AudioNode,
    t: number,
    options: { pitch: [number, number]; formants: Array<[number, number, number]>; length: number; peak: number },
) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(options.pitch[0], t);
    osc.frequency.linearRampToValueAtTime(options.pitch[1], t + options.length);
    // A slow, slight drift, so it isn't a machine (a fast one bleats).
    const wobble = ctx.createOscillator();
    wobble.frequency.value = 3.2;
    const wobbleDepth = ctx.createGain();
    wobbleDepth.gain.value = options.pitch[0] * 0.006;
    wobble.connect(wobbleDepth);
    wobbleDepth.connect(osc.frequency);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(options.peak, t + 0.025);
    env.gain.setValueAtTime(options.peak, t + options.length * 0.6);
    env.gain.exponentialRampToValueAtTime(0.0001, t + options.length);
    for (const [freq, q, level] of options.formants) {
        const band = ctx.createBiquadFilter();
        band.type = 'bandpass';
        band.frequency.value = freq;
        band.Q.value = q;
        const gain = ctx.createGain();
        gain.gain.value = level;
        osc.connect(band);
        band.connect(gain);
        gain.connect(env);
    }
    env.connect(out);
    osc.start(t);
    wobble.start(t);
    osc.stop(t + options.length + 0.02);
    wobble.stop(t + options.length + 0.02);
}

/** A whole-number hash of a string, for giving each goblin its own voice. */
export function hashOf(text: string): number {
    let hash = 2166136261;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}
