import { type ChildProcess, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import type { OverlordAccess, OverlordChatEntry, OverlordEvent } from '../Api.js';
import { cleanEnv, shellQuote } from '../TerminalManager.js';
import { type OverlordHarness, overlordServerName } from './OverlordHarness.js';
import { approvalToolName } from './OverlordTools.js';

const maxEntries = 300;

/**
 * Runs the overlord: each message is one headless CLI run in the harness
 * folder that resumes the same session, streamed back as chat entries.
 */
export class OverlordAgent {

    private entries: OverlordChatEntry[] = [];
    private child: ChildProcess | null = null;
    private stopped = false;
    /** The entry streamed text currently goes into (null: start a new one). */
    private speaking: OverlordChatEntry | null = null;
    /** Said unprompted since his last request (see announce). */
    private aside: string | null = null;

    constructor(
        private readonly harness: OverlordHarness,
        private readonly emit: (event: OverlordEvent) => void,
        private readonly extraEnv: () => Record<string, string> = () => ({}),
    ) {
        this.entries = this.loadChat();
    }

    get busy(): boolean {
        return this.child !== null;
    }

    history(): { entries: OverlordChatEntry[]; busy: boolean } {
        return { entries: this.entries, busy: this.busy };
    }

    /** Record something the overlord did in the app (called by its tools). */
    noteAction(text: string) {
        this.speaking = null;
        this.push('action', text);
    }

    /**
     * Say something unprompted (a level-up), written out a few words at a
     * time as if spoken. It isn't part of his model session, so it's passed
     * along with the next request for him to know he said it.
     */
    announce(text: string) {
        this.aside = this.aside ? `${this.aside}\n\n${text}` : text;
        const words = text.match(/\S+\s*/g) ?? [];
        if (!words.length) {
            return;
        }
        const entry = this.push('overlord', words.shift()!);
        const timer = setInterval(() => {
            const next = words.splice(0, 2).join('');
            if (!next) {
                clearInterval(timer);
                this.saveChat();
                return;
            }
            entry.text += next;
            this.emit({ type: 'append', id: entry.id, text: next });
        }, 110);
    }

    /**
     * One request. `via`: the connected device it came from (shown with it in
     * the chat); `context`: a note for him alone, e.g. that the reply will be
     * spoken aloud.
     */
    async send(text: string, from: { via?: string; context?: string } = {}): Promise<void> {
        const said = text.trim();
        if (!said) {
            return;
        }
        const notes = [
            this.aside ? `(Before this, unprompted, you told the user: "${this.aside}")` : '',
            from.context ?? '',
        ].filter(Boolean);
        const prompt = notes.length ? `${notes.join('\n\n')}\n\n${said}` : said;
        if (this.busy) {
            throw new Error('The overlord is still busy with your last request.');
        }
        const config = this.harness.config();
        if (!config.configured) {
            throw new Error('Choose a provider for the overlord first.');
        }
        this.harness.install();
        this.aside = null;
        this.push('user', said, from.via);
        this.speaking = null;
        this.stopped = false;
        this.emit({ type: 'busy', busy: true });
        try {
            const ok = await this.run(prompt, false);
            if (!ok && !this.stopped && this.harness.sessionId()) {
                // The saved session may be gone (deleted, other machine): start fresh once.
                this.harness.setSessionId(null);
                await this.run(prompt, true);
            }
        } finally {
            this.child = null;
            this.speaking = null;
            this.saveChat();
            this.emit({ type: 'busy', busy: false });
        }
    }

    stop() {
        this.stopped = true;
        this.child?.kill('SIGINT');
    }

    reset() {
        this.stop();
        this.harness.setSessionId(null);
        this.entries = [];
        this.saveChat();
        this.emit({ type: 'reset' });
    }

    /** One CLI run. Resolves false when it failed without saying anything useful. */
    private run(prompt: string, isRetry: boolean): Promise<boolean> {
        const config = this.harness.config();
        const { command, args, stdin } = config.provider === 'claude'
            ? this.claudeCommand(prompt, config.model, config.access)
            : this.cursorCommand(prompt, config.model, config.access);
        const shell = process.env.SHELL || '/bin/zsh';
        const commandLine = ['exec', command, ...args].map(shellQuote).join(' ');
        const child = spawn(shell, ['-l', '-c', commandLine], {
            cwd: this.harness.dir,
            env: { ...cleanEnv(), ...this.extraEnv() },
            stdio: ['pipe', 'pipe', 'pipe'],
        });
        this.child = child;
        if (stdin !== null) {
            child.stdin.end(stdin);
        } else {
            child.stdin.end();
        }
        let buffered = '';
        let stderr = '';
        let reportedError = false;
        let saidSomething = false;
        let sessionMissing = false;
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', (chunk: string) => {
            buffered += chunk;
            let newline = buffered.indexOf('\n');
            while (newline !== -1) {
                const line = buffered.slice(0, newline).trim();
                buffered = buffered.slice(newline + 1);
                newline = buffered.indexOf('\n');
                if (!line) {
                    continue;
                }
                let event: Record<string, unknown>;
                try {
                    event = JSON.parse(line) as Record<string, unknown>;
                } catch {
                    continue;
                }
                const outcome = config.provider === 'claude'
                    ? this.onClaudeEvent(event)
                    : this.onCursorEvent(event);
                saidSomething ||= outcome === 'text';
                sessionMissing ||= outcome === 'no-session';
                if (outcome === 'error') {
                    reportedError = true;
                }
            }
        });
        child.stderr.setEncoding('utf8');
        child.stderr.on('data', (chunk: string) => {
            stderr = (stderr + chunk).slice(-4000);
        });
        return new Promise((resolve) => {
            child.on('error', (error) => {
                this.push('error', `Couldn't start the overlord: ${error.message}`);
                resolve(true);
            });
            child.on('close', (code) => {
                if (this.stopped) {
                    this.push('error', 'Stopped.');
                    resolve(true);
                    return;
                }
                if (sessionMissing && !isRetry) {
                    // Resumed a session that was never saved (e.g. its first
                    // run was stopped before it got going): start fresh.
                    resolve(false);
                    return;
                }
                if (code === 0 || reportedError || saidSomething) {
                    resolve(true);
                    return;
                }
                if (!isRetry && this.harness.sessionId()) {
                    resolve(false);
                    return;
                }
                const detail = lastLines(stderr) || `exited with code ${code}`;
                const hint = code === 127
                    ? ` Is the ${config.provider === 'claude' ? 'claude' : 'cursor-agent'} CLI installed?`
                    : '';
                this.push('error', `The overlord failed: ${detail}.${hint}`);
                resolve(true);
            });
        });
    }

    private claudeCommand(prompt: string, model: string, access: OverlordAccess) {
        let sessionArgs: string[];
        const sessionId = this.harness.sessionId();
        if (sessionId) {
            sessionArgs = ['--resume', sessionId];
        } else {
            const fresh = randomUUID();
            this.harness.setSessionId(fresh);
            sessionArgs = ['--session-id', fresh];
        }
        return {
            command: 'claude',
            args: [
                '-p',
                '--output-format', 'stream-json',
                '--verbose',
                '--include-partial-messages',
                ...(access === 'app'
                    ? [
                        // Only the overlord's own prompt, settings and tools: no
                        // user plugins or global instructions (keeps turns cheap).
                        '--system-prompt-file', this.harness.instructionsPath,
                        '--setting-sources', 'project',
                        '--strict-mcp-config',
                        '--mcp-config', this.harness.claudeMcpPath,
                        '--tools', '',
                        '--allowedTools', `mcp__${overlordServerName}`,
                    ]
                    : [
                        // Claude Code as the user has it (settings, plugins,
                        // skills, MCP servers, claude.ai connectors), plus the
                        // overlord's instructions and app tools.
                        '--append-system-prompt-file', this.harness.instructionsPath,
                        '--setting-sources', 'user,project',
                        '--mcp-config', this.harness.claudeMcpPath,
                        '--allowedTools', ...claudeFullAccessTools,
                        // Headless: whatever isn't already allowed is put to the
                        // app (connectors yes, commands and edits no).
                        '--permission-prompt-tool', `mcp__${overlordServerName}__${approvalToolName}`,
                    ]),
                ...(model ? ['--model', model] : []),
                ...sessionArgs,
            ],
            // Prompt on stdin: --tools/--allowedTools take several values.
            stdin: prompt,
        };
    }

    private cursorCommand(prompt: string, model: string, access: OverlordAccess) {
        const sessionId = this.harness.sessionId();
        return {
            command: 'cursor-agent',
            args: [
                '-p',
                '--output-format', 'stream-json',
                '--stream-partial-output',
                '--trust',
                '--approve-mcps',
                // App only: tool calls run without asking, but .cursor/cli.json
                // denies everything except the overlord's tools. Full access: the
                // user's own Cursor permissions decide about shell and writes.
                ...(access === 'app' ? ['--force'] : []),
                ...(model ? ['--model', model] : []),
                ...(sessionId ? ['--resume', sessionId] : []),
                prompt,
            ],
            stdin: null,
        };
    }

    private onClaudeEvent(event: Record<string, unknown>): 'text' | 'error' | 'no-session' | null {
        const type = event.type;
        if (type === 'system' && event.subtype === 'init' && typeof event.session_id === 'string') {
            this.harness.setSessionId(event.session_id);
            return null;
        }
        if (type === 'stream_event') {
            const inner = event.event as { type?: string; delta?: { type?: string; text?: string } };
            if (inner?.type === 'content_block_delta') {
                if (inner.delta?.type === 'text_delta' && inner.delta.text) {
                    this.say(inner.delta.text);
                    return 'text';
                }
                this.emit({ type: 'thinking' });
            } else if (inner?.type === 'content_block_start') {
                // A new text block after a tool call starts a new message.
                this.speaking = null;
                this.emit({ type: 'thinking' });
                const block = (inner as { content_block?: { type?: string; name?: string } }).content_block;
                if (block?.type === 'tool_use' && block.name) {
                    this.noteOutsideTool(block.name);
                }
            }
            return null;
        }
        if (type === 'result' && event.is_error) {
            if (event.subtype === 'error_during_execution' && event.num_turns === 0 && this.harness.sessionId()) {
                // "No conversation found with session ID": the resumed session doesn't exist.
                return 'no-session';
            }
            const message = typeof event.result === 'string' && event.result
                ? event.result
                : String(event.subtype ?? 'error');
            this.push('error', message);
            return 'error';
        }
        return null;
    }

    private onCursorEvent(event: Record<string, unknown>): 'text' | 'error' | null {
        const type = event.type;
        if (typeof event.session_id === 'string' && event.session_id !== this.harness.sessionId()) {
            this.harness.setSessionId(event.session_id);
        }
        if (type === 'thinking') {
            this.emit({ type: 'thinking' });
            return null;
        }
        if (type === 'assistant') {
            // With partial output each chunk carries a timestamp; the final
            // message without one repeats the whole text, so skip it.
            if (event.timestamp_ms === undefined) {
                return null;
            }
            const message = event.message as { content?: Array<{ type?: string; text?: string }> };
            const text = (message?.content ?? [])
                .filter((part) => part.type === 'text' && part.text)
                .map((part) => part.text)
                .join('');
            if (text) {
                this.say(text);
                return 'text';
            }
            return null;
        }
        if (type === 'tool_call') {
            this.speaking = null;
            this.emit({ type: 'thinking' });
            if (event.subtype === 'started') {
                this.noteOutsideTool(cursorToolName(event.tool_call));
            }
            return null;
        }
        if (type === 'result' && event.is_error) {
            this.push('error', typeof event.result === 'string' ? event.result : 'The overlord failed.');
            return 'error';
        }
        return null;
    }

    /**
     * Show tools from beyond the app in the chat (app tools describe their own
     * actions). Housekeeping tools like ToolSearch are left out.
     */
    private noteOutsideTool(name: string | null) {
        if (!name || name.startsWith(`mcp__${overlordServerName}__`) || quietTools.test(name)) {
            return;
        }
        this.push('action', describeTool(name));
    }

    /** Stream text into the current overlord message. */
    private say(text: string) {
        if (!this.speaking) {
            this.speaking = this.push('overlord', text.replace(/^\s+/, ''));
            return;
        }
        this.speaking.text += text;
        this.emit({ type: 'append', id: this.speaking.id, text });
    }

    private push(role: OverlordChatEntry['role'], text: string, via?: string): OverlordChatEntry {
        const entry: OverlordChatEntry = { id: randomUUID(), role, text, at: Date.now(), ...(via ? { via } : {}) };
        this.entries.push(entry);
        if (this.entries.length > maxEntries) {
            this.entries.splice(0, this.entries.length - maxEntries);
        }
        this.emit({ type: 'entry', entry });
        if (role !== 'overlord') {
            this.saveChat();
        }
        return entry;
    }

    private loadChat(): OverlordChatEntry[] {
        try {
            const parsed = JSON.parse(fs.readFileSync(this.harness.chatPath, 'utf8')) as unknown;
            return Array.isArray(parsed) ? parsed as OverlordChatEntry[] : [];
        } catch {
            return [];
        }
    }

    private saveChat() {
        try {
            fs.mkdirSync(this.harness.dir, { recursive: true });
            fs.writeFileSync(this.harness.chatPath, JSON.stringify(this.entries, null, 1));
        } catch {
            // The chat log is a convenience; never fail a turn over it.
        }
    }

}

