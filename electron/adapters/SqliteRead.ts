import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type SqliteDb = {
    get: (sql: string, ...params: string[]) => string | null;
    all: (sql: string, ...params: string[]) => string[];
    close: () => void;
};

export function openReadonlyDb(dbPath: string): SqliteDb {
    if (!fs.existsSync(dbPath)) {
        throw new Error(`Missing database: ${dbPath}`);
    }
    const target = resolveReadablePath(dbPath);
    return {
        get(sql, ...params) {
            const rows = queryJson(target.path, sql, params);
            const first = rows[0];
            if (!first) {
                return null;
            }
            const value = first.value ?? Object.values(first)[0];
            return value == null ? null : String(value);
        },
        all(sql, ...params) {
            const rows = queryJson(target.path, sql, params);
            const values: string[] = [];
            for (const row of rows) {
                const value = row.value ?? Object.values(row)[0];
                if (value != null) {
                    values.push(String(value));
                }
            }
            return values;
        },
        close() {
            if (!target.temporary) {
                return;
            }
            for (const suffix of ['', '-wal', '-shm']) {
                const filePath = `${target.path}${suffix}`;
                if (fs.existsSync(filePath)) {
                    fs.unlinkSync(filePath);
                }
            }
        },
    };
}

export function readKv(
    db: SqliteDb,
    table: string,
    keyColumn: string,
    valueColumn: string,
    key: string,
): string | null {
    return db.get(
        `SELECT ${valueColumn} AS value FROM ${table} WHERE ${keyColumn} = ?`,
        key,
    );
}

/**
 * These reads run synchronously on the app's main process, so they must never
 * hang: sqlite waits at most this long for a lock, and the whole query is
 * killed after `queryTimeoutMs`.
 */
const busyTimeoutMs = 2000;
const queryTimeoutMs = 10_000;
/** Copying a database to read it is only worth it for small ones (Cursor's global one is gigabytes). */
const maxCopyBytes = 200 * 1024 * 1024;

function resolveReadablePath(dbPath: string): { path: string; temporary: boolean } {
    try {
        queryJson(dbPath, 'SELECT 1 AS value', []);
        return { path: dbPath, temporary: false };
    } catch (error) {
        if (timedOut(error) || fs.statSync(dbPath).size > maxCopyBytes) {
            throw error;
        }
        const copyPath = path.join(
            os.tmpdir(),
            `agent-controller-${path.basename(dbPath)}-${process.pid}-${Date.now()}.db`,
        );
        fs.copyFileSync(dbPath, copyPath);
        const walPath = `${dbPath}-wal`;
        const shmPath = `${dbPath}-shm`;
        if (fs.existsSync(walPath)) {
            fs.copyFileSync(walPath, `${copyPath}-wal`);
        }
        if (fs.existsSync(shmPath)) {
            fs.copyFileSync(shmPath, `${copyPath}-shm`);
        }
        return { path: copyPath, temporary: true };
    }
}

function queryJson(
    dbPath: string,
    sql: string,
    params: string[],
): Array<Record<string, unknown>> {
    let index = 0;
    const bound = sql.replace(/\?/g, () => {
        const value = params[index++] ?? '';
        return `'${escapeLiteral(value)}'`;
    });
    const stdout = execFileSync(
        'sqlite3',
        ['-batch', '-json', '-cmd', `.timeout ${busyTimeoutMs}`, dbPath, bound],
        {
            encoding: 'utf8',
            maxBuffer: 64 * 1024 * 1024,
            timeout: queryTimeoutMs,
            killSignal: 'SIGKILL',
            stdio: ['ignore', 'pipe', 'pipe'],
        },
    );
    if (!stdout.trim()) {
        return [];
    }
    return JSON.parse(stdout) as Array<Record<string, unknown>>;
}

function timedOut(error: unknown): boolean {
    const code = (error as { code?: string; signal?: string } | null);
    return code?.code === 'ETIMEDOUT' || code?.signal === 'SIGKILL';
}

function escapeLiteral(value: string): string {
    return value.replaceAll("'", "''");
}
