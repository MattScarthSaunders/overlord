import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

/**
 * Installs a release from inside the app, so updating doesn't need macOS's
 * "Open Anyway" again.
 *
 * The app is signed ad hoc, not with an Apple Developer ID, so macOS blocks
 * every copy a browser downloads (the browser marks it quarantined). A copy
 * this app downloads itself isn't marked, so it opens like the one it
 * replaces. In place of Apple's checks, the download must match the SHA-256
 * GitHub publishes for the release's zip, and the app inside must be
 * Overlord, at the version expected, with an intact signature.
 *
 * The new app is unpacked beside the running one (same folder, same disk),
 * then swapped in with two renames; if the second fails the first is undone.
 * The replaced app is set aside, hidden, and deleted at the next start.
 */

/** Hidden siblings of the app this leaves behind: an update being unpacked, the app it replaced. */
const stagingPrefix = '.Overlord-update-';
const replacedPrefix = '.Overlord-replaced-';

export type InstallPhase = 'downloading' | 'checking' | 'installing' | 'restarting';

export type ReleaseZip = {
    version: string;
    url: string;
    /** As GitHub gives it: `sha256:<hex>`. */
    digest: string;
};

/** The running app's bundle (…/Overlord.app), from its executable; null when it isn't one. */
export function runningBundle(execPath: string): string | null {
    const bundle = path.resolve(execPath, '..', '..', '..');
    return bundle.endsWith('.app') ? bundle : null;
}

/**
 * Why the app can't replace itself where it is, or null when it can: it has
 * to be somewhere it can write (not the disk image, not a read-only copy
 * macOS runs it from).
 */
export async function cantReplaceReason(bundle: string | null): Promise<string | null> {
    if (!bundle) {
        return 'Only the built app can install updates.';
    }
    if (bundle.startsWith('/Volumes/')) {
        return 'Overlord is running from its disk image: drag it into Applications first.';
    }
    if (bundle.includes('/AppTranslocation/')) {
        return 'macOS is running Overlord from a read-only copy: move it into Applications and open it from there.';
    }
    try {
        await fs.access(path.dirname(bundle), fs.constants.W_OK);
    } catch {
        return `Overlord can't write to ${path.dirname(bundle)}, where it's installed.`;
    }
    return null;
}

/** Delete what an earlier update left beside the app (called at start). */
export async function cleanUpAfterUpdate(bundle: string | null) {
    if (!bundle) {
        return;
    }
    const folder = path.dirname(bundle);
    let names: string[];
    try {
        names = await fs.readdir(folder);
    } catch {
        return;
    }
    for (const name of names) {
        if (name.startsWith(stagingPrefix) || name.startsWith(replacedPrefix)) {
            await fs.rm(path.join(folder, name), { recursive: true, force: true }).catch(() => {});
        }
    }
}

/**
 * Download, check and swap in a release. Resolves once the new app is in
 * place: restarting into it is the caller's.
 */
export async function installRelease(
    bundle: string,
    zip: ReleaseZip,
    bundleId: string,
    onPhase: (phase: InstallPhase, percent: number | null) => void,
): Promise<void> {
    const folder = path.dirname(bundle);
    const staging = path.join(folder, `${stagingPrefix}${zip.version}`);
    await fs.rm(staging, { recursive: true, force: true });
    await fs.mkdir(staging, { recursive: true });
    try {
        const zipFile = path.join(staging, 'update.zip');
        await download(zip, zipFile, (percent) => onPhase('downloading', percent));

        onPhase('checking', null);
        const unpacked = path.join(staging, 'unpacked');
        await run('/usr/bin/ditto', ['-x', '-k', zipFile, unpacked]);
        await fs.rm(zipFile, { force: true });
        const app = await findApp(unpacked);
        await checkApp(app, bundleId, zip.version);

        onPhase('installing', null);
        const replaced = path.join(folder, `${replacedPrefix}${Date.now()}.app`);
        await fs.rename(bundle, replaced);
        try {
            await fs.rename(app, bundle);
        } catch (error) {
            await fs.rename(replaced, bundle);
            throw error;
        }
    } catch (error) {
        throw new Error(describe(error));
    } finally {
        // Only the staging folder: the replaced app goes at the next start.
        await fs.rm(staging, { recursive: true, force: true }).catch(() => {});
    }
}

async function download(zip: ReleaseZip, file: string, onPercent: (percent: number | null) => void) {
    const [algorithm, expected] = zip.digest.split(':');
    if (algorithm !== 'sha256' || !expected) {
        throw new Error('GitHub gave no checksum to check the download against.');
    }
    const response = await fetch(zip.url, { headers: { 'User-Agent': 'Overlord-update' } });
    if (!response.ok || !response.body) {
        throw new Error(`Downloading it failed: GitHub answered ${response.status}.`);
    }
    const total = Number(response.headers.get('content-length')) || 0;
    let received = 0;
    let lastPercent = -1;
    // One chunk at a time, each copied and written before the next is taken:
    // in the running app, streaming straight into the file wrote some chunks'
    // memory after it had been reused (right size, wrong bytes).
    const out = await fs.open(file, 'w');
    try {
        for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
            await out.write(Buffer.from(chunk));
            received += chunk.byteLength;
            const percent = total ? Math.floor((received / total) * 100) : null;
            if (percent !== lastPercent) {
                lastPercent = percent ?? -1;
                onPercent(percent);
            }
        }
    } finally {
        await out.close();
    }
    // The checksum is of the file as it is on disk: what gets unpacked.
    if ((await sha256Of(file)) !== expected.toLowerCase()) {
        throw new Error("The download didn't match the release's checksum, so it wasn't installed.");
    }
}

async function sha256Of(file: string): Promise<string> {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(file)) {
        hash.update(chunk as Buffer);
    }
    return hash.digest('hex');
}

async function findApp(folder: string): Promise<string> {
    const names = await fs.readdir(folder);
    const app = names.find((name) => name.endsWith('.app'));
    if (!app) {
        throw new Error('The download had no app in it.');
    }
    return path.join(folder, app);
}

/** It's Overlord, the version expected, and its signature holds. */
async function checkApp(app: string, bundleId: string, version: string) {
    const plist = path.join(app, 'Contents', 'Info.plist');
    const read = async (key: string) =>
        (await run('/usr/libexec/PlistBuddy', ['-c', `Print ${key}`, plist])).stdout.trim();
    const [id, shortVersion] = await Promise.all([read('CFBundleIdentifier'), read('CFBundleShortVersionString')]);
    if (id !== bundleId) {
        throw new Error(`The download isn't Overlord (it's ${id}).`);
    }
    if (shortVersion !== version) {
        throw new Error(`The download is version ${shortVersion}, not ${version}.`);
    }
    try {
        await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]);
    } catch {
        throw new Error("The downloaded app's signature is broken, so it wasn't installed.");
    }
}

function describe(error: unknown): string {
    const code = (error as NodeJS.ErrnoException | undefined)?.code;
    if (code === 'EPERM' || code === 'EACCES') {
        return "macOS didn't let Overlord replace itself. Download the update instead.";
    }
    if (code === 'ENOSPC') {
        return "There isn't enough disk space for the update.";
    }
    return error instanceof Error ? error.message : String(error);
}
