<template>
    <section class="scene">
        <div ref="stageEl" class="stage-host" />
        <LoadingThrobber v-if="loading" label="Loading horde..." />
        <p v-else-if="!items.length" class="status">
            No open VS Code workspaces. Use Add to open one.
        </p>
        <PersonalityTip
            :visible="hover.visible.value"
            :personality="hover.personality.value"
            :x="hover.x.value"
            :y="hover.y.value"
        />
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
    CharacterActivity,
    CharacterEntity,
    FacePersonality,
    ThreadCounts,
} from '../characters/types.js';
import LoadingThrobber from '../components/LoadingThrobber.vue';
import PersonalityTip from '../components/PersonalityTip.vue';
import WorkspaceFinderPanel from '../components/WorkspaceFinderPanel.vue';
import { useHoverInfo } from '../composables/useHoverInfo.js';

const emit = defineEmits<{
    openWorkspace: [entity: CharacterEntity];
}>();

const stageEl = ref<HTMLElement | null>(null);
const loading = ref(true);
const finderOpen = ref(false);
const items = ref<Array<{ entity: CharacterEntity; personality: FacePersonality }>>([]);
const hover = useHoverInfo();
let stage: CharacterStage | null = null;
let refreshTimer: ReturnType<typeof setInterval> | null = null;
const personalityById = new Map<string, FacePersonality>();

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
            emit('openWorkspace', entity);
        },
        onHoverChange(entity, clientX, clientY) {
            if (!entity) {
                hover.hide();
                return;
            }
            const nextPersonality = personalityById.get(entity.personalityId);
            if (!nextPersonality) {
                return;
            }
            hover.show(entity, nextPersonality, clientX, clientY);
        },
    });
    await refresh();
    refreshTimer = setInterval(() => {
        void refresh(false);
    }, 5000);
});

onBeforeUnmount(() => {
    if (refreshTimer) {
        clearInterval(refreshTimer);
    }
    stage?.destroy();
});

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

function openFinder() {
    finderOpen.value = true;
}

defineExpose({ refresh, openFinder });
</script>

<style scoped>
.scene {
    position: relative;
    height: 100%;
    overflow: auto;
}

.stage-host {
    min-height: 100%;
}

.status {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    color: var(--mute);
}
</style>
