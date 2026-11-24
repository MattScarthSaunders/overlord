import './load-env.js';
import http from 'node:http';
import express from 'express';
import cors from 'cors';
import { WebSocketServer, type WebSocket } from 'ws';
import { seedPilot, store } from '@hand/store';
import { createAdminRouter } from './admin-api.js';
import { createPortalRouter } from './portal-api.js';
import { config, refreshConfig } from './config.js';
import { DeviceSessionHub } from './device-sessions.js';
import { advertiseGateway } from './mdns.js';
import { attachDeviceSocket } from './ws-handler.js';

export type StopFn = () => Promise<void>;

let running: StopFn | null = null;

export async function startGateway(): Promise<StopFn> {
    if (running) {
        return running;
    }
    refreshConfig();
    const storePath = store.enablePersistence();
    console.log(`[gateway] state in ${storePath}`);
    const seed = seedPilot(store);
    console.log(`[gateway] seeded pilot ${seed.email} device=${seed.deviceId}`);
    let stopMdns = () => {};
    const hub = new DeviceSessionHub();
    const app = express();
    app.use(cors());
    app.use(express.json({ limit: '2mb' }));
    app.get('/', (_req, res) => {
        res.json({
            service: 'hand-gateway',
            ws: `ws://localhost:${config.port}/device`,
            admin: `http://localhost:${config.port}/admin`,
            portal: `http://localhost:${config.port}/portal`,
            seed,
        });
    });
    app.use('/admin', createAdminRouter(hub));
    app.use('/portal', createPortalRouter());
    app.use('/v1', createAdminRouter(hub));
    const server = http.createServer(app);
    const wss = new WebSocketServer({ server, path: '/device' });
    const alive = new WeakSet<WebSocket>();
    wss.on('connection', (ws, req) => {
        alive.add(ws);
        ws.on('pong', () => alive.add(ws));
        attachDeviceSocket(hub, ws, req);
    });
    const pingDevices = setInterval(() => {
        for (const ws of wss.clients) {
            if (!alive.has(ws)) {
                ws.terminate();
                continue;
            }
            alive.delete(ws);
            ws.ping();
        }
    }, 15_000);
    const pingHub = setInterval(() => hub.pingAll(), 30_000);
    await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(config.port, config.host, () => {
            server.off('error', reject);
            resolve();
        });
    });
    console.log(`[gateway] http://${config.host}:${config.port}`);
    console.log(`[gateway] device ws ws://127.0.0.1:${config.port}/device?device_id=${seed.deviceId}`);
    console.log(
        `[gateway] tts model=${config.ttsModel} voice=${config.ttsVoice} speed=${config.ttsSpeed} `
            + `instructions=${JSON.stringify(config.ttsInstructions.slice(0, 80))}…`,
    );
    stopMdns = advertiseGateway(config.port);
    const stop: StopFn = async () => {
        clearInterval(pingDevices);
        clearInterval(pingHub);
        stopMdns();
        store.flush();
        for (const ws of wss.clients) {
            ws.close();
        }
        wss.close();
        await new Promise<void>((resolve) => {
            server.close(() => resolve());
        });
        if (running === stop) {
            running = null;
        }
    };
    running = stop;
    return stop;
}
