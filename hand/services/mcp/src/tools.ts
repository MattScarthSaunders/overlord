import {
  checkCommerceAmount,
  checkMeteredMinutes,
  compactDescription,
  compactSchema,
  getToolDef,
  toolPolicy,
  type Channel,
  type Mandate,
  type ToolTier,
} from "@hand/protocol";
import { config } from "./config.js";
import {
  callUpstreamTool,
  listUpstreamTools,
  spokenFromMcpResult,
  type McpTool,
  McpHttpError,
} from "./http-mcp-client.js";
import { LOCAL_TOOL_DEFS, runLocalTool } from "./local-tools.js";
import {
  SLACK_TOOL_DEFS,
  SLACK_USER_TOOL_DEFS,
  messagePerson,
  parseSlackUserCred,
  runSlackUserTool,
  slackConfigured,
} from "./slack.js";
import { CALENDAR_TOOL_DEFS, calendarConfigured, runCalendarTool } from "./calendar.js";
import { createPending, takePending } from "./pending.js";
import { handData, type PersonView } from "./hand-data.js";

type CatalogTool = {
  name: string;
  description: string;
  flags: string[];
  inputSchema: Record<string, unknown>;
  /** From toolPolicy: offered every turn, or only after hand.find_tools. */
  tier?: ToolTier;
  /** Runs only after the person says yes. */
  confirm?: boolean;
  upstream?: "wiki";
  /** Upstream tool id (without Igor namespace). */
  remoteName?: string;
};

/** Igor name → remote wiki MCP tool name. */
const WIKI_REMOTE: Record<string, string> = {
  "wiki.search": "wiki_search",
  "wiki.read": "wiki_read",
  "wiki.edit": "wiki_edit",
  "wiki.today": "wiki_today",
};

const wikiCache = new Map<string, { at: number; tools: McpTool[] }>();
const CACHE_MS = 5 * 60_000;

type ToolResult = {
  spoken: string;
  trace_id: string;
  result: unknown;
  refused?: boolean;
  /** Set when the tool is waiting for the person's yes. */
  pending?: { id: string; summary: string; expires_at: number };
};

/**
 * Every tool this person can use, with the policy applied: denied tools are gone,
 * schemas are compacted, and each tool says whether it is core or deferred.
 */
export async function listAggregatedTools(
  credentials: Record<string, string>,
  opts: { allOptional?: boolean } = {},
): Promise<CatalogTool[]> {
  const all = await listRawTools(credentials, opts.allOptional ?? false);
  return all.flatMap((t) => {
    const policy = toolPolicy(t.name);
    if (policy.deny) return [];
    return [
      {
        ...t,
        description: compactDescription(t.description),
        inputSchema: compactSchema(t.inputSchema) as Record<string, unknown>,
        tier: policy.tier,
        confirm: policy.confirm ?? false,
      },
    ];
  });
}

/** `allOptional` lists Calendar and Slack-reading tools whatever is connected (for the eval catalogue). */
async function listRawTools(credentials: Record<string, string>, allOptional: boolean): Promise<CatalogTool[]> {
  const local: CatalogTool[] = LOCAL_TOOL_DEFS.map((t) => ({
    name: t.name,
    description: t.description,
    flags: [],
    inputSchema: t.inputSchema as Record<string, unknown>,
  }));

  const wiki = await listWikiTools();

  const asCatalog = (defs: readonly { name: string; description: string; inputSchema: unknown }[]): CatalogTool[] =>
    defs.map((t) => ({
      name: t.name,
      description: t.description,
      flags: [],
      inputSchema: t.inputSchema as Record<string, unknown>,
    }));
  const slack = [
    ...(allOptional || slackConfigured() ? asCatalog(SLACK_TOOL_DEFS) : []),
    ...(allOptional || parseSlackUserCred(credentials.slack_user) ? asCatalog(SLACK_USER_TOOL_DEFS) : []),
  ];
  const calendar = allOptional || (calendarConfigured() && credentials.google) ? asCatalog(CALENDAR_TOOL_DEFS) : [];

  return [...local, ...calendar, ...slack, ...wiki];
}

async function listWikiTools(): Promise<CatalogTool[]> {
  if (!config.wikiMcpUrl || !config.wikiToken.trim()) return [];
  const key = config.wikiToken.slice(0, 12);
  const hit = wikiCache.get(key);
  const toCatalog = (tools: McpTool[]): CatalogTool[] => {
    const byRemote = new Map(tools.map((t) => [t.name, t]));
    return Object.entries(WIKI_REMOTE).flatMap(([handName, remote]) => {
      const t = byRemote.get(remote);
      if (!t) return [];
      const protocol = getToolDef(handName);
      return [
        {
          name: handName,
          description: t.description ?? protocol?.description ?? handName,
          flags: protocol?.flags ?? [],
          inputSchema: (t.inputSchema
            ?? protocol?.inputSchema
            ?? { type: "object", properties: {} }) as Record<string, unknown>,
          upstream: "wiki" as const,
          remoteName: remote,
        },
      ];
    });
  };

  if (hit && Date.now() - hit.at < CACHE_MS) return toCatalog(hit.tools);
  try {
    const tools = await listUpstreamTools(config.wikiMcpUrl, config.wikiToken);
    wikiCache.set(key, { at: Date.now(), tools });
    return toCatalog(tools);
  } catch (err) {
    console.warn("[mcp] wiki tools/list failed", err);
    return [];
  }
}

