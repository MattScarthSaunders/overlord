import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { hostname, networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ControllerService } from './ControllerService.js';
import { prepareHome, handHome } from '../hand/local-server/src/home.js';
import { setPromptSource } from '../hand/services/agent/src/prompt.js';
import { setAgentControllerService } from '../hand/services/mcp/src/agent-controller-bridge.js';

export const HAND_ENV_FIELDS = [
    { key: 'OPENAI_API_KEY', label: 'OpenAI API key', secret: true, required: true },
    { key: 'HAND_LLM_MODEL', label: 'Chat model', secret: false, placeholder: 'gpt-5.4-mini' },
    { key: 'HAND_WIKI_TOKEN', label: 'Wiki token', secret: true },
    { key: 'HAND_SLACK_BOT_TOKEN', label: 'Slack bot token', secret: true },
    { key: 'HAND_SLACK_APP_TOKEN', label: 'Slack app token', secret: true },
    { key: 'HAND_GOOGLE_CLIENT_SECRET', label: 'Google client secret', secret: true },
    { key: 'HAND_A3_ORG', label: 'A3 org', secret: false },
    { key: 'OPENROUTER_API_KEY', label: 'OpenRouter API key', secret: true },
    { key: 'HAND_LLM_PROVIDER', label: 'LLM provider (openai|openrouter)', secret: false },
    { key: 'HAND_TERMINAL_APP', label: 'Terminal app (macOS name)', secret: false },
    { key: 'HAND_WORKSPACE_ROOTS', label: 'Workspace roots (comma-separated)', secret: false },
    { key: 'HAND_CODE_BIN', label: 'VS Code CLI (code)', secret: false },
    { key: 'HAND_AGENT_BIN', label: 'Cursor CLI (cursor)', secret: false },
] as const;

export type HandEnvField = (typeof HAND_ENV_FIELDS)[number] & {
    value: string;
    configured: boolean;
};

export type HandServerStatus = {
    home: string;
    envPath: string;
    logPath: string;
    hostname: string;
    running: boolean;
    gateway: string;
    deviceGateway: string;
    lanIps: string[];
    needsOpenAi: boolean;
    startOnLaunch: boolean;
    fields: HandEnvField[];
    health: unknown;
    devices: unknown[];
    people: unknown[];
    selectedPersonId: string;
    vault: unknown;
};

type StopFn = () => Promise<void>;

const GATEWAY = 'http://127.0.0.1:7801';

export class HandServer {

    private stops: StopFn[] = [];
    private starting: Promise<void> | null = null;

    constructor(private readonly service: ControllerService) {}

    get home(): string {
        return handHome();
    }

    get envPath(): string {
        return join(this.home, '.env');
    }

    get logPath(): string {
        return join(this.home, 'hand-server.log');
    }

    isRunning(): boolean {
        return this.stops.length > 0;
    }

    async start(): Promise<{ ok: boolean; already?: boolean; error?: string }> {
        if (this.isRunning()) {
            return { ok: true, already: true };
        }
        if (this.starting) {
            await this.starting;
            return { ok: this.isRunning(), already: true };
        }
        this.starting = this.startRoles();
        try {
            await this.starting;
            return { ok: true };
        } catch (err) {
            await this.stop().catch(() => undefined);
            return {
                ok: false,
                error: err instanceof Error ? err.message : String(err),
            };
        } finally {
            this.starting = null;
        }
    }

    async stop(): Promise<void> {
        const stops = [...this.stops].reverse();
        this.stops = [];
        setAgentControllerService(null);
        for (const stop of stops) {
            await stop().catch((err) => {
                console.warn('[hand] stop failed', err);
            });
        }
    }

    async restart(): Promise<{ ok: boolean; error?: string }> {
        await this.stop();
        return this.start();
    }

    async getStatus(startOnLaunch: boolean): Promise<HandServerStatus> {
        this.ensureHome();
        const env = this.readEnv();
        const health = await this.gatewayHealth();
        const devices = health.ok ? await this.adminGet('/admin/devices') : [];
        const people = health.ok ? await this.adminGet('/admin/people') : [];
        const deviceList = (Array.isArray(devices) ? devices : []) as Array<{
            id: string;
            online?: boolean;
            person_id?: string;
        }>;
        const peopleList = (Array.isArray(people) ? people : []) as Array<{
            id: string;
            name?: string;
            email?: string;
        }>;
        const onlineBound = deviceList.find((d) => d.online && d.person_id)?.person_id ?? '';
        const savedId = String(env.HAND_DESKTOP_PERSON_ID ?? '').trim();
        const selectedPersonId = savedId || onlineBound || peopleList[0]?.id || '';
        let vault: unknown = null;
        if (health.ok && selectedPersonId) {
            try {
                vault = await this.adminGet(`/admin/people/${selectedPersonId}/vault`);
            } catch {
                vault = null;
            }
        }
        const openAi = String(env.OPENAI_API_KEY ?? '').trim();
        return {
            home: this.home,
            envPath: this.envPath,
            logPath: this.logPath,
            hostname: hostname(),
            running: health.ok || this.isRunning(),
            gateway: GATEWAY,
            deviceGateway: 'ws://hexi.local:7801/device',
            lanIps: this.lanAddresses(),
            needsOpenAi: !openAi || openAi.includes('...'),
            startOnLaunch,
            fields: HAND_ENV_FIELDS.map((field) => {
                const raw = String(env[field.key] ?? '');
                return {
                    ...field,
                    value: field.secret ? '' : raw,
                    configured: Boolean(raw.trim()),
                };
            }),
            health: health.body ?? null,
            devices: deviceList,
            people: peopleList,
            selectedPersonId,
            vault,
        };
    }

