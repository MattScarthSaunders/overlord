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
            <ScrollPanel
                v-if="deadListOpen"
                class="dead-scroll"
                placement="inline"
                :title="`${deadPileThreads.length} fallen`"
                subtitle="Click one to open its thread"
                @close="closeDeadList"
            >
                <ul class="ink-list">
                    <li v-for="thread in deadPileThreads" :key="thread.id">
                        <button
                            type="button"
                            class="ink-row"
                            :class="{ 'is-active': thread.id === selectedThreadId }"
                            @click="onDeadThreadSelect(thread)"
                        >
                            <span class="name">{{ thread.label }}</span>
                            <span class="hint detail">{{ thread.detail }}</span>
                        </button>
                    </li>
                </ul>
            </ScrollPanel>
            <div
                ref="scrollEl"
                class="stage-scroller"
                @scroll="onStageScroll"
            >
                <div ref="stageEl" class="stage-host" />
            </div>
            <LoadingThrobber :active="loading" label="Loading threads..." />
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
import ScrollPanel from '../components/scroll/ScrollPanel.vue';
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
    initialThreadTitle?: string | null;
}>();

const emit = defineEmits<{
    back: [];
    /** The thread whose terminal scroll is open (null when closed). */
    terminalChange: [threadId: string | null];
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
        openTerminal(
            props.initialThreadId,
            nameFromSeed(props.initialThreadId),
            props.initialThreadTitle ?? 'New thread',
        );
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
    emit('terminalChange', threadId);
}

function closeTerminal() {
    terminalThread.value = null;
    selectedThreadId.value = null;
    emit('terminalChange', null);
}

// Asked to open a thread while already showing this workspace (the overlord).
watch(() => props.initialThreadId, (threadId) => {
    if (threadId && threadId !== terminalThread.value?.id) {
        openTerminal(threadId, nameFromSeed(threadId), props.initialThreadTitle ?? null);
    }
});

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
    refresh: () => refresh(false),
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

.dead-scroll {
    position: absolute;
    z-index: 45;
    top: 0;
    right: 6px;
    width: min(408px, 46%);
    height: min(480px, calc(100% - 12px));
}

.dead-scroll .ink-row.is-active {
    border-color: #3b2412;
}

.dead-scroll .name,
.dead-scroll .detail {
    max-width: 100%;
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
