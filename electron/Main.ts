// First: which set of app data this run uses (normal, or fresh for first-run testing).
import { appHome, profile } from './Profile.js';
// Then, in the built app only: one copy at a time, and the user's PATH.
import './Packaged.js';
import { app, BrowserWindow, dialog, ipcMain, Notification, screen, shell, type OpenDialogOptions } from 'electron';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { readFile } from 'node:fs/promises';
import { audioFileExtensions, isCustomSoundId } from './audio.js';
import { fileURLToPath } from 'node:url';
import type {
    AgentProvider,
    AppSettings,
    OverlordCommand,
    OverlordAccess,
    OverlordProvider,
    OverlordUiState,
    SetupAction,
    SlackWatchSettings,
    ConnectionsSettings,
    StartThreadOptions,
    StartThreadResult,
    TerminalOpenResult,
} from './Api.js';
import { ControllerService } from './ControllerService.js';
import { LiveWatcher } from './LiveWatcher.js';
import { McpHttpServer } from './mcp/McpHttpServer.js';
import { OverlordAgent } from './overlord/OverlordAgent.js';
import { OverlordHarness } from './overlord/OverlordHarness.js';
import { OverlordTools, overlordToolDefs } from './overlord/OverlordTools.js';
import { checkSetup, onboardingVersion, runSetupAction } from './Onboarding.js';
import { ConnectionServer } from './connections/ConnectionServer.js';
import { OverlordBridge } from './connections/OverlordBridge.js';
import { TerminalManager } from './TerminalManager.js';
import { SlackWatch } from './slack/SlackWatch.js';
import { usageLimits } from './usage/UsageLimits.js';
import { Progress } from './progress/Progress.js';
import { devConfig } from './DevConfig.js';
import { HallOfFame } from './progress/HallOfFame.js';
import { speechBetween } from './progress/Unlocks.js';
import { UpdateCheck } from './update/UpdateCheck.js';
import { cleanUpAfterUpdate, runningBundle } from './update/SelfUpdate.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mcpPort = Number(process.env.OVERLORD_MCP_PORT ?? 7810);
const bootstrapToken = process.env.OVERLORD_MCP_TOKEN?.trim() || null;
const service = new ControllerService(undefined, bootstrapToken);
const mcpServer = new McpHttpServer(service, { port: mcpPort });
let mainWindow: BrowserWindow | null = null;
// Re-check watch roots this often so folders created after launch (first
// Claude session, Cursor installed later) still get picked up.
const watchResyncMs = 30 * 1000;
const liveWatcher = new LiveWatcher((change) => {
    mainWindow?.webContents.send('agentChange', change);
});
let watchResyncTimer: ReturnType<typeof setInterval> | null = null;
const terminals = new TerminalManager(
    (event) => mainWindow?.webContents.send('terminalData', event),
    (event) => mainWindow?.webContents.send('terminalExit', event),
);

