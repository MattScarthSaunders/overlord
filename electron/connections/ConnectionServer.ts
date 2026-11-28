import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import Bonjour from 'bonjour-service';
import { WebSocketServer, type WebSocket } from 'ws';
import type {
    ConnectionDevice,
    ConnectionsEvent,
    ConnectionsSettings,
    ConnectionsStatus,
    PairRequest,
} from '../Api.js';
import type { ConnectionsFile, PairedDevice } from '../personality/PersonalityStore.js';
import { GenericLink } from './GenericLink.js';
import { LegacyDeviceLink } from './LegacyDeviceLink.js';
import { OverlordBridge, OverlordBusyError, type DeviceLink } from './OverlordBridge.js';

/** Where the connection server keeps its devices and settings (the app's store). */
export type ConnectionsStore = {
    connections(): ConnectionsFile;
    updateConnections(change: (connections: ConnectionsFile) => void): ConnectionsFile;
};

const pairTimeoutMs = 5 * 60_000;

export function hashKey(key: string): string {
    return createHash('sha256').update(key).digest('hex');
}

function newKey(): string {
    return randomBytes(24).toString('base64url');
}

type Pending = {
    request: PairRequest;
    decide: (approved: boolean) => void;
};

/**
 * The connection server: the overlord's bridge to anything outside the app
 * that wants to talk to him (a phone, a desk gadget, a script…). See
 * docs/connections.md for the protocol.
 *
 *   ws  /connect          any device (the generic protocol)
 *   ws  /device[/<key>]   the original device protocol, for firmware written for it
 *   POST /v1/message      a script: one message in, his reply out
 */
export class ConnectionServer {
    private server: http.Server | null = null;
    private sockets: WebSocketServer | null = null;
    private stopMdns: (() => void) | null = null;
    private error: string | null = null;
    private readonly pending = new Map<string, Pending>();
    /** Live links per device id. */
    private readonly online = new Map<string, Set<DeviceLink>>();

    constructor(
        private readonly store: ConnectionsStore,
        readonly bridge: OverlordBridge,
        private readonly notify: (event: ConnectionsEvent) => void,
    ) {}

    /** The settings in effect: the user's, except any fixed for this run. */
    settings(): ConnectionsSettings {
        const { name, port, reach, announce, newDevices } = this.store.connections();
        const settings = { name, port, reach, announce, newDevices };
        if (process.env.AGENT_CONTROLLER_CONNECT_PORT) {
            settings.port = Number(process.env.AGENT_CONTROLLER_CONNECT_PORT);
        }
        if (process.env.AGENT_CONTROLLER_MDNS === '0') {
            settings.announce = false;
        }
        return settings;
    }

    get port(): number {
        return this.settings().port;
    }

    /** Change how devices find it and which it lets in; a running server restarts. */
    async configure(change: Partial<ConnectionsSettings>): Promise<void> {
        const name = change.name === undefined ? undefined : cleanName(change.name);
        if (name === '') {
            throw new Error('The network name needs letters or numbers.');
        }
        if (change.port !== undefined && !(Number.isInteger(change.port) && change.port >= 1024 && change.port <= 65535)) {
            throw new Error('The port must be a whole number from 1024 to 65535.');
        }
        this.store.updateConnections((connections) => {
            Object.assign(connections, change, name === undefined ? {} : { name });
        });
        if (this.running) {
            await this.stop();
            await this.start().catch(() => undefined);
        } else {
            this.notify({ type: 'changed' });
        }
    }

    get running(): boolean {
        return this.server !== null;
    }

    /** The key for speech, if one is set. */
    voiceKey(): string | null {
        return this.store.connections().voiceApiKey;
    }

