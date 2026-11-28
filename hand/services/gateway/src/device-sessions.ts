import type { WebSocket } from "ws";
import type { FaceUpdate, GatewayToDeviceEvent } from "@hand/protocol";
import { BinaryType, packAudioOut, hashTurnId, PCM_SAMPLE_RATE } from "@hand/protocol";
import { recordLatency } from "./latency.js";
import { bubbleBeep, synthesize, voiceEnabled } from "./voice.js";

/** 100 ms of 16 kHz mono PCM per AUDIO_OUT frame. */
const SPEECH_FRAME_BYTES = (PCM_SAMPLE_RATE / 10) * 2;
/** Stay at most this far ahead of real time, so a barge-in has little to throw away. */
const SPEECH_LEAD_MS = 3000;

/** One sentence (or the rest of a reply) on its way to the speaker. */
interface SpeechJob {
  text: string;
  turnId?: string;
  /** Distinct per job, so the puck treats each as its own reply for captions. */
  hash: number;
  chunks: Buffer[];
  done: boolean;
  ctrl: AbortController;
  wake?: () => void;
}

interface SpeechState {
  queue: SpeechJob[];
  current?: SpeechJob;
  running: boolean;
  seq: number;
  /** Recently queued text, to say a reply once when it arrives twice. */
  recent: Map<string, number>;
  /** The face to settle on once the queue has been spoken (idle or attention). */
  afterFace?: GatewayToDeviceEvent;
}

export interface LiveDevice {
  deviceId: string;
  personId: string;
  personName: string;
  ws: WebSocket;
  sessionToken: string;
  connectedAt: number;
  activeTurnId?: string;
  /** "pcm16" when the device plays and records raw PCM (the ESP32 puck). */
  audio?: "pcm16";
  /** True between listen_start and listen_end. */
  listening?: boolean;
  /** The open listen was started by the wake word, not the button. */
  wakeListen?: boolean;
  /** Mic audio for the open turn. */
  audioIn?: Buffer[];
  audioInBytes?: number;
  speech?: SpeechState;
  /** End of speech on the open voice turn, for the first-audio latency. */
  turnClock?: { turnId: string; endOfSpeechAt: number; firstAudioAt?: number };
  /** Triple-tap system-audio visualiser; Mac desktop pushes bands while this is on. */
  viz?: boolean;
}

/**
 * Speech for short stock phrases ("Checking the wiki.", "Noted.") is cached by text, so
 * the first words of most turns play without waiting on synthesis. The spec allows
 * caching TTS output by text for 24 hours; nothing the person said is kept.
 */
const SPEECH_CACHE_MAX_CHARS = 60;
const SPEECH_CACHE_MS = 24 * 3600_000;
const speechCache = new Map<string, { at: number; chunks: Buffer[] }>();

