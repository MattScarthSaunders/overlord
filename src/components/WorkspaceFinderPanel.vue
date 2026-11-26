<template>
    <ScrollPanel
        title="Add workspace"
        subtitle="Cursor and Claude workspaces with threads"
        @close="emit('close')"
    >
        <p class="hint">
            Open entries are already in the cast. Click another to open it in your editor.
        </p>
        <input v-model="query" type="search" placeholder="Filter workspaces..." />
        <p v-if="loading" class="status">Loading workspaces...</p>
        <p v-else-if="!filtered.length" class="status">No workspaces match.</p>
        <ul v-else class="ink-list">
            <li v-for="workspace in filtered" :key="workspace.id">
                <button
                    type="button"
                    class="ink-row"
                    :class="{ 'is-open': workspace.open }"
                    :disabled="openingId === workspace.id"
                    @click="open(workspace)"
                >
                    <span>{{ workspace.name }}</span>
                    <span class="hint">
                        {{ workspace.threadCount }} thread{{ workspace.threadCount === 1 ? '' : 's' }}
                        · {{ workspace.open ? 'in the cast' : 'click to open' }}
                    </span>
                    <span class="path">{{ workspace.path }}</span>
                </button>
            </li>
        </ul>
    </ScrollPanel>
</template>

<script setup lang="ts">
import ScrollPanel from './scroll/ScrollPanel.vue';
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
.ink-row.is-open {
    border-style: dashed;
}

.path {
    font-size: 1.05rem;
    color: #a0815a;
    word-break: break-all;
}
</style>
