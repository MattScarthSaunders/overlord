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
  upstream?: "hotel" | "a3" | "wiki";
  /** Upstream tool id (without Hexi namespace). */
  remoteName?: string;
};

/** Hexi name → remote wiki MCP tool name. */
const WIKI_REMOTE: Record<string, string> = {
  "wiki.search": "wiki_search",
  "wiki.read": "wiki_read",
  "wiki.edit": "wiki_edit",
  "wiki.today": "wiki_today",
};

const hotelCache = new Map<string, { at: number; tools: McpTool[] }>();
const a3Cache = new Map<string, { at: number; tools: McpTool[] }>();
const wikiCache = new Map<string, { at: number; tools: McpTool[] }>();
const CACHE_MS = 5 * 60_000;

/** Alias legacy Hexi names → real Hotel Universe tool names. */
const HOTEL_ALIASES: Record<string, { remote: string; mapArgs?: (a: Record<string, unknown>) => Record<string, unknown> }> = {
  "hotel.search_hotels": {
    remote: "search_hotels",
    mapArgs: (a) => {
      if (a.query) return a;
      const parts = [
        a.near ? `near ${a.near}` : null,
        a.max_gbp != null ? `under £${a.max_gbp}` : null,
        a.check_in ? `check-in ${a.check_in}` : null,
        a.check_out ? `check-out ${a.check_out}` : null,
      ].filter(Boolean);
      return parts.length ? { query: parts.join(", ") } : a;
    },
  },
  "hotel.hotel_details": {
    remote: "get_hotel",
    mapArgs: (a) => ({
      huIds: [String(a.hotel_id ?? a.huId ?? a.id)].filter(Boolean),
      include: a.include ?? ["ai_summary"],
    }),
  },
  "hotel.nearby_poi": {
    remote: "geocode_location",
    mapArgs: (a) => ({ query: String(a.near ?? a.query ?? "") }),
  },
};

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

  const hotel = await listNamespaced("hotel", config.hotelMcpUrl, credentials.hotel, hotelCache);

  const a3 = credentials.a3?.trim()
    ? await listA3Tools(credentials.a3)
    : [];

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

  // Keep legacy hotel.* aliases visible even when upstream uses bare names.
  const aliasExtras: CatalogTool[] = Object.keys(HOTEL_ALIASES)
    .filter((name) => !hotel.some((t) => t.name === name))
    .map((name) => {
      const def = getToolDef(name);
      return {
        name,
        description: def?.description ?? name,
        flags: def?.flags ?? [],
        inputSchema: (def?.inputSchema ?? { type: "object", properties: {} }) as Record<string, unknown>,
        upstream: "hotel" as const,
        remoteName: HOTEL_ALIASES[name]!.remote,
      };
    });

  return [...local, ...calendar, ...slack, ...wiki, ...a3, ...hotel, ...aliasExtras];
}

/** A3 is the org MCP alone, mounted as a3.org.*: it covers every project in the org. */
async function listA3Tools(token: string): Promise<CatalogTool[]> {
  if (!config.a3OrgMcpUrl) return [];
  const key = token.slice(0, 12);
  const hit = a3Cache.get(key);
  const toTools = (tools: McpTool[]) =>
    tools.map((t) => ({
      name: `a3.org.${t.name}`,
      description: t.description ?? t.name,
      flags: [] as string[],
      inputSchema: (t.inputSchema ?? { type: "object", properties: {} }) as Record<string, unknown>,
      upstream: "a3" as const,
      remoteName: t.name,
    }));

  if (hit && Date.now() - hit.at < CACHE_MS) return toTools(hit.tools);
  try {
    const tools = await listUpstreamTools(config.a3OrgMcpUrl, token);
    a3Cache.set(key, { at: Date.now(), tools });
    return toTools(tools);
  } catch (err) {
    console.warn("[mcp] a3.org tools/list failed", err);
    return [];
  }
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

async function listNamespaced(
  ns: "hotel" | "a3",
  url: string,
  token: string | undefined,
  cache: Map<string, { at: number; tools: McpTool[] }>,
): Promise<CatalogTool[]> {
  if (!url || !token?.trim()) return [];
  const key = token.slice(0, 12);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) {
    return hit.tools.map((t) => toCatalog(ns, t));
  }
  try {
    const tools = await listUpstreamTools(url, token);
    cache.set(key, { at: Date.now(), tools });
    return tools.map((t) => toCatalog(ns, t));
  } catch (err) {
    console.warn(`[mcp] ${ns} tools/list failed`, err);
    return [];
  }
}

