import { Router } from "express";
import {
  formatMandateSpoken,
  type FaceUpdate,
  parsePersonPatch,
  type RoleGroup,
  RoleGroups,
} from "@hand/protocol";
import { MemoryStore, store } from "@hand/store";
import { warmSpeech, type DeviceSessionHub } from "./device-sessions.js";
import { latencySummary } from "./latency.js";
import { injectTextUtterance } from "./ws-handler.js";

export function createAdminRouter(hub: DeviceSessionHub): Router {
  const r = Router();

  r.get("/health", (_req, res) => {
    res.json({ ok: true, service: "gateway", devices: hub.list().length });
  });

  r.get("/latency", (_req, res) => {
    res.json(latencySummary());
  });

  r.get("/snapshot", (_req, res) => {
    res.json(store.snapshot());
  });

  r.get("/people", (_req, res) => {
    res.json([...store.people.values()].filter((p) => !p.offboarded_at));
  });

  r.get("/people/:id", (req, res) => {
    const p = store.people.get(req.params.id!);
    if (!p) return res.status(404).json({ error: "not found" });
    res.json({
      person: p,
      mandate: store.mandates.get(p.id),
      ownership: store.ownership.get(p.id),
      tasks: store.tasksFor(p.id, 50),
      vault_services: Object.keys(store.vault.get(p.id) ?? {}),
    });
  });

  r.post("/onboard", (req, res) => {
    const { email, name, role_group, device_id } = req.body as {
      email?: string;
      name?: string;
      role_group?: RoleGroup | "";
      device_id?: string;
    };
    if (!email || !name) {
      return res.status(400).json({ error: "email and name required" });
    }
    if (role_group && !RoleGroups.includes(role_group)) {
      return res.status(400).json({ error: "invalid role_group" });
    }
    if (store.personByEmail(email)) {
      return res.status(409).json({ error: "person already exists" });
    }
    const result = store.onboard({ email, name, role_group: role_group || undefined, device_id });
    res.status(201).json(result);
  });

  r.patch("/people/:id", (req, res) => {
    const parsed = parsePersonPatch(req.body);
    if (!parsed.ok) return res.status(400).json({ error: parsed.error });
    const updated = store.updatePerson(req.params.id!, parsed.patch);
    if (!updated) return res.status(404).json({ error: "not found" });
    res.json(updated);
  });

  r.post("/people/:id/offboard", (req, res) => {
    const p = store.people.get(req.params.id!);
    if (!p) return res.status(404).json({ error: "not found" });
    const devices = [...store.devices.values()].filter((d) => d.person_id === p.id);
    for (const d of devices) {
      hub.sendJson(d.id, {
        type: "error",
        code: "offboarded",
        message: "This account has been offboarded.",
      });
      const live = hub.get(d.id);
      live?.ws.close(4010, "offboarded");
    }
    store.offboard(p.id);
    res.json({ ok: true, hold_days: 7 });
  });

  r.patch("/people/:id/mandate", (req, res) => {
    const m = store.updateMandate(req.params.id!, req.body ?? {});
    if (!m) return res.status(404).json({ error: "not found" });
    const live = hub.getByPerson(m.person_id);
    if (live) {
      hub.sendJson(live.deviceId, {
        type: "say",
        text: formatMandateSpoken(m),
      });
    }
    res.json(m);
  });

  r.get("/devices", (_req, res) => {
    const liveIds = new Set(hub.list().map((d) => d.deviceId));
    res.json(
      [...store.devices.values()].map((d) => ({
        ...d,
        online: liveIds.has(d.id),
        /** Idle resting face is the system-audio visualiser; desktop always streams when online. */
        viz: liveIds.has(d.id),
      })),
    );
  });

  /** Mac desktop pushes FFT bands for the puck's resting visualiser. */
  r.post("/devices/:id/viz", (req, res) => {
    const live = hub.get(req.params.id!);
    if (!live) return res.status(404).json({ error: "offline" });
    const bands = (req.body as { bands?: unknown })?.bands;
    if (!Array.isArray(bands)) return res.status(400).json({ error: "bands required" });
    const levels = bands.slice(0, 48).map((v) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return 0;
      return Math.max(0, Math.min(255, Math.round(n)));
    });
    const ok = hub.sendJson(live.deviceId, { type: "viz", bands: levels });
    res.json({ ok, bands: levels.length });
  });

  r.post("/devices", (req, res) => {
    const { id, public_key } = req.body as { id?: string; public_key?: string };
    if (!id) return res.status(400).json({ error: "id required" });
    const device = store.registerDevice({
      id,
      public_key: public_key ?? `pending-${id}`,
    });
    res.status(201).json(device);
  });

  r.post("/devices/:id/bind", (req, res) => {
    const { person_id } = req.body as { person_id?: string };
    if (!person_id) return res.status(400).json({ error: "person_id required" });
    if (!store.people.get(person_id)) {
      return res.status(404).json({ error: "person not found" });
    }
    const device = store.bindDevice(req.params.id!, person_id);
    res.json(device);
  });

  /** Local desk UI: vault status / pasteable tokens without the cloud portal. */
  r.get("/people/:id/vault", (req, res) => {
    const p = store.people.get(req.params.id!);
    if (!p || p.offboarded_at) return res.status(404).json({ error: "not found" });
    res.json({
      vault: store.vaultStatus(p.id),
      connected: store.connectedStatus(p.id),
    });
  });

  r.put("/people/:id/vault", (req, res) => {
    const p = store.people.get(req.params.id!);
    if (!p || p.offboarded_at) return res.status(404).json({ error: "not found" });
    const body = (req.body ?? {}) as Record<string, string>;
    const patch: Record<string, string | undefined> = {};
    for (const key of MemoryStore.PASTEABLE_SERVICES) {
      if (body[key] !== undefined) patch[key] = body[key];
    }
    const vault = store.setVaultTokens(p.id, patch);
    res.json({ ok: true, vault, connected: store.connectedStatus(p.id) });
  });

  r.delete("/people/:id/vault/:service", (req, res) => {
    const p = store.people.get(req.params.id!);
    if (!p || p.offboarded_at) return res.status(404).json({ error: "not found" });
    const service = req.params.service;
    if (!MemoryStore.PASTEABLE_SERVICES.includes(service)) {
      return res.status(400).json({ error: "unknown vault service" });
    }
    const vault = store.setVaultTokens(p.id, { [service]: "" });
    res.json({ ok: true, vault, connected: store.connectedStatus(p.id) });
  });

  r.post("/people/:id/face", (req, res) => {
    const face = req.body as FaceUpdate;
    const ok = hub.sendFace(req.params.id!, face);
    res.json({ delivered: ok });
  });

  /** Internal: agent pushes TTS / face / events back to the device. */
  r.post("/internal/push", (req, res) => {
    const body = req.body as {
      person_id: string;
      face?: FaceUpdate;
      say?: string;
      turn_id?: string;
      audio?: { visemes: number[]; opus_b64?: string; pcm_b64?: string };
      cancel_turn_id?: string;
    };
    const live = hub.getByPerson(body.person_id);
    if (!live) return res.status(404).json({ error: "offline" });
    // A turn that was cut off or replaced keeps talking until the agent notices; drop it.
    if (body.turn_id && live.activeTurnId && body.turn_id !== live.activeTurnId) {
      return res.json({ ok: true, dropped: "stale_turn" });
    }

    if (body.face) hub.sendJson(live.deviceId, { type: "face", face: body.face });
    if (body.say) hub.sendJson(live.deviceId, { type: "say", text: body.say, turn_id: body.turn_id });
    if (body.cancel_turn_id) {
      hub.sendJson(live.deviceId, { type: "cancel", turn_id: body.cancel_turn_id });
    }
    // PCM devices get real speech from the say above, not the agent's placeholder audio.
    if (body.audio && body.turn_id && !live.audio) {
      const visemes = Uint8Array.from(body.audio.visemes ?? []);
      // Simulator path: send tiny placeholder "opus" (PCM marker) so client can lip-sync
      const opus = body.audio.opus_b64
        ? Buffer.from(body.audio.opus_b64, "base64")
        : Buffer.from(body.audio.pcm_b64 ?? Buffer.from("SIM_TTS").toString("base64"), "base64");
      hub.sendAudioOut(live.deviceId, body.turn_id, visemes, new Uint8Array(opus));
    }
    res.json({ ok: true });
  });

  r.get("/internal/person/:id", (req, res) => {
    const p = store.people.get(req.params.id!);
    if (!p || p.offboarded_at) return res.status(404).json({ error: "not found" });
    res.json({
      person: p,
      mandate: store.mandates.get(p.id),
      ownership: store.ownership.get(p.id),
      tasks: store.tasksFor(p.id, 20),
      prefs: store.prefsFor(p.id),
      memories: store.memoriesFor(p.id),
      connected: store.connectedStatus(p.id),
      device_online: Boolean(hub.getByPerson(p.id)),
      credentials: store.vault.get(p.id) ?? {},
    });
  });

  /** Everyone onboarded, with prefs: for the morning-brief scheduler. */
  r.get("/internal/people", (_req, res) => {
    res.json(
      [...store.people.values()]
        .filter((p) => !p.offboarded_at)
        .map((p) => ({ id: p.id, name: p.name, email: p.email, prefs: store.prefsFor(p.id) })),
    );
  });

  r.get("/internal/person-by-email/:email", (req, res) => {
    const p = store.personByEmail(req.params.email!);
    if (!p) return res.status(404).json({ error: "not found" });
    res.json({ id: p.id, name: p.name, email: p.email });
  });

  r.get("/internal/person/:id/tasks", (req, res) => {
    const limit = Math.min(200, Number(req.query.limit ?? 50) || 50);
    const since = typeof req.query.since === "string" ? req.query.since : undefined;
    res.json({ tasks: store.tasksFor(req.params.id!, limit, since) });
  });

  r.post("/internal/person/:id/memory", (req, res) => {
    const text = String((req.body as { text?: string })?.text ?? "").trim();
    if (!store.people.get(req.params.id!)) return res.status(404).json({ error: "not found" });
    if (!text) return res.status(400).json({ error: "text required" });
    res.status(201).json(store.addMemory(req.params.id!, text.slice(0, 300)));
  });

  r.delete("/internal/person/:id/memory", (req, res) => {
    const what = String((req.body as { match?: string })?.match ?? "").trim();
    if (!what) return res.status(400).json({ error: "match required" });
    res.json({ forgotten: store.forgetMemory(req.params.id!, what) });
  });

  r.patch("/internal/person/:id/prefs", (req, res) => {
    if (!store.people.get(req.params.id!)) return res.status(404).json({ error: "not found" });
    const body = (req.body ?? {}) as Record<string, unknown>;
    const patch: Record<string, unknown> = {};
    if (typeof body.timezone === "string") {
      try {
        new Intl.DateTimeFormat("en-GB", { timeZone: body.timezone });
        patch.timezone = body.timezone;
      } catch {
        return res.status(400).json({ error: `unknown timezone ${body.timezone}` });
      }
    }
    if (typeof body.brief_dm === "boolean") patch.brief_dm = body.brief_dm;
    if (typeof body.brief_time === "string") {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(body.brief_time)) {
        return res.status(400).json({ error: "brief_time must be HH:MM" });
      }
      patch.brief_time = body.brief_time;
    }
    if (typeof body.brief_last_sent === "string") patch.brief_last_sent = body.brief_last_sent;
    res.json(store.setPrefs(req.params.id!, patch));
  });

  /** Browser minutes a metered call is expected to use, against today's mandate. */
  r.post("/internal/person/:id/usage", (req, res) => {
    const m = store.mandates.get(req.params.id!);
    if (!m) return res.status(404).json({ error: "not found" });
    const today = new Date().toISOString().slice(0, 10);
    if (m.usage.day_key !== today) {
      m.usage.day_key = today;
      m.usage.browser_minutes_today = 0;
    }
    m.usage.browser_minutes_today += Math.max(0, Number((req.body as { browser_minutes?: number })?.browser_minutes ?? 0) || 0);
    store.changed();
    res.json(m.usage);
  });

  /** The agent's stock phrases, synthesised once so they play instantly. */
  r.post("/internal/speech-warm", (req, res) => {
    const texts = ((req.body as { texts?: unknown[] })?.texts ?? []).filter((t): t is string => typeof t === "string");
    void warmSpeech(texts).then((n) => n && console.log(`[gateway] warmed speech for ${n} phrases`));
    res.json({ ok: true, queued: texts.length });
  });

  r.post("/internal/task-log", (req, res) => {
    const entry = store.appendTask(req.body);
    res.status(201).json(entry);
  });

  r.post("/sim/utter", async (req, res) => {
    const { device_id, text } = req.body as { device_id?: string; text?: string };
    if (!device_id || !text) {
      return res.status(400).json({ error: "device_id and text required" });
    }
    const result = await injectTextUtterance(hub, device_id, text);
    if ("error" in result) {
      return res.status(result.error === "device not connected" ? 409 : 502).json(result);
    }
    res.json(result);
  });

  return r;
}
