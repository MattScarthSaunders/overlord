import { PCM_RATE, synthesize } from './Voice.js';

/** 100 ms of 16 kHz mono PCM per audio frame. */
const frameBytes = (PCM_RATE / 10) * 2;
/** Stay at most this far ahead of real time, so a cancel has little to throw away. */
const leadMs = 3000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Job = {
    text: string;
    chunks: Buffer[];
    done: boolean;
    ctrl: AbortController;
    wake?: () => void;
};

/**
 * One device's voice. Sentences are queued as the overlord writes them and
 * synthesised ahead, then sent as paced audio frames, each preceded by its
 * caption. `onIdle` runs once everything queued has been said.
 */
export class Speaker {
    private queue: Job[] = [];
    private current: Job | null = null;
    private running = false;
    /** Text written but not yet a whole sentence. */
    private partial = '';
    private seq = 0;

    constructor(
        private readonly apiKey: () => string | null,
        private readonly send: {
            caption: (text: string) => void;
            audio: (pcm: Buffer, sentence: number) => void;
        },
        private readonly onIdle: () => void,
    ) {}

    get speaking(): boolean {
        return this.running || this.queue.length > 0;
    }

    /** More of the reply: speak each sentence as soon as it's complete. */
    write(text: string) {
        this.partial += text;
        const sentences = this.partial.match(/[^.!?\n]+[.!?]+["')\]]*\s+|[^\n]+\n+/g);
        if (!sentences) {
            return;
        }
        const whole = sentences.join('');
        this.partial = this.partial.slice(whole.length);
        for (const sentence of sentences) {
            this.say(sentence);
        }
    }

    /** The reply is over: say what's left. */
    flush() {
        const rest = this.partial;
        this.partial = '';
        this.say(rest);
        if (!this.speaking) {
            this.onIdle();
        }
    }

    say(text: string) {
        const line = text.trim();
        if (!line) {
            return;
        }
        const key = this.apiKey();
        if (!key) {
            // No voice: the caption alone.
            this.send.caption(line);
            return;
        }
        const job: Job = { text: line, chunks: [], done: false, ctrl: new AbortController() };
        void this.fetch(job, key);
        this.queue.push(job);
        if (!this.running) {
            void this.run();
        }
    }

    cancel() {
        this.partial = '';
        for (const job of this.queue) {
            job.ctrl.abort();
        }
        this.queue = [];
        this.current?.ctrl.abort();
        this.current?.wake?.();
    }

    private async fetch(job: Job, key: string) {
        try {
            for await (const chunk of synthesize(job.text, key, job.ctrl.signal)) {
                job.chunks.push(chunk);
                job.wake?.();
            }
        } catch (caught) {
            if (!job.ctrl.signal.aborted) {
                console.warn('[connections] speech failed:', caught instanceof Error ? caught.message : caught);
            }
        } finally {
            job.done = true;
            job.wake?.();
        }
    }

    private async run() {
        this.running = true;
        try {
            for (let job = this.queue.shift(); job; job = this.queue.shift()) {
                this.current = job;
                if (job.ctrl.signal.aborted) {
                    continue;
                }
                const sentence = ++this.seq;
                this.send.caption(job.text);
                const startedAt = Date.now();
                let sentBytes = 0;
                let pending = Buffer.alloc(0);
                let read = 0;
                while (!job.ctrl.signal.aborted) {
                    if (read < job.chunks.length) {
                        pending = Buffer.concat([pending, job.chunks[read++]!]);
                        while (pending.length >= frameBytes && !job.ctrl.signal.aborted) {
                            this.send.audio(pending.subarray(0, frameBytes), sentence);
                            sentBytes += frameBytes;
                            pending = pending.subarray(frameBytes);
                            const aheadMs = (sentBytes / 2 / PCM_RATE) * 1000 - (Date.now() - startedAt);
                            if (aheadMs > leadMs) {
                                await sleep(aheadMs - leadMs);
                            }
                        }
                        continue;
                    }
                    if (job.done) {
                        break;
                    }
                    await new Promise<void>((resolve) => {
                        job.wake = resolve;
                    });
                    job.wake = undefined;
                }
                if (!job.ctrl.signal.aborted && pending.length) {
                    this.send.audio(pending, sentence);
                    sentBytes += pending.length;
                }
                // Let it nearly finish before the next caption replaces it.
                const leftMs = (sentBytes / 2 / PCM_RATE) * 1000 - (Date.now() - startedAt) - 150;
                if (!job.ctrl.signal.aborted && leftMs > 0) {
                    await sleep(leftMs);
                }
            }
        } finally {
            this.current = null;
            this.running = false;
            this.onIdle();
        }
    }
}
