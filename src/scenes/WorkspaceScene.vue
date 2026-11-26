<template>
    <section class="scene">
        <div class="stage-region">
            <CharacterSummaryTip
                :visible="panel.visible.value"
                :summary="panel.summary.value"
                :feed="panel.feed.value"
                action-label="Show this workspace's threads"
                action-icon="flame"
                @action="onPanelAction"
                @close="closePanel"
            />
            <div
                ref="scrollEl"
                class="stage-scroller"
                @scroll="onStageScroll"
            >
                <div ref="stageEl" class="stage-host" />
            </div>
            <LoadingThrobber :active="loading" label="Loading horde..." />
            <p v-if="!loading && !items.length" class="status">
                No open VS Code workspaces. Use Add to open one.
            </p>
        </div>
        <WorkspaceFinderPanel
            v-if="finderOpen"
            @close="finderOpen = false"
            @opened="onWorkspaceOpened"
        />
    </section>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { CharacterStage } from '../characters/CharacterStage.js';
import type {
    CampfireMember,
    CharacterActivity,
    CharacterEntity,
    FacePersonality,
    ThreadCounts,
} from '../characters/types.js';
import CharacterSummaryTip from '../components/CharacterSummaryTip.vue';
import LoadingThrobber from '../components/LoadingThrobber.vue';
import WorkspaceFinderPanel from '../components/WorkspaceFinderPanel.vue';
import { noteThreadActivity } from '../characters/WaveAck.js';
import { useHoverInfo } from '../composables/useHoverInfo.js';
import { useLiveRefresh } from '../composables/useLiveRefresh.js';
import { setParallaxScroll } from '../forest/parallaxScroll.js';

const emit = defineEmits<{
    openWorkspace: [entity: CharacterEntity];
}>();

const scrollEl = ref<HTMLElement | null>(null);
const stageEl = ref<HTMLElement | null>(null);
const loading = ref(true);
const finderOpen = ref(false);
const items = ref<Array<{ entity: CharacterEntity; personality: FacePersonality }>>([]);
const panel = useHoverInfo();
const selected = ref<CharacterEntity | null>(null);
let stage: CharacterStage | null = null;
const live = useLiveRefresh(() => refresh(false));
const personalityById = new Map<string, FacePersonality>();

// Goblins sitting round a workspace's campfire: livelier threads first.
// Dead threads only show (as skeletons) when nothing else is left.
const campfireSeats = 5;
const activityRank: Record<CharacterActivity, number> = {
    active: 0,
    thinking: 1,
    idle: 2,
    sleeping: 3,
    dead: 4,
};

function campfireMembers(
    threads: Array<{ id: string; activity: CharacterActivity; updatedAt: number | null }>,
): CampfireMember[] {
    const ranked = [...threads].sort((a, b) => {
        const rank = activityRank[a.activity] - activityRank[b.activity];
        return rank || (b.updatedAt ?? 0) - (a.updatedAt ?? 0);
    });
    const living = ranked.filter((thread) => thread.activity !== 'dead');
    return (living.length ? living : ranked)
        .slice(0, campfireSeats)
        .map((thread) => ({ id: thread.id, activity: thread.activity }));
}

function activityFromCounts(counts: ThreadCounts): CharacterActivity {
    if (counts.active > 0) {
        return 'active';
    }
    if (counts.thinking > 0) {
        return 'thinking';
    }
    if (counts.idle > 0) {
        return 'idle';
    }
    if (counts.sleeping > 0) {
        return 'sleeping';
    }
    if (counts.dead > 0) {
        return 'dead';
    }
    return 'idle';
}

onMounted(async () => {
    if (!stageEl.value) {
        return;
    }
    stage = new CharacterStage(stageEl.value);
    stage.setHandlers({
        onSelect(entity) {
            if (!entity.workspacePath) {
                return;
            }
            selected.value = entity;
            void panel.showWorkspace(entity.id, entity.workspacePath, entity.label);
        },
    });
    await refresh();
    live.start();
});

onBeforeUnmount(() => {
    live.stop();
    setParallaxScroll(0);
    stage?.destroy();
});

function onStageScroll() {
    setParallaxScroll(scrollEl.value?.scrollLeft ?? 0);
}

async function refresh(showLoading = true) {
    if (showLoading) {
        loading.value = true;
    }
    const workspaces = await window.agentController.listWorkspaces();
    const personalities = await window.agentController.getPersonalities(
        workspaces.map((workspace) => workspace.id),
    );
    personalityById.clear();
    const next: Array<{ entity: CharacterEntity; personality: FacePersonality }> = [];
    for (const workspace of workspaces) {
        const nextPersonality = personalities[workspace.id]!;
        personalityById.set(workspace.id, nextPersonality);
        const threads = await window.agentController.listThreads(workspace.id);
        for (const thread of threads) {
            noteThreadActivity(thread.id, workspace.id, thread.activity);
        }
        next.push({
            entity: {
                id: workspace.id,
                kind: 'workspace',
                label: workspace.name,
                personalityId: workspace.id,
                workspacePath: workspace.path,
                activity: activityFromCounts(workspace.threadCounts),
                open: true,
                threadCounts: workspace.threadCounts,
                members: campfireMembers(threads),
            },
            personality: nextPersonality,
        });
    }
    items.value = next;
    if (stage) {
        await stage.setCharacters(next);
    }
    loading.value = false;
}

async function onWorkspaceOpened() {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await refresh();
}

function closePanel() {
    panel.hide();
    selected.value = null;
}

function onPanelAction() {
    if (!selected.value) {
        return;
    }
    emit('openWorkspace', selected.value);
}

function openFinder() {
    finderOpen.value = true;
}

defineExpose({ refresh, openFinder });
</script>

<style scoped>
.scene {
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    overflow: hidden;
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
