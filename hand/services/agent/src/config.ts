function llmConfig(): {
    provider: 'openai' | 'openrouter';
    baseUrl: string;
    apiKey: string;
    model: string;
    reasoningEffort?: string;
} {
    if (process.env.HAND_LLM_PROVIDER === 'openrouter') {
        return {
            provider: 'openrouter',
            baseUrl: process.env.OPENROUTER_BASE_URL ?? 'https://openrouter.ai/api/v1',
            apiKey: process.env.OPENROUTER_API_KEY ?? process.env.HAND_OPENROUTER_API_KEY ?? '',
            model:
                process.env.HAND_LLM_MODEL?.trim()
                || process.env.HAND_OPENROUTER_MODEL?.trim()
                || process.env.OPENROUTER_MODEL?.trim()
                || 'anthropic/claude-sonnet-4.5',
        };
    }
    return {
        provider: 'openai',
        baseUrl: process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1',
        apiKey: process.env.OPENAI_API_KEY ?? '',
        model: process.env.HAND_LLM_MODEL?.trim() || 'gpt-5.4-mini',
        reasoningEffort: process.env.HAND_LLM_REASONING_EFFORT?.trim() || 'none',
    };
}

function readConfig() {
    return {
        port: Number(process.env.HAND_AGENT_PORT ?? 7802),
        gatewayUrl: process.env.HAND_GATEWAY_URL ?? 'http://127.0.0.1:7801',
        mcpUrl: process.env.HAND_MCP_URL ?? 'http://127.0.0.1:7803',
        host: process.env.HAND_AGENT_HOST ?? '0.0.0.0',
        llm: llmConfig(),
        maxToolRounds: Number(process.env.HAND_MAX_TOOL_ROUNDS ?? 8),
        setupHint: process.env.HAND_SETUP_HINT?.trim() || 'the local server',
    };
}

export const config = readConfig();

export function refreshConfig(): void {
    Object.assign(config, readConfig());
}
