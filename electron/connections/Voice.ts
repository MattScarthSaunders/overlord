/**
 * Speech for connected devices: what they hear (speech to text) and what they
 * say (text to speech), both through OpenAI. Audio is raw PCM: signed 16-bit
 * little-endian, mono, 16 kHz, in both directions.
 *
 * Ported from the old Igor gateway (hand/services/gateway/src/voice.ts).
 */

const OPENAI = 'https://api.openai.com/v1';
export const PCM_RATE = 16000;

const asrModel = 'gpt-4o-mini-transcribe';
const ttsModel = 'gpt-4o-mini-tts';
const ttsVoice = 'fable';
const ttsSpeed = 1.15;
const ttsInstructions = 'You are the Overlord: a pompous, theatrical goblin king who is secretly '
    + 'delighted to help. Speak with relish and a little grandeur, briskly, never sing-song.';
/** Words the recogniser would otherwise mishear. */
const asrPrompt = 'Overlord, goblins, workspace, thread, Claude, Cursor.';

function wav(pcm: Buffer, rate: number): Buffer {
    const header = Buffer.alloc(44);
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + pcm.length, 4);
    header.write('WAVE', 8);
    header.write('fmt ', 12);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(rate, 24);
    header.writeUInt32LE(rate * 2, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write('data', 36);
    header.writeUInt32LE(pcm.length, 40);
    return Buffer.concat([header, pcm]);
}

/** Peak absolute sample, 0..32767. */
function pcmPeak(pcm: Buffer): number {
    let peak = 0;
    for (let i = 0; i + 1 < pcm.length; i += 2) {
        const v = Math.abs(pcm.readInt16LE(i));
        if (v > peak) {
            peak = v;
        }
    }
    return peak;
}

/** What was said, or "" for a tap or near silence. */
export async function transcribe(pcm: Buffer, apiKey: string): Promise<string> {
    if (pcm.length < PCM_RATE * 2 * 0.3 || pcmPeak(pcm) < 400) {
        return '';
    }
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(wav(pcm, PCM_RATE))], { type: 'audio/wav' }), 'turn.wav');
    form.append('model', asrModel);
    form.append('prompt', asrPrompt);
    form.append('response_format', 'json');
    const res = await fetch(`${OPENAI}/audio/transcriptions`, {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}` },
        body: form,
    });
    if (!res.ok) {
        throw new Error(`transcription ${res.status}: ${(await res.text()).slice(0, 200)}`);
    }
    const text = (((await res.json()) as { text?: string }).text ?? '').trim();
    // Near silence often makes the model parrot the bias prompt back.
    const squash = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (!squash(text) || squash(asrPrompt).startsWith(squash(text))) {
        return '';
    }
    return text;
}

/** Yields 16 kHz PCM as OpenAI streams it. Abort the signal to stop mid-sentence. */
export async function* synthesize(text: string, apiKey: string, signal: AbortSignal): AsyncGenerator<Buffer> {
    const res = await fetch(`${OPENAI}/audio/speech`, {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
            model: ttsModel,
            voice: ttsVoice,
            speed: ttsSpeed,
            input: spoken(text),
            instructions: ttsInstructions,
            response_format: 'pcm',
        }),
        signal,
    });
    if (!res.ok || !res.body) {
        throw new Error(`speech ${res.status}: ${(await res.text()).slice(0, 200)}`);
    }
    const resample = new Resample24to16();
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        if (signal.aborted) {
            return;
        }
        const out = resample.push(Buffer.from(chunk));
        if (out.length) {
            yield out;
        }
    }
}

/** Text as it should be voiced: no markdown or links. */
export function spoken(text: string): string {
    return text
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/https?:\/\/\S+/g, 'the link')
        .replace(/[*_`#>]+/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Streaming 24 kHz → 16 kHz (2:3) for OpenAI's PCM output: windowed-sinc
 * low-pass at 7 kHz, 24 taps per output sample, state carried across chunks.
 */
class Resample24to16 {
    private static readonly half = 12;
    private static readonly cutoff = 7000 / 24000;
    private hist: number[] = [];
    private pos = 0;
    private odd: Buffer | null = null;

    private static kernel(x: number): number {
        const c = Resample24to16.cutoff;
        const sinc = x === 0 ? 2 * c : Math.sin(2 * Math.PI * c * x) / (Math.PI * x);
        return sinc * (0.5 + 0.5 * Math.cos((Math.PI * x) / Resample24to16.half));
    }

    push(chunk: Buffer): Buffer {
        let data = chunk;
        if (this.odd) {
            data = Buffer.concat([this.odd, chunk]);
            this.odd = null;
        }
        if (data.length & 1) {
            this.odd = data.subarray(data.length - 1);
            data = data.subarray(0, data.length - 1);
        }
        for (let i = 0; i < data.length; i += 2) {
            this.hist.push(data.readInt16LE(i));
        }
        const half = Resample24to16.half;
        const out: number[] = [];
        while (this.pos + half < this.hist.length) {
            const center = Math.floor(this.pos);
            const frac = this.pos - center;
            let acc = 0;
            for (let k = -half + 1; k <= half; k++) {
                const idx = center + k;
                if (idx >= 0) {
                    acc += this.hist[idx]! * Resample24to16.kernel(k - frac);
                }
            }
            out.push(acc);
            this.pos += 1.5;
        }
        const drop = Math.max(0, Math.floor(this.pos) - half);
        if (drop > 0) {
            this.hist = this.hist.slice(drop);
            this.pos -= drop;
        }
        const buf = Buffer.alloc(out.length * 2);
        for (let i = 0; i < out.length; i++) {
            buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(out[i]!))), i * 2);
        }
        return buf;
    }
}