// The overlord: an agent that drives this app through its own MCP tools.
const overlordHarness = new OverlordHarness(`http://127.0.0.1:${mcpPort}/overlord`);
service.hideFolder(overlordHarness.dir);
const overlord = new OverlordAgent(
    overlordHarness,
    (event) => {
        mainWindow?.webContents.send('overlordEvent', event);
        bridge.onOverlordEvent(event);
    },
    (): Record<string, string> => {
        const claudeConfigDir = service.getSettings().claudeConfigDir;
        return claudeConfigDir ? { CLAUDE_CONFIG_DIR: claudeConfigDir } : {};
    },
);
// The connection server: devices outside the app (a phone, a desk gadget, a
// script…) talking to the overlord.
const bridge = new OverlordBridge(overlord);
const connections = new ConnectionServer(
    service.connectionsStore(),
    bridge,
    (event) => mainWindow?.webContents.send('connectionsEvent', event),
    appHome,
);
// The XP bar: tokens burned, as levels.
const hallOfFame = new HallOfFame(
    path.join(appHome, 'hall-of-fame.json'),
    () => {
        const settings = service.getSettings();
        return settings.claudeEnabled
            ? path.join(settings.claudeConfigDir || path.join(os.homedir(), '.claude'), 'projects')
            : null;
    },
    () => [overlordHarness.dir],
);
const progress = new Progress(
    appHome,
    () => service.getSettings(),
    (event) => {
        mainWindow?.webContents.send('progressEvent', event);
        // Some levels bring the overlord down to say something; the window
        // opens his panel on the same event, so give him time to get there.
        const speech = event.type === 'level-up' ? speechBetween(event.from, event.level) : null;
        if (speech && overlordHarness.config().configured) {
            setTimeout(() => overlord.announce(speech), 1800);
        }
    },
    devConfig.level ?? null,
);
// Newer releases: looked for now and then in the built app, or from Settings.
const updateCheck = new UpdateCheck(
    app.getVersion(),
    () => app.isPackaged && service.getSettings().checkUpdates !== false,
    (status) => mainWindow?.webContents.send('updateStatus', status),
    process.arch,
    devConfig.updateAvailable === true,
    {
        bundle: app.isPackaged ? runningBundle(process.execPath) : null,
        bundleId: 'io.overlord.app',
        restart: () => {
            app.relaunch();
            app.quit();
        },
    },
);
let overlordUi: OverlordUiState = {
    view: 'workspaces',
    workspaceId: null,
    workspaceName: null,
    workspacePath: null,
    threadId: null,
    settingsOpen: false,
    overlordOpen: false,
};
const overlordTools = new OverlordTools({
    service,
    terminals,
    command: (command: OverlordCommand) => {
        if (command.type === 'settingsChanged') {
            syncLiveWatcher();
        }
        mainWindow?.webContents.send('overlordCommand', command);
    },
    ui: () => overlordUi,
    note: (text) => overlord.noteAction(text),
    openAtLogin: { get: getOpenAtLogin, set: setOpenAtLogin },
    checkForUpdates: () => updateCheck.check(),
});
mcpServer.addRoute('/overlord', {
    token: () => overlordHarness.token(),
    tools: overlordToolDefs,
    call: (name, args) => overlordTools.call(name, args),
});

// Slack messages meant for the user, sorted into cases (docs/slack-watch.md).
const slackDir = path.join(appHome, 'slack');
service.hideFolder(slackDir);
const slackWatch = new SlackWatch({
    dir: slackDir,
    url: `http://127.0.0.1:${mcpPort}/slack-watch`,
    workspaces: () => service.gitWorkspaces(),
    env: (): Record<string, string> => {
        const claudeConfigDir = service.getSettings().claudeConfigDir;
        return claudeConfigDir ? { CLAUDE_CONFIG_DIR: claudeConfigDir } : {};
    },
    emit: (state) => mainWindow?.webContents.send('slackState', state),
    alert: () => {
        const notice = new Notification({
            title: 'A key may have been shared in Slack',
            body: 'It got past the filter and reached the triage model. It\'s been wiped here: see the raven\'s panel, and change the key.',
        });
        notice.on('click', () => {
            mainWindow?.show();
            mainWindow?.focus();
        });
        notice.show();
    },
});
mcpServer.addRoute('/slack-watch', slackWatch.route());

function registerSlackIpc() {
    ipcMain.handle('slackState', () => slackWatch.state());
    ipcMain.handle('slackConfigure', (_event, change: Partial<SlackWatchSettings>) => slackWatch.configure(change ?? {}));
    ipcMain.handle('slackVerdict', (_event, id: string, call: unknown) => (
        slackWatch.setVerdict(String(id ?? ''), call === 'right' || call === 'wrong' ? call : null)
    ));
    ipcMain.handle('slackDealtWith', (_event, id: string) => slackWatch.dealtWith(String(id ?? '')));
    ipcMain.handle('slackCheckLink', (_event, link: string) => slackWatch.checkLink(String(link ?? '')));
}

function registerOverlordIpc() {
    ipcMain.handle('overlordGetConfig', () => overlordHarness.config());
    ipcMain.handle('overlordConfigure', (_event, provider: OverlordProvider, model: string, access: OverlordAccess) => {
        if (provider !== 'claude' && provider !== 'cursor') {
            throw new Error('Choose Claude or Cursor.');
        }
        return overlordHarness.configure(provider, model ?? '', access === 'app' ? 'app' : 'full');
    });
    ipcMain.handle('overlordOpenHarness', async () => {
        overlordHarness.install();
        await service.openWorkspace(overlordHarness.dir);
    });
    ipcMain.handle('overlordHistory', () => overlord.history());
    // Resolves when the turn ends; the window follows along through events.
    ipcMain.handle('overlordSend', (_event, text: string) => overlord.send(String(text ?? '')));
    ipcMain.handle('overlordStop', () => overlord.stop());
    ipcMain.handle('overlordReset', () => overlord.reset());
    ipcMain.handle('overlordReportUi', (_event, state: OverlordUiState) => {
        overlordUi = state;
    });
}

