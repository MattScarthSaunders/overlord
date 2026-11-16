import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const electronDir = path.dirname(require.resolve('electron/package.json'));
const distDir = path.join(electronDir, 'dist');
const electronBin = path.join(
    distDir,
    'Electron.app',
    'Contents',
    'MacOS',
    'Electron',
);
const pathTxt = path.join(electronDir, 'path.txt');
const versionFile = path.join(distDir, 'version');
const { version } = require('electron/package.json');

if (fs.existsSync(electronBin) && fs.existsSync(pathTxt)) {
    process.exit(0);
}

const { downloadArtifact } = require('@electron/get');
const zipPath = await downloadArtifact({
    version,
    artifactName: 'electron',
    platform: process.platform,
    arch: process.arch,
});

fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(distDir, { recursive: true });
execFileSync('unzip', ['-q', zipPath, '-d', distDir], { stdio: 'inherit' });
fs.writeFileSync(pathTxt, 'Electron.app/Contents/MacOS/Electron');
fs.writeFileSync(versionFile, version);
console.log('Electron binary ready');
