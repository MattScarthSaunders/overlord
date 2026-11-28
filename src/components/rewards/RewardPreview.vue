<template>
    <!--
        A little window on a reward: the goblins doing the new thing, or the
        overlord wearing it. Once claimed it's greyed out and still, stamped.
    -->
    <div class="reward-preview" :class="{ 'is-claimed': claimed }" aria-hidden="true">
        <div v-if="dress" class="preview-overlord" :style="overlordStyle">
            <OverlordGoblin :scale="overlordScale" :dress="dress" :still="claimed" />
        </div>
        <div v-else-if="unlock?.id === 'statue'" class="preview-overlord" :style="statueStyle">
            <OverlordStatue :scale="1" />
        </div>
        <img v-else-if="unlock?.id === 'goldGauntlet'" class="preview-gauntlet" :src="gauntletSrc" alt="" />
        <canvas v-else-if="unlock?.id === 'hallOfFame'" ref="trophyEl" class="preview-trophy" :width="16" :height="16" />
        <div v-else ref="spriteEl" class="preview-goblin">
            <span v-if="withBag" class="preview-bag" :style="bagStyle" />
        </div>
        <span v-if="claimed" class="preview-stamp" :class="{ 'is-off': off }">{{ off ? 'Off' : 'Claimed' }}</span>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { Unlock } from '../../../electron/progress/Unlocks.js';
import bagUrl from '../../assets/goblin-scout/sleeping-bag.png';
import { goblinSheet, type GoblinClipId } from '../../assets/goblin-scout/GoblinSheet.js';
import { loadGoblinTunics, pickGoblinTunic } from '../../assets/goblin-scout/GoblinTunics.js';
import OverlordGoblin from '../overlord/OverlordGoblin.vue';
import type { OverlordDress } from '../overlord/overlordArt.js';
import OverlordStatue from '../overlord/OverlordStatue.vue';
import { gauntletPicture } from '../../cursor/cursors.js';

const props = defineProps<{
    /** The reward; null for the basics the goblins start with. */
    unlock: Unlock | null;
    claimed: boolean;
    /** Claimed but switched off: stamped "Off" instead. */
    off?: boolean;
}>();

// What each goblin reward shows (the basics: kicking rocks about).
const clips: Record<string, GoblinClipId> = {
    whistle: 'whistle',
    read: 'read',
    write: 'write',
    gum: 'gum',
    chop: 'chop',
    anvil: 'anvil',
    weld: 'weld',
    sleepingBag: 'sleeping',
    marshmallow: 'marshmallow',
};

// The window's size (px), and where each clip draws in its 64px frame (every
// frame's drawing, measured from sheet.png): the preview zooms in as far as it
// fits, at a scale that keeps the pixels square.
const box = { width: 120, height: 96 };
const extents: Partial<Record<GoblinClipId, [number, number, number, number]>> = {
    pockets: [25.5, 24.5, 43.5, 40.5],
    whistle: [25.5, 9.5, 51.5, 40.5],
    read: [25.5, 20.5, 54.5, 40.5],
    write: [25.5, 27.5, 44.5, 40.5],
    gum: [25.5, 22.5, 47.5, 40.5],
    chop: [15.5, 15.5, 58.5, 40.5],
    anvil: [24.5, 20.5, 42, 40.5],
    weld: [23.5, 24.5, 39.5, 40.5],
    sleeping: [17.5, 23.5, 46.5, 40.5],
    marshmallow: [25.5, 18.5, 50.5, 40.5],
};
const frameSize = 64;

// The overlord close up, framed on the thing he's getting (art pixels).
const overlordScale = 2;
const overlordFocus: Record<string, [number, number]> = {
    crown: [40, 22],
    scarf: [40, 44],
    cape: [40, 64],
    cushion: [40, 54],
    pet: [60, 18],
    ropes: [40, 58],
    sceptre: [60, 36],
};

const spriteEl = ref<HTMLElement | null>(null);
const trophyEl = ref<HTMLCanvasElement | null>(null);
// The boss's cursor, gilded (2 CSS px per art pixel), only when it's shown.
const gauntletSrc = computed(() => (props.unlock?.id === 'goldGauntlet' ? gauntletPicture(true, 2) : ''));
const dress = computed<OverlordDress | null>(() => (
    props.unlock?.for === 'overlord' ? { [props.unlock.id]: true } : null
));

// The statue at its own small scale, crown to knees, so the heroic pose shows (art pixels).
const statueFocus: [number, number] = [41, 50];
const statueStyle = {
    left: `${box.width / 2 - statueFocus[0]}px`,
    top: `${box.height / 2 - statueFocus[1]}px`,
};
const clipId = computed<GoblinClipId>(() => clips[props.unlock?.id ?? ''] ?? 'pockets');
const withBag = computed(() => props.unlock?.id === 'sleepingBag');

const overlordStyle = computed(() => {
    const [cx, cy] = overlordFocus[props.unlock?.id ?? ''] ?? [40, 45];
    return {
        left: `${box.width / 2 - cx * overlordScale}px`,
        top: `${box.height / 2 - cy * overlordScale}px`,
    };
});

/** Scale and top-left of the part of the frame shown (frame units). */
const view = computed(() => {
    const [x0, y0, x1, y1] = extents[clipId.value] ?? [0, 0, frameSize, frameSize];
    const pad = 3;
    const scale = [4, 3, 2].find((s) => (x1 - x0 + pad * 2) * s <= box.width && (y1 - y0 + pad * 2) * s <= box.height) ?? 2;
    const w = box.width / scale;
    const h = box.height / scale;
    // Centred on the drawing, but never past the frame's edge (the next frame's there).
    const clamp = (v: number, size: number) => Math.min(Math.max(v, 0), frameSize - size);
    return {
        scale,
        x: clamp((x0 + x1) / 2 - w / 2, w),
        y: clamp((y0 + y1) / 2 - h / 2 - 2, h),
    };
});

