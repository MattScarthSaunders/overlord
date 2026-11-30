/**
 * Start-up for the built app (the .dmg install), imported by Main.ts straight
 * after Profile.ts. A dev run skips all of it. See docs/packaging.md.
 *
 * - One copy at a time: a second launch (the Dock, Spotlight, the installer
 *   window) hands over to the one already running, which would otherwise
 *   fight it for the MCP and connection ports and the same data files.
 * - The user's PATH: opened from Finder, the app gets only the system PATH,
 *   so the `claude`, `cursor-agent` and editor CLIs it starts directly
 *   wouldn't be found. It takes the login shell's PATH instead, as a terminal
 *   would see it.
 */
import { app } from 'electron';
import { execFileSync } from 'node:child_process';

if (app.isPackaged) {
    if (!app.requestSingleInstanceLock()) {
        // Main.ts's 'second-instance' handler brings the running one forward.
        process.exit(0);
    }
    adoptLoginShellPath();
}

function adoptLoginShellPath() {
    const shell = process.env.SHELL || '/bin/zsh';
    const marker = '__AGENT_CONTROLLER_PATH__';
    try {
        const out = execFileSync(shell, ['-l', '-c', `printf '${marker}%s${marker}' "$PATH"`], {
            encoding: 'utf8',
            timeout: 5_000,
            stdio: ['ignore', 'pipe', 'ignore'],
        });
        // Between markers, so anything a login script prints is ignored.
        const found = out.split(marker)[1]?.trim();
        if (found) {
            process.env.PATH = found;
        }
    } catch {
        // Keep the system PATH; onboarding says what it can't find.
    }
}
