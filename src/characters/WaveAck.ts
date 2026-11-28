import type { CharacterActivity } from './types.js';

const pending = new Set<string>();
const lastActivity = new Map<string, CharacterActivity>();
const workspaceThreads = new Map<string, Set<string>>();

export function noteThreadActivity(
    threadId: string,
    workspaceId: string,
    activity: CharacterActivity,
) {
    let threads = workspaceThreads.get(workspaceId);
    if (!threads) {
        threads = new Set();
        workspaceThreads.set(workspaceId, threads);
    }
    threads.add(threadId);
    const previous = lastActivity.get(threadId);
    lastActivity.set(threadId, activity);
    if (previous === 'active' && activity === 'idle') {
        pending.add(threadId);
        reportTaskFinished();
    }
    if (activity !== 'idle') {
        pending.delete(threadId);
    }
}

export function acknowledgeThread(threadId: string) {
    pending.delete(threadId);
}

export function threadNeedsWave(threadId: string) {
    return pending.has(threadId);
}

export function workspaceNeedsWave(workspaceId: string) {
    const threads = workspaceThreads.get(workspaceId);
    if (!threads) {
        return false;
    }
    for (const threadId of threads) {
        if (pending.has(threadId)) {
            return true;
        }
    }
    return false;
}

let taskReported = false;

/** A thread finished a task: the first one ever is level 1 (the app only needs telling once a run). */
function reportTaskFinished() {
    if (taskReported || typeof window === 'undefined' || !window.agentController) {
        return;
    }
    taskReported = true;
    void window.agentController.progressTaskFinished();
}
