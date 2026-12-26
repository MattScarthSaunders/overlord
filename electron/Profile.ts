/**
 * Which set of app data this run uses. Imported first by Main.ts, so every
 * path below is settled before anything reads one.
 *
 * - normal (default): the app's data where it has always been
 *   (~/.overlord and Electron's user data). Data from before the rename
 *   (Agent Controller) is moved across first: RenameMigration.ts.
 * - fresh (`"fresh": true` in dev.json, which sets OVERLORD_PROFILE=fresh): as a
 *   first-time user would have it. All of its data lives in one folder,
 *   ~/.overlord-fresh, which is wiped at the start of every fresh run,
 *   so trying the first-run experience again and again leaves one copy behind,
 *   never a pile. Its MCP server takes another port, so both can run at once.
 *
 * - dev (`"separate": true`, OVERLORD_PROFILE=dev): its own data too, in
 *   ~/.overlord-dev, but kept between runs. For working on the app while the
 *   installed one is in use.
 *
 * Whichever it is, the app reads the same Claude and Cursor history: a new user has
 * their own, so a fresh run still sees your real workspaces and threads.
 * See docs/app-data.md.
 */
import { app } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { migrateFromAgentController } from './RenameMigration.js';

export type Profile = 'normal' | 'fresh' | 'dev';

export const profile: Profile = process.env.OVERLORD_PROFILE === 'fresh' || process.env.OVERLORD_PROFILE === 'dev'
    ? process.env.OVERLORD_PROFILE
    : 'normal';

/** The app's own data: settings, goblin personalities, the overlord, hand-offs. */
export const appHome = path.join(
    os.homedir(),
    profile === 'normal' ? '.overlord' : `.overlord-${profile}`,
);

if (profile === 'normal') {
    // Before anything reads a file: carry Agent Controller's data across.
    migrateFromAgentController(app.getPath('appData'));
    // Pinned, not left to Electron: it names this folder after the app, and
    // the built app is called "Overlord" (package.json build.productName)
    // while a dev run is "overlord". Pinned, both (and every update) keep the
    // same local storage and window state. See docs/packaging.md.
    app.setPath('userData', path.join(app.getPath('appData'), 'overlord'));
}

if (profile === 'fresh') {
    // Start from nothing (only ever this one folder; and the one from before
    // the rename, if it's still about).
    fs.rmSync(appHome, { recursive: true, force: true });
    fs.rmSync(path.join(os.homedir(), '.agent-controller-fresh'), { recursive: true, force: true });
}

if (profile !== 'normal') {
    fs.mkdirSync(appHome, { recursive: true });
    // Electron's own data (local storage, window state, caches) and the local
    // server's home, inside it too.
    app.setPath('userData', path.join(appHome, 'electron'));
    process.env.OVERLORD_OLD_SERVER_HOME ??= path.join(appHome, "old-server");
    // Clear of a normal run's MCP server (7810) and connection server (7801),
    // and not announced on the network, so devices stay with the normal app.
    process.env.OVERLORD_MCP_PORT ??= profile === 'fresh' ? '7820' : '7830';
    process.env.OVERLORD_CONNECT_PORT ??= profile === 'fresh' ? '7821' : '7831';
    process.env.OVERLORD_MDNS ??= '0';
}
