<template>
    <div class="app-shell" :style="shellStyle">
        <ForestBackdrop />
        <header class="top-bar">
            <div class="top-leading">
                <button
                    v-if="view !== 'workspaces'"
                    type="button"
                    class="bar-btn"
                    @click="view = 'workspaces'"
                >
                    Back
                </button>
                <h1 v-if="view === 'threads' && activeWorkspace">
                    {{ activeWorkspace.label }}
                </h1>
                <h1 v-else-if="view === 'open'">Open threads</h1>
            </div>
            <div class="top-actions">
                <template v-if="view === 'threads'">
                    <button
                        type="button"
                        class="bar-btn"
                        @click="threadScene?.openFinder()"
                    >
                        Find threads
                    </button>
                    <button
                        type="button"
                        class="bar-btn"
                        @click="threadScene?.regenerate()"
                    >
                        Regenerate
                    </button>
                    <button
                        type="button"
                        class="bar-btn is-primary"
                        @click="threadScene?.goToWorkspace()"
                    >
                        Go to workspace
                    </button>
                </template>
                <template v-else-if="view === 'workspaces' && hasApi">
                    <button
                        type="button"
                        class="bar-btn"
                        @click="view = 'open'"
                    >
                        Open threads
                    </button>
                    <button
                        type="button"
                        class="bar-btn"
                        @click="workspaceScene?.openFinder()"
                    >
                        Add
                    </button>
                    <button
                        type="button"
                        class="bar-btn is-primary"
                        @click="newThreadOpen = true"
                    >
                        New thread
                    </button>
                </template>
                <button
                    type="button"
                    class="cog"
                    aria-label="Open browser"
                    :disabled="!hasApi"
                    @click="openBrowser"
                >
                    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                        <path
                            fill="currentColor"
                            d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm7.4 9h-3.16a15.4 15.4 0 0 0-1.2-5.1A8.03 8.03 0 0 1 19.4 11ZM12 4c.9 0 2.3 1.9 3.05 5H8.95C9.7 5.9 11.1 4 12 4ZM4.6 13h3.16a15.4 15.4 0 0 0 1.2 5.1A8.03 8.03 0 0 1 4.6 13Zm3.16-2H4.6a8.03 8.03 0 0 1 4.36-5.1A15.4 15.4 0 0 0 7.76 11ZM12 20c-.9 0-2.3-1.9-3.05-5h6.1C14.3 18.1 12.9 20 12 20Zm1.24-7H10.76a13.5 13.5 0 0 1-1.08-4h5.64a13.5 13.5 0 0 1-1.08 4Zm2.84 5.1a15.4 15.4 0 0 0 1.2-5.1h3.16a8.03 8.03 0 0 1-4.36 5.1Z"
                        />
                    </svg>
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
                <OpenThreadsScene
                    v-else-if="view === 'open'"
                    ref="openThreadsScene"
                />
                <ThreadScene
                    v-else
                    ref="threadScene"
                    :workspace-id="activeWorkspace!.id"
                    :workspace-label="activeWorkspace!.label"
                    :workspace-path="activeWorkspace!.workspacePath!"
                    :initial-thread-id="initialThreadId"
                    @back="view = 'workspaces'"
                />
            </template>
        </main>
        <NewThreadPanel
            v-if="newThreadOpen"
            @close="newThreadOpen = false"
            @started="onThreadStarted"
        />
        <SettingsPanel
            v-if="settingsOpen"
            @close="settingsOpen = false"
            @saved="onSettingsSaved"
        />
    </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import type { CharacterEntity } from './characters/types.js';
import type { StartThreadResult } from '../electron/Api.js';
import ForestBackdrop from './components/ForestBackdrop.vue';
import NewThreadPanel from './components/NewThreadPanel.vue';
import SettingsPanel from './components/SettingsPanel.vue';
import { forestGroundRatio } from './forest/ForestGround.js';
import OpenThreadsScene from './scenes/OpenThreadsScene.vue';
import ThreadScene from './scenes/ThreadScene.vue';
import WorkspaceScene from './scenes/WorkspaceScene.vue';

const hasApi = typeof window !== 'undefined' && Boolean(window.agentController);
const view = ref<'workspaces' | 'threads' | 'open'>('workspaces');
const settingsOpen = ref(false);
const newThreadOpen = ref(false);
// A thread to open in the terminal panel as soon as its workspace view mounts.
const initialThreadId = ref<string | null>(null);
const activeWorkspace = ref<CharacterEntity | null>(null);
const workspaceScene = ref<{
    refresh: () => Promise<void>;
    openFinder: () => void;
} | null>(null);
const openThreadsScene = ref<{ refresh: () => Promise<void> } | null>(null);
const threadScene = ref<{
    openFinder: () => void;
    regenerate: () => Promise<void>;
    goToWorkspace: () => Promise<void>;
} | null>(null);

const shellStyle = {
    '--forest-ground': String(forestGroundRatio),
};

function openWorkspace(entity: CharacterEntity) {
    initialThreadId.value = null;
    activeWorkspace.value = entity;
    view.value = 'threads';
}

function onThreadStarted(result: StartThreadResult) {
    newThreadOpen.value = false;
    activeWorkspace.value = {
        id: result.workspaceId,
        kind: 'workspace',
        label: result.workspaceName,
        personalityId: result.workspaceId,
        workspacePath: result.workspacePath,
        open: true,
    };
    initialThreadId.value = result.threadId;
    view.value = 'threads';
}

async function openBrowser() {
    await window.agentController.openBrowser();
}

async function onSettingsSaved() {
    if (view.value === 'workspaces') {
        await workspaceScene.value?.refresh();
    } else if (view.value === 'open') {
        await openThreadsScene.value?.refresh();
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
    min-height: 42px;
}

.top-leading {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
    flex: 1;
}

h1 {
    margin: 0;
    min-width: 0;
    font-size: clamp(1.4rem, 2.4vw, 2rem);
    font-weight: 650;
    color: #e8efe4;
    text-shadow: 0 1px 0 #0a120c, 0 0 18px rgba(0, 0, 0, 0.55);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.top-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: 0 0 auto;
}

.app-main {
    flex: 1;
    min-height: 0;
}

.bar-btn,
.cog {
    border: 1px solid rgba(190, 210, 180, 0.28);
    background: rgba(12, 22, 16, 0.72);
    color: #e8efe4;
    height: 42px;
    display: grid;
    place-items: center;
    padding: 0 14px;
    font: inherit;
    backdrop-filter: blur(6px);
    cursor: pointer;
}

.bar-btn.is-primary {
    background: var(--accent);
    border-color: var(--accent);
    color: #fff;
}

.cog {
    width: 42px;
    padding: 0;
}

.bar-btn:hover,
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
