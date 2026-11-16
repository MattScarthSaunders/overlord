<template>
    <div class="app-shell" :style="shellStyle">
        <ForestBackdrop />
        <header class="top-bar">
            <h1>{{ title }}</h1>
            <div class="top-actions">
                <button
                    v-if="view === 'workspaces' && hasApi"
                    type="button"
                    class="add"
                    @click="workspaceScene?.openFinder()"
                >
                    Add
                </button>
                <button
                    type="button"
                    class="cog"
                    aria-label="Settings"
                    :disabled="!hasApi"
                    @click="settingsOpen = true"
                >
                    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                        <path
                            fill="currentColor"
                            d="M19.14 12.94c.04-.31.06-.63.06-.94s-.02-.63-.06-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.6-.22l-2.39.96a7.1 7.1 0 0 0-1.63-.94l-.36-2.54a.5.5 0 0 0-.5-.42h-3.84a.5.5 0 0 0-.5.42l-.36 2.54c-.58.23-1.12.54-1.63.94l-2.39-.96a.5.5 0 0 0-.6.22L2.77 8.84a.5.5 0 0 0 .12.64l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94L2.89 14.52a.5.5 0 0 0-.12.64l1.92 3.32c.14.24.43.34.68.24l2.39-.96c.5.4 1.05.72 1.63.94l.36 2.54c.05.24.26.42.5.42h3.84c.24 0 .45-.18.5-.42l.36-2.54c.58-.22 1.12-.54 1.63-.94l2.39.96c.25.1.54 0 .68-.24l1.92-3.32a.5.5 0 0 0-.12-.64l-2.03-1.58ZM12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7Z"
                        />
                    </svg>
                </button>
            </div>
        </header>
        <main class="app-main">
            <p v-if="!hasApi" class="boot-hint">
                Open this app with <code>npm start</code> in Electron — the browser shell has no agent bridge.
            </p>
            <template v-else>
                <WorkspaceScene
                    v-if="view === 'workspaces'"
                    ref="workspaceScene"
                    @open-workspace="openWorkspace"
                />
                <ThreadScene
                    v-else
                    :workspace-id="activeWorkspace!.id"
                    :workspace-label="activeWorkspace!.label"
                    :workspace-path="activeWorkspace!.workspacePath!"
                    @back="view = 'workspaces'"
                />
            </template>
        </main>
        <SettingsPanel
            v-if="settingsOpen"
            @close="settingsOpen = false"
            @saved="onSettingsSaved"
        />
    </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { CharacterEntity } from './characters/types.js';
import ForestBackdrop from './components/ForestBackdrop.vue';
import SettingsPanel from './components/SettingsPanel.vue';
import { forestGroundRatio } from './forest/ForestGround.js';
import ThreadScene from './scenes/ThreadScene.vue';
import WorkspaceScene from './scenes/WorkspaceScene.vue';

const hasApi = typeof window !== 'undefined' && Boolean(window.agentController);
const view = ref<'workspaces' | 'threads'>('workspaces');
const settingsOpen = ref(false);
const activeWorkspace = ref<CharacterEntity | null>(null);
const workspaceScene = ref<{
    refresh: () => Promise<void>;
    openFinder: () => void;
} | null>(null);

const shellStyle = {
    '--forest-ground': String(forestGroundRatio),
};

const title = computed(() => {
    if (view.value === 'threads' && activeWorkspace.value) {
        return activeWorkspace.value.label;
    }
    return 'Your horde';
});

function openWorkspace(entity: CharacterEntity) {
    activeWorkspace.value = entity;
    view.value = 'threads';
}

async function onSettingsSaved() {
    if (view.value === 'workspaces') {
        await workspaceScene.value?.refresh();
    }
}
</script>

<style scoped>
.app-shell {
    position: relative;
    height: 100%;
    display: flex;
    flex-direction: column;
    padding: 28px 32px 0;
    background: #050806;
    overflow: hidden;
}

.top-bar,
.app-main {
    position: relative;
    z-index: 2;
}

.top-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 18px;
}

h1 {
    margin: 0;
    font-size: clamp(1.8rem, 3vw, 2.4rem);
    font-weight: 650;
    color: #e8efe4;
    text-shadow: 0 1px 0 #0a120c, 0 0 18px rgba(0, 0, 0, 0.55);
}

.top-actions {
    display: flex;
    align-items: center;
    gap: 8px;
}

.app-main {
    flex: 1;
    min-height: 0;
}

.add,
.cog {
    border: 1px solid rgba(190, 210, 180, 0.28);
    background: rgba(12, 22, 16, 0.72);
    color: #e8efe4;
    height: 42px;
    display: grid;
    place-items: center;
    backdrop-filter: blur(6px);
}

.add {
    background: var(--accent);
    border-color: var(--accent);
    color: #fff;
    padding: 0 14px;
}

.cog {
    width: 42px;
}

.add:hover,
.cog:hover {
    filter: brightness(1.08);
}

.boot-hint {
    margin-top: 48px;
    color: var(--mute);
}

.boot-hint code {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
</style>
