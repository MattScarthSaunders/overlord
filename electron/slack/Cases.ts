import type { SlackCase, SlackCaseState, SlackLinkCheck, SlackMessage, SlackTriage, SlackVerdict } from '../Api.js';
import { couldBeAnswer, redact } from './plugin/redact.js';

/** What the poller sends: a message already made safe, with where it's from. */
export type IncomingMessage = Omit<SlackMessage, 'seenAt'> & {
    channel: string;
    channelName: string;
    root: string;
    kind: 'dm' | 'mention' | 'thread' | 'context';
};

export type CasesFile = {
    cases: SlackCase[];
    /** Every message handled, by `channel:ts` → when it was first seen (ms). */
    seen: Record<string, number>;
    /** Slack links the user says were missed. */
    missed: Array<{ link: string; at: number }>;
};

const minute = 60 * 1000;
const hour = 60 * minute;
const day = 24 * hour;

/** Wait for a conversation to go quiet this long before judging it… */
export const quietMs = 90 * 1000;
/** …but no longer than this in a busy one. */
export const maxWaitMs = 10 * minute;
/** A conversation that keeps going is looked at again ever less often. */
const againAfterMs = [0, 10 * minute, 30 * minute, hour];
/** A DM after this long a silence is a new subject. */
const dmGapMs = 4 * hour;
const keepMessages = 40;
const keepCasesMs = 30 * day;
const keepSeenMs = 10 * day;
const maxFailures = 3;
/** After this many rounds of finding keys, the whole conversation is held back. */
const maxExposures = 3;
export const spottedReason = 'the model spotted what looks like a key or password';

/**
 * Slack messages grouped into cases: one per Slack thread, or per stretch of
 * a DM, so an active conversation is looked into once, not once per message.
 * Pure bookkeeping: SlackWatch.ts saves it and does the triage.
 */
export class Cases {

    constructor(private readonly file: CasesFile) {}

    static empty(): CasesFile {
        return { cases: [], seen: {}, missed: [] };
    }

    get data(): CasesFile {
        return this.file;
    }

    /**
     * Take in a poll's messages. Returns the threads whose earlier messages
     * are wanted, and the messages that were new.
     */
    ingest(messages: IncomingMessage[], now: number, safeNames: readonly string[] = []) {
        const wanted = new Map<string, { channel: string; root: string }>();
        const fresh: IncomingMessage[] = [];
        for (const raw of [...messages].sort((a, b) => Number(a.ts) - Number(b.ts))) {
            const message = checkAgain(raw, safeNames);
            const key = `${message.channel}:${message.ts}`;
            if (this.file.seen[key] !== undefined) {
                this.withholdLater(message);
                continue;
            }
            this.file.seen[key] = now;
            fresh.push(message);
            const found = this.caseFor(message);
            if (!found && message.mine) {
                // Only someone else's message opens a case.
                continue;
            }
            const target = found ?? this.open(message, now);
            this.addMessage(target, message, now);
            if (!found && message.root !== message.ts) {
                wanted.set(target.id, { channel: message.channel, root: message.root });
            }
        }
        return { wanted: [...wanted.values()], fresh };
    }

    /** What was said in a thread before the watcher came to it. */
    addContext(channel: string, root: string, messages: IncomingMessage[], now: number, safeNames: readonly string[] = []) {
        const target = this.file.cases.find((entry) => entry.channel === channel && entry.root === root);
        if (!target) {
            return;
        }
        for (const raw of messages) {
            const message = checkAgain(raw, safeNames);
            if (target.messages.some((entry) => entry.ts === message.ts)) {
                this.withholdLater(message);
                continue;
            }
            this.file.seen[`${channel}:${message.ts}`] ??= now;
            target.messages.push(stored(message, now));
        }
        trim(target);
    }

