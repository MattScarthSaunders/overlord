import { randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { WebSocket } from "ws";
import {
  BinaryType,
  formatMandateShort,
  ownershipSummarySpoken,
  parseDeviceEvent,
  unpackAudioIn,
  accentFromHealth,
  type FaceUpdate,
} from "@hand/protocol";
import { store } from "@hand/store";
import { config } from "./config.js";
import {
  agentAudio,
  agentCancel,
  agentEndTurn,
  agentStartTurn,
} from "./agent-client.js";
import type { DeviceSessionHub, LiveDevice } from "./device-sessions.js";
import { transcribe, voiceEnabled } from "./voice.js";

/** A reconnect inside this window is a Wi-Fi blip, not a new arrival: no second hello. */
const GREET_AGAIN_MS = 10 * 60 * 1000;
const lastSeen = new Map<string, number>();

/** One minute of 16 kHz mono PCM. A held button past this is not a question. */
const MAX_TURN_AUDIO_BYTES = 16000 * 2 * 60;

export function attachDeviceSocket(
  hub: DeviceSessionHub,
  ws: WebSocket,
  req: IncomingMessage,
): void {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  const deviceId = url.searchParams.get("device_id") ?? url.searchParams.get("deviceId");
  const nonce = url.searchParams.get("nonce") ?? "";
  const signature = url.searchParams.get("signature") ?? "";
  const audio = url.searchParams.get("audio") === "pcm16" ? "pcm16" : undefined;

  if (!deviceId) {
    ws.close(4001, "device_id required");
    return;
  }

  let device = store.devices.get(deviceId);
  if (!device) {
    // Auto-register simulator devices
    device = store.registerDevice({
      id: deviceId,
      public_key: `sim-pub-${deviceId}`,
    });
  }

  if (!config.simAuth) {
    // Production path: verify Ed25519(nonce) with device.public_key
    if (!nonce || !signature) {
      ws.close(4002, "auth required");
      return;
    }
  }

  const person = store.personForDevice(deviceId);
  if (!person) {
    ws.send(
      JSON.stringify({
        type: "error",
        code: "unbound",
        message: "Device not bound to a person. Claim it in the admin panel.",
      }),
    );
    // Stay open so admin bind can reconnect; or close
    ws.close(4003, "unbound");
    return;
  }

  const session = store.issueSession(person.id, deviceId);
  const live: LiveDevice = {
    deviceId,
    personId: person.id,
    personName: person.name,
    ws,
    sessionToken: session.token,
    connectedAt: Date.now(),
    audio,
  };
  hub.add(live);

  ws.send(
    JSON.stringify({
      type: "session",
      token: session.token,
      person_name: person.name,
      expires_at: session.expires_at,
    }),
  );

  // Initial face from ownership
  const ownership = store.ownership.get(person.id);
  const accent = accentFromHealth(ownership?.aggregate ?? "unknown");
  const face: FaceUpdate = { state: "idle", accent };
  hub.sendJson(deviceId, { type: "face", face });
  store.faceCache.set(deviceId, face);

  // Greet once — wave, caption, and a short bubble beep (no spoken intro)
  const away = Date.now() - (lastSeen.get(deviceId) ?? 0);
  lastSeen.set(deviceId, Date.now());
  if (away >= GREET_AGAIN_MS) setTimeout(() => {
    hub.sendJson(deviceId, {
      type: "face",
      face: { state: "idle", hexi: "wave", say: `Hi ${person.name}!` },
    });
    hub.playBubble(deviceId);
  }, 300);

  console.log(
    `[gateway] device ${deviceId} bound to ${person.name} (${person.id})${audio ? ` audio=${audio}${voiceEnabled() ? "" : " (no OPENAI_API_KEY, silent)"}` : ""}`,
  );

  ws.on("message", async (data, isBinary) => {
    if (isBinary) {
      const buf = data instanceof Buffer ? data : Buffer.from(data as ArrayBuffer);
      const frame = new Uint8Array(buf);
      if (frame[0] === BinaryType.PING) {
        ws.send(Buffer.from([BinaryType.PONG]));
        return;
      }
      if (frame[0] === BinaryType.PONG) return;
      if (live.audio) {
        if (frame[0] !== BinaryType.AUDIO_IN || !live.listening || !live.audioIn) return;
        if ((live.audioInBytes ?? 0) >= MAX_TURN_AUDIO_BYTES) return;
        const pcm = Buffer.from(frame.subarray(1));
        live.audioIn.push(pcm);
        live.audioInBytes = (live.audioInBytes ?? 0) + pcm.length;
        return;
      }
      const opus = unpackAudioIn(frame);
      if (opus && live.activeTurnId) {
        await agentAudio({
          turn_id: live.activeTurnId,
          person_id: person.id,
          audio_b64: Buffer.from(opus).toString("base64"),
        });
      }
      return;
    }

    const text = data.toString();
    const event = parseDeviceEvent(text);
    if (!event) return;

    switch (event.type) {
      case "heartbeat": {
        store.updateHeartbeat(deviceId, {
          firmware: event.firmware,
          rssi: event.rssi,
          free_heap: event.free_heap,
          uptime_s: event.uptime_s,
        });
        break;
      }
      case "mute": {
        hub.sendJson(deviceId, {
          type: "face",
          face: { state: event.muted ? "muted" : "idle", accent },
        });
        break;
      }
      case "listen_start": {
        hub.cancelSpeech(deviceId);
        // A new question replaces one still being answered: its answer is stale now.
        if (live.activeTurnId && live.activeTurnId !== event.turn_id) {
          await agentCancel(live.activeTurnId, person.id);
        }
        live.activeTurnId = event.turn_id;
        live.listening = true;
        live.audioIn = [];
        live.audioInBytes = 0;
        hub.sendJson(deviceId, {
          type: "face",
          face: { state: "listening", accent: "white", micLevel: 0.2 },
        });
        await agentStartTurn({
          turn_id: event.turn_id,
          person_id: person.id,
          device_id: deviceId,
          wake: event.via === "wake",
        });
        break;
      }
      case "listen_end": {
        live.listening = false;
        live.turnClock = { turnId: event.turn_id, endOfSpeechAt: Date.now() };
        hub.sendJson(deviceId, {
          type: "face",
          face: { state: "thinking", accent },
        });
        if (live.audio) {
          await endVoiceTurn(hub, live, event.turn_id);
          break;
        }
        await agentEndTurn({
          turn_id: event.turn_id,
          person_id: person.id,
        });
        break;
      }
      case "button": {
        if (event.action === "double") {
          const mandate = store.mandates.get(person.id);
          const own = store.ownership.get(person.id);
          const textParts = [
            mandate ? formatMandateShort(mandate) : "No mandate",
            own ? ownershipSummarySpoken(own) : "",
          ]
            .filter(Boolean)
            .join(" · ");
          hub.sendJson(deviceId, {
            type: "face",
            face: { state: "idle", accent, say: textParts },
          });
          hub.sendJson(deviceId, { type: "say", text: textParts });
        } else if (event.action === "long") {
          // The device dropped its open listen without sending it. Drop it here too.
          if (live.listening) {
            live.listening = false;
            live.audioIn = undefined;
            live.audioInBytes = 0;
            if (live.activeTurnId) await agentCancel(live.activeTurnId, person.id);
            live.activeTurnId = undefined;
            hub.sendJson(deviceId, { type: "face", face: { state: "idle", hexi: "ready", accent } });
          }
        } else if (event.action === "press") {
          // Barge-in: stop speaking, and drop a turn that is still thinking.
          // A press while listening is the tap that ends the listen, so that turn stays.
          hub.cancelSpeech(deviceId);
          if (live.activeTurnId && !live.listening) {
            hub.sendJson(deviceId, { type: "cancel", turn_id: live.activeTurnId });
            await agentCancel(live.activeTurnId, person.id);
            live.activeTurnId = undefined;
          }
        }
        break;
      }
      default:
        break;
    }
  });

  ws.on("close", () => {
    lastSeen.set(deviceId, Date.now());
    const current = hub.get(deviceId)?.ws === ws;
    hub.remove(deviceId, ws);
    console.log(`[gateway] device ${deviceId} disconnected${current ? "" : " (replaced)"}`);
  });
}

/** Push-to-talk on a PCM device: speech-to-text, then the same agent turn a typed message takes. */
async function endVoiceTurn(hub: DeviceSessionHub, live: LiveDevice, turnId: string): Promise<void> {
  const pcm = Buffer.concat(live.audioIn ?? []);
  live.audioIn = undefined;
  live.audioInBytes = 0;
  const idle: FaceUpdate = { state: "idle", hexi: "ready" };

  if (!voiceEnabled()) {
    hub.sendJson(live.deviceId, { type: "face", face: idle });
    hub.sendJson(live.deviceId, {
      type: "say",
      text: "Voice is not set up on the gateway yet.",
      turn_id: turnId,
    });
    return;
  }

  let text = "";
  const t0 = Date.now();
  try {
    text = await transcribe(pcm);
  } catch (err) {
    console.warn("[gateway] transcription failed", err);
    hub.sendJson(live.deviceId, { type: "face", face: idle });
    hub.sendJson(live.deviceId, {
      type: "say",
      text: "I could not make that out. Try again.",
      turn_id: turnId,
    });
    return;
  }
  // A press during transcription cancelled this turn.
  if (live.activeTurnId !== turnId) return;

  console.log(
    `[gateway] heard ${(pcm.length / 32000).toFixed(1)}s in ${Date.now() - t0} ms: «${text}»`,
  );
  hub.sendJson(live.deviceId, { type: "heard", turn_id: turnId, text });
  // Empty text gets the agent's "I did not catch that."
  await agentEndTurn({ turn_id: turnId, person_id: live.personId, text });
  if (live.activeTurnId === turnId) live.activeTurnId = undefined;
}

/** Simulator helper: text utterance without Opus. */
export async function injectTextUtterance(
  hub: DeviceSessionHub,
  deviceId: string,
  text: string,
): Promise<
  | { turn_id: string; reply?: string; summary?: string; tool?: string }
  | { error: string }
> {
  const live = hub.get(deviceId);
  if (!live) return { error: "device not connected" };
  const turn_id = randomUUID();
  live.activeTurnId = turn_id;
  hub.sendJson(deviceId, {
    type: "face",
    face: { state: "listening", accent: "white" },
  });
  await agentStartTurn({
    turn_id,
    person_id: live.personId,
    device_id: deviceId,
    text,
  });
  hub.sendJson(deviceId, {
    type: "face",
    face: {
      state: "thinking",
      accent: accentFromHealth(store.ownership.get(live.personId)?.aggregate ?? "unknown"),
    },
  });
  const result = await agentEndTurn({ turn_id, person_id: live.personId, text });
  if (result.error) return { error: result.error };
  // If the agent's pushes were dropped during a reconnect, still deliver the spoken reply.
  if (result.reply && result.delivered === false) {
    hub.sendJson(deviceId, {
      type: "say",
      text: result.reply,
      turn_id,
    });
  }
  return {
    turn_id,
    reply: result.reply,
    summary: result.summary,
    tool: result.tool,
  };
}
