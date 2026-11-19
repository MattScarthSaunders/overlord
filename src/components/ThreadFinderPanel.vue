<template>
    <div class="finder-backdrop" @click.self="emit('close')">
        <aside class="finder-panel">
            <header>
                <div>
                    <h2>Find threads</h2>
                    <p>{{ workspaceLabel }}</p>
                </div>
                <button type="button" class="icon-btn" @click="emit('close')">Close</button>
            </header>
            <p class="hint">
                All active Cursor threads for this workspace. Hidden ones can be clicked to bring them back.
            </p>
            <p v-if="loading" class="status">Looking up threads...</p>
            <p v-else-if="!threads.length" class="status">No threads found in Cursor.</p>
            <ul v-else class="thread-list">
                <li
                    v-for="thread in threads"
                    :key="thread.id"
                    :class="{ present: thread.present, missing: !thread.present }"
                >
                    <button
                        type="button"
                        class="thread-row"
                        :disabled="thread.present || restoringId === thread.id"
                        @click="restore(thread.id)"
                    >
                        <span class="name">{{ thread.name }}</span>
                        <span class="badge">{{ thread.present ? 'In cast' : 'Hidden — click to restore' }}</span>
                    </button>
                </li>
            </ul>
        </aside>
    </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import type { ThreadPresence } from '../../electron/Api.js';

const props = defineProps<{
    workspaceId: string;
    workspaceLabel: string;
}>();

const emit = defineEmits<{
    close: [];
    restored: [];
}>();

const loading = ref(true);
const restoringId = ref<string | null>(null);
const threads = ref<ThreadPresence[]>([]);

onMounted(async () => {
    await refresh();
});

async function refresh() {
    loading.value = true;
    threads.value = await window.agentController.listWorkspaceThreads(props.workspaceId);
    loading.value = false;
}

async function restore(threadId: string) {
    restoringId.value = threadId;
    await window.agentController.reopenThread(threadId);
    await refresh();
    restoringId.value = null;
    emit('restored');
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
    width: min(460px, 100%);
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

header p {
    margin: 4px 0 0;
    color: var(--mute);
    font-size: 0.9rem;
}

.hint,
.status {
    color: var(--mute);
    font-size: 0.88rem;
    line-height: 1.4;
}

.thread-list {
    list-style: none;
    margin: 18px 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.thread-row {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    padding: 12px;
    border: 1px solid var(--line);
    background: #fff;
    color: var(--ink-on-light);
    text-align: left;
}

.present .thread-row {
    background: rgba(47, 111, 94, 0.08);
    border-color: rgba(47, 111, 94, 0.28);
    cursor: default;
}

.missing .thread-row {
    background: rgba(155, 59, 46, 0.06);
    border-color: rgba(155, 59, 46, 0.22);
}

.missing .thread-row:hover:not(:disabled) {
    background: rgba(155, 59, 46, 0.12);
}

.name {
    font-size: 0.95rem;
    color: var(--ink-on-light);
}

.badge {
    color: var(--mute-on-light);
    font-size: 0.78rem;
}

.missing .badge {
    color: #9b3b2e;
}

.icon-btn {
    border: 1px solid var(--line);
    background: #fff;
    color: var(--ink-on-light);
    padding: 8px 14px;
}
</style>
