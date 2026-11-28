import { config } from "./config.js";

/**
 * Igor's Slack bot. One shared bot token (HAND_SLACK_BOT_TOKEN) in .env;
 * people are found in the workspace by their Igor email, never pasted IDs.
 * Bot scopes: chat:write, im:write, users:read, users:read.email.
 */

export const SLACK_TOOL_DEFS = [
  {
    name: "slack.message_me",
    description:
      "DM the person on Slack from Igor. For things they need to click, copy or keep: links from tool results, IDs and references, commands, or detail too long to speak. Reaches only this person.",
    inputSchema: {
      type: "object",
      required: ["text"],
      properties: {
        text: {
          type: "string",
          description:
            "Slack mrkdwn. Start with a *bold title* line; links as <url|title>, only URLs taken from tool results; • bullets; no greeting or sign-off; never secrets.",
        },
      },
    },
  },
] as const;

export function slackConfigured(): boolean {
  return Boolean(config.slackBotToken.trim());
}

/** email (lowercased) → Slack user ID */
const userIdByEmail = new Map<string, string>();

export async function messagePerson(opts: {
  email: string;
  text: string;
}): Promise<{ channel: string; ts: string; user_id: string }> {
  const userId = await findUserByEmail(opts.email);
  const dm = await slackApi<{ channel: { id: string } }>("conversations.open", { users: userId });
  const posted = await slackApi<{ channel: string; ts: string }>("chat.postMessage", {
    channel: dm.channel.id,
    text: opts.text,
  });
  return { channel: posted.channel, ts: posted.ts, user_id: userId };
}

async function findUserByEmail(email: string): Promise<string> {
  const key = email.trim().toLowerCase();
  const hit = userIdByEmail.get(key);
  if (hit) return hit;

  try {
    const res = await slackApi<{ user: { id: string } }>(
      "users.lookupByEmail",
      { email: key },
      "GET",
    );
    userIdByEmail.set(key, res.user.id);
    return res.user.id;
  } catch (err) {
    if (!(err instanceof SlackError) || err.code !== "users_not_found") throw err;
  }

  // Email aliases: walk the directory and match profile emails case-insensitively.
  let cursor = "";
  do {
    const page = await slackApi<{
      members: { id: string; deleted?: boolean; is_bot?: boolean; profile?: { email?: string } }[];
      response_metadata?: { next_cursor?: string };
    }>("users.list", { limit: "200", ...(cursor ? { cursor } : {}) }, "GET");
    for (const m of page.members) {
      const e = m.profile?.email?.toLowerCase();
      if (e && !m.deleted && !m.is_bot) userIdByEmail.set(e, m.id);
    }
    const found = userIdByEmail.get(key);
    if (found) return found;
    cursor = page.response_metadata?.next_cursor ?? "";
  } while (cursor);

  throw new SlackError("users_not_found", `No Slack user has the email ${email}`);
}

export class SlackError extends Error {
  constructor(
    readonly code: string,
    message = code,
  ) {
    super(message);
    this.name = "SlackError";
  }
}

async function slackApi<T>(
  method: string,
  params: Record<string, string>,
  verb: "GET" | "POST" = "POST",
): Promise<T> {
  const url = new URL(`https://slack.com/api/${method}`);
  const init: RequestInit = {
    method: verb,
    headers: { authorization: `Bearer ${config.slackBotToken}` },
  };
  if (verb === "GET") {
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  } else {
    init.headers = { ...init.headers, "content-type": "application/json; charset=utf-8" };
    init.body = JSON.stringify(params);
  }
  const res = await fetch(url, init);
  const json = (await res.json()) as { ok: boolean; error?: string; needed?: string } & T;
  if (!json.ok) {
    const code = json.error ?? `http_${res.status}`;
    throw new SlackError(code, json.needed ? `${code} (needs ${json.needed})` : code);
  }
  return json;
}

/**
 * Reading the person's own Slack, with the user token they granted at the portal
 * (vault key "slack_user", JSON { token, user_id }). Read-only: sending stays with
 * the Igor bot, and only ever to the person.
 */
