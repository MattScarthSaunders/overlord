<template>
    <form class="overlord-setup" @submit.prevent="save">
        <p v-if="intro" class="hint">
            The overlord is an agent that runs this app for you: tell it what you want in
            plain words and it navigates, changes settings and prompts your goblins. Choose
            who powers it.
        </p>
        <div class="providers">
            <button
                v-for="option in providers"
                :key="option.id"
                type="button"
                class="ink-row provider"
                :class="{ 'is-chosen': provider === option.id }"
                @click="choose(option.id)"
            >
                <span>{{ option.label }}</span>
                <span class="hint">Runs <code>{{ option.command }}</code></span>
            </button>
        </div>
        <label>
            Model
            <input
                v-model="model"
                type="text"
                :list="`overlord-models-${provider}`"
                :placeholder="provider === 'claude' ? 'Default (e.g. sonnet, haiku)' : 'Default (e.g. auto, sonnet-4)'"
                spellcheck="false"
            />
        </label>
        <datalist id="overlord-models-claude">
            <option value="haiku" />
            <option value="sonnet" />
            <option value="opus" />
        </datalist>
        <datalist id="overlord-models-cursor">
            <option value="auto" />
            <option value="sonnet-4" />
            <option value="gpt-5" />
        </datalist>
        <p class="hint">
            Leave blank for the CLI's default. A small, fast model is plenty for running the app.
        </p>
        <div class="label">What it can reach</div>
        <div class="access">
            <button
                v-for="option in accessOptions"
                :key="option.id"
                type="button"
                class="ink-row"
                :class="{ 'is-chosen': access === option.id }"
                @click="access = option.id"
            >
                <span>{{ option.label(providerLabel) }}</span>
                <span class="hint">{{ option.detail(providerLabel) }}</span>
            </button>
        </div>
        <p v-if="harnessDir" class="hint">
            Its instructions and tool wiring live in <code>{{ harnessDir }}</code>.
            Edit <code>AGENTS.md</code> there to change how it behaves.
        </p>
        <p v-if="error" class="error">{{ error }}</p>
        <div class="actions">
            <button type="submit" class="is-primary" :disabled="saving">
                {{ configured ? 'Save' : 'Raise the overlord' }}
            </button>
            <button type="button" @click="openHarness">Open harness folder</button>
            <span v-if="saved" class="hint">Saved.</span>
        </div>
    </form>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { OverlordAccess, OverlordConfig, OverlordProvider } from '../../../electron/Api.js';

withDefaults(defineProps<{ intro?: boolean }>(), { intro: false });

const emit = defineEmits<{ saved: [config: OverlordConfig] }>();

const providers: Array<{ id: OverlordProvider; label: string; command: string }> = [
    { id: 'claude', label: 'Claude Code', command: 'claude' },
    { id: 'cursor', label: 'Cursor agent', command: 'cursor-agent' },
];

const accessOptions: Array<{
    id: OverlordAccess;
    label: (provider: string) => string;
    detail: (provider: string) => string;
}> = [
    {
        id: 'full',
        label: (name) => `Everything ${name} can reach`,
        detail: (name) => `Your ${name} setup too: connectors and MCP servers (e.g. Slack), `
            + 'skills, web and file reading. It asks before acting outside the app; '
            + 'your own permission rules apply to commands and edits.',
    },
    {
        id: 'app',
        label: () => 'Just this app',
        detail: () => 'Only its tools for running the app. Cheapest and fastest.',
    },
];

const provider = ref<OverlordProvider>('claude');
const access = ref<OverlordAccess>('full');
const providerLabel = computed(() => (provider.value === 'claude' ? 'Claude Code' : 'Cursor'));
const model = ref('');
const configured = ref(false);
const harnessDir = ref('');
const saving = ref(false);
const saved = ref(false);
const error = ref('');

onMounted(async () => {
    const config = await window.agentController.overlordGetConfig();
    provider.value = config.provider;
    model.value = config.configured ? config.model : 'haiku';
    access.value = config.access;
    configured.value = config.configured;
    harnessDir.value = config.harnessDir;
});

function choose(next: OverlordProvider) {
    if (next !== provider.value && (model.value === 'haiku' || model.value === 'auto')) {
        model.value = next === 'claude' ? 'haiku' : 'auto';
    }
    provider.value = next;
}

async function save() {
    saving.value = true;
    error.value = '';
    try {
        const config = await window.agentController.overlordConfigure(provider.value, model.value, access.value);
        configured.value = true;
        saved.value = true;
        setTimeout(() => {
            saved.value = false;
        }, 2000);
        emit('saved', config);
    } catch (caught) {
        const message = caught instanceof Error ? caught.message : String(caught);
        error.value = message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
    } finally {
        saving.value = false;
    }
}

async function openHarness() {
    await window.agentController.overlordOpenHarness();
}
</script>

<style scoped>
.overlord-setup {
    display: flex;
    flex-direction: column;
    gap: 9px;
}

.providers {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 9px;
}

.provider {
    padding: 9px 12px;
}

.provider > span:first-child {
    font-size: 1.45rem;
}

.access {
    display: flex;
    flex-direction: column;
    gap: 9px;
}

.access .ink-row {
    padding: 9px 12px;
}

.access .ink-row.is-chosen,
.provider.is-chosen {
    border-color: #7d2a17;
    background: rgba(125, 42, 23, 0.12);
}

.actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 9px;
}
</style>
