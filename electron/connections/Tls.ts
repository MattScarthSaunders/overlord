import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export type TlsFiles = { key: Buffer; cert: Buffer };

/**
 * The connection server's own HTTPS certificate, self-signed and made once
 * with macOS's openssl. Phone browsers only allow the microphone on secure
 * pages, so the phone page needs HTTPS; nobody vouches for this certificate,
 * so the phone warns once before opening it (docs/connections.md).
 *
 * Kept in `<dir>/connections-tls/`. Names it covers are those known when it
 * was made; delete the folder to make a new one.
 */
export async function loadOrCreateTls(dir: string, hosts: string[]): Promise<TlsFiles> {
    const folder = path.join(dir, 'connections-tls');
    const keyPath = path.join(folder, 'key.pem');
    const certPath = path.join(folder, 'cert.pem');
    try {
        return { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) };
    } catch {
        // None yet: make one.
    }
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
    const names = [...new Set(['localhost', '127.0.0.1', ...hosts])];
    const san = names
        .map((name) => (/^\d+\.\d+\.\d+\.\d+$/.test(name) ? `IP:${name}` : `DNS:${name}`))
        .join(',');
    await execFileAsync('/usr/bin/openssl', [
        'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256',
        '-days', '825',
        '-keyout', keyPath,
        '-out', certPath,
        '-subj', '/CN=Agent Controller',
        '-addext', `subjectAltName=${san}`,
        '-addext', 'extendedKeyUsage=serverAuth',
    ]);
    fs.chmodSync(keyPath, 0o600);
    return { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) };
}
