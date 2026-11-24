import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AppSettings } from './Api.js';
import { ControllerService } from './ControllerService.js';
import { HandServer } from './HandServer.js';
import { McpHttpServer } from './mcp/McpHttpServer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mcpPort = Number(process.env.AGENT_CONTROLLER_MCP_PORT ?? 7810);
const bootstrapToken = process.env.AGENT_CONTROLLER_MCP_TOKEN?.trim() || null;
const service = new ControllerService(undefined, bootstrapToken);
const mcpServer = new McpHttpServer(service, { port: mcpPort });
const handServer = new HandServer(service);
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
    ipcMain.handle('reopenThread', (_event, threadId: string) => {
        service.reopenThread(threadId);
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
    ipcMain.handle('saveSettings', (_event, settings: AppSettings) => {
        return service.saveSettings(settings);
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
        await shell.openExternal(url);
    });
    ipcMain.handle('handGetStatus', async () => {
        const settings = service.getSettings();
        return handServer.getStatus(settings.handStartOnLaunch);
    });
    ipcMain.handle('handStart', async () => handServer.start());
    ipcMain.handle('handStop', async () => {
        await handServer.stop();
        return { ok: true };
    });
    ipcMain.handle('handRestart', async () => handServer.restart());
    ipcMain.handle('handSaveEnv', async (_event, updates: Record<string, string>) => {
        handServer.saveEnvUpdates(updates);
        return { ok: true };
    });
    ipcMain.handle('handSelectPerson', async (_event, personId: string) => {
        handServer.writeEnv({ HAND_DESKTOP_PERSON_ID: String(personId ?? '') });
        return { ok: true };
    });
    ipcMain.handle(
        'handOnboardPerson',
        async (
            _event,
            body: { name: string; email: string; role_group?: string },
        ) => {
            const result = await handServer.adminJson('/admin/onboard', {
                method: 'POST',
                body: JSON.stringify({
                    ...body,
                    role_group: body.role_group ?? 'engineering',
                }),
            }) as { person: { id: string } };
            handServer.writeEnv({ HAND_DESKTOP_PERSON_ID: result.person.id });
            return result;
        },
    );
    ipcMain.handle(
        'handBindDevice',
        async (_event, deviceId: string, personId: string) => {
            return handServer.adminJson(
                `/admin/devices/${encodeURIComponent(deviceId)}/bind`,
                {
                    method: 'POST',
                    body: JSON.stringify({ person_id: personId }),
                },
            );
        },
    );
    ipcMain.handle(
        'handSaveVault',
        async (
            _event,
            personId: string,
            tokens: { a3?: string; hotel?: string },
        ) => {
            const body: Record<string, string> = {};
            if (tokens.a3?.trim()) {
                body.a3 = tokens.a3.trim();
            }
            if (tokens.hotel?.trim()) {
                body.hotel = tokens.hotel.trim();
            }
            return handServer.adminJson(
                `/admin/people/${encodeURIComponent(personId)}/vault`,
                {
                    method: 'PUT',
                    body: JSON.stringify(body),
                },
            );
        },
    );
    ipcMain.handle(
        'handClearVault',
        async (_event, personId: string, serviceName: string) => {
            return handServer.adminJson(
                `/admin/people/${encodeURIComponent(personId)}/vault/${encodeURIComponent(serviceName)}`,
                { method: 'DELETE' },
            );
        },
    );
    ipcMain.handle('handOpenPath', async (_event, which: 'env' | 'log' | 'home') => {
        if (which === 'env') {
            return shell.openPath(handServer.envPath);
        }
        if (which === 'log') {
            if (!existsSync(handServer.logPath)) {
                writeFileSync(handServer.logPath, '');
            }
            return shell.openPath(handServer.logPath);
        }
        return shell.openPath(handServer.home);
    });
    ipcMain.handle('getOpenAtLogin', () => {
        return app.getLoginItemSettings().openAtLogin;
    });
    ipcMain.handle('setOpenAtLogin', (_event, enabled: boolean) => {
        app.setLoginItemSettings({
            openAtLogin: enabled === true,
            openAsHidden: false,
        });
        return app.getLoginItemSettings().openAtLogin;
    });
    ipcMain.handle('openLoginItemsSettings', async () => {
        await shell.openExternal(
            'x-apple.systempreferences:com.apple.LoginItems-Settings.extension?UserItems',
        );
    });
}

app.whenReady().then(async () => {
    handServer.ensureHome();
    registerIpc();
    await mcpServer.start();
    if (service.getSettings().handStartOnLaunch) {
        const result = await handServer.start();
        if (!result.ok) {
            console.warn('[hand] start on launch failed', result.error);
        }
    }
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

app.on('before-quit', () => {
    void mcpServer.stop();
    void handServer.stop();
});
