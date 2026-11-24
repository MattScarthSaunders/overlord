import { findPersonByEmail } from "./gateway.js";
import { runTextTurn } from "./runtime.js";

/**
 * Slack as Hexi's second channel: people DM the Hexi bot and the same agent, with
 * the same conversation, mandate and log, answers there. Socket Mode, so the Mac
 * running Hexi needs no public URL; it needs the app-level token (xapp-…) with
 * connections:write, and the bot subscribed to message.im.
 */

const BOT_TOKEN = process.env.HAND_SLACK_BOT_TOKEN ?? "";
const APP_TOKEN = process.env.HAND_SLACK_APP_TOKEN ?? "";

export function slackChannelConfigured(): boolean {
  return Boolean(BOT_TOKEN && APP_TOKEN);
}

export async function slackApi<T>(method: string, params: Record<string, unknown>, token = BOT_TOKEN, verb: "GET" | "POST" = "POST"): Promise<T> {
  const url = new URL(`https://slack.com/api/${method}`);
  const init: RequestInit = { method: verb, headers: { authorization: `Bearer ${token}` } };
  if (verb === "GET") for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  else {
    init.headers = { ...init.headers, "content-type": "application/json; charset=utf-8" };
    init.body = JSON.stringify(params);
  }
  const res = await fetch(url, init);
  const json = (await res.json()) as { ok: boolean; error?: string } & T;
  if (!json.ok) throw new Error(`slack ${method}: ${json.error ?? res.status}`);
  return json;
}

const emailByUser = new Map<string, string>();

async function emailFor(userId: string): Promise<string | null> {
  const hit = emailByUser.get(userId);
  if (hit) return hit;
  const r = await slackApi<{ user: { profile?: { email?: string }; is_bot?: boolean } }>("users.info", { user: userId }, BOT_TOKEN, "GET");
  const email = r.user.is_bot ? null : (r.user.profile?.email?.toLowerCase() ?? null);
  if (email) emailByUser.set(userId, email);
  return email;
}

/** Post to a person's DM with Hexi, found by their Hexi email. */
export async function dmPerson(email: string, text: string): Promise<void> {
  const u = await slackApi<{ user: { id: string } }>("users.lookupByEmail", { email }, BOT_TOKEN, "GET");
  const dm = await slackApi<{ channel: { id: string } }>("conversations.open", { users: u.user.id });
  await slackApi("chat.postMessage", { channel: dm.channel.id, text, unfurl_links: false });
}

interface MessageEvent {
  type: string;
  subtype?: string;
  channel_type?: string;
  channel: string;
  user?: string;
  bot_id?: string;
  text?: string;
  ts: string;
}

const seen = new Set<string>();

export async function handleDm(
  ev: MessageEvent,
  deps: {
    runTextTurn: typeof runTextTurn;
    findPersonByEmail: typeof findPersonByEmail;
    post: (channel: string, text: string) => Promise<void>;
    emailFor: (userId: string) => Promise<string | null>;
  } = { runTextTurn, findPersonByEmail, post: postMessage, emailFor },
): Promise<string | null> {
  if (ev.type !== "message" || ev.channel_type !== "im" || ev.subtype || ev.bot_id || !ev.user || !ev.text?.trim()) return null;
  const key = `${ev.channel}:${ev.ts}`;
  if (seen.has(key)) return null;
  seen.add(key);
  if (seen.size > 1000) for (const k of [...seen].slice(0, 500)) seen.delete(k);

  const email = await deps.emailFor(ev.user).catch(() => null);
  const person = email ? await deps.findPersonByEmail(email) : null;
  if (!person) {
    const reply = "I don't know you yet. Ask a Hexi admin to onboard you, then message me again.";
    await deps.post(ev.channel, reply);
    return reply;
  }
  const text = ev.text.replace(/<@[UW][A-Z0-9]+>/g, "").trim();
  console.log(`[agent] slack DM from ${person.email} «${text.slice(0, 80)}»`);
  const { reply } = await deps.runTextTurn({ person_id: person.id, text, channel: "slack", turn_id: `slack-${ev.ts}` });
  await deps.post(ev.channel, reply || "Done.");
  return reply;
}

async function postMessage(channel: string, text: string): Promise<void> {
  await slackApi("chat.postMessage", { channel, text, unfurl_links: false });
}

/** Connect and stay connected. Returns a stop function. */
export function startSlackSocket(): () => void {
  let stopped = false;
  let ws: WebSocket | null = null;
  let backoff = 1000;

  const connect = async (): Promise<void> => {
    if (stopped) return;
    try {
      const { url } = await slackApi<{ url: string }>("apps.connections.open", {}, APP_TOKEN);
      ws = new WebSocket(url);
      ws.addEventListener("open", () => {
        backoff = 1000;
        console.log("[agent] slack socket connected");
      });
      ws.addEventListener("message", (msg) => {
        let env: { envelope_id?: string; type: string; payload?: { event?: MessageEvent } };
        try {
          env = JSON.parse(String(msg.data));
        } catch {
          return;
        }
        // Ack first: Slack retries anything not acknowledged within three seconds.
        if (env.envelope_id) ws?.send(JSON.stringify({ envelope_id: env.envelope_id }));
        if (env.type === "disconnect") ws?.close();
        if (env.type === "events_api" && env.payload?.event) {
          void handleDm(env.payload.event).catch((err) => console.warn("[agent] slack DM failed", err));
        }
      });
      ws.addEventListener("close", () => {
        ws = null;
        if (!stopped) setTimeout(() => void connect(), backoff);
      });
      ws.addEventListener("error", () => ws?.close());
    } catch (err) {
      console.warn("[agent] slack socket", err instanceof Error ? err.message : err);
      backoff = Math.min(backoff * 2, 60_000);
      setTimeout(() => void connect(), backoff);
    }
  };
  void connect();
  return () => {
    stopped = true;
    ws?.close();
  };
}
