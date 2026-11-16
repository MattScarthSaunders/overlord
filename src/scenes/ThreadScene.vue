<template>
    <section class="scene">
        <header class="thread-bar">
            <button type="button" class="ghost" @click="emit('back')">Back</button>
            <div class="titles">
                <h2>{{ workspaceLabel }}</h2>
                <p v-if="personality">{{ personality.name }} · {{ personality.blurb }}</p>
            </div>
            <div class="actions">
                <button type="button" class="ghost" @click="finderOpen = true">Find threads</button>
                <button type="button" class="ghost" @click="regenerate">Regenerate</button>
                <button type="button" class="primary" @click="goToWorkspace">Go to workspace</button>
            </div>
        </header>
        <div ref="stageEl" class="stage-host" />
        <LoadingThrobber v-if="loading" label="Loading threads..." />
        <HoverTip
            :visible="tip.visible"
            :personality="tip.personality"
            :thought="tip.thought"
            :thought-loading="tip.thoughtLoading"
            :x="tip.x"
            :y="tip.y"
        />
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
import { onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { CharacterStage } from '../characters/CharacterStage.js';
import type { FacePersonality } from '../characters/types.js';
import HoverTip from '../components/HoverTip.vue';
import LoadingThrobber from '../components/LoadingThrobber.vue';
import ThreadFinderPanel from '../components/ThreadFinderPanel.vue';

const props = defineProps<{
    workspaceId: string;
    workspaceLabel: string;
    workspacePath: string;
}>();

const emit = defineEmits<{
    back: [];
}>();

const stageEl = ref<HTMLElement | null>(null);
const loading = ref(true);
const finderOpen = ref(false);
const personality = ref<FacePersonality | null>(null);
const tip = reactive({
    visible: false,
    personality: null as FacePersonality | null,
    thought: null as string | null,
    thoughtLoading: false,
    x: 0,
    y: 0,
});
const thoughtCache = new Map<string, string | null>();
let stage: CharacterStage | null = null;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let hoverThreadId: string | null = null;

onMounted(async () => {
    await setupStage();
    pollTimer = setInterval(() => {
        void refresh(false);
    }, 5000);
});

watch(
    () => props.workspaceId,
    async () => {
        thoughtCache.clear();
        await refresh();
    },
);

onBeforeUnmount(() => {
    if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
    }
    stage?.destroy();
});

async function setupStage() {
    await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
    });
    if (!stageEl.value) {
        return;
    }
    stage?.destroy();
    stage = new CharacterStage(stageEl.value);
    stage.setHandlers({
        hoverDelayMs: 220,
        onSelect(entity) {
            void openThread(entity.id);
        },
        onHoverChange(entity, clientX, clientY) {
            if (!entity) {
                hoverThreadId = null;
                tip.visible = false;
                tip.thought = null;
                tip.thoughtLoading = false;
                tip.personality = null;
                return;
            }
            hoverThreadId = entity.id;
            tip.x = clientX;
            tip.y = clientY;
            tip.personality = personality.value;
            tip.visible = true;
            void showThought(entity.id);
        },
    });
    await refresh();
}

async function showThought(threadId: string) {
    if (thoughtCache.has(threadId)) {
        tip.thought = thoughtCache.get(threadId) ?? null;
        tip.thoughtLoading = false;
        return;
    }
    tip.thought = null;
    tip.thoughtLoading = true;
    const thought = await window.agentController.getThreadThought(
        threadId,
        props.workspacePath,
    );
    thoughtCache.set(threadId, thought);
    if (hoverThreadId !== threadId) {
        return;
    }
    tip.thought = thought;
    tip.thoughtLoading = false;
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
    display: flex;
    gap: 16px;
    align-items: flex-start;
    padding: 8px 4px 18px;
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

.stage-host {
    flex: 1;
    min-height: 420px;
    overflow: auto;
}

.ghost,
.primary {
    border: 1px solid var(--line);
    background: #fff;
    padding: 8px 12px;
}

.primary {
    background: var(--accent);
    border-color: var(--accent);
    color: #fff;
}
</style>
