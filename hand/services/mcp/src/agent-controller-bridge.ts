import type { ControllerService } from '../../../../electron/ControllerService.js';
import {
    TOOL_DEFS,
    callTool,
} from '../../../../electron/mcp/AgentControllerTools.js';

let service: ControllerService | null = null;

export function setAgentControllerService(next: ControllerService | null): void {
    service = next;
}

export const AGENT_CONTROLLER_TOOL_DEFS = TOOL_DEFS.map((tool) => ({
    name: `agent_controller.${tool.name}`,
    description: tool.description,
    inputSchema: tool.inputSchema,
}));

export async function runAgentControllerTool(
    name: string,
    args: Record<string, unknown>,
): Promise<{ spoken: string; data: unknown } | null> {
    if (!name.startsWith('agent_controller.')) {
        return null;
    }
    if (!service) {
        return {
            spoken: 'Agent Controller is not available in this process.',
            data: { error: 'not_configured' },
        };
    }
    const toolName = name.slice('agent_controller.'.length);
    try {
        const data = await callTool(service, toolName, args);
        return {
            spoken: summarise(toolName, data),
            data,
        };
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
            spoken: `That Agent Controller call failed: ${message}`,
            data: { error: message },
        };
    }
}

function summarise(toolName: string, data: unknown): string {
    if (toolName === 'open_goblin' || toolName === 'open_thread' || toolName === 'open_workspace') {
        return 'Opened.';
    }
    if (toolName === 'find_goblin' && Array.isArray(data)) {
        return data.length ? `Found ${data.length}.` : 'No matching goblins.';
    }
    if (toolName.startsWith('list_') && Array.isArray(data)) {
        return data.length ? `${data.length} results.` : 'Nothing there.';
    }
    return 'Done.';
}