function toCatalog(ns: "hotel" | "a3", t: McpTool): CatalogTool {
  const name = t.name.includes(".") ? t.name : `${ns}.${t.name}`;
  const protocol = getToolDef(name);
  return {
    name,
    description: t.description ?? name,
    flags: protocol?.flags ?? [],
    inputSchema: (t.inputSchema ?? { type: "object", properties: {} }) as Record<string, unknown>,
    upstream: ns,
    remoteName: t.name.includes(".") ? t.name.split(".").slice(1).join(".") : t.name,
  };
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
    return refuse(trace_id, `${opts.tool} is not available through Hexi.`, "denied");
  }

  const local = await runLocalTool(opts.tool, args, {
    personId: opts.person_id,
    mandate: ctx.mandate,
    prefs: ctx.prefs,
    ownership: ctx.ownership,
    memories: ctx.memories,
    credentials: opts.credentials,
    deferredTools: async () => (await listAggregatedTools(opts.credentials)).filter((t) => t.tier === "deferred"),
    a3Failures: () => a3FailuresLastDay(opts.credentials.a3),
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

  if (opts.tool.startsWith("hotel.") || opts.tool.startsWith("a3.")) {
    return forwardUpstream({ ...opts, args }, trace_id);
  }

  // Remaining fleet stubs (fleet / commerce / workplace) until those MCPs are wired.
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

/** Failed jobs in the last 24 hours, counted by workflow, for the brief. */
async function a3FailuresLastDay(token: string | undefined): Promise<unknown> {
  if (!token?.trim()) return null;
  const r = await forwardA3(
    "a3.org.aggregate_finished_jobs",
    { status: "FAILED", groupBy: ["job.workflowId"], limit: 8, intent: "failed jobs by workflow, last day" },
    token,
    "brief",
  );
  if (r.refused) return { error: r.spoken };
  const rows = extractRows(r.result);
  if (!rows) return { summary: r.spoken.slice(0, 400) };
  const by = rows.map((row) => ({ workflow: String(row["job.workflowId"] ?? "unknown"), failed: Number(row.count ?? 0) }));
  return { failed: by.reduce((a, b) => a + b.failed, 0), by_workflow: by.slice(0, 6) };
}

function extractRows(result: unknown): Record<string, unknown>[] | null {
  const content = (result as { content?: { type: string; text?: string }[] })?.content;
  const structured = (result as { structuredContent?: unknown })?.structuredContent;
  const candidates: unknown[] = [structured];
  for (const c of content ?? []) {
    if (c.type === "text" && c.text) {
      try {
        candidates.push(JSON.parse(c.text));
      } catch {
        /* not JSON */
      }
    }
  }
  for (const c of candidates) {
    if (Array.isArray(c)) return c as Record<string, unknown>[];
    const v = c as { rows?: unknown; jobs?: unknown; items?: unknown; data?: unknown } | null;
    for (const k of ["rows", "jobs", "items", "data"] as const) if (Array.isArray(v?.[k])) return v[k] as Record<string, unknown>[];
  }
  return null;
}

async function forwardWiki(
  tool: string,
  args: Record<string, unknown>,
  trace_id: string,
): Promise<{ spoken: string; trace_id: string; result: unknown; refused?: boolean }> {
  if (!config.wikiToken.trim() || !config.wikiMcpUrl) {
    return {
      spoken: "The UBIO wiki is not configured on this Hexi instance.",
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
    // wiki-api auth to Hexi is fine; GitHub-behind-wiki failures are platform-side.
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
      spoken: "Slack is not configured on this Hexi instance.",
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
 * The wiki MCP returns repo paths ("a3/roadmap.md"). Add the browser URL beside each
 * path so Hexi can Slack real links instead of guessing them.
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
        data.results?.forEach(link);
        return { ...c, text: JSON.stringify(data, null, 2) };
      } catch {
        return c;
      }
    }),
  };
}

