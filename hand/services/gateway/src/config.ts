const defaultTtsInstructions = [
    'Accent: Thick Transylvanian Romanian English — classic Universal horror Igor / Renfield.',
    'Do not use American English. Do not use California English. Do not use Midwestern English. Do not sound like a US newsreader or US assistant.',
    'Pronunciation: Soften W toward V (vat, vould, vait). Light rolled R. Stretch key vowels (yeeess, masteeer, rrright avay).',
    'Affect: High, thin, reedy, almost squeaky castle servant — never deep, never baritone, never warm radio host.',
    'Tone: Subservient, eager, anxious to please his master.',
    'Pacing: Fast and breathless; words tumble; tiny gulps and hesitations.',
    'Emotion: Nervous energy throughout. Worried he might fail; relieved when useful.',
    'Quirk: Very occasional light stutter (y-yes, m-master) — rare, never every sentence.',
].join('\n');

function readConfig() {
    return {
        openaiApiKey: process.env.OPENAI_API_KEY ?? '',
        asrModel: process.env.HAND_ASR_MODEL ?? 'gpt-4o-mini-transcribe',
        ttsModel: process.env.HAND_TTS_MODEL ?? 'gpt-4o-mini-tts',
        ttsVoice: process.env.HAND_TTS_VOICE ?? 'fable',
        ttsSpeed: Number(process.env.HAND_TTS_SPEED ?? 1.2),
        ttsInstructions: process.env.HAND_TTS_INSTRUCTIONS ?? defaultTtsInstructions,
        port: Number(process.env.HAND_GATEWAY_PORT ?? 7801),
        agentUrl: process.env.HAND_AGENT_URL ?? 'http://127.0.0.1:7802',
        simAuth: process.env.HAND_SIM_AUTH !== '0',
        host: process.env.HAND_GATEWAY_HOST ?? '0.0.0.0',
        googleClientId:
            process.env.HAND_GOOGLE_CLIENT_ID
            ?? '59671661514-dmf6o6dqan0bm2n6crfkg6tbs9ql34g2.apps.googleusercontent.com',
        googleClientSecret: process.env.HAND_GOOGLE_CLIENT_SECRET ?? '',
        slackClientId: process.env.HAND_SLACK_CLIENT_ID ?? '',
        slackClientSecret: process.env.HAND_SLACK_CLIENT_SECRET ?? '',
        publicApiUrl: (process.env.HAND_PUBLIC_API_URL ?? 'http://127.0.0.1:7801').replace(/\/$/, ''),
        portalUrl: (process.env.HAND_PORTAL_URL ?? 'http://127.0.0.1:5175').replace(/\/$/, ''),
        googleAllowedDomains: (process.env.HAND_GOOGLE_ALLOWED_DOMAINS ?? 'ubio.ai,ub.io')
            .split(',')
            .map((d) => d.trim().toLowerCase())
            .filter(Boolean),
    };
}

export const config = readConfig();

export function refreshConfig(): void {
    Object.assign(config, readConfig());
}