function lastLines(text: string): string {
    return text.trim().split('\n').slice(-3).join(' ').trim().slice(0, 400);
}

/** With full access, these run without asking; MCP tools go via the approval tool. */
const claudeFullAccessTools = [
    `mcp__${overlordServerName}`,
    'ToolSearch',
    'Read',
    'Glob',
    'Grep',
    'WebSearch',
    'WebFetch',
];

/** Housekeeping (finding tools, to-do lists) isn't worth a line in the chat. */
const quietTools = /^(ToolSearch|TodoWrite|updateTodosToolCall|getMcpToolsToolCall|listMcpResourcesToolCall)$/;

/**
 * "mcp__claude_ai_Slack__slack_read_channel" → "Slack: read channel";
 * "Bash" → "Tool: bash". (Noted when a call starts, before it is allowed.)
 */
function describeTool(name: string): string {
    const mcp = /^mcp__(.+?)__(.+)$/.exec(name);
    if (mcp) {
        const server = mcp[1]!.replace(/^claude_ai_/, '').replace(/^plugin_[^_]+_/, '').replace(/_/g, ' ');
        const lower = server.toLowerCase();
        const tool = mcp[2]!.replace(new RegExp(`^${lower}_`, 'i'), '').replace(/_/g, ' ');
        return `${server}: ${tool}`;
    }
    return `Tool: ${name.replace(/ToolCall$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()}`;
}

/** Cursor's tool_call events hold one key naming the tool (e.g. readToolCall, mcpToolCall). */
function cursorToolName(toolCall: unknown): string | null {
    if (!toolCall || typeof toolCall !== 'object') {
        return null;
    }
    const [key, value] = Object.entries(toolCall as Record<string, unknown>)[0] ?? [];
    if (!key) {
        return null;
    }
    if (key === 'mcpToolCall' && value && typeof value === 'object') {
        const args = (value as { args?: { providerIdentifier?: string; toolName?: string; name?: string } }).args;
        const server = args?.providerIdentifier;
        const tool = args?.toolName ?? args?.name;
        if (server && tool) {
            return `mcp__${server}__${tool}`;
        }
    }
    return key;
}
