<template>
    <section class="scene">
        <div ref="regionEl" class="stage-region">
            <!-- A peek at the hovered campfire, just above it (the pointer passes through). -->
            <CharacterSummaryTip
                :visible="panel.visible.value"
                :summary="panel.summary.value"
                :feed="panel.feed.value"
                :style="peekStyle"
                peek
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
                No open VS Code workspaces. Use + to add one.
            </p>
        </div>
    </section>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { CharacterStage } from '../characters/CharacterStage.js';
import { bandSize } from '../characters/presenters/BannerPresenter.js';
import type {
    CampfireMember,
    CharacterActivity,
    CharacterEntity,
    FacePersonality,
    ThreadCounts,
} from '../characters/types.js';
import CharacterSummaryTip from '../components/CharacterSummaryTip.vue';
import LoadingThrobber from '../components/LoadingThrobber.vue';
import { noteThreadActivity } from '../characters/WaveAck.js';
import { useHoverInfo } from '../composables/useHoverInfo.js';
import { useLiveRefresh } from '../composables/useLiveRefresh.js';
import { setParallaxScroll } from '../forest/parallaxScroll.js';
import { useDragScroll } from '../composables/useDragScroll.js';

const emit = defineEmits<{
    openWorkspace: [entity: CharacterEntity];
    /** The first load is done (or failed): there's a scene to show. */
    ready: [];
}>();

const scrollEl = ref<HTMLElement | null>(null);
const stageEl = ref<HTMLElement | null>(null);
const loading = ref(true);
const items = ref<Array<{ entity: CharacterEntity; personality: FacePersonality }>>([]);
const panel = useHoverInfo();
const selected = ref<CharacterEntity | null>(null);
let stage: CharacterStage | null = null;
const live = useLiveRefresh(() => refresh(false));
const personalityById = new Map<string, FacePersonality>();

// Goblins sitting round a workspace's campfire (or huddled under a band's
// banner): livelier threads first. Dead threads only show (as skeletons) when
// nothing else is left.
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
    seats = campfireSeats,
): CampfireMember[] {
    const ranked = [...threads].sort((a, b) => {
        const rank = activityRank[a.activity] - activityRank[b.activity];
        return rank || (b.updatedAt ?? 0) - (a.updatedAt ?? 0);
    });
    const living = ranked.filter((thread) => thread.activity !== 'dead');
    return (living.length ? living : ranked)
        .slice(0, seats)
        .map((thread) => ({ id: thread.id, activity: thread.activity }));
}

// The camp's order, worked out on the first load of each visit; anything new
// since goes on the end.
let order = new Map<string, number>();
let ordered = false;

function campOrder(entities: CharacterEntity[]): Map<string, number> {
    const rank = (entity: CharacterEntity) => {
        if (entity.kind === 'band') {
            return -1;
        }
        // A camp with no threads at all is as cold as a dead one.
        const counts = entity.threadCounts;
        const empty = counts && Object.values(counts).every((count) => count === 0);
        return empty ? activityRank.dead : activityRank[entity.activity ?? 'idle'];
    };
    // Array.sort is stable, so camps alike keep their name order.
    const sorted = [...entities].sort((a, b) => rank(a) - rank(b));
    return new Map(sorted.map((entity, index) => [entity.id, index]));
}

function orderIndex(id: string): number {
    return order.get(id) ?? Number.MAX_SAFE_INTEGER;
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
        // Clicking a campfire goes straight to its threads.
        onSelect(entity) {
            closePanel();
            emit('openWorkspace', entity);
        },
        // Hovering one shows its summary.
        onHover(entity, hovering) {
            // The scene moved, not the pointer: leave things as they are.
            if (pointerStill()) {
                return;
            }
            hoverAt = { ...pointer };
            if (hovering) {
                hoverCampfire(entity);
            } else {
                releasePanel();
            }
        },
    });
    // Captured on the window so it's current before the stage's hover events.
    for (const type of ['pointermove', 'pointerover', 'pointerout'] as const) {
        window.addEventListener(type, trackPointer, true);
    }
    try {
        await refresh();
    } finally {
        emit('ready');
    }
    live.start();
});

onBeforeUnmount(() => {
    for (const type of ['pointermove', 'pointerover', 'pointerout'] as const) {
        window.removeEventListener(type, trackPointer, true);
    }
    window.clearTimeout(showTimer);
    window.clearTimeout(hideTimer);
    live.stop();
    setParallaxScroll(0);
    stage?.destroy();
});

// Drag (and flick) the scene to scroll it; also feeds the backdrop's parallax.
const dragScroll = useDragScroll(scrollEl, stageEl);

function onStageScroll() {
    dragScroll.onScroll();
}

