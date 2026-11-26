<template>
    <section class="scene">
        <div class="stage-region">
            <ThreadTerminal
                v-if="terminalThread"
                :key="terminalThread.id"
                :thread-id="terminalThread.id"
                :workspace-path="workspacePath"
                :title="terminalThread.title"
                @close="closeTerminal"
                @open-editor="openThread(terminalThread.id)"
            />
            <aside
                v-if="deadListOpen"
                class="dead-list"
            >
                <header>
                    <strong>{{ deadPileThreads.length }} dead</strong>
                    <button type="button" class="icon-btn" @click="closeDeadList">Close</button>
                </header>
                <ul>
                    <li
                        v-for="thread in deadPileThreads"
                        :key="thread.id"
                    >
                        <button
                            type="button"
                            class="dead-row"
                            :class="{ 'is-active': thread.id === selectedThreadId }"
                            @click="onDeadThreadSelect(thread)"
                        >
                            <span class="name">{{ thread.label }}</span>
                            <span class="detail">{{ thread.detail }}</span>
                        </button>
                    </li>
                </ul>
            </aside>
            <div
                ref="scrollEl"
                class="stage-scroller"
                @scroll="onStageScroll"
            >
                <div ref="stageEl" class="stage-host" />
            </div>
            <LoadingThrobber v-if="loading" label="Loading threads..." />
        </div>
        <ThreadFinderPanel
            v-if="finderOpen"
            :workspace-id="workspaceId"
            :workspace-label="workspaceLabel"
            @close="finderOpen = false"
            @restored="onThreadRestored"
        />
    </section>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { CharacterStage } from '../characters/CharacterStage.js';
import type {
    CharacterEntity,
    FacePersonality,
    PileThread,
} from '../characters/types.js';
import LoadingThrobber from '../components/LoadingThrobber.vue';
import ThreadFinderPanel from '../components/ThreadFinderPanel.vue';
import ThreadTerminal from '../components/ThreadTerminal.vue';
import { noteThreadActivity } from '../characters/WaveAck.js';
import { useLiveRefresh } from '../composables/useLiveRefresh.js';
import { nameFromSeed } from '../../electron/personality/names.js';
import { setParallaxScroll } from '../forest/parallaxScroll.js';
import { setBackdropFire } from '../forest/backdropFire.js';
import { campfireModeForCounts } from '../assets/campfire/CampfireSheet.js';

const props = defineProps<{
    workspaceId: string;
    workspaceLabel: string;
    workspacePath: string;
    /** Open this thread's terminal on mount (e.g. one just started from New thread). */
    initialThreadId?: string | null;
}>();

defineEmits<{
    back: [];
}>();

const scrollEl = ref<HTMLElement | null>(null);
const stageEl = ref<HTMLElement | null>(null);
const loading = ref(true);
const finderOpen = ref(false);
const deadListOpen = ref(false);
const deadPileThreads = ref<PileThread[]>([]);
const personality = ref<FacePersonality | null>(null);
// The thread whose agent is shown in the embedded terminal panel.
const terminalThread = ref<{ id: string; title: string } | null>(null);
const selected = ref<CharacterEntity | null>(null);
const selectedThreadId = ref<string | null>(null);
let stage: CharacterStage | null = null;
const live = useLiveRefresh(() => refresh(false));

onMounted(async () => {
    if (props.initialThreadId) {
        openTerminal(props.initialThreadId, nameFromSeed(props.initialThreadId), 'New thread');
    }
    await setupStage();
    live.start();
});

watch(
    () => props.workspaceId,
    async () => {
        closeTerminal();
        selected.value = null;
        selectedThreadId.value = null;
        deadListOpen.value = false;
        await refresh();
    },
);

onBeforeUnmount(() => {
    live.stop();
    setParallaxScroll(0);
    setBackdropFire(null);
    stage?.destroy();
});

function onStageScroll() {
    setParallaxScroll(scrollEl.value?.scrollLeft ?? 0);
}

async function setupStage() {
    await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
    });
    if (!stageEl.value) {
        return;
    }
    stage?.destroy();
    if (scrollEl.value) {
        scrollEl.value.scrollLeft = 0;
    }
    setParallaxScroll(0);
    stage = new CharacterStage(stageEl.value);
    stage.setHandlers({
        onSelect(entity) {
            onCharacterSelect(entity);
        },
    });
    await refresh();
}

function onCharacterSelect(entity: CharacterEntity) {
    selected.value = entity;
    if (entity.kind === 'deadPile') {
        const pile = entity.pileThreads ?? [];
        deadPileThreads.value = pile;
        if (pile.length === 1) {
            const only = pile[0]!;
            deadListOpen.value = false;
            openTerminal(only.id, only.label, only.detail);
            return;
        }
        closeTerminal();
        deadListOpen.value = true;
        return;
    }
    deadListOpen.value = false;
    openTerminal(entity.id, entity.label, entity.detail ?? null);
}

