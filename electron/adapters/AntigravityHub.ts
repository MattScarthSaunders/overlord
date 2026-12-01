import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * The Antigravity app's local server. While Antigravity runs, its language
 * server listens on localhost and writes where (and the CSRF token it wants
 * on every request) to `~/.gemini/antigravity/daemon/hub_<port>.json`, only
 * readable by the user. Requests are Connect JSON POSTs.
 *
 * `product.v1.ConversationService` is Antigravity's documented API for
 * conversations (its built-in "conversations" skill). Reading a
 * conversation's steps, sending one a message and the quota come from the
 * language server's own service, which the app itself uses.
 */

const requestTimeoutMs = 10_000;

/** One step of a conversation, as much of it as the app reads. */
export type AntigravityStep = {
    type?: string;
    status?: string;
    metadata?: { createdAt?: string };
    userInput?: { items?: Array<{ text?: string }>; userResponse?: string };
    plannerResponse?: {
        response?: string;
        modifiedResponse?: string;
        toolCalls?: Array<{ name?: string; argumentsJson?: string }>;
    };
    errorMessage?: { error?: { shortError?: string; userErrorMessage?: string } };
    [key: string]: unknown;
};

export type AntigravityConversation = {
    id: string;
    metadata?: { createTime?: string; projectId?: string; parentConversationId?: string };
    annotations?: { title?: string; archived?: boolean };
    state?: { summary?: string; runState?: string; updateTime?: string };
};

export type AntigravityQuota = {
    label?: string;
    modelId?: string;
    quotaInfo?: { remainingFraction?: number; resetTime?: string };
};

/** Antigravity isn't running (or hasn't said where it listens). */
export class AntigravityClosed extends Error {
    constructor() {
        super('Open Antigravity: its conversations are reached through the app.');
    }
}

type Hub = { port: number; csrfToken: string };

export function antigravityHome(): string {
    return path.join(process.env.ANTIGRAVITY_GEMINI_DIR || path.join(os.homedir(), '.gemini'), 'antigravity');
}

export class AntigravityHub {

    /** Is the app running (as far as its hub file says)? */
    isOpen(): boolean {
        return findHub() !== null;
    }

    async listConversations(): Promise<AntigravityConversation[]> {
        const conversations: AntigravityConversation[] = [];
        let pageToken: string | undefined;
        // A few pages is plenty for the camps.
        for (let page = 0; page < 5; page += 1) {
            const body = await this.call<{ conversations?: AntigravityConversation[]; nextPageToken?: string }>(
                'product.v1.ConversationService/ListConversations',
                { pageSize: 100, ...(pageToken ? { pageToken } : {}) },
            );
            conversations.push(...(body.conversations ?? []));
            pageToken = body.nextPageToken || undefined;
            if (!pageToken) {
                break;
            }
        }
        return conversations;
    }

    async getConversation(id: string): Promise<AntigravityConversation> {
        return this.call('product.v1.ConversationService/GetConversation', { conversationId: id });
    }

    /** A new, empty conversation (it shows in the Antigravity app straight away). */
    async createConversation(title: string): Promise<AntigravityConversation> {
        const body = await this.call<{ conversation?: AntigravityConversation }>(
            'product.v1.ConversationService/CreateConversation',
            { title, tags: ['overlord'] },
        );
        if (!body.conversation?.id) {
            throw new Error("Antigravity didn't make the conversation.");
        }
        return body.conversation;
    }

    async steps(id: string): Promise<AntigravityStep[]> {
        const body = await this.call<{ steps?: AntigravityStep[] }>(
            'exa.language_server_pb.LanguageServerService/GetCascadeTrajectorySteps',
            { cascadeId: id },
        );
        return body.steps ?? [];
    }

    /** Send the user's message, as typed in the app. */
    async send(id: string, text: string): Promise<void> {
        await this.call('exa.language_server_pb.LanguageServerService/SendUserCascadeMessage', {
            cascadeId: id,
            items: [{ text }],
        });
    }

    /** Each model's quota: how much is left (0-1) and when it refills. */
    async quotas(): Promise<AntigravityQuota[]> {
        const body = await this.call<{
            userStatus?: { cascadeModelConfigData?: { clientModelConfigs?: AntigravityQuota[] } };
        }>('exa.language_server_pb.LanguageServerService/GetUserStatus', {});
        return body.userStatus?.cascadeModelConfigData?.clientModelConfigs ?? [];
    }

    private async call<T>(method: string, body: unknown): Promise<T> {
        const hub = findHub();
        if (!hub) {
            throw new AntigravityClosed();
        }
        let response: Response;
        try {
            response = await fetch(`http://127.0.0.1:${hub.port}/${method}`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Connect-Protocol-Version': '1',
                    'x-antigravity-csrf-token': hub.csrfToken,
                },
                body: JSON.stringify(body),
                signal: AbortSignal.timeout(requestTimeoutMs),
            });
        } catch {
            throw new AntigravityClosed();
        }
        const text = await response.text();
        if (!response.ok) {
            let message = text;
            try {
                message = (JSON.parse(text) as { message?: string }).message ?? text;
            } catch {
                // Not JSON: say it as it came.
            }
            throw new Error(`Antigravity said ${response.status}: ${message.replace(/\s*\(error ID: [^)]*\)/, '').slice(0, 300)}`);
        }
        return (text ? JSON.parse(text) : {}) as T;
    }

}

/** The running app's hub file (the newest one whose process is alive). */
function findHub(): Hub | null {
    const dir = path.join(antigravityHome(), 'daemon');
    let names: string[];
    try {
        names = fs.readdirSync(dir).filter((name) => /^hub_\d+\.json$/.test(name));
    } catch {
        return null;
    }
    const hubs = names
        .map((name) => {
            const file = path.join(dir, name);
            try {
                const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as {
                    pid?: number;
                    httpPort?: number;
                    csrfToken?: string;
                };
                return { parsed, mtime: fs.statSync(file).mtimeMs };
            } catch {
                return null;
            }
        })
        .filter((hub): hub is NonNullable<typeof hub> => hub !== null)
        .filter(({ parsed }) => parsed.httpPort && parsed.csrfToken && (!parsed.pid || isAlive(parsed.pid)))
        .sort((a, b) => b.mtime - a.mtime);
    const hub = hubs[0]?.parsed;
    return hub ? { port: hub.httpPort!, csrfToken: hub.csrfToken! } : null;
}

function isAlive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'EPERM';
    }
}
