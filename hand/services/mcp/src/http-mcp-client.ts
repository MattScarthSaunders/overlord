/**
 * Minimal Streamable HTTP MCP client (JSON-RPC 2.0 over POST).
 * Handles both application/json and text/event-stream responses.
 */

export type McpTool = {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
};

export class McpHttpError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly body?: unknown,
  ) {
    super(message);
    this.name = "McpHttpError";
  }
}

let rpcId = 1;

export async function mcpRpc<T = unknown>(opts: {
  url: string;
  bearerToken: string;
  method: string;
  params?: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<T> {
  const id = rpcId++;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 45_000);
  try {
    const res = await fetch(opts.url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${opts.bearerToken}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "user-agent": "Hexi/0.1 (UBIO desk agent)",
        "mcp-protocol-version": "2025-03-26",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id,
        method: opts.method,
        params: opts.params ?? {},
      }),
      signal: controller.signal,
    });

    const ctype = res.headers.get("content-type") ?? "";
    const raw = await res.text();
    if (!res.ok) {
      throw new McpHttpError(
        `MCP ${opts.method} failed (${res.status})`,
        res.status,
        raw.slice(0, 500),
      );
    }

    const payload = parseMcpResponse(raw, ctype);
    if (payload.error) {
      const err = payload.error as { message?: string; code?: number; data?: unknown };
      throw new McpHttpError(
        err.message ?? `MCP error ${err.code ?? ""}`.trim(),
        res.status,
        err,
      );
    }
    return payload.result as T;
  } finally {
    clearTimeout(timer);
  }
}

function parseMcpResponse(
  raw: string,
  ctype: string,
): { result?: unknown; error?: unknown } {
  if (ctype.includes("text/event-stream") || raw.includes("\ndata:")) {
    // Last data: line wins (typical for single-response SSE).
    let last: unknown;
    for (const line of raw.split(/\r?\n/)) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      try {
        last = JSON.parse(data);
      } catch {
        /* skip malformed */
      }
    }
    if (last && typeof last === "object") {
      return last as { result?: unknown; error?: unknown };
    }
    throw new McpHttpError("Empty SSE MCP response");
  }

  try {
    return JSON.parse(raw) as { result?: unknown; error?: unknown };
  } catch {
    throw new McpHttpError("Invalid JSON MCP response", undefined, raw.slice(0, 200));
  }
}

export async function listUpstreamTools(
  url: string,
  bearerToken: string,
): Promise<McpTool[]> {
  const result = await mcpRpc<{ tools?: McpTool[] }>({
    url,
    bearerToken,
    method: "tools/list",
  });
  return result.tools ?? [];
}

export async function callUpstreamTool(opts: {
  url: string;
  bearerToken: string;
  name: string;
  arguments: Record<string, unknown>;
}): Promise<unknown> {
  return mcpRpc({
    url: opts.url,
    bearerToken: opts.bearerToken,
    method: "tools/call",
    params: {
      name: opts.name,
      arguments: opts.arguments,
    },
  });
}

/** Pull spoken / text content out of MCP tool results (content array or raw). */
export function spokenFromMcpResult(result: unknown): string {
  if (result == null) return "Done.";
  if (typeof result === "string") return result;

  const r = result as {
    content?: Array<{ type?: string; text?: string }>;
    structuredContent?: unknown;
    isError?: boolean;
  };

  if (Array.isArray(r.content)) {
    const chunks = r.content
      .filter((c) => c?.type === "text" && c.text)
      .map((c) => c.text!);
    if (chunks.length) {
      const joined = chunks.join("\n").trim();
      const maybeJson = tryParseJson(joined);
      if (maybeJson != null) return summarizeStructured(maybeJson);
      return summarizeForSpeech(joined);
    }
  }

  if (r.structuredContent != null) return summarizeStructured(r.structuredContent);
  return summarizeStructured(result);
}

function tryParseJson(text: string): unknown | null {
  const t = text.trim();
  if (!t.startsWith("{") && !t.startsWith("[")) return null;
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
}

function summarizeStructured(data: unknown): string {
  if (data == null) return "Done.";
  if (typeof data === "string") return summarizeForSpeech(data);

  const obj = data as {
    hotels?: Array<{
      preview?: { name?: string; city?: string; country?: string; stars?: number };
      name?: string;
      city?: string;
      huId?: string;
    }>;
    total?: number;
    notices?: string[];
  };

  if (Array.isArray(obj.hotels) && obj.hotels.length) {
    const top = obj.hotels.slice(0, 3).map((h, i) => {
      const name = h.preview?.name ?? h.name ?? h.huId ?? `hotel ${i + 1}`;
      const city = h.preview?.city ?? h.city;
      const stars = h.preview?.stars;
      const bits = [name, city, stars != null ? `${stars} star` : null].filter(Boolean);
      return bits.join(", ");
    });
    const total = typeof obj.total === "number" ? obj.total : obj.hotels.length;
    return `I found ${total.toLocaleString()} hotels. Top picks: ${top.join("; ")}.`;
  }

  try {
    return summarizeForSpeech(JSON.stringify(data));
  } catch {
    return "Done.";
  }
}

function summarizeForSpeech(text: string): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned.length <= 420) return cleaned;
  return `${cleaned.slice(0, 400)}…`;
}