const bagStyle = computed(() => ({
    backgroundImage: `url(${bagUrl})`,
    backgroundSize: `${frameSize * view.value.scale}px ${frameSize * view.value.scale}px`,
    backgroundPosition: `-${view.value.x * view.value.scale}px -${view.value.y * view.value.scale}px`,
}));

let frame = 0;
let timer: number | null = null;

function show(index: number) {
    const el = spriteEl.value;
    const at = goblinSheet.clips[clipId.value].frames[index];
    if (el && at) {
        const { x, y, scale } = view.value;
        el.style.backgroundPosition = `-${(at.x + x) * scale}px -${(at.y + y) * scale}px`;
    }
}

function step() {
    const frames = goblinSheet.clips[clipId.value].frames;
    frame = (frame + 1) % frames.length;
    show(frame);
    timer = window.setTimeout(step, frames[frame]?.duration ?? 200);
}

/** Play while it's on offer; claimed, hold the first frame. */
function sync() {
    if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
    }
    frame = 0;
    show(0);
    if (!props.claimed) {
        timer = window.setTimeout(step, goblinSheet.clips[clipId.value].frames[0]?.duration ?? 200);
    }
}

// A little gold cup for the hall of fame.
const trophy = [
    '................',
    '..oooooooooooo..',
    'oooYYYYYYYYyyooo',
    'oYooYYYYYYYyyoYo',
    'oYooYYYYYYYyyoYo',
    'oYo.oYYYYYyyo.Yo',
    '.oYooYYYYYyyooo.',
    '..oooYYYYyyoo...',
    '.....ooYyyoo....',
    '......oYyo......',
    '......oYyo......',
    '.....ooYyoo.....',
    '....oYYYYyyo....',
    '...ooooooooooo..',
    '...owwwwwwwwwo..',
    '...ooooooooooo..',
];
const trophyInks: Record<string, string> = { o: '#1d1a14', Y: '#f2cf6b', y: '#c48f2e', w: '#7a5030' };

function drawTrophy() {
    const ctx = trophyEl.value?.getContext('2d');
    if (!ctx) {
        return;
    }
    trophy.forEach((row, y) => [...row].forEach((cell, x) => {
        const ink = trophyInks[cell];
        if (ink) {
            ctx.fillStyle = ink;
            ctx.fillRect(x, y, 1, 1);
        }
    }));
}

onMounted(() => {
    drawTrophy();
    const el = spriteEl.value;
    if (!el) {
        return;
    }
    el.style.backgroundImage = `url(${goblinSheet.url})`;
    el.style.backgroundSize = `${goblinSheet.width * view.value.scale}px ${goblinSheet.height * view.value.scale}px`;
    const tunic = pickGoblinTunic(props.unlock?.id ?? 'basics');
    void loadGoblinTunics().then((urls) => {
        el.style.backgroundImage = `url(${urls[tunic]})`;
    });
    sync();
});

watch(() => props.claimed, sync);

onBeforeUnmount(() => {
    if (timer !== null) {
        window.clearTimeout(timer);
    }
});
</script>

<style scoped>
/* A dark little window framed in ink, so the art reads on the parchment. */
.reward-preview {
    position: relative;
    flex: none;
    width: 120px;
    height: 96px;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    border: 3px solid #3a2410;
    background: radial-gradient(ellipse at 50% 70%, #3c4a33 0%, #263021 70%);
    box-shadow: inset 0 3px 0 rgba(0, 0, 0, 0.35);
}

.preview-goblin {
    position: relative;
    width: 120px;
    height: 96px;
    background-repeat: no-repeat;
    image-rendering: pixelated;
}

/* The bag over the sleeper (drawn for a whole frame, placed like the sprite). */
.preview-bag {
    position: absolute;
    inset: 0;
    background-repeat: no-repeat;
    image-rendering: pixelated;
}

.preview-overlord {
    position: absolute;
}

.preview-trophy {
    width: 64px;
    height: 64px;
    image-rendering: pixelated;
    /* A slow gleam. */
    animation: trophy-gleam 2.4s steps(1, end) infinite;
}

.preview-gauntlet {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    image-rendering: pixelated;
}

@keyframes trophy-gleam {
    0%, 70%, 100% { filter: none; }
    75% { filter: brightness(1.25) drop-shadow(0 0 4px rgba(242, 207, 107, 0.8)); }
}

.reward-preview.is-claimed .preview-trophy {
    animation: none;
    filter: grayscale(1) brightness(0.8);
    opacity: 0.6;
}

/* Claimed: greyed out and still, with the stamp over the top. */
.reward-preview.is-claimed .preview-goblin,
.reward-preview.is-claimed .preview-overlord {
    filter: grayscale(1) brightness(0.8);
    opacity: 0.6;
}

.reward-preview.is-claimed {
    background: #3a3a36;
}

.preview-stamp.is-off {
    border-color: #7a2a1e;
    color: #7a2a1e;
}

.preview-stamp {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%) rotate(-14deg);
    padding: 1px 6px;
    border: 3px solid #3d6b2a;
    background: rgba(233, 214, 166, 0.82);
    color: #3d6b2a;
    font-size: 1.15rem;
    line-height: 1.2;
    letter-spacing: 1px;
    text-transform: uppercase;
    box-shadow: 0 0 0 1px rgba(233, 214, 166, 0.6);
}
</style>
