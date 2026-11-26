<template>
    <div
        class="summoner"
        @mouseenter="hovered = true"
        @mouseleave="hovered = false"
    >
        <button
            type="button"
            class="hanger"
            title="Ask the overlord"
            aria-label="Ask the overlord"
            @click="emit('summon')"
            @focus="hovered = true"
            @blur="hovered = false"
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
import { summonerHiddenAt } from './overlordArt.js';
import { lowerSwing, raiseSwing } from './swingMotion.js';

/**
 * A hover spot at the top middle of the window. Hovering lowers the overlord
 * on his swing so he peeks in; clicking him opens his scroll. He stays down
 * while he is still working on something.
 */
const props = defineProps<{
    /** Working on something: he stays lowered. */
    busy?: boolean;
    /** Writing a reply right now. */
    talking?: boolean;
}>();

const emit = defineEmits<{ summon: [] }>();

const hovered = ref(false);
const swingRef = ref<{ el: HTMLElement | null } | null>(null);
const shown = computed(() => hovered.value || props.busy);
const hiddenAt = summonerHiddenAt;

function move(show: boolean) {
    const el = swingRef.value?.el;
    if (!el) {
        return;
    }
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
/* The hover zone: the middle of the window's top edge. */
.summoner {
    position: fixed;
    z-index: 40;
    top: 0;
    left: 50%;
    width: 330px;
    height: 72px;
    transform: translateX(-50%);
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
