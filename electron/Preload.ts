import { contextBridge, ipcRenderer } from 'electron';
import type {
    AgentChange,
    OverlordAppApi,
    AppSettings,
    ConnectionsEvent,
    OverlordCommand,
    OverlordEvent,
    ProgressEvent,
    SlackWatchState,
    UpdateStatus,
    TerminalDataEvent,
    TerminalExitEvent,
} from './Api.js';

function subscribe<T>(channel: string, listener: (event: T) => void): () => void {
    const handler = (_event: Electron.IpcRendererEvent, payload: T) => {
        listener(payload);
    };
    ipcRenderer.on(channel, handler);
    return () => {
        ipcRenderer.removeListener(channel, handler);
    };
}

const api: OverlordAppApi = {
    slackState: () => ipcRenderer.invoke('slackState'),
    slackConfigure: (change) => ipcRenderer.invoke('slackConfigure', change),
    slackVerdict: (id, call) => ipcRenderer.invoke('slackVerdict', id, call),
    slackDealtWith: (id) => ipcRenderer.invoke('slackDealtWith', id),
    slackCheckLink: (link) => ipcRenderer.invoke('slackCheckLink', link),
    onSlackState: (listener) => subscribe<SlackWatchState>('slackState', listener),
    overlordGetConfig: () => ipcRenderer.invoke('overlordGetConfig'),
    overlordConfigure: (provider, model, access) => ipcRenderer.invoke('overlordConfigure', provider, model, access),
    overlordOpenHarness: () => ipcRenderer.invoke('overlordOpenHarness'),
    overlordHistory: () => ipcRenderer.invoke('overlordHistory'),
    overlordSend: (text) => ipcRenderer.invoke('overlordSend', text),
    overlordStop: () => ipcRenderer.invoke('overlordStop'),
    overlordReset: () => ipcRenderer.invoke('overlordReset'),
    overlordReportUi: (state) => ipcRenderer.invoke('overlordReportUi', state),
    onOverlordEvent: (listener) => subscribe<OverlordEvent>('overlordEvent', listener),
    onOverlordCommand: (listener) => subscribe<OverlordCommand>('overlordCommand', listener),
    startThread: (provider, directory, options) => ipcRenderer.invoke('startThread', provider, directory, options),
    addWorkspace: (directory) => ipcRenderer.invoke('addWorkspace', directory),
    chooseDirectory: () => ipcRenderer.invoke('chooseDirectory'),
    chooseSoundFile: () => ipcRenderer.invoke('chooseSoundFile'),
    readSoundFile: (id) => ipcRenderer.invoke('readSoundFile', id),
    terminalOpen: (threadId, workspacePath, cols, rows, force) =>
        ipcRenderer.invoke('terminalOpen', threadId, workspacePath, cols, rows, force),
    terminalWrite: (threadId, data) => ipcRenderer.invoke('terminalWrite', threadId, data),
    terminalResize: (threadId, cols, rows) =>
        ipcRenderer.invoke('terminalResize', threadId, cols, rows),
    terminalClose: (threadId) => ipcRenderer.invoke('terminalClose', threadId),
    continueThread: (threadId, workspacePath, title) =>
        ipcRenderer.invoke('continueThread', threadId, workspacePath, title),
    onTerminalData: (listener) => subscribe<TerminalDataEvent>('terminalData', listener),
    onTerminalExit: (listener) => subscribe<TerminalExitEvent>('terminalExit', listener),
    onAgentChange: (listener) => {
        const handler = (_event: Electron.IpcRendererEvent, change: AgentChange) => {
            listener(change);
        };
        ipcRenderer.on('agentChange', handler);
        return () => {
            ipcRenderer.removeListener('agentChange', handler);
        };
    },
    listWorkspaces: () => ipcRenderer.invoke('listWorkspaces'),
    listCatalogWorkspaces: () => ipcRenderer.invoke('listCatalogWorkspaces'),
    listThreads: (workspaceId) => ipcRenderer.invoke('listThreads', workspaceId),
    getThreadThought: (threadId, workspacePath) =>
        ipcRenderer.invoke('getThreadThought', threadId, workspacePath),
    getWorkspaceHoverSummary: (workspaceId, workspacePath, workspaceName) =>
        ipcRenderer.invoke(
            'getWorkspaceHoverSummary',
            workspaceId,
            workspacePath,
            workspaceName,
        ),
    getThreadFeed: (threadId, threadName) =>
        ipcRenderer.invoke('getThreadFeed', threadId, threadName),
    getPersonality: (workspaceId) => ipcRenderer.invoke('getPersonality', workspaceId),
    getPersonalities: (workspaceIds) =>
        ipcRenderer.invoke('getPersonalities', workspaceIds),
    regeneratePersonality: (workspaceId) =>
        ipcRenderer.invoke('regeneratePersonality', workspaceId),
    closeThread: (threadId) => ipcRenderer.invoke('closeThread', threadId),
    reopenThread: (threadId) => ipcRenderer.invoke('reopenThread', threadId),
    killThread: (workspaceId, threadId) => ipcRenderer.invoke('killThread', workspaceId, threadId),
    buryThread: (workspaceId, threadId) => ipcRenderer.invoke('buryThread', workspaceId, threadId),
    mutedThreads: () => ipcRenderer.invoke('mutedThreads'),
    setThreadMuted: (threadId, muted) => ipcRenderer.invoke('setThreadMuted', threadId, muted),
    listWorkspaceThreads: (workspaceId) =>
        ipcRenderer.invoke('listWorkspaceThreads', workspaceId),
    openWorkspace: (workspacePath) => ipcRenderer.invoke('openWorkspace', workspacePath),
    openThread: (threadId, workspacePath) =>
        ipcRenderer.invoke('openThread', threadId, workspacePath),
    getSettings: () => ipcRenderer.invoke('getSettings'),
    saveSettings: (settings: Partial<AppSettings>) => ipcRenderer.invoke('saveSettings', settings),
    listBrowsers: () => ipcRenderer.invoke('listBrowsers'),
    openBrowser: () => ipcRenderer.invoke('openBrowser'),
    listMcpTokens: () => ipcRenderer.invoke('listMcpTokens'),
    createMcpToken: (label) => ipcRenderer.invoke('createMcpToken', label),
    revokeMcpToken: (tokenId) => ipcRenderer.invoke('revokeMcpToken', tokenId),
    openExternal: (url) => ipcRenderer.invoke('openExternal', url),
    getOpenAtLogin: () => ipcRenderer.invoke('getOpenAtLogin'),
    getUsageLimits: () => ipcRenderer.invoke('getUsageLimits'),
    progressStatus: () => ipcRenderer.invoke('progressStatus'),
    progressTaskFinished: () => ipcRenderer.invoke('progressTaskFinished'),
    progressClaim: (id: string) => ipcRenderer.invoke('progressClaim', id),
    progressSetEnabled: (id: string, enabled: boolean) => ipcRenderer.invoke('progressSetEnabled', id, enabled),
    hallOfFame: () => ipcRenderer.invoke('hallOfFame'),
    devConfig: () => ipcRenderer.invoke('devConfig'),
    onProgressEvent: (listener) => subscribe<ProgressEvent>('progressEvent', listener),
    updateStatus: () => ipcRenderer.invoke('updateStatus'),
    checkForUpdates: () => ipcRenderer.invoke('checkForUpdates'),
    installUpdate: () => ipcRenderer.invoke('installUpdate'),
    onUpdateStatus: (listener) => subscribe<UpdateStatus>('updateStatus', listener),
    setOpenAtLogin: (enabled) => ipcRenderer.invoke('setOpenAtLogin', enabled),
    openLoginItemsSettings: () => ipcRenderer.invoke('openLoginItemsSettings'),
    connectionsStatus: () => ipcRenderer.invoke('connectionsStatus'),
    connectionsSetEnabled: (enabled) => ipcRenderer.invoke('connectionsSetEnabled', enabled),
    connectionsSetVoiceKey: (key) => ipcRenderer.invoke('connectionsSetVoiceKey', key),
    connectionsConfigure: (settings) => ipcRenderer.invoke('connectionsConfigure', settings),
    connectionsApprove: (requestId) => ipcRenderer.invoke('connectionsApprove', requestId),
    connectionsDeny: (requestId) => ipcRenderer.invoke('connectionsDeny', requestId),
    connectionsCreateKey: (name) => ipcRenderer.invoke('connectionsCreateKey', name),
    connectionsRemoveDevice: (deviceId) => ipcRenderer.invoke('connectionsRemoveDevice', deviceId),
    onConnectionsEvent: (listener) => subscribe<ConnectionsEvent>('connectionsEvent', listener),
    onboardingPending: () => ipcRenderer.invoke('onboardingPending'),
    checkSetup: () => ipcRenderer.invoke('checkSetup'),
    runSetupAction: (action) => ipcRenderer.invoke('runSetupAction', action),
    finishOnboarding: () => ipcRenderer.invoke('finishOnboarding'),
    restartOnboarding: () => ipcRenderer.invoke('restartOnboarding'),
};

contextBridge.exposeInMainWorld('overlordApp', api);
