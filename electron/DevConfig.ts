/**
 * Dev settings from `dev.json` at the repo root, for `npm run dev` only (a
 * build never reads it). Missing or blank, the app runs as it would for real.
 * See docs/dev-config.md.
 *
 * vite.config.ts reads the file when the dev server starts: `fresh` picks the
 * build output, so it has to be known before Electron is built. It hands the
 * rest to Electron in OVERLORD_DEV_CONFIG, read below.
 */
import fs from 'node:fs';
import path from 'node:path';

export type DevConfig = {
    /** Pretend to be at this level (0-100), whatever the XP says. */
    level?: number;
    /** Run as a first-time user, with its own data (wiped each run). */
    fresh?: boolean;
    /** Run with its own data, kept between runs, clear of the installed app. */
    separate?: boolean;
    /** Keep the loading screen up for this long (ms) at least; 0 keeps it up for good. */
    loadTime?: number;
    /** Pretend a newer version is out: the update rune shows from the start. */
    updateAvailable?: boolean;
};

export const devConfigFile = 'dev.json';
export const devConfigEnv = 'OVERLORD_DEV_CONFIG';

const maxLevel = 100;

/** Read and check `dev.json`; a mistake in it stops the dev server with a clear message. */
export function readDevConfigFile(root: string): DevConfig {
    const file = path.join(root, devConfigFile);
    let text: string;
    try {
        text = fs.readFileSync(file, 'utf8');
    } catch {
        return {};
    }
    if (!text.trim()) {
        return {};
    }
    let raw: unknown;
    try {
        raw = JSON.parse(text);
    } catch (error) {
        throw new Error(`${devConfigFile} isn't valid JSON: ${(error as Error).message}`);
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new Error(`${devConfigFile} should be an object, like { "level": 25 }.`);
    }
    const config: DevConfig = {};
    for (const [key, value] of Object.entries(raw)) {
        if (key === 'level') {
            if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > maxLevel) {
                throw new Error(`${devConfigFile}: "level" should be a whole number from 0 to ${maxLevel}.`);
            }
            config.level = value as number;
        } else if (key === 'fresh') {
            if (typeof value !== 'boolean') {
                throw new Error(`${devConfigFile}: "fresh" should be true or false.`);
            }
            config.fresh = value;
        } else if (key === 'separate') {
            if (typeof value !== 'boolean') {
                throw new Error(`${devConfigFile}: "separate" should be true or false.`);
            }
            config.separate = value;
        } else if (key === 'loadTime') {
            if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
                throw new Error(`${devConfigFile}: "loadTime" should be milliseconds (0 or more; 0 keeps it up for good).`);
            }
            config.loadTime = value;
        } else if (key === 'updateAvailable') {
            if (typeof value !== 'boolean') {
                throw new Error(`${devConfigFile}: "updateAvailable" should be true or false.`);
            }
            config.updateAvailable = value;
        } else {
            throw new Error(`${devConfigFile}: unknown setting "${key}" (known: level, fresh, separate, loadTime, updateAvailable).`);
        }
    }
    if (config.fresh && config.separate) {
        throw new Error(`${devConfigFile}: choose "fresh" or "separate", not both.`);
    }
    return config;
}

/** In the app: what the dev server handed over (nothing outside dev). */
function fromEnv(): DevConfig {
    const raw = process.env[devConfigEnv];
    if (!raw || !process.env.VITE_DEV_SERVER_URL) {
        return {};
    }
    try {
        return JSON.parse(raw) as DevConfig;
    } catch {
        return {};
    }
}

export const devConfig: DevConfig = fromEnv();
