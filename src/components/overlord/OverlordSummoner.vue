<template>
    <div class="summoner">
        <!-- Pull the rope to call him. -->
        <PullRope v-if="!busy" @pull="emit('summon')" />
        <!-- While he's working on something, he hangs down on his swing. -->
        <button
            type="button"
            class="hanger"
            title="Ask the overlord"
            aria-label="Ask the overlord"
            :tabindex="busy ? 0 : -1"
            @click="emit('summon')"
        >
            <OverlordSwing
                ref="swingRef"
                class="peek-swing"
                :talking="talking"
                :working="busy && !talking"
                :scale="2"
                idle
                :sway="1.4"
            />
        </button>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import OverlordSwing from './OverlordSwing.vue';
import PullRope from './PullRope.vue';
import { summonerHiddenAt } from './overlordArt.js';
import { lowerSwing, raiseSwing } from './swingMotion.js';

/**
 * How the overlord is called: a bell-pull rope hanging at the top right of
 * the window. While he's working on something he hangs down on his swing
 * instead; clicking him opens his scroll.
 */
const props = defineProps<{
    /** Working on something: he stays lowered. */
    busy?: boolean;
    /** Writing a reply right now. */
    talking?: boolean;
}>();

const emit = defineEmits<{ summon: [] }>();

const swingRef = ref<{ el: HTMLElement | null } | null>(null);
const shown = computed(() => Boolean(props.busy));
const hiddenAt = summonerHiddenAt;

function move(show: boolean) {
    const el = swingRef.value?.el;
    if (!el) {
        return;
    }
    // Marked so leaving only reels him up if he's actually down.
    el.dataset.lowered = show ? 'true' : '';
    void (show ? lowerSwing(el, 700) : raiseSwing(el, hiddenAt, 420));
}

onMounted(() => {
    if (shown.value) {
        move(true);
    }
});

watch(shown, move);
</script>

<style scoped>
/*
 * At the middle of the window's top edge (it takes no clicks itself). Centred
 * without a transform, so the rope (fixed) is placed against the window.
 */
.summoner {
    position: fixed;
    z-index: 40;
    top: 0;
    left: calc(50% - 165px);
    width: 330px;
    height: 72px;
    pointer-events: none;
}

.hanger {
    position: absolute;
    top: 0;
    left: 50%;
    width: 160px;
    height: 180px;
    padding: 0;
    border: 0;
    background: none;
    transform: translateX(-50%);
    cursor: pointer;
    /* Only he takes clicks, not the empty space around him. */
    pointer-events: none;
}

.hanger .peek-swing {
    transform: translateY(-204px);
    pointer-events: auto;
    filter: drop-shadow(0 6px 0 rgba(0, 0, 0, 0.35));
}

.hanger:focus-visible .peek-swing {
    outline: 3px solid #f2cf6b;
    outline-offset: 3px;
}
</style>
