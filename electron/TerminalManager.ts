import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import type { IPty } from 'node-pty';
import type { TerminalDataEvent, TerminalExitEvent, TerminalOpenResult } from './Api.js';

// node-pty is a native CommonJS module; load it with require so the ESM main
// bundle doesn't try to inline it.
const require = createRequire(import.meta.url);
const pty = require('node-pty') as typeof import('node-pty');

// Keep enough output to redraw the agent's screen (and some scrollback) when
// the panel is reopened.
const maxBufferChars = 2 * 1024 * 1024;

export type TerminalLaunch = {
    command: string;
    args: string[];
    cwd: string;
    env?: Record<string, string>;
    /**
     * Run this in-process instead of a command (a thread with no CLI to
     * attach to, e.g. a Cursor cloud agent's chat). `command` is then unused.
     */
    virtual?: (cols: number, rows: number) => TerminalProcess;
};

/** What a terminal talks to: a pty's process, or something in-process that acts like one. */
export type TerminalProcess = {
    /** 0 for one in-process. */
    readonly pid: number;
    write(data: string): void;
    resize(cols: number, rows: number): void;
    kill(): void;
    onData(listener: (data: string) => void): unknown;
    onExit(listener: (event: { exitCode: number }) => void): unknown;
};

type Session = {
    threadId: string;
    process: TerminalProcess | IPty;
    buffer: string;
    seq: number;
    exited: boolean;
};

export class TerminalManager {

    private readonly sessions = new Map<string, Session>();

    constructor(
        private readonly emitData: (event: TerminalDataEvent) => void,
        private readonly emitExit: (event: TerminalExitEvent) => void,
    ) {}

    /** Pids of agent processes this app started, so they aren't mistaken for "open elsewhere". */
    ownPids(): Set<number> {
        const pids = new Set<number>();
        for (const session of this.sessions.values()) {
            if (!session.exited && session.process.pid > 0) {
                pids.add(session.process.pid);
            }
        }
        return pids;
    }

    isRunning(threadId: string): boolean {
        const session = this.sessions.get(threadId);
        return Boolean(session && !session.exited);
    }

    /** Attach to the thread's agent process, starting it if needed. */
    open(
        threadId: string,
        launch: () => TerminalLaunch,
        cols: number,
        rows: number,
    ): TerminalOpenResult {
        let session = this.sessions.get(threadId);
        if (!session || session.exited) {
            session = this.spawn(threadId, launch(), cols, rows);
        } else {
            this.resize(threadId, cols, rows);
        }
        return {
            status: 'open',
            buffer: session.buffer,
            seq: session.seq,
        };
    }

    /** Output chunks received so far, or null if the agent isn't running. */
    outputSeq(threadId: string): number | null {
        const session = this.sessions.get(threadId);
        return session && !session.exited ? session.seq : null;
    }

    /**
     * Wait until the agent has printed something and then gone quiet for
     * `quietMs` (its prompt is up), or `maxMs` passes.
     */
    async waitForQuiet(threadId: string, quietMs = 1200, maxMs = 20000): Promise<void> {
        const started = Date.now();
        let lastSeq = this.outputSeq(threadId);
        let lastChange = Date.now();
        while (Date.now() - started < maxMs) {
            await new Promise((resolve) => setTimeout(resolve, 150));
            const seq = this.outputSeq(threadId);
            if (seq === null) {
                return;
            }
            if (seq !== lastSeq) {
                lastSeq = seq;
                lastChange = Date.now();
            } else if (seq > 0 && Date.now() - lastChange >= quietMs) {
                return;
            }
        }
    }

    write(threadId: string, data: string) {
        const session = this.sessions.get(threadId);
        if (session && !session.exited) {
            session.process.write(data);
        }
    }

    resize(threadId: string, cols: number, rows: number) {
        const session = this.sessions.get(threadId);
        if (!session || session.exited || cols < 2 || rows < 2) {
            return;
        }
        try {
            session.process.resize(Math.floor(cols), Math.floor(rows));
        } catch {
            // The process can exit between the check and the resize.
        }
    }