    /** Cases ready to be judged, the longest waiting first. */
    due(now: number): SlackCase[] {
        return this.file.cases
            .filter((entry) => {
                if (entry.waitingSince === null || entry.failures >= maxFailures || !readable(entry)) {
                    return false;
                }
                const settled = now - entry.updatedAt >= quietMs || now - entry.waitingSince >= maxWaitMs;
                const gap = againAfterMs[Math.min(entry.triageCount, againAfterMs.length - 1)]!;
                const rested = !entry.triage || now - entry.triage.at >= gap;
                return settled && rested && now >= entry.retryAt;
            })
            .sort((a, b) => a.waitingSince! - b.waitingSince!);
    }

    judged(id: string, triage: SlackTriage, judgedFrom: number) {
        const entry = this.get(id);
        if (!entry) {
            return;
        }
        entry.triage = triage;
        entry.triageCount += 1;
        entry.failures = 0;
        // Something new came in meanwhile: it's still waiting.
        entry.waitingSince = entry.updatedAt > judgedFrom ? entry.updatedAt : null;
        // The user's opinion was of the last judgement, not this one.
        if (entry.verdict && entry.verdict.on !== triage.at) {
            entry.verdict = null;
        }
    }

    /**
     * The model says these messages hold a key the filter missed. Their text is
     * wiped, here and wherever else it was said, along with any earlier
     * judgement (which might quote it); then the case is judged again without them.
     */
    exposed(id: string, stamps: string[], now: number) {
        const entry = this.get(id);
        if (!entry) {
            return;
        }
        const times = (entry.exposed?.times ?? 0) + 1;
        const flagged = entry.messages.filter((message) => stamps.includes(message.ts));
        const texts = new Set(flagged.map((message) => message.text.trim()).filter(Boolean));
        const near = (message: SlackMessage) => couldBeAnswer(message.text)
            && flagged.some((each) => Math.abs(Number(each.ts) - Number(message.ts)) <= 600);
        for (const each of this.file.cases) {
            for (const message of each.messages) {
                const here = each === entry && (times >= maxExposures || flagged.includes(message) || near(message));
                if (!message.withheld && message.text && (here || texts.has(message.text.trim()))) {
                    message.text = '';
                    message.withheld = spottedReason;
                    if (each !== entry) {
                        each.triage = null;
                        each.waitingSince ??= now;
                    }
                }
            }
        }
        entry.exposed = {
            at: now,
            links: [...new Set([...entry.exposed?.links ?? [], ...flagged.map((message) => message.link || entry.link).filter(Boolean)])],
            times,
            dealtWith: false,
        };
        entry.triage = null;
        entry.verdict = null;
        entry.waitingSince ??= now;
    }

    dealtWith(id: string) {
        const entry = this.get(id);
        if (entry?.exposed) {
            entry.exposed.dealtWith = true;
        }
    }

    failed(id: string, now: number) {
        const entry = this.get(id);
        if (entry) {
            entry.failures += 1;
            entry.retryAt = now + entry.failures * 2 * minute;
        }
    }

    setVerdict(id: string, call: SlackVerdict['call'] | null) {
        const entry = this.get(id);
        if (entry?.triage) {
            entry.verdict = call ? { call, on: entry.triage.at } : null;
        }
    }

    /** Did it see the message this Slack link points to? A miss is remembered. */
    checkLink(link: string, now: number): SlackLinkCheck {
        const parts = /^https:\/\/[\w.-]+\.slack\.com\/archives\/(\w+)\/p(\d{10})(\d{6})(?:\?|$)/.exec(link.trim());
        if (!parts) {
            throw new Error('That isn\'t a link to a Slack message. In Slack: More actions → Copy link.');
        }
        const [, channel, seconds, rest] = parts;
        const ts = `${seconds}.${rest}`;
        const entry = this.file.cases.find((each) => each.channel === channel && each.messages.some((message) => message.ts === ts));
        const result = entry ? 'case' : this.file.seen[`${channel}:${ts}`] !== undefined ? 'seen' : 'missed';
        if (result === 'missed') {
            const bare = link.trim().split('?')[0]!;
            this.file.missed = [...this.file.missed.filter((each) => each.link !== bare), { link: bare, at: now }].slice(-100);
        }
        return { result, caseId: entry?.id ?? null };
    }

