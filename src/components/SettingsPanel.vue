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
            <button type="button" :class="{ 'is-primary': tab === 'audio' }" @click="tab = 'audio'">
                Audio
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
            <label class="toggle">
                <input v-model="codexEnabled" type="checkbox" />
                Show Codex threads (the ChatGPT app)
            </label>
            <label class="toggle">
                <input v-model="antigravityEnabled" type="checkbox" />
                Show Antigravity conversations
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
                Claude sessions are read from ~/.claude/projects (or CLAUDE_CONFIG_DIR),
                Codex threads from ~/.codex, and Antigravity's from ~/.gemini/antigravity
                (opening one needs the Antigravity app running).
                Save with the gold rune beside the scroll.
            </p>

            <label class="toggle">
                <input v-model="openAtLogin" type="checkbox" @change="saveOpenAtLogin" />
                Open Overlord at login
            </label>
            <div class="row">
                <button type="button" @click="openLoginItems">Open Login Items in System Settings</button>
            </div>

            <h3>Usage orbs</h3>
            <p class="hint">
                The orbs at either end of the bottom bar can show how much of a
                provider's limits you've used. Choose whose each one shows, or none
                for an empty orb.
            </p>
            <div class="row orb-slots">
                <label class="grow">
                    Left orb
                    <select v-model="orbLeft" @change="saveOrbs">
                        <option v-for="option in orbOptions" :key="option.value" :value="option.value">
                            {{ option.label }}
                        </option>
                    </select>
                </label>
                <label class="grow">
                    Right orb
                    <select v-model="orbRight" @change="saveOrbs">
                        <option v-for="option in orbOptions" :key="option.value" :value="option.value">
                            {{ option.label }}
                        </option>
                    </select>
                </label>
            </div>
            <p class="hint">
                Reading usage needs each tool's login, so each is off until you turn it
                on here. Claude's and Cursor's are kept in your macOS keychain: when you
                turn one on, macOS will ask you to allow it.
            </p>
            <label class="toggle">
                <input v-model="usageClaude" type="checkbox" @change="saveUsage" />
                Read Claude usage
            </label>
            <p class="hint usage-detail">
                Reads Claude Code's login from the keychain and sends it only to
                Anthropic (api.anthropic.com), the same as Claude Code's /usage.
                Needs Claude Code logged in with a Claude account.
                <span v-if="usageStatus.claude" class="usage-status">{{ usageStatus.claude }}</span>
            </p>
            <label class="toggle">
                <input v-model="usageCursor" type="checkbox" @change="saveUsage" />
                Read Cursor usage
            </label>
            <p class="hint usage-detail">
                Reads the Cursor CLI's login from the keychain and sends it only to
                Cursor (api2.cursor.sh). Needs <code>cursor-agent login</code>.
                <span v-if="usageStatus.cursor" class="usage-status">{{ usageStatus.cursor }}</span>
            </p>
            <label class="toggle">
                <input v-model="usageCodex" type="checkbox" @change="saveUsage" />
                Read Codex usage
            </label>
            <p class="hint usage-detail">
                Asks the Codex CLI (the one in the ChatGPT app) for your limits; it uses
                its own login, which the app never sees. Needs Codex logged in.
                <span v-if="usageStatus.codex" class="usage-status">{{ usageStatus.codex }}</span>
            </p>
            <label class="toggle">
                <input v-model="usageAntigravity" type="checkbox" @change="saveUsage" />
                Read Antigravity usage
            </label>
            <p class="hint usage-detail">
                Asks the Antigravity app, on this machine, for each model's quota. Only
                while Antigravity is open.
                <span v-if="usageStatus.antigravity" class="usage-status">{{ usageStatus.antigravity }}</span>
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

            <h3 ref="updatesEl">Updates</h3>
            <p v-if="update?.available" class="msg ok">
                Version {{ update.latest }} is out (you have {{ update.current }}).
            </p>
            <p v-else class="hint">
                You have version {{ update?.current ?? '…' }}.
                <template v-if="update?.checking">Looking for a newer one…</template>
                <template v-else-if="update?.error">{{ update.error }}</template>
                <template v-else-if="update?.checkedAt">It's the latest (looked {{ lastLooked }}).</template>
            </p>
            <p v-if="update?.installing" class="hint" role="status">{{ installProgress }}</p>
            <p v-else-if="update?.installError" class="msg error">
                The update didn't install: {{ update.installError }} Overlord is as it was;
                try again, or download it instead.
            </p>
            <div class="row">
                <button
                    v-if="update?.available && update.canInstall"
                    type="button"
                    class="is-primary"
                    :disabled="!!update.installing"
                    @click="installNow"
                >
                    Install {{ update.latest }} and restart
                </button>
                <button
                    v-if="update?.available && update.downloadUrl && (!update.canInstall || update.installError)"
                    type="button"
                    :class="{ 'is-primary': !update.canInstall }"
                    :disabled="!!update.installing"
                    @click="openLink(update.downloadUrl)"
                >
                    Download {{ update.latest }}
                </button>
                <button v-if="update?.available && update.releaseUrl" type="button" @click="openLink(update.releaseUrl)">
                    What's new
                </button>
                <button type="button" :disabled="update?.checking || !!update?.installing" @click="checkNow">Check now</button>
            </div>
            <p v-if="update?.available && update.canInstall && !update.installing" class="hint">
                Overlord downloads the update, checks it, swaps itself for it and restarts:
                no need to allow it in Privacy &amp; Security again. Open threads close and
                pick up again after. Your settings, goblins, XP and rewards stay as they are.
            </p>
            <p v-else-if="update?.available && !update.installing" class="hint">
                <template v-if="update.cantInstallReason">{{ update.cantInstallReason }}</template>
                Once it's downloaded, quit Overlord, open the .dmg, drag Overlord onto
                Applications and choose Replace, then open it again. Your settings, goblins,
                XP and rewards stay as they are.
            </p>
            <label class="toggle">
                <input v-model="checkUpdates" type="checkbox" @change="saveCheckUpdates" />
                Check for updates every few hours
            </label>

            <h3>First-run setup</h3>
            <p class="hint">
                The overlord's welcome: checks for Claude Code, the Cursor agent and an
                editor, and helps set up whatever's missing.
            </p>
            <div class="row">
                <button type="button" @click="emit('restartSetup')">Run setup again</button>
            </div>
        </template>

        <AudioTab v-else-if="tab === 'audio'" />

        <ConnectionsTab v-else />
    </ScrollPanel>
