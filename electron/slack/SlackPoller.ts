import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { cleanEnv, shellQuote } from '../TerminalManager.js';
import parseSource from './plugin/parse.ts?raw';
import redactSource from './plugin/redact.ts?raw';
import registerSource from './plugin/register.ts?raw';

export type PollerConfig = { url: string; token: string; server: string; pollMs: number };

/**
 * The hidden Claude Code process that polls Slack (plugin/register.ts). It's
 * given no prompt, so no model ever runs in it: it's there because the user's
 * Slack connector can only be reached from inside Claude Code. It ends when
 * its stdin closes, so it can't outlive the app.
 */
export class SlackPoller {

    private child: ChildProcess | null = null;

    constructor(
        private readonly dir: string,
        private readonly onExit: () => void,
        /** Extra CLI arguments (the leak test's stand-in for Slack). */
        private readonly extraArgs: string[] = [],
    ) {}

    get running(): boolean {
        return this.child !== null;
    }

    start(config: PollerConfig, env: Record<string, string>) {
        this.stop();
        const plugin = path.join(this.dir, 'plugin');
        write(path.join(plugin, '.claude-plugin', 'plugin.json'), JSON.stringify({
            name: 'overlord-slack',
            version: '1.0.0',
            description: 'Polls Slack for the Overlord app. Written by the app: edits are lost.',
        }));
        write(path.join(plugin, 'hooks', 'hooks.json'), JSON.stringify({ modules: ['./register.ts'] }));
        write(path.join(plugin, 'hooks', 'register.ts'), registerSource);
        write(path.join(plugin, 'hooks', 'parse.ts'), parseSource);
        write(path.join(plugin, 'hooks', 'redact.ts'), redactSource);
        write(path.join(this.dir, 'config.json'), JSON.stringify(config));
        const args = [
            '-p',
            '--input-format', 'stream-json',
            '--output-format', 'stream-json',
            '--verbose',
            '--model', 'haiku',
            '--tools', '',
            '--setting-sources', '',
            '--no-session-persistence',
            '--permission-mode', 'dontAsk',
            '--plugin-dir', plugin,
            ...this.extraArgs,
        ];
        const shell = process.env.SHELL || '/bin/zsh';
        const child = spawn(shell, ['-l', '-c', ['exec', 'claude', ...args].map(shellQuote).join(' ')], {
            cwd: this.dir,
            env: { ...cleanEnv(), ...env },
            // Nothing it prints is kept.
            stdio: ['pipe', 'ignore', 'ignore'],
        });
        this.child = child;
        const ended = () => {
            if (this.child === child) {
                this.child = null;
                this.onExit();
            }
        };
        child.stdin.on('error', () => undefined);
        child.on('error', ended);
        child.on('exit', ended);
    }

    stop() {
        const child = this.child;
        this.child = null;
        if (child) {
            child.stdin?.end();
            child.kill();
        }
    }

}

function write(file: string, text: string) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text, { mode: 0o600 });
}
