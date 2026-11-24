import type { Channel, FaceUpdate, HexiState } from "@hand/protocol";
import { WAKE_WORD_DISPLAY } from "@hand/brand";
import { config } from "./config.js";
import { classifyAnswer } from "./confirm-words.js";
import { GO_TIME_LINE, isGoTime } from "./go-time.js";
import { stripWake } from "./wake-words.js";
import { buildContext } from "./context.js";
import type { PersonCtx } from "./gateway.js";
import { chatStream, type ChatMessage, type LlmStep, type LlmTool, type LlmUsage } from "./llm.js";
import type { HandTool, ToolHost, ToolResult } from "./mcp-client.js";
import { buildSystemPrompt } from "./prompt.js";
import type { Session } from "./session-core.js";
import { fillerFor, SentenceChunker, STILL_WAITING } from "./speech.js";
import { restrictCaptionMarkdown } from "./caption-md.js";

/**
 * One turn of conversation: the person said something, Hexi answers, using tools
 * as needed. Pure of any device or Slack detail, so the puck, Slack DMs, the
 * morning brief and the evals all run exactly this.
 */

export interface TurnSink {
  /** A finished piece of the reply, in order, as soon as it is ready. */
  say(text: string): void;
  face(update: FaceUpdate): void;
}

export interface TurnInput {
  transcript: string;
  channel: Channel;
  session: Session;
  ctx: PersonCtx;
  host: ToolHost;
  sink: TurnSink;
  signal?: AbortSignal;
  /** The puck's mic was opened by the wake word, not the button. */
  wake?: boolean;
  /** Fixed clock for evals. */
  now?: Date;
}

export interface ToolCallRecord {
  tool: string;
  args: Record<string, unknown>;
  result: ToolResult;
  ms: number;
}

export interface TurnOutcome {
  reply: string;
  calls: ToolCallRecord[];
  /** Messages to add to the session when the turn is kept. */
  messages: ChatMessage[];
  rounds: number;
  /** Set when this turn asked the person to confirm something. */
  asked?: string;
  /** What the person's answer to an earlier question did. */
  answered?: "yes" | "no" | "other" | "expired";
  timing: { first_say_ms?: number; first_token_ms?: number; llm_ms: number; tools_ms: number; total_ms: number };
  usage: LlmUsage;
  cancelled?: boolean;
  /** A wake-word turn that did not start with "hexi": nothing was said or done. */
  silent?: boolean;
  /** Face to keep after the line is spoken (e.g. shades stay until rest viz). */
  settleHexi?: HexiState;
}

/** What the model writes, and nothing else, to stay quiet on a wake-word turn that was not meant for Hexi. */
export const SILENT = "<silent>";

const wire = (name: string) => name.replace(/\./g, "__");
const unwire = (name: string) => name.replace(/__/g, ".");

