import { config } from "./config.js";

export interface StartTurnRequest {
  turn_id: string;
  person_id: string;
  device_id: string;
  /** Simulator can send a text utterance instead of audio */
  text?: string;
  /** The puck opened the mic on the wake word, not the button. */
  wake?: boolean;
}

export interface AudioChunkRequest {
  turn_id: string;
  person_id: string;
  /** base64 opus or raw pcm stub */
  audio_b64: string;
  final?: boolean;
}

export async function agentStartTurn(body: StartTurnRequest): Promise<void> {
  await fetch(`${config.agentUrl}/v1/turn/start`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).catch((err) => {
    console.warn("[gateway] agent start failed", err);
  });
}

export async function agentAudio(body: AudioChunkRequest): Promise<void> {
  await fetch(`${config.agentUrl}/v1/turn/audio`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).catch((err) => {
    console.warn("[gateway] agent audio failed", err);
  });
}

export async function agentEndTurn(body: {
  turn_id: string;
  person_id: string;
  text?: string;
}): Promise<{ reply?: string; summary?: string; tool?: string; delivered?: boolean; error?: string }> {
  try {
    const res = await fetch(`${config.agentUrl}/v1/turn/end`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as {
      reply?: string;
      summary?: string;
      tool?: string;
      delivered?: boolean;
      error?: string;
      message?: string;
    };
    if (!res.ok) {
      console.warn("[gateway] agent end failed", res.status, json);
      return { error: json.message ?? json.error ?? res.statusText };
    }
    return json;
  } catch (err) {
    console.warn("[gateway] agent end failed", err);
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

export async function agentCancel(turnId: string, personId: string): Promise<void> {
  await fetch(`${config.agentUrl}/v1/turn/cancel`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ turn_id: turnId, person_id: personId }),
  }).catch(() => undefined);
}
