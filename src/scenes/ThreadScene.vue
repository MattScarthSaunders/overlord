<template>
    <section class="scene">
        <header class="thread-bar">
            <button type="button" class="ghost" @click="emit('back')">Back</button>
            <div class="titles">
                <h2>{{ workspaceLabel }}</h2>
                <p v-if="personality">
                    {{ personality.name }}
                    <span v-if="hobby"> · {{ hobby }}</span>
                </p>
            </div>
            <div class="actions">
                <button type="button" class="ghost" @click="finderOpen = true">Find threads</button>
                <button type="button" class="ghost" @click="regenerate">Regenerate</button>
                <button type="button" class="primary" @click="goToWorkspace">Go to workspace</button>
            </div>
        </header>
        <div class="stage-region">
            <CharacterSummaryTip
                :visible="panel.visible.value"
                :summary="panel.summary.value"
                :feed="panel.feed.value"
                action-label="Open"
                @action="onPanelAction"
            />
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
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { CharacterStage } from '../characters/CharacterStage.js';
import type { CharacterEntity, FacePersonality } from '../characters/types.js';
import CharacterSummaryTip from '../components/CharacterSummaryTip.vue';
import LoadingThrobber from '../components/LoadingThrobber.vue';
import ThreadFinderPanel from '../components/ThreadFinderPanel.vue';
import { noteThreadActivity } from '../characters/WaveAck.js';
import { useHoverInfo } from '../composables/useHoverInfo.js';
import { setParallaxScroll } from '../forest/parallaxScroll.js';

const props = defineProps<{
    workspaceId: string;
    workspaceLabel: string;
    workspacePath: string;
}>();

const emit = defineEmits<{
    back: [];
}>();

const scrollEl = ref<HTMLElement | null>(null);
const stageEl = ref<HTMLElement | null>(null);
const loading = ref(true);
const finderOpen = ref(false);
const personality = ref<FacePersonality | null>(null);
const panel = useHoverInfo();
const selected = ref<CharacterEntity | null>(null);
let stage: CharacterStage | null = null;
let pollTimer: ReturnType<typeof setInterval> | null = null;

const hobby = computed(() => {
    const traits = personality.value?.traits ?? [];
    return traits[2] ?? traits.at(-1) ?? '';
});

onMounted(async () => {
    await setupStage();
    pollTimer = setInterval(() => {
        void refresh(false);
    }, 1000);
});

watch(
    () => props.workspaceId,
    async () => {
        panel.hide();
        selected.value = null;
        await refresh();
    },
);

onBeforeUnmount(() => {
    if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
    }
    setParallaxScroll(0);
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
            selected.value = entity;
            void panel.showThread(entity.id, entity.label);
        },
    });
    await refresh();
}

function onPanelAction() {
    if (!selected.value) {
        return;
    }
    void openThread(selected.value.id);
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
    for (const thread of listed) {
        noteThreadActivity(thread.id, props.workspaceId, thread.activity);
    }
    const characters = listed.map((thread) => ({
        entity: {
            id: thread.id,
            kind: 'thread' as const,
            label: thread.name,
            personalityId: props.workspaceId,
            thought: null,
            workspacePath: props.workspacePath,
            activity: thread.activity,
            open: true,
        },
        personality: personality.value!,
    }));
    if (stage) {
        await stage.setCharacters(characters, 'thoughts');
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

async function onThreadRestored() {
    await refresh();
}
</script>

<style scoped>
.scene {
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
}

.thread-bar {
    position: relative;
    z-index: 3;
    flex: 0 0 auto;
    display: flex;
    gap: 16px;
    align-items: flex-start;
    padding: 8px 4px 12px;
}

.stage-region {
    position: relative;
    z-index: 1;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
}

.titles {
    flex: 1;
    min-width: 0;
}

.titles h2 {
    margin: 0;
    font-size: 1.35rem;
}

.titles p {
    margin: 6px 0 0;
    color: var(--mute);
    font-size: 0.92rem;
}

.actions {
    display: flex;
    gap: 8px;
}

.stage-scroller {
    flex: 1;
    min-height: 0;
}

.stage-host {
    height: 100%;
}

.ghost,
.primary {
    border: 1px solid var(--line);
    background: rgba(12, 22, 16, 0.72);
    color: var(--ink);
    padding: 8px 12px;
    backdrop-filter: blur(6px);
}

.primary {
    background: var(--accent);
    border-color: var(--accent);
    color: #fff;
}
</style>
