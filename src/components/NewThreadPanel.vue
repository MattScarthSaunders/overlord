<template>
    <div class="finder-backdrop" @click.self="emit('close')">
        <aside class="finder-panel">
            <header>
                <div>
                    <h2>New thread</h2>
                    <p v-if="!provider">Which agent should run it?</p>
                    <p v-else>Where should {{ providerLabel }} start?</p>
                </div>
                <button type="button" class="icon-btn" @click="emit('close')">Close</button>
            </header>

            <section v-if="!provider" class="providers">
                <button type="button" class="provider" @click="provider = 'cursor'">
                    <strong>Cursor</strong>
                    <span>Starts <code>cursor-agent</code></span>
                </button>
                <button
                    type="button"
                    class="provider"
                    :disabled="!claudeEnabled"
                    @click="provider = 'claude'"
                >
                    <strong>Claude</strong>
                    <span v-if="claudeEnabled">Starts <code>claude</code></span>
                    <span v-else>Turn Claude on in Settings first</span>
                </button>
            </section>

            <template v-else>
                <button type="button" class="back-link" :disabled="starting" @click="provider = null">
                    ← {{ providerLabel }} · change agent
                </button>

                <div class="new-dir">
                    <span class="label">New or other folder</span>
                    <div class="new-dir-row">
                        <button
                            type="button"
                            class="icon-btn is-primary"
                            :disabled="starting"
                            @click="chooseFolder"
                        >
                            Choose folder…
                        </button>
                        <span class="or">or</span>
                        <form class="path-form" @submit.prevent="start(typedPath)">
                            <input
                                v-model="typedPath"
                                class="search"
                                type="text"
                                placeholder="~/code/new-project"
                                spellcheck="false"
                                :disabled="starting"
                            />
                            <button
                                type="submit"
                                class="icon-btn"
                                :disabled="starting || !typedPath.trim()"
                            >
                                Start
                            </button>
                        </form>
                    </div>
                    <p class="hint">Folders that don't exist yet are created.</p>
                </div>

                <p v-if="error" class="error">{{ error }}</p>
                <p v-if="starting" class="status">Starting {{ providerLabel }}…</p>

                <span class="label">Existing workspace</span>
                <input
                    v-model="query"
                    class="search"
                    type="search"
                    placeholder="Filter workspaces..."
                    :disabled="starting"
                />
                <p v-if="loading" class="status">Loading workspaces...</p>
                <p v-else-if="!filtered.length" class="status">No workspaces match.</p>
                <ul v-else class="workspace-list">
                    <li v-for="workspace in filtered" :key="workspace.path">
                        <button
                            type="button"
                            class="workspace-row"
                            :disabled="starting"
                            @click="start(workspace.path)"
                        >
                            <span class="name">{{ workspace.name }}</span>
                            <span class="meta">{{ workspace.meta }}</span>
                            <span class="path">{{ workspace.path }}</span>
                        </button>
                    </li>
                </ul>
            </template>
        </aside>
    </div>
</template>

<script setup lang="ts">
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
    display: flex;
    flex-direction: column;
    gap: 12px;
}

header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
}

h2 {
    margin: 0;
    font-size: 1.25rem;
}

header p,
.hint,
.status,
.or {
    color: var(--mute);
}

header p {
    margin: 4px 0 0;
    font-size: 0.9rem;
}

.label {
    display: block;
    font-size: 0.78rem;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--mute);
}

.providers {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
}

.provider {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    padding: 18px 16px;
    border: 1px solid var(--line);
    background: rgba(8, 16, 12, 0.6);
    color: var(--ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
}

.provider strong {
    font-size: 1.1rem;
}

.provider span {
    font-size: 0.82rem;
    color: var(--mute);
}

.provider:hover:not(:disabled) {
    border-color: var(--accent);
    background: rgba(63, 143, 107, 0.16);
}

.provider:disabled {
    opacity: 0.55;
    cursor: not-allowed;
}

code {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}

.back-link {
    align-self: flex-start;
    border: 0;
    background: transparent;
    color: var(--mute);
    padding: 0;
    font: inherit;
    font-size: 0.85rem;
    cursor: pointer;
}

.back-link:hover:not(:disabled) {
    color: var(--ink);
}

.new-dir {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.new-dir-row {
    display: flex;
    align-items: center;
    gap: 8px;
}

.path-form {
    flex: 1;
    display: flex;
    gap: 6px;
    min-width: 0;
}

.path-form .search {
    margin: 0;
}

.hint {
    margin: 0;
    font-size: 0.8rem;
}

.error {
    margin: 0;
    padding: 8px 10px;
    border: 1px solid rgba(230, 120, 100, 0.5);
    background: rgba(120, 40, 30, 0.35);
    color: #ffd9cf;
    font-size: 0.85rem;
}

.status {
    margin: 0;
}

.search {
    width: 100%;
    min-width: 0;
    padding: 9px 12px;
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
    font: inherit;
    text-align: left;
    cursor: pointer;
}

.workspace-row:hover:not(:disabled) {
    background: rgba(220, 240, 226, 0.95);
}

.name {
    font-size: 0.95rem;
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
    flex: 0 0 auto;
    border: 1px solid var(--line);
    background: #fff;
    color: var(--ink-on-light);
    padding: 8px 14px;
    font: inherit;
    cursor: pointer;
}

.icon-btn.is-primary {
    background: var(--accent);
    border-color: var(--accent);
    color: #fff;
}

.icon-btn:disabled {
    opacity: 0.6;
    cursor: default;
}
</style>
