<template>
    <div class="app-frame">
        <div class="app-shell" :style="shellStyle">
            <ForestBackdrop />
            <!-- Where we are; the buttons live in the bottom bar. -->
            <header class="top-bar">
                <PennantBanner
                    v-if="view === 'threads' && activeWorkspace"
                    :key="activeWorkspace.id"
                    :title="activeWorkspace.label"
                />
                <PennantBanner v-else-if="view === 'open'" title="Open threads" />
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
                        @ready="dismissLoadingScreen"
                    />
                    <OpenThreadsScene
                        v-else-if="view === 'open'"
                        ref="openThreadsScene"
                        @ready="dismissLoadingScreen"
                    />
                    <ThreadScene
                        v-else
                        ref="threadScene"
                        :workspace-id="activeWorkspace!.id"
                        :workspace-label="activeWorkspace!.label"
                        :workspace-path="activeWorkspace!.workspacePath!"
                        :initial-thread-id="initialThreadId"
                        :initial-thread-title="initialThreadTitle"
                        @back="view = 'workspaces'"
                        @terminal-change="terminalThreadId = $event"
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
            <Transition :css="false" @leave="onSummonerLeave">
                <OverlordSummoner
                    v-if="hasApi && !overlordOpen"
                    :busy="overlordBusy"
                    :talking="overlordSpeaking"
                    @summon="overlordOpen = true"
                />
            </Transition>
            <Transition :css="false" @leave="onOverlordLeave">
                <OverlordPanel v-if="overlordOpen" @close="overlordOpen = false" />
            </Transition>
        </div>
        <BottomBar>
            <!-- The two top-level views: every open thread (the default), or the camp
                 of workspaces. From the camp, or inside a workspace, it goes to the
                 open threads; from the open threads, back to the camp. -->
            <RuneButton
                v-if="view === 'open'"
                icon="campfire"
                label="Workspaces"
                :disabled="!hasApi"
                @click="view = 'workspaces'"
            />
            <RuneButton
                v-else
                icon="scroll"
                label="Open threads"
                :disabled="!hasApi"
                @click="view = 'open'"
            />
            <template v-if="hasApi">
                <RuneButton
                    v-if="view === 'threads'"
                    icon="back"
                    label="Back to workspaces"
                    @click="view = 'workspaces'"
                />
                <RuneButton
                    v-if="view === 'workspaces'"
                    icon="plus"
                    label="Add workspace"
                    @click="workspaceScene?.openFinder()"
                />
                <template v-if="view === 'threads'">
                    <RuneButton icon="search" label="Find threads" @click="threadScene?.openFinder()" />
                    <RuneButton
                        icon="open"
                        label="Go to workspace"
                        @click="threadScene?.goToWorkspace()"
                    />
                </template>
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
        </BottomBar>
    </div>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import '@fontsource/vt323/400.css';
import type { CharacterEntity } from './characters/types.js';
import type { OverlordCommand, OverlordEvent, StartThreadResult } from '../electron/Api.js';
import BottomBar from './components/bar/BottomBar.vue';
import ForestBackdrop from './components/ForestBackdrop.vue';
import NewThreadPanel from './components/NewThreadPanel.vue';
import OverlordPanel from './components/overlord/OverlordPanel.vue';
import OverlordSummoner from './components/overlord/OverlordSummoner.vue';
import { departOverlord, raiseSwing } from './components/overlord/swingMotion.js';
import { summonerHiddenAt } from './components/overlord/overlordArt.js';
import { useOverlordSpeaking } from './components/overlord/speaking.js';
import PennantBanner from './components/scroll/PennantBanner.vue';
import RuneButton from './components/scroll/RuneButton.vue';
import SettingsPanel from './components/SettingsPanel.vue';
import { forestGroundRatio } from './forest/ForestGround.js';
import OpenThreadsScene from './scenes/OpenThreadsScene.vue';
import ThreadScene from './scenes/ThreadScene.vue';
import WorkspaceScene from './scenes/WorkspaceScene.vue';
import { dismissLoadingScreen } from './loading/LoadingScreen.js';

const hasApi = typeof window !== 'undefined' && Boolean(window.agentController);
// Every open thread is the most useful view, so the app opens on it.
const view = ref<'workspaces' | 'threads' | 'open'>('open');
const settingsOpen = ref(false);
const newThreadOpen = ref(false);
// A thread to open in the terminal panel as soon as its workspace view mounts.
const initialThreadId = ref<string | null>(null);
const initialThreadTitle = ref<string | null>(null);
// The thread whose terminal scroll is open in the threads view.
const terminalThreadId = ref<string | null>(null);
const overlordOpen = ref(false);
const overlordBusy = ref(false);
const { speaking: overlordSpeaking, onEvent: trackOverlordSpeaking } = useOverlordSpeaking();
const activeWorkspace = ref<CharacterEntity | null>(null);
const workspaceScene = ref<{
    refresh: () => Promise<void>;
    openFinder: () => void;
} | null>(null);
const openThreadsScene = ref<{ refresh: () => Promise<void> } | null>(null);
const threadScene = ref<{
    openFinder: () => void;
    goToWorkspace: () => Promise<void>;
    refresh: () => Promise<void>;
} | null>(null);

const shellStyle = {
    '--forest-ground': String(forestGroundRatio),
};

function openWorkspace(entity: CharacterEntity) {
    initialThreadId.value = null;
    initialThreadTitle.value = null;
    terminalThreadId.value = null;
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
    initialThreadTitle.value = 'New thread';
    view.value = 'threads';
}

async function openBrowser() {
    await window.agentController.openBrowser();
}

async function onSettingsSaved() {
    await refreshScene();
}