function syncLiveWatcher() {
    liveWatcher.sync(service.watchTargets());
}

// The layout's height: the scene (760) and the bar under it. Width is free.
const designHeight = 760 + 84;
// Narrowest the layout can be (its own px) before the bar's orbs and buttons meet.
const designMinWidth = 900;
// Smallest window (in screen px) the layout still makes sense at.
const minWindowWidth = 800;
const minWindowHeight = 480;

type WindowState = {
    bounds: { x: number; y: number; width: number; height: number };
    fullScreen: boolean;
};

function windowStatePath() {
    return path.join(app.getPath('userData'), 'window-state.json');
}

/** Where the window was last time, if that's still on a screen. */
function savedWindowState(): WindowState | null {
    try {
        const state = JSON.parse(readFileSync(windowStatePath(), 'utf8')) as WindowState;
        const { bounds } = state;
        const onScreen = screen.getAllDisplays().some(({ workArea }) => (
            bounds.x < workArea.x + workArea.width
            && bounds.x + bounds.width > workArea.x
            && bounds.y < workArea.y + workArea.height
            && bounds.y + bounds.height > workArea.y
        ));
        return onScreen && bounds.width >= minWindowWidth && bounds.height >= minWindowHeight ? state : null;
    } catch {
        return null;
    }
}

function saveWindowState() {
    if (!mainWindow) {
        return;
    }
    const state: WindowState = {
        // The windowed size, even while full screen.
        bounds: mainWindow.getNormalBounds(),
        fullScreen: mainWindow.isFullScreen(),
    };
    try {
        writeFileSync(windowStatePath(), JSON.stringify(state));
    } catch {
        // Not remembered; it'll fill the screen next time.
    }
}

/**
 * Scale the whole layout to the window's height, so any size (or full
 * screen) shows the same layout, just bigger or smaller; the width is free.
 * A window too narrow for that zooms to its width instead, and the layout
 * sits in the middle of it (see .app-frame).
 */
function fitZoom() {
    if (!mainWindow) {
        return;
    }
    const [width, height] = mainWindow.getContentSize();
    if (width > 0 && height > 0) {
        const zoom = Math.min(height / designHeight, width / designMinWidth);
        mainWindow.webContents.setZoomFactor(Math.max(0.3, zoom));
    }
}

function createWindow() {
    // Last time's place, or the whole of the main screen.
    const saved = savedWindowState();
    const bounds = saved?.bounds ?? screen.getPrimaryDisplay().workArea;
    mainWindow = new BrowserWindow({
        ...bounds,
        minWidth: minWindowWidth,
        minHeight: minWindowHeight,
        resizable: true,
        maximizable: true,
        fullscreenable: true,
        title: profile === 'normal' ? 'Overlord' : `Overlord (${profile})`,
        // Black, like the loading screen the page opens on.
        backgroundColor: '#000000',
        // Shown once the page has painted (the loading screen), so it never opens blank.
        show: false,
        webPreferences: {
            preload: path.join(__dirname, 'Preload.mjs'),
            contextIsolation: true,
            nodeIntegration: false,
        },
    });
    if (profile !== 'normal') {
        // Keep "(fresh)" or "(dev)" in the title (the page would set its own).
        mainWindow.on('page-title-updated', (event) => event.preventDefault());
    }
    const reveal = () => {
        if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
            mainWindow.show();
            if (saved?.fullScreen) {
                mainWindow.setFullScreen(true);
            }
        }
    };
    mainWindow.once('ready-to-show', reveal);
    // If the page is slow to paint (or fails), show the window anyway.
    setTimeout(reveal, 3000);
    // Zoom applies per page load, and follows every resize (full screen too).
    mainWindow.webContents.on('did-finish-load', fitZoom);
    mainWindow.on('resize', fitZoom);
    mainWindow.on('enter-full-screen', fitZoom);
    mainWindow.on('leave-full-screen', fitZoom);
    mainWindow.on('close', saveWindowState);
    if (process.env.VITE_DEV_SERVER_URL) {
        mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
    } else {
        mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
    }
    // Links never navigate or open windows in the app: web links go to the
    // user's browser instead.
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
        void openLink(url);
        return { action: 'deny' };
    });
    mainWindow.webContents.on('will-navigate', (event, url) => {
        const current = mainWindow?.webContents.getURL();
        if (current && new URL(url).origin !== new URL(current).origin) {
            event.preventDefault();
            void openLink(url);
        }
    });
    mainWindow.on('closed', () => {
        mainWindow = null;
    });
}

