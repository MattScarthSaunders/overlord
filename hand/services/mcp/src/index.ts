import './load-env.js';
import http from 'node:http';
import express from 'express';
import cors from 'cors';
import { config, refreshConfig } from './config.js';
import { cancelPending, confirmPending, executeTool, listAggregatedTools } from './tools.js';

export type StopFn = () => Promise<void>;

let running: StopFn | null = null;

export async function startMcp(): Promise<StopFn> {
    if (running) {
        return running;
    }
    refreshConfig();
    const app = express();
    app.use(cors());
    app.use(express.json({ limit: '1mb' }));
    app.get('/health', (_req, res) => {
        res.json({
            ok: true,
            service: 'hand-mcp',
            hotel_mcp: config.hotelMcpUrl,
            a3_org_mcp: config.a3OrgMcpUrl || null,
            wiki_mcp: config.wikiToken ? config.wikiMcpUrl : null,
            slack: Boolean(config.slackBotToken),
            calendar: Boolean(config.googleClientId && config.googleClientSecret),
        });
    });
    app.get('/v1/tools', async (req, res) => {
        const credentials = {
            a3: String(req.headers['x-hand-a3'] ?? ''),
            hotel: String(req.headers['x-hand-hotel'] ?? ''),
        };
        const tools = await listAggregatedTools(credentials);
        res.json({
            tools: tools.map(({ name, description, flags, inputSchema, tier, confirm }) => ({
                name,
                description,
                flags,
                inputSchema,
                tier,
                confirm,
            })),
        });
    });
    app.post('/v1/tools', async (req, res) => {
        const credentials = (req.body?.credentials ?? {}) as Record<string, string>;
        const tools = await listAggregatedTools(credentials);
        res.json({
            tools: tools.map(({ name, description, flags, inputSchema, tier, confirm }) => ({
                name,
                description,
                flags,
                inputSchema,
                tier,
                confirm,
            })),
        });
    });
    app.post('/v1/call', async (req, res) => {
        const { person_id, tool, args, credentials, channel } = req.body ?? {};
        if (!person_id || !tool) {
            return res.status(400).json({ error: 'person_id and tool required' });
        }
        const result = await executeTool({
            person_id,
            tool,
            args: args ?? {},
            credentials: credentials ?? {},
            channel: channel === 'slack' ? 'slack' : 'device',
        });
        res.json(result);
    });
    app.post('/v1/confirm', async (req, res) => {
        const { person_id, pending_id, credentials } = req.body ?? {};
        if (!person_id || !pending_id) {
            return res.status(400).json({ error: 'person_id and pending_id required' });
        }
        res.json(await confirmPending({
            person_id,
            pending_id,
            credentials: credentials ?? {},
        }));
    });
    app.post('/v1/cancel', async (req, res) => {
        const { person_id, pending_id } = req.body ?? {};
        if (!person_id || !pending_id) {
            return res.status(400).json({ error: 'person_id and pending_id required' });
        }
        res.json({ cancelled: await cancelPending(person_id, pending_id) });
    });
    const server = http.createServer(app);
    await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(config.port, config.host, () => {
            server.off('error', reject);
            resolve();
        });
    });
    console.log(`[mcp] http://${config.host}:${config.port}`);
    console.log(`[mcp] hotel upstream ${config.hotelMcpUrl}`);
    console.log(`[mcp] a3 org ${config.a3OrgMcpUrl}`);
    console.log(`[mcp] wiki ${config.wikiToken ? config.wikiMcpUrl : '(not configured)'}`);
    console.log(`[mcp] slack ${config.slackBotToken ? 'bot configured' : '(not configured)'}`);
    const stop: StopFn = async () => {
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
