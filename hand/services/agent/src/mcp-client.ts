import { createHash } from "node:crypto";
import type { Channel } from "@hand/protocol";
import { config } from "./config.js";

export type HandTool = {
  name: string;
  description: string;
  flags?: string[];
  inputSchema?: Record<string, unknown>;
  tier?: "core" | "deferred";
  confirm?: boolean;
};

export type ToolResult = {
  spoken: string;
  trace_id: string;
  result: unknown;
  refused?: boolean;
  pending?: { id: string; summary: string; expires_at: number };
  /** On a confirm: the tool that ran. */
  tool?: string;
};

/** What the brain needs from the tool layer. The MCP service in production, a fake in evals. */
export interface ToolHost {
  catalog(): Promise<HandTool[]>;
  call(tool: string, args: Record<string, unknown>): Promise<ToolResult>;
  confirm(pendingId: string): Promise<ToolResult>;
  cancel(pendingId: string): Promise<void>;
}

/**
 * The tool list depends only on which credentials the person has, and the MCP
 * service already caches upstream lists, but asking it costs a round trip and a
 * few hundred ms on a cold upstream. Keep it a minute per credential set.
 */
const catalogCache = new Map<string, { at: number; tools: HandTool[] }>();
const CATALOG_MS = 60_000;

export function mcpHost(opts: { personId: string; credentials: Record<string, string>; channel: Channel }): ToolHost {
  const key = createHash("sha256").update(JSON.stringify(opts.credentials)).digest("hex").slice(0, 24);
  return {
    async catalog() {
      const hit = catalogCache.get(key);
      if (hit && Date.now() - hit.at < CATALOG_MS) return hit.tools;
      const tools = await listMcpTools(opts.credentials);
      if (tools.length) catalogCache.set(key, { at: Date.now(), tools });
      return tools;
    },
    call: (tool, args) =>
      post<ToolResult>("/v1/call", { person_id: opts.personId, tool, args, credentials: opts.credentials, channel: opts.channel }, tool),
    confirm: (pendingId) =>
      post<ToolResult>("/v1/confirm", { person_id: opts.personId, pending_id: pendingId, credentials: opts.credentials }, "confirm"),
    async cancel(pendingId) {
      await post("/v1/cancel", { person_id: opts.personId, pending_id: pendingId }, "cancel");
    },
  };
}

export async function listMcpTools(credentials: Record<string, string>): Promise<HandTool[]> {
  try {
    const res = await fetch(`${config.mcpUrl}/v1/tools`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ credentials }),
    });
    if (!res.ok) {
      console.warn("[agent] tools list failed", res.status);
      return [];
    }
    const json = (await res.json()) as { tools?: HandTool[] };
    return json.tools ?? [];
  } catch (err) {
    console.warn("[agent] tools list failed", err);
    return [];
  }
}

/** Kept for the stub planner. */
export async function callMcpTool(opts: {
  person_id: string;
  tool: string;
  args: Record<string, unknown>;
  credentials: Record<string, string>;
}): Promise<ToolResult> {
  return post<ToolResult>("/v1/call", opts, opts.tool);
}

async function post<T extends ToolResult | unknown>(path: string, body: unknown, label: string): Promise<T> {
  try {
    const res = await fetch(`${config.mcpUrl}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = await res.text();
      return { spoken: `The ${label} call failed: ${err.slice(0, 200)}`, trace_id: `err-${Date.now()}`, result: { error: err }, refused: true } as T;
    }
    return (await res.json()) as T;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { spoken: "My tool service isn't answering.", trace_id: `err-${Date.now()}`, result: { error: msg }, refused: true } as T;
  }
}
