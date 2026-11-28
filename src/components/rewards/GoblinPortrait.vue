<template>
    <!-- A goblin in a small dark frame, in its own tunic, doing one thing. -->
    <div class="goblin-portrait" aria-hidden="true">
        <div ref="spriteEl" class="portrait-sprite" />
    </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { goblinSheet, type GoblinClipId } from '../../assets/goblin-scout/GoblinSheet.js';
import { loadGoblinTunics, pickGoblinTunic } from '../../assets/goblin-scout/GoblinTunics.js';

const props = defineProps<{
    /** The thread's id: the goblin's tunic comes from it, as in the camp. */
    seed: string;
    clip: GoblinClipId;
}>();

// The middle of the 64px frame, where a goblin stands, at 4x.
const scale = 4;
const view = { x: 20, y: 17 };

const spriteEl = ref<HTMLElement | null>(null);
let frame = 0;
let timer: number | null = null;

function show(index: number) {
    const at = goblinSheet.clips[props.clip].frames[index];
    if (spriteEl.value && at) {
        spriteEl.value.style.backgroundPosition = `-${(at.x + view.x) * scale}px -${(at.y + view.y) * scale}px`;
    }
}

function step() {
    const frames = goblinSheet.clips[props.clip].frames;
    frame = (frame + 1) % frames.length;
    show(frame);
    timer = window.setTimeout(step, frames[frame]?.duration ?? 200);
}

onMounted(() => {
    const el = spriteEl.value;
    if (!el) {
        return;
    }
    el.style.backgroundImage = `url(${goblinSheet.url})`;
    el.style.backgroundSize = `${goblinSheet.width * scale}px ${goblinSheet.height * scale}px`;
    const tunic = pickGoblinTunic(props.seed);
    void loadGoblinTunics().then((urls) => {
        el.style.backgroundImage = `url(${urls[tunic]})`;
    });
    show(0);
    timer = window.setTimeout(step, goblinSheet.clips[props.clip].frames[0]?.duration ?? 200);
});

onBeforeUnmount(() => {
    if (timer !== null) {
        window.clearTimeout(timer);
    }
});
</script>

<style scoped>
.goblin-portrait {
    flex: none;
    width: 96px;
    height: 96px;
    overflow: hidden;
    border: 3px solid #3a2410;
    background: radial-gradient(ellipse at 50% 70%, #3c4a33 0%, #263021 70%);
    box-shadow: inset 0 3px 0 rgba(0, 0, 0, 0.35);
}

.portrait-sprite {
    width: 96px;
    height: 96px;
    background-repeat: no-repeat;
    image-rendering: pixelated;
}
</style>
