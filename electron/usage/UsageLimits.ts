import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AppSettings, ProviderUsage, UsageMeter } from '../Api.js';
import { AntigravityClosed, AntigravityHub } from '../adapters/AntigravityHub.js';
import { codexCommand } from '../adapters/CodexAdapter.js';

/**
 * Each provider's usage limits, for the orbs in the bottom bar.
 *
 * Each is opted into by the user in Settings (usageClaude, usageCursor,
 * usageCodex, usageAntigravity): until then nothing is read from the
 * keychain and nothing is asked for.
 *
 * Claude: Claude Code's own login (macOS keychain, or its credentials file)
 * and Anthropic's usage endpoint, the same one Claude Code's /usage uses.
 * The token is only ever read and sent to Anthropic; it's never refreshed
 * here (that would rotate it out from under Claude Code), so an expired one
 * just shows as "open Claude Code to refresh".
 *
 * Cursor: the cursor-agent CLI's login (macOS keychain) and Cursor's
 * dashboard API: this month's usage, split into the Auto pool and the pool
 * for named models. (The token the Cursor editor saves in its settings
 * database is refused by Cursor's servers, so the CLI's is used.) Never
 * refreshed here either: an expired one says to log in with the CLI again.
 *
 * Codex: asked of the Codex CLI's own app server (`codex app-server`,
 * `account/rateLimits/read`), which uses its own login: the app never sees
 * it. The same limits the Codex app shows.
 *
 * Antigravity: asked of the Antigravity app while it runs (its local
 * server), each model's quota and when it refills.
 */

const requestTimeoutMs = 10_000;

/** What an orb says until the user turns it on. */
export const offMessage = 'Off: turn on under Settings › Usage orbs';

// The providers' usage endpoints are rate-limited, and they aren't public
// APIs, so ask each at most this often however often the orbs refresh.
const minIntervalMs = 3 * 60_000;
// Rate-limited without a Retry-After: wait this long, doubling each time.
const firstBackoffMs = 5 * 60_000;
const maxBackoffMs = 60 * 60_000;

/** Thrown by a reader when the provider says to slow down. */
class RateLimited extends Error {
    constructor(readonly retryAfterMs: number | null) {
        super('Rate limited');
    }
}

type Cached = {
    /** The latest answer, shown until it's time to ask again. */
    latest: ProviderUsage | null;
    /** The last good reading (with meters), kept through errors. */
    lastGood: ProviderUsage | null;
    lastGoodAt: number;
    /** Don't ask before this. */
    nextAt: number;
    backoffMs: number;
    /** One request at a time per provider. */
    inFlight: Promise<ProviderUsage> | null;
};

const cache: Record<ProviderUsage['provider'], Cached> = {
    claude: emptyCache(),
    cursor: emptyCache(),
    codex: emptyCache(),
    antigravity: emptyCache(),
};

function emptyCache(): Cached {
    return { latest: null, lastGood: null, lastGoodAt: 0, nextAt: 0, backoffMs: firstBackoffMs, inFlight: null };
}

export async function usageLimits(settings: AppSettings): Promise<ProviderUsage[]> {
    // Switched off: forget the login and readings from while it was on.
    if (!settings.usageClaude) {
        claudeLogin = null;
        cache.claude = emptyCache();
    }
    if (!settings.usageCursor) {
        cursorLogin = null;
        cache.cursor = emptyCache();
    }
    if (!settings.usageCodex) {
        cache.codex = emptyCache();
    }
    if (!settings.usageAntigravity) {
        cache.antigravity = emptyCache();
    }
    return Promise.all([
        !settings.usageClaude
            ? Promise.resolve(unavailable('claude', offMessage, false))
            : settings.claudeEnabled
                ? throttled('claude', () => claudeUsage(settings.claudeConfigDir))
                : Promise.resolve(unavailable('claude', 'Claude is turned off in Settings', false)),
        !settings.usageCursor
            ? Promise.resolve(unavailable('cursor', offMessage, false))
            : throttled('cursor', cursorUsage),
        !settings.usageCodex
            ? Promise.resolve(unavailable('codex', offMessage, false))
            : throttled('codex', codexUsage),
        !settings.usageAntigravity
            ? Promise.resolve(unavailable('antigravity', offMessage, false))
            : throttled('antigravity', antigravityUsage),
    ]);
}

