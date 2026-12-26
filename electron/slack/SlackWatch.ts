import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { SlackLinkCheck, SlackVerdict, SlackWatchSettings, SlackWatchState } from '../Api.js';
import type { McpRoute } from '../mcp/McpHttpServer.js';
import { Cases, caseState, type CasesFile, type IncomingMessage } from './Cases.js';
import { SlackPoller } from './SlackPoller.js';
import { readSecrets, readTriage, runTriage, triageInput, type Workspace } from './Triage.js';

const minute = 60 * 1000;
const hour = 60 * minute;
/** Look this far back over what's been covered: search can be slow to show a message. */
const overlapMs = 30 * minute;
/** The first look, and the longest catch-up. */
const firstLookMs = 24 * hour;
const longestCatchUpMs = 72 * hour;
/** No poll for this long means it isn't watching. */
const staleMs = 3.5 * minute;
const triagesPerDay = 150;

type Saved = SlackWatchSettings & {
    /** Slack is covered up to here (ms). */
    coveredTo: number | null;
    /** The last look had too much to fetch: carry on from exactly there. */
    behind: boolean;
    /** Judgements made on `day` (a daily limit). */
    day: string;
    triages: number;
    /** Seconds from a message being sent to being seen, lately. */
    delays: number[];
};

export type SlackWatchOptions = {
    /** Its own folder in the app's data. */
    dir: string;
    /** Where the app serves `route()`. */
    url: string;
    workspaces: () => Promise<Workspace[]>;
    env: () => Record<string, string>;
    emit: (state: SlackWatchState) => void;
    /** Tell the user a key got as far as the model (nothing of it is passed). */
    alert: () => void;
    /** For the leak test: a stand-in for Slack, polled faster. */
    test?: { server: string; args: string[]; pollMs: number; quiet: boolean; onTriage: (input: string) => void };
};

const troubles: Record<string, string> = {
    'not-connected': 'Claude Code isn\'t connected to Slack. Run /mcp in Claude Code and check the Slack connector.',
    'slack-error': 'Slack didn\'t answer properly. It will keep trying.',
    'rate-limited': 'Slack asked it to slow down, so it\'s waiting a few minutes.',
    'unreadable': 'Slack\'s answers have changed shape, so messages could be missed. The watcher needs updating.',
    'app': 'The poller couldn\'t reach the app.',
};

/**
 * Watches Slack for messages meant for the user and judges whether each
 * conversation needs work. Shadow mode only: it shows what it would do. There
 * is nothing here that starts a thread, posts to Slack or touches a workspace.
 * See docs/slack-watch.md.
 */
export class SlackWatch {

    private readonly token = randomBytes(24).toString('hex');
    private readonly poller: SlackPoller;
    private readonly saved: Saved;
    private readonly cases: Cases;
    private timer: ReturnType<typeof setInterval> | null = null;
    private emitTimer: ReturnType<typeof setTimeout> | null = null;
    private startedAt = 0;
    private lastPollAt: number | null = null;
    private pollBeganAt: number | null = null;
    private trouble: string | null = null;
    private restartAt = 0;
    private restarts = 0;
    private judging: { id: string; abort: AbortController } | null = null;
    private workspaces: Workspace[] = [];

    constructor(private readonly options: SlackWatchOptions) {
        this.saved = {
            enabled: false,
            threshold: 70,
            model: 'haiku',
            coveredTo: null,
            behind: false,
            day: '',
            triages: 0,
            delays: [],
            ...this.read<Partial<Saved>>('settings.json'),
        };
        this.cases = new Cases({ ...Cases.empty(), ...this.read<CasesFile>('cases.json') });
        this.poller = new SlackPoller(options.dir, () => this.pollerEnded(), options.test?.args);
    }

    /** Where the poller hands over what it finds; only it has the token. */
    route(): McpRoute {
        return {
            token: () => this.token,
            tools: [],
            call: (name, args) => this.fromPoller(name, args),
        };
    }

    start() {
        if (!this.saved.enabled || this.timer) {
            return;
        }
        this.startPoller();
        this.timer = setInterval(() => void this.tick(), this.options.test ? 500 : 10 * 1000);
        this.changed();
    }

    stop() {
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
        if (this.emitTimer) {
            clearTimeout(this.emitTimer);
            this.emitTimer = null;
        }
        this.judging?.abort.abort();
        this.poller.stop();
        this.lastPollAt = null;
        this.pollBeganAt = null;
        this.trouble = null;
    }

