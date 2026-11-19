import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { BrowserOption } from './Api.js';

const execFileAsync = promisify(execFile);

const knownBrowsers = [
    'Safari',
    'Google Chrome',
    'Firefox',
    'Arc',
    'Brave Browser',
    'Microsoft Edge',
    'Chromium',
    'Opera',
    'Dia',
    'Zen',
] as const;

export class BrowserLauncher {

    async listBrowsers(): Promise<BrowserOption[]> {
        const defaultApp = await this.resolveDefaultApp();
        const options: BrowserOption[] = [
            {
                id: 'default',
                label: defaultApp
                    ? `System default (${defaultApp})`
                    : 'System default',
            },
        ];
        for (const appName of knownBrowsers) {
            if (!this.isInstalled(appName)) {
                continue;
            }
            options.push({
                id: appName,
                label: appName,
            });
        }
        return options;
    }

    async openBrowser(preferredId: string | null): Promise<void> {
        const appName = await this.resolveAppName(preferredId);
        if (!appName) {
            return;
        }
        await execFileAsync('open', ['-a', appName]);
    }

    private async resolveAppName(preferredId: string | null): Promise<string | null> {
        if (!preferredId || preferredId === 'default') {
            return this.resolveDefaultApp();
        }
        if (!this.isInstalled(preferredId)) {
            return this.resolveDefaultApp();
        }
        return preferredId;
    }

    private async resolveDefaultApp(): Promise<string | null> {
        if (process.platform !== 'darwin') {
            return null;
        }
        try {
            const { stdout } = await execFileAsync('osascript', [
                '-l',
                'JavaScript',
                '-e',
                'ObjC.import("AppKit"); $.NSWorkspace.sharedWorkspace.URLForApplicationToOpenURL($.NSURL.URLWithString("https://")).path.js',
            ]);
            const appPath = stdout.trim();
            if (!appPath.endsWith('.app')) {
                return null;
            }
            return path.basename(appPath, '.app');
        } catch {
            return null;
        }
    }

    private isInstalled(appName: string): boolean {
        const candidates = [
            path.join('/Applications', `${appName}.app`),
            path.join(os.homedir(), 'Applications', `${appName}.app`),
        ];
        for (const candidate of candidates) {
            if (fs.existsSync(candidate)) {
                return true;
            }
        }
        return false;
    }

}
