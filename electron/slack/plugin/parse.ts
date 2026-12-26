/**
 * Reads the text Slack's connector answers with. Self-contained (no imports):
 * copied out as part of the poller plugin.
 */

export type ParsedMessage = {
    channel: string;
    channelName: string;
    from: string;
    fromName: string;
    ts: string;
    /** The thread it's in: its parent's ts, or its own when it isn't a reply. */
    root: string;
    /** Slack's link to it, without the query. */
    link: string;
    text: string;
};

export type SearchPage = {
    messages: ParsedMessage[];
    /** How many results the page has, by its headings, whether or not they could be read. */
    listed: number;
    cursor: string | null;
};

/** The connector wraps its text in JSON: { results | messages | result, pagination_info }. */
export function unwrap(raw: string): { body: string; paging: string } {
    try {
        const json = JSON.parse(raw) as Record<string, unknown>;
        const body = json.results ?? json.messages ?? json.result;
        if (typeof body === 'string') {
            return { body, paging: typeof json.pagination_info === 'string' ? json.pagination_info : '' };
        }
    } catch {
        // Plain text, then.
    }
    return { body: raw, paging: '' };
}

export function parseSearch(raw: string): SearchPage {
    const { body, paging } = unwrap(raw);
    const blocks = body.split(/^### (?=Result \d+ of \d+)/m).slice(1);
    const messages: ParsedMessage[] = [];
    for (const block of blocks) {
        const ts = field(block, /^Message_ts: *(\d+\.\d+)/m);
        const channel = field(block, /^Channel:.*\(ID: (\w+)\)/m);
        const from = field(block, /^From:.*\(ID: (\w+)\)/m);
        const textAt = block.search(/^Text:/m);
        if (!ts || !channel || !from || textAt === -1) {
            continue;
        }
        const permalink = field(block, /^Permalink: *\[[^\]]*\]\((https:\/\/[^)\s]+)\)/m) ?? '';
        messages.push({
            channel,
            channelName: field(block, /^Channel: *(.*?) *\(ID: /m) ?? '',
            from,
            fromName: name(field(block, /^From: *(.*?) *\(ID: /m)),
            ts,
            root: /[?&]thread_ts=(\d+\.\d+)/.exec(permalink)?.[1] ?? ts,
            link: permalink.split('?')[0]!,
            text: quoted(block.slice(textAt).split('\n').slice(1)),
        });
    }
    return {
        messages,
        listed: blocks.length,
        cursor: /cursor[^A-Za-z0-9]+([A-Za-z0-9+/=_-]{8,})/.exec(paging)?.[1] ?? null,
    };
}

/** A thread read whole: its parent, then its replies. */
export function parseThread(raw: string, channel: string, root: string): ParsedMessage[] {
    const { body } = unwrap(raw);
    const messages: ParsedMessage[] = [];
    let current: { from: string; fromName: string; ts: string; lines: string[] } | null = null;
    const finish = () => {
        if (current?.ts) {
            messages.push({
                channel, channelName: '', from: current.from, fromName: current.fromName,
                ts: current.ts, root, link: '', text: quoted(current.lines),
            });
        }
    };
    for (const line of body.split('\n')) {
        if (/^From: /.test(line)) {
            finish();
            current = {
                from: /\((?:ID: )?([UWB][A-Z0-9]+)\)\s*$/.exec(line)?.[1] ?? '',
                fromName: name(/^From: *(.*?) *(?:\((?:ID: )?\w+\))?\s*$/.exec(line)?.[1] ?? null),
                ts: '',
                lines: [],
            };
        } else if (current && /^Message TS: /i.test(line)) {
            current.ts = /(\d+\.\d+)/.exec(line)?.[1] ?? '';
        } else if (current && line.startsWith('>')) {
            current.lines.push(line);
        }
    }
    finish();
    return messages;
}

export function parseUserId(raw: string): string | null {
    return field(unwrap(raw).body, /^User ID: *(\w+)/m);
}

/** Message text comes quoted, a "> " before each line; anything else isn't the message. */
function quoted(lines: string[]): string {
    return lines.filter((line) => line.startsWith('>')).map((line) => line.replace(/^> ?/, '')).join('\n').trim();
}

/** "Sam Smith <sam@example.com>" → "Sam Smith". */
function name(value: string | null): string {
    return (value ?? '').replace(/<[^>]*>/g, '').trim();
}

function field(text: string, pattern: RegExp): string | null {
    return pattern.exec(text)?.[1]?.trim() ?? null;
}
