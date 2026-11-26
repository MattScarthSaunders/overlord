// node-pty 1.1.0 ships its macOS `spawn-helper` prebuilds without the execute
// bit, so every spawn fails with "posix_spawnp failed". Restore it.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let prebuilds;
try {
    prebuilds = path.join(path.dirname(require.resolve('node-pty/package.json')), 'prebuilds');
} catch {
    process.exit(0);
}
if (!fs.existsSync(prebuilds)) {
    process.exit(0);
}
for (const platform of fs.readdirSync(prebuilds)) {
    const helper = path.join(prebuilds, platform, 'spawn-helper');
    if (fs.existsSync(helper)) {
        fs.chmodSync(helper, 0o755);
    }
}
