<template>
    <div class="app-shell" :style="shellStyle">
        <ForestBackdrop />
        <header class="top-bar">
            <div class="top-leading">
                <RuneButton
                    v-if="view !== 'workspaces'"
                    icon="back"
                    label="Back to workspaces"
                    @click="view = 'workspaces'"
                />
                <PennantBanner
                    v-if="view === 'threads' && activeWorkspace"
                    :key="activeWorkspace.id"
                    :title="activeWorkspace.label"
                />
                <PennantBanner v-else-if="view === 'open'" title="Open threads" />
            </div>
            <div class="top-actions">
                <template v-if="view === 'threads'">
                    <RuneButton icon="search" label="Find threads" @click="threadScene?.openFinder()" />
                    <RuneButton
                        icon="sparkle"
                        label="Regenerate personality"
                        @click="threadScene?.regenerate()"
                    />
                    <RuneButton
                        icon="open"
                        tone="gold"
                        label="Go to workspace"
                        @click="threadScene?.goToWorkspace()"
                    />
                </template>
                <template v-else-if="view === 'workspaces' && hasApi">
                    <RuneButton icon="flame" label="Open threads" @click="view = 'open'" />
                    <RuneButton icon="plus" label="Add workspace" @click="workspaceScene?.openFinder()" />
                    <RuneButton
                        icon="quill"
                        tone="gold"
                        label="New thread"
                        @click="newThreadOpen = true"
                    />
                </template>
                <span class="divider" aria-hidden="true" />
                <RuneButton icon="globe" label="Open browser" :disabled="!hasApi" @click="openBrowser" />
                <RuneButton icon="cog" label="Settings" :disabled="!hasApi" @click="settingsOpen = true" />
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
import '@fontsource/vt323/400.css';
import type { CharacterEntity } from './characters/types.js';
import type { StartThreadResult } from '../electron/Api.js';
import ForestBackdrop from './components/ForestBackdrop.vue';
import NewThreadPanel from './components/NewThreadPanel.vue';
import PennantBanner from './components/scroll/PennantBanner.vue';
import RuneButton from './components/scroll/RuneButton.vue';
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
    min-height: 51px;
}

.top-leading {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
    flex: 1;
}

.top-actions {
    display: flex;
    align-items: center;
    gap: 9px;
    flex: 0 0 auto;
}

.app-main {
    flex: 1;
    min-height: 0;
}

.divider {
    width: 3px;
    height: 30px;
    margin: 0 3px;
    background: rgba(190, 210, 180, 0.22);
}

.boot-hint {
    margin-top: 48px;
    color: var(--mute);
}

.boot-hint code {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
</style>
