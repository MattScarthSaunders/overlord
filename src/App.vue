<template>
    <div class="app-frame">
        <div class="app-shell" :style="shellStyle">
            <ForestBackdrop />
            <!-- Where we are, on a pennant bracketed to the side of the window: it
                 furls away as a view is left and unfurls for the next. The buttons
                 live in the bottom bar. -->
            <header class="top-bar">
                <Transition name="pennant" mode="out-in">
                    <PennantBanner
                        v-if="appRevealed && pennant"
                        :key="pennant.key"
                        :title="pennant.title"
                    />
                </Transition>
                <Transition name="gift">
                    <RewardsGift
                        v-if="hasApi && appRevealed && rewardsReady.length && !overlordOpen"
                        class="top-gift"
                        :count="rewardsReady.length"
                        @open="openRewards"
                    />
                </Transition>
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
            <Transition :css="false" @leave="rollAway">
                <CreatePanel
                    v-if="createOpen"
                    @close="createOpen = false"
                    @started="onThreadStarted"
                    @workspace-ready="onWorkspaceReady"
                />
            </Transition>
            <Transition :css="false" @leave="rollAway">
                <PairRequestPanel
                    v-if="pairRequest"
                    :key="pairRequest.id"
                    :request="pairRequest"
                    @close="pairRequest = null"
                />
            </Transition>
            <Transition :css="false" @leave="rollAway">
                <SettingsPanel
                    v-if="settingsOpen"
                    :section="settingsSection"
                    :initial-tab="settingsTab"
                    @close="settingsOpen = false"
                    @saved="onSettingsSaved"
                    @restart-setup="restartSetup"
                />
            </Transition>
            <Transition :css="false" @leave="rollAway">
                <SlackPanel v-if="slackOpen && slack" :state="slack" @close="slackOpen = false" />
            </Transition>
            <Transition :css="false" @leave="onSummonerLeave">
                <OverlordSummoner
                    v-if="hasApi && appRevealed && !overlordOpen"
                    :busy="overlordBusy"
                    :talking="overlordSpeaking"
                    @summon="overlordOpen = true"
                />
            </Transition>
            <Transition :css="false" @leave="onOverlordLeave">
                <OverlordPanel v-if="overlordOpen" :rewards="overlordRewards" :hall="overlordHall" @close="closeOverlord" @open-settings="openSettingsFromOverlord" />
            </Transition>
        </div>
        <BottomBar>
            <!-- Left of the divider, this view's own runes: they drop out of the bar
                 as it's left, and the next view's drop in. -->
            <template #view>
                <Transition name="runes" mode="out-in" :duration="{ enter: 560, leave: 240 }">
                    <div :key="view" class="bar-runes">
                        <template v-if="hasApi && view === 'threads'">
                            <RuneButton
                                icon="back"
                                label="Back to workspaces"
                                @click="view = 'workspaces'"
                            />
                            <RuneButton icon="search" label="Find threads" @click="threadScene?.openFinder()" />
                            <!-- A band has no folder to open. -->
                            <RuneButton
                                v-if="!activeIsBand"
                                icon="open"
                                label="Go to workspace"
                                @click="threadScene?.goToWorkspace()"
                            />
                        </template>
                    </div>
                </Transition>
            </template>
            <!-- Right of it, the runes that are always there. -->
            <!-- Make something: add a workspace, and start a thread in it if wanted. -->
            <RuneButton
                icon="plus"
                tone="gold"
                label="New workspace or thread"
                :disabled="!hasApi"
                @click="createOpen = true"
            />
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
            <!-- Slack messages for the user, and what they'd set off. -->
            <RuneButton
                icon="raven"
                :tone="slackWaiting || slackExposed ? 'gold' : 'cyan'"
                :label="slackLabel"
                :disabled="!hasApi || !slack"
                @click="slackOpen = true"
            />
            <RuneButton icon="globe" label="Open browser" :disabled="!hasApi" @click="openBrowser" />
            <!-- The rewards: what levels bring, and claiming them (also the gift box). -->
            <RuneButton
                icon="gift"
                :tone="rewardsReady.length ? 'gold' : 'cyan'"
                :label="rewardsReady.length ? `Rewards (${rewardsReady.length} to claim)` : 'Rewards'"
                :disabled="!hasApi"
                @click="openRewards"
            />
            <!-- The hall of fame, once it's claimed (level 25). -->
            <RuneButton
                v-if="hasUnlocked('hallOfFame')"
                icon="trophy"
                label="The hall of fame"
                :disabled="!hasApi"
                @click="openHall"
            />
            <RuneButton icon="cog" label="Settings" :disabled="!hasApi" @click="openSettings()" />
            <!-- A newer release is out: Settings shows how to get it. -->
            <RuneButton
                v-if="update?.available"
                icon="download"
                tone="gold"
                :label="`Version ${update.latest} is out`"
                @click="openSettings('updates')"
            />
        </BottomBar>
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import '@fontsource/vt323/400.css';
import type { CharacterEntity } from './characters/types.js';
import type { AddedWorkspace, OverlordCommand, OverlordEvent, StartThreadResult, UpdateStatus } from '../electron/Api.js';
import BottomBar from './components/bar/BottomBar.vue';
import ForestBackdrop from './components/ForestBackdrop.vue';
import CreatePanel from './components/CreatePanel.vue';
import { speechBetween } from '../electron/progress/Unlocks.js';
import OverlordPanel from './components/overlord/OverlordPanel.vue';
import { isBandWorkspace } from '../electron/adapters/types.js';
import RewardsGift from './components/rewards/RewardsGift.vue';
import { hasUnlocked, rewardsReady } from './progress/level.js';
import OverlordSummoner from './components/overlord/OverlordSummoner.vue';
import { departOverlord, raiseSwing } from './components/overlord/swingMotion.js';
import { summonerHiddenAt } from './components/overlord/overlordArt.js';
import { useOverlordSpeaking } from './components/overlord/speaking.js';
import PennantBanner from './components/scroll/PennantBanner.vue';
import RuneButton from './components/scroll/RuneButton.vue';
import { rollAway } from './components/scroll/scrollMotion.js';
import SettingsPanel from './components/SettingsPanel.vue';
import PairRequestPanel from './components/PairRequestPanel.vue';
import SlackPanel from './components/SlackPanel.vue';
import type { PairRequest, SlackWatchState } from '../electron/Api.js';
import { forestGroundRatio } from './forest/ForestGround.js';
import OpenThreadsScene from './scenes/OpenThreadsScene.vue';
import ThreadScene from './scenes/ThreadScene.vue';
import WorkspaceScene from './scenes/WorkspaceScene.vue';
import { appRevealed, dismissLoadingScreen } from './loading/LoadingScreen.js';
import { reloadAudioSettings } from './audio/audioSettings.js';
import { watchThreadsElsewhere } from './characters/doneWatch.js';

