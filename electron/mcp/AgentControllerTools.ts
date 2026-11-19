import type { ControllerService } from '../ControllerService.js';

export type McpToolDef = {
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
};

const stringProp = { type: 'string' };

export const TOOL_DEFS: McpToolDef[] = [
    {
        name: 'list_workspaces',
        description: 'List open Cursor workspaces with thread activity counts',
        inputSchema: { type: 'object', properties: {} },
    },
    {
        name: 'list_catalog_workspaces',
        description: 'List known Cursor workspaces from the local catalog',
        inputSchema: { type: 'object', properties: {} },
    },
    {
        name: 'list_threads',
        description:
            'List present (non-closed) threads for a workspace, including goblinName',
        inputSchema: {
            type: 'object',
            properties: { workspaceId: stringProp },
            required: ['workspaceId'],
        },
    },
    {
        name: 'list_workspace_threads',
        description:
            'List all threads for a workspace including closed presence and goblinName',
        inputSchema: {
            type: 'object',
            properties: { workspaceId: stringProp },
            required: ['workspaceId'],
        },
    },
    {
        name: 'find_goblin',
        description:
            'Find thread goblins by display name (e.g. Vesperbit). Prefer exact matches.',
        inputSchema: {
            type: 'object',
            properties: { name: stringProp },
            required: ['name'],
        },
    },
    {
        name: 'get_thread_thought',
        description: 'Get the latest thought snippet for a thread',
        inputSchema: {
            type: 'object',
            properties: {
                threadId: stringProp,
                workspacePath: stringProp,
            },
            required: ['threadId', 'workspacePath'],
        },
    },
    {
        name: 'get_thread_feed',
        description: 'Get recent transcript entries for a thread',
        inputSchema: {
            type: 'object',
            properties: {
                threadId: stringProp,
                threadName: stringProp,
            },
            required: ['threadId', 'threadName'],
        },
    },
    {
        name: 'get_personality',
        description: 'Get the whimsical personality for a workspace',
        inputSchema: {
            type: 'object',
            properties: { workspaceId: stringProp },
            required: ['workspaceId'],
        },
    },
    {
        name: 'get_personalities',
        description: 'Get personalities for multiple workspace ids',
        inputSchema: {
            type: 'object',
            properties: {
                workspaceIds: {
                    type: 'array',
                    items: stringProp,
                },
            },
            required: ['workspaceIds'],
        },
    },
    {
        name: 'get_workspace_hover_summary',
        description: 'Get personality plus active/idle thread lines for a workspace',
        inputSchema: {
            type: 'object',
            properties: {
                workspaceId: stringProp,
                workspacePath: stringProp,
                workspaceName: stringProp,
            },
            required: ['workspaceId', 'workspacePath', 'workspaceName'],
        },
    },
    {
        name: 'get_settings',
        description: 'Get agent-controller settings (paths only, no secrets)',
        inputSchema: { type: 'object', properties: {} },
    },
    {
        name: 'open_workspace',
        description: 'Open a workspace folder in Cursor',
        inputSchema: {
            type: 'object',
            properties: { workspacePath: stringProp },
            required: ['workspacePath'],
        },
    },
    {
        name: 'open_thread',
        description: 'Open a thread in Cursor for a workspace',
        inputSchema: {
            type: 'object',
            properties: {
                threadId: stringProp,
                workspacePath: stringProp,
            },
            required: ['threadId', 'workspacePath'],
        },
    },
    {
        name: 'open_goblin',
        description:
            'Resolve a thread goblin by name (e.g. Vesperbit) and open it in Cursor, same as clicking the goblin',
        inputSchema: {
            type: 'object',
            properties: { name: stringProp },
            required: ['name'],
        },
    },
    {
        name: 'regenerate_personality',
        description: 'Regenerate the whimsical personality for a workspace',
        inputSchema: {
            type: 'object',
            properties: { workspaceId: stringProp },
            required: ['workspaceId'],
        },
    },
    {
        name: 'close_thread',
        description: 'Hide a thread from the main agent-controller list',
        inputSchema: {
            type: 'object',
            properties: { threadId: stringProp },
            required: ['threadId'],
        },
    },
    {
        name: 'reopen_thread',
        description: 'Restore a closed thread to the main list',
        inputSchema: {
            type: 'object',
            properties: { threadId: stringProp },
            required: ['threadId'],
        },
    },
];

function requireString(
    args: Record<string, unknown>,
    key: string,
): string {
    const value = args[key];
    if (typeof value !== 'string' || value.length === 0) {
        throw new Error(`Missing string argument: ${key}`);
    }
    return value;
}

function requireStringArray(
    args: Record<string, unknown>,
    key: string,
): string[] {
    const value = args[key];
    if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
        throw new Error(`Missing string array argument: ${key}`);
    }
    return value as string[];
}

export async function callTool(
    service: ControllerService,
    name: string,
    args: Record<string, unknown>,
): Promise<unknown> {
    switch (name) {
        case 'list_workspaces':
            return service.listWorkspaces();
        case 'list_catalog_workspaces':
            return service.listCatalogWorkspaces();
        case 'list_threads':
            return service.listThreads(requireString(args, 'workspaceId'));
        case 'list_workspace_threads':
            return service.listWorkspaceThreads(requireString(args, 'workspaceId'));
        case 'find_goblin':
            return service.findGoblins(requireString(args, 'name'));
        case 'get_thread_thought':
            return service.getThreadThought(
                requireString(args, 'threadId'),
                requireString(args, 'workspacePath'),
            );
        case 'get_thread_feed':
            return service.getThreadFeed(
                requireString(args, 'threadId'),
                requireString(args, 'threadName'),
            );
        case 'get_personality':
            return service.getPersonality(requireString(args, 'workspaceId'));
        case 'get_personalities':
            return service.getPersonalities(requireStringArray(args, 'workspaceIds'));
        case 'get_workspace_hover_summary':
            return service.getWorkspaceHoverSummary(
                requireString(args, 'workspaceId'),
                requireString(args, 'workspacePath'),
                requireString(args, 'workspaceName'),
            );
        case 'get_settings': {
            const settings = service.getSettings();
            return { cursorUserDir: settings.cursorUserDir };
        }
        case 'open_workspace':
            await service.openWorkspace(requireString(args, 'workspacePath'));
            return { ok: true };
        case 'open_thread':
            await service.openThread(
                requireString(args, 'threadId'),
                requireString(args, 'workspacePath'),
            );
            return { ok: true };
        case 'open_goblin':
            return service.openGoblin(requireString(args, 'name'));
        case 'regenerate_personality':
            return service.regeneratePersonality(requireString(args, 'workspaceId'));
        case 'close_thread':
            service.closeThread(requireString(args, 'threadId'));
            return { ok: true };
        case 'reopen_thread':
            service.reopenThread(requireString(args, 'threadId'));
            return { ok: true };
        default:
            throw new Error(`Unknown tool: ${name}`);
    }
}

export function toolResult(data: unknown): {
    content: Array<{ type: 'text'; text: string }>;
} {
    return {
        content: [
            {
                type: 'text',
                text: JSON.stringify(data),
            },
        ],
    };
}