</template>

<script setup lang="ts">
import RuneButton from './scroll/RuneButton.vue';
import ScrollPanel from './scroll/ScrollPanel.vue';
import OverlordSetupForm from './overlord/OverlordSetupForm.vue';
import ConnectionsTab from './ConnectionsTab.vue';
import AudioTab from './AudioTab.vue';
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import type { AgentProvider, BrowserOption, McpAccessToken, UpdateStatus } from '../../electron/Api';
import { agentProviders, providerLabel } from '../../electron/adapters/types';

const props = defineProps<{
    /** Open scrolled to this section. */
    section?: 'updates' | null;
    /** Open on this tab (the overlord can ask for one). */
    initialTab?: 'app' | 'audio' | 'connections' | 'overlord';
}>();

const emit = defineEmits<{
    close: [];
    saved: [];
    restartSetup: [];
}>();

const updatesEl = ref<HTMLElement | null>(null);
const update = ref<UpdateStatus | null>(null);
const checkUpdates = ref(true);
let stopUpdates: (() => void) | null = null;
const lastLooked = computed(() => {
    const at = update.value?.checkedAt;
    if (!at) {
        return '';
    }
    const minutes = Math.round((Date.now() - at) / 60_000);
    return minutes < 1 ? 'just now' : minutes < 60 ? `${minutes} min ago` : `${Math.round(minutes / 60)} h ago`;
});

const installProgress = computed(() => {
    const installing = update.value?.installing;
    switch (installing?.phase) {
        case 'downloading':
            return installing.percent === null ? 'Downloading the update…' : `Downloading the update… ${installing.percent}%`;
        case 'checking':
            return 'Checking the download…';
        case 'installing':
            return 'Installing…';
        case 'restarting':
            return 'Restarting into the new version…';
        default:
            return '';
    }
});

async function installNow() {
    await window.overlordApp.installUpdate();
}

async function checkNow() {
    update.value = await window.overlordApp.checkForUpdates();
}

async function saveCheckUpdates() {
    await window.overlordApp.saveSettings({ checkUpdates: checkUpdates.value });
}

async function openLink(url: string) {
    await window.overlordApp.openExternal(url);
}

onBeforeUnmount(() => {
    stopUpdates?.();
    window.removeEventListener('overlord:settings-changed', onSettingsChanged);
});

const tab = ref<'app' | 'audio' | 'connections' | 'overlord'>(props.initialTab ?? 'app');
const cursorUserDir = ref('');
const cursorApiKey = ref('');
const claudeEnabled = ref(true);
const claudeConfigDir = ref('');
const preferredBrowser = ref('');
const codexEnabled = ref(true);
const antigravityEnabled = ref(true);
const usageClaude = ref(false);
const usageCursor = ref(false);
const usageCodex = ref(false);
const usageAntigravity = ref(false);
// What each provider's usage reads now, shown under its toggle.
const usageStatus = reactive<Record<AgentProvider, string>>({ claude: '', cursor: '', codex: '', antigravity: '' });
// Whose usage each orb shows ('' for none: an empty orb).
const orbLeft = ref<AgentProvider | ''>('claude');
const orbRight = ref<AgentProvider | ''>('cursor');
const orbOptions = [
    ...agentProviders.map((provider) => ({ value: provider, label: providerLabel[provider] })),
    { value: '', label: 'None (an empty orb)' },
];
const openAtLogin = ref(false);
const browsers = ref<BrowserOption[]>([]);
const tokenLabel = ref('');
const mcpTokens = ref<McpAccessToken[]>([]);
const copyNotice = ref('');

