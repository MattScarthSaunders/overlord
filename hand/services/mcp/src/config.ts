function readConfig() {
    return {
        port: Number(process.env.HAND_MCP_PORT ?? 7803),
        gatewayUrl: process.env.HAND_GATEWAY_URL ?? 'http://127.0.0.1:7801',
        host: process.env.HAND_MCP_HOST ?? '0.0.0.0',
        hotelMcpUrl:
            process.env.HAND_HOTEL_MCP_URL ?? 'https://api.hoteluniverse.ai/mcp',
        a3Org: process.env.HAND_A3_ORG ?? 'ubio',
        a3OrgMcpUrl:
            process.env.HAND_A3_ORG_MCP_URL
            ?? `https://api.athree.dev/mcp/org/${process.env.HAND_A3_ORG ?? 'ubio'}`,
        wikiMcpUrl:
            process.env.HAND_WIKI_MCP_URL ?? 'https://wiki-api.ubio.ai/mcp',
        wikiToken: process.env.HAND_WIKI_TOKEN ?? '',
        wikiSiteUrl: process.env.HAND_WIKI_SITE_URL ?? 'https://wiki.ubio.ai',
        slackBotToken: process.env.HAND_SLACK_BOT_TOKEN ?? '',
        googleClientId:
            process.env.HAND_GOOGLE_CLIENT_ID
            ?? '59671661514-dmf6o6dqan0bm2n6crfkg6tbs9ql34g2.apps.googleusercontent.com',
        googleClientSecret: process.env.HAND_GOOGLE_CLIENT_SECRET ?? '',
        setupHint: process.env.HAND_SETUP_HINT?.trim() || 'hand.ubio.dev',
        terminalApp: process.env.HAND_TERMINAL_APP?.trim() || 'Alacritty',
        workspaceRoots:
            process.env.HAND_WORKSPACE_ROOTS?.trim()
            || '',
        codeBin: process.env.HAND_CODE_BIN?.trim() || 'code',
        agentBin: process.env.HAND_AGENT_BIN?.trim() || 'cursor',
    };
}

export const config = readConfig();

export function refreshConfig(): void {
    Object.assign(config, readConfig());
}
