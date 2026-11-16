<template>
    <div class="forest-backdrop" aria-hidden="true">
        <div
            class="forest-layer is-far"
            :style="layerStyle(layer4, 0.2)"
        />
        <div
            class="forest-layer is-mid"
            :style="layerStyle(layer3, 0.45)"
        />
        <div
            class="forest-layer is-near"
            :style="layerStyle(layer2, 0.7)"
        />
        <div
            class="forest-layer is-ground"
            :style="layerStyle(layer1, 1)"
        />
    </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import layer1 from '../assets/forestBackground/1.png';
import layer2 from '../assets/forestBackground/2.png';
import layer3 from '../assets/forestBackground/3.png';
import layer4 from '../assets/forestBackground/4.png';
import { onParallaxScroll } from '../forest/parallaxScroll.js';

const scrollX = ref(0);
let unsubscribe: (() => void) | null = null;

onMounted(() => {
    unsubscribe = onParallaxScroll((next) => {
        scrollX.value = next;
    });
});

onBeforeUnmount(() => {
    unsubscribe?.();
});

function layerStyle(src: string, factor: number) {
    return {
        backgroundImage: `url(${src})`,
        backgroundPosition: `${-scrollX.value * factor}px bottom`,
    };
}
</script>

<style scoped>
.forest-backdrop {
    position: absolute;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    overflow: hidden;
}

.forest-layer {
    position: absolute;
    inset: 0;
    background-repeat: repeat-x;
    background-size: auto 100%;
    image-rendering: pixelated;
    image-rendering: crisp-edges;
    will-change: background-position;
}
</style>