export async function executeTool(opts: {
  person_id: string;
  tool: string;
  args: Record<string, unknown>;
  credentials: Record<string, string>;
  channel?: Channel;
  /** Only confirmPending sets this. */
  confirmed?: boolean;
}): Promise<ToolResult> {
  const trace_id = `trace_${crypto.randomUUID().slice(0, 8)}`;
  const ctx = await loadPersonContext(opts.person_id);
  const policy = toolPolicy(opts.tool);
  // The model cannot approve its own actions; a confirm argument means nothing.
  const { confirm: _ignored, ...args } = opts.args;

  if (policy.deny) {
    return refuse(trace_id, `${opts.tool} is not available through Igor.`, "denied");
  }

  const local = await runLocalTool(opts.tool, args, {
    personId: opts.person_id,
    mandate: ctx.mandate,
    prefs: ctx.prefs,
    ownership: ctx.ownership,
    memories: ctx.memories,
    credentials: opts.credentials,
    deferredTools: async () => (await listAggregatedTools(opts.credentials)).filter((t) => t.tier === "deferred"),
  });
  if (local) {
    return { spoken: local.spoken, trace_id, result: local.data, ...(local.refused ? { refused: true } : {}) };
  }

  const mandateCheck = checkMandate(opts.tool, args, ctx.mandate, policy.metered ?? false);
  if (!mandateCheck.ok) return refuse(trace_id, mandateCheck.reason, "mandate");

  if (policy.confirm && !opts.confirmed) {
    const action = await createPending({ person_id: opts.person_id, tool: opts.tool, args, channel: opts.channel });
    return {
      spoken: `Waiting for a yes to ${action.summary}.`,
      trace_id,
      result: {
        status: "awaiting_confirmation",
        action: action.summary,
        note: "Nothing has happened yet. Ask the person a short yes-or-no question about exactly this, then stop. It runs when they say yes.",
      },
      pending: { id: action.id, summary: action.summary, expires_at: action.expires_at },
    };
  }

  if (policy.metered && ctx.mandate) {
    await recordUsage(opts.person_id, Number(args.browser_minutes_estimate ?? 10) || 10);
  }

  if (opts.tool.startsWith("calendar.")) {
    const r = await runCalendarTool({
      tool: opts.tool,
      args,
      refreshToken: opts.credentials.google,
      tz: ctx.prefs.timezone,
      externalSend: ctx.mandate?.limits.external_send ?? false,
    });
    return { ...r, trace_id };
  }

  if (opts.tool === "slack.message_me") {
    return messageMe(ctx.person?.email, args, trace_id);
  }

  if (opts.tool.startsWith("slack.")) {
    return { ...(await runSlackUserTool(opts.tool, args, opts.credentials.slack_user)), trace_id };
  }

  if (opts.tool.startsWith("wiki.")) {
    return forwardWiki(opts.tool, args, trace_id);
  }

  // Remaining catalogue stubs (fleet / commerce / workplace) until those MCPs are wired.
  if (getToolDef(opts.tool)) {
    return refuse(trace_id, `${opts.tool} is not connected to a live MCP yet.`, "upstream_not_configured");
  }

  return refuse(trace_id, `I do not know the tool ${opts.tool}.`, "unknown_tool");
}

/** Run an action the person has just said yes to. */
export async function confirmPending(opts: {
  person_id: string;
  pending_id: string;
  credentials: Record<string, string>;
}): Promise<ToolResult & { tool?: string; summary?: string }> {
  const trace_id = `trace_${crypto.randomUUID().slice(0, 8)}`;
  const taken = await takePending(opts.pending_id, opts.person_id);
  if (!taken.ok) {
    return refuse(
      trace_id,
      taken.reason === "expired" ? "That confirmation timed out, so nothing was done." : "There is nothing waiting for a yes.",
      `pending_${taken.reason}`,
    );
  }
  const { action } = taken;
  const result = await executeTool({
    person_id: opts.person_id,
    tool: action.tool,
    args: action.args,
    credentials: opts.credentials,
    confirmed: true,
  });
  return { ...result, tool: action.tool, summary: action.summary };
}

export async function cancelPending(personId: string, pendingId: string): Promise<boolean> {
  return (await takePending(pendingId, personId)).ok;
}

function refuse(trace_id: string, spoken: string, code: string): ToolResult {
  return { spoken, trace_id, result: { error: code, refused: true, reason: spoken }, refused: true };
}

