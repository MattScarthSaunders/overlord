import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { appHome } from '../Profile.js';
import { cleanEnv, shellQuote } from '../TerminalManager.js';

/**
 * Cursor "My Machines" workers: `cursor-agent worker start` connects this
 * machine to Cursor so a cloud agent can run here, in a local folder, and
 * still show (and take replies) in the Cursor app. That's how a Cursor thread
 * started in the app also shows in Cursor, as a Claude one does through
 * Remote Control.
 *
 * One worker per folder, named after it, each with its own data directory
 * (a worker locks its data directory). Started when a thread needs one and
 * stopped when the app quits; a worker also exits by itself once it's been
 * idle a while, and is started again the next time it's needed.
 */

// How long a worker may sit idle before it lets itself go (the CLI's default).
const idleReleaseSeconds = 3600;
const readyTimeoutMs = 60_000;

type Worker = {
    name: string;
    process: ChildProcess;
    ready: Promise<void>;
};

export class CursorWorkers {

    private readonly workers = new Map<string, Worker>();

    /** The worker name for a folder: stable, so agents started earlier find it again. */
    nameFor(folder: string): string {
        const base = path.basename(folder).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
        const hash = createHash('sha1').update(path.resolve(folder)).digest('hex').slice(0, 6);
        return `overlord-${base || 'folder'}-${hash}`;
    }

    /** Make sure the folder's worker is running and connected; returns its name. */
    async ensure(folder: string, apiKey: string): Promise<string> {
        const key = path.resolve(folder);
        const existing = this.workers.get(key);
        if (existing && existing.process.exitCode === null && existing.process.signalCode === null) {
            await existing.ready;
            return existing.name;
        }
        const name = this.nameFor(folder);
        const dataDir = path.join(appHome, 'cursor-workers', name);
        fs.mkdirSync(dataDir, { recursive: true });
        const commandLine = [
            'exec', 'cursor-agent', 'worker',
            '--name', name,
            '--worker-dir', key,
            '--data-dir', dataDir,
            '--idle-release-timeout', String(idleReleaseSeconds),
            'start',
        ].map(shellQuote).join(' ');
        // Login shell so the CLI is on PATH even when the app starts from Finder.
        const child = spawn(process.env.SHELL || '/bin/zsh', ['-l', '-c', commandLine], {
            cwd: key,
            env: { ...cleanEnv(), CURSOR_API_KEY: apiKey },
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        const ready = new Promise<void>((resolve, reject) => {
            let output = '';
            const timer = setTimeout(() => {
                child.kill();
                reject(new Error(`Cursor's worker didn't connect within a minute.${tail(output)}`));
            }, readyTimeoutMs);
            const onData = (chunk: Buffer) => {
                output = (output + chunk.toString('utf8')).slice(-8000);
                if (output.includes('Worker is now running')) {
                    clearTimeout(timer);
                    resolve();
                }
            };
            child.stdout?.on('data', onData);
            child.stderr?.on('data', onData);
            child.on('exit', (code) => {
                clearTimeout(timer);
                if (this.workers.get(key)?.process === child) {
                    this.workers.delete(key);
                }
                reject(new Error(`Cursor's worker stopped (exit ${code ?? 'signal'}).${tail(output)}`));
            });
            child.on('error', (error) => {
                clearTimeout(timer);
                reject(error);
            });
        });
        // Nobody may be waiting on it by the time it fails.
        ready.catch(() => {});
        this.workers.set(key, { name, process: child, ready });
        await ready;
        return name;
    }

    stopAll() {
        for (const worker of this.workers.values()) {
            worker.process.kill();
        }
        this.workers.clear();
    }

}

/** The last few lines a worker printed, for an error message (no blank or log-noise lines). */
function tail(output: string): string {
    const lines = output
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line && !/^\d\d:\d\d:\d\d\.\d+ (WARN|INFO|DEBUG)/.test(line))
        .slice(-3);
    return lines.length ? ` ${lines.join(' ')}` : '';
}
