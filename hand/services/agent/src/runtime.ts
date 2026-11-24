import {
  synthesizeVisemesFromText,
  type Channel,
  type FaceUpdate,
} from "@hand/protocol";
import { WAKE_WORD_DISPLAY } from "@hand/brand";
import { config } from "./config.js";
import { appendTaskLog, fetchPerson, pushToGateway, type PersonCtx } from "./gateway.js";
import { callMcpTool, mcpHost } from "./mcp-client.js";
import { restrictCaptionMarkdown } from "./caption-md.js";
import { runTurn, type TurnOutcome } from "./brain.js";
import { friendlyError } from "./errors.js";
import { planTurn } from "./planner.js";
import { commitTurn, getSession, resetSession, touch } from "./session.js";
import { LlmError } from "./llm.js";
import { stubTts } from "./tts.js";

interface Turn {
  turn_id: string;
  person_id: string;
  device_id?: string;
  text?: string;
  /** Opened by the wake word (on-device MultiNet already matched the name). */
  wake?: boolean;
  ctrl: AbortController;
  audioChunks: number;
  /** Person and tool list, fetched while they are still speaking. */
  warm?: Promise<PersonCtx | null>;
}

const turns = new Map<string, Turn>();

export function startTurn(opts: {
  turn_id: string;
  person_id: string;
  device_id?: string;
  text?: string;
  wake?: boolean;
}): void {
  // The person is still talking: load who they are and their tools now, not after.
  const warm = fetchPerson(opts.person_id).then(async (ctx) => {
    if (ctx) await mcpHost({ personId: opts.person_id, credentials: ctx.credentials, channel: "device" }).catalog();
    return ctx;
  });
  warm.catch(() => undefined);
  turns.set(opts.turn_id, { ...opts, ctrl: new AbortController(), audioChunks: 0, warm });
  // Old turns are only needed while they run.
  if (turns.size > 200) for (const id of [...turns.keys()].slice(0, 100)) turns.delete(id);
}

export function ingestAudio(turnId: string): void {
  const t = turns.get(turnId);
  if (t) t.audioChunks += 1;
}

export function cancelTurn(turnId: string): void {
  turns.get(turnId)?.ctrl.abort();
}

/**
 * One turn at a time per person: a Slack DM arriving while the puck is mid-answer
 * waits, so the two never write the conversation at once.
 */
const locks = new Map<string, Promise<unknown>>();
export function withPersonLock<T>(personId: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(personId) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(fn);
  locks.set(personId, next);
  void next.finally(() => {
    if (locks.get(personId) === next) locks.delete(personId);
  });
  return next;
}

export type TurnResult = { reply: string; summary: string; tool?: string; delivered: boolean };