    ensureHome(): string {
        const home = prepareHome();
        if (!existsSync(this.envPath)) {
            writeFileSync(this.envPath, '# Hexi local server\nOPENAI_API_KEY=\n', { mode: 0o600 });
        }
        const env = this.readEnv();
        if (!env.HAND_SETUP_HINT?.trim()) {
            this.writeEnv({ HAND_SETUP_HINT: 'the Hexi Server app on this computer' });
        }
        return home;
    }

    readEnv(): Record<string, string> {
        this.ensureHomeDir();
        if (!existsSync(this.envPath)) {
            return {};
        }
        return parseEnvFile(readFileSync(this.envPath, 'utf8'));
    }

    writeEnv(updates: Record<string, string>): void {
        this.ensureHomeDir();
        const original = existsSync(this.envPath) ? readFileSync(this.envPath, 'utf8') : '';
        const lines = original.length ? original.split(/\r?\n/) : [];
        const seen = new Set<string>();
        const next = lines.map((line) => {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith('#')) {
                return line;
            }
            const eq = trimmed.indexOf('=');
            if (eq < 0) {
                return line;
            }
            const key = trimmed.slice(0, eq);
            if (!(key in updates)) {
                return line;
            }
            seen.add(key);
            return `${key}=${updates[key]}`;
        });
        for (const [key, value] of Object.entries(updates)) {
            if (seen.has(key)) {
                continue;
            }
            next.push(`${key}=${value}`);
        }
        while (next.length && next[next.length - 1] === '') {
            next.pop();
        }
        writeFileSync(this.envPath, `${next.join('\n')}\n`, { mode: 0o600 });
    }

    saveEnvUpdates(updates: Record<string, string>): void {
        const existing = this.readEnv();
        const clean: Record<string, string> = {};
        for (const field of HAND_ENV_FIELDS) {
            if (!(field.key in updates)) {
                continue;
            }
            const next = String(updates[field.key] ?? '');
            if (!next.trim()) {
                if (field.secret) {
                    continue;
                }
                if (!String(existing[field.key] ?? '').trim()) {
                    continue;
                }
            }
            clean[field.key] = next;
        }
        if ('HAND_DESKTOP_PERSON_ID' in updates) {
            clean.HAND_DESKTOP_PERSON_ID = String(updates.HAND_DESKTOP_PERSON_ID ?? '');
        }
        if ('HAND_SETUP_HINT' in updates && String(updates.HAND_SETUP_HINT ?? '').trim()) {
            clean.HAND_SETUP_HINT = String(updates.HAND_SETUP_HINT);
        }
        this.writeEnv(clean);
    }

    async adminJson(path: string, init?: RequestInit): Promise<unknown> {
        const res = await fetch(`${GATEWAY}${path}`, {
            ...init,
            headers: {
                'content-type': 'application/json',
                ...(init?.headers ?? {}),
            },
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
            const message = (body as { message?: string; error?: string }).message
                || (body as { error?: string }).error
                || res.statusText;
            throw new Error(message);
        }
        return body;
    }

    private async startRoles(): Promise<void> {
        this.ensureHome();
        prepareHome();
        setAgentControllerService(this.service);
        const promptsDir = join(handRoot(), 'services/agent/prompts');
        setPromptSource(async (file) => {
            return readFileSync(join(promptsDir, file), 'utf8');
        });
        const { startMcp } = await import('../hand/services/mcp/src/index.js');
        const { startGateway } = await import('../hand/services/gateway/src/index.js');
        const { startAgent } = await import('../hand/services/agent/src/index.js');
        this.stops.push(await startMcp());
        this.stops.push(await startGateway());
        this.stops.push(await startAgent());
    }

    private ensureHomeDir(): void {
        mkdirSync(join(this.home, 'data'), { recursive: true });
    }

    private async gatewayHealth(): Promise<{ ok: boolean; body?: unknown }> {
        try {
            const res = await fetch(`${GATEWAY}/`);
            if (!res.ok) {
                return { ok: false };
            }
            return { ok: true, body: await res.json() };
        } catch {
            return { ok: false };
        }
    }

    private async adminGet(path: string): Promise<unknown> {
        const res = await fetch(`${GATEWAY}${path}`);
        if (!res.ok) {
            return [];
        }
        return res.json();
    }

    private lanAddresses(): string[] {
        const out: string[] = [];
        for (const entries of Object.values(networkInterfaces())) {
            if (!entries) {
                continue;
            }
            for (const entry of entries) {
                if (entry.internal || entry.family !== 'IPv4') {
                    continue;
                }
                out.push(entry.address);
            }
        }
        return out;
    }

}

function parseEnvFile(text: string): Record<string, string> {
    const values: Record<string, string> = {};
    for (const line of text.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) {
            continue;
        }
        const eq = trimmed.indexOf('=');
        if (eq < 0) {
            continue;
        }
        values[trimmed.slice(0, eq)] = trimmed.slice(eq + 1);
    }
    return values;
}

function handRoot(): string {
    return join(dirname(fileURLToPath(import.meta.url)), '../hand');
}