    async start(): Promise<void> {
        if (this.server) {
            return;
        }
        this.carryOverEarlierSetup();
        const settings = this.settings();
        const server = http.createServer((req, res) => {
            void this.http(req, res);
        });
        const sockets = new WebSocketServer({ noServer: true });
        // Pings keep NAT and Wi-Fi sleep from silently dropping devices: one
        // that hasn't answered the last ping by the next is dropped.
        const alive = new WeakSet<WebSocket>();
        server.on('upgrade', (req, socket, head) => {
            const url = new URL(req.url ?? '/', 'http://localhost');
            const route = url.pathname === '/connect'
                ? 'connect'
                : url.pathname === '/device' || url.pathname.startsWith('/device/') ? 'legacy' : null;
            if (!route) {
                socket.destroy();
                return;
            }
            sockets.handleUpgrade(req, socket, head, (ws) => {
                // Answered pings mark it alive (handleUpgrade doesn't emit 'connection').
                alive.add(ws);
                ws.on('pong', () => alive.add(ws));
                const address = req.socket.remoteAddress ?? '';
                if (route === 'connect') {
                    new GenericLink(this, ws, url, address, req.headers.authorization);
                } else {
                    new LegacyDeviceLink(this, ws, url, address);
                }
            });
        });
        try {
            await new Promise<void>((resolve, reject) => {
                server.once('error', reject);
                server.listen(settings.port, settings.reach === 'local' ? '127.0.0.1' : '0.0.0.0', () => {
                    server.off('error', reject);
                    resolve();
                });
            });
        } catch (caught) {
            const code = (caught as NodeJS.ErrnoException).code;
            this.error = code === 'EADDRINUSE'
                ? `Port ${settings.port} is already in use by another program. Choose another port below.`
                : caught instanceof Error ? caught.message : String(caught);
            this.notify({ type: 'changed' });
            throw new Error(this.error);
        }
        const pinger = setInterval(() => {
            for (const ws of sockets.clients) {
                if (!alive.has(ws)) {
                    ws.terminate();
                    continue;
                }
                alive.delete(ws);
                ws.ping();
            }
        }, 15_000);
        server.on('close', () => clearInterval(pinger));
        this.server = server;
        this.sockets = sockets;
        this.error = null;
        this.stopMdns = settings.announce && settings.reach === 'network'
            ? advertise(settings.name, settings.port)
            : null;
        console.log(`[connections] listening on ${settings.reach === 'local' ? '127.0.0.1' : 'the network'}:${settings.port}`);
        this.notify({ type: 'changed' });
    }

    async stop(): Promise<void> {
        const server = this.server;
        if (!server) {
            return;
        }
        this.stopMdns?.();
        this.stopMdns = null;
        for (const ws of this.sockets?.clients ?? []) {
            ws.close(1001, 'server stopping');
        }
        this.sockets?.close();
        this.sockets = null;
        this.server = null;
        for (const { decide } of this.pending.values()) {
            decide(false);
        }
        this.pending.clear();
        await new Promise<void>((resolve) => server.close(() => resolve()));
        server.closeAllConnections?.();
        this.notify({ type: 'changed' });
    }

    status(): ConnectionsStatus {
        const connections = this.store.connections();
        const settings = this.settings();
        const hosts = settings.reach === 'local'
            ? ['127.0.0.1']
            : [
                ...(settings.announce ? [`${settings.name}.local`] : []),
                `${os.hostname().replace(/\.local$/, '')}.local`,
                ...lanAddresses(),
            ];
        const unique = [...new Set(hosts)];
        return {
            enabled: connections.enabled,
            running: this.running,
            settings,
            fixed: [
                ...(process.env.AGENT_CONTROLLER_CONNECT_PORT ? ['port' as const] : []),
                ...(process.env.AGENT_CONTROLLER_MDNS === '0' ? ['announce' as const] : []),
            ],
            error: this.error,
            addresses: {
                connect: unique.map((host) => `ws://${host}:${settings.port}/connect`),
                http: unique.map((host) => `http://${host}:${settings.port}/v1/message`),
            },
            voice: Boolean(connections.voiceApiKey),
            devices: connections.devices.map((device) => this.describe(device)),
            pending: [...this.pending.values()].map(({ request }) => request),
        };
    }

    // ── Devices ──────────────────────────────────────────────────────────

    byKey(key: string): PairedDevice | null {
        const hash = hashKey(key);
        return this.store.connections().devices.find((device) => device.keyHash === hash) ?? null;
    }

    byFirmwareId(firmwareId: string): PairedDevice | null {
        return this.store.connections().devices.find((device) => device.firmwareId === firmwareId) ?? null;
    }

    /**
     * An unknown device asks to connect: the app asks the user, the device
     * shows the code (if it can). Resolves with the new device and its key,
     * or null if refused or timed out.
     */
    requestPairing(
        ask: { name: string; kind: string; address: string; firmwareId?: string },
        showCode: (code: string, expiresInS: number) => void,
    ): { done: Promise<{ device: PairedDevice; key: string } | null>; cancel: () => void } {
        if (this.settings().newDevices === 'closed') {
            // Not taking new devices: turned away without asking.
            return { done: Promise.resolve(null), cancel: () => {} };
        }
        const code = String(randomInt(0, 10_000)).padStart(4, '0');
        const request: PairRequest = {
            id: randomUUID(),
            name: ask.name.slice(0, 60) || 'Unnamed device',
            kind: ask.kind.slice(0, 30) || 'device',
            code,
            address: ask.address.replace(/^::ffff:/, ''),
            at: Date.now(),
        };
        const key = newKey();
        let settle!: (device: PairedDevice | null) => void;
        const decided = new Promise<PairedDevice | null>((resolve) => {
            settle = resolve;
        });
        const timer = setTimeout(() => settle(null), pairTimeoutMs);
        const finish = (device: PairedDevice | null) => {
            clearTimeout(timer);
            if (this.pending.delete(request.id)) {
                this.notify({ type: 'changed' });
            }
            settle(device);
        };
        this.pending.set(request.id, {
            request,
            decide: (approved) => finish(approved ? this.addDevice(request, key, ask.firmwareId) : null),
        });
        showCode(code, pairTimeoutMs / 1000);
        this.notify({ type: 'pair-request', request });
        return {
            done: decided.then((device) => (device ? { device, key } : null)),
            cancel: () => finish(null),
        };
    }

