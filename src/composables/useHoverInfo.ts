import { getCurrentInstance, onBeforeUnmount, ref } from 'vue';
import type { ThreadFeed, WorkspaceHoverSummary } from '../../electron/Api.js';
import { useLiveRefresh } from './useLiveRefresh.js';

export function useHoverInfo() {
    const visible = ref(false);
    const summary = ref<WorkspaceHoverSummary | null>(null);
    const feed = ref<ThreadFeed | null>(null);
    const loading = ref(false);
    let requestId = 0;
    let activeThread: { id: string; name: string } | null = null;
    // Reload the open thread's feed the moment its transcript is written.
    const feedLive = useLiveRefresh(
        async () => {
            if (!activeThread) {
                return;
            }
            await loadThreadFeed(activeThread.id, activeThread.name, requestId, false);
        },
        {
            accept: (change) => activeThread !== null && change.threadIds.includes(activeThread.id),
        },
    );

    function clearPoll() {
        feedLive.stop();
    }

    if (getCurrentInstance()) {
        onBeforeUnmount(clearPoll);
    }

    function hide() {
        requestId += 1;
        clearPoll();
        activeThread = null;
        visible.value = false;
        summary.value = null;
        feed.value = null;
        loading.value = false;
    }

    async function showWorkspace(
        workspaceId: string,
        workspacePath: string,
        workspaceName: string,
    ) {
        const id = ++requestId;
        clearPoll();
        activeThread = null;
        visible.value = true;
        loading.value = true;
        summary.value = null;
        feed.value = null;
        const next = await window.agentController.getWorkspaceHoverSummary(
            workspaceId,
            workspacePath,
            workspaceName,
        );
        if (id !== requestId) {
            return;
        }
        summary.value = next;
        loading.value = false;
    }

    async function loadThreadFeed(
        threadId: string,
        threadName: string,
        id: number,
        showLoading: boolean,
    ) {
        if (showLoading) {
            loading.value = true;
        }
        try {
            const next = await window.agentController.getThreadFeed(threadId, threadName);
            if (id !== requestId) {
                return;
            }
            feed.value = next;
        } catch {
            if (id !== requestId) {
                return;
            }
            feed.value = {
                threadId,
                threadName,
                entries: [],
            };
        }
        loading.value = false;
    }

    async function showThread(threadId: string, threadName: string) {
        const id = ++requestId;
        clearPoll();
        activeThread = {
            id: threadId,
            name: threadName,
        };
        visible.value = true;
        summary.value = null;
        feed.value = {
            threadId,
            threadName,
            entries: [],
        };
        await loadThreadFeed(threadId, threadName, id, true);
        if (id !== requestId) {
            return;
        }
        feedLive.start();
    }

    return {
        visible,
        summary,
        feed,
        loading,
        showWorkspace,
        showThread,
        hide,
    };
}