export async function runTurn(input: TurnInput): Promise<TurnOutcome> {
  const t0 = Date.now();
  const { session, host, sink, channel } = input;
  const timing: TurnOutcome["timing"] = { llm_ms: 0, tools_ms: 0, total_ms: 0 };
  const usage: LlmUsage = { prompt_tokens: 0, completion_tokens: 0, cached_tokens: 0 };
  const calls: ToolCallRecord[] = [];
  const turnMessages: ChatMessage[] = [{ role: "user", content: input.transcript }];
  const spoken: string[] = [];
  const said = new Set<string>();
  let silent = false;
  const say = (text: string) => {
    if (silent) return;
    if (text.includes(SILENT)) {
      // Only a reply that is nothing but the marker counts; never speak the marker itself.
      if (input.wake && !spoken.length && text.replace(SILENT, "").trim() === "") silent = true;
      text = text.replace(SILENT, "");
      if (silent || !text.trim()) return;
    }
    // The model now and then writes its whole reply twice. Never say a sentence twice in a turn.
    const fresh = splitSentences(channel === "slack" ? text.trim() : restrictCaptionMarkdown(text)).filter((sentence) => {
      const key = sentence.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      if (!key || said.has(key)) return false;
      said.add(key);
      return true;
    });
    const clean = fresh.join(" ").trim();
    if (!clean) return;
    timing.first_say_ms ??= Date.now() - t0;
    spoken.push(clean);
    sink.say(clean);
  };
  let answered: TurnOutcome["answered"];
  let asked: string | undefined;

  // 1. An open question from last turn: the person's own words decide it.
  if (session.pending) {
    const p = session.pending;
    session.pending = undefined;
    const answer = p.expires_at < Date.now() ? "expired" : classifyAnswer(input.wake ? stripWake(input.transcript) : input.transcript);
    answered = answer;
    let note: string;
    if (answer === "yes") {
      sink.face({ state: "working", progress: 0.5 });
      const started = Date.now();
      const result = await host.confirm(p.id);
      timing.tools_ms += Date.now() - started;
      calls.push({ tool: result.tool ?? p.tool, args: {}, result, ms: Date.now() - started });
      note = result.refused
        ? `The person said yes to "${p.summary}", but it did not go through: ${result.spoken} Tell them briefly.`
        : `The person said yes. This is now done: ${p.summary}. Result: ${clip(JSON.stringify({ spoken: result.spoken, result: result.result }), 3000)} Report the outcome in a sentence.`;
    } else {
      await host.cancel(p.id);
      note =
        answer === "no"
          ? `The person said no to "${p.summary}". Nothing was done. Acknowledge in a few words.`
          : answer === "expired"
            ? `The question about "${p.summary}" timed out before they answered, so nothing was done. If they still want it, they need to ask again.`
            : `The person did not answer yes or no about "${p.summary}", so it was dropped and nothing was done. Deal with what they said now.`;
    }
    turnMessages.push({ role: "system", content: note });
  }

  // 2. Tools: the core set every turn, plus deferred ones found in this conversation.
  const catalog = await input.host.catalog();
  const offered = () =>
    catalog.filter((t) => (t.tier ?? "core") === "core" || session.loaded.includes(t.name));
  const toLlm = (tools: HandTool[]): LlmTool[] =>
    tools.map((t) => ({
      type: "function",
      function: { name: wire(t.name), description: t.description, parameters: t.inputSchema ?? { type: "object", properties: {} } },
    }));

  const system = await buildSystemPrompt({
    vars: { person_name: input.ctx.person.name, wake_word: WAKE_WORD_DISPLAY },
  });
  const context = buildContext({ ctx: input.ctx, channel, toolNames: catalog.map((t) => t.name), now: input.now, wake: input.wake });
  // Stable prefix first (prompt, tools, history) so the provider's prompt cache holds;
  // this turn's facts go just before what the person said.
  const messages = (): ChatMessage[] => [
    { role: "system", content: system },
    ...session.history,
    { role: "system", content: ["# Context", ...context].join("\n") },
    ...turnMessages,
  ];

  let rounds = 0;
  let spokeFiller = false;
  const step = async (tools?: LlmTool[]): Promise<LlmStep> => {
    const chunker = new SentenceChunker(say);
    const started = Date.now();
    let wrote = false;
    const result = await chatStream({
      messages: messages(),
      tools,
      signal: input.signal,
      onText: (d) => {
        wrote = true;
        chunker.push(d);
      },
      // Say the holding line the moment a tool call starts, not after its arguments stream.
      onToolStart: (name) => {
        if (spokeFiller || wrote || channel !== "device") return;
        spokeFiller = true;
        const filler = fillerFor([unwire(name)]);
        if (filler) say(filler);
      },
    });
    chunker.flush();
    if (process.env.HAND_DEBUG_STEPS) console.log(`[agent] step ${rounds}: ${JSON.stringify(result.content)} calls=${result.tool_calls.map((c) => c.function.name).join(",")}`);
    timing.llm_ms += Date.now() - started;
    if (rounds === 0 && result.first_token_ms !== undefined) timing.first_token_ms = result.first_token_ms;
    if (result.usage) {
      usage.prompt_tokens += result.usage.prompt_tokens;
      usage.completion_tokens += result.usage.completion_tokens;
      usage.cached_tokens += result.usage.cached_tokens;
    }
    rounds++;
    return result;
  };

  const finish = (cancelled = false): TurnOutcome => {
    timing.total_ms = Date.now() - t0;
    return {
      reply: spoken.join(" "),
      calls,
      messages: turnMessages,
      ...(silent ? { silent: true } : {}),
      rounds,
      asked,
      answered,
      timing,
      usage,
      cancelled,
    };
  };

  const heard = input.wake ? stripWake(input.transcript) : input.transcript;
  if (isGoTime(heard)) {
    sink.face({ state: "speaking", hexi: "sunglasses" });
    say(GO_TIME_LINE);
    turnMessages.push({ role: "assistant", content: GO_TIME_LINE });
    return { ...finish(), settleHexi: "sunglasses" };
  }

  try {
    for (let round = 0; round < config.maxToolRounds; round++) {
      if (input.signal?.aborted) return finish(true);
      const result = await step(toLlm(offered()));
      if (result.tool_calls.length === 0) {
        if (!result.content?.trim() && !spoken.length && !silent) say("Done.");
        turnMessages.push({ role: "assistant", content: result.content ?? "" });
        return finish();
      }

      turnMessages.push({ role: "assistant", content: result.content, tool_calls: result.tool_calls });
      const names = result.tool_calls.map((c) => unwire(c.function.name));
      if (!spokeFiller && !result.content?.trim() && channel === "device") {
        spokeFiller = true;
        const filler = fillerFor(names);
        if (filler) say(filler);
      }
      sink.face({ state: "working", progress: (round + 1) / (config.maxToolRounds + 1) });

      // Calls in one step are independent by construction; run them together.
      const started = Date.now();
      // A slow upstream (A3 can take half a minute) should not leave the puck silent.
      const slow =
        channel === "device"
          ? setTimeout(() => {
              if (!input.signal?.aborted) say(stillWaiting(names));
            }, STILL_WAITING_MS)
          : undefined;
      const results = await Promise.all(
        result.tool_calls.map(async (call) => {
          const tool = unwire(call.function.name);
          let args: Record<string, unknown> = {};
          try {
            args = JSON.parse(call.function.arguments || "{}") as Record<string, unknown>;
          } catch {
            args = {};
          }
          const callStarted = Date.now();
          const r = await host.call(tool, args);
          const rec = { tool, args, result: r, ms: Date.now() - callStarted };
          console.log(`[agent] tool ${tool} ${rec.ms} ms → ${r.spoken.slice(0, 100)}`);
          return { call, rec };
        }),
      );
      clearTimeout(slow);
      timing.tools_ms += Date.now() - started;

      for (const { call, rec } of results) {
        calls.push(rec);
        const r = rec.result;
        if (r.pending) {
          session.pending = {
            id: r.pending.id,
            tool: rec.tool,
            summary: r.pending.summary,
            expires_at: r.pending.expires_at,
            channel,
          };
          asked = r.pending.summary;
          sink.face({ state: "attention", say: capitalise(r.pending.summary) });
        }
        if (rec.tool === "hand.find_tools") {
          const found = ((r.result as { tools?: { name: string }[] })?.tools ?? []).map((t) => t.name);
          session.loaded = [...new Set([...session.loaded, ...found])];
        }
        turnMessages.push({
          role: "tool",
          tool_call_id: call.id,
          name: call.function.name,
          content: clip(JSON.stringify({ spoken: r.spoken, refused: r.refused ?? false, result: r.result }), 24_000),
        });
      }
    }

    // Out of rounds: answer from what the tools already returned rather than give up.
    if (input.signal?.aborted) return finish(true);
    turnMessages.push({
      role: "system",
      content: "No more tool calls. Answer now from the tool results above, briefly. If they are not enough, say what you found and what is missing.",
    });
    const final = await step();
    if (!final.content?.trim()) say("I ran out of steps before I could finish that. Try asking for less at once.");
    turnMessages.push({ role: "assistant", content: final.content ?? "" });
    console.log(`[agent] hit ${config.maxToolRounds} tool rounds; answered without tools`);
    return finish();
  } catch (err) {
    if (input.signal?.aborted) return finish(true);
    throw err;
  }
}

const STILL_WAITING_MS = 7000;

function stillWaiting(tools: string[]): string {
  const t = tools[0] ?? "";
  if (t.startsWith("a3.")) return STILL_WAITING[0]!;
  if (t.startsWith("wiki.")) return STILL_WAITING[1]!;
  if (t.startsWith("hotel.")) return STILL_WAITING[2]!;
  return STILL_WAITING[3]!;
}

function splitSentences(text: string): string[] {
  return text.split(/(?<=[.!?…])\s+/).filter(Boolean);
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…(truncated)` : text;
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