function openTerminal(threadId: string, goblinName: string, threadName: string | null) {
    selectedThreadId.value = threadId;
    terminalThread.value = {
        id: threadId,
        title: threadName ? `${goblinName} · ${threadName}` : goblinName,
    };
}

function closeTerminal() {
    terminalThread.value = null;
    selectedThreadId.value = null;
}

function closeDeadList() {
    deadListOpen.value = false;
}

function onDeadThreadSelect(thread: PileThread) {
    // The terminal panel takes the stage's full width; the list makes way.
    deadListOpen.value = false;
    openTerminal(thread.id, thread.label, thread.detail);
}

async function refresh(showLoading = true) {
    if (!stage) {
        return;
    }
    if (showLoading) {
        loading.value = true;
    }
    if (!personality.value) {
        personality.value = await window.agentController.getPersonality(props.workspaceId);
    }
    const listed = await window.agentController.listThreads(props.workspaceId);
    const counts = {
        active: 0,
        thinking: 0,
        idle: 0,
        sleeping: 0,
        dead: 0,
    };
    for (const thread of listed) {
        noteThreadActivity(thread.id, props.workspaceId, thread.activity);
        counts[thread.activity] += 1;
    }
    const fireMode = campfireModeForCounts(counts);
    const living = [];
    const dead = [];
    for (const thread of listed) {
        const entry = {
            entity: {
                id: thread.id,
                kind: 'thread' as const,
                label: nameFromSeed(thread.id),
                detail: thread.name,
                personalityId: props.workspaceId,
                thought: null,
                workspacePath: props.workspacePath,
                activity: thread.activity,
                open: true,
            },
            personality: personality.value!,
        };
        if (thread.activity === 'dead') {
            dead.push(entry);
        } else {
            living.push(entry);
        }
    }
    const items: Array<{ entity: CharacterEntity; personality: FacePersonality }> = [
        ...living,
    ];
    if (dead.length > 0) {
        const pileThreads = dead.map((entry) => ({
            id: entry.entity.id,
            label: entry.entity.label,
            detail: entry.entity.detail ?? entry.entity.label,
        }));
        deadPileThreads.value = pileThreads;
        const only = pileThreads[0]!;
        items.push({
            entity: {
                id: `${props.workspaceId}::dead-pile`,
                kind: 'deadPile',
                label: dead.length === 1 ? only.label : `${dead.length} dead`,
                detail: dead.length === 1 ? only.detail : `${dead.length} dead`,
                personalityId: props.workspaceId,
                thought: null,
                workspacePath: props.workspacePath,
                activity: 'dead',
                open: true,
                threadCounts: {
                    active: 0,
                    thinking: 0,
                    idle: 0,
                    sleeping: 0,
                    dead: dead.length,
                },
                pileThreads,
            },
            personality: personality.value!,
        });
    } else {
        deadPileThreads.value = [];
        deadListOpen.value = false;
    }
    if (stage) {
        await stage.setCharacters(items, 'thoughts');
        // The workspace's campfire burns in the background behind its goblins.
        setBackdropFire(fireMode);
    }
    loading.value = false;
}

async function openThread(threadId: string) {
    await window.agentController.openThread(threadId, props.workspacePath);
}

async function regenerate() {
    personality.value = await window.agentController.regeneratePersonality(props.workspaceId);
    await refresh();
}

async function goToWorkspace() {
    await window.agentController.openWorkspace(props.workspacePath);
}

function openFinder() {
    finderOpen.value = true;
}

async function onThreadRestored() {
    await refresh();
}

defineExpose({
    openFinder,
    regenerate,
    goToWorkspace,
});
</script>

<style scoped>
.scene {
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
}

.stage-region {
    position: relative;
    z-index: 1;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
}

.dead-list {
    position: absolute;
    z-index: 45;
    top: 12px;
    right: 12px;
    display: flex;
    flex-direction: column;
    width: min(300px, 42%);
    max-height: min(360px, calc(100% - 24px));
    padding: 12px 14px;
    border: 1px solid var(--line);
    background: var(--panel);
    box-shadow: var(--shadow);
}

.dead-list header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex: 0 0 auto;
}

.dead-list header strong {
    font-size: 1rem;
}

.dead-list .icon-btn {
    border: 1px solid var(--line);
    background: transparent;
    color: var(--ink);
    padding: 4px 10px;
    font: inherit;
    cursor: pointer;
}

.dead-list ul {
    margin: 10px 0 0;
    padding: 0;
    list-style: none;
    flex: 1;
    min-height: 0;
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.dead-row {
    display: grid;
    grid-template-columns: minmax(72px, 36%) minmax(0, 1fr);
    gap: 10px;
    width: 100%;
    border: 0;
    background: transparent;
    color: inherit;
    text-align: left;
    padding: 8px 10px;
    font: inherit;
    cursor: pointer;
}

.dead-row:hover,
.dead-row.is-active {
    background: rgba(61, 180, 255, 0.12);
}

.dead-row .name {
    color: var(--ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.dead-row .detail {
    color: var(--mute);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}


.stage-scroller {
    flex: 1;
    min-height: 0;
}

.stage-host {
    height: 100%;
}
</style>