/**
 * Ask the provider only when it's due: otherwise answer from the last
 * reading. When rate-limited, back off (as told, else doubling) and keep
 * showing the last good reading, marked as such.
 */
async function throttled(
    provider: ProviderUsage['provider'],
    read: () => Promise<ProviderUsage>,
): Promise<ProviderUsage> {
    const entry = cache[provider];
    if (entry.inFlight) {
        return entry.inFlight;
    }
    if (entry.latest && Date.now() < entry.nextAt) {
        return entry.latest;
    }
    entry.inFlight = (async () => {
        try {
            const result = await read();
            if (result.meters.length && !result.error) {
                entry.lastGood = result;
                entry.lastGoodAt = Date.now();
            }
            entry.backoffMs = firstBackoffMs;
            entry.nextAt = Date.now() + minIntervalMs;
            entry.latest = result;
        } catch (error) {
            if (error instanceof RateLimited) {
                const wait = error.retryAfterMs ?? entry.backoffMs;
                entry.backoffMs = Math.min(maxBackoffMs, entry.backoffMs * 2);
                entry.nextAt = Date.now() + Math.max(minIntervalMs, wait);
                const retry = `asking again at ${clock(entry.nextAt)}`;
                const last = entry.lastGood
                    ? ` (last reading at ${clock(entry.lastGoodAt)}: ${entry.lastGood.meters
                        .map((meter) => `${meter.label} ${meter.usedPercent === null ? '?' : Math.round(meter.usedPercent)}%`)
                        .join(', ')})`
                    : '';
                entry.latest = unavailable(provider, `Rate-limited, ${retry}${last}`);
            } else {
                entry.nextAt = Date.now() + minIntervalMs;
                entry.latest = failed(provider, error);
            }
        } finally {
            entry.inFlight = null;
        }
        return entry.latest!;
    })();
    return entry.inFlight;
}

/** A 429's Retry-After (seconds or a date), in ms. */
function retryAfter(response: Response): number | null {
    const header = response.headers.get('retry-after');
    if (!header) {
        return null;
    }
    const seconds = Number(header);
    if (Number.isFinite(seconds)) {
        return seconds * 1000;
    }
    const at = Date.parse(header);
    return Number.isFinite(at) ? Math.max(0, at - Date.now()) : null;
}