/** Fill the form from the saved settings (again, when the overlord changes them). */
async function loadForm() {
    const settings = await window.overlordApp.getSettings();
    cursorUserDir.value = settings.cursorUserDir ?? '';
    cursorApiKey.value = settings.cursorApiKey ?? '';
    claudeEnabled.value = settings.claudeEnabled !== false;
    claudeConfigDir.value = settings.claudeConfigDir ?? '';
    preferredBrowser.value = settings.preferredBrowser ?? '';
    codexEnabled.value = settings.codexEnabled !== false;
    antigravityEnabled.value = settings.antigravityEnabled !== false;
    usageClaude.value = settings.usageClaude === true;
    usageCursor.value = settings.usageCursor === true;
    usageCodex.value = settings.usageCodex === true;
    usageAntigravity.value = settings.usageAntigravity === true;
    orbLeft.value = settings.orbs?.left ?? '';
    orbRight.value = settings.orbs?.right ?? '';
    checkUpdates.value = settings.checkUpdates !== false;
    openAtLogin.value = await window.overlordApp.getOpenAtLogin();
}

function onSettingsChanged() {
    void loadForm();
}

// Asked for another tab or section while open (the overlord showing the way).
watch(() => [props.initialTab, props.section] as const, async ([nextTab, section]) => {
    tab.value = nextTab ?? 'app';
    if (section === 'updates') {
        await nextTick();
        updatesEl.value?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
});

onMounted(async () => {
    window.addEventListener('overlord:settings-changed', onSettingsChanged);
    await loadForm();
    stopUpdates = window.overlordApp.onUpdateStatus((status) => {
        update.value = status;
    });
    update.value = await window.overlordApp.updateStatus();
    if (props.section === 'updates') {
        await nextTick();
        updatesEl.value?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
    browsers.value = await window.overlordApp.listBrowsers();
    mcpTokens.value = await window.overlordApp.listMcpTokens();
});

async function save() {
    await window.overlordApp.saveSettings({
        cursorUserDir: cursorUserDir.value.trim() || null,
        cursorApiKey: cursorApiKey.value.trim() || null,
        claudeEnabled: claudeEnabled.value,
        claudeConfigDir: claudeConfigDir.value.trim() || null,
        codexEnabled: codexEnabled.value,
        antigravityEnabled: antigravityEnabled.value,
        preferredBrowser: preferredBrowser.value.trim() || null,
    });
    emit('saved');
    emit('close');
}

/** The orbs' choice takes effect at once: the bar shows it straight away. */
async function saveOrbs() {
    await window.overlordApp.saveSettings({
        orbs: { left: orbLeft.value || null, right: orbRight.value || null },
    });
    window.dispatchEvent(new Event('overlord:usage-settings'));
}

/** The usage toggles take effect at once (the user's explicit opt-in). */
async function saveUsage() {
    const on: Record<AgentProvider, boolean> = {
        claude: usageClaude.value,
        cursor: usageCursor.value,
        codex: usageCodex.value,
        antigravity: usageAntigravity.value,
    };
    await window.overlordApp.saveSettings({
        usageClaude: on.claude,
        usageCursor: on.cursor,
        usageCodex: on.codex,
        usageAntigravity: on.antigravity,
    });
    // The bar refreshes its orbs; show what they found here too.
    window.dispatchEvent(new Event('overlord:usage-settings'));
    for (const provider of agentProviders) {
        usageStatus[provider] = on[provider] ? 'Checking…' : '';
    }
    const usage = await window.overlordApp.getUsageLimits();
    for (const entry of usage) {
        usageStatus[entry.provider] = !on[entry.provider]
            ? ''
            : entry.error
                ? entry.error
                : `Working: ${entry.meters.map((meter) => `${meter.label} ${meter.usedPercent === null ? '?' : Math.round(meter.usedPercent)}% used`).join(', ')}`;
    }
}

async function saveOpenAtLogin() {
    openAtLogin.value = await window.overlordApp.setOpenAtLogin(openAtLogin.value);
}

async function openLoginItems() {
    await window.overlordApp.openLoginItemsSettings();
}

async function createToken() {
    const label = tokenLabel.value.trim();
    if (!label) {
        return;
    }
    const created = await window.overlordApp.createMcpToken(label);
    mcpTokens.value = [...mcpTokens.value, created];
    tokenLabel.value = '';
    await copyToken(created.token);
}

async function revokeToken(tokenId: string) {
    await window.overlordApp.revokeMcpToken(tokenId);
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
.orb-slots {
    align-items: flex-start;
}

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