export const SLACK_USER_TOOL_DEFS = [
  {
    name: "slack.mentions",
    description: "Recent Slack messages that @mention the person, newest first. Use for \"anything for me on Slack?\" or \"who's been asking for me?\".",
    inputSchema: {
      type: "object",
      properties: { hours: { type: "number", description: "How far back. Default 24." } },
    },
  },
  {
    name: "slack.recent_dms",
    description: "Direct messages other people sent the person recently.",
    inputSchema: {
      type: "object",
      properties: { hours: { type: "number", description: "How far back. Default 24." } },
    },
  },
  {
    name: "slack.search",
    description: "Search the Slack messages the person can see. Supports Slack search modifiers like from:@name, in:#channel, after:2026-11-01.",
    inputSchema: {
      type: "object",
      required: ["query"],
      properties: {
        query: { type: "string" },
        count: { type: "number", description: "Default 8, at most 20" },
      },
    },
  },
] as const;

export type SlackUserCred = { token: string; user_id: string };

export function parseSlackUserCred(raw: string | undefined): SlackUserCred | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as SlackUserCred;
    return v.token && v.user_id ? v : null;
  } catch {
    return null;
  }
}

export interface SlackMessage {
  from: string;
  where: string;
  text: string;
  /** ISO time. */
  at: string;
  link?: string;
}

const nameCache = new Map<string, string>();

async function userName(token: string, id: string): Promise<string> {
  const hit = nameCache.get(id);
  if (hit) return hit;
  try {
    const r = await slackApiAs<{ user: { real_name?: string; name?: string; profile?: { display_name?: string } } }>(
      token,
      "users.info",
      { user: id },
    );
    const n = r.user.profile?.display_name || r.user.real_name || r.user.name || id;
    nameCache.set(id, n);
    return n;
  } catch {
    return id;
  }
}