    approve(requestId: string) {
        this.pending.get(requestId)?.decide(true);
    }

    deny(requestId: string) {
        this.pending.get(requestId)?.decide(false);
    }

    createKey(name: string, kind = 'script'): { device: ConnectionDevice; key: string } {
        const key = newKey();
        const device = this.addDevice({ name: name.trim() || 'Script', kind }, key);
        return { device: this.describe(device), key };
    }

    removeDevice(deviceId: string) {
        this.store.updateConnections((connections) => {
            connections.devices = connections.devices.filter((device) => device.id !== deviceId);
        });
        for (const link of this.online.get(deviceId) ?? []) {
            (link as { close?: (reason: string) => void }).close?.('removed');
        }
        this.notify({ type: 'changed' });
    }

    /** A link is up (or down) for a device. */
    setOnline(device: PairedDevice, link: DeviceLink, online: boolean) {
        const links = this.online.get(device.id) ?? new Set<DeviceLink>();
        if (online) {
            links.add(link);
            this.bridge.attach(link);
        } else {
            links.delete(link);
            this.bridge.detach(link);
        }
        if (links.size) {
            this.online.set(device.id, links);
        } else {
            this.online.delete(device.id);
        }
        this.seen(device);
        this.notify({ type: 'changed' });
    }

    seen(device: PairedDevice) {
        this.store.updateConnections((connections) => {
            const stored = connections.devices.find((candidate) => candidate.id === device.id);
            if (stored) {
                stored.lastSeenAt = Date.now();
            }
        });
    }

    /**
     * Once, the first time it starts: carry over an earlier local server's
     * setup from ~/.hand (the app's previous device server), so its devices
     * reconnect without pairing again and speech keeps working. Devices
     * written for it look for it as hexi.local, so that becomes the name.
     */
    private carryOverEarlierSetup() {
        if (this.store.connections().migrated) {
            return;
        }
        const home = process.env.HAND_HOME ?? path.join(os.homedir(), '.hand');
        let devices: Array<{ id?: string; person_id?: string | null }> = [];
        try {
            const file = JSON.parse(fs.readFileSync(path.join(home, 'data', 'store.json'), 'utf8')) as {
                devices?: typeof devices;
            };
            devices = file.devices ?? [];
        } catch {
            // No earlier setup.
        }
        // Paired devices only (bound to a person); not its built-in simulators.
        const paired = devices.filter((device) => device.id && device.person_id && !device.id.startsWith('hand-sim'));
        const voiceKey = earlierOpenAiKey(home);
        this.store.updateConnections((connections) => {
            connections.migrated = true;
            const known = new Set(connections.devices.map((device) => device.firmwareId));
            for (const device of paired.filter((candidate) => !known.has(candidate.id!))) {
                connections.devices.push({
                    id: randomUUID(),
                    name: `Device ${device.id!.slice(-4)}`,
                    kind: 'device',
                    keyHash: null,
                    firmwareId: device.id!,
                    createdAt: Date.now(),
                    lastSeenAt: null,
                });
            }
            if (paired.length && connections.name === 'agent-controller') {
                connections.name = 'hexi';
            }
            connections.voiceApiKey ??= voiceKey;
        });
        if (paired.length || voiceKey) {
            console.log(`[connections] carried over ${paired.length} device(s)${voiceKey ? ' and a speech key' : ''} from ${home}`);
        }
    }

    private addDevice(ask: { name: string; kind: string }, key: string, firmwareId?: string): PairedDevice {
        const device: PairedDevice = {
            id: randomUUID(),
            name: ask.name,
            kind: ask.kind,
            keyHash: hashKey(key),
            firmwareId: firmwareId ?? null,
            createdAt: Date.now(),
            lastSeenAt: null,
        };
        this.store.updateConnections((connections) => {
            if (firmwareId) {
                // A re-paired device replaces its old record.
                connections.devices = connections.devices.filter((candidate) => candidate.firmwareId !== firmwareId);
            }
            connections.devices.push(device);
        });
        this.notify({ type: 'changed' });
        return device;
    }

