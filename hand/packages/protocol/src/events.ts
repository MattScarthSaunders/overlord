import type { FaceUpdate } from "./face.js";

/** Device → gateway JSON events. */
export type DeviceToGatewayEvent =
  | { type: "button"; action: "press" | "release" | "short" | "double" | "triple" | "long"; turn_id?: string }
  /** via: what opened the mic. Older firmware leaves it out, which counts as a button. */
  | { type: "listen_start"; turn_id: string; via?: "wake" | "button" }
  | { type: "listen_end"; turn_id: string }
  | { type: "mute"; muted: boolean }
  | {
      type: "heartbeat";
      firmware: string;
      rssi: number;
      free_heap: number;
      uptime_s: number;
    }
  | { type: "hello"; device_id: string; nonce: string; signature: string };

/** Gateway → device JSON events. */
export type GatewayToDeviceEvent =
  | { type: "face"; face: FaceUpdate }
  | { type: "say"; text: string; turn_id?: string }
  | { type: "ota"; url: string; version: string; sha256: string }
  | { type: "error"; code: string; message: string }
  | { type: "session"; token: string; person_name: string; expires_at: string }
  | { type: "cancel"; turn_id: string }
  /** Version of Igor's pose file (igor-poses.json). Devices fetch /device/<key>/face when theirs differs. */
  | { type: "face_poses"; etag: string }
  /** What speech-to-text heard on a voice turn. Devices may log or ignore it. */
  | { type: "heard"; turn_id: string; text: string }
  /**
   * System-audio visualiser. `on` enters/leaves the mode; `bands` are 0..255 levels
   * pushed from the Mac (typically 8 bars). The puck paints them under Igor.
   */
  | { type: "viz"; on?: boolean; bands?: number[] }
  /** A puck that connected without a key: show this code until someone claims it at claim_url. */
  | { type: "pair_code"; code: string; display: string; expires_in: number; claim_url: string }
  /** The code was claimed. Save device_key into the gateway URL (…/device/<key>) and reconnect. */
  | { type: "paired"; device_key: string; person_name: string };

/** Agent runtime ↔ gateway (internal). */
export type AgentEvent =
  | { type: "partial_transcript"; turn_id: string; text: string }
  | { type: "final_transcript"; turn_id: string; text: string }
  | { type: "face"; person_id: string; face: FaceUpdate }
  | { type: "tts_chunk"; turn_id: string; text?: string; visemes: number[]; pcm_b64?: string; opus_b64?: string; done?: boolean }
  | { type: "tool_start"; turn_id: string; tool: string; args: unknown }
  | { type: "tool_end"; turn_id: string; tool: string; result: unknown; error?: string }
  | { type: "confirm_required"; turn_id: string; reason: string; amount?: string; recipient?: string }
  | { type: "turn_done"; turn_id: string };

export function parseDeviceEvent(raw: string): DeviceToGatewayEvent | null {
  try {
    const v = JSON.parse(raw) as DeviceToGatewayEvent;
    if (!v || typeof v !== "object" || !("type" in v)) return null;
    return v;
  } catch {
    return null;
  }
}
