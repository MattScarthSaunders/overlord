import './load-env.js';
import http from 'node:http';
import express from 'express';
import cors from 'cors';
import { WAKE_WORD, WAKE_WORD_DISPLAY } from '@hand/brand';
import { config, refreshConfig } from './config.js';
import { cancelTurn, endTurn, ingestAudio, runTextTurn, startTurn, wakeWordHint } from './runtime.js';
import { resetSession } from './session.js';
import { slackChannelConfigured, startSlackSocket } from './slack.js';
import { startScheduler } from './scheduler.js';
import { stockPhrases } from './speech.js';

export type StopFn = () => Promise<void>;

let running: StopFn | null = null;

export async function startAgent(): Promise<StopFn> {
    if (running) {
        return running;
    }
    refreshConfig();
    const app = express();
    app.use(cors());
    app.use(express.json({ limit: '4mb' }));
    app.get('/health', (_req, res) => {
        res.json({
            ok: true,
            service: 'agent',
            wake_word: WAKE_WORD,
            wake_word_display: WAKE_WORD_DISPLAY,
        });
    });
    app.post('/v1/turn/start', (req, res) => {
        const { turn_id, person_id, device_id, text, wake } = req.body ?? {};
        if (!turn_id || !person_id) {
            return res.status(400).json({ error: 'turn_id and person_id required' });
        }
        startTurn({ turn_id, person_id, device_id, text, wake: wake === true });
        res.json({ ok: true });
    });
    app.post('/v1/turn/audio', (req, res) => {
        const { turn_id } = req.body ?? {};
        if (turn_id) {
            ingestAudio(turn_id);
        }
        res.json({ ok: true });
    });
    app.post('/v1/turn/end', async (req, res) => {
        const { turn_id, person_id, text } = req.body ?? {};
        if (!turn_id || !person_id) {
            return res.status(400).json({ error: 'turn_id and person_id required' });
        }
        try {
            const result = await endTurn({ turn_id, person_id, text });
            res.json({ ok: true, hint: wakeWordHint(), ...result });
        } catch (err) {
            console.error('[agent] turn failed', err);
            res.status(500).json({
                error: 'turn_failed',
                message: err instanceof Error ? err.message : String(err),
            });
        }
    });
    app.post('/v1/text-turn', async (req, res) => {
        const { person_id, text, channel } = req.body ?? {};
        if (!person_id || !text) {
            return res.status(400).json({ error: 'person_id and text required' });
        }
        const { reply, outcome } = await runTextTurn({
            person_id,
            text,
            channel: channel === 'device' ? 'device' : 'slack',
        });
        res.json({
            reply,
            tools: outcome?.calls.map((c) => c.tool) ?? [],
            asked: outcome?.asked,
            timing: outcome?.timing,
        });
    });
    app.post('/v1/session/reset', (req, res) => {
        const { person_id } = req.body ?? {};
        if (!person_id) {
            return res.status(400).json({ error: 'person_id required' });
        }
        resetSession(person_id);
        res.json({ ok: true });
    });
    app.post('/v1/turn/cancel', (req, res) => {
        const { turn_id } = req.body ?? {};
        if (turn_id) {
            cancelTurn(turn_id);
        }
        res.json({ ok: true });
    });
    const server = http.createServer(app);
    await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(config.port, config.host, () => {
            server.off('error', reject);
            resolve();
        });
    });
    console.log(`[agent] http://${config.host}:${config.port}`);
    console.log(`[agent] wake word: ${WAKE_WORD_DISPLAY}`);
    console.log(`[agent] chat model: ${config.llm.provider} ${config.llm.model}`);
    const warm = (left: number): void => {
        fetch(`${config.gatewayUrl}/v1/internal/speech-warm`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ texts: stockPhrases() }),
        })
            .then((r) => {
                if (!r.ok) {
                    throw new Error(String(r.status));
                }
            })
            .catch(() => left > 0 && setTimeout(() => warm(left - 1), 5000));
    };
    warm(5);
    let stopSlack = () => {};
    let stopSched = () => {};
    if (slackChannelConfigured()) {
        stopSlack = startSlackSocket();
        stopSched = startScheduler();
        console.log('[agent] slack DMs and morning briefs on');
    } else {
        console.log('[agent] slack DMs off (needs HAND_SLACK_BOT_TOKEN and HAND_SLACK_APP_TOKEN)');
    }
    const stop: StopFn = async () => {
        stopSlack();
        stopSched();
        await new Promise<void>((resolve) => {
            server.close(() => resolve());
        });
        if (running === stop) {
            running = null;
        }
    };
    running = stop;
    return stop;
}
