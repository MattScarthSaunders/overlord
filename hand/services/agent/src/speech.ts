/**
 * Turning a streamed reply into speakable pieces. The first sentence goes out as
 * soon as it ends, so the voice starts while the model is still writing; the rest
 * goes in larger pieces, because each piece is its own speech request.
 */
export class SentenceChunker {
  private buf = "";
  private sent = 0;

  constructor(private readonly emit: (text: string) => void) {}

  push(delta: string): void {
    this.buf += delta;
    for (;;) {
      const cut = this.boundary();
      if (cut < 0) return;
      const piece = this.buf.slice(0, cut).trim();
      this.buf = this.buf.slice(cut);
      if (piece) {
        this.sent++;
        this.emit(piece);
      }
    }
  }

  flush(): void {
    const piece = this.buf.trim();
    this.buf = "";
    if (piece) {
      this.sent++;
      this.emit(piece);
    }
  }

  get pieces(): number {
    return this.sent;
  }

  /** Index just past a sentence end worth cutting at, or -1. */
  private boundary(): number {
    const min = this.sent === 0 ? 8 : 160;
    const re = /[.!?…](?=["')\]]?\s)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(this.buf))) {
      const end = m.index + 1;
      if (end < min) continue;
      // "e.g." and "Dr." are not ends; a lone capital before the dot is an initial.
      const before = this.buf.slice(Math.max(0, end - 5), end).toLowerCase();
      if (/\b(e\.g|i\.e|etc|dr|mr|mrs|ms|vs|approx|no)\.$/.test(before) || /\b[a-z]\.$/i.test(before.slice(-3))) continue;
      return end;
    }
    return -1;
  }
}

const FILLERS: [RegExp, string[]][] = [
  [/^wiki\./, ["Let me look that up.", "Checking the wiki.", "One sec, having a look."]],
  [/^a3\./, ["Checking A3.", "Having a look at A3.", "One sec, pulling that from A3."]],
  [/^calendar\./, ["Checking your calendar.", "Let me look at your diary."]],
  [/^slack\.message_me$/, ["Sending that over."]],
  [/^slack\./, ["Having a look at Slack.", "Checking Slack."]],
  [/^hotel\./, ["Looking at hotels.", "Checking Hotel Universe."]],
  [/^hand\.brief$/, ["Right, pulling it together.", "One sec, rounding it all up."]],
  [/^hand\.my_tasks$/, ["Checking your log."]],
  [/^hand\.find_tools$/, ["One sec."]],
];
/** Everything Hexi says from a fixed script, for the gateway to synthesise ahead of time. */
export function stockPhrases(): string[] {
  return [...new Set([...FILLERS.flatMap(([, p]) => p), "One sec.", "Give me a moment.", "It's go time.", ...STILL_WAITING])];
}

export const STILL_WAITING = [
  "Still waiting on A3. It's taking its time.",
  "The wiki's being slow. Bear with me.",
  "Hotel Universe is taking a moment.",
  "Still on it.",
];

/** Quick tools need no filler; it would only delay the answer. */
const QUICK = /^hand\.(remember|forget|set_preferences|my_mandate)$/;
let turn = 0;

/** A few words to say while the first tool runs, or null when it is quick. */
export function fillerFor(tools: string[]): string | null {
  const first = tools.find((t) => !QUICK.test(t));
  if (!first) return null;
  const options = FILLERS.find(([re]) => re.test(first))?.[1] ?? ["One sec.", "Give me a moment."];
  return options[turn++ % options.length]!;
}