    configure(change: Partial<SlackWatchSettings>): SlackWatchState {
        const { enabled, threshold, model } = change;
        if (typeof threshold === 'number' && Number.isFinite(threshold)) {
            this.saved.threshold = Math.max(0, Math.min(100, Math.round(threshold)));
        }
        if (typeof model === 'string' && /^[\w.-]{1,60}$/.test(model)) {
            this.saved.model = model;
        }
        if (typeof enabled === 'boolean' && enabled !== this.saved.enabled) {
            this.saved.enabled = enabled;
            if (enabled) {
                this.start();
            } else {
                this.stop();
            }
        }
        this.saveSettings();
        this.changed();
        return this.state();
    }

    setVerdict(id: string, call: SlackVerdict['call'] | null): SlackWatchState {
        this.cases.setVerdict(id, call);
        this.saveCases();
        this.changed();
        return this.state();
    }

    dealtWith(id: string): SlackWatchState {
        this.cases.dealtWith(id);
        this.saveCases();
        this.changed();
        return this.state();
    }

    checkLink(link: string): SlackLinkCheck {
        const result = this.cases.checkLink(link, Date.now());
        this.saveCases();
        this.changed();
        return result;
    }

    state(): SlackWatchState {
        const { cases, missed } = this.cases.data;
        const { enabled, threshold, model, delays } = this.saved;
        const sorted = [...delays].sort((a, b) => a - b);
        const watching = this.lastPollAt !== null && Date.now() - this.lastPollAt < staleMs;
        return {
            settings: { enabled, threshold, model },
            health: !enabled ? 'off'
                : this.trouble ? 'trouble'
                : watching ? 'watching'
                : Date.now() - this.startedAt < minute ? 'starting' : 'trouble',
            detail: !enabled ? null
                : this.trouble ?? (watching || Date.now() - this.startedAt < minute ? null : 'It hasn\'t been able to check Slack. It will keep trying.'),
            lastPollAt: this.lastPollAt,
            cases: cases
                .map((entry) => ({ ...entry, state: caseState(entry, threshold), judging: this.judging?.id === entry.id }))
                .sort((a, b) => b.updatedAt - a.updatedAt),
            triagesToday: this.saved.day === today() ? this.saved.triages : 0,
            triagesPerDay,
            delay: sorted.length ? { typical: sorted[Math.floor(sorted.length / 2)]!, longest: sorted.at(-1)! } : null,
            missed: missed.length,
        };
    }

    private async fromPoller(name: string, args: Record<string, unknown>): Promise<unknown> {
        const now = Date.now();
        const safeNames = this.workspaces.map((workspace) => workspace.name);
        if (name === 'next') {
            this.workspaces = await this.options.workspaces().catch(() => this.workspaces);
            this.pollBeganAt = now;
            const from = this.saved.coveredTo === null
                ? now - firstLookMs
                : Math.max(now - longestCatchUpMs, this.saved.coveredTo - (this.saved.behind ? 0 : overlapMs));
            return { after: Math.floor(from / 1000), safeNames: this.workspaces.map((workspace) => workspace.name) };
        }
        if (name === 'report') {
            const { messages, until } = args as { messages: IncomingMessage[]; until: number | null };
            const { wanted, fresh } = this.cases.ingest(messages, now, safeNames);
            // How slow Slack's search is, from messages sent since the last look but one.
            const previous = this.lastPollAt;
            if (previous && now - previous < 2.5 * minute) {
                const delays = fresh
                    .filter((message) => Number(message.ts) * 1000 > this.startedAt)
                    .map((message) => Math.round(now / 1000 - Number(message.ts)));
                this.saved.delays = [...this.saved.delays, ...delays].slice(-100);
            }
            this.saved.behind = until !== null;
            this.saved.coveredTo = until !== null ? until * 1000 : this.pollBeganAt ?? now;
            this.lastPollAt = now;
            this.trouble = null;
            this.restarts = 0;
            this.cases.prune(now);
            this.saveSettings();
            this.saveCases();
            this.changed();
            return { threads: wanted };
        }
        if (name === 'context') {
            const { channel, root, messages } = args as { channel: string; root: string; messages: IncomingMessage[] };
            this.cases.addContext(channel, root, messages, now, safeNames);
            this.saveCases();
            this.changed();
            return {};
        }
        if (name === 'trouble') {
            this.trouble = troubles[String(args.code)] ?? troubles['slack-error']!;
            this.changed();
            return {};
        }
        throw new Error('Unknown call.');
    }