    get(id: string): SlackCase | undefined {
        return this.file.cases.find((entry) => entry.id === id);
    }

    prune(now: number) {
        this.file.cases = this.file.cases.filter((entry) => now - entry.updatedAt < keepCasesMs);
        for (const [key, at] of Object.entries(this.file.seen)) {
            if (now - at > keepSeenMs) {
                delete this.file.seen[key];
            }
        }
    }

    private caseFor(message: IncomingMessage): SlackCase | undefined {
        const sameThread = this.file.cases.find((entry) => entry.channel === message.channel && entry.root === message.root);
        if (sameThread || message.kind !== 'dm' || message.root !== message.ts) {
            return sameThread;
        }
        const at = Number(message.ts) * 1000;
        return this.file.cases.find((entry) => (
            entry.kind === 'dm' && entry.channel === message.channel
            && entry.messages.some((each) => Math.abs(at - Number(each.ts) * 1000) < dmGapMs)
        ));
    }

    private open(message: IncomingMessage, now: number): SlackCase {
        const entry: SlackCase = {
            id: `${message.channel}-${message.ts}`,
            channel: message.channel,
            channelName: message.channelName,
            root: message.root,
            kind: message.kind === 'context' ? 'thread' : message.kind,
            link: message.link,
            messages: [],
            openedAt: now,
            updatedAt: now,
            waitingSince: null,
            triage: null,
            triageCount: 0,
            failures: 0,
            retryAt: 0,
            verdict: null,
        };
        this.file.cases.push(entry);
        return entry;
    }

    private addMessage(entry: SlackCase, message: IncomingMessage, now: number) {
        entry.messages.push(stored(message, now));
        trim(entry);
        entry.updatedAt = now;
        if (!message.mine) {
            entry.waitingSince ??= now;
            entry.failures = 0;
        }
        if (message.kind === 'mention' && entry.kind === 'thread') {
            entry.kind = 'mention';
        }
    }

    /** A message kept earlier now looks unsafe (beside one that was withheld): drop its text. */
    private withholdLater(message: IncomingMessage) {
        if (!message.withheld) {
            return;
        }
        for (const entry of this.file.cases) {
            const kept = entry.channel === message.channel && entry.messages.find((each) => each.ts === message.ts);
            if (kept) {
                kept.text = '';
                kept.withheld = message.withheld;
            }
        }
    }

}

/** Something someone else said that can be read; without that there's nothing to judge. */
function readable(entry: SlackCase): boolean {
    return entry.messages.some((message) => !message.mine && !message.withheld && message.text);
}

/** Where a case stands, from what's known of it. */
export function caseState(entry: SlackCase, threshold: number): SlackCaseState {
    if (entry.triage) {
        if (entry.triage.sameAs) {
            return 'same-as';
        }
        if (entry.triage.score < threshold) {
            return 'not-started';
        }
        return entry.triage.workspace ? 'would-start' : 'would-ask';
    }
    if (!readable(entry)) {
        return 'withheld';
    }
    return entry.failures >= maxFailures ? 'failed' : 'waiting';
}

/** The filter once more, in the app: nothing is taken on trust from another process. */
function checkAgain(message: IncomingMessage, safeNames: readonly string[]): IncomingMessage {
    if (message.withheld) {
        return { ...message, text: '' };
    }
    const checked = redact(message.text, safeNames);
    return {
        ...message,
        text: checked.text,
        withheld: checked.withheld ? checked.reason : null,
        hidden: message.hidden + checked.hidden,
    };
}

function stored(message: IncomingMessage, now: number): SlackMessage {
    const { ts, link, from, mine, text, withheld, hidden } = message;
    return { ts, link, from, mine, text: text.slice(0, 4000), withheld, hidden, seenAt: now };
}

/** Oldest first; the opening message and the latest are what matter. */
function trim(entry: SlackCase) {
    entry.messages.sort((a, b) => Number(a.ts) - Number(b.ts));
    if (entry.messages.length > keepMessages) {
        entry.messages = [entry.messages[0]!, ...entry.messages.slice(-(keepMessages - 1))];
    }
}
