/**
 * Which set of app data this run uses. Imported first by Main.ts, so every
 * path below is settled before anything reads one.
 *
 * - normal (default): the app's data where it has always been
 *   (~/.agent-controller and Electron's user data).
 * - fresh (`"fresh": true` in dev.json, which sets AGENT_CONTROLLER_PROFILE=fresh): as a
 *   first-time user would have it. All of its data lives in one folder,
 *   ~/.agent-controller-fresh, which is wiped at the start of every fresh run,
 *   so trying the first-run experience again and again leaves one copy behind,
 *   never a pile. Its MCP server takes another port, so both can run at once.
 *
 * Either way the app reads the same Claude and Cursor history: a new user has
 * their own, so a fresh run still sees your real workspaces and threads.
 * See docs/app-data.md.
 */
import { app } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type Profile = 'normal' | 'fresh';

export const profile: Profile = process.env.AGENT_CONTROLLER_PROFILE === 'fresh' ? 'fresh' : 'normal';

/** The app's own data: settings, goblin personalities, the overlord, hand-offs. */
export const appHome = path.join(
    os.homedir(),
    profile === 'fresh' ? '.agent-controller-fresh' : '.agent-controller',
);

if (profile === 'fresh') {
    // Start from nothing (only ever this one folder).
    fs.rmSync(appHome, { recursive: true, force: true });
    fs.mkdirSync(appHome, { recursive: true });
    // Electron's own data (local storage, window state, caches) and the local
    // server's home, inside it too.
    app.setPath('userData', path.join(appHome, 'electron'));
    process.env.AGENT_CONTROLLER_OLD_SERVER_HOME ??= path.join(appHome, "old-server");
    // Clear of a normal run's MCP server (7810) and connection server (7801),
    // and not announced on the network, so devices stay with the normal app.
    process.env.AGENT_CONTROLLER_MCP_PORT ??= '7820';
    process.env.AGENT_CONTROLLER_CONNECT_PORT ??= '7821';
    process.env.AGENT_CONTROLLER_MDNS ??= '0';
}
