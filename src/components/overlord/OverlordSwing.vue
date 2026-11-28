<template>
    <div ref="swingEl" class="swing" data-swing :style="frameStyle">
        <div ref="pendulumEl" class="pendulum">
            <span class="rope" :style="ropeStyle(art.ropes[0])" />
            <span class="rope" :style="ropeStyle(art.ropes[1])" />
            <OverlordGoblin class="rider" data-rider :talking="talking" :working="working" :scale="scale" />
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue';
import OverlordGoblin from './OverlordGoblin.vue';
import { hasUnlocked } from '../../progress/level.js';
import { overlordArt as art, goldRopeColors, ropeColors, swayKey, type SwayState } from './overlordArt.js';

/**
 * The overlord on his rope swing. The ropes run up past the top of the window,
 * which is where the swing pivots; while `idle` it sways gently, easing in and
 * out of the motion rather than starting or stopping dead.
 *
 * Moving the whole swing (lowering it in, reeling it up) is done from outside
 * with `swingMotion.ts`, which targets the `[data-swing]` element.
 */
const props = withDefaults(defineProps<{
    talking?: boolean;
    /** Busy on something (not talking): writing in his book. */
    working?: boolean;
    scale?: number;
    idle?: boolean;
    /** Widest sway, in degrees about the pivot far above. */
    sway?: number;
}>(), {
    talking: false,
    working: false,
    scale: 3,
    idle: false,
    sway: 0.9,
});

const swingEl = ref<HTMLElement | null>(null);
const pendulumEl = ref<HTMLElement | null>(null);

const frameStyle = computed(() => ({
    width: `${art.width * props.scale}px`,
    height: `${art.height * props.scale}px`,
    '--art-height': `${art.height * props.scale}px`,
}));

/** CSS rope continuing the painted one up to the pivot (same twist pattern). */
function ropeStyle(left: number) {
    const s = props.scale;
    const ink = hasUnlocked('ropes') ? goldRopeColors : ropeColors;
    return {
        left: `${left * s}px`,
        width: `${art.ropeWidth * s}px`,
        borderLeft: `${s}px solid ${ink.outline}`,
        borderRight: `${s}px solid ${ink.outline}`,
        backgroundImage: [
            `linear-gradient(${ink.light} 0 ${2 * s}px, ${ink.dark} ${2 * s}px ${3 * s}px)`,
            `linear-gradient(${ink.dark} 0 ${s}px, ${ink.light} ${s}px ${3 * s}px)`,
        ].join(', '),
        backgroundSize: `${s}px ${3 * s}px, ${s}px ${3 * s}px`,
    };
}

// The rider reads the angle so his cloak can trail behind the motion.
const sway: SwayState = { angle: 0 };
provide(swayKey, sway);

// Idle sway: a pendulum whose amplitude eases towards 1 (idle) or 0 (busy).
const period = 3600;
let amplitude = 0;
let phase = 0;
let lastFrame = 0;
let frame: number | null = null;

function step(now: number) {
    const dt = lastFrame ? Math.min(now - lastFrame, 64) : 16;
    lastFrame = now;
    const target = props.idle ? 1 : 0;
    // Ease in slowly, settle a little quicker.
    amplitude += (target - amplitude) * Math.min(1, dt / (target ? 1800 : 700));
    phase += (dt / period) * Math.PI * 2;
    const angle = amplitude * props.sway * Math.sin(phase);
    if (pendulumEl.value) {
        pendulumEl.value.style.transform = `rotate(${angle.toFixed(3)}deg)`;
    }
    sway.angle = angle;
    if (!props.idle && amplitude < 0.01) {
        // At rest: park it exactly upright and stop animating.
        amplitude = 0;
        phase = 0;
        sway.angle = 0;
        if (pendulumEl.value) {
            pendulumEl.value.style.transform = '';
        }
        frame = null;
        lastFrame = 0;
        return;
    }
    frame = requestAnimationFrame(step);
}

function wake() {
    if (frame === null) {
        frame = requestAnimationFrame(step);
    }
}

onMounted(() => {
    if (props.idle) {
        wake();
    }
});

onBeforeUnmount(() => {
    if (frame !== null) {
        cancelAnimationFrame(frame);
    }
});

watch(() => props.idle, (idle) => {
    if (idle) {
        wake();
    }
});

defineExpose({ el: swingEl });
</script>

<style scoped>
.swing {
    position: relative;
    pointer-events: none;
}

/* Reaches from the seat up past the top of the window: the pivot. */
.pendulum {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: calc(130vh + var(--art-height));
    transform-origin: 50% 0;
}

.rope {
    position: absolute;
    top: 0;
    bottom: var(--art-height);
    box-sizing: border-box;
    background-repeat: repeat-y;
    background-position: left bottom, right bottom;
}

.rider {
    position: absolute;
    left: 0;
    bottom: 0;
    transform-origin: 50% 100%;
}
</style>