const hasApi = typeof window !== 'undefined' && Boolean(window.overlordApp);
// Settings, opened at a section (the update rune opens it at Updates).
type SettingsTab = 'app' | 'audio' | 'connections' | 'overlord';
const settingsSection = ref<'updates' | null>(null);
const settingsTab = ref<SettingsTab>('app');
function openSettings(section: 'updates' | null = null, tab: SettingsTab = 'app') {
    settingsSection.value = section;
    settingsTab.value = tab;
    settingsOpen.value = true;
}
// The last look for a newer release (a rune shows while one's out).
const update = ref<UpdateStatus | null>(null);
// Every open thread is the most useful view, so the app opens on it.
const view = ref<'workspaces' | 'threads' | 'open'>('open');
const settingsOpen = ref(false);
/** A device asking to connect to the overlord (from the connection server). */
const pairRequest = ref<PairRequest | null>(null);
const createOpen = ref(false);
/** The Slack watcher: what it's seen, and whether it's watching at all. */
const slack = ref<SlackWatchState | null>(null);
const slackOpen = ref(false);
/** Cases that would have started a thread, or asked where to, not yet given an opinion. */
const slackWaiting = computed(() => slack.value?.settings.enabled
    ? slack.value.cases.filter((entry) => !entry.verdict && (entry.state === 'would-start' || entry.state === 'would-ask')).length
    : 0);
/** Keys that reached the model and haven't been dealt with. */
const slackExposed = computed(() => slack.value?.cases.filter((entry) => entry.exposed && !entry.exposed.dealtWith).length ?? 0);
const slackLabel = computed(() => {
    if (slackExposed.value) {
        return 'Slack: a key may need changing';
    }
    if (slack.value?.health === 'trouble') {
        return 'Slack: not watching';
    }
    return slackWaiting.value ? `Slack (${slackWaiting.value} would need work)` : 'Slack';
});
// A thread to open in the terminal panel as soon as its workspace view mounts.
const initialThreadId = ref<string | null>(null);
const initialThreadTitle = ref<string | null>(null);
// The thread whose terminal scroll is open in the threads view.
const terminalThreadId = ref<string | null>(null);
const overlordOpen = ref(false);
/** Asks for the overlord's panel to show the rewards (the gift box, the gift rune): each one counts. */
const overlordRewards = ref(0);

function openRewards() {
    overlordRewards.value += 1;
    overlordOpen.value = true;
}

/** Asks for the overlord's panel to show the hall of fame (the trophy rune). */
const overlordHall = ref(0);

function openHall() {
    overlordHall.value += 1;
    overlordOpen.value = true;
}

function closeOverlord() {
    overlordOpen.value = false;
}

