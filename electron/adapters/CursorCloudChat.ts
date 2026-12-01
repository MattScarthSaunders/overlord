import type { ThreadFeedEntry } from '../Api.js';
import type { TerminalProcess } from '../TerminalManager.js';

/**
 * A thread whose agent has no CLI to attach to, in the thread's terminal: a
 * Cursor cloud agent, or an Antigravity conversation. This stands in for the
 * CLI: the conversation (from the provider, kept up to date while the panel's
 * open) and a line to type the next message on, sent as the provider's own
 * app would. Replies typed in that app turn up here too: it's one
 * conversation.
 */

/** Where the conversation lives, and how to talk to it. */
export type ChatBackend = {
    /** Its name (once it has one) and whether it's working; null if unknown. */
    status: (fresh: boolean) => Promise<{ name: string | null; working: boolean } | null>;
    conversation: (fresh: boolean) => Promise<ThreadFeedEntry[]>;
    send: (text: string) => Promise<void>;
};

export type CloudChatOptions = {
    title: string;
    /** Where it runs, said under the title. */
    where: string;
    /** A link to it in its app, if it has one. */
    url: string | null;
    backend: ChatBackend;
    /** Before each message: e.g. make sure this machine's worker is up. */
    prepare?: () => Promise<void>;
    /**
     * For an agent not created yet (Cursor only creates one with its first
     * message): that message goes here rather than to `backend.send`.
     */
    start?: (text: string) => Promise<void>;
    /** Said until it's started, e.g. "Type the first message to start the agent." */
    startHint?: string;
    /** Sent as soon as the chat opens (a thread started with a prompt). */
    firstMessage?: string | null;
};

const ink = {
    bold: '\x1b[1m',
    dim: '\x1b[2m',
    you: '\x1b[34m',
    error: '\x1b[31m',
    reset: '\x1b[0m',
};

// How often to look for new messages: often while the agent's working.
const busyPollMs = 3_000;
const quietPollMs = 10_000;

export class CloudChatProcess implements TerminalProcess {

    readonly pid = 0;
    private readonly dataListeners: Array<(data: string) => void> = [];
    private readonly exitListeners: Array<(event: { exitCode: number }) => void> = [];
    private cols: number;
    private input = '';
    private sending = false;
    private started: boolean;
    private stopped = false;
    private status: { name: string | null; working: boolean } | null = null;
    private shown = '';
    private shownRows = 1;
    private timer: ReturnType<typeof setTimeout> | null = null;
    private notice: string | null = null;
    private entries: ThreadFeedEntry[] = [];
    /** Couldn't read the conversation (e.g. its app is closed); shown until it can be. */
    private readError: string | null = null;

    constructor(private readonly options: CloudChatOptions, cols: number) {
        this.cols = Math.max(2, cols);
        this.started = !options.start;
        // After the listeners are attached.
        queueMicrotask(() => {
            this.draw([]);
            if (options.firstMessage?.trim()) {
                void this.submit(options.firstMessage.trim());
            } else {
                void this.refresh();
            }
        });
    }

    onData(listener: (data: string) => void) {
        this.dataListeners.push(listener);
    }

    onExit(listener: (event: { exitCode: number }) => void) {
        this.exitListeners.push(listener);
    }

    resize(cols: number) {
        this.cols = Math.max(2, cols);
    }

    kill() {
        this.stopped = true;
        if (this.timer) {
            clearTimeout(this.timer);
        }
        for (const listener of this.exitListeners) {
            listener({ exitCode: 0 });
        }
    }

    /** Keys from the terminal: a simple one-line editor. */
    write(data: string) {
        if (this.stopped || data.startsWith('\x1b')) {
            // Arrow keys and other escapes: nothing to move through.
            return;
        }
        if (data === '\r') {
            const text = this.input.trim();
            if (text && !this.sending) {
                this.input = '';
                void this.submit(text);
            }
            return;
        }
        if (data === '\x7f' || data === '\b') {
            this.input = [...this.input].slice(0, -1).join('');
        } else if (data === '\x03' || data === '\x15') {
            this.input = '';
        } else {
            // Typed or pasted text; a pasted line break is just a space here.
            const typed = data.replace(/\r\n?|\n/g, ' ').replace(/[\x00-\x1f]/g, '');
            if (!typed) {
                return;
            }
            this.input += typed;
        }
        this.redrawPrompt();
    }

