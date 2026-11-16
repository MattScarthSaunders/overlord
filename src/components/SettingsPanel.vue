<template>
    <div class="settings-backdrop" @click.self="emit('close')">
        <aside class="settings-panel">
            <header>
                <h2>Settings</h2>
                <button type="button" class="icon-btn" @click="emit('close')">Close</button>
            </header>
            <label>
                Cursor user directory
                <input v-model="cursorUserDir" type="text" placeholder="Leave blank for default" />
            </label>
            <label>
                Cursor API key
                <input
                    v-model="cursorApiKey"
                    type="password"
                    placeholder="Needed to continue chats"
                    autocomplete="off"
                />
            </label>
            <p class="hint">
                Default user dir is ~/Library/Application Support/Cursor/User. API keys come from the Cursor dashboard integrations page. Claude/Codex connections will land here later.
            </p>
            <div class="actions">
                <button type="button" class="primary" @click="save">Save</button>
            </div>
        </aside>
    </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';

const emit = defineEmits<{
    close: [];
    saved: [];
}>();

const cursorUserDir = ref('');
const cursorApiKey = ref('');

onMounted(async () => {
    const settings = await window.agentController.getSettings();
    cursorUserDir.value = settings.cursorUserDir ?? '';
    cursorApiKey.value = settings.cursorApiKey ?? '';
});

async function save() {
    await window.agentController.saveSettings({
        cursorUserDir: cursorUserDir.value.trim() || null,
        cursorApiKey: cursorApiKey.value.trim() || null,
    });
    emit('saved');
    emit('close');
}
</script>

<style scoped>
.settings-backdrop {
    position: fixed;
    inset: 0;
    z-index: 50;
    background: rgba(31, 26, 23, 0.18);
    display: flex;
    justify-content: flex-end;
}

.settings-panel {
    width: min(420px, 100%);
    height: 100%;
    padding: 24px;
    background: var(--panel);
    border-left: 1px solid var(--line);
    box-shadow: var(--shadow);
}

header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 24px;
}

h2 {
    margin: 0;
    font-size: 1.25rem;
}

label {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-bottom: 16px;
    font-size: 0.92rem;
}

input {
    padding: 10px 12px;
    border: 1px solid var(--line);
    background: #fff;
    color: var(--ink);
}

.hint {
    margin: 0;
    color: var(--mute);
    font-size: 0.85rem;
    line-height: 1.4;
}

.actions {
    margin-top: 24px;
}

.primary,
.icon-btn {
    border: 1px solid var(--line);
    background: #fff;
    padding: 8px 14px;
}

.primary {
    background: var(--accent);
    border-color: var(--accent);
    color: #fff;
}
</style>
