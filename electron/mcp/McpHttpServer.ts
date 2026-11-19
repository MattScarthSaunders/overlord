import http from 'node:http';
import type { ControllerService } from '../ControllerService.js';
import {
    TOOL_DEFS,
    callTool,
    toolResult,
} from './AgentControllerTools.js';

export type McpHttpServerOptions = {
    port: number;
};

type JsonRpcRequest = {
    jsonrpc?: string;
    id?: string | number | null;
    method?: string;
    params?: Record<string, unknown>;
};

export class McpHttpServer {

    private readonly service: ControllerService;
    private readonly port: number;
    private server: http.Server | null = null;

    constructor(service: ControllerService, options: McpHttpServerOptions) {
        this.service = service;
        this.port = options.port;
    }

    start(): Promise<void> {
        if (this.server) {
            return Promise.resolve();
        }
        const server = http.createServer((req, res) => {
            void this.handleRequest(req, res);
        });
        this.server = server;
        return new Promise((resolve, reject) => {
            server.once('error', reject);
            server.listen(this.port, '127.0.0.1', () => {
                server.removeListener('error', reject);
                console.log(`[mcp] listening on http://127.0.0.1:${this.port}/mcp`);
                resolve();
            });
        });
    }

    stop(): Promise<void> {
        const server = this.server;
        if (!server) {
            return Promise.resolve();
        }
        this.server = null;
        return new Promise((resolve, reject) => {
            server.close((error) => {
                if (error) {
                    reject(error);
                    return;
                }
                resolve();
            });
        });
    }

    private async handleRequest(
        req: http.IncomingMessage,
        res: http.ServerResponse,
    ): Promise<void> {
        if (req.method === 'OPTIONS') {
            res.writeHead(204, corsHeaders());
            res.end();
            return;
        }
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        if (url.pathname !== '/mcp') {
            res.writeHead(404, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: 'not found' }));
            return;
        }
        if (req.method !== 'POST') {
            res.writeHead(405, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: 'method not allowed' }));
            return;
        }
        if (!this.isAuthorized(req)) {
            res.writeHead(401, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: 'unauthorized' }));
            return;
        }
        let body: JsonRpcRequest;
        try {
            body = JSON.parse(await readBody(req)) as JsonRpcRequest;
        } catch {
            writeJsonRpc(res, null, undefined, {
                code: -32700,
                message: 'Parse error',
            });
            return;
        }
        const id = body.id ?? null;
        try {
            const result = await this.dispatch(body);
            writeJsonRpc(res, id, result);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            writeJsonRpc(res, id, undefined, {
                code: -32000,
                message,
            });
        }
    }

    private isAuthorized(req: http.IncomingMessage): boolean {
        const header = req.headers.authorization ?? '';
        const prefix = 'Bearer ';
        const bearerToken = header.startsWith(prefix)
            ? header.slice(prefix.length).trim()
            : null;
        return this.service.isMcpAuthorized(bearerToken);
    }

    private async dispatch(body: JsonRpcRequest): Promise<unknown> {
        const method = body.method ?? '';
        const params = body.params ?? {};
        if (method === 'initialize') {
            return {
                protocolVersion: '2025-03-26',
                capabilities: {
                    tools: {},
                },
                serverInfo: {
                    name: 'agent-controller',
                    version: '0.1.0',
                },
            };
        }
        if (method === 'notifications/initialized') {
            return {};
        }
        if (method === 'tools/list') {
            return { tools: TOOL_DEFS };
        }
        if (method === 'tools/call') {
            const name = params.name;
            if (typeof name !== 'string') {
                throw new Error('tools/call requires name');
            }
            const args =
                params.arguments && typeof params.arguments === 'object'
                    ? (params.arguments as Record<string, unknown>)
                    : {};
            const data = await callTool(this.service, name, args);
            return toolResult(data);
        }
        throw new Error(`Method not found: ${method}`);
    }

}

function corsHeaders(): Record<string, string> {
    return {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version',
        'access-control-allow-methods': 'POST, OPTIONS',
    };
}

function writeJsonRpc(
    res: http.ServerResponse,
    id: string | number | null,
    result?: unknown,
    error?: { code: number; message: string },
): void {
    const payload: Record<string, unknown> = {
        jsonrpc: '2.0',
        id,
    };
    if (error) {
        payload.error = error;
    } else {
        payload.result = result;
    }
    res.writeHead(200, {
        'content-type': 'application/json',
        ...corsHeaders(),
    });
    res.end(JSON.stringify(payload));
}

function readBody(req: http.IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => {
            chunks.push(chunk);
        });
        req.on('end', () => {
            resolve(Buffer.concat(chunks).toString('utf8'));
        });
        req.on('error', reject);
    });
}
