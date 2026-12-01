<template>
    <ScrollPanel :title="title" :subtitle="subtitle" @close="emit('close')">
        <template #runes>
            <RuneButton
                v-if="workspace"
                icon="back"
                label="Choose another workspace"
                :disabled="busy"
                @click="workspace = null"
            />
        </template>

        <!-- First, the workspace: a new (or any other) folder, or one already known. -->
        <template v-if="!workspace">
            <h4>New or other folder</h4>
            <form class="path-form" @submit.prevent="add(typedPath)">
                <RuneButton icon="folder" label="Choose a folder…" :disabled="busy" @click="chooseFolder" />
                <input
                    v-model="typedPath"
                    type="text"
                    placeholder="~/code/new-project"
                    spellcheck="false"
                    :disabled="busy"
                />
                <RuneButton
                    icon="check"
                    tone="gold"
                    label="Use this folder"
                    :disabled="busy || !typedPath.trim()"
                    @click="add(typedPath)"
                />
            </form>
            <p class="hint">Pick a folder, or type a path. Folders that don't exist yet are created.</p>

            <p v-if="error" class="error">{{ error }}</p>
            <p v-if="busy" class="status">Opening the workspace…</p>

            <h4>Existing workspace</h4>
            <input v-model="query" type="search" placeholder="Filter workspaces..." :disabled="busy" />
            <p v-if="loading" class="status">Loading workspaces...</p>
            <p v-else-if="!filtered.length" class="status">No workspaces match.</p>
            <ul v-else class="ink-list">
                <li v-for="choice in filtered" :key="choice.path">
                    <button
                        type="button"
                        class="ink-row"
                        :class="{ 'is-open': choice.open }"
                        :disabled="busy"
                        @click="add(choice.path)"
                    >
                        <span>{{ choice.name }}</span>
                        <span class="hint">{{ choice.meta }}</span>
                        <span class="path">{{ choice.path }}</span>
                    </button>
                </li>
            </ul>
        </template>

        <!-- Then, if wanted, a thread in it. -->
        <template v-else>
            <p class="hint">
                <strong>{{ workspace.workspaceName }}</strong> is in the camp.
                Start a thread there now, or just go to it.
            </p>
            <section class="providers">
                <button type="button" class="ink-row provider" :disabled="busy" @click="startThread('cursor')">
                    <strong>Cursor</strong>
                    <span class="hint">Starts <code>cursor-agent</code></span>
                </button>
                <button
                    type="button"
                    class="ink-row provider"
                    :disabled="busy || !claudeEnabled"
                    @click="startThread('claude')"
                >
                    <strong>Claude</strong>
                    <span v-if="claudeEnabled" class="hint">Starts <code>claude</code></span>
                    <span v-else class="hint">Turn Claude on in Settings first</span>
                </button>
                <button
                    type="button"
                    class="ink-row provider"
                    :disabled="busy || !codexEnabled"
                    @click="startThread('codex')"
                >
                    <strong>Codex</strong>
                    <span v-if="codexEnabled" class="hint">Starts <code>codex</code>; shows in the ChatGPT app</span>
                    <span v-else class="hint">Turn Codex on in Settings first</span>
                </button>
                <button
                    type="button"
                    class="ink-row provider"
                    :disabled="busy || !antigravityEnabled"
                    @click="startThread('antigravity')"
                >
                    <strong>Antigravity</strong>
                    <span v-if="antigravityEnabled" class="hint">A conversation in the Antigravity app (keep it open)</span>
                    <span v-else class="hint">Turn Antigravity on in Settings first</span>
                </button>
            </section>
            <label class="toggle">
                <input v-model="showInApp" type="checkbox" :disabled="busy" @change="rememberShowInApp" />
                Also show a Claude or Cursor thread in its app
            </label>
            <p v-if="showInApp" class="hint">
                For Cursor, the folder must be a GitHub repository Cursor can reach, with your
                Cursor API key in Settings. The agent still runs on this machine.
                Codex and Antigravity threads always show in their apps.
            </p>
            <button type="button" class="ink-row skip" :disabled="busy" @click="emit('workspaceReady', workspace)">
                <span>Not now</span>
                <span class="hint">Go to the workspace without starting a thread</span>
            </button>
            <p v-if="error" class="error">{{ error }}</p>
            <p v-if="busy" class="status">Starting the thread…</p>
        </template>
    </ScrollPanel>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { AddedWorkspace, AgentProvider, StartThreadResult } from '../../electron/Api.js';
