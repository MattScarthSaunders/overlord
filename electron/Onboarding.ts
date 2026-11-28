/**
 * First-run setup, behind the overlord's greeting: finding what the app needs
 * on this machine, and the fixes it can start for what's missing.
 *
 * Everything here only reads, except the actions, which open Terminal with a
 * fixed command (an installer or a login) or a download page. Nothing the
 * renderer sends is ever run as a command.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { SetupAction, SetupCheck } from './Api.js';

const execFileAsync = promisify(execFile);

/** Bump to show new first-run steps to people who finished an earlier set. */
export const onboardingVersion = 1;

const checkTimeoutMs = 12_000;

/** In the user's login shell, so it sees the same PATH as their terminal. */
async function inLoginShell(script: string): Promise<{ ok: boolean; out: string }> {
    const shell = process.env.SHELL || '/bin/zsh';
    try {
        const { stdout } = await execFileAsync(shell, ['-l', '-c', script], {
            timeout: checkTimeoutMs,
            env: { ...process.env, NO_COLOR: '1' },
        });
        return { ok: true, out: stdout };
    } catch (caught) {
        // A non-zero exit still says something (e.g. "not logged in").
        const out = (caught as { stdout?: string }).stdout ?? '';
        return { ok: false, out };
    }
}

async function installed(command: string): Promise<boolean> {
    return (await inLoginShell(`command -v ${command}`)).ok;
}

async function claudeLoggedIn(): Promise<boolean> {
    const { out } = await inLoginShell('claude auth status');
    try {
        return (JSON.parse(out) as { loggedIn?: boolean }).loggedIn === true;
    } catch {
        return false;
    }
}

async function cursorLoggedIn(): Promise<boolean> {
    const { out } = await inLoginShell('cursor-agent status');
    return /logged in as/i.test(out) && !/not logged in/i.test(out);
}

function hasApp(name: string): boolean {
    return [
        path.join('/Applications', `${name}.app`),
        path.join(os.homedir(), 'Applications', `${name}.app`),
    ].some((candidate) => fs.existsSync(candidate));
}

async function agent(command: string, loggedIn: () => Promise<boolean>) {
    const isInstalled = await installed(command);
    return { installed: isInstalled, loggedIn: isInstalled && await loggedIn() };
}

export async function checkSetup(countWorkspaces: () => Promise<number>): Promise<SetupCheck> {
    const [claude, cursor, workspaces] = await Promise.all([
        agent('claude', claudeLoggedIn),
        agent('cursor-agent', cursorLoggedIn),
        countWorkspaces().catch(() => 0),
    ]);
    return {
        claude,
        cursor,
        editors: { cursor: hasApp('Cursor'), vscode: hasApp('Visual Studio Code') },
        workspaces,
    };
}

/** Installers and logins: interactive, so they run where the user can see them. */
const terminalCommands: Partial<Record<SetupAction, string>> = {
    'install-claude': 'curl -fsSL https://claude.ai/install.sh | bash',
    'login-claude': 'claude auth login',
    'install-cursor': 'curl https://cursor.com/install -fsS | bash',
    'login-cursor': 'cursor-agent login',
};

const downloadPages: Partial<Record<SetupAction, string>> = {
    'download-cursor': 'https://cursor.com/download',
    'download-vscode': 'https://code.visualstudio.com/download',
};

export async function runSetupAction(
    action: SetupAction,
    openLink: (url: string) => Promise<void>,
): Promise<void> {
    const page = downloadPages[action];
    if (page) {
        await openLink(page);
        return;
    }
    const command = terminalCommands[action];
    if (!command) {
        throw new Error(`Unknown setup action: ${action}`);
    }
    // A new login shell, so a just-installed CLI is on PATH for the login after.
    const script = `tell application "Terminal"
    activate
    do script "${command.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"
end tell`;
    await execFileAsync('osascript', ['-e', script]);
}
