<template>
    <section class="scene">
        <div class="stage-region">
            <Transition :css="false" mode="out-in" @leave="rollAway">
                <ThreadTerminal
                    v-if="selected?.workspacePath"
                    :key="selected.id"
                    :thread-id="selected.id"
                    :workspace-path="selected.workspacePath"
                    :title="`${selected.label} · ${selected.detail ?? ''}`"
                    @close="selected = null"
                    @open-editor="openInEditor"
                />
            </Transition>
            <div
                ref="scrollEl"
                class="stage-scroller"
                @scroll="onStageScroll"
            >
                <div ref="stageEl" class="stage-host" />
            </div>
            <FireChoice :offering="offering" @answer="answerOffer" />
            <LoadingThrobber :active="loading" label="Gathering goblins..." />
            <p v-if="!loading && !count" class="status">
                No active or idle threads in any open workspace.
            </p>
        </div>
    </section>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import type { ThreadCounts } from '../../electron/Api.js';
import { nameFromSeed } from '../../electron/personality/names.js';
import { campfireModeForCounts } from '../assets/campfire/CampfireSheet.js';
import { CampLife, fanFromFire, fireInStage } from '../characters/CampLife.js';
import { CharacterStage } from '../characters/CharacterStage.js';
import { GoblinGrab } from '../characters/GoblinGrab.js';
import FireChoice from '../components/FireChoice.vue';
import { useFireOffer } from '../composables/useFireOffer.js';
import type {
    CharacterActivity,
    CharacterEntity,
    FacePersonality,
} from '../characters/types.js';
import { noteThreadActivity } from '../characters/WaveAck.js';
import LoadingThrobber from '../components/LoadingThrobber.vue';
import ThreadTerminal from '../components/ThreadTerminal.vue';
import { rollAway } from '../components/scroll/scrollMotion.js';
import { useLiveRefresh } from '../composables/useLiveRefresh.js';
import { setBackdropFire, setBackdropStatue } from '../forest/backdropFire.js';
import { setParallaxScroll } from '../forest/parallaxScroll.js';
import { useDragScroll } from '../composables/useDragScroll.js';

// Only goblins that are awake: working (active/thinking) or waiting on you (idle).
const shownActivities = new Set<CharacterActivity>(['active', 'thinking', 'idle']);
const activityRank: Record<CharacterActivity, number> = {
    active: 0,
    thinking: 1,
    idle: 2,
    sleeping: 3,
    dead: 4,
};

const emit = defineEmits<{
    /** Its first load is done (or failed): the app's start-up screen can go. */
    ready: [];
}>();

const scrollEl = ref<HTMLElement | null>(null);
const stageEl = ref<HTMLElement | null>(null);
const loading = ref(true);
const count = ref(0);
const selected = ref<CharacterEntity | null>(null);
let stage: CharacterStage | null = null;
// Only walks goblins home that were picked up and dropped (no huddling here).
let camp: CampLife | null = null;
// Goblins picked up by the scruff, and maybe dropped in the fire.
let grab: GoblinGrab | null = null;
// Each goblin's workspace, to kill its thread off in.
const workspaceOf = new Map<string, string>();
const live = useLiveRefresh(() => refresh(false));

// A goblin dropped over the fire: save it, or kill its thread off.
const { offering, offer: offerToFire, answer: answerOffer } = useFireOffer({
    kill: async (id) => {
        const workspaceId = workspaceOf.get(id);
        return workspaceId
            ? window.overlordApp.killThread(workspaceId, id)
            : { killed: false, reason: 'That thread is no longer in this camp.' };
    },
    killed(id) {
        if (selected.value?.id === id) {
            selected.value = null;
        }
    },
});

onMounted(async () => {
    setBackdropStatue(true);
    try {
        await new Promise<void>((resolve) => {
            requestAnimationFrame(() => resolve());
        });
        if (!stageEl.value) {
            return;
        }
        setParallaxScroll(0);
        stage = new CharacterStage(stageEl.value);
        camp = new CampLife(stage, { gather: false });
        // Fanned out from the fire, nearest first, as in a workspace.
        const stageRoot = stage.element;
        grab = new GoblinGrab(stage, camp, {
            fire: () => fireInStage(stageRoot),
            offer: offerToFire,
            // Dead now: gone from this view.
            burned: () => void refresh(false),
        });
        stage.setFanFrom(() => fanFromFire(stageRoot));
        stage.setHandlers({
            onSelect(entity) {
                selected.value = entity;
            },
        });
        await refresh();
    } finally {
        emit('ready');
    }
    live.start();
});

onBeforeUnmount(() => {
    live.stop();
    setParallaxScroll(0);
    setBackdropFire(null);
    setBackdropStatue(false);
    grab?.destroy();
    camp?.destroy();
    stage?.destroy();
});

// Drag (and flick) the scene to scroll it; also feeds the backdrop's parallax.
const dragScroll = useDragScroll(scrollEl, stageEl);

function onStageScroll() {
    dragScroll.onScroll();
}

async function refresh(showLoading = true) {
    if (!stage) {
        return;
    }
    if (showLoading) {
        loading.value = true;
    }
    const workspaces = await window.overlordApp.listWorkspaces();
    const [personalities, threadLists] = await Promise.all([
        window.overlordApp.getPersonalities(workspaces.map((workspace) => workspace.id)),
        Promise.all(
            workspaces.map((workspace) => window.overlordApp.listThreads(workspace.id)),
        ),
    ]);
    const counts: ThreadCounts = {
        active: 0,
        thinking: 0,
        idle: 0,
        sleeping: 0,
        dead: 0,
    };
    const ranked: Array<{
        entity: CharacterEntity;
        personality: FacePersonality;
        updatedAt: number;
    }> = [];
    workspaceOf.clear();
    workspaces.forEach((workspace, index) => {
        const personality = personalities[workspace.id]!;
        for (const thread of threadLists[index]!) {
            noteThreadActivity(thread.id, workspace.id, thread.activity);
            if (!shownActivities.has(thread.activity)) {
                continue;
            }
            counts[thread.activity] += 1;
            workspaceOf.set(thread.id, workspace.id);
            ranked.push({
                entity: {
                    id: thread.id,
                    kind: 'thread',
                    label: nameFromSeed(thread.id),
                    detail: `${thread.name} · ${workspace.name}`,
                    personalityId: workspace.id,
                    thought: null,
                    workspacePath: workspace.path,
                    activity: thread.activity,
                    open: true,
                },
                personality,
                updatedAt: thread.updatedAt ?? 0,
            });
        }
    });
    ranked.sort((a, b) => {
        const rank =
            activityRank[a.entity.activity ?? 'idle'] - activityRank[b.entity.activity ?? 'idle'];
        return rank || b.updatedAt - a.updatedAt;
    });
    count.value = ranked.length;
    if (stage) {
        await stage.setCharacters(
            ranked.map(({ entity, personality }) => ({ entity, personality })),
            'thoughts',
        );
        camp?.setGoblins(
            ranked.map(({ entity }) => ({ id: entity.id, activity: entity.activity ?? 'idle' })),
            null,
        );
        setBackdropFire(ranked.length ? campfireModeForCounts(counts) : null);
    }
    loading.value = false;
}

function openInEditor() {
    const entity = selected.value;
    if (!entity?.workspacePath) {
        return;
    }
    void window.overlordApp.openThread(entity.id, entity.workspacePath);
}

defineExpose({ refresh });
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

.stage-scroller {
    flex: 1;
    min-height: 0;
}

.stage-host {
    height: 100%;
}

.status {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    color: var(--mute);
}
</style>