async function refreshScene() {
    if (view.value === 'workspaces') {
        await workspaceScene.value?.refresh();
    } else if (view.value === 'open') {
        await openThreadsScene.value?.refresh();
    } else {
        await threadScene.value?.refresh();
    }
}

// --- The overlord ---------------------------------------------------------
// It hides itself after a request that navigated somewhere, unless that same
// request also changed settings (then the user will want to see its answer).
let turnNavigated = false;
let turnChangedSettings = false;
const unsubscribers: Array<() => void> = [];

async function onOverlordCommand(command: OverlordCommand) {
    if (command.type === 'showView') {
        turnNavigated = true;
        settingsOpen.value = false;
        newThreadOpen.value = false;
        view.value = command.view;
        return;
    }
    if (command.type === 'showWorkspace') {
        turnNavigated = true;
        settingsOpen.value = false;
        newThreadOpen.value = false;
        const sameWorkspace = view.value === 'threads' && activeWorkspace.value?.id === command.workspaceId;
        if (!sameWorkspace) {
            activeWorkspace.value = {
                id: command.workspaceId,
                kind: 'workspace',
                label: command.workspaceName,
                personalityId: command.workspaceId,
                workspacePath: command.workspacePath,
                open: true,
            };
        }
        // Clear first so asking for the same thread again still opens it.
        initialThreadId.value = null;
        await nextTick();
        initialThreadTitle.value = command.threadTitle;
        initialThreadId.value = command.threadId;
        view.value = 'threads';
        return;
    }
    if (command.type === 'showSettings') {
        turnNavigated = true;
        newThreadOpen.value = false;
        settingsOpen.value = true;
        return;
    }
    if (command.type === 'settingsChanged') {
        turnChangedSettings = true;
    }
    await refreshScene();
}

function onOverlordEvent(event: OverlordEvent) {
    trackOverlordSpeaking(event);
    if (event.type !== 'busy') {
        return;
    }
    overlordBusy.value = event.busy;
    if (event.busy) {
        turnNavigated = false;
        turnChangedSettings = false;
    } else if (turnNavigated && !turnChangedSettings) {
        overlordOpen.value = false;
    }
}

/** Reel the overlord back up before his panel goes. */
function onOverlordLeave(el: Element, done: () => void) {
    void departOverlord(el as HTMLElement).finally(done);
}

/** The rope (or the peeking overlord) is drawn up as the full one comes down. */
function onSummonerLeave(el: Element, done: () => void) {
    // Only if he's hanging down: reeling up a hidden swing would dip it
    // into view first.
    const swing = (el as HTMLElement).querySelector<HTMLElement>('[data-swing][data-lowered="true"]');
    // The pull-rope is drawn back up out of view too.
    const rope = (el as HTMLElement).querySelector<HTMLElement>('[data-rope]');
    const ropeUp = rope?.animate(
        [{ transform: 'translateY(0)' }, { transform: 'translateY(-200px)' }],
        { duration: 380, easing: 'ease-in', fill: 'forwards' },
    ).finished;
    void Promise.all([
        swing ? raiseSwing(swing, summonerHiddenAt, 380) : Promise.resolve(),
        ropeUp ?? Promise.resolve(),
    ]).catch(() => undefined).finally(done);
}

function reportUi() {
    if (!hasApi) {
        return;
    }
    const workspace = view.value === 'threads' ? activeWorkspace.value : null;
    void window.agentController.overlordReportUi({
        view: view.value,
        workspaceId: workspace?.id ?? null,
        workspaceName: workspace?.label ?? null,
        workspacePath: workspace?.workspacePath ?? null,
        threadId: view.value === 'threads' ? terminalThreadId.value : null,
        settingsOpen: settingsOpen.value,
        overlordOpen: overlordOpen.value,
    });
}

watch([view, activeWorkspace, terminalThreadId, settingsOpen, overlordOpen], reportUi);

onMounted(async () => {
    if (!hasApi) {
        dismissLoadingScreen();
        return;
    }
    unsubscribers.push(window.agentController.onOverlordCommand((command) => {
        void onOverlordCommand(command);
    }));
    unsubscribers.push(window.agentController.onOverlordEvent(onOverlordEvent));
    reportUi();
    const [config, history] = await Promise.all([
        window.agentController.overlordGetConfig(),
        window.agentController.overlordHistory(),
    ]);
    overlordBusy.value = history.busy;
    // First launch: introduce the overlord so its provider can be chosen.
    if (!config.configured && !readFlag('overlord.introduced')) {
        writeFlag('overlord.introduced');
        overlordOpen.value = true;
    }
});

onBeforeUnmount(() => {
    unsubscribers.forEach((unsubscribe) => unsubscribe());
});

function readFlag(key: string): boolean {
    try {
        return localStorage.getItem(key) === '1';
    } catch {
        return false;
    }
}

function writeFlag(key: string) {
    try {
        localStorage.setItem(key, '1');
    } catch {
        // Without storage the introduction just shows again next time.
    }
}
</script>

<style scoped>
.app-frame {
    /* The layout's height; a window too narrow to fill shows it centred. */
    height: 100%;
    max-height: 844px;
    width: 100%;
    margin-block: auto;
    display: flex;
    flex-direction: column;
    background: #050806;
}

/* The scene: always the height it was laid out for (the bar sits below). */
.app-shell {
    position: relative;
    flex: 1;
    min-height: 0;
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
    gap: 12px;
    margin-bottom: 18px;
    min-height: 51px;
    /* Only the pennant here: let clicks through to the scene elsewhere. */
    pointer-events: none;
}

.top-bar > * {
    pointer-events: auto;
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