    private async submit(text: string) {
        this.sending = true;
        this.notice = null;
        this.redrawPrompt();
        try {
            await this.options.prepare?.();
            if (!this.started && this.options.start) {
                await this.options.start(text);
                this.started = true;
            } else {
                await this.options.backend.send(text);
            }
        } catch (caught) {
            this.notice = caught instanceof Error ? caught.message : String(caught);
            // Give them their message back to try again.
            if (!this.input) {
                this.input = text;
            }
        } finally {
            this.sending = false;
        }
        await this.refresh(true);
    }

    private async refresh(fresh = false) {
        if (this.stopped) {
            return;
        }
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        if (this.started) {
            const { backend } = this.options;
            const [status, entries] = await Promise.all([
                backend.status(fresh).catch(() => this.status),
                backend.conversation(fresh).then((found) => {
                    this.readError = null;
                    return found;
                }, (caught: unknown) => {
                    this.readError = caught instanceof Error ? caught.message : String(caught);
                    return this.entries;
                }),
            ]);
            if (this.stopped) {
                return;
            }
            this.status = status;
            this.entries = entries;
            this.draw(entries);
        } else {
            this.draw([]);
        }
        if (this.started) {
            this.timer = setTimeout(
                () => void this.refresh(),
                this.status?.working ? busyPollMs : quietPollMs,
            );
        }
    }

    /** The whole conversation, redrawn when it changes (a message can grow while it's written). */
    private draw(entries: ThreadFeedEntry[]) {
        const { where, url } = this.options;
        // Cursor names an agent once it's going.
        const title = this.status?.name ?? this.options.title;
        let text = `${ink.bold}${title}${ink.reset}\r\n${ink.dim}${where}${url ? `\r\n${url}` : ''}${ink.reset}\r\n\r\n`;
        if (!this.started && this.options.startHint) {
            text += `${ink.dim}${this.options.startHint}${ink.reset}\r\n\r\n`;
        }
        for (const entry of entries) {
            const body = (entry.text ?? '').replace(/\r\n?|\n/g, '\r\n');
            if (!body) {
                continue;
            }
            text += entry.role === 'user'
                ? `${ink.you}> ${body}${ink.reset}\r\n\r\n`
                : `${body}\r\n\r\n`;
        }
        for (const notice of [this.readError, this.notice]) {
            if (notice) {
                text += `${ink.error}${notice.replace(/\r\n?|\n/g, '\r\n')}${ink.reset}\r\n\r\n`;
            }
        }
        if (text === this.shown) {
            return;
        }
        this.shown = text;
        // Clear the screen and its scrollback, then write it all again.
        this.emit(`\x1b[2J\x1b[3J\x1b[H${text}`);
        this.shownRows = 1;
        this.emit(this.promptLine());
    }

    private prompt(): string {
        if (this.sending) {
            return 'sending… ';
        }
        if (this.status?.working) {
            return 'working · › ';
        }
        return '› ';
    }

    private promptLine(): string {
        const prompt = this.prompt();
        const length = [...prompt].length + [...this.input].length;
        this.shownRows = Math.max(1, Math.ceil(length / this.cols));
        return `${ink.dim}${prompt}${ink.reset}${this.input}`;
    }

    private redrawPrompt() {
        const up = this.shownRows > 1 ? `\x1b[${this.shownRows - 1}A` : '';
        this.emit(`\r${up}\x1b[J${this.promptLine()}`);
    }

    private emit(data: string) {
        for (const listener of this.dataListeners) {
            listener(data);
        }
    }

}
