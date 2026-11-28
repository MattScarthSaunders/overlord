import { cursorDashboard } from '../usage/UsageLimits.js';
import type { UsageRecord } from './ClaudeUsage.js';
import { cursorModelRates, noTokens, tokenCost } from './Pricing.js';

/** Where reading Cursor's usage got to, kept between runs. */
export type CursorScanState = {
    /** The newest event counted (ms); counting began here. */
    lastAt: number;
    /** Kept from an earlier version; unused. */
    seenAtLast?: string[];
    /** When counting started: nothing older counts. */
    since?: number;
    /** Ids of the events counted lately. */
    recent?: string[];
};

export const emptyCursorScan = (since: number): CursorScanState => ({ lastAt: since, since, recent: [] });

/**
 * Cursor's dashboard can list a request a few minutes after it happened, so
 * each read looks back this far past the newest event counted; ids keep
 * anything from being counted twice.
 */
const overlapMs = 60 * 60_000;
const recentIds = 1000;
const pageSize = 100;
const maxPages = 20;

type CursorEvent = {
    usageEventId?: string;
    timestamp?: string | number;
    model?: string;
    kind?: string;
    tokenUsage?: {
        inputTokens?: number;
        outputTokens?: number;
        cacheWriteTokens?: number;
        cacheReadTokens?: number;
        totalCents?: number;
    };
};

/**
 * Cursor's token usage, from its dashboard's usage events (the editor and the
 * CLI alike; Cursor keeps no token counts on disk). Each event has its tokens
 * and, usually, what they cost; where it doesn't, they're priced by model.
 *
 * Throws with a short reason the user can act on when it can't be read.
 */
export async function readCursorUsage(state: CursorScanState): Promise<UsageRecord[]> {
    const now = Date.now();
    const since = state.since ?? state.lastAt;
    state.since = since;
    const recent = new Set(state.recent ?? []);
    const events: CursorEvent[] = [];
    for (let page = 1; page <= maxPages; page += 1) {
        const response = await cursorDashboard('GetFilteredUsageEvents', {
            startDate: String(Math.max(since, state.lastAt - overlapMs)),
            endDate: String(now),
            page,
            pageSize,
        });
        if (!response) {
            throw new Error('Log in with the Cursor CLI (cursor-agent login) to count Cursor');
        }
        if (response.status === 401 || response.status === 403) {
            throw new Error('Cursor CLI login refused: run cursor-agent login');
        }
        if (!response.ok) {
            throw new Error(`Cursor's usage couldn't be read (${response.status})`);
        }
        const body = await response.json() as Record<string, unknown> | null;
        if (!body || typeof body !== 'object') {
            throw new Error('Cursor\'s usage came back in a form this app doesn\'t understand');
        }
        // Cursor leaves empty lists out: no list is no usage.
        const listed = body.usageEventsDisplay ?? body.usageEvents ?? body.events ?? [];
        if (!Array.isArray(listed)) {
            throw new Error('Cursor\'s usage came back in a form this app doesn\'t understand');
        }
        const batch = listed as CursorEvent[];
        events.push(...batch);
        if (batch.length < pageSize) {
            break;
        }
    }
    const records: UsageRecord[] = [];
    const order = [...(state.recent ?? [])];
    for (const event of events) {
        const at = Number(event.timestamp);
        const usage = event.tokenUsage;
        if (!Number.isFinite(at) || at < since || !usage) {
            continue;
        }
        const key = `${at}|${eventKey(event)}`;
        if (recent.has(key)) {
            continue;
        }
        recent.add(key);
        order.push(key);
        state.lastAt = Math.max(state.lastAt, at);
        const tokens = noTokens();
        tokens.input = usage.inputTokens ?? 0;
        tokens.output = usage.outputTokens ?? 0;
        tokens.cacheWrite5m = usage.cacheWriteTokens ?? 0;
        tokens.cacheRead = usage.cacheReadTokens ?? 0;
        const model = event.model ?? 'unknown';
        // Cursor's own figure when it gives one (it knows its models' prices).
        const dollars = typeof usage.totalCents === 'number' && usage.totalCents > 0
            ? usage.totalCents / 100
            : tokenCost(tokens, cursorModelRates(model));
        records.push({ at, model, tokens, dollars, unknownModel: false });
    }
    state.recent = order.slice(-recentIds);
    delete state.seenAtLast;
    return records;
}

function eventKey(event: CursorEvent): string {
    if (event.usageEventId) {
        return event.usageEventId;
    }
    const usage = event.tokenUsage ?? {};
    return [event.model, event.kind, usage.inputTokens, usage.outputTokens, usage.cacheReadTokens, usage.cacheWriteTokens]
        .join('|');
}
