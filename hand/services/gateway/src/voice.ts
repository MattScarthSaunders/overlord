import { PCM_SAMPLE_RATE } from "@hand/protocol";
import { config } from "./config.js";

/**
 * Speech for devices that stream raw PCM (the ESP32 puck).
 * The browser simulator types its turns and speaks with speechSynthesis, so none of this runs for it.
 */

const OPENAI = "https://api.openai.com/v1";

/** Names the recogniser would otherwise mishear. */
const ASR_PROMPT =
  "Igor, Eegor, UBIO, A3, Skyscanner, Booking.com, Hotel Universe, Kiwi, mandate, pipeline, workflow.";

export function voiceEnabled(): boolean {
  return Boolean(config.openaiApiKey);
}

function wav(pcm: Buffer, rate: number): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/** Peak absolute sample, 0..32767. */
export function pcmPeak(pcm: Buffer): number {
  let peak = 0;
  for (let i = 0; i + 1 < pcm.length; i += 2) {
    const v = Math.abs(pcm.readInt16LE(i));
    if (v > peak) peak = v;
  }
  return peak;
}

/**
 * Short low→high bubble chirp for the connect greeting.
 * Padded to ~360 ms so the puck's speaker prebuffer starts without waiting.
 */
export function bubbleBeep(): Buffer {
  const rate = PCM_SAMPLE_RATE;
  const chirpMs = 70;
  const totalMs = 360;
  const n = Math.floor((rate * totalMs) / 1000);
  const chirpN = Math.floor((rate * chirpMs) / 1000);
  const out = Buffer.alloc(n * 2);
  for (let i = 0; i < chirpN; i++) {
    const t = i / rate;
    const p = chirpN > 1 ? i / (chirpN - 1) : 0;
    const freq = 520 + 680 * p;
    const env = Math.sin(Math.PI * p);
    const sample = Math.sin(2 * Math.PI * freq * t) * env * 0.3 * 32767;
    out.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(sample))), i * 2);
  }
  return out;
}

/** Mono 16-bit PCM at 16 kHz in, transcript out. Empty string when nothing was said. */
export async function transcribe(pcm: Buffer): Promise<string> {
  // Under a third of a second, or near silence, is a tap rather than speech.
  if (pcm.length < PCM_SAMPLE_RATE * 2 * 0.3) return "";
  if (pcmPeak(pcm) < 400) return "";

  const form = new FormData();
  const wavBytes = new Uint8Array(wav(pcm, PCM_SAMPLE_RATE));
  form.append("file", new Blob([wavBytes], { type: "audio/wav" }), "turn.wav");
  form.append("model", config.asrModel);
  form.append("prompt", ASR_PROMPT);
  form.append("response_format", "json");

  const res = await fetch(`${OPENAI}/audio/transcriptions`, {
    method: "POST",
    headers: { authorization: `Bearer ${config.openaiApiKey}` },
    body: form,
  });
  if (!res.ok) {
    throw new Error(`transcription ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  const json = (await res.json()) as { text?: string };
  const text = (json.text ?? "").trim();
  // Near-silence often makes the model parrot the bias prompt; treat that as nothing said.
  const heard = text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
  const prompt = ASR_PROMPT.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const promptTail = "ubioa3skyscannerbookingcomhoteluniversekiwimandatepipelineworkflow";
  if (!heard) return "";
  if (heard === prompt) return "";
  if (heard.length > 24 && prompt.startsWith(heard)) return "";
  if (heard.includes(promptTail)) return "";
  return text;
}

/**
 * Streaming 24 kHz → 16 kHz (2:3) for OpenAI's PCM output.
 * Windowed-sinc low-pass at 7 kHz, 24 taps per output sample, state carried across chunks.
 */
class Resample24to16 {
  private static readonly HALF = 12;
  private static readonly CUTOFF = 7000 / 24000;
  private hist: number[] = [];
  /** Position of the next output sample, in input samples from hist[0]. */
  private pos = 0;
  private odd: Buffer | null = null;

  private static kernel(x: number): number {
    const c = Resample24to16.CUTOFF;
    const sinc = x === 0 ? 2 * c : Math.sin(2 * Math.PI * c * x) / (Math.PI * x);
    const w = 0.5 + 0.5 * Math.cos((Math.PI * x) / Resample24to16.HALF);
    return sinc * w;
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
    for (let i = 0; i < data.length; i += 2) this.hist.push(data.readInt16LE(i));

    const half = Resample24to16.HALF;
    const out: number[] = [];
    while (this.pos + half < this.hist.length) {
      const center = Math.floor(this.pos);
      const frac = this.pos - center;
      let acc = 0;
      for (let k = -half + 1; k <= half; k++) {
        const idx = center + k;
        if (idx < 0) continue;
        acc += this.hist[idx]! * Resample24to16.kernel(k - frac);
      }
      out.push(acc);
      this.pos += 1.5;
    }

    // Keep only the history the next output still needs.
    const drop = Math.max(0, Math.floor(this.pos) - half);
    if (drop > 0) {
      this.hist = this.hist.slice(drop);
      this.pos -= drop;
    }

    const buf = Buffer.alloc(out.length * 2);
    for (let i = 0; i < out.length; i++) {
      const v = Math.max(-32768, Math.min(32767, Math.round(out[i]!)));
      buf.writeInt16LE(v, i * 2);
    }
    return buf;
  }
}

/** Text as it should be voiced: no markdown, and names spelled the way they're said. Captions keep the original. */
function spoken(text: string): string {
  return text
    .replace(/[*_`#]+/g, "")
    .replace(/\bubio\b/gi, "you-bee-oh")
    .replace(/\bigor\b/gi, "ee-gore");
}

/** Yields 16 kHz mono PCM as OpenAI streams it. Abort the signal to stop mid-reply. */
export async function* synthesize(text: string, signal: AbortSignal): AsyncGenerator<Buffer> {
  const res = await fetch(`${OPENAI}/audio/speech`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${config.openaiApiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: config.ttsModel,
      voice: config.ttsVoice,
      speed: config.ttsSpeed,
      input: spoken(text),
      instructions: config.ttsInstructions,
      response_format: "pcm",
    }),
    signal,
  });
  if (!res.ok || !res.body) {
    throw new Error(`speech ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  const rs = new Resample24to16();
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    if (signal.aborted) return;
    const out = rs.push(Buffer.from(chunk));
    if (out.length) yield out;
  }
}
