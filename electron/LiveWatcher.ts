import fs from 'node:fs';
import path from 'node:path';
import type { AgentChange } from './Api.js';

/**
 * A directory to watch for agent activity. `match` turns a changed path
 * (relative to `root`) into the thread it belongs to: a string thread id,
 * `null` for a structural change (window list, new workspace…), or
 * `undefined` to ignore the event entirely.
 */
export type WatchTarget = {
    root: string;
    recursive: boolean;
    match: (relativePath: string) => string | null | undefined;
};

// Coalesce bursts of writes (an agent streaming tool calls) into one push,
// but never sit on changes for longer than `maxWaitMs`.
const quietMs = 40;
const maxWaitMs = 150;

export class LiveWatcher {

    private readonly watchers = new Map<string, fs.FSWatcher>();
    private targets: WatchTarget[] = [];
    private pendingThreads = new Set<string>();
    private pendingStructural = false;
    private quietTimer: ReturnType<typeof setTimeout> | null = null;
    private maxTimer: ReturnType<typeof setTimeout> | null = null;

    constructor(private readonly emit: (change: AgentChange) => void) {}

    /**
     * Watch exactly these targets. Safe to call repeatedly: roots that are
     * already watched are kept, missing roots are retried on the next call.
     */
    sync(targets: WatchTarget[]) {
        this.targets = targets;
        const wanted = new Set<string>();
        for (const target of targets) {
            const key = this.key(target);
            wanted.add(key);
            if (this.watchers.has(key) || !fs.existsSync(target.root)) {
                continue;
            }
            this.start(target, key);
        }
        for (const [key, watcher] of this.watchers) {
            if (!wanted.has(key)) {
                watcher.close();
                this.watchers.delete(key);
            }
        }
    }

    stop() {
        for (const watcher of this.watchers.values()) {
            watcher.close();
        }
        this.watchers.clear();
        this.clearTimers();
    }

    private start(target: WatchTarget, key: string) {
        let watcher: fs.FSWatcher;
        try {
            watcher = fs.watch(
                target.root,
                { recursive: target.recursive, persistent: false },
                (_event, filename) => {
                    this.onEvent(target, filename ? String(filename) : null);
                },
            );
        } catch (error) {
            console.warn('[live] cannot watch', target.root, error);
            return;
        }
        watcher.on('error', (error) => {
            console.warn('[live] watcher failed', target.root, error);
            watcher.close();
            this.watchers.delete(key);
            // Re-attached by the next sync().
        });
        this.watchers.set(key, watcher);
    }

    private onEvent(target: WatchTarget, filename: string | null) {
        if (!this.targets.includes(target)) {
            return;
        }
        // No filename: the OS couldn't say what changed, so assume anything did.
        const threadId = filename === null
            ? null
            : target.match(filename.split(path.sep).join('/'));
        if (threadId === undefined) {
            return;
        }
        if (threadId === null) {
            this.pendingStructural = true;
        } else {
            this.pendingThreads.add(threadId);
        }
        if (this.quietTimer) {
            clearTimeout(this.quietTimer);
        }
        this.quietTimer = setTimeout(() => this.flush(), quietMs);
        if (!this.maxTimer) {
            this.maxTimer = setTimeout(() => this.flush(), maxWaitMs);
        }
    }

    private flush() {
        this.clearTimers();
        if (!this.pendingStructural && !this.pendingThreads.size) {
            return;
        }
        const change: AgentChange = {
            threadIds: [...this.pendingThreads],
            structural: this.pendingStructural,
        };
        this.pendingThreads = new Set();
        this.pendingStructural = false;
        this.emit(change);
    }

    private clearTimers() {
        if (this.quietTimer) {
            clearTimeout(this.quietTimer);
            this.quietTimer = null;
        }
        if (this.maxTimer) {
            clearTimeout(this.maxTimer);
            this.maxTimer = null;
        }
    }

    private key(target: WatchTarget) {
        return `${target.recursive ? 'r' : 'f'}:${target.root}`;
    }

}
