<template>
    <ScrollPanel title="Settings" placement="center" @close="emit('close')">
        <template #runes>
            <RuneButton
                v-if="tab === 'app'"
                icon="save"
                tone="gold"
                label="Save settings"
                @click="save"
            />
        </template>

        <nav class="tabs">
            <button type="button" :class="{ 'is-primary': tab === 'app' }" @click="tab = 'app'">
                App
            </button>
            <button type="button" :class="{ 'is-primary': tab === 'connections' }" @click="tab = 'connections'">
                Connections
            </button>
            <button type="button" :class="{ 'is-primary': tab === 'overlord' }" @click="tab = 'overlord'">
                Overlord
            </button>
        </nav>

        <OverlordSetupForm v-if="tab === 'overlord'" intro />

        <template v-else-if="tab === 'app'">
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
            <label class="toggle">
                <input v-model="claudeEnabled" type="checkbox" />
                Show Claude Code workspaces
            </label>
            <label>
                Claude config directory
                <input
                    v-model="claudeConfigDir"
                    type="text"
                    placeholder="Leave blank for ~/.claude"
                    :disabled="!claudeEnabled"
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
                Default Cursor user dir is ~/Library/Application Support/Cursor/User.
                Claude sessions are read from ~/.claude/projects (or CLAUDE_CONFIG_DIR).
                Save with the gold rune beside the scroll.
            </p>

            <label class="toggle">
                <input v-model="openAtLogin" type="checkbox" @change="saveOpenAtLogin" />
                Open Agent Controller at login
            </label>
            <div class="row">
                <button type="button" @click="openLoginItems">Open Login Items in System Settings</button>
            </div>

            <h3>Usage orbs</h3>
            <p class="hint">
                The orbs in the bottom bar can show how much of your Claude and Cursor
                limits you've used. Each needs that tool's login, which is kept in your
                macOS keychain, so each is off until you turn it on here. When you do,
                macOS will ask you to allow it.
            </p>
            <label class="toggle">
                <input v-model="usageClaude" type="checkbox" @change="saveUsage" />
                Show Claude usage
            </label>
            <p class="hint usage-detail">
                Reads Claude Code's login from the keychain and sends it only to
                Anthropic (api.anthropic.com), the same as Claude Code's /usage.
                Needs Claude Code logged in with a Claude account.
                <span v-if="usageStatus.claude" class="usage-status">{{ usageStatus.claude }}</span>
            </p>
            <label class="toggle">
                <input v-model="usageCursor" type="checkbox" @change="saveUsage" />
                Show Cursor usage
            </label>
            <p class="hint usage-detail">
                Reads the Cursor CLI's login from the keychain and sends it only to
                Cursor (api2.cursor.sh). Needs <code>cursor-agent login</code>.
                <span v-if="usageStatus.cursor" class="usage-status">{{ usageStatus.cursor }}</span>
            </p>

            <h3>MCP access tokens</h3>
            <p class="hint">
                One token per user/connection. Once any token exists, callers must send
                <code>Authorization: Bearer &lt;token&gt;</code> to
                <code>http://127.0.0.1:7810/mcp</code>.
            </p>
            <div class="row">
                <input
                    v-model="tokenLabel"
                    type="text"
                    placeholder="Label (e.g. matthew)"
                    @keydown.enter.prevent="createToken"
                />
                <RuneButton icon="plus" size="small" tone="gold" label="Create token" @click="createToken" />
            </div>
            <ul v-if="mcpTokens.length" class="ink-list">
                <li v-for="entry in mcpTokens" :key="entry.id" class="token">
                    <div class="token-meta">
                        <span>{{ entry.label }}</span>
                        <code>{{ entry.token }}</code>
                    </div>
                    <RuneButton icon="copy" size="small" label="Copy token" @click="copyToken(entry.token)" />
                    <RuneButton icon="trash" size="small" label="Revoke token" @click="revokeToken(entry.id)" />
                </li>
            </ul>
            <p v-else class="hint">No tokens yet — MCP stays open on localhost.</p>
            <p v-if="copyNotice" class="msg ok">{{ copyNotice }}</p>

            <h3>First-run setup</h3>
            <p class="hint">
                The overlord's welcome: checks for Claude Code, the Cursor agent and an
                editor, and helps set up whatever's missing.
            </p>
            <div class="row">
                <button type="button" @click="emit('restartSetup')">Run setup again</button>
            </div>
        </template>

        <ConnectionsTab v-else />
    </ScrollPanel>
</template>

<script setup lang="ts">
import RuneButton from './scroll/RuneButton.vue';
import ScrollPanel from './scroll/ScrollPanel.vue';
import OverlordSetupForm from './overlord/OverlordSetupForm.vue';
import ConnectionsTab from './ConnectionsTab.vue';
import { onMounted, reactive, ref } from 'vue';
import type { BrowserOption, McpAccessToken } from '../../electron/Api';

