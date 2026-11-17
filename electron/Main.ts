import { app, BrowserWindow, ipcMain, shell } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AppSettings } from './Api.js';
import { CursorAdapter } from './adapters/CursorAdapter.js';
import { nameFromSeed } from './personality/names.js';
import { PersonalityStore } from './personality/PersonalityStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const store = new PersonalityStore();
const cursorAdapter = new CursorAdapter(store.getSettings().cursorUserDir);
let mainWindow: BrowserWindow | null = null;

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1100,
        height: 760,
        resizable: false,
        maximizable: false,
        fullscreenable: false,
        title: 'Agent Controller',
        backgroundColor: '#050806',
        webPreferences: {
            preload: path.join(__dirname, 'Preload.mjs'),
            contextIsolation: true,
            nodeIntegration: false,
        },
    });
    if (process.env.VITE_DEV_SERVER_URL) {
        mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
    } else {
        mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
    }
    mainWindow.on('closed', () => {
        mainWindow = null;
    });
}

function registerIpc() {
    ipcMain.handle('listWorkspaces', async () => {
        cursorAdapter.setUserDir(store.getSettings().cursorUserDir);
        const workspaces = await cursorAdapter.listWorkspaces();
        const enriched = [];
        for (const workspace of workspaces) {
            const threads = await cursorAdapter.listThreads(workspace.id);
            const counts = {
                active: 0,
                thinking: 0,
                idle: 0,
                sleeping: 0,
                dead: 0,
            };
            for (const thread of threads) {
                if (store.isThreadClosed(thread.id)) {
                    continue;
                }
                counts[thread.activity] += 1;
            }
            enriched.push({
                ...workspace,
                threadCounts: counts,
            });
        }
        return enriched;
    });
    ipcMain.handle('listCatalogWorkspaces', async () => {
        cursorAdapter.setUserDir(store.getSettings().cursorUserDir);
        return cursorAdapter.listCatalogWorkspaces();
    });
    ipcMain.handle('listThreads', async (_event, workspaceId: string) => {
        cursorAdapter.setUserDir(store.getSettings().cursorUserDir);
        const threads = await cursorAdapter.listThreads(workspaceId);
        return threads.filter((thread) => !store.isThreadClosed(thread.id));
    });
    ipcMain.handle(
        'getThreadThought',
        async (_event, threadId: string, workspacePath: string) => {
            cursorAdapter.setUserDir(store.getSettings().cursorUserDir);
            return cursorAdapter.getThreadThought(threadId, workspacePath);
        },
    );
    ipcMain.handle(
        'getWorkspaceHoverSummary',
        async (
            _event,
            workspaceId: string,
            workspacePath: string,
            workspaceName: string,
        ) => {
            cursorAdapter.setUserDir(store.getSettings().cursorUserDir);
            const personality = store.getPersonality(workspaceId);
            const hobby = personality.traits[2] ?? personality.traits.at(-1) ?? '';
            const threads = await cursorAdapter.listThreads(workspaceId);
            const lines = [];
            for (const thread of threads) {
                if (store.isThreadClosed(thread.id)) {
                    continue;
                }
                if (thread.activity !== 'active' && thread.activity !== 'idle') {
                    continue;
                }
                const lastMessage = await cursorAdapter.getThreadThought(
                    thread.id,
                    workspacePath,
                );
                lines.push({
                    id: thread.id,
                    name: nameFromSeed(thread.id),
                    activity: thread.activity,
                    lastMessage,
                });
            }
            return {
                name: personality.name,
                hobby,
                workspaceName,
                workspacePath,
                threads: lines,
            };
        },
    );
    ipcMain.handle(
        'getThreadFeed',
        async (_event, threadId: string, threadName: string) => {
            cursorAdapter.setUserDir(store.getSettings().cursorUserDir);
            return cursorAdapter.getThreadFeed(threadId, threadName);
        },
    );
    ipcMain.handle('getPersonality', async (_event, workspaceId: string) => {
        return store.getPersonality(workspaceId);
    });
    ipcMain.handle('getPersonalities', async (_event, workspaceIds: string[]) => {
        return store.getPersonalities(workspaceIds);
    });
    ipcMain.handle('regeneratePersonality', async (_event, workspaceId: string) => {
        return store.regeneratePersonality(workspaceId);
    });
    ipcMain.handle('closeThread', async (_event, threadId: string) => {
        store.closeThread(threadId);
    });
    ipcMain.handle('reopenThread', async (_event, threadId: string) => {
        store.reopenThread(threadId);
    });
    ipcMain.handle('listWorkspaceThreads', async (_event, workspaceId: string) => {
        cursorAdapter.setUserDir(store.getSettings().cursorUserDir);
        const threads = await cursorAdapter.listThreads(workspaceId);
        return threads.map((thread) => ({
            ...thread,
            present: !store.isThreadClosed(thread.id),
        }));
    });
    ipcMain.handle('openWorkspace', async (_event, workspacePath: string) => {
        await cursorAdapter.openWorkspace(workspacePath);
    });
    ipcMain.handle('openThread', async (_event, threadId: string, workspacePath: string) => {
        await cursorAdapter.openThread(threadId, workspacePath);
    });
    ipcMain.handle('getSettings', async () => {
        return store.getSettings();
    });
    ipcMain.handle('saveSettings', async (_event, settings: AppSettings) => {
        const saved = store.saveSettings(settings);
        cursorAdapter.setUserDir(saved.cursorUserDir);
        return saved;
    });
    ipcMain.handle('openExternal', async (_event, url: string) => {
        await shell.openExternal(url);
    });
}

app.whenReady().then(() => {
    registerIpc();
    createWindow();
    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});
