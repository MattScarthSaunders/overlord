<template>
    <!--
        The hall of fame (a level 25 reward): the camp's most remarkable
        goblins, each under a title, with the numbers that earned it.
    -->
    <div class="hall">
        <p class="hint">
            Read from every thread on this computer<template v-if="result">: {{ result.threads.toLocaleString('en-US') }} goblins in the running</template>.
        </p>
        <LoadingThrobber :active="loading" label="Consulting the clerks..." />
        <p v-if="failed" class="hint">The clerks lost their notes. Try again in a bit.</p>
        <p v-else-if="result && !result.awards.length" class="hint">No goblins have done anything remarkable yet.</p>
        <ul v-if="result" class="ink-list">
            <li v-for="award in result.awards" :key="award.id" class="award">
                <GoblinPortrait :seed="award.threadId" :clip="poses[award.id]" />
                <div class="award-text">
                    <span class="award-for">{{ award.for }}</span>
                    <strong class="award-title">{{ award.title }}</strong>
                    <span class="award-who">
                        {{ award.goblinName }}<template v-if="award.workspace">, of {{ award.workspace }}</template>{{ ' ' }}<span class="award-provider">({{ award.provider === 'claude' ? 'Claude' : 'Cursor' }})</span>
                    </span>
                    <span v-if="award.threadTitle" class="hint award-thread">“{{ award.threadTitle }}”</span>
                    <dl class="award-stats">
                        <template v-for="stat in award.stats" :key="stat.label">
                            <dt>{{ stat.label }}</dt>
                            <dd>{{ stat.value }}</dd>
                        </template>
                    </dl>
                </div>
            </li>
        </ul>
    </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import type { AwardId, HallOfFameResult } from '../../../electron/progress/HallOfFame.js';
import type { GoblinClipId } from '../../assets/goblin-scout/GoblinSheet.js';
import LoadingThrobber from '../LoadingThrobber.vue';
import GoblinPortrait from './GoblinPortrait.vue';

const result = ref<HallOfFameResult | null>(null);
const loading = ref(true);
const failed = ref(false);

// How each winner poses for their portrait.
const poses: Record<AwardId, GoblinClipId> = {
    longest: 'sit',
    priciest: 'gum',
    shortest: 'run',
    chattiest: 'wave',
    spider: 'walk',
};

onMounted(async () => {
    try {
        result.value = await window.agentController.hallOfFame();
    } catch {
        failed.value = true;
    } finally {
        loading.value = false;
    }
});
</script>

<style scoped>
.hall {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 9px;
    min-height: 120px;
}

.hall > .hint {
    margin: 0;
}

.award {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    padding: 6px 9px 6px 6px;
    border: 3px solid #9a6b12;
    background: rgba(242, 207, 107, 0.2);
}

.award-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.award-for {
    color: #7a5634;
    font-size: 0.95rem;
}

.award-title {
    font-weight: 400;
    font-size: 1.5rem;
    line-height: 1.1;
    color: #6b3d0c;
}

.award-provider {
    color: #7a5634;
    font-size: 0.9rem;
}

.award-thread {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.award-stats {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0 9px;
    margin: 4px 0 0;
}

.award-stats dt {
    color: #7a5634;
}

.award-stats dd {
    margin: 0;
}
</style>