const emit = defineEmits<{
    close: [];
    saved: [];
    restartSetup: [];
}>();

const tab = ref<'app' | 'connections' | 'overlord'>('app');
const cursorUserDir = ref('');
const cursorApiKey = ref('');
const claudeEnabled = ref(true);
const claudeConfigDir = ref('');
const preferredBrowser = ref('');
const handStartOnLaunch = ref(false);
const usageClaude = ref(false);
const usageCursor = ref(false);
// What each orb reads now, shown under its toggle.
const usageStatus = reactive<{ claude: string; cursor: string }>({ claude: '', cursor: '' });
const openAtLogin = ref(false);
const browsers = ref<BrowserOption[]>([]);
const tokenLabel = ref('');
const mcpTokens = ref<McpAccessToken[]>([]);
const copyNotice = ref('');

onMounted(async () => {
    const settings = await window.agentController.getSettings();
    cursorUserDir.value = settings.cursorUserDir ?? '';
    cursorApiKey.value = settings.cursorApiKey ?? '';
    claudeEnabled.value = settings.claudeEnabled !== false;
    claudeConfigDir.value = settings.claudeConfigDir ?? '';
    preferredBrowser.value = settings.preferredBrowser ?? '';
    handStartOnLaunch.value = settings.handStartOnLaunch === true;
    usageClaude.value = settings.usageClaude === true;
    usageCursor.value = settings.usageCursor === true;
    openAtLogin.value = await window.agentController.getOpenAtLogin();
    browsers.value = await window.agentController.listBrowsers();
    mcpTokens.value = await window.agentController.listMcpTokens();
});

async function save() {
    await window.agentController.saveSettings({
        cursorUserDir: cursorUserDir.value.trim() || null,
        cursorApiKey: cursorApiKey.value.trim() || null,
        claudeEnabled: claudeEnabled.value,
        claudeConfigDir: claudeConfigDir.value.trim() || null,
        preferredBrowser: preferredBrowser.value.trim() || null,
        handStartOnLaunch: handStartOnLaunch.value,
        usageClaude: usageClaude.value,
        usageCursor: usageCursor.value,
    });
    emit('saved');
    emit('close');
}

/** The usage toggles take effect at once (the user's explicit opt-in). */
async function saveUsage() {
    const settings = await window.agentController.getSettings();
    await window.agentController.saveSettings({
        ...settings,
        usageClaude: usageClaude.value,
        usageCursor: usageCursor.value,
    });
    // The bar refreshes its orbs; show what they found here too.
    window.dispatchEvent(new Event('agent-controller:usage-settings'));
    usageStatus.claude = usageClaude.value ? 'Checking…' : '';
    usageStatus.cursor = usageCursor.value ? 'Checking…' : '';
    const usage = await window.agentController.getUsageLimits();
    for (const entry of usage) {
        const on = entry.provider === 'claude' ? usageClaude.value : usageCursor.value;
        const text = !on
            ? ''
            : entry.error
                ? entry.error
                : `Working: ${entry.meters.map((meter) => `${meter.label} ${meter.usedPercent === null ? '?' : Math.round(meter.usedPercent)}% used`).join(', ')}`;
        usageStatus[entry.provider] = text;
    }
}

async function saveOpenAtLogin() {
    openAtLogin.value = await window.agentController.setOpenAtLogin(openAtLogin.value);
}

async function openLoginItems() {
    await window.agentController.openLoginItemsSettings();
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
.usage-detail {
    margin-top: -4px;
    margin-left: 26px;
}

.usage-status {
    display: block;
    margin-top: 4px;
    color: var(--ink);
}

.tabs {
    display: flex;
    gap: 9px;
}

.row {
    display: flex;
    align-items: center;
    gap: 9px;
}

.row.wrap {
    flex-wrap: wrap;
}

.row.end {
    align-items: flex-end;
}

.grow {
    flex: 1;
    min-width: 0;
}

.row h3,
.row h4 {
    margin: 0;
}

.card {
    display: flex;
    flex-direction: column;
    gap: 9px;
    padding: 9px 12px 12px;
    border: 3px dashed rgba(59, 36, 18, 0.35);
    background: rgba(255, 248, 225, 0.25);
}

.token {
    display: flex;
    align-items: center;
    gap: 9px;
}

.token-meta {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
}

.token-meta code {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 1.05rem;
}

.facts {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 3px 12px;
    margin: 0;
}

.facts dt {
    color: #7a5a36;
}

.facts dd {
    margin: 0;
    word-break: break-all;
}

.msg:empty {
    display: none;
}

.msg.ok {
    color: #3d6b2a;
}

.msg.error {
    color: #7d2a17;
}

.onboard {
    display: flex;
    flex-direction: column;
    gap: 9px;
    padding-left: 12px;
    border-left: 3px solid rgba(59, 36, 18, 0.35);
}

.device {
    display: flex;
    align-items: center;
    gap: 9px;
}
</style>