    private async tick() {
        const now = Date.now();
        if (!this.poller.running) {
            if (now >= this.restartAt) {
                this.startPoller();
            }
        } else if (now - Math.max(this.lastPollAt ?? 0, this.startedAt) > staleMs && !this.trouble) {
            // Stuck, or the computer was asleep: a fresh one catches up.
            this.startPoller();
            this.changed();
        }
        await this.judgeNext(now);
    }

    private async judgeNext(now: number) {
        if (this.judging) {
            return;
        }
        if (this.saved.day !== today()) {
            this.saved.day = today();
            this.saved.triages = 0;
        }
        if (this.saved.triages >= triagesPerDay) {
            return;
        }
        const entry = this.cases.due(this.options.test?.quiet ? now + 10 * minute : now)[0];
        if (!entry) {
            return;
        }
        const abort = new AbortController();
        this.judging = { id: entry.id, abort };
        this.saved.triages += 1;
        this.saveSettings();
        this.changed();
        const open = this.cases.data.cases
            .filter((each) => each.id !== entry.id && each.triage && !each.triage.sameAs && now - each.updatedAt < longestCatchUpMs)
            .slice(-20);
        const judgedFrom = entry.updatedAt;
        const sent = entry.messages.map((message) => message.ts);
        const heldBack = new Set(entry.messages.filter((message) => message.withheld).map((message) => message.ts));
        try {
            const input = triageInput(entry, open, this.workspaces);
            this.options.test?.onTriage(input);
            const answer = await runTriage(input, {
                model: this.saved.model,
                cwd: this.options.dir,
                env: this.options.env(),
                signal: abort.signal,
            });
            // One already held back was never shown to it, so it can't have given anything away.
            const secrets = readSecrets(answer, sent).filter((ts) => !heldBack.has(ts));
            if (secrets.length) {
                // The run is over and nothing of it was saved; drop its answer and go again without them.
                this.cases.exposed(entry.id, secrets, Date.now());
                this.options.alert();
                return;
            }
            this.cases.judged(entry.id, readTriage(answer, open, this.workspaces, Date.now()), judgedFrom);
        } catch {
            if (!abort.signal.aborted) {
                this.cases.failed(entry.id, Date.now());
            }
        } finally {
            this.judging = null;
            this.saveCases();
            if (this.timer) {
                this.changed();
            }
        }
    }

    private startPoller() {
        this.startedAt = Date.now();
        const { url, test } = this.options;
        this.poller.start({
            url,
            token: this.token,
            server: test?.server ?? 'claude.ai Slack',
            pollMs: test?.pollMs ?? minute,
        }, this.options.env());
    }

    private pollerEnded() {
        this.restarts += 1;
        this.restartAt = Date.now() + Math.min(5 * minute, 5000 * 2 ** Math.min(this.restarts, 6));
        if (this.restarts >= 3) {
            this.trouble = 'Claude Code keeps closing. Check that the claude command works and is signed in.';
        }
        this.changed();
    }

    /** Tell the window, at most a few times a second. */
    private changed() {
        this.emitTimer ??= setTimeout(() => {
            this.emitTimer = null;
            this.options.emit(this.state());
        }, 200);
    }

    private saveSettings() {
        this.write('settings.json', this.saved);
    }

    private saveCases() {
        this.write('cases.json', this.cases.data);
    }

    private read<T>(name: string): T | null {
        const file = path.join(this.options.dir, name);
        try {
            return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
        } catch {
            if (fs.existsSync(file)) {
                // Damaged: keep it to look at, and start again.
                fs.renameSync(file, `${file}.damaged`);
            }
            return null;
        }
    }

    /** Whole or not at all, and only for this user to read. */
    private write(name: string, value: unknown) {
        const file = path.join(this.options.dir, name);
        fs.mkdirSync(this.options.dir, { recursive: true, mode: 0o700 });
        fs.writeFileSync(`${file}.new`, JSON.stringify(value), { mode: 0o600 });
        fs.renameSync(`${file}.new`, file);
    }

}

function today(): string {
    return new Date().toLocaleDateString('en-CA');
}
