/**
 * The app used to be called Agent Controller. Run once (Profile.ts, normal
 * profile only, before anything reads a file), this moves its data to the
 * Overlord names, so nothing is lost:
 *
 * - ~/.agent-controller                                -> ~/.overlord
 * - ~/Library/Application Support/agent-controller     -> .../Overlord's folder, `overlord`
 * - the overlord's own session history, which Claude Code and Cursor keep
 *   under his folder's path, so he carries on the same conversation.
 *
 * Each move happens only when the old one exists and the new one doesn't, so
 * running it again does nothing. If the old app is still running it stops
 * and asks for it to be quit first: moving its folders from under it would
 * leave it writing a second copy. See docs/app-data.md.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const oldName = 'agent-controller';
const newName = 'overlord';
const oldMcpPort = 7810;

export function migrateFromAgentController(appData: string) {
    const home = os.homedir();
    const oldHome = path.join(home, `.${oldName}`);
    const newHome = path.join(home, `.${newName}`);
    const oldUserData = path.join(appData, oldName);
    const newUserData = path.join(appData, newName);

    const moveHome = exists(oldHome) && !exists(newHome);
    const moveUserData = exists(oldUserData) && !exists(newUserData);
    if (!moveHome && !moveUserData) {
        return;
    }
    if (oldAppRunning(oldUserData)) {
        refuseWhileRunning();
    }

    if (moveHome) {
        fs.renameSync(oldHome, newHome);
        moveOverlordHistory(path.join(oldHome, 'overlord'), path.join(newHome, 'overlord'), newHome);
        console.log(`[rename] moved ${oldHome} to ${newHome}`);
    }
    if (moveUserData) {
        fs.renameSync(oldUserData, newUserData);
        // The old run's single-instance lock files: stale, and they'd point
        // at a process that has gone.
        for (const lock of ['SingletonLock', 'SingletonCookie', 'SingletonSocket']) {
            fs.rmSync(path.join(newUserData, lock), { force: true });
        }
        console.log(`[rename] moved ${oldUserData} to ${newUserData}`);
    }
}

/** The overlord's Claude Code and Cursor sessions are filed under his folder's path. */
function moveOverlordHistory(oldDir: string, newDir: string, newHome: string) {
    const home = os.homedir();
    const claudeRoot = claudeConfigDir(newHome) ?? path.join(home, '.claude');
    // Claude Code: ~/.claude/projects/<the path, every other character a dash>.
    const claudeKey = (dir: string) => dir.replace(/[^a-zA-Z0-9]/g, '-');
    moveIfFree(
        path.join(claudeRoot, 'projects', claudeKey(oldDir)),
        path.join(claudeRoot, 'projects', claudeKey(newDir)),
    );
    // Cursor: ~/.cursor/chats/<md5 of the path> and ~/.cursor/projects/<path, slashes as dashes>
    // (the same keys as adapters/CursorAdapter.ts).
    const md5 = (dir: string) => createHash('md5').update(dir).digest('hex');
    moveIfFree(
        path.join(home, '.cursor', 'chats', md5(oldDir)),
        path.join(home, '.cursor', 'chats', md5(newDir)),
    );
    const cursorKey = (dir: string) => dir.replace(/^\//, '').replaceAll('/', '-');
    moveIfFree(
        path.join(home, '.cursor', 'projects', cursorKey(oldDir)),
        path.join(home, '.cursor', 'projects', cursorKey(newDir)),
    );
}

/** The Claude folder set in Settings, if one is. */
function claudeConfigDir(appHome: string): string | null {
    try {
        const store = JSON.parse(fs.readFileSync(path.join(appHome, 'store.json'), 'utf8')) as {
            settings?: { claudeConfigDir?: string };
        };
        const dir = store.settings?.claudeConfigDir?.trim();
        if (!dir) {
            return null;
        }
        return dir.startsWith('~') ? path.join(os.homedir(), dir.slice(1)) : dir;
    } catch {
        return null;
    }
}

function moveIfFree(from: string, to: string) {
    if (!exists(from) || exists(to)) {
        return;
    }
    try {
        fs.renameSync(from, to);
    } catch (caught) {
        // Only history: the overlord starts a new conversation instead.
        console.warn(`[rename] couldn't move ${from}:`, caught instanceof Error ? caught.message : caught);
    }
}

/**
 * The old app (built, or `npm run dev` from before the rename): its
 * single-instance lock names a live process, or something holds its MCP port.
 */
function oldAppRunning(oldUserData: string): boolean {
    try {
        const lock = fs.readlinkSync(path.join(oldUserData, 'SingletonLock'));
        const pid = Number(lock.slice(lock.lastIndexOf('-') + 1));
        if (pid > 0 && pid !== process.pid) {
            process.kill(pid, 0);
            return true;
        }
    } catch {
        // No lock, or its process has gone.
    }
    try {
        const out = execFileSync('/usr/sbin/lsof', ['-nP', `-iTCP:${oldMcpPort}`, '-sTCP:LISTEN', '-t'], {
            encoding: 'utf8',
            timeout: 3_000,
            stdio: ['ignore', 'pipe', 'ignore'],
        });
        return out.trim().length > 0;
    } catch {
        // lsof exits non-zero when nothing is listening.
        return false;
    }
}

function refuseWhileRunning(): never {
    const message = 'Agent Controller is now Overlord. Quit Agent Controller (and any `npm run dev`), '
        + 'then open Overlord again: it will move your camp, progress and settings across.';
    console.error(`[rename] ${message}`);
    try {
        execFileSync('/usr/bin/osascript', [
            '-e',
            `display dialog ${JSON.stringify(message)} with title "Overlord" buttons {"OK"} default button "OK" with icon caution`,
        ], { stdio: 'ignore', timeout: 120_000 });
    } catch {
        // Dismissed or timed out: quit all the same.
    }
    process.exit(0);
}

function exists(target: string): boolean {
    return fs.existsSync(target);
}