export async function warmSpeech(texts: string[]): Promise<number> {
  if (!voiceEnabled()) return 0;
  let n = 0;
  for (const text of texts) {
    if (text.length > SPEECH_CACHE_MAX_CHARS || speechCache.has(text)) continue;
    try {
      const chunks: Buffer[] = [];
      for await (const c of synthesize(text, new AbortController().signal)) chunks.push(c);
      speechCache.set(text, { at: Date.now(), chunks });
      n++;
    } catch (err) {
      console.warn(`[gateway] could not warm speech for «${text}»`, err instanceof Error ? err.message : err);
    }
  }
  return n;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export class DeviceSessionHub {
  private byDevice = new Map<string, LiveDevice>();
  private byPerson = new Map<string, string>(); // person → device

  add(session: LiveDevice): void {
    const prev = this.byDevice.get(session.deviceId);
    if (prev && prev.ws !== session.ws) {
      try {
        prev.ws.close(4000, "replaced");
      } catch {
        /* ignore */
      }
    }
    this.byDevice.set(session.deviceId, session);
    this.byPerson.set(session.personId, session.deviceId);
  }

  /**
   * Drop a session. Pass the socket that closed: a replaced socket closes after its
   * replacement is registered, and must not take the new session down with it.
   */
  remove(deviceId: string, ws?: WebSocket): void {
    const s = this.byDevice.get(deviceId);
    if (!s) return;
    if (ws && s.ws !== ws) return;
    this.cancelSpeech(deviceId);
    s.viz = false;
    this.byDevice.delete(deviceId);
    if (this.byPerson.get(s.personId) === deviceId) this.byPerson.delete(s.personId);
  }

  get(deviceId: string): LiveDevice | undefined {
    return this.byDevice.get(deviceId);
  }

  getByPerson(personId: string): LiveDevice | undefined {
    const did = this.byPerson.get(personId);
    return did ? this.byDevice.get(did) : undefined;
  }

  list(): LiveDevice[] {
    return [...this.byDevice.values()];
  }

  sendJson(deviceId: string, event: GatewayToDeviceEvent): boolean {
    const s = this.byDevice.get(deviceId);
    if (!s || s.ws.readyState !== s.ws.OPEN) return false;
    // A device with a speaker gets each caption as its audio starts, so the words
    // on screen follow the voice sentence by sentence.
    if (event.type === "say" && s.audio && voiceEnabled()) {
      this.speak(s, event.text, event.turn_id);
      return true;
    }
    // The agent finishes writing before the puck finishes speaking. A settling face
    // waits for the voice, so the mouth does not stop mid-reply.
    if (event.type === "face" && s.audio && s.speech?.running && (event.face.state === "idle" || event.face.state === "attention")) {
      s.speech.afterFace = event;
      return true;
    }
    s.ws.send(JSON.stringify(event));
    return true;
  }

  /** Stop the reply in progress and drop anything queued behind it. */
  cancelSpeech(deviceId: string): void {
    const sp = this.byDevice.get(deviceId)?.speech;
    if (!sp) return;
    for (const job of sp.queue) job.ctrl.abort();
    sp.queue.length = 0;
    sp.afterFace = undefined;
    sp.current?.ctrl.abort();
    sp.current?.wake?.();
  }

  /** Whether speech is queued or playing. */
  speaking(deviceId: string): boolean {
    const sp = this.byDevice.get(deviceId)?.speech;
    return Boolean(sp && (sp.running || sp.queue.length));
  }

  private speak(s: LiveDevice, text: string, turnId?: string): void {
    if (!text.trim()) return;
    const sp: SpeechState = (s.speech ??= { queue: [], running: false, seq: 0, recent: new Map() });
    // The same reply can arrive from the agent push and from the HTTP result. Say it once.
    const key = `${turnId ?? ""}|${text}`;
    const now = Date.now();
    for (const [k, at] of sp.recent) if (now - at > 60_000) sp.recent.delete(k);
    if (sp.recent.has(key)) return;
    sp.recent.set(key, now);

    const job: SpeechJob = {
      text,
      turnId,
      hash: hashTurnId(`${turnId ?? "say"}:${++sp.seq}`),
      chunks: [],
      done: false,
      ctrl: new AbortController(),
    };
    // Start synthesis now, not when the job reaches the front: the next sentence is
    // ready by the time the one before it finishes.
    void this.fetchSpeech(job);
    sp.queue.push(job);
    if (!sp.running) void this.runSpeech(s, sp);
  }

  private async fetchSpeech(job: SpeechJob): Promise<void> {
    const cached = speechCache.get(job.text);
    if (cached && Date.now() - cached.at < SPEECH_CACHE_MS) {
      job.chunks.push(...cached.chunks);
      job.done = true;
      job.wake?.();
      return;
    }
    const keep = job.text.length <= SPEECH_CACHE_MAX_CHARS;
    try {
      for await (const chunk of synthesize(job.text, job.ctrl.signal)) {
        job.chunks.push(chunk);
        job.wake?.();
      }
      if (keep && !job.ctrl.signal.aborted) {
        if (speechCache.size > 300) speechCache.delete(speechCache.keys().next().value!);
        speechCache.set(job.text, { at: Date.now(), chunks: [...job.chunks] });
      }
    } catch (err) {
      if (!job.ctrl.signal.aborted) console.warn("[gateway] speech failed", err);
    } finally {
      job.done = true;
      job.wake?.();
    }
  }

  private async runSpeech(s: LiveDevice, sp: SpeechState): Promise<void> {
    sp.running = true;
    try {
      for (let job = sp.queue.shift(); job; job = sp.queue.shift()) {
        sp.current = job;
        if (job.ctrl.signal.aborted) continue;
        if (s.ws.readyState === s.ws.OPEN) {
          s.ws.send(JSON.stringify({ type: "say", text: job.text, turn_id: job.turnId }));
        }
        const t0 = Date.now();
        let sentBytes = 0;
        let pending: Buffer = Buffer.alloc(0);
        const send = (pcm: Buffer): void => {
          if (s.ws.readyState !== s.ws.OPEN) return;
          s.ws.send(packAudioOut({ turnIdHash: job.hash, visemes: new Uint8Array(0), opus: pcm, pcm16: true }));
          if (sentBytes === 0) this.noteFirstAudio(s, job);
          sentBytes += pcm.length;
        };
        let read = 0;
        while (!job.ctrl.signal.aborted) {
          if (read < job.chunks.length) {
            const chunk = job.chunks[read++]!;
            pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
            while (pending.length >= SPEECH_FRAME_BYTES && !job.ctrl.signal.aborted) {
              send(pending.subarray(0, SPEECH_FRAME_BYTES));
              pending = pending.subarray(SPEECH_FRAME_BYTES);
              const aheadMs = (sentBytes / 2 / PCM_SAMPLE_RATE) * 1000 - (Date.now() - t0);
              if (aheadMs > SPEECH_LEAD_MS) await sleep(aheadMs - SPEECH_LEAD_MS);
            }
            continue;
          }
          if (job.done) break;
          await new Promise<void>((r) => (job.wake = r));
          job.wake = undefined;
        }
        if (!job.ctrl.signal.aborted && pending.length) send(pending);
        console.log(
          `[gateway] spoke ${(sentBytes / 2 / PCM_SAMPLE_RATE).toFixed(1)}s to ${s.deviceId}${job.ctrl.signal.aborted ? " (cut off)" : ""}`,
        );
        // Let this sentence nearly finish playing before the next one's caption replaces
        // it. The small overlap covers the network, so the voice does not pause.
        const leftMs = (sentBytes / 2 / PCM_SAMPLE_RATE) * 1000 - (Date.now() - t0) - 150;
        if (!job.ctrl.signal.aborted && sp.queue.length && leftMs > 0) await sleep(leftMs);
      }
    } finally {
      sp.current = undefined;
      sp.running = false;
      const settle = sp.afterFace;
      sp.afterFace = undefined;
      if (settle && s.ws.readyState === s.ws.OPEN) s.ws.send(JSON.stringify(settle));
    }
  }

  private noteFirstAudio(s: LiveDevice, job: SpeechJob): void {
    const clock = s.turnClock;
    if (!clock || clock.firstAudioAt || clock.turnId !== job.turnId) return;
    clock.firstAudioAt = Date.now();
    const ms = clock.firstAudioAt - clock.endOfSpeechAt;
    recordLatency(ms);
    console.log(`[gateway] turn ${job.turnId?.slice(0, 8)} first audio ${ms} ms after end of speech`);
  }

  sendFace(personId: string, face: FaceUpdate): boolean {
    const s = this.getByPerson(personId);
    if (!s) return false;
    return this.sendJson(s.deviceId, { type: "face", face });
  }

  sendAudioOut(
    deviceId: string,
    turnId: string,
    visemes: Uint8Array,
    opus: Uint8Array,
  ): boolean {
    const s = this.byDevice.get(deviceId);
    if (!s || s.ws.readyState !== s.ws.OPEN) return false;
    const frame = packAudioOut({
      turnIdHash: hashTurnId(turnId),
      visemes,
      opus,
    });
    s.ws.send(frame);
    return true;
  }

  /** Short bubble chirp on a PCM device (connect greeting). */
  playBubble(deviceId: string): boolean {
    const s = this.byDevice.get(deviceId);
    if (!s?.audio || s.ws.readyState !== s.ws.OPEN) return false;
    const pcm = bubbleBeep();
    s.ws.send(
      packAudioOut({
        turnIdHash: hashTurnId(`bubble:${Date.now()}`),
        visemes: new Uint8Array(0),
        opus: pcm,
        pcm16: true,
      }),
    );
    return true;
  }

  pingAll(): void {
    for (const s of this.byDevice.values()) {
      if (s.ws.readyState === s.ws.OPEN) {
        s.ws.send(Buffer.from([BinaryType.PING]));
      }
    }
  }
}
