import { ref } from 'vue';
import type { WorkspaceHoverSummary } from '../../electron/Api.js';

export function useHoverInfo() {
    const visible = ref(false);
    const summary = ref<WorkspaceHoverSummary | null>(null);
    const loading = ref(false);
    let requestId = 0;

    function hide() {
        requestId += 1;
        visible.value = false;
        summary.value = null;
        loading.value = false;
    }

    async function showWorkspace(
        workspaceId: string,
        workspacePath: string,
        workspaceName: string,
    ) {
        const id = ++requestId;
        visible.value = true;
        loading.value = true;
        summary.value = null;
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

    return {
        visible,
        summary,
        loading,
        showWorkspace,
        hide,
    };
}