    private describe(device: PairedDevice): ConnectionDevice {
        return {
            id: device.id,
            name: device.name,
            kind: device.kind,
            online: this.online.has(device.id),
            createdAt: device.createdAt,
            lastSeenAt: device.lastSeenAt,
        };
    }

    // ── HTTP (scripts and integrations) ──────────────────────────────────

    private async http(req: http.IncomingMessage, res: http.ServerResponse) {
        const url = new URL(req.url ?? '/', 'http://localhost');
        const reply = (status: number, body: unknown) => {
            res.writeHead(status, { 'content-type': 'application/json' });
            res.end(JSON.stringify(body));
        };
        if (req.method === 'GET' && url.pathname === '/') {
            reply(200, {
                service: 'agent-controller-connections',
                connect: '/connect',
                device_protocol: '/device',
                message: 'POST /v1/message',
                docs: 'docs/connections.md in the agent-controller repo',
            });
            return;
        }
        if (!url.pathname.startsWith('/v1/')) {
            reply(404, { error: 'not_found' });
            return;
        }
        const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? '')?.[1]?.trim();
        const device = bearer ? this.byKey(bearer) : null;
        if (!device) {
            reply(401, { error: 'unauthorized', message: 'Send Authorization: Bearer <key> (create one in Settings → Connections).' });
            return;
        }
        this.seen(device);
        if (req.method === 'GET' && url.pathname === '/v1/status') {
            reply(200, { overlord: this.bridge.state });
            return;
        }
        if (req.method !== 'POST' || url.pathname !== '/v1/message') {
            reply(404, { error: 'not_found' });
            return;
        }
        let body: { text?: unknown; spoken?: unknown };
        try {
            body = JSON.parse(await readBody(req)) as typeof body;
        } catch {
            reply(400, { error: 'bad_json' });
            return;
        }
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        if (!text) {
            reply(400, { error: 'text_required' });
            return;
        }
        const link: DeviceLink = {
            name: device.name,
            kind: device.kind,
            spoken: body.spoken === true,
            state: () => {},
            replyDelta: () => {},
            replyDone: () => {},
            action: () => {},
            failed: () => {},
        };
        try {
            const result = await this.bridge.ask(link, text);
            reply(200, result);
        } catch (caught) {
            if (caught instanceof OverlordBusyError) {
                reply(409, { error: 'busy', message: caught.message });
            } else {
                reply(500, { error: 'failed', message: caught instanceof Error ? caught.message : String(caught) });
            }
        }
    }
}

function readBody(req: http.IncomingMessage, limit = 64 * 1024): Promise<string> {
    return new Promise((resolve, reject) => {
        let size = 0;
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > limit) {
                reject(new Error('too large'));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        req.on('error', reject);
    });
}

function lanAddresses(): string[] {
    return Object.values(os.networkInterfaces())
        .flat()
        .filter((entry): entry is os.NetworkInterfaceInfo => Boolean(entry && entry.family === 'IPv4' && !entry.internal))
        .map((entry) => entry.address);
}

/** The OpenAI key in an earlier local server's .env, if any. */
function earlierOpenAiKey(home: string): string | null {
    try {
        const env = fs.readFileSync(path.join(home, '.env'), 'utf8');
        // Within its own line: an empty value mustn't pick up the next line.
        const value = /^[ \t]*OPENAI_API_KEY[ \t]*=[ \t]*"?([^"\n#]*)"?/m.exec(env)?.[1]?.trim();
        // A template's placeholder ("sk-...") isn't a key.
        return value && !value.includes('...') ? value : null;
    } catch {
        return null;
    }
}

/** A network name: lower case letters, digits and hyphens (what .local names allow). */
function cleanName(name: string): string {
    return name.trim().toLowerCase().replace(/\.local$/, '').replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 63);
}

/**
 * Let devices find the server by name: <name>.local, and the
 * _agent-controller._tcp service. Also _<name>._tcp for the original device
 * protocol, which is how firmware written for it looks for its server.
 */
function advertise(name: string, port: number): () => void {
    const bonjour = new Bonjour(undefined, (caught: Error) => {
        console.warn(`[connections] mdns: ${caught.message}`);
    });
    const host = `${name}.local`;
    bonjour.publish({ name, type: 'agent-controller', protocol: 'tcp', port, host, txt: { path: '/connect' } });
    // Service types are at most 15 characters.
    bonjour.publish({ name: `${name} (device protocol)`, type: name.slice(0, 15), protocol: 'tcp', port, host, txt: { path: '/device' } });
    return () => {
        bonjour.unpublishAll();
        bonjour.destroy();
    };
}