/** Open a link in the user's default app, but only web and mail links. */
async function openLink(url: string) {
    let parsed: URL;
    try {
        parsed = new URL(url);
    } catch {
        return;
    }
    if (['http:', 'https:', 'mailto:'].includes(parsed.protocol)) {
        await shell.openExternal(parsed.toString());
    }
}

function registerTerminalIpc() {
    ipcMain.handle(
        'terminalOpen',
        async (
            _event,
            threadId: string,
            workspacePath: string,
            cols: number,
            rows: number,
            force: boolean,
        ): Promise<TerminalOpenResult> => {
            const attaching = terminals.isRunning(threadId);
            if (!attaching) {
                const continued = service.continuationOf(threadId);
                if (continued) {
                    return { status: 'continued', threadId: continued };
                }
                if (service.resumePlan(threadId) === 'continue') {
                    return { status: 'needs-continue' };
                }
            }
            if (!attaching && !force
                && await service.isThreadLiveElsewhere(threadId, terminals.ownPids())) {
                return { status: 'live-elsewhere' };
            }
            return terminals.open(
                threadId,
                () => service.terminalLaunch(threadId, workspacePath),
                cols,
                rows,
            );
        },
    );
    ipcMain.handle(
        'startThread',
        async (_event, provider: AgentProvider, directory: string, options?: StartThreadOptions): Promise<StartThreadResult> => {
            const { launch, ...result } = await service.startThread(provider, directory, null, options);
            // Start the agent now; the panel attaches (and resizes it) when it opens.
            terminals.open(result.threadId, () => launch, 100, 30);
            return result;
        },
    );
    ipcMain.handle('addWorkspace', (_event, directory: string) => service.addWorkspace(directory));
    ipcMain.handle('chooseDirectory', async () => {
        const options: OpenDialogOptions = {
            title: 'Choose a folder for the workspace',
            buttonLabel: 'Use this folder',
            properties: ['openDirectory', 'createDirectory', 'promptToCreate'],
        };
        const picked = mainWindow
            ? await dialog.showOpenDialog(mainWindow, options)
            : await dialog.showOpenDialog(options);
        return picked.canceled ? null : (picked.filePaths[0] ?? null);
    });
    ipcMain.handle('chooseSoundFile', async () => {
        const options: OpenDialogOptions = {
            title: 'Choose a sound file',
            buttonLabel: 'Use this sound',
            properties: ['openFile'],
            filters: [{ name: 'Audio', extensions: audioFileExtensions }],
        };
        const picked = mainWindow
            ? await dialog.showOpenDialog(mainWindow, options)
            : await dialog.showOpenDialog(options);
        return picked.canceled ? null : (picked.filePaths[0] ?? null);
    });
    // Only ever a file chosen in Settings: the page names the sound, not a path.
    ipcMain.handle('readSoundFile', async (_event, id: unknown) => {
        if (!isCustomSoundId(id)) {
            return null;
        }
        const file = service.getSettings().audio.customFiles[id];
        if (!file) {
            return null;
        }
        try {
            const bytes = await readFile(file);
            return bytes.byteLength > 64 * 1024 * 1024 ? null : new Uint8Array(bytes);
        } catch {
            return null;
        }
    });
    ipcMain.handle(
        'continueThread',
        async (_event, threadId: string, workspacePath: string, title: string) => {
            const { threadId: newThreadId, launch } = await service.continueThread(
                threadId,
                workspacePath,
                title,
            );
            terminals.open(newThreadId, () => launch, 100, 30);
            return { threadId: newThreadId };
        },
    );
    ipcMain.handle('terminalWrite', (_event, threadId: string, data: string) => {
        terminals.write(threadId, data);
    });
    ipcMain.handle('terminalResize', (_event, threadId: string, cols: number, rows: number) => {
        terminals.resize(threadId, cols, rows);
    });
    ipcMain.handle('terminalClose', (_event, threadId: string) => {
        terminals.close(threadId);
    });
}

