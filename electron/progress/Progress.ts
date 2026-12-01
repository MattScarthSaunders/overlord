import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AppSettings, ProgressEvent, ProgressProvider, ProgressStatus } from '../Api.js';

/**
 * The providers whose tokens are counted as XP: the ones that say what was
 * spent (Codex and Antigravity don't price their usage for us to count).
 */
type CountedProvider = 'claude' | 'cursor';
import { emptyClaudeScan, scanClaudeUsage, type ClaudeScanState, type UsageRecord } from './ClaudeUsage.js';
import { emptyCursorScan, readCursorUsage, type CursorScanState } from './CursorUsage.js';
import { levelCost, maxLevel, progressFor } from './Levels.js';
import { unlocks } from './Unlocks.js';
import { noTokens, xpFor, type TokenCounts } from './Pricing.js';

type ProviderTotals = { xp: number; dollars: number; tokens: TokenCounts };

type ProgressFile = {
    version: 1;
    startedAt: number;
    firstTaskAt: number | null;
    xp: number;
    /** Rewards claimed (Unlocks.ts ids). Missing in files from before rewards. */
    claimed?: string[];
    /**
     * Rewards claimed while dev.json forced the level: kept apart, so trying
     * rewards out at a pretend level leaves the real claims as they were.
     */
    devClaimed?: string[];
    /** Claimed rewards switched off on the rewards page (still claimed; on again any time). */
    disabled?: string[];
    providers: Record<CountedProvider, ProviderTotals>;
    /** XP by local day (YYYY-MM-DD), the last 90 days. */
    days: Record<string, number>;
    claude: ClaudeScanState;
    cursor: CursorScanState;
};

const claudeEveryMs = 30_000;
const cursorEveryMs = 2 * 60_000;
const keepDays = 90;

/**
 * The XP bar: counts the tokens Claude and Cursor burn (priced, so every
 * model is on one scale) and turns them into levels. Counting starts the
 * first time the app runs with it, not from old transcripts. Level 1 comes
 * from the first finished task. See docs/progress.md.
 *
 * Kept in progress.json in the app's folder. In dev, dev.json can force the
 * level (`forcedLevel`): XP still counts, but the level stays put.
 */
export class Progress {
    private state: ProgressFile;
    private readonly file: string;
    private claudeTimer: ReturnType<typeof setInterval> | null = null;
    private cursorTimer: ReturnType<typeof setInterval> | null = null;
    private claudeNote: string | null = null;
    private cursorNote: string | null = null;
    private cursorBusy = false;

    constructor(
        home: string,
        private readonly settings: () => AppSettings,
        private readonly notify: (event: ProgressEvent) => void,
        private readonly forcedLevel: number | null = null,
    ) {
        this.file = path.join(home, 'progress.json');
        this.state = this.load();
    }

    start() {
        this.scanClaude();
        this.claudeTimer = setInterval(() => this.scanClaude(), claudeEveryMs);
        void this.readCursor();
        this.cursorTimer = setInterval(() => void this.readCursor(), cursorEveryMs);
    }

    stop() {
        if (this.claudeTimer) {
            clearInterval(this.claudeTimer);
        }
        if (this.cursorTimer) {
            clearInterval(this.cursorTimer);
        }
        this.claudeTimer = null;
        this.cursorTimer = null;
    }

    /** Settings changed (e.g. a usage orb was turned on or off): look again now. */
    refresh() {
        this.scanClaude();
        void this.readCursor();
        this.notify({ type: 'changed', status: this.status() });
    }

    /** A thread finished a task. The first one is level 1. */
    taskFinished() {
        if (this.state.firstTaskAt !== null) {
            return;
        }
        const before = this.level();
        this.state.firstTaskAt = Date.now();
        this.save();
        this.announce(before);
    }

    /** Claim a reward whose level has been reached; anything else is ignored. */
    claim(id: string): ProgressStatus {
        const unlock = unlocks.find((candidate) => candidate.id === id);
        const claimed = this.claimed();
        if (unlock && this.level() >= unlock.level && !claimed.includes(id)) {
            if (this.forcedLevel !== null) {
                this.state.devClaimed = [...claimed, id];
            } else {
                this.state.claimed = [...claimed, id];
            }
            this.save();
            this.notify({ type: 'changed', status: this.status() });
        }
        return this.status();
    }

    /** Switch a claimed reward off or back on. */
    setEnabled(id: string, enabled: boolean): ProgressStatus {
        const disabled = (this.state.disabled ?? []).filter((other) => other !== id);
        if (!enabled && unlocks.some((unlock) => unlock.id === id)) {
            disabled.push(id);
        }
        this.state.disabled = disabled;
        this.save();
        this.notify({ type: 'changed', status: this.status() });
        return this.status();
    }

