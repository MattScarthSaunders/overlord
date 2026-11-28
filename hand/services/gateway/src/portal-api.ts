import { Router } from "express";
import { nameFromIdentity } from "@hand/protocol";
import { MemoryStore, store } from "@hand/store";
import { config } from "./config.js";
import { verifyGoogleIdToken } from "./google-auth.js";
import {
  ConnectError,
  exchangeGoogleCode,
  exchangeSlackCode,
  GOOGLE_SCOPES,
  googleConnectAvailable,
  revokeGoogle,
  slackAuthorizeUrl,
  slackConnectAvailable,
  takeSlackState,
} from "./connect.js";

/**
 * Person-facing portal API.
 * Auth: Google Identity Services ID token → Igor portal session.
 */
export function createPortalRouter(): Router {
  const r = Router();

  r.get("/health", (_req, res) => {
    res.json({ ok: true, service: "hand-portal" });
  });

  /** Public config for the portal SPA (client id is not secret). */
  r.get("/auth-config", (_req, res) => {
    res.json({
      google_client_id: config.googleClientId,
      allowed_domains: config.googleAllowedDomains,
      google_scopes: GOOGLE_SCOPES,
      calendar_connect: googleConnectAvailable(),
      slack_connect: slackConnectAvailable(),
    });
  });

  /**
   * Exchange a Google ID token for a Igor portal session.
   * The first sign-in onboards the person; an admin assigns the role group later.
   */
  r.post("/session", async (req, res) => {
    const credential = String(
      (req.body as { credential?: string; id_token?: string })?.credential
        ?? (req.body as { id_token?: string })?.id_token
        ?? "",
    ).trim();

    if (!credential) {
      return res.status(400).json({
        error: "credential_required",
        message: "Sign in with Google and send the ID token as credential.",
      });
    }

    try {
      const identity = await verifyGoogleIdToken(credential);
      const person =
        store.personByEmail(identity.email)
        ?? store.onboard({ email: identity.email, name: nameFromIdentity(identity.name, identity.email) }).person;
      const session = store.issuePortalSession(person.id);
      res.json({
        token: session.token,
        expires_at: session.expires_at,
        person: { id: person.id, name: person.name, email: person.email },
        google: { sub: identity.sub, hd: identity.hd },
      });
    } catch (e) {
      const err = e as Error & { code?: string; status?: number };
      const status = err.status ?? 401;
      res.status(status).json({
        error: err.code ?? "google_auth_failed",
        message: err.message,
      });
    }
  });

  r.get("/me", (req, res) => {
    const person = requirePortalPerson(req, res);
    if (!person) return;
    res.json({
      person: { id: person.id, name: person.name, email: person.email, role_group: person.role_group },
      vault: store.vaultStatus(person.id),
      connected: store.connectedStatus(person.id),
      can_connect: { google: googleConnectAvailable(), slack_user: slackConnectAvailable() },
      mandate: store.mandates.get(person.id),
      devices: [...store.devices.values()]
        .filter((d) => d.person_id === person.id)
        .map((d) => ({ id: d.id, firmware_version: d.firmware_version, last_heartbeat_at: d.last_heartbeat_at })),
      note: "Connect Google Calendar and Slack from this portal. Tokens are stored in your vault.",
    });
  });

  r.put("/vault", (req, res) => {
    const person = requirePortalPerson(req, res);
    if (!person) return;
    const body = (req.body ?? {}) as Record<string, string>;
    const patch: Record<string, string | undefined> = {};
    for (const key of MemoryStore.PASTEABLE_SERVICES) {
      if (body[key] !== undefined) patch[key] = body[key];
    }
    const vault = store.setVaultTokens(person.id, patch);
    res.json({ ok: true, vault });
  });

  r.delete("/vault/:service", (req, res) => {
    const person = requirePortalPerson(req, res);
    if (!person) return;
    const service = req.params.service;
    if (!(MemoryStore.PASTEABLE_SERVICES as readonly string[]).includes(service)) {
      return res.status(400).json({ error: "unknown vault service" });
    }
    const vault = store.setVaultTokens(person.id, { [service]: "" });
    res.json({ ok: true, vault });
  });

  /** Google Calendar: the portal's GIS code popup posts its authorization code here. */
  r.post("/google/connect", async (req, res) => {
    const person = requirePortalPerson(req, res);
    if (!person) return;
    if (!googleConnectAvailable()) {
      return res.status(503).json({ error: "not_configured", message: "Calendar connect needs HAND_GOOGLE_CLIENT_SECRET on the gateway." });
    }
    const code = String((req.body as { code?: string })?.code ?? "");
    if (!code) return res.status(400).json({ error: "code_required" });
    try {
      store.setVaultSecret(person.id, "google", await exchangeGoogleCode(code, person.email));
      res.json({ ok: true, connected: store.connectedStatus(person.id) });
    } catch (e) {
      sendConnectError(res, e);
    }
  });

  r.delete("/google", async (req, res) => {
    const person = requirePortalPerson(req, res);
    if (!person) return;
    const token = store.vault.get(person.id)?.google;
    if (token) await revokeGoogle(token);
    store.setVaultSecret(person.id, "google", null);
    res.json({ ok: true, connected: store.connectedStatus(person.id) });
  });

  /** Slack: returns the authorize URL; the browser goes there and Slack comes back to /slack/callback. */
  r.post("/slack/start", (req, res) => {
    const person = requirePortalPerson(req, res);
    if (!person) return;
    if (!slackConnectAvailable()) {
      return res.status(503).json({ error: "not_configured", message: "Slack connect needs HAND_SLACK_CLIENT_ID and HAND_SLACK_CLIENT_SECRET on the gateway." });
    }
    res.json({ url: slackAuthorizeUrl(person.id, person.email) });
  });

  r.get("/slack/callback", async (req, res) => {
    const back = (status: string, message?: string) =>
      res.redirect(`${config.portalUrl}/?slack=${status}${message ? `&message=${encodeURIComponent(message)}` : ""}`);
    const state = takeSlackState(String(req.query.state ?? ""));
    if (!state) return back("error", "That Slack link expired. Try again.");
    if (req.query.error) return back("error", `Slack said ${String(req.query.error)}.`);
    try {
      store.setVaultSecret(state.personId, "slack_user", await exchangeSlackCode(String(req.query.code ?? ""), state.email));
      back("connected");
    } catch (e) {
      back("error", e instanceof Error ? e.message : String(e));
    }
  });

  r.delete("/slack", (req, res) => {
    const person = requirePortalPerson(req, res);
    if (!person) return;
    store.setVaultSecret(person.id, "slack_user", null);
    res.json({ ok: true, connected: store.connectedStatus(person.id) });
  });

  return r;
}

function sendConnectError(res: { status: (n: number) => { json: (b: unknown) => void } }, e: unknown): void {
  if (e instanceof ConnectError) {
    res.status(e.status).json({ error: e.code, message: e.message });
    return;
  }
  res.status(502).json({ error: "connect_failed", message: e instanceof Error ? e.message : String(e) });
}

function requirePortalPerson(
  req: { headers: { authorization?: string } },
  res: { status: (n: number) => { json: (b: unknown) => void } },
) {
  const header = req.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) {
    res.status(401).json({ error: "missing_token" });
    return undefined;
  }
  const person = store.personForPortalToken(token);
  if (!person) {
    res.status(401).json({ error: "invalid_token" });
    return undefined;
  }
  return person;
}
