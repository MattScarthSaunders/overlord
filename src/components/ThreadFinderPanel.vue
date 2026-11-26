<template>
    <ScrollPanel title="Find threads" :subtitle="workspaceLabel" @close="emit('close')">
        <p class="hint">
            Every thread for this workspace. Hidden ones can be clicked to bring them back.
        </p>
        <p v-if="loading" class="status">Looking up threads...</p>
        <p v-else-if="!threads.length" class="status">No threads found.</p>
        <ul v-else class="ink-list">
            <li v-for="thread in threads" :key="thread.id">
                <button
                    type="button"
                    class="ink-row"
                    :class="{ 'is-present': thread.present }"
                    :disabled="thread.present || restoringId === thread.id"
                    @click="restore(thread.id)"
                >
                    <span>{{ thread.name }}</span>
                    <span v-if="thread.present" class="pill ok">In the cast</span>
                    <span v-else class="pill down">Hidden · click to restore</span>
                </button>
            </li>
        </ul>
    </ScrollPanel>
</template>

<script setup lang="ts">
import ScrollPanel from './scroll/ScrollPanel.vue';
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
.ink-row.is-present:disabled {
    opacity: 1;
    border-style: dashed;
}
</style>
