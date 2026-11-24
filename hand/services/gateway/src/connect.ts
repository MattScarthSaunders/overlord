import { randomBytes } from "node:crypto";
import { config } from "./config.js";

/**
 * Connecting a person's own Google Calendar and Slack from the portal.
 * Both end in a long-lived credential in that person's vault, and both check the
 * account belongs to the signed-in person before anything is stored.
 */

export const GOOGLE_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/calendar.events",
];

/** User-token scopes: read the person's own Slack. Sending stays with the bot. */
export const SLACK_USER_SCOPES = ["search:read", "im:read", "im:history", "users:read", "users:read.email"];

export function googleConnectAvailable(): boolean {
  return Boolean(config.googleClientId && config.googleClientSecret);
}

export function slackConnectAvailable(): boolean {
  return Boolean(config.slackClientId && config.slackClientSecret);
}

export class ConnectError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

/** Exchange a GIS popup authorization code; returns the refresh token for `email`. */
export async function exchangeGoogleCode(code: string, email: string): Promise<string> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.googleClientId,
      client_secret: config.googleClientSecret,
      redirect_uri: "postmessage",
      grant_type: "authorization_code",
    }),
  });
  const json = (await res.json().catch(() => ({}))) as {
    refresh_token?: string;
    id_token?: string;
    scope?: string;
    error?: string;
    error_description?: string;
  };
  if (!res.ok) throw new ConnectError(json.error ?? "google_exchange_failed", json.error_description ?? `Google ${res.status}`, 502);
  const tokenEmail = emailFromIdToken(json.id_token);
  if (!tokenEmail || !samePerson(tokenEmail, email)) {
    throw new ConnectError("wrong_account", `That Google account is ${tokenEmail ?? "unknown"}, not ${email}.`, 403);
  }
  if (!json.scope?.includes("calendar.events")) {
    throw new ConnectError("scope_missing", "Calendar access was not granted. Tick the calendar box and try again.");
  }
  if (!json.refresh_token) {
    throw new ConnectError("no_refresh_token", "Google did not return offline access. Remove Hexi from your Google account's third-party access and connect again.");
  }
  return json.refresh_token;
}

export async function revokeGoogle(refreshToken: string): Promise<void> {
  await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(refreshToken)}`, { method: "POST" }).catch(() => undefined);
}

/** Same address, or the same name at two of UBIO's own domains (mg@ub.io = mg@ubio.ai). */
function samePerson(a: string, b: string): boolean {
  const [la, da] = a.toLowerCase().split("@");
  const [lb, db] = b.toLowerCase().split("@");
  if (!la || !lb || !da || !db) return false;
  if (la !== lb) return false;
  return da === db || (config.googleAllowedDomains.includes(da) && config.googleAllowedDomains.includes(db));
}

function emailFromIdToken(idToken?: string): string | null {
  if (!idToken) return null;
  try {
    const payload = JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8")) as { email?: string };
    return payload.email?.toLowerCase() ?? null;
  } catch {
    return null;
  }
}

/** Slack OAuth state → person, valid for ten minutes. */
const slackStates = new Map<string, { personId: string; email: string; at: number }>();

export function slackRedirectUri(): string {
  return `${config.publicApiUrl}/portal/slack/callback`;
}

export function slackAuthorizeUrl(personId: string, email: string): string {
  const now = Date.now();
  for (const [k, v] of slackStates) if (now - v.at > 10 * 60_000) slackStates.delete(k);
  const state = randomBytes(18).toString("base64url");
  slackStates.set(state, { personId, email, at: now });
  const url = new URL("https://slack.com/oauth/v2/authorize");
  url.searchParams.set("client_id", config.slackClientId);
  url.searchParams.set("user_scope", SLACK_USER_SCOPES.join(","));
  url.searchParams.set("redirect_uri", slackRedirectUri());
  url.searchParams.set("state", state);
  return url.toString();
}

export function takeSlackState(state: string): { personId: string; email: string } | null {
  const hit = slackStates.get(state);
  slackStates.delete(state);
  if (!hit || Date.now() - hit.at > 10 * 60_000) return null;
  return hit;
}

/** Returns the vault value: the user token and Slack user id, as JSON. */
export async function exchangeSlackCode(code: string, email: string): Promise<string> {
  const res = await fetch("https://slack.com/api/oauth.v2.access", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.slackClientId,
      client_secret: config.slackClientSecret,
      redirect_uri: slackRedirectUri(),
    }),
  });
  const json = (await res.json()) as {
    ok: boolean;
    error?: string;
    authed_user?: { id?: string; access_token?: string };
  };
  const token = json.authed_user?.access_token;
  const userId = json.authed_user?.id;
  if (!json.ok || !token || !userId) throw new ConnectError(json.error ?? "slack_exchange_failed", `Slack said ${json.error ?? "no user token"}.`, 502);

  const info = await fetch(`https://slack.com/api/users.info?user=${encodeURIComponent(userId)}`, {
    headers: { authorization: `Bearer ${token}` },
  }).then((r) => r.json() as Promise<{ ok: boolean; user?: { profile?: { email?: string } } }>);
  const slackEmail = info.user?.profile?.email?.toLowerCase();
  if (!slackEmail || !samePerson(slackEmail, email)) {
    throw new ConnectError("wrong_account", `That Slack account is ${slackEmail ?? "unknown"}, not ${email}.`, 403);
  }
  return JSON.stringify({ token, user_id: userId });
}
