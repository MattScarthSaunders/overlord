import fs from 'node:fs';
import path from 'node:path';
import { claudeModelRates, fallbackRates, noTokens, tokenCost, type TokenCounts } from './Pricing.js';

/** Tokens one model call used, priced. */
export type UsageRecord = {
    at: number;
    model: string;
    tokens: TokenCounts;
    dollars: number;
    /** The model wasn't in the price table: priced at the fallback. */
    unknownModel: boolean;
};

/** Where reading got to in each transcript, kept between runs. */
export type ClaudeScanState = {
    /** Files seen before counting started are only read from where they were then. */
    initialised: boolean;
    files: Record<string, { offset: number; recent: string[] }>;
};

export const emptyClaudeScan = (): ClaudeScanState => ({ initialised: false, files: {} });

/** At most this much of one file per pass: a huge new transcript is read over a few. */
const maxReadBytes = 16 * 1024 * 1024;
/** Message ids remembered per file, to skip the repeats Claude Code writes. */
const recentIds = 64;

/**
 * Claude Code's token usage, from its transcripts
 * (`<config>/projects/<project>/<session>.jsonl`, and subagents' under
 * `<session>/subagents/`). Each assistant message records its usage; one
 * message is often written as several lines (one per content block), each
 * repeating the same usage, so they're counted once by message and request id.
 */
export function scanClaudeUsage(projectsRoot: string, state: ClaudeScanState, since: number): UsageRecord[] {
    const files = listTranscripts(projectsRoot);
    if (!state.initialised) {
        // Start counting from now: what's already there was before XP.
        state.files = {};
        for (const file of files) {
            state.files[file.path] = { offset: file.size, recent: [] };
        }
        state.initialised = true;
        return [];
    }
    const records: UsageRecord[] = [];
    const present = new Set<string>();
    for (const file of files) {
        present.add(file.path);
        let entry = state.files[file.path];
        if (!entry) {
            entry = { offset: 0, recent: [] };
            state.files[file.path] = entry;
        }
        if (file.size < entry.offset) {
            // Rewritten from the start: read it again (timestamps and ids keep old usage out).
            entry.offset = 0;
        }
        if (file.size === entry.offset) {
            continue;
        }
        const length = Math.min(file.size - entry.offset, maxReadBytes);
        const text = readRange(file.path, entry.offset, length);
        if (text === null) {
            continue;
        }
        // Only whole lines: a line still being written is read next time.
        const lastNewline = text.lastIndexOf('\n');
        if (lastNewline === -1) {
            if (length === maxReadBytes) {
                // One enormous line: skip it rather than stall here.
                entry.offset += length;
            }
            continue;
        }
        entry.offset += Buffer.byteLength(text.slice(0, lastNewline + 1));
        for (const line of text.slice(0, lastNewline).split('\n')) {
            const record = parseLine(line, entry.recent, since);
            if (record) {
                records.push(record);
            }
        }
    }
    for (const known of Object.keys(state.files)) {
        if (!present.has(known)) {
            delete state.files[known];
        }
    }
    return records;
}

type TranscriptLine = {
    type?: string;
    timestamp?: string;
    requestId?: string;
    message?: {
        id?: string;
        model?: string;
        usage?: {
            input_tokens?: number;
            output_tokens?: number;
            cache_creation_input_tokens?: number;
            cache_read_input_tokens?: number;
            cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number };
            speed?: string;
        };
    };
};

function parseLine(line: string, recent: string[], since: number): UsageRecord | null {
    // Cheap check before parsing: most lines are tool results and the like.
    if (!line.includes('"usage"') || !line.includes('"assistant"')) {
        return null;
    }
    let event: TranscriptLine;
    try {
        event = JSON.parse(line) as TranscriptLine;
    } catch {
        return null;
    }
    const message = event.message;
    const usage = message?.usage;
    if (event.type !== 'assistant' || !usage || !message?.model || message.model === '<synthetic>') {
        return null;
    }
    const at = Date.parse(event.timestamp ?? '');
    if (!Number.isFinite(at) || at < since) {
        return null;
    }
    const id = `${message.id ?? ''}:${event.requestId ?? ''}`;
    if (id !== ':') {
        if (recent.includes(id)) {
            return null;
        }
        recent.push(id);
        if (recent.length > recentIds) {
            recent.shift();
        }
    }
    const { dollars, unknownModel, tokens } = messageCost(message as PricedMessage);
    return { at, model: message.model, tokens, dollars, unknownModel };
}

type PricedMessage = { model: string; usage: NonNullable<NonNullable<TranscriptLine['message']>['usage']> };

/** What one assistant message cost at list price (fast mode counts double). */
export function messageCost(message: PricedMessage): { dollars: number; unknownModel: boolean; tokens: ReturnType<typeof noTokens> } {
    const usage = message.usage;
    const tokens = noTokens();
    tokens.input = usage.input_tokens ?? 0;
    tokens.output = usage.output_tokens ?? 0;
    tokens.cacheRead = usage.cache_read_input_tokens ?? 0;
    const split = usage.cache_creation;
    if (split && (split.ephemeral_5m_input_tokens !== undefined || split.ephemeral_1h_input_tokens !== undefined)) {
        tokens.cacheWrite5m = split.ephemeral_5m_input_tokens ?? 0;
        tokens.cacheWrite1h = split.ephemeral_1h_input_tokens ?? 0;
    } else {
        tokens.cacheWrite5m = usage.cache_creation_input_tokens ?? 0;
    }
    const known = claudeModelRates(message.model);
    // Fast mode is billed at twice the price.
    const dollars = tokenCost(tokens, known ?? fallbackRates, usage.speed === 'fast' ? 2 : 1);
    return { dollars, unknownModel: !known, tokens };
}

function listTranscripts(root: string): Array<{ path: string; size: number }> {
    const found: Array<{ path: string; size: number }> = [];
    const walk = (dir: string, depth: number) => {
        let entries: fs.Dirent[];
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
            return;
        }
        for (const entry of entries) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                // projects/<project>/<session>/subagents/*.jsonl at most.
                if (depth < 3) {
                    walk(full, depth + 1);
                }
            } else if (entry.name.endsWith('.jsonl')) {
                try {
                    found.push({ path: full, size: fs.statSync(full).size });
                } catch {
                    // Gone since the listing.
                }
            }
        }
    };
    walk(root, 0);
    return found;
}

function readRange(file: string, offset: number, length: number): string | null {
    let fd: number | null = null;
    try {
        fd = fs.openSync(file, 'r');
        const buffer = Buffer.alloc(length);
        const read = fs.readSync(fd, buffer, 0, length, offset);
        // Don't split a multi-byte character: drop a partial one at the end
        // (it ends a line that isn't complete yet anyway).
        return buffer.subarray(0, read).toString('utf8');
    } catch {
        return null;
    } finally {
        if (fd !== null) {
            fs.closeSync(fd);
        }
    }
}