/** Slack's <@U123>, <#C1|name> and <url|label> markup as plain words. */
async function plain(token: string, text: string): Promise<string> {
  let out = text;
  for (const m of text.matchAll(/<@([UW][A-Z0-9]+)>/g)) out = out.replace(m[0], `@${await userName(token, m[1]!)}`);
  out = out
    .replace(/<#[A-Z0-9]+\|([^>]+)>/g, "#$1")
    .replace(/<([^|>]+)\|([^>]+)>/g, "$2")
    .replace(/<(https?:[^>]+)>/g, "$1");
  return out.length > 280 ? `${out.slice(0, 277)}…` : out;
}

interface SearchMatch {
  ts: string;
  text: string;
  user?: string;
  username?: string;
  permalink?: string;
  channel?: { id: string; name?: string; is_im?: boolean };
}

async function search(cred: SlackUserCred, query: string, count: number): Promise<SlackMessage[]> {
  const r = await slackApiAs<{ messages: { matches: SearchMatch[] } }>(cred.token, "search.messages", {
    query,
    count: String(count),
    sort: "timestamp",
    sort_dir: "desc",
  });
  return Promise.all(
    (r.messages.matches ?? []).map(async (m) => ({
      from: m.user ? await userName(cred.token, m.user) : (m.username ?? "someone"),
      where: m.channel?.is_im ? "DM" : `#${m.channel?.name ?? "channel"}`,
      text: await plain(cred.token, m.text),
      at: new Date(Number(m.ts) * 1000).toISOString(),
      link: m.permalink,
    })),
  );
}

export async function runSlackUserTool(tool: string, args: Record<string, unknown>, raw: string | undefined): Promise<{ spoken: string; result: unknown; refused?: boolean }> {
  const cred = parseSlackUserCred(raw);
  if (!cred) {
    return {
      spoken: `I can't read your Slack yet. Connect Slack at ${config.setupHint}, then ask again.`,
      result: { error: "missing_credential", missing: "slack_user" },
      refused: true,
    };
  }
  const hours = Math.min(24 * 14, Math.max(1, Number(args.hours ?? 24) || 24));
  const after = new Date(Date.now() - hours * 3600_000);
  // Slack's after: is a whole day and exclusive, so search a day early and filter.
  const afterDay = new Date(after.getTime() - 24 * 3600_000).toISOString().slice(0, 10);
  try {
    switch (tool) {
      case "slack.mentions": {
        const found = (await search(cred, `<@${cred.user_id}> after:${afterDay}`, 20)).filter((m) => new Date(m.at) >= after);
        return { spoken: found.length ? `${found.length} mentions.` : "No mentions.", result: { hours, mentions: found.slice(0, 10) } };
      }
      case "slack.search": {
        const q = String(args.query ?? "").trim();
        if (!q) return { spoken: "What should I search for?", result: { error: "query_required" }, refused: true };
        const found = await search(cred, q, Math.min(20, Number(args.count ?? 8) || 8));
        return { spoken: found.length ? `${found.length} messages.` : "Nothing found.", result: { query: q, messages: found } };
      }
      case "slack.recent_dms": {
        const ims = await slackApiAs<{ channels: { id: string; user?: string }[] }>(cred.token, "users.conversations", {
          types: "im",
          exclude_archived: "true",
          limit: "100",
        });
        const oldest = String(after.getTime() / 1000);
        const recent: SlackMessage[] = [];
        // Most people have dozens of DMs; the first thirty cover anyone active.
        await Promise.all(
          ims.channels.slice(0, 30).map(async (c) => {
            if (!c.user || c.user === cred.user_id) return;
            try {
              const h = await slackApiAs<{ messages: { ts: string; text: string; user?: string; bot_id?: string }[] }>(
                cred.token,
                "conversations.history",
                { channel: c.id, oldest, limit: "5" },
              );
              for (const m of h.messages) {
                if (m.user !== c.user || m.bot_id) continue;
                recent.push({
                  from: await userName(cred.token, c.user),
                  where: "DM",
                  text: await plain(cred.token, m.text),
                  at: new Date(Number(m.ts) * 1000).toISOString(),
                });
              }
            } catch {
              /* a DM we cannot read is not worth failing the rest for */
            }
          }),
        );
        recent.sort((a, b) => b.at.localeCompare(a.at));
        return { spoken: recent.length ? `${recent.length} DMs.` : "No DMs.", result: { hours, dms: recent.slice(0, 12) } };
      }
      default:
        return { spoken: `I don't know ${tool}.`, result: { error: "unknown_tool" }, refused: true };
    }
  } catch (err) {
    const code = err instanceof SlackError ? err.code : "";
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[mcp] ${tool} failed`, msg);
    const reconnect = /invalid_auth|token_revoked|account_inactive|not_authed|missing_scope/.test(code);
    return {
      spoken: reconnect ? `My access to your Slack has lapsed. Reconnect Slack at ${config.setupHint}.` : `That Slack call failed: ${msg}`,
      result: { error: msg },
      refused: true,
    };
  }
}

/** Mentions and DMs from the last `hours`, for the brief. Null when not connected. */
export async function slackDigest(raw: string | undefined, hours: number): Promise<{ mentions: SlackMessage[]; dms: SlackMessage[] } | null> {
  if (!parseSlackUserCred(raw)) return null;
  const [m, d] = await Promise.all([
    runSlackUserTool("slack.mentions", { hours }, raw),
    runSlackUserTool("slack.recent_dms", { hours }, raw),
  ]);
  return {
    mentions: ((m.result as { mentions?: SlackMessage[] }).mentions ?? []).slice(0, 5),
    dms: ((d.result as { dms?: SlackMessage[] }).dms ?? []).slice(0, 5),
  };
}

async function slackApiAs<T>(token: string, method: string, params: Record<string, string>): Promise<T> {
  const url = new URL(`https://slack.com/api/${method}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  const json = (await res.json()) as { ok: boolean; error?: string; needed?: string } & T;
  if (!json.ok) {
    const code = json.error ?? `http_${res.status}`;
    throw new SlackError(code, json.needed ? `${code} (needs ${json.needed})` : code);
  }
  return json;
}