/** A turn from the puck (voice, or typed in the simulator). */
export async function endTurn(opts: { turn_id: string; person_id: string; text?: string }): Promise<TurnResult> {
  const turn = turns.get(opts.turn_id) ?? {
    turn_id: opts.turn_id,
    person_id: opts.person_id,
    ctrl: new AbortController(),
    audioChunks: 0,
  };
  if (opts.text) turn.text = opts.text;
  turns.set(opts.turn_id, turn);
  if (turn.ctrl.signal.aborted) return { reply: "", summary: "cancelled", delivered: true };

  return withPersonLock(opts.person_id, async () => {
    // Cancelled while waiting for the turn before it.
    if (turn.ctrl.signal.aborted) return { reply: "", summary: "cancelled", delivered: true };
    const out = deviceOutput(opts.person_id, opts.turn_id);
    const ctx = (await turn.warm?.catch(() => null)) ?? (await fetchPerson(opts.person_id));
    if (!ctx) {
      out.say("I've lost track of who you are. Ask an admin to check your account.");
      return { reply: "", summary: "identity_missing", delivered: out.delivered() };
    }

    const transcript = turn.text?.trim() || "";
    if (!transcript) {
      out.say(turn.audioChunks > 0 ? "I didn't catch that. Try again?" : "I didn't catch that.");
      await out.face({ state: "idle", hexi: "ready" });
      return { reply: "", summary: "empty", delivered: out.delivered() };
    }

    console.log(`[agent] turn ${opts.turn_id.slice(0, 8)} «${transcript.slice(0, 80)}»`);
    await out.face({ state: "thinking" });

    if (!config.llm.apiKey) {
      console.warn(`[agent] no ${config.llm.provider} API key — stub planner`);
      return runStubTurn(opts.turn_id, opts.person_id, transcript, ctx, out);
    }

    let outcome: TurnOutcome;
    const session = getSession(opts.person_id);
    try {
      outcome = await runTurn({
        transcript,
        channel: "device",
        session,
        ctx,
        host: mcpHost({ personId: opts.person_id, credentials: ctx.credentials, channel: "device" }),
        sink: out,
        signal: turn.ctrl.signal,
        wake: turn.wake,
      });
    } catch (err) {
      console.warn(`[agent] ${config.llm.model} failed`, err);
      if (err instanceof LlmError && /context|too long|maximum/i.test(err.message)) resetSession(opts.person_id);
      const reply = friendlyError(err);
      out.say(reply);
      await out.face({ state: "idle", hexi: "ready" });
      return { reply, summary: "llm_error", delivered: out.delivered() };
    }

    if (outcome.cancelled) {
      touch(session);
      return { reply: "", summary: "cancelled", delivered: true };
    }
    if (outcome.silent) {
      // Woken by mistake: no "hexi" at the start. Say nothing, keep it out of the conversation and the log.
      console.log(`[agent] turn ${opts.turn_id.slice(0, 8)} ignored: no wake word`);
      await out.face({ state: "idle", hexi: "ready" });
      return { reply: "", summary: "no_wake_word", delivered: true };
    }
    commitTurn(session, outcome.messages);
    await out.done();
    await out.face(
      outcome.asked
        ? { state: "attention", hexi: "curious" }
        : { state: "idle", hexi: outcome.settleHexi ?? "ready" },
    );
    await logTurn(opts.person_id, opts.turn_id, "device", transcript, outcome);
    return {
      reply: outcome.reply,
      summary: transcript.slice(0, 80),
      tool: outcome.calls.at(-1)?.tool,
      delivered: out.delivered(),
    };
  });
}

/** A turn that is read, not heard: a Slack DM or the scheduled brief. */
export async function runTextTurn(opts: {
  person_id: string;
  text: string;
  channel: Channel;
  turn_id?: string;
  /** Kept out of the conversation, e.g. the scheduled brief's own prompt. */
  ephemeral?: boolean;
}): Promise<{ reply: string; outcome?: TurnOutcome }> {
  const turnId = opts.turn_id ?? `text-${Date.now().toString(36)}`;
  return withPersonLock(opts.person_id, async () => {
    const ctx = await fetchPerson(opts.person_id);
    if (!ctx) return { reply: "I can't find your account. Ask an admin to check you're onboarded." };
    if (!config.llm.apiKey) return { reply: "Igor's model isn't configured on the server yet." };
    const session = getSession(opts.person_id);
    const pieces: string[] = [];
    try {
      const outcome = await runTurn({
        transcript: opts.text,
        channel: opts.channel,
        session,
        ctx,
        host: mcpHost({ personId: opts.person_id, credentials: ctx.credentials, channel: opts.channel }),
        sink: { say: (t) => pieces.push(t), face: () => undefined },
      });
      if (!opts.ephemeral) commitTurn(session, outcome.messages);
      await logTurn(opts.person_id, turnId, opts.channel, opts.text, outcome);
      return { reply: outcome.reply, outcome };
    } catch (err) {
      console.warn(`[agent] text turn failed`, err);
      return { reply: friendlyError(err) };
    }
  });
}