// However he goes, next time he opens on the conversation again.
watch(overlordOpen, (open) => {
    if (!open) {
        overlordRewards.value = 0;
        overlordHall.value = 0;
    }
});
const overlordBusy = ref(false);
const { speaking: overlordSpeaking, onEvent: trackOverlordSpeaking } = useOverlordSpeaking();
const activeWorkspace = ref<CharacterEntity | null>(null);
// A thread finishing in any workspace plays its done sound at once: inside one
// workspace's view (which watches only its own threads), the rest are watched
// here. The camp and open threads views already watch every workspace.
const threadsElsewhere = watchThreadsElsewhere(() =>
    view.value === 'threads' ? activeWorkspace.value?.id ?? null : 'all');
watch(() => [view.value, activeWorkspace.value?.id], () => threadsElsewhere.trigger());
const workspaceScene = ref<{ refresh: () => Promise<void> } | null>(null);
const openThreadsScene = ref<{ refresh: () => Promise<void> } | null>(null);
const threadScene = ref<{
    openFinder: () => void;
    goToWorkspace: () => Promise<void>;
    refresh: () => Promise<void>;
} | null>(null);

/** The title on the pennant, and what makes it a different one (furl, then unfurl). */
const pennant = computed(() => {
    if (view.value === 'open') {
        return { key: 'open', title: 'Open threads' };
    }
    if (view.value === 'workspaces') {
        return { key: 'workspaces', title: 'Workspaces' };
    }
    const workspace = activeWorkspace.value;
    return workspace ? { key: `workspace:${workspace.id}`, title: workspace.label } : null;
});

const shellStyle = {
    '--forest-ground': String(forestGroundRatio),
};

/** The thread view is a band's: its threads have no folder of their own. */
const activeIsBand = computed(() => Boolean(activeWorkspace.value && isBandWorkspace(activeWorkspace.value.id)));

function openWorkspace(entity: CharacterEntity) {
    initialThreadId.value = null;
    initialThreadTitle.value = null;
    terminalThreadId.value = null;
    activeWorkspace.value = entity;
    view.value = 'threads';
}

/** A workspace was added (no thread wanted): go to its threads. */
function onWorkspaceReady(workspace: AddedWorkspace) {
    createOpen.value = false;
    settingsOpen.value = false;
    initialThreadId.value = null;
    initialThreadTitle.value = null;
    terminalThreadId.value = null;
    activeWorkspace.value = {
        id: workspace.workspaceId,
        kind: 'workspace',
        label: workspace.workspaceName,
        personalityId: workspace.workspaceId,
        workspacePath: workspace.workspacePath,
        open: true,
    };
    view.value = 'threads';
}

