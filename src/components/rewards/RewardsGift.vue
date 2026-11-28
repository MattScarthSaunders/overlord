<template>
    <!-- Under the top-left banner while there are rewards to claim. -->
    <button type="button" class="rewards-gift" :aria-label="label" :title="label" @click="emit('open')">
        <canvas ref="canvasEl" class="gift-box" :width="art[0]!.length" :height="art.length" aria-hidden="true" />
        <span v-if="count > 1" class="gift-count" aria-hidden="true">x{{ count }}</span>
    </button>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';

/** A little wrapped present: click it to claim what's been earned. */
const props = defineProps<{ count: number }>();
const emit = defineEmits<{ open: [] }>();

const canvasEl = ref<HTMLCanvasElement | null>(null);
const label = computed(() => `Claim rewards (${props.count} ready)`);

const colors: Record<string, string> = {
    o: '#1d1a14', // outline
    y: '#f2cf6b', // ribbon
    Y: '#d9a441', // ribbon, shaded
    B: '#9a6ad0', // lid, lit
    b: '#7b48b8', // box
    d: '#5a2d91', // box, shaded
};

// 16 x 16: a bow on top, a lid, and the box, tied with a gold ribbon.
const art = [
    '................',
    '...oo......oo...',
    '..oyyo....oyyo..',
    '..oyYyo..oyYyo..',
    '...oyyyooyyyo...',
    '....oyyyyyyo....',
    '.ooooooYYoooooo.',
    '.oBBBBByyBBBBBo.',
    '.obbbbbYYbbbbbo.',
    '.ooooooYYoooooo.',
    '..obbbbyybbbdo..',
    '..obbbbyYbbbdo..',
    '..obbbbyYbbbdo..',
    '..obbbbyYbbbdo..',
    '..oddddYYddddo..',
    '..oooooooooooo..',
];

onMounted(() => {
    const ctx = canvasEl.value?.getContext('2d');
    if (!ctx) {
        return;
    }
    art.forEach((row, y) => {
        [...row].forEach((cell, x) => {
            const color = colors[cell];
            if (color) {
                ctx.fillStyle = color;
                ctx.fillRect(x, y, 1, 1);
            }
        });
    });
});
</script>

<style scoped>
.rewards-gift {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
}

.gift-box {
    width: 48px;
    height: 48px;
    image-rendering: pixelated;
    filter: drop-shadow(0 3px 0 rgba(0, 0, 0, 0.45));
    /* Now and then it gives a little hop, as if something inside wants out. */
    animation: gift-hop 3.2s steps(1, end) infinite;
}

.rewards-gift:hover .gift-box,
.rewards-gift:focus-visible .gift-box {
    filter: drop-shadow(0 3px 0 rgba(0, 0, 0, 0.45)) drop-shadow(0 0 6px rgba(242, 207, 107, 0.8));
}

@keyframes gift-hop {
    0%,
    82%,
    100% {
        transform: translateY(0) rotate(0);
    }
    85% {
        transform: translateY(-6px) rotate(-6deg);
    }
    88% {
        transform: translateY(-3px) rotate(4deg);
    }
    91% {
        transform: translateY(0) rotate(0);
    }
}

/* How many are waiting: drawn straight on the scene, like a game's item count. */
.gift-count {
    align-self: flex-end;
    margin-bottom: 2px;
    font-family: "VT323", "SF Mono", Menlo, monospace;
    font-size: 1.5rem;
    line-height: 1;
    color: #f4ead8;
    /* A hard dark outline so it reads on any part of the forest. */
    text-shadow:
        2px 0 0 #1d1a14, -2px 0 0 #1d1a14, 0 2px 0 #1d1a14, 0 -2px 0 #1d1a14,
        2px 2px 0 #1d1a14, -2px 2px 0 #1d1a14, 2px -2px 0 #1d1a14, -2px -2px 0 #1d1a14;
}

.rewards-gift:hover .gift-count,
.rewards-gift:focus-visible .gift-count {
    color: #f2cf6b;
}
</style>