async function logTurn(personId: string, turnId: string, channel: Channel, transcript: string, o: TurnOutcome): Promise<void> {
  const tools = o.calls.map((c) => c.tool);
  console.log(
    `[agent] turn ${turnId.slice(0, 8)} ${o.rounds} rounds, first say ${o.timing.first_say_ms ?? "-"} ms, llm ${o.timing.llm_ms} ms, tools ${o.timing.tools_ms} ms, total ${o.timing.total_ms} ms, tokens ${o.usage.prompt_tokens} in (${o.usage.cached_tokens} cached) / ${o.usage.completion_tokens} out`,
  );
  for (const c of o.calls) {
    await appendTaskLog({ person_id: personId, turn_id: turnId, summary: c.tool, tool: c.tool, trace_ref: c.result.trace_id, channel });
  }
  await appendTaskLog({
    person_id: personId,
    turn_id: turnId,
    summary: transcript.slice(0, 160),
    tool: tools.at(-1),
    tools,
    reply: o.reply.slice(0, 300),
    channel,
    timing: { ...o.timing, rounds: o.rounds, prompt_tokens: o.usage.prompt_tokens, cached_tokens: o.usage.cached_tokens },
  });
}

/**
 * The puck's side of a turn: each finished sentence goes to the gateway at once,
 * which speaks it while the next is written.
 */
function deviceOutput(personId: string, turnId: string) {
  let ok = true;
  let speaking = false;
  let speakHexi: FaceUpdate["hexi"] = "talking";
  let chain: Promise<unknown> = Promise.resolve();
  const queue = (fn: () => Promise<boolean>) => {
    chain = chain.then(fn).then((r) => {
      if (!r) ok = false;
    });
  };
  return {
    say(text: string) {
      const clean = restrictCaptionMarkdown(text);
      if (!clean) return;
      queue(() => {
        const first = !speaking;
        speaking = true;
        const { durationMs, pcm_b64 } = stubTts(clean);
        return pushToGateway({
          person_id: personId,
          turn_id: turnId,
          say: clean,
          ...(first ? { face: { state: "speaking", hexi: speakHexi } as FaceUpdate } : {}),
          audio: { visemes: [...synthesizeVisemesFromText(clean, durationMs)], pcm_b64 },
        });
      });
    },
    face(update: FaceUpdate) {
      // Once speaking, a "working" face would cut the talking mouth; the device holds talking itself.
      if (speaking && (update.state === "working" || update.state === "thinking")) return Promise.resolve();
      if (update.hexi) speakHexi = update.hexi;
      queue(() => pushToGateway({ person_id: personId, turn_id: turnId, face: update }));
      return chain;
    },
    done: () => chain,
    delivered: () => ok,
  };
}

async function runStubTurn(
  turnId: string,
  personId: string,
  transcript: string,
  ctx: PersonCtx,
  out: ReturnType<typeof deviceOutput>,
): Promise<TurnResult> {
  const plan = planTurn(transcript, {
    name: ctx.person.name,
    mandate: ctx.mandate,
    ownership: ctx.ownership,
  });
  if (plan.face) await out.face(plan.face);

  let toolNote = "";
  if (plan.tool) {
    await out.face({ state: "working", progress: 0.35 });
    const result = await callMcpTool({ person_id: personId, tool: plan.tool.name, args: plan.tool.args, credentials: ctx.credentials });
    toolNote = result.spoken;
    await appendTaskLog({ person_id: personId, turn_id: turnId, summary: plan.summary, tool: plan.tool.name, trace_ref: result.trace_id });
  }
  const reply = [plan.reply, toolNote].filter(Boolean).join(" ");
  out.say(reply);
  await out.done();
  await out.face({ state: "idle", hexi: plan.returnHexi ?? "ready" });
  await appendTaskLog({ person_id: personId, turn_id: turnId, summary: transcript.slice(0, 160), reply: reply.slice(0, 300), channel: "device" });
  return { reply, summary: plan.summary, tool: plan.tool?.name, delivered: out.delivered() };
}

export function wakeWordHint(): string {
  return `Wake word is ${WAKE_WORD_DISPLAY} when enabled; push-to-talk is the default.`;
}
