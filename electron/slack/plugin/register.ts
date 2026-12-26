/**
 * The Slack poller: a Claude Code plugin the app runs in a hidden `claude`
 * process (SlackPoller.ts). On a timer it searches Slack through the user's
 * own claude.ai connector and hands what it finds to the app. No model takes
 * part: nothing here starts a turn.
 *
 * Two promises, kept here and checked by scripts/slack-leak-test.mjs:
 * - it only ever calls the three reading tools in `slackTools`;
 * - no message leaves this file before redact.ts has been over it.
 */
import { parseSearch, parseThread, parseUserId, type ParsedMessage } from './parse.js';
import { couldBeAnswer, redact, redactLabel } from './redact.js';

type SlackTool = 'slack_search_public_and_private' | 'slack_read_thread' | 'slack_read_user_profile';

/** The parts of Claude Code's plugin interface used here. */
type Engine = {
    mcp: { call: (server: string, tool: string, args: Record<string, unknown>) => Promise<{
        content: Array<{ text?: string }>;
        isError: boolean;
    }> };
    fs: { read: (path: string) => Promise<string> };
    clock: { now: () => Promise<number>; after: (ms: number, fn: () => void) => unknown };
    http: { fetch: (url: string, init: Record<string, unknown>) => Promise<{ ok: boolean; status: number; text: string }> };
};
type On = (event: string, hook: ($: Engine, e: unknown, next: (e: unknown) => unknown) => unknown) => void;

type Config = { url: string; token: string; server: string; pollMs: number };
type Work = { after: number; safeNames: string[] };
/** What the app gets (Cases.ts: SlackMessage). */
type Clean = {
    channel: string; channelName: string; root: string; ts: string; link: string;
    from: string; mine: boolean; kind: 'dm' | 'mention' | 'thread' | 'context';
    text: string; withheld: string | null; hidden: number;
};

const maxPages = 10;
/** A message this close (seconds) to a withheld one, in the same conversation, may be its other half. */
const neighbourSeconds = 10 * 60;

/** Trouble in a word the app knows; never Slack's own text, which could quote a message. */
class Trouble extends Error {
    constructor(readonly code: 'not-connected' | 'slack-error' | 'rate-limited' | 'unreadable' | 'app') {
        super(code);
    }
}

export const register = (on: On) => {
    on('session.start', async ($, e, next) => {
        const config = JSON.parse(await $.fs.read('config.json')) as Config;
        start($, config);
        return next(e);
    });
};