async function refresh(showLoading = true) {
    if (showLoading) {
        loading.value = true;
    }
    const workspaces = await window.overlordApp.listWorkspaces();
    const personalities = await window.overlordApp.getPersonalities(
        workspaces.map((workspace) => workspace.id),
    );
    personalityById.clear();
    const next: Array<{ entity: CharacterEntity; personality: FacePersonality }> = [];
    for (const workspace of workspaces) {
        const nextPersonality = personalities[workspace.id]!;
        personalityById.set(workspace.id, nextPersonality);
        const threads = await window.overlordApp.listThreads(workspace.id);
        for (const thread of threads) {
            noteThreadActivity(thread.id, workspace.id, thread.activity);
        }
        const band = workspace.kind === 'band';
        next.push({
            entity: {
                id: workspace.id,
                kind: band ? 'band' : 'workspace',
                crest: band ? workspace.provider : undefined,
                label: workspace.name,
                personalityId: workspace.id,
                workspacePath: workspace.path,
                activity: activityFromCounts(workspace.threadCounts),
                open: true,
                threadCounts: workspace.threadCounts,
                members: campfireMembers(threads, band ? bandSize : campfireSeats),
            },
            personality: nextPersonality,
        });
    }
    // Hordes at the front (there are only ever a few), then the camps busiest
    // first, the dead ones last. Settled each time the camp is opened, not
    // shuffled about while you're looking at it.
    if (!ordered) {
        order = campOrder(next.map((item) => item.entity));
        ordered = true;
    }
    next.sort((a, b) => orderIndex(a.entity.id) - orderIndex(b.entity.id));
    items.value = next;
    if (stage) {
        await stage.setCharacters(next);
    }
    loading.value = false;
}

// Hover waits this long before showing the summary (so passing over a
// campfire doesn't flash it), and a moment after leaving before closing
// (so sliding to the next campfire doesn't flicker it).
const hoverShowMs = 250;
const hoverHideMs = 150;
let showTimer = 0;
let hideTimer = 0;
// Where the pointer is, and where it was when the hover last changed: when
// the scene slides under a still pointer, it isn't the user hovering in or
// out, so those changes are ignored.
const pointer = { x: 0, y: 0 };
let hoverAt = { x: -1, y: -1 };
const stillPx = 3;

function trackPointer(event: PointerEvent) {
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    // The campfire may have slid out from under the pointer while it stayed
    // put, so moving on won't "leave" it: check what's really under it now.
    if (event.type !== 'pointermove' || !selected.value || !panel.visible.value || pointerStill()) {
        return;
    }
    const under = document.elementFromPoint(pointer.x, pointer.y)?.closest('.character-slot');
    if (under !== stage?.characterElement(selected.value.id)) {
        hoverAt = { ...pointer };
        releasePanel();
    }
}

function pointerStill(): boolean {
    return Math.abs(pointer.x - hoverAt.x) < stillPx && Math.abs(pointer.y - hoverAt.y) < stillPx;
}
const regionEl = ref<HTMLElement | null>(null);
const peekStyle = ref<Record<string, string>>({});

// How far the parchment's centre sits from the peek panel's (measured once shown).
let sheetOffset = 0;

/** Measure the parchment inside the shown peek; re-place it if that changed. */
function measureSheet(entity: CharacterEntity) {
    const peek = regionEl.value?.querySelector('.summary-scroll');
    const sheet = peek?.querySelector('.scroll-sheet');
    if (!peek || !sheet || selected.value?.id !== entity.id) {
        return;
    }
    const a = peek.getBoundingClientRect();
    const b = sheet.getBoundingClientRect();
    const offset = (b.left + b.width / 2) - (a.left + a.width / 2);
    if (Math.abs(offset - sheetOffset) > 0.5) {
        sheetOffset = offset;
        placePeek(entity);
    }
}

/**
 * Place the peek above the fire, centred on it. If that would run off the
 * scene, slide the scene over just enough (past its end if need be: it
 * springs back once the peek closes).
 */
function placePeek(entity: CharacterEntity) {
    const region = regionEl.value?.getBoundingClientRect();
    // The fire itself (its frame is as tall as the fullest blaze), or a band's
    // banner, not the whole camp with its goblins around it.
    const host = stage?.characterElement(entity.id);
    const fire = (host?.querySelector('.campfire-fire, .band-banner') ?? host)?.getBoundingClientRect();
    if (!region || !fire) {
        return;
    }
    // Clear air between the tallest flames and the peek.
    const gap = 40;
    const margin = 12;
    const width = Math.min(520, region.width - margin * 2);
    const room = fire.top - region.top - gap - margin;
    const height = Math.max(200, Math.min(320, room));
    const centre = fire.left + fire.width / 2 - region.left;
    // Centre the parchment, not the panel (which keeps room for runes beside it).
    const left = centre - width / 2 - sheetOffset;
    // How far the fire has to move for the peek to fit (+ is rightwards).
    const shift = left < margin
        ? margin - left
        : left + width > region.width - margin
            ? region.width - margin - (left + width)
            : 0;
    if (shift !== 0) {
        dragScroll.holdAt(dragScroll.position() - shift);
    }
    peekStyle.value = {
        left: `${left + shift}px`,
        top: `${Math.max(8, fire.top - region.top - gap - height)}px`,
        width: `${width}px`,
        height: `${height}px`,
        transform: 'none',
    };
}

function hoverCampfire(entity: CharacterEntity) {
    window.clearTimeout(hideTimer);
    window.clearTimeout(showTimer);
    if (!entity.workspacePath) {
        return;
    }
    if (panel.visible.value && selected.value?.id === entity.id) {
        return;
    }
    showTimer = window.setTimeout(() => {
        selected.value = entity;
        placePeek(entity);
        void panel.showWorkspace(entity.id, entity.workspacePath!, entity.label);
        void nextTick(() => measureSheet(entity));
    }, panel.visible.value ? 0 : hoverShowMs);
}

/** The pointer left the campfire: close the peek shortly. */
function releasePanel() {
    window.clearTimeout(showTimer);
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(closePanel, hoverHideMs);
}

function closePanel() {
    window.clearTimeout(showTimer);
    window.clearTimeout(hideTimer);
    // Let the scene slide back if it moved to make room.
    dragScroll.holdAt(null);
    panel.hide();
    selected.value = null;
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