function registerIpc() {
    registerTerminalIpc();
    ipcMain.handle('listWorkspaces', () => service.listWorkspaces());
    ipcMain.handle('listCatalogWorkspaces', () => service.listCatalogWorkspaces());
    ipcMain.handle('listThreads', (_event, workspaceId: string) => {
        return service.listThreads(workspaceId);
    });
    ipcMain.handle(
        'getThreadThought',
        (_event, threadId: string, workspacePath: string) => {
            return service.getThreadThought(threadId, workspacePath);
        },
    );
    ipcMain.handle(
        'getWorkspaceHoverSummary',
        (
            _event,
            workspaceId: string,
            workspacePath: string,
            workspaceName: string,
        ) => {
            return service.getWorkspaceHoverSummary(
                workspaceId,
                workspacePath,
                workspaceName,
            );
        },
    );
    ipcMain.handle(
        'getThreadFeed',
        (_event, threadId: string, threadName: string) => {
            return service.getThreadFeed(threadId, threadName);
        },
    );
    ipcMain.handle('getPersonality', (_event, workspaceId: string) => {
        return service.getPersonality(workspaceId);
    });
    ipcMain.handle('getPersonalities', (_event, workspaceIds: string[]) => {
        return service.getPersonalities(workspaceIds);
    });
    ipcMain.handle('regeneratePersonality', (_event, workspaceId: string) => {
        return service.regeneratePersonality(workspaceId);
    });
    ipcMain.handle('closeThread', (_event, threadId: string) => {
        service.closeThread(threadId);
    });
    ipcMain.handle('mutedThreads', () => service.mutedThreads());
    ipcMain.handle('setThreadMuted', (_event, threadId: string, muted: boolean) => {
        service.setThreadMuted(String(threadId ?? ''), muted === true);
    });
    ipcMain.handle('reopenThread', (_event, threadId: string) => {
        service.reopenThread(threadId);
    });
    ipcMain.handle('killThread', (_event, workspaceId: string, threadId: string) => {
        return service.killThread(String(workspaceId ?? ''), String(threadId ?? ''));
    });
    ipcMain.handle('buryThread', async (_event, workspaceId: string, threadId: string) => {
        const id = String(threadId ?? '');
        const result = await service.buryThread(String(workspaceId ?? ''), id, (filePath) => shell.trashItem(filePath));
        if (result.buried) {
            // A terminal left open on it has nothing to resume now.
            terminals.close(id);
        }
        return result;
    });
    ipcMain.handle('listWorkspaceThreads', (_event, workspaceId: string) => {
        return service.listWorkspaceThreads(workspaceId);
    });
    ipcMain.handle('openWorkspace', (_event, workspacePath: string) => {
        return service.openWorkspace(workspacePath);
    });
    ipcMain.handle(
        'openThread',
        (_event, threadId: string, workspacePath: string) => {
            return service.openThread(threadId, workspacePath);
        },
    );
    ipcMain.handle('getSettings', () => service.getSettings());
    ipcMain.handle('saveSettings', (_event, settings: Partial<AppSettings>) => {
        const saved = service.saveSettings(settings);
        syncLiveWatcher();
        progress.refresh();
        return saved;
    });
    ipcMain.handle('listBrowsers', () => service.listBrowsers());
    ipcMain.handle('openBrowser', () => service.openBrowser());
    ipcMain.handle('listMcpTokens', () => service.listMcpTokens());
    ipcMain.handle('createMcpToken', (_event, label: string) => {
        return service.createMcpToken(label);
    });
    ipcMain.handle('revokeMcpToken', (_event, tokenId: string) => {
        service.revokeMcpToken(tokenId);
    });
    ipcMain.handle('openExternal', async (_event, url: string) => {
        await openLink(url);
    });
    ipcMain.handle('getUsageLimits', () => usageLimits(service.getSettings()));
    ipcMain.handle('progressStatus', () => progress.status());
    ipcMain.handle('progressTaskFinished', () => progress.taskFinished());
    ipcMain.handle('progressClaim', (_event, id: string) => progress.claim(String(id ?? '')));
    ipcMain.handle('progressSetEnabled', (_event, id: string, enabled: boolean) => progress.setEnabled(String(id ?? ''), enabled === true));
    ipcMain.handle('hallOfFame', () => hallOfFame.get());
    ipcMain.handle('updateStatus', () => updateCheck.get());
    ipcMain.handle('checkForUpdates', () => updateCheck.check());
    ipcMain.handle('installUpdate', () => updateCheck.install());
    ipcMain.handle('devConfig', () => devConfig);
    ipcMain.handle('getOpenAtLogin', () => getOpenAtLogin());
    ipcMain.handle('setOpenAtLogin', (_event, enabled: boolean) => setOpenAtLogin(enabled === true));
    ipcMain.handle('openLoginItemsSettings', async () => {
        await shell.openExternal(
            'x-apple.systempreferences:com.apple.LoginItems-Settings.extension?UserItems',
        );
    });
    ipcMain.handle('connectionsStatus', () => connections.status());
    ipcMain.handle('connectionsSetEnabled', async (_event, enabled: boolean) => {
        service.connectionsStore().updateConnections((stored) => {
            stored.enabled = enabled;
        });
        if (enabled) {
            // The status carries the reason if it couldn't start.
            await connections.start().catch(() => undefined);
        } else {
            await connections.stop();
        }
        return connections.status();
    });
    ipcMain.handle('connectionsSetVoiceKey', (_event, key: string | null) => {
        service.connectionsStore().updateConnections((stored) => {
            stored.voiceApiKey = key?.trim() || null;
        });
        return connections.status();
    });
    ipcMain.handle('connectionsConfigure', async (_event, settings: Partial<ConnectionsSettings>) => {
        await connections.configure(settings);
        return connections.status();
    });
    ipcMain.handle('connectionsApprove', (_event, requestId: string) => connections.approve(requestId));
    ipcMain.handle('connectionsDeny', (_event, requestId: string) => connections.deny(requestId));
    ipcMain.handle('connectionsCreateKey', (_event, name: string) => connections.createKey(name));
    ipcMain.handle('connectionsRemoveDevice', (_event, deviceId: string) => connections.removeDevice(deviceId));
    ipcMain.handle('onboardingPending', () => (service.onboardingVersion() ?? 0) < onboardingVersion);
    ipcMain.handle('checkSetup', () => checkSetup(
        async () => (await service.listCatalogWorkspaces()).length,
    ));
    ipcMain.handle('runSetupAction', (_event, action: SetupAction) => runSetupAction(action, openLink));
    ipcMain.handle('finishOnboarding', () => service.setOnboardingVersion(onboardingVersion));
    ipcMain.handle('restartOnboarding', () => service.setOnboardingVersion(null));
}