function checkMandate(
  tool: string,
  args: Record<string, unknown>,
  mandate: Mandate | null,
  metered: boolean,
): { ok: true } | { ok: false; reason: string } {
  if (!mandate) return { ok: true };
  if (metered) {
    const check = checkMeteredMinutes(mandate, Number(args.browser_minutes_estimate ?? 10) || 10);
    if (!check.ok) return check;
  }
  if (getToolDef(tool)?.flags.includes("money")) {
    const amount = Number(args.amount_gbp ?? 0);
    if (amount > 0) {
      const check = checkCommerceAmount(mandate, amount);
      if (!check.ok) return check;
    }
  }
  if ((tool === "workplace.slack_send" || tool === "slack.send_message") && !mandate.limits.external_send) {
    return { ok: false, reason: "External send is off on your mandate. I can draft instead." };
  }
  return { ok: true };
}

async function recordUsage(personId: string, minutes: number): Promise<void> {
  await handData().recordUsage(personId, minutes).catch(() => undefined);
}

async function forwardWiki(
  tool: string,
  args: Record<string, unknown>,
  trace_id: string,
): Promise<{ spoken: string; trace_id: string; result: unknown; refused?: boolean }> {
  if (!config.wikiToken.trim() || !config.wikiMcpUrl) {
    return {
      spoken: "The wiki is not configured on this Igor instance.",
      trace_id,
      result: { error: "wiki_not_configured" },
      refused: true,
    };
  }

  const remoteName = WIKI_REMOTE[tool]
    ?? (tool.includes(".") ? `wiki_${tool.split(".").slice(1).join("_")}` : tool);

  try {
    const result = await callUpstreamTool({
      url: config.wikiMcpUrl,
      bearerToken: config.wikiToken,
      name: remoteName,
      arguments: args,
    });
    const spoken = spokenFromMcpResult(result);
    if (
      /GitHub API\s*401|Bad credentials/i.test(spoken)
      || (result as { isError?: boolean })?.isError
        && /GitHub|Bad credentials/i.test(spoken)
    ) {
      return {
        spoken:
          "The wiki service is up, but its GitHub credentials are invalid. That is a platform fix — not something to paste in setup.",
        trace_id,
        result,
        refused: true,
      };
    }
    const linked = withWikiUrls(result);
    return { spoken: spokenFromMcpResult(linked), trace_id, result: linked };
  } catch (err) {
    const msg =
      err instanceof McpHttpError
        ? err.message
        : err instanceof Error
          ? err.message
          : String(err);
    console.warn(`[mcp] ${tool} → ${remoteName} failed`, msg);
    return {
      spoken: `That wiki call failed: ${msg}`,
      trace_id,
      result: { error: msg, status: err instanceof McpHttpError ? err.status : undefined },
      refused: true,
    };
  }
}

async function messageMe(
  email: string | undefined,
  args: Record<string, unknown>,
  trace_id: string,
): Promise<{ spoken: string; trace_id: string; result: unknown; refused?: boolean }> {
  const text = String(args.text ?? "").trim();
  if (!slackConfigured()) {
    return {
      spoken: "Slack is not configured on this Igor instance.",
      trace_id,
      result: { error: "slack_not_configured" },
      refused: true,
    };
  }
  if (!email || !text) {
    return {
      spoken: !email ? "I do not know your email, so I cannot find you on Slack." : "There was nothing to send.",
      trace_id,
      result: { error: !email ? "missing_email" : "empty_text" },
      refused: true,
    };
  }
  try {
    const sent = await messagePerson({ email, text });
    return { spoken: "Sent you a Slack message.", trace_id, result: { ok: true, ...sent } };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn("[mcp] slack.message_me failed", msg);
    return {
      spoken: /users_not_found/.test(msg)
        ? "I could not find you on Slack by your email."
        : `That Slack message failed: ${msg}`,
      trace_id,
      result: { error: msg },
      refused: true,
    };
  }
}

/**
 * The wiki MCP returns repo paths. Add the browser URL beside each
 * path so Igor can Slack real links instead of guessing them.
 */
function withWikiUrls(result: unknown): unknown {
  const content = (result as { content?: { type: string; text?: string }[] })?.content;
  if (!Array.isArray(content)) return result;
  const urlFor = (path: string) =>
    `${config.wikiSiteUrl.replace(/\/$/, "")}/${path.replace(/(^|\/)index\.md$/, "$1").replace(/\.md$/, "")}`;
  const link = (o: unknown) => {
    if (o && typeof o === "object" && typeof (o as { path?: unknown }).path === "string") {
      (o as { url?: string }).url = urlFor((o as { path: string }).path);
    }
  };
  return {
    ...(result as object),
    content: content.map((c) => {
      if (c.type !== "text" || !c.text) return c;
      try {
        const data = JSON.parse(c.text) as { results?: unknown[] };
        link(data);
        for (const item of data.results ?? []) link(item);
        return { ...c, text: JSON.stringify(data, null, 2) };
      } catch {
        return c;
      }
    }),
  };
}

async function loadPersonContext(personId: string): Promise<PersonView> {
  return handData().person(personId);
}