    status(): ProgressStatus {
        const forced = this.forcedLevel;
        const { level, intoLevel, levelSize } = forced !== null
            ? { level: forced, intoLevel: 0, levelSize: forced < maxLevel ? levelCost(forced + 1) : 0 }
            : progressFor(this.state.xp, this.state.firstTaskAt !== null);
        const settings = this.settings();
        const countingClaude = settings.usageClaude && settings.claudeEnabled;
        const provider = (name: CountedProvider, counting: boolean, note: string | null): ProgressProvider => {
            const totals = this.state.providers[name];
            return {
                provider: name,
                xp: Math.round(totals.xp),
                dollars: totals.dollars,
                tokens: {
                    input: totals.tokens.input,
                    output: totals.tokens.output,
                    cacheWrite: totals.tokens.cacheWrite5m + totals.tokens.cacheWrite1h,
                    cacheRead: totals.tokens.cacheRead,
                },
                counting,
                note,
            };
        };
        return {
            level,
            maxLevel,
            intoLevel: Math.round(intoLevel),
            levelSize,
            xp: Math.round(this.state.xp),
            todayXp: Math.round(this.state.days[dayOf(Date.now())] ?? 0),
            startedAt: this.state.startedAt,
            firstTaskAt: this.state.firstTaskAt,
            claimed: [...this.claimed()],
            disabled: [...(this.state.disabled ?? [])],
            forcedLevel: forced,
            tracking: settings.usageClaude || settings.usageCursor,
            providers: [
                provider(
                    'claude',
                    countingClaude,
                    !settings.usageClaude
                        ? 'Turn on the Claude usage orb in Settings to count Claude'
                        : !settings.claudeEnabled ? 'Claude is turned off in Settings' : this.claudeNote,
                ),
                provider(
                    'cursor',
                    settings.usageCursor && this.cursorNote === null,
                    settings.usageCursor ? this.cursorNote : 'Turn on the Cursor usage orb in Settings to count Cursor',
                ),
            ],
        };
    }

    // ── Reading usage ────────────────────────────────────────────────────

    private scanClaude() {
        const settings = this.settings();
        // Only with the user's say-so (the Claude usage orb), like Cursor.
        if (!settings.claudeEnabled || !settings.usageClaude) {
            // Not counted while off: when it's back on, count from then.
            this.state.claude.initialised = false;
            return;
        }
        const root = path.join(settings.claudeConfigDir || path.join(os.homedir(), '.claude'), 'projects');
        try {
            const wasInitialised = this.state.claude.initialised;
            const records = scanClaudeUsage(root, this.state.claude, this.state.startedAt);
            this.claudeNote = null;
            this.add('claude', records);
            if (!wasInitialised || records.length) {
                this.save();
            }
        } catch (caught) {
            this.claudeNote = `Claude's usage couldn't be read: ${caught instanceof Error ? caught.message : String(caught)}`;
        }
    }

    private async readCursor() {
        // Only with the user's say-so: the same switch as the Cursor orb.
        if (!this.settings().usageCursor || this.cursorBusy) {
            return;
        }
        this.cursorBusy = true;
        const before = this.cursorNote;
        try {
            const records = await readCursorUsage(this.state.cursor);
            this.cursorNote = null;
            this.add('cursor', records);
            this.save();
        } catch (caught) {
            this.cursorNote = caught instanceof Error ? caught.message : String(caught);
            console.warn(`[progress] cursor: ${this.cursorNote}`);
        } finally {
            this.cursorBusy = false;
        }
        if (before !== this.cursorNote) {
            this.notify({ type: 'changed', status: this.status() });
        }
    }

    private add(provider: CountedProvider, records: UsageRecord[]) {
        if (!records.length) {
            return;
        }
        const before = this.level();
        const totals = this.state.providers[provider];
        for (const record of records) {
            const xp = xpFor(record.dollars);
            this.state.xp += xp;
            totals.xp += xp;
            totals.dollars += record.dollars;
            for (const key of Object.keys(record.tokens) as Array<keyof TokenCounts>) {
                totals.tokens[key] += record.tokens[key];
            }
            const day = dayOf(record.at);
            this.state.days[day] = (this.state.days[day] ?? 0) + xp;
        }
        this.pruneDays();
        this.announce(before);
    }

    private level(): number {
        return this.forcedLevel ?? progressFor(this.state.xp, this.state.firstTaskAt !== null).level;
    }

    private claimed(): string[] {
        return (this.forcedLevel !== null ? this.state.devClaimed : this.state.claimed) ?? [];
    }

    private announce(levelBefore: number) {
        const status = this.status();
        this.notify(status.level > levelBefore
            ? { type: 'level-up', level: status.level, from: levelBefore, status }
            : { type: 'changed', status });
    }

    private pruneDays() {
        const days = Object.keys(this.state.days).sort();
        for (const day of days.slice(0, Math.max(0, days.length - keepDays))) {
            delete this.state.days[day];
        }
    }

    // ── The file ─────────────────────────────────────────────────────────

    private load(): ProgressFile {
        try {
            const saved = JSON.parse(fs.readFileSync(this.file, 'utf8')) as ProgressFile;
            if (saved.version === 1) {
                return saved;
            }
        } catch {
            // None yet (or unreadable): start counting now.
        }
        const now = Date.now();
        return {
            version: 1,
            startedAt: now,
            firstTaskAt: null,
            xp: 0,
            claimed: [],
            providers: {
                claude: { xp: 0, dollars: 0, tokens: noTokens() },
                cursor: { xp: 0, dollars: 0, tokens: noTokens() },
            },
            days: {},
            claude: emptyClaudeScan(),
            cursor: emptyCursorScan(now),
        };
    }

    private save() {
        try {
            fs.mkdirSync(path.dirname(this.file), { recursive: true });
            const temporary = `${this.file}.tmp`;
            fs.writeFileSync(temporary, JSON.stringify(this.state));
            fs.renameSync(temporary, this.file);
        } catch (caught) {
            console.warn('[progress] save failed:', caught instanceof Error ? caught.message : caught);
        }
    }
}

/** The local calendar day, YYYY-MM-DD. */
function dayOf(at: number): string {
    const date = new Date(at);
    const pad = (value: number) => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
