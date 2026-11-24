/**
 * How Hexi treats each tool, decided by name so it covers upstream MCP tools Hexi
 * does not define itself. Shared by the MCP aggregator (which enforces it) and the
 * agent's evals (which simulate it).
 *
 *   deny     never offered to the model and refused if called (admin / credential tools)
 *   confirm  runs only after the person says yes; the model cannot confirm for them
 *   metered  counts against the mandate's browser minutes
 *   tier     "core" tools are offered every turn; "deferred" ones only after
 *            hand.find_tools has surfaced them, which keeps every request small
 */

export type ToolTier = "core" | "deferred";

export interface ToolPolicy {
  deny?: true;
  confirm?: true;
  metered?: true;
  tier: ToolTier;
}

const DENY: RegExp[] = [
  /^a3\.org\.(create_user|delete_user|update_user)$/,
  /^a3\.org\.(create_service_account|issue_service_account_key|revoke_service_account_key|list_service_account_keys|list_service_accounts)$/,
  /^hotel\.(manage_organization|get_billing|contact_support)$/,
];

const CONFIRM: RegExp[] = [
  /^wiki\.edit$/,
  /^a3\.org\.(cancel_job|terminate_dataset_run|publish_project|create_project)$/,
  /^hotel\.(create_list|update_list|manage_exports|manage_direct_pricing)$/,
  /^calendar\.create_event$/,
  /^slack\.send_message$/,
  // Spec tools that move money or cannot be undone.
  /^commerce\.(hold|book|order|cancel)$/,
  /^fleet\.exec$/,
  /^hand\.share_recipe$/,
  /^workplace\.slack_send$/,
];

const METERED: RegExp[] = [
  /^a3\.org\.(create_job|create_job_batch|run_dataset)$/,
  /^a3\.(run_workflow|rerun_failures)$/,
];

const CORE: RegExp[] = [
  /^hand\./,
  /^agent_controller\./,
  /^wiki\./,
  /^slack\./,
  /^calendar\./,
  /^a3\.org\.(get_org_overview|get_projects_health|list_projects|list_workflows|list_sites|query_finished_jobs|query_live_jobs|aggregate_finished_jobs|get_finished_job|get_job_logs|get_failed_inputs|get_jobs_status|get_live_job|wait_for_job|create_job|cancel_job)$/,
  /^hotel\.(search_hotels|get_hotel|geocode_location)$/,
];

export function toolPolicy(name: string): ToolPolicy {
  const tier: ToolTier = CORE.some((r) => r.test(name)) ? "core" : "deferred";
  const policy: ToolPolicy = { tier };
  if (DENY.some((r) => r.test(name))) policy.deny = true;
  if (CONFIRM.some((r) => r.test(name))) policy.confirm = true;
  if (METERED.some((r) => r.test(name))) policy.metered = true;
  return policy;
}

/**
 * How long a pending confirmation stays open, by where the question was asked.
 * The spec's 15 s is from the end of the question; a spoken reply takes a few
 * seconds to say and the button press to answer it, so the device window is 30 s.
 */
export const CONFIRM_TTL_MS = {
  device: 30_000,
  slack: 5 * 60_000,
} as const;

export type Channel = keyof typeof CONFIRM_TTL_MS;

/**
 * A tool schema small enough to send on every request: long descriptions are cut,
 * nested property descriptions shortened, and enums over 40 values dropped
 * (the country list on hotel search alone is 3 KB). Nothing structural is removed.
 */
export function compactSchema(schema: unknown, depth = 0): unknown {
  if (Array.isArray(schema)) return schema.map((s) => compactSchema(s, depth + 1));
  if (!schema || typeof schema !== "object") return schema;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema as Record<string, unknown>)) {
    if (key === "$schema" || key === "examples") continue;
    if (key === "enum" && Array.isArray(value) && value.length > 40) continue;
    if (key === "description" && typeof value === "string") {
      out[key] = clip(value, depth === 0 ? 400 : 160);
      continue;
    }
    out[key] = compactSchema(value, depth + 1);
  }
  return out;
}

export function compactDescription(text: string): string {
  return clip(text, 500);
}

function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const stop = cut.lastIndexOf(". ");
  return `${stop > max * 0.6 ? cut.slice(0, stop + 1) : cut.trimEnd()}…`;
}

/**
 * Rank tools for a plain-words need ("hotel price insights", "dataset runs"):
 * every query word found in the name counts double, in the description once.
 */
export function searchTools<T extends { name: string; description: string }>(
  tools: T[],
  query: string,
  limit = 8,
): T[] {
  const words = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2 && !STOP.has(w));
  if (!words.length) return [];
  const stem = (w: string) => w.replace(/(ies|es|s|ing|ed)$/, "");
  const scored = tools.map((t) => {
    const name = t.name.toLowerCase().replace(/[._-]/g, " ");
    const desc = t.description.toLowerCase();
    let score = 0;
    for (const w of words) {
      const s = stem(w);
      if (name.includes(s)) score += 2;
      else if (desc.includes(s)) score += 1;
    }
    return { t, score };
  });
  return scored
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.t);
}

const STOP = new Set(["the", "and", "for", "with", "that", "this", "from", "tool", "tools", "get", "list", "can", "how", "what", "about", "into", "find"]);