/** A workspace was added and a thread started in it: go there, its scroll open. */
function onThreadStarted(result: StartThreadResult) {
    createOpen.value = false;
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
    await window.overlordApp.openBrowser();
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
        createOpen.value = false;
        view.value = command.view;
        return;
    }
    if (command.type === 'showWorkspace') {
        turnNavigated = true;
        settingsOpen.value = false;
        createOpen.value = false;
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
        createOpen.value = false;
        openSettings(command.section ?? null, command.tab ?? 'app');
        return;
    }
    if (command.type === 'settingsChanged') {
        turnChangedSettings = true;
        // The overlord changed settings: what the page keeps of them catches up
        // (the sound playing, the orbs, Settings if it's open).
        void reloadAudioSettings();
        window.dispatchEvent(new Event('overlord:usage-settings'));
        window.dispatchEvent(new Event('overlord:settings-changed'));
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
    void window.overlordApp.overlordReportUi({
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
    unsubscribers.push(window.overlordApp.onOverlordCommand((command) => {
        void onOverlordCommand(command);
    }));
    unsubscribers.push(window.overlordApp.onOverlordEvent(onOverlordEvent));
    unsubscribers.push(window.overlordApp.onSlackState((state) => {
        slack.value = state;
    }));
    void window.overlordApp.slackState().then((state) => {
        slack.value = state;
    });
    threadsElsewhere.start();
    unsubscribers.push(() => threadsElsewhere.stop());
    unsubscribers.push(window.overlordApp.onUpdateStatus((status) => {
        update.value = status;
    }));
    void window.overlordApp.updateStatus().then((status) => {
        update.value = status;
    });
    unsubscribers.push(window.overlordApp.onProgressEvent((event) => {
        // Some levels bring the overlord down to say something (he speaks from
        // the main process); not while he's still greeting a new boss.
        if (event.type === 'level-up' && speechBetween(event.from, event.level) && appRevealed.value) {
            void window.overlordApp.onboardingPending().then((pending) => {
                if (!pending) {
                    overlordOpen.value = true;
                }
            });
        }
    }));
    unsubscribers.push(window.overlordApp.onConnectionsEvent((event) => {
        if (event.type === 'pair-request') {
            pairRequest.value = event.request;
        } else if (pairRequest.value) {
            // Decided elsewhere (Settings, or it timed out): drop the prompt.
            void window.overlordApp.connectionsStatus().then((status) => {
                if (!status.pending.some((request) => request.id === pairRequest.value?.id)) {
                    pairRequest.value = null;
                }
            });
        }
    }));
    reportUi();
    const [history, onboarding] = await Promise.all([
        window.overlordApp.overlordHistory(),
        window.overlordApp.onboardingPending(),
    ]);
    overlordBusy.value = history.busy;
    // First launch: the overlord greets the new boss and sets things up.
    if (onboarding) {
        overlordOpen.value = true;
    }
});

function openSettingsFromOverlord() {
    overlordOpen.value = false;
    openSettings();
}

/** Settings' "Run setup again": the overlord greets you as if for the first time. */
async function restartSetup() {
    await window.overlordApp.restartOnboarding();
    settingsOpen.value = false;
    overlordOpen.value = true;
}

onBeforeUnmount(() => {
    unsubscribers.forEach((unsubscribe) => unsubscribe());
});

</script>

<style scoped>
.app-frame {
    /* The layout's height; a window too narrow to fill shows it centred. */
    height: 100%;
    /* The bar waits below the window until the app is revealed. */
    overflow: hidden;
    max-height: 844px;
    width: 100%;
    margin-block: auto;
    display: flex;
    flex-direction: column;
    background: #050806;
}

/* The scene: always the height it was laid out for (the bar sits below). */
.app-shell {
    /* How far the scene starts below the top of the window: the padding, the
       title bar and the gap under it. (The thread scroll reaches up past it.) */
    --scene-top: 97px;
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
    /* Over the scene: the gift box hangs down into it (clicks pass through
       everywhere else, see below). */
    z-index: 3;
    display: flex;
    align-items: center;
    gap: 12px;
    /* Out to the window's edge: the pennant's staff is bracketed to it. */
    margin-left: -32px;
    margin-bottom: 18px;
    min-height: 51px;
    /* Only the pennant here: let clicks through to the scene elsewhere. */
    pointer-events: none;
}

.top-bar > * {
    pointer-events: auto;
}

/* The gift box: tucked under the pennant, by the staff. */
.top-gift {
    position: absolute;
    left: 44px;
    top: 58px;
}

.gift-enter-active {
    animation: gift-in 0.32s steps(6, end) both;
}

.gift-leave-active {
    animation: gift-in 0.2s steps(4, end) reverse both;
}

@keyframes gift-in {
    from {
        transform: translateY(-14px);
        opacity: 0;
    }
    to {
        transform: translateY(0);
        opacity: 1;
    }
}

.app-main {
    flex: 1;
    min-height: 0;
}

/*
 * The pennant: the staff slides in from the window's edge, then the cloth
 * unfurls along it in chunky steps; going, it furls back to the staff and the
 * staff slides away. (The clip leaves room below for its shadow.)
 */
.pennant-enter-active {
    animation: pennant-unfurl 0.52s both;
}

.pennant-leave-active {
    animation: pennant-unfurl 0.34s reverse both;
}

@keyframes pennant-unfurl {
    0% {
        transform: translateX(-15px);
        clip-path: inset(0 calc(100% - 12px) -9px 0);
        animation-timing-function: ease-out;
    }
    28% {
        transform: translateX(0);
        clip-path: inset(0 calc(100% - 12px) -9px 0);
        animation-timing-function: steps(7, end);
    }
    100% {
        transform: translateX(0);
        clip-path: inset(0 0 -9px 0);
    }
}

.bar-runes {
    display: flex;
    align-items: center;
    gap: 9px;
}

/* A view's runes drop into the bar one after another, with a little bounce... */
.runes-enter-active > * {
    animation: rune-drop 0.36s both;
}

.runes-enter-active > :nth-child(2) {
    animation-delay: 50ms;
}

.runes-enter-active > :nth-child(3) {
    animation-delay: 100ms;
}

.runes-enter-active > :nth-child(4) {
    animation-delay: 150ms;
}

.runes-enter-active > :nth-child(5) {
    animation-delay: 200ms;
}

@keyframes rune-drop {
    0% {
        transform: translateY(-70px);
        opacity: 0;
        animation-timing-function: ease-in;
    }
    20% {
        opacity: 1;
    }
    70% {
        transform: translateY(4px);
        animation-timing-function: ease-out;
    }
    100% {
        transform: translateY(0);
    }
}

/* ...and fall out of it together as the view is left. */
.runes-leave-active > * {
    animation: rune-fall 0.24s ease-in both;
}

@keyframes rune-fall {
    to {
        transform: translateY(56px);
        opacity: 0;
    }
}

.boot-hint {
    margin-top: 48px;
    color: var(--mute);
}

.boot-hint code {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
</style>