/** A time of day, e.g. 14:05 (stays true however long it's shown). */
function clock(at: number): string {
    return new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

/** No meters, and why; `failed` unless it simply wasn't asked for. */
function unavailable(provider: ProviderUsage['provider'], error: string, failed = true): ProviderUsage {
    return { provider, meters: [], error, failed };
}

function failed(provider: ProviderUsage['provider'], error: unknown): ProviderUsage {
    return unavailable(provider, error instanceof Error ? error.message : String(error));
}

// ----- Claude -----

type ClaudeOauth = {
    accessToken?: string;
    expiresAt?: number;
};

type ClaudeWindow = {
    utilization?: number | null;
    resets_at?: string | null;
} | null;

/** Held between refreshes so the keychain isn't read every minute. */
let claudeLogin: { token: string; expiresAt: number } | null = null;

async function claudeUsage(configDir: string | null): Promise<ProviderUsage> {
    const login = claudeLogin && claudeLogin.expiresAt > Date.now()
        ? claudeLogin
        : await readClaudeLogin(configDir);
    claudeLogin = login;
    if (login.expiresAt <= Date.now()) {
        claudeLogin = null;
        return unavailable('claude', 'Login expired: open Claude Code to refresh it');
    }
    const response = await fetch('https://api.anthropic.com/api/oauth/usage', {
        headers: {
            Authorization: `Bearer ${login.token}`,
            'anthropic-beta': 'oauth-2025-04-20',
            'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(requestTimeoutMs),
    });
    if (response.status === 401 || response.status === 403) {
        claudeLogin = null;
        return unavailable('claude', 'Login refused: open Claude Code to refresh it');
    }
    if (response.status === 429) {
        throw new RateLimited(retryAfter(response));
    }
    if (!response.ok) {
        return unavailable('claude', `Usage unavailable (${response.status})`);
    }
    const body = await response.json() as Record<string, ClaudeWindow>;
    const meters: UsageMeter[] = [
        claudeMeter('Session (5h)', body.five_hour),
        claudeMeter('Weekly', body.seven_day),
    ];
    return { provider: 'claude', meters, error: null };
}

function claudeMeter(label: string, window: ClaudeWindow): UsageMeter {
    const resets = window?.resets_at ? Date.parse(window.resets_at) : NaN;
    return {
        label,
        usedPercent: typeof window?.utilization === 'number' ? window.utilization : null,
        resetsAt: Number.isFinite(resets) ? resets : null,
    };
}

/** Claude Code's login: the macOS keychain, else its credentials file. */
async function readClaudeLogin(configDir: string | null): Promise<{ token: string; expiresAt: number }> {
    let raw: string | null = null;
    if (process.platform === 'darwin' && !configDir) {
        raw = await keychainItem('Claude Code-credentials').catch(() => null);
    }
    if (!raw) {
        const file = path.join(configDir ?? path.join(os.homedir(), '.claude'), '.credentials.json');
        raw = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    }
    if (!raw) {
        throw new Error("Couldn't find Claude Code's login");
    }
    const oauth = (JSON.parse(raw) as { claudeAiOauth?: ClaudeOauth }).claudeAiOauth;
    if (!oauth?.accessToken) {
        throw new Error("Claude Code isn't logged in with a Claude account");
    }
    return { token: oauth.accessToken, expiresAt: oauth.expiresAt ?? Date.now() + 60 * 60_000 };
}

function keychainItem(service: string): Promise<string> {
    return new Promise((resolve, reject) => {
        execFile('security', ['find-generic-password', '-s', service, '-w'], { timeout: 15_000 }, (error, stdout) => {
            if (error) {
                reject(error);
                return;
            }
            resolve(stdout.trim());
        });
    });
}

// ----- Cursor -----

const cursorBackend = 'https://api2.cursor.sh';

/** Held between refreshes so the keychain isn't read every minute. */
let cursorLogin: { token: string; expiresAt: number | null } | null = null;

type CursorPeriodUsage = {
    billingCycleEnd?: string;
    planUsage?: {
        autoPercentUsed?: number;
        apiPercentUsed?: number;
        totalPercentUsed?: number;
    };
};

/**
 * POST to Cursor's dashboard service with the CLI's login (the same one the
 * orb uses; only once the user has turned the Cursor orb on). Null when
 * there's no usable login.
 */
export async function cursorDashboard(method: string, body: unknown): Promise<Response | null> {
    if (process.platform !== 'darwin') {
        return null;
    }
    if (!cursorLogin || (cursorLogin.expiresAt !== null && cursorLogin.expiresAt <= Date.now())) {
        const fresh = await keychainItem('cursor-access-token').catch(() => null);
        cursorLogin = fresh ? { token: fresh, expiresAt: jwtExpiry(fresh) } : null;
    }
    if (!cursorLogin || (cursorLogin.expiresAt !== null && cursorLogin.expiresAt <= Date.now())) {
        return null;
    }
    const response = await fetch(`${cursorBackend}/aiserver.v1.DashboardService/${method}`, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${cursorLogin.token}`,
            'Content-Type': 'application/json',
            'Connect-Protocol-Version': '1',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(requestTimeoutMs),
    });
    if (response.status === 401 || response.status === 403) {
        cursorLogin = null;
    }
    return response;
}

async function cursorUsage(): Promise<ProviderUsage> {
    if (process.platform !== 'darwin') {
        return unavailable('cursor', 'Cursor usage is only read on macOS for now', false);
    }
    if (!cursorLogin || (cursorLogin.expiresAt !== null && cursorLogin.expiresAt <= Date.now())) {
        const fresh = await keychainItem('cursor-access-token').catch(() => null);
        cursorLogin = fresh ? { token: fresh, expiresAt: jwtExpiry(fresh) } : null;
    }
    if (!cursorLogin) {
        return unavailable('cursor', 'Log in with the Cursor CLI (cursor-agent login) to see usage');
    }
    const { token, expiresAt } = cursorLogin;
    if (expiresAt !== null && expiresAt <= Date.now()) {
        cursorLogin = null;
        return unavailable('cursor', 'Cursor CLI login expired: run cursor-agent to refresh it');
    }
    const response = await fetch(`${cursorBackend}/aiserver.v1.DashboardService/GetCurrentPeriodUsage`, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            'Connect-Protocol-Version': '1',
        },
        body: '{}',
        signal: AbortSignal.timeout(requestTimeoutMs),
    });
    if (response.status === 401 || response.status === 403) {
        cursorLogin = null;
        return unavailable('cursor', 'Cursor CLI login refused: run cursor-agent login');
    }
    if (response.status === 429) {
        throw new RateLimited(retryAfter(response));
    }
    if (!response.ok) {
        return unavailable('cursor', `Usage unavailable (${response.status})`);
    }
    const body = await response.json() as CursorPeriodUsage;
    const plan = body.planUsage;
    if (!plan) {
        return unavailable('cursor', 'No plan usage on this account');
    }
    const cycleEnd = Number(body.billingCycleEnd);
    const resetsAt = Number.isFinite(cycleEnd) && cycleEnd > 0 ? cycleEnd : null;
    const percent = (value: unknown) => (typeof value === 'number' ? value : null);
    return {
        provider: 'cursor',
        meters: [
            { label: 'Auto', usedPercent: percent(plan.autoPercentUsed), resetsAt },
            { label: 'Named models', usedPercent: percent(plan.apiPercentUsed), resetsAt },
        ],
        error: null,
    };
}

/** When a JWT expires (ms), if it says. */
function jwtExpiry(token: string): number | null {
    try {
        const payload = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString()) as { exp?: number };
        return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
    } catch {
        return null;
    }
}

// ----- Codex -----

type CodexWindow = { usedPercent?: number | null; windowDurationMins?: number | null; resetsAt?: number | null } | null;

/** The Codex CLI's app server, asked once: its rate limits, with its own login. */
async function codexUsage(): Promise<ProviderUsage> {
    const result = await codexAppServer('account/rateLimits/read') as {
        rateLimits?: { primary?: CodexWindow; secondary?: CodexWindow };
    };
    const limits = result.rateLimits;
    const meters = [limits?.primary, limits?.secondary]
        .filter((window): window is NonNullable<CodexWindow> => Boolean(window))
        .map((window): UsageMeter => ({
            label: windowLabel(window.windowDurationMins ?? null),
            usedPercent: typeof window.usedPercent === 'number' ? window.usedPercent : null,
            resetsAt: typeof window.resetsAt === 'number' ? window.resetsAt * 1000 : null,
        }));
    if (!meters.length) {
        return unavailable('codex', 'Codex has no limits for this account');
    }
    return { provider: 'codex', meters, error: null };
}

/** A limit's window as a name: 300 minutes is the session, 10080 the week. */
function windowLabel(minutes: number | null): string {
    if (minutes === 300) {
        return 'Session (5h)';
    }
    if (minutes === 10080) {
        return 'Weekly';
    }
    if (minutes && minutes >= 28 * 24 * 60 && minutes <= 31 * 24 * 60) {
        return 'Monthly';
    }
    if (minutes && minutes % (24 * 60) === 0) {
        return `${minutes / (24 * 60)} days`;
    }
    return minutes ? `${Math.round(minutes / 60)}h` : 'Limit';
}

/** One JSON-RPC request to a short-lived `codex app-server` (after its handshake). */
function codexAppServer(method: string): Promise<unknown> {
    return new Promise((resolve, reject) => {
        const child = spawn(codexCommand(), ['app-server'], { stdio: ['pipe', 'pipe', 'ignore'] });
        let buffer = '';
        let settled = false;
        const finish = (error: Error | null, value?: unknown) => {
            if (settled) {
                return;
            }
            settled = true;
            clearTimeout(timer);
            child.kill();
            if (error) {
                reject(error);
            } else {
                resolve(value);
            }
        };
        const timer = setTimeout(() => finish(new Error("Codex didn't answer")), 20_000);
        child.on('error', () => finish(new Error('Install Codex (the ChatGPT app or its CLI) to see usage')));
        child.on('exit', () => finish(new Error('Codex stopped before answering')));
        child.stdout.on('data', (chunk: Buffer) => {
            buffer += chunk.toString('utf8');
            let newline = buffer.indexOf('\n');
            while (newline >= 0) {
                const line = buffer.slice(0, newline).trim();
                buffer = buffer.slice(newline + 1);
                newline = buffer.indexOf('\n');
                let message: { id?: number; result?: unknown; error?: { message?: string } };
                try {
                    message = JSON.parse(line) as typeof message;
                } catch {
                    continue;
                }
                if (message.id !== 2) {
                    continue;
                }
                if (message.error) {
                    const text = message.error.message ?? 'Codex refused';
                    finish(new Error(/auth|login|sign/i.test(text) ? 'Log in to Codex (in the ChatGPT app) to see usage' : text));
                } else {
                    finish(null, message.result);
                }
            }
        });
        const send = (message: unknown) => child.stdin.write(`${JSON.stringify(message)}\n`);
        send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'overlord', title: 'Overlord', version: '1' } } });
        send({ method: 'initialized' });
        send({ id: 2, method });
    });
}

// ----- Antigravity -----

const antigravityHub = new AntigravityHub();

/**
 * Antigravity's quotas, per model, from the running app. Models are grouped
 * by family (a model's settings share one quota); the two most used show.
 */
async function antigravityUsage(): Promise<ProviderUsage> {
    let models;
    try {
        models = await antigravityHub.quotas();
    } catch (error) {
        if (error instanceof AntigravityClosed) {
            return unavailable('antigravity', 'Open Antigravity to see its quota', false);
        }
        throw error;
    }
    const families = new Map<string, UsageMeter>();
    for (const model of models) {
        const left = model.quotaInfo?.remainingFraction;
        if (typeof left !== 'number' || !model.label) {
            continue;
        }
        const family = model.label.replace(/\s*\(.*\)\s*$/, '').trim();
        const used = Math.max(0, Math.min(100, (1 - left) * 100));
        const resets = model.quotaInfo?.resetTime ? Date.parse(model.quotaInfo.resetTime) : NaN;
        const known = families.get(family);
        if (!known || (known.usedPercent ?? 0) < used) {
            families.set(family, { label: family, usedPercent: used, resetsAt: Number.isFinite(resets) ? resets : null });
        }
    }
    const meters = [...families.values()]
        .sort((a, b) => (b.usedPercent ?? 0) - (a.usedPercent ?? 0))
        .slice(0, 2);
    if (!meters.length) {
        return unavailable('antigravity', 'Antigravity has no quotas for this account');
    }
    return { provider: 'antigravity', meters, error: null };
}
