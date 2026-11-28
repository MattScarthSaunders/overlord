import type { ThreadActivity } from './types.js';

/**
 * How every adapter turns "what the transcript ends with" plus "is anything
 * running this thread" into a thread's activity, so Claude and Cursor threads
 * follow the same rules.
 */

const hourMs = 60 * 60 * 1000;
export const sleepAfterMs = 2 * hourMs;
export const deadAfterMs = 24 * hourMs;

// With nothing running the thread, a transcript that ends mid-turn (a tool call
// or result, or a question with no reply) only counts as working this long;
// after that the agent was interrupted (killed, crashed, closed) and it's idle.
export const unattendedWorkMs = 15 * 60 * 1000;

/** The last thing in a transcript that says where the turn is. */
export type TranscriptTail = {
    kind: 'user' | 'assistant' | 'turn_ended' | 'unknown';
    /** Assistant mid-turn: calling a tool, waiting on one, or still streaming. */
    working?: boolean;
};

/**
 * Whether an agent process is running the thread:
 * - 'busy' / 'idle': running, and it says whether it's mid-turn or at its prompt
 * - 'running': running, but it doesn't say which
 * - null: nothing is running it (or we can't tell)
 */
export type LiveState = 'busy' | 'idle' | 'running' | null;

export function ageActivity(ageMs: number): ThreadActivity {
    if (ageMs >= deadAfterMs) {
        return 'dead';
    }
    if (ageMs >= sleepAfterMs) {
        return 'sleeping';
    }
    return 'idle';
}

/**
 * @param lastMessageAt when the transcript's last message was written. Use the
 *   message's own timestamp where there is one: some agents keep appending
 *   bookkeeping to the file, so its mtime isn't the last message.
 */
export function classifyActivity(
    tail: TranscriptTail,
    live: LiveState,
    lastMessageAt: number | null,
    now = Date.now(),
): ThreadActivity {
    if (live === 'busy') {
        return tail.kind === 'user' ? 'thinking' : 'active';
    }
    if (live === 'idle') {
        // Open at its prompt, perhaps in a terminal the app left running.
        return 'idle';
    }
    const age = lastMessageAt ? now - lastMessageAt : deadAfterMs;
    // A running agent can sit on one tool call for a long time; with nothing
    // running, a mid-turn transcript soon means it was cut off.
    const trustMidTurn = live === 'running' || age < unattendedWorkMs;
    if (trustMidTurn && tail.kind === 'assistant' && tail.working) {
        return 'active';
    }
    if (trustMidTurn && tail.kind === 'user') {
        return 'thinking';
    }
    return ageActivity(age);
}

/** True when knowing whether a process is running would change the answer. */
export function livenessMatters(tail: TranscriptTail, lastMessageAt: number | null, now = Date.now()): boolean {
    const midTurn = (tail.kind === 'assistant' && tail.working) || tail.kind === 'user';
    return midTurn && (!lastMessageAt || now - lastMessageAt >= unattendedWorkMs);
}
