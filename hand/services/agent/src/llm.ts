import { config } from "./config.js";

export type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  name?: string;
};

export type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type LlmTool = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export type LlmUsage = { prompt_tokens: number; completion_tokens: number; cached_tokens: number };

export type LlmStep = {
  content: string | null;
  tool_calls: ToolCall[];
  model: string;
  usage?: LlmUsage;
  /** ms from request to the first streamed token. */
  first_token_ms?: number;
};

/** A model call that has not finished in this long is abandoned, so a turn never hangs. */
const LLM_TIMEOUT_MS = Number(process.env.HAND_LLM_TIMEOUT_MS ?? 45_000);

function withTimeout(signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(LLM_TIMEOUT_MS);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

export class LlmError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "LlmError";
  }
}

function requestBody(opts: { messages: ChatMessage[]; tools?: LlmTool[]; stream: boolean; model?: string }) {
  const llm = config.llm;
  return {
    model: opts.model ?? llm.model,
    messages: opts.messages,
    tools: opts.tools?.length ? opts.tools : undefined,
    tool_choice: opts.tools?.length ? "auto" : undefined,
    // OpenAI reasoning models take an effort instead of a temperature.
    ...(llm.reasoningEffort ? { reasoning_effort: llm.reasoningEffort } : { temperature: 0.4 }),
    ...(opts.stream ? { stream: true, stream_options: { include_usage: true } } : {}),
  };
}

function headers(): Record<string, string> {
  const llm = config.llm;
  if (!llm.apiKey) {
    throw new LlmError(
      `${llm.provider === "openai" ? "OPENAI_API_KEY" : "OPENROUTER_API_KEY"} is not set. Add it to the repo .env for Hexi to understand chat.`,
    );
  }
  return {
    authorization: `Bearer ${llm.apiKey}`,
    "content-type": "application/json",
    ...(llm.provider === "openrouter" ? { "http-referer": "https://hand.ubio.dev", "x-title": "Hexi" } : {}),
  };
}

export async function chatOnce(opts: { messages: ChatMessage[]; tools?: LlmTool[]; model?: string; signal?: AbortSignal }): Promise<LlmStep> {
  const res = await fetch(`${config.llm.baseUrl}/chat/completions`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify(requestBody({ ...opts, stream: false })),
    signal: withTimeout(opts.signal),
  });
  const json = (await res.json().catch(() => ({}))) as {
    error?: { message?: string };
    model?: string;
    usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } };
    choices?: Array<{ message?: { content?: string | null; tool_calls?: ToolCall[] } }>;
  };
  if (!res.ok) throw new LlmError(json.error?.message ?? `${config.llm.provider} ${res.status}`, res.status);
  const message = json.choices?.[0]?.message;
  return {
    content: message?.content ?? null,
    tool_calls: message?.tool_calls ?? [],
    model: json.model ?? config.llm.model,
    usage: json.usage
      ? {
          prompt_tokens: json.usage.prompt_tokens ?? 0,
          completion_tokens: json.usage.completion_tokens ?? 0,
          cached_tokens: json.usage.prompt_tokens_details?.cached_tokens ?? 0,
        }
      : undefined,
  };
}

/**
 * One model step, streamed. `onText` gets each piece of reply text as it arrives,
 * so speech can start on the first sentence; tool calls are assembled and returned
 * once the step ends.
 */
export async function chatStream(opts: {
  messages: ChatMessage[];
  tools?: LlmTool[];
  model?: string;
  signal?: AbortSignal;
  onText?: (delta: string) => void;
  /** Called once per tool call, as soon as its name has streamed. */
  onToolStart?: (name: string) => void;
}): Promise<LlmStep> {
  const t0 = Date.now();
  const res = await fetch(`${config.llm.baseUrl}/chat/completions`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify(requestBody({ ...opts, stream: true })),
    signal: withTimeout(opts.signal),
  });
  if (!res.ok || !res.body) {
    const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new LlmError(json.error?.message ?? `${config.llm.provider} ${res.status}`, res.status);
  }

  let content = "";
  let model = config.llm.model;
  let usage: LlmUsage | undefined;
  let firstTokenMs: number | undefined;
  const calls: { id: string; name: string; args: string }[] = [];
  const started = new Set<number>();
  const decoder = new TextDecoder();
  let buf = "";

  const handle = (data: string) => {
    if (data === "[DONE]") return;
    let chunk: {
      model?: string;
      error?: { message?: string };
      usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } };
      choices?: Array<{
        delta?: {
          content?: string | null;
          tool_calls?: Array<{ index?: number; id?: string; function?: { name?: string; arguments?: string } }>;
        };
      }>;
    };
    try {
      chunk = JSON.parse(data);
    } catch {
      return;
    }
    if (chunk.error) throw new LlmError(chunk.error.message ?? "stream error");
    if (chunk.model) model = chunk.model;
    if (chunk.usage) {
      usage = {
        prompt_tokens: chunk.usage.prompt_tokens ?? 0,
        completion_tokens: chunk.usage.completion_tokens ?? 0,
        cached_tokens: chunk.usage.prompt_tokens_details?.cached_tokens ?? 0,
      };
    }
    const delta = chunk.choices?.[0]?.delta;
    if (!delta) return;
    if (delta.content) {
      firstTokenMs ??= Date.now() - t0;
      content += delta.content;
      opts.onText?.(delta.content);
    }
    for (const tc of delta.tool_calls ?? []) {
      firstTokenMs ??= Date.now() - t0;
      const i = tc.index ?? calls.length;
      const slot = (calls[i] ??= { id: "", name: "", args: "" });
      if (tc.id) slot.id = tc.id;
      if (tc.function?.name) slot.name += tc.function.name;
      // Names arrive whole in practice; the first arguments chunk means it is complete.
      if (slot.name && !started.has(i) && (tc.function?.arguments !== undefined || tc.function?.name)) {
        started.add(i);
        opts.onToolStart?.(slot.name);
      }
      if (tc.function?.arguments) slot.args += tc.function.arguments;
    }
  };

  for await (const piece of res.body as unknown as AsyncIterable<Uint8Array>) {
    buf += decoder.decode(piece, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line.startsWith("data:")) handle(line.slice(5).trim());
    }
  }
  if (buf.trim().startsWith("data:")) handle(buf.trim().slice(5).trim());

  return {
    content: content || null,
    tool_calls: calls
      .filter((c) => c.name)
      .map((c, i) => ({ id: c.id || `call_${i}`, type: "function" as const, function: { name: c.name, arguments: c.args || "{}" } })),
    model,
    usage,
    first_token_ms: firstTokenMs,
  };
}
