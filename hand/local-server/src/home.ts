import { existsSync, mkdirSync, copyFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';

/** Per-machine Igor home: config, vault, store, sessions. */
export function handHome(): string {
    return resolve(process.env.HAND_HOME ?? join(homedir(), '.hand'));
}

export function prepareHome(home = handHome()): string {
    const data = join(home, 'data');
    mkdirSync(data, { recursive: true });
    const envPath = join(home, '.env');
    if (!existsSync(envPath)) {
        const example = join(packageRoot(), '.env.example');
        if (existsSync(example)) {
            copyFileSync(example, envPath);
        }
    }
    loadEnv({ path: envPath, override: true, quiet: true });
    process.env.HAND_HOME = home;
    process.env.HAND_STORE_PATH ??= join(data, 'store.json');
    process.env.HAND_VAULT_PATH ??= join(data, 'vault.json');
    process.env.HAND_SESSIONS_PATH ??= join(data, 'sessions.json');
    process.env.HAND_GATEWAY_URL ??= 'http://127.0.0.1:7801';
    process.env.HAND_AGENT_URL ??= 'http://127.0.0.1:7802';
    process.env.HAND_MCP_URL ??= 'http://127.0.0.1:7803';
    process.env.HAND_PUBLIC_API_URL ??= 'http://127.0.0.1:7801';
    process.env.HAND_SETUP_HINT ??= 'the Igor Server app on this computer';
    return home;
}

function packageRoot(): string {
    return join(dirname(fileURLToPath(import.meta.url)), '..');
}