app.whenReady().then(async () => {
    // What an update left beside the app: the copy it replaced.
    if (app.isPackaged) {
        void cleanUpAfterUpdate(runningBundle(process.execPath));
    }
    registerIpc();
    registerOverlordIpc();
    registerSlackIpc();
    if (overlordHarness.config().configured) {
        // Refresh the wiring (the port or token may have changed).
        overlordHarness.install();
    }
    // The window first: its loading screen covers the rest of start-up.
    createWindow();
    syncLiveWatcher();
    watchResyncTimer = setInterval(syncLiveWatcher, watchResyncMs);
    await mcpServer.start();
    slackWatch.start();
    progress.start();
    updateCheck.start();
    if (service.connectionsStore().connections().enabled) {
        await connections.start().catch((caught: unknown) => {
            console.warn('[connections] start on launch failed:', caught instanceof Error ? caught.message : caught);
        });
    }
    // A screen rearranged or rescaled: refit the zoom.
    screen.on('display-metrics-changed', fitZoom);
    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});

// The built app launched again (see Packaged.ts): show the one that's running.
app.on('second-instance', () => {
    if (!mainWindow) {
        createWindow();
        return;
    }
    if (mainWindow.isMinimized()) {
        mainWindow.restore();
    }
    mainWindow.show();
    mainWindow.focus();
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

app.on('before-quit', () => {
    if (watchResyncTimer) {
        clearInterval(watchResyncTimer);
    }
    liveWatcher.stop();
    terminals.closeAll();
    service.stopCursorWorkers();
    overlord.stop();
    slackWatch.stop();
    progress.stop();
    updateCheck.stop();
    void mcpServer.stop();
    void connections.stop();
});

function getOpenAtLogin(): boolean {
    return app.getLoginItemSettings().openAtLogin;
}

function setOpenAtLogin(enabled: boolean): boolean {
    app.setLoginItemSettings({ openAtLogin: enabled, openAsHidden: false });
    return getOpenAtLogin();
}