function start($: Engine, config: Config) {
    let me: string | null = null;
    let connectTries = 0;
    /** When messages were withheld, by conversation. */
    const withheldAt = new Map<string, number[]>();

    const app = async <T>(name: string, args: Record<string, unknown>): Promise<T> => {
        const answer = await $.http.fetch(config.url, {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: `Bearer ${config.token}` },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
        });
        const result = (JSON.parse(answer.text) as { result?: { isError?: boolean; content?: Array<{ text?: string }> } }).result;
        if (!answer.ok || !result || result.isError) {
            throw new Trouble('app');
        }
        return JSON.parse(result.content?.[0]?.text ?? 'null') as T;
    };

    const slack = async (tool: SlackTool, args: Record<string, unknown>): Promise<string> => {
        let result;
        try {
            result = await $.mcp.call(config.server, tool, args);
        } catch (error) {
            throw new Trouble(/no connected MCP tool/i.test(String(error)) ? 'not-connected' : 'slack-error');
        }
        const text = result.content.map((block) => block.text ?? '').join('\n');
        if (result.isError) {
            throw new Trouble(/rate.?limit|too many requests/i.test(text) ? 'rate-limited' : 'slack-error');
        }
        return text;
    };

    /** Every result since `after`, oldest first; `until` is how far it got if there were too many. */
    const search = async (after: number, query: Record<string, unknown>) => {
        const messages: ParsedMessage[] = [];
        let cursor: string | null = null;
        for (let page = 0; page < maxPages; page += 1) {
            const found = parseSearch(await slack('slack_search_public_and_private', {
                keywords: [], natural_language_query: '', content_types: 'messages', include_context: false,
                sort: 'timestamp', sort_dir: 'asc', response_format: 'detailed', limit: 20, after: String(after),
                ...query, ...(cursor ? { cursor } : {}),
            }));
            if (found.messages.length < found.listed) {
                // Slack changed its layout: say so rather than quietly miss messages.
                throw new Trouble('unreadable');
            }
            messages.push(...found.messages);
            cursor = found.cursor;
            if (!cursor) {
                return { messages, until: null };
            }
        }
        return { messages, until: Number(messages.at(-1)?.ts ?? after) };
    };

    /** Make messages safe. After this, the originals are never used again. */
    const clean = (found: Array<{ message: ParsedMessage; kind: Clean['kind'] }>, safeNames: string[]): Clean[] => {
        const conversation = (message: { channel: string; root: string; kind: Clean['kind'] }) => (
            message.kind === 'dm' ? message.channel : `${message.channel}:${message.root}`
        );
        const cleaned = found.map(({ message, kind }): Clean => {
            const checked = redact(message.text, safeNames);
            return {
                channel: message.channel,
                channelName: redactLabel(message.channelName),
                root: message.root,
                ts: message.ts,
                link: message.link,
                from: redactLabel(message.fromName) || 'Someone',
                mine: message.from === me,
                kind,
                text: checked.text.replace(new RegExp(`<@${me}(?:\\|[^>]*)?>`, 'g'), '@you'),
                withheld: checked.withheld ? checked.reason : null,
                hidden: checked.hidden,
            };
        });
        for (const message of cleaned) {
            if (message.withheld) {
                const id = conversation(message);
                withheldAt.set(id, [...new Set([...withheldAt.get(id) ?? [], Number(message.ts)])].slice(-50));
            }
        }
        for (const message of cleaned) {
            const near = withheldAt.get(conversation(message))
                ?.some((at) => Math.abs(at - Number(message.ts)) <= neighbourSeconds);
            if (near && !message.withheld && couldBeAnswer(message.text)) {
                message.text = '';
                message.withheld = 'something right beside a withheld message';
            }
        }
        return cleaned;
    };

    const poll = async () => {
        const work = await app<Work>('next', {});
        me ??= parseUserId(await slack('slack_read_user_profile', {}));
        if (!me) {
            throw new Trouble('unreadable');
        }
        const [dms, mentions, threads] = await Promise.all([
            search(work.after, { filters: 'is:dm', channel_types: 'im,mpim' }),
            search(work.after, { keywords: [`<@${me}>`] }),
            search(work.after, { filters: `is:thread with:<@${me}>`, channel_types: 'public_channel,private_channel' }),
        ]);
        const found = new Map<string, { message: ParsedMessage; kind: Clean['kind'] }>();
        const add = (messages: ParsedMessage[], kind: Clean['kind']) => {
            for (const message of messages) {
                const key = `${message.channel}:${message.ts}`;
                if (!found.has(key)) {
                    found.set(key, { message, kind });
                }
            }
        };
        add(dms.messages, 'dm');
        // Search is loose: only a real @ counts.
        add(mentions.messages.filter((message) => message.text.includes(`<@${me}`)), 'mention');
        add(threads.messages.filter((message) => message.root !== message.ts), 'thread');
        const stops = [dms.until, mentions.until, threads.until].filter((at): at is number => at !== null);
        const { threads: wanted } = await app<{ threads: Array<{ channel: string; root: string }> }>('report', {
            messages: clean([...found.values()], work.safeNames),
            // Where the next catch-up starts from, when this one couldn't fetch it all.
            until: stops.length ? Math.min(...stops) : null,
        });
        for (const { channel, root } of wanted.slice(0, 10)) {
            const raw = await slack('slack_read_thread', { channel_id: channel, message_ts: root, limit: 100 });
            const messages = parseThread(raw, channel, root).map((message) => ({ message, kind: 'context' as const }));
            await app('context', { channel, root, messages: clean(messages, work.safeNames) });
        }
    };

    const loop = async () => {
        let wait = config.pollMs;
        try {
            await poll();
            connectTries = 0;
        } catch (error) {
            const code = error instanceof Trouble ? error.code : 'slack-error';
            if (code === 'not-connected' && connectTries < 12) {
                // Connectors take a few seconds to come up.
                connectTries += 1;
                wait = 3000;
            } else {
                wait = code === 'rate-limited' ? config.pollMs * 5 : config.pollMs;
                await app('trouble', { code }).catch(() => undefined);
            }
        }
        $.clock.after(wait, () => void loop());
    };
    $.clock.after(1000, () => void loop());
}