import RuneButton from './scroll/RuneButton.vue';
import ScrollPanel from './scroll/ScrollPanel.vue';

/**
 * The one "make a new thing" scroll, behind the bar's + rune. First a
 * workspace: a new folder, or one already known (opened in the editor if it
 * isn't, which puts it in the camp). Then, optionally, a thread in it. Either
 * way the app goes to the workspace's threads.
 */
const emit = defineEmits<{
    close: [];
    /** A thread was started (in the workspace given). */
    started: [result: StartThreadResult];
    /** The workspace is in the app; no thread wanted. */
    workspaceReady: [workspace: AddedWorkspace];
}>();

type WorkspaceChoice = {
    path: string;
    name: string;
    open: boolean;
    meta: string;
};

const workspace = ref<AddedWorkspace | null>(null);
const claudeEnabled = ref(false);
const codexEnabled = ref(false);
const antigravityEnabled = ref(false);
const loading = ref(true);
const busy = ref(false);
const error = ref('');
const query = ref('');
const typedPath = ref('');
const choices = ref<WorkspaceChoice[]>([]);

// A thread started here also shows in its provider's own app (Claude's Remote
// Control, or a Cursor agent run on this machine). Remembered (in this
// browser only) for next time.
const showInAppKey = 'overlord.showInApp';
const showInApp = ref(readShowInApp());

function readShowInApp(): boolean {
    try {
        // Before Cursor could, this was Claude's alone.
        return (localStorage.getItem(showInAppKey) ?? localStorage.getItem('overlord.showInClaudeApp')) === 'true';
    } catch {
        return false;
    }
}

function rememberShowInApp() {
    try {
        localStorage.setItem(showInAppKey, String(showInApp.value));
    } catch {
        // Not remembered; it still applies to this thread.
    }
}

const title = computed(() => (workspace.value ? 'New thread' : 'Add workspace'));
const subtitle = computed(() => (
    workspace.value ? 'Which agent should run it?' : 'Start somewhere new, or pick a workspace'
));

const filtered = computed(() => {
    const needle = query.value.trim().toLowerCase();
    if (!needle) {
        return choices.value;
    }
    return choices.value.filter((choice) => (
        choice.name.toLowerCase().includes(needle)
        || choice.path.toLowerCase().includes(needle)
    ));
});

onMounted(async () => {
    const [settings, catalog] = await Promise.all([
        window.overlordApp.getSettings(),
        window.overlordApp.listCatalogWorkspaces(),
    ]);
    claudeEnabled.value = settings.claudeEnabled;
    codexEnabled.value = settings.codexEnabled !== false;
    antigravityEnabled.value = settings.antigravityEnabled !== false;
    choices.value = catalog
        .map((entry) => ({
            path: entry.path,
            name: entry.name,
            open: entry.open,
            meta: `${entry.threadCount} thread${entry.threadCount === 1 ? '' : 's'}`
                + (entry.open ? ' · in the camp' : ''),
        }))
        // Those already in the camp first.
        .sort((a, b) => Number(b.open) - Number(a.open) || a.name.localeCompare(b.name));
    loading.value = false;
});

async function chooseFolder() {
    const folder = await window.overlordApp.chooseDirectory();
    if (folder) {
        await add(folder);
    }
}

/** Make the folder a workspace in the app, then offer a thread in it. */
async function add(directory: string) {
    if (busy.value || !directory.trim()) {
        return;
    }
    await attempt(async () => {
        workspace.value = await window.overlordApp.addWorkspace(directory);
    });
}

async function startThread(provider: AgentProvider) {
    const chosen = workspace.value;
    if (!chosen || busy.value) {
        return;
    }
    await attempt(async () => {
        emit('started', await window.overlordApp.startThread(provider, chosen.workspacePath, {
            showInApp: showInApp.value,
        }));
    });
}

async function attempt(action: () => Promise<void>) {
    busy.value = true;
    error.value = '';
    try {
        await action();
    } catch (caught) {
        // IPC wraps main-process errors: "Error invoking remote method 'x': Error: msg".
        const message = caught instanceof Error ? caught.message : String(caught);
        error.value = message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
    } finally {
        busy.value = false;
    }
}
</script>

<style scoped>
.path-form {
    display: flex;
    align-items: center;
    gap: 9px;
}

.ink-row.is-open {
    border-style: dashed;
}

.path {
    font-size: 1.05rem;
    color: #a0815a;
    word-break: break-all;
}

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

.skip {
    padding: 9px 12px;
}

.toggle {
    display: flex;
    margin: 3px 0;
}
</style>
