<template>
    <div class="finder-backdrop" @click.self="emit('close')">
        <aside class="finder-panel">
            <header>
                <div>
                    <h2>Add workspace</h2>
                    <p>Cursor and Claude workspaces with threads</p>
                </div>
                <button type="button" class="icon-btn" @click="emit('close')">Close</button>
            </header>
            <p class="hint">
                Open entries are already in the cast. Click another to open it in VS Code.
            </p>
            <input
                v-model="query"
                class="search"
                type="search"
                placeholder="Filter workspaces..."
            />
            <p v-if="loading" class="status">Loading workspaces...</p>
            <p v-else-if="!filtered.length" class="status">No workspaces match.</p>
            <ul v-else class="workspace-list">
                <li
                    v-for="workspace in filtered"
                    :key="workspace.id"
                    :class="{ open: workspace.open, closed: !workspace.open }"
                >
                    <button
                        type="button"
                        class="workspace-row"
                        :disabled="openingId === workspace.id"
                        @click="open(workspace)"
                    >
                        <span class="name">{{ workspace.name }}</span>
                        <span class="meta">
                            {{ workspace.threadCount }} thread{{ workspace.threadCount === 1 ? '' : 's' }}
                            · {{ workspace.open ? 'Open in cast' : 'Click to open in VS Code' }}
                        </span>
                        <span class="path">{{ workspace.path }}</span>
                    </button>
                </li>
            </ul>
        </aside>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { WorkspaceCatalogEntry } from '../../electron/Api.js';

const emit = defineEmits<{
    close: [];
    opened: [];
}>();

const loading = ref(true);
const query = ref('');
const openingId = ref<string | null>(null);
const workspaces = ref<WorkspaceCatalogEntry[]>([]);

const filtered = computed(() => {
    const needle = query.value.trim().toLowerCase();
    if (!needle) {
        return workspaces.value;
    }
    return workspaces.value.filter((workspace) => {
        return (
            workspace.name.toLowerCase().includes(needle)
            || workspace.path.toLowerCase().includes(needle)
        );
    });
});

onMounted(async () => {
    loading.value = true;
    workspaces.value = await window.agentController.listCatalogWorkspaces();
    loading.value = false;
});

async function open(workspace: WorkspaceCatalogEntry) {
    openingId.value = workspace.id;
    await window.agentController.openWorkspace(workspace.path);
    openingId.value = null;
    emit('opened');
    emit('close');
}
</script>

<style scoped>
.finder-backdrop {
    position: fixed;
    inset: 0;
    z-index: 50;
    background: rgba(31, 26, 23, 0.18);
    display: flex;
    justify-content: flex-end;
}

.finder-panel {
    width: min(480px, 100%);
    height: 100%;
    padding: 24px;
    background: var(--panel);
    border-left: 1px solid var(--line);
    box-shadow: var(--shadow);
    overflow: auto;
}

header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 12px;
}

h2 {
    margin: 0;
    font-size: 1.25rem;
}

header p,
.hint,
.status {
    color: var(--mute);
}

header p {
    margin: 4px 0 0;
    font-size: 0.9rem;
}

.hint {
    margin: 0 0 14px;
    font-size: 0.88rem;
    line-height: 1.4;
}

.search {
    width: 100%;
    margin-bottom: 14px;
    padding: 10px 12px;
    border: 1px solid var(--line);
    background: #fff;
    color: var(--ink-on-light);
    font: inherit;
}

.workspace-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.workspace-row {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    padding: 12px;
    border: 1px solid var(--line);
    background: #fff;
    color: var(--ink-on-light);
    text-align: left;
}

.open .workspace-row {
    background: rgba(47, 111, 94, 0.08);
    border-color: rgba(47, 111, 94, 0.28);
}

.closed .workspace-row:hover:not(:disabled) {
    background: rgba(255, 253, 249, 0.95);
}

.name {
    font-size: 0.95rem;
    color: var(--ink-on-light);
}

.meta,
.path {
    color: var(--mute-on-light);
}

.meta {
    font-size: 0.78rem;
}

.path {
    font-size: 0.72rem;
    word-break: break-all;
}

.icon-btn {
    border: 1px solid var(--line);
    background: #fff;
    color: var(--ink-on-light);
    padding: 8px 14px;
}
</style>