async function forwardUpstream(
  opts: {
    tool: string;
    args: Record<string, unknown>;
    credentials: Record<string, string>;
  },
  trace_id: string,
): Promise<{ spoken: string; trace_id: string; result: unknown; refused?: boolean }> {
  const ns = opts.tool.startsWith("a3.") ? "a3" : "hotel";
  const token = ns === "a3" ? opts.credentials.a3 : opts.credentials.hotel;

  if (!token?.trim()) {
    return {
      spoken:
        ns === "a3"
          ? `I need your A3 token first. Open ${config.setupHint}, paste your personal A3 access token, then ask again.`
          : `I need your Hotel Universe key first. Open ${config.setupHint}, paste your API key, then ask again.`,
      trace_id,
      result: { error: "missing_credential", missing: ns === "a3" ? "a3" : "hotel" },
      refused: true,
    };
  }

  if (ns === "a3") {
    return forwardA3(opts.tool, opts.args, token, trace_id);
  }

  return forwardHotel(opts.tool, opts.args, token, trace_id);
}

async function forwardA3(
  tool: string,
  args: Record<string, unknown>,
  token: string,
  trace_id: string,
): Promise<{ spoken: string; trace_id: string; result: unknown; refused?: boolean }> {
  // a3.org.X, or a bare legacy a3.X: both go to the org MCP.
  const remoteName = tool.startsWith("a3.org.") ? tool.slice("a3.org.".length) : tool.slice("a3.".length);
  const url = config.a3OrgMcpUrl;
  if (!url) {
    return {
      spoken: "The A3 org MCP URL is not configured.",
      trace_id,
      result: { error: "org_url_missing" },
      refused: true,
    };
  }

  try {
    const result = await callUpstreamTool({
      url,
      bearerToken: token,
      name: remoteName,
      arguments: args,
    });
    return { spoken: spokenFromMcpResult(result), trace_id, result };
  } catch (err) {
    const msg =
      err instanceof McpHttpError
        ? err.message
        : err instanceof Error
          ? err.message
          : String(err);
    console.warn(`[mcp] a3.org.${remoteName} failed`, msg);
    return {
      spoken: `That A3 call failed: ${msg}`,
      trace_id,
      result: { error: msg, status: err instanceof McpHttpError ? err.status : undefined },
      refused: true,
    };
  }
}

async function forwardHotel(
  tool: string,
  args: Record<string, unknown>,
  token: string,
  trace_id: string,
): Promise<{ spoken: string; trace_id: string; result: unknown; refused?: boolean }> {
  if (!config.hotelMcpUrl) {
    return {
      spoken: "Hotel Universe MCP URL is missing.",
      trace_id,
      result: { error: "upstream_url_missing", ns: "hotel" },
      refused: true,
    };
  }

  const alias = HOTEL_ALIASES[tool];
  const remoteName =
    alias?.remote
    ?? (tool.includes(".") ? tool.split(".").slice(1).join(".") : tool);
  const mapped = alias?.mapArgs ? alias.mapArgs(args) : args;

  try {
    const result = await callUpstreamTool({
      url: config.hotelMcpUrl,
      bearerToken: token,
      name: remoteName,
      arguments: mapped,
    });
    return {
      spoken: spokenFromMcpResult(result),
      trace_id,
      result,
    };
  } catch (err) {
    const msg =
      err instanceof McpHttpError
        ? err.message
        : err instanceof Error
          ? err.message
          : String(err);
    console.warn(`[mcp] hotel.${remoteName} failed`, msg);
    return {
      spoken: `That Hotel Universe call failed: ${msg}`,
      trace_id,
      result: { error: msg, status: err instanceof McpHttpError ? err.status : undefined },
      refused: true,
    };
  }
}

async function loadPersonContext(personId: string): Promise<PersonView> {
  return handData().person(personId);
}
