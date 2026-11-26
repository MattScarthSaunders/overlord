<template>
    <ScrollPanel
        title="New thread"
        :subtitle="provider ? `Where should ${providerLabel} start?` : 'Which agent should run it?'"
        @close="emit('close')"
    >
        <template #runes>
            <RuneButton
                v-if="provider"
                icon="back"
                :label="`Change agent (now ${providerLabel})`"
                :disabled="starting"
                @click="provider = null"
            />
        </template>

        <section v-if="!provider" class="providers">
            <button type="button" class="ink-row provider" @click="provider = 'cursor'">
                <strong>Cursor</strong>
                <span class="hint">Starts <code>cursor-agent</code></span>
            </button>
            <button
                type="button"
                class="ink-row provider"
                :disabled="!claudeEnabled"
                @click="provider = 'claude'"
            >
                <strong>Claude</strong>
                <span v-if="claudeEnabled" class="hint">Starts <code>claude</code></span>
                <span v-else class="hint">Turn Claude on in Settings first</span>
            </button>
        </section>

        <template v-else>
            <h4>New or other folder</h4>
            <form class="path-form" @submit.prevent="start(typedPath)">
                <RuneButton
                    icon="folder"
                    label="Choose a folder…"
                    :disabled="starting"
                    @click="chooseFolder"
                />
                <input
                    v-model="typedPath"
                    type="text"
                    placeholder="~/code/new-project"
                    spellcheck="false"
                    :disabled="starting"
                />
                <RuneButton
                    icon="play"
                    tone="gold"
                    label="Start here"
                    :disabled="starting || !typedPath.trim()"
                    @click="start(typedPath)"
                />
            </form>
            <p class="hint">Pick a folder, or type a path. Folders that don't exist yet are created.</p>

            <p v-if="error" class="error">{{ error }}</p>
            <p v-if="starting" class="status">Starting {{ providerLabel }}…</p>

            <h4>Existing workspace</h4>
            <input
                v-model="query"
                type="search"
                placeholder="Filter workspaces..."
                :disabled="starting"
            />
            <p v-if="loading" class="status">Loading workspaces...</p>
            <p v-else-if="!filtered.length" class="status">No workspaces match.</p>
            <ul v-else class="ink-list">
                <li v-for="workspace in filtered" :key="workspace.path">
                    <button
                        type="button"
                        class="ink-row"
                        :disabled="starting"
                        @click="start(workspace.path)"
                    >
                        <span>{{ workspace.name }}</span>
                        <span class="hint">{{ workspace.meta }}</span>
                        <span class="path">{{ workspace.path }}</span>
                    </button>
                </li>
            </ul>
        </template>
    </ScrollPanel>
</template>

<script setup lang="ts">
import RuneButton from './scroll/RuneButton.vue';
import ScrollPanel from './scroll/ScrollPanel.vue';
import { computed, onMounted, ref } from 'vue';
import type { AgentProvider, StartThreadResult } from '../../electron/Api.js';

const emit = defineEmits<{
    close: [];
    started: [result: StartThreadResult];
}>();

type WorkspaceChoice = {
    path: string;
    name: string;
    open: boolean;
    threads: number;
    meta: string;
};

const provider = ref<AgentProvider | null>(null);
const claudeEnabled = ref(false);
const loading = ref(true);
const starting = ref(false);
const error = ref('');
const query = ref('');
const typedPath = ref('');
const workspaces = ref<WorkspaceChoice[]>([]);

const providerLabel = computed(() => (provider.value === 'claude' ? 'Claude' : 'Cursor'));

const filtered = computed(() => {
    const needle = query.value.trim().toLowerCase();
    if (!needle) {
        return workspaces.value;
    }
    return workspaces.value.filter((workspace) => (
        workspace.name.toLowerCase().includes(needle)
        || workspace.path.toLowerCase().includes(needle)
    ));
});

onMounted(async () => {
    const [settings, catalog] = await Promise.all([
        window.agentController.getSettings(),
        window.agentController.listCatalogWorkspaces(),
    ]);
    claudeEnabled.value = settings.claudeEnabled;
    // A folder can have both Cursor and Claude history; list it once.
    const byPath = new Map<string, WorkspaceChoice>();
    for (const entry of catalog) {
        const existing = byPath.get(entry.path);
        const open = (existing?.open ?? false) || entry.open;
        const threads = (existing?.threads ?? 0) + entry.threadCount;
        byPath.set(entry.path, {
            path: entry.path,
            name: entry.name,
            open,
            threads,
            meta: `${threads} thread${threads === 1 ? '' : 's'}${open ? ' · open' : ''}`,
        });
    }
    workspaces.value = [...byPath.values()].sort((a, b) => (
        Number(b.open) - Number(a.open) || a.name.localeCompare(b.name)
    ));
    loading.value = false;
});

async function chooseFolder() {
    const folder = await window.agentController.chooseDirectory();
    if (folder) {
        await start(folder);
    }
}

async function start(directory: string) {
    if (!provider.value || starting.value || !directory.trim()) {
        return;
    }
    starting.value = true;
    error.value = '';
    try {
        const result = await window.agentController.startThread(provider.value, directory);
        emit('started', result);
    } catch (caught) {
        // IPC wraps main-process errors: "Error invoking remote method 'x': Error: msg".
        const message = caught instanceof Error ? caught.message : String(caught);
        error.value = message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
    } finally {
        starting.value = false;
    }
}
</script>

<style scoped>
.providers {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 9px;
}

.provider {
    padding: 12px;
    gap: 6px;
}

.provider strong {
    font-weight: 400;
    font-size: 1.6rem;
}

.path-form {
    display: flex;
    align-items: center;
    gap: 9px;
}

.path {
    font-size: 1.05rem;
    color: #a0815a;
    word-break: break-all;
}
</style>
