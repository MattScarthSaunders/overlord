import { contextBridge, ipcRenderer } from 'electron';
import type { AgentControllerApi, AppSettings } from './Api.js';

const api: AgentControllerApi = {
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
    listWorkspaceThreads: (workspaceId) =>
        ipcRenderer.invoke('listWorkspaceThreads', workspaceId),
    openWorkspace: (workspacePath) => ipcRenderer.invoke('openWorkspace', workspacePath),
    openThread: (threadId, workspacePath) =>
        ipcRenderer.invoke('openThread', threadId, workspacePath),
    getSettings: () => ipcRenderer.invoke('getSettings'),
    saveSettings: (settings: AppSettings) => ipcRenderer.invoke('saveSettings', settings),
    listBrowsers: () => ipcRenderer.invoke('listBrowsers'),
    openBrowser: () => ipcRenderer.invoke('openBrowser'),
    listMcpTokens: () => ipcRenderer.invoke('listMcpTokens'),
    createMcpToken: (label) => ipcRenderer.invoke('createMcpToken', label),
    revokeMcpToken: (tokenId) => ipcRenderer.invoke('revokeMcpToken', tokenId),
};

contextBridge.exposeInMainWorld('agentController', api);
