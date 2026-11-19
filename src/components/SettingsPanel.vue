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
            <label>
                Preferred browser
                <select v-model="preferredBrowser">
                    <option
                        v-for="browser in browsers"
                        :key="browser.id"
                        :value="browser.id === 'default' ? '' : browser.id"
                    >
                        {{ browser.label }}
                    </option>
                </select>
            </label>
            <p class="hint">
                Default user dir is ~/Library/Application Support/Cursor/User. API keys come from the Cursor dashboard integrations page. Claude/Codex connections will land here later.
            </p>
            <div class="actions">
                <button type="button" class="primary" @click="save">Save</button>
            </div>
            <section class="mcp-section">
                <h3>MCP access tokens</h3>
                <p class="hint">
                    One token per user/connection. Once any token exists, callers must send
                    <code>Authorization: Bearer &lt;token&gt;</code> to
                    <code>http://127.0.0.1:7810/mcp</code>.
                </p>
                <div class="token-create">
                    <input
                        v-model="tokenLabel"
                        type="text"
                        placeholder="Label (e.g. matthew)"
                        @keydown.enter.prevent="createToken"
                    />
                    <button type="button" class="primary" @click="createToken">
                        Create token
                    </button>
                </div>
                <ul v-if="mcpTokens.length" class="token-list">
                    <li v-for="entry in mcpTokens" :key="entry.id">
                        <div class="token-meta">
                            <strong>{{ entry.label }}</strong>
                            <code>{{ entry.token }}</code>
                        </div>
                        <div class="token-actions">
                            <button type="button" class="icon-btn" @click="copyToken(entry.token)">
                                Copy
                            </button>
                            <button type="button" class="icon-btn" @click="revokeToken(entry.id)">
                                Revoke
                            </button>
                        </div>
                    </li>
                </ul>
                <p v-else class="hint">No tokens yet — MCP stays open on localhost.</p>
                <p v-if="copyNotice" class="copy-notice">{{ copyNotice }}</p>
            </section>
        </aside>
    </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import type { BrowserOption, McpAccessToken } from '../../electron/Api';

const emit = defineEmits<{
    close: [];
    saved: [];
}>();

const cursorUserDir = ref('');
const cursorApiKey = ref('');
const preferredBrowser = ref('');
const browsers = ref<BrowserOption[]>([]);
const tokenLabel = ref('');
const mcpTokens = ref<McpAccessToken[]>([]);
const copyNotice = ref('');

onMounted(async () => {
    const settings = await window.agentController.getSettings();
    cursorUserDir.value = settings.cursorUserDir ?? '';
    cursorApiKey.value = settings.cursorApiKey ?? '';
    preferredBrowser.value = settings.preferredBrowser ?? '';
    browsers.value = await window.agentController.listBrowsers();
    mcpTokens.value = await window.agentController.listMcpTokens();
});

async function save() {
    await window.agentController.saveSettings({
        cursorUserDir: cursorUserDir.value.trim() || null,
        cursorApiKey: cursorApiKey.value.trim() || null,
        preferredBrowser: preferredBrowser.value.trim() || null,
    });
    emit('saved');
    emit('close');
}

async function createToken() {
    const label = tokenLabel.value.trim();
    if (!label) {
        return;
    }
    const created = await window.agentController.createMcpToken(label);
    mcpTokens.value = [...mcpTokens.value, created];
    tokenLabel.value = '';
    await copyToken(created.token);
}

async function revokeToken(tokenId: string) {
    await window.agentController.revokeMcpToken(tokenId);
    mcpTokens.value = mcpTokens.value.filter((entry) => entry.id !== tokenId);
}

async function copyToken(token: string) {
    await navigator.clipboard.writeText(token);
    copyNotice.value = 'Token copied';
    window.setTimeout(() => {
        copyNotice.value = '';
    }, 1500);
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
    overflow-y: auto;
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

h2,
h3 {
    margin: 0;
}

h2 {
    font-size: 1.25rem;
}

h3 {
    margin-bottom: 8px;
    font-size: 1rem;
}

label {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-bottom: 16px;
    font-size: 0.92rem;
}

input,
select {
    padding: 10px 12px;
    border: 1px solid var(--line);
    background: #fff;
    color: var(--ink-on-light);
    font: inherit;
}

.hint {
    margin: 0;
    color: var(--mute);
    font-size: 0.85rem;
    line-height: 1.4;
}

.hint code {
    font-size: 0.8rem;
}

.actions {
    margin-top: 24px;
}

.mcp-section {
    margin-top: 32px;
    padding-top: 24px;
    border-top: 1px solid var(--line);
}

.token-create {
    display: flex;
    gap: 8px;
    margin: 12px 0 16px;
}

.token-create input {
    flex: 1;
}

.token-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.token-list li {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px;
    border: 1px solid var(--line);
}

.token-meta {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.token-meta code {
    font-size: 0.72rem;
    word-break: break-all;
    color: var(--mute);
}

.token-actions {
    display: flex;
    gap: 8px;
}

.copy-notice {
    margin: 8px 0 0;
    color: var(--accent);
    font-size: 0.85rem;
}

.primary,
.icon-btn {
    border: 1px solid var(--line);
    background: #fff;
    color: var(--ink-on-light);
    padding: 8px 14px;
}

.primary {
    background: var(--accent);
    border-color: var(--accent);
    color: #fff;
}
</style>