    close(threadId: string) {
        const session = this.sessions.get(threadId);
        if (!session) {
            return;
        }
        if (!session.exited) {
            session.process.kill();
        }
        this.sessions.delete(threadId);
    }

    closeAll() {
        for (const threadId of [...this.sessions.keys()]) {
            this.close(threadId);
        }
    }

    private spawn(
        threadId: string,
        launch: TerminalLaunch,
        cols: number,
        rows: number,
    ): Session {
        if (launch.virtual) {
            return this.track(threadId, launch.virtual(Math.max(2, Math.floor(cols)), Math.max(2, Math.floor(rows))));
        }
        // Run through a login shell so the agent gets the user's PATH even when
        // the app was started from Finder; `exec` makes the agent own the pty.
        const shell = process.env.SHELL || '/bin/zsh';
        const commandLine = ['exec', launch.command, ...launch.args].map(shellQuote).join(' ');
        const cwd = fs.existsSync(launch.cwd) ? launch.cwd : os.homedir();
        const child = pty.spawn(shell, ['-l', '-c', commandLine], {
            name: 'xterm-256color',
            cols: Math.max(2, Math.floor(cols)),
            rows: Math.max(2, Math.floor(rows)),
            cwd,
            env: {
                ...cleanEnv(),
                TERM: 'xterm-256color',
                COLORTERM: 'truecolor',
                ...launch.env,
            },
        });
        return this.track(threadId, child);
    }

    private track(threadId: string, child: TerminalProcess | IPty): Session {
        const session: Session = {
            threadId,
            process: child,
            buffer: '',
            seq: 0,
            exited: false,
        };
        child.onData((data) => {
            if (this.sessions.get(threadId) !== session) {
                return;
            }
            session.seq += 1;
            session.buffer = trimBuffer(session.buffer + data);
            this.emitData({ threadId, seq: session.seq, data });
        });
        child.onExit(({ exitCode }) => {
            session.exited = true;
            if (this.sessions.get(threadId) === session) {
                this.emitExit({ threadId, exitCode });
            }
        });
        this.sessions.set(threadId, session);
        return session;
    }

}

function trimBuffer(buffer: string): string {
    if (buffer.length <= maxBufferChars) {
        return buffer;
    }
    // Cut at a line break so we don't start mid escape sequence.
    const cut = buffer.indexOf('\n', buffer.length - maxBufferChars);
    return buffer.slice(cut === -1 ? buffer.length - maxBufferChars : cut + 1);
}

const claudeSessionMarkers = new Set([
    'CLAUDECODE',
    'CLAUDE_CODE_CHILD_SESSION',
    'CLAUDE_CODE_CHILD_NOTES_DIR',
    'CLAUDE_CODE_ENTRYPOINT',
    'CLAUDE_CODE_EXECPATH',
    'CLAUDE_CODE_MESSAGING_SOCKET',
    'CLAUDE_CODE_MESSAGING_TOKEN',
    'CLAUDE_CODE_SESSION_ATTENDED',
    'CLAUDE_CODE_SESSION_ID',
]);

export function cleanEnv(): Record<string, string> {
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) {
        if (value === undefined) {
            continue;
        }
        // Don't leak the app's own runtime settings into the agent.
        if (key.startsWith('ELECTRON_') || key.startsWith('VITE_')) {
            continue;
        }
        // Nor, when the app was started from inside a Claude Code session, that
        // session's markers: an agent that inherits them thinks it's a child
        // session (and, for one, stops saving its transcript).
        if (claudeSessionMarkers.has(key)) {
            continue;
        }
        env[key] = value;
    }
    return env;
}

export function shellQuote(value: string): string {
    if (/^[\w@%+=:,./-]+$/.test(value)) {
        return value;
    }
    return `'${value.replaceAll("'", `'\\''`)}'`;
}
