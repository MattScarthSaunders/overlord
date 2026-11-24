import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import {
  formatMandateSpoken,
  searchTools,
  type Mandate,
  type MemoryNote,
  type OwnershipMap,
  type PersonPrefs,
  type TaskLogEntry,
} from "@hand/protocol";
import { config } from "./config.js";
import { handData } from "./hand-data.js";
import { todaysEvents } from "./calendar.js";
import { slackDigest } from "./slack.js";
import { addDays, localDate, spokenTime, zonedToUtc } from "./time.js";
import { openApp, resolveApp } from "./apps.js";
import { resolveAndFocus } from "./windows.js";
import { openWithCli, resolveWorkspace } from "./workspaces.js";
import {
  AGENT_CONTROLLER_TOOL_DEFS,
  runAgentControllerTool,
} from "./agent-controller-bridge.js";

/** Hexi-native tools that never leave Hexi. */
export const LOCAL_TOOL_DEFS = [
  {
    name: "hand.my_mandate",
    description: "Read the person's Hexi mandate (limits, usage, permissions) aloud",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "hand.my_tasks",
    description:
      "What the person asked you and what you did, from their private task log. Use for \"what did I do yesterday\", standups and recaps.",
    inputSchema: {
      type: "object",
      properties: {
        since: { type: "string", description: "today, yesterday, week, or a YYYY-MM-DD date. Default: yesterday." },
        limit: { type: "number", description: "Default 30" },
      },
    },
  },
  {
    name: "hand.brief",
    description:
      "One call for a catch-up: the rest of today's calendar, health of what they own, A3 failures in the last day, Slack mentions and DMs, and what you did yesterday. Use for \"morning\", \"what's my day\", \"catch me up\".",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "hand.remember",
    description:
      "Remember a fact or preference about the person for future conversations (their team, what they own, how they like things). Only when they ask you to remember, or state a lasting preference.",
    inputSchema: {
      type: "object",
      required: ["text"],
      properties: { text: { type: "string", description: "One short fact, in third person: \"Works on the Kiwi crawler\"" } },
    },
  },
  {
    name: "hand.forget",
    description: "Forget something the person asked you to remember.",
    inputSchema: {
      type: "object",
      required: ["match"],
      properties: { match: { type: "string", description: "Words from the memory to forget" } },
    },
  },
  {
    name: "hand.set_preferences",
    description: "Change the person's Hexi settings: their time zone, and whether a morning brief arrives as a Slack DM on working days and at what time.",
    inputSchema: {
      type: "object",
      properties: {
        timezone: { type: "string", description: "IANA zone such as Europe/London or America/New_York" },
        brief_dm: { type: "boolean" },
        brief_time: { type: "string", description: "HH:MM local" },
      },
    },
  },
  {
    name: "hand.find_tools",
    description:
      "Look for more tools when none of the ones you have fits: A3 datasets, A3 project and service admin, published A3 workflows, hotel lists, pricing and exports. Matching tools become available for the rest of the conversation.",
    inputSchema: {
      type: "object",
      required: ["need"],
      properties: { need: { type: "string", description: "What you need to do, in a few words" } },
    },
  },
  {
    name: "hand.open_terminal",
    description:
      "Open the person's terminal app on this computer (Alacritty by default). Use when they ask to open a terminal, bring up a shell, or open Alacritty.",
    inputSchema: {
      type: "object",
      properties: {
        cwd: { type: "string", description: "Optional folder to open in. Absolute path." },
      },
    },
  },
  {
    name: "hand.code",
    description:
      "Open a local project folder in VS Code (`code`). Pass the project name as spoken (e.g. \"flight search service\" → flight-search-service under Documents/ubio). Use for \"open X in code\" / \"open X in VS Code\".",
    inputSchema: {
      type: "object",
      required: ["project"],
      properties: {
        project: { type: "string", description: "Project name or path, as the person said it" },
      },
    },
  },
  {
    name: "hand.agent",
    description:
      "Open a local project folder in Cursor (`cursor`). Same project lookup as hand.code. Use for \"open X in cursor\" / \"open X in agent\" / \"open X in Cursor\".",
    inputSchema: {
      type: "object",
      required: ["project"],
      properties: {
        project: { type: "string", description: "Project name or path, as the person said it" },
      },
    },
  },
  {
    name: "hand.open_app",
    description:
      "Open a macOS app on this computer (Slack, Arc, Chrome, Safari, Spotify, Figma, etc.). Use for \"open Slack\", \"launch Arc\", \"open Chrome\". Prefer hand.open_terminal / hand.code / hand.agent when they asked for a terminal or a project in VS Code/Cursor.",
    inputSchema: {
      type: "object",
      required: ["app"],
      properties: {
        app: { type: "string", description: "App name as spoken, e.g. slack, arc, chrome, safari" },
      },
    },
  },
  {
    name: "hand.focus_window",
    description:
      "Open or focus anything on this Mac by name: installed apps (Slack, Arc, Calendar, Chrome… — opens if needed), local ubio projects (same names as hand.code), or a specific window title when the OS exposes one. Use for \"go to X\", \"focus X\", \"switch to X\", \"bring up X\". Prefer this over hand.open_app / hand.code when they want whatever is already there (or the app itself).",
    inputSchema: {
      type: "object",
      required: ["query"],
      properties: {
        query: { type: "string", description: "App, project, or window name as spoken, e.g. Slack, Arc, flight-booking-demo" },
      },
    },
  },
  ...AGENT_CONTROLLER_TOOL_DEFS,
];

export interface LocalCtx {
  personId: string;
  mandate: Mandate | null;
  prefs: PersonPrefs;
  ownership: OwnershipMap | null;
  memories: MemoryNote[];
  credentials: Record<string, string>;
  /** Tools the model is not offered every turn. */
  deferredTools: () => Promise<{ name: string; description: string }[]>;
  /** Failed A3 jobs in the last day, or null without an A3 token. */
  a3Failures: () => Promise<unknown>;
}

export type LocalResult = { spoken: string; data: unknown; refused?: boolean };

export async function runLocalTool(name: string, args: Record<string, unknown>, ctx: LocalCtx): Promise<LocalResult | null> {
  const agentController = await runAgentControllerTool(name, args);
  if (agentController) {
    return agentController;
  }
  const tz = ctx.prefs.timezone;
  switch (name) {
    case "hand.my_mandate":
      return { spoken: ctx.mandate ? formatMandateSpoken(ctx.mandate) : "No mandate on file.", data: ctx.mandate };

    case "hand.my_tasks": {
      const since = sinceIso(args.since, tz);
      const limit = Math.min(100, Number(args.limit ?? 30) || 30);
      const tasks = await handData().tasks(ctx.personId, since, limit);
      const turns = tasks.filter((t) => t.reply !== undefined || !t.tool);
      return {
        spoken: turns.length ? `${turns.length} things since then.` : "Nothing in my log for that time.",
        data: { since, entries: turns.map((t) => compactTask(t, tz)) },
      };
    }

    case "hand.remember": {
      const text = String(args.text ?? "").trim();
      if (!text) return { spoken: "What should I remember?", data: { error: "text_required" }, refused: true };
      const note = await handData().addMemory(ctx.personId, text);
      return note
        ? { spoken: "Noted.", data: { remembered: note.text } }
        : { spoken: "I couldn't save that.", data: { error: "save_failed" }, refused: true };
    }

    case "hand.forget": {
      const match = String(args.match ?? "").trim();
      const gone = await handData().forgetMemory(ctx.personId, match);
      return { spoken: gone.length ? "Forgotten." : "I had nothing like that.", data: { forgotten: gone.map((m) => m.text) } };
    }

    case "hand.set_preferences": {
      const patch: Partial<PersonPrefs> = {};
      if (typeof args.timezone === "string") patch.timezone = args.timezone;
      if (typeof args.brief_dm === "boolean") patch.brief_dm = args.brief_dm;
      if (typeof args.brief_time === "string") patch.brief_time = args.brief_time;
      const r = await handData().setPrefs(ctx.personId, patch);
      if (!r.ok) return { spoken: r.error, data: { error: r.error }, refused: true };
      return { spoken: "Done.", data: { prefs: r.prefs } };
    }

    case "hand.find_tools": {
      const need = String(args.need ?? "");
      const found = searchTools(await ctx.deferredTools(), need, 6);
      return {
        spoken: found.length ? `Found ${found.length} tools.` : "No other tools match that.",
        data: {
          tools: found.map((t) => ({ name: t.name, description: t.description.slice(0, 200) })),
          note: found.length ? "These are now available to call." : "Nothing matches. Tell the person you can't do that yet.",
        },
      };
    }

    case "hand.brief": {
      const yesterday = sinceIso("yesterday", tz);
      const [calendar, slack, a3, tasks] = await Promise.all([
        todaysEvents(ctx.credentials.google, tz),
        slackDigest(ctx.credentials.slack_user, 18).catch(() => null),
        ctx.a3Failures().catch(() => null),
        handData().tasks(ctx.personId, yesterday, 20),
      ]);
      const owned = ctx.ownership?.resources ?? [];
      return {
        spoken: "Here's your brief.",
        data: {
          now: spokenTime(new Date(), tz),
          calendar: calendar ?? "not connected",
          owned: {
            aggregate: ctx.ownership?.aggregate ?? "unknown",
            needs_attention: owned.filter((r) => r.health !== "healthy").map((r) => ({ name: r.name, health: r.health, reason: r.reason })),
            healthy: owned.filter((r) => r.health === "healthy").length,
          },
          a3_failures_last_day: a3 ?? "no A3 token",
          slack: slack ?? "not connected",
          hand_yesterday: tasks.filter((t) => t.reply !== undefined).slice(0, 8).map((t) => compactTask(t, tz)),
        },
      };
    }

    case "hand.open_terminal":
      return openTerminal(typeof args.cwd === "string" ? args.cwd.trim() : "");

    case "hand.code":
      return openProject(String(args.project ?? ""), "code");

    case "hand.agent":
      return openProject(String(args.project ?? ""), "agent");

    case "hand.open_app":
      return launchApp(String(args.app ?? ""));

    case "hand.focus_window":
      return focusWindow(String(args.query ?? ""));

    default:
      return null;
  }
}

function focusWindow(query: string): LocalResult {
  const result = resolveAndFocus(query);
  return {
    spoken: result.spoken,
    data: result.data,
    refused: result.refused,
  };
}

function launchApp(app: string): LocalResult {
  const resolved = resolveApp(app);
  if (!resolved.name) {
    return {
      spoken: resolved.spoken,
      data: { candidates: resolved.candidates ?? [] },
      refused: resolved.refused,
    };
  }
  const opened = openApp(resolved.name);
  if (!opened.ok) {
    return {
      spoken: opened.error ?? `I couldn't open ${resolved.name}.`,
      data: { error: opened.error, app: resolved.name },
      refused: true,
    };
  }
  return {
    spoken: resolved.spoken,
    data: { app: resolved.name, candidates: resolved.candidates ?? [] },
  };
}

function openProject(project: string, which: "code" | "agent"): LocalResult {
  const resolved = resolveWorkspace(project);
  if (!resolved.path) {
    return {
      spoken: resolved.spoken,
      data: { candidates: resolved.candidates ?? [] },
      refused: resolved.refused,
    };
  }
  const opened =
    which === "code"
      ? openWithCli(config.codeBin, [
          "/usr/local/bin/code",
          "/opt/homebrew/bin/code",
          "/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code",
        ], resolved.path)
      : openWithCli(config.agentBin, [
          "/Applications/Cursor.app/Contents/Resources/app/bin/cursor",
          "/usr/local/bin/cursor",
          "/opt/homebrew/bin/cursor",
          // Avoid ~/.local/bin/cursor shim when possible — that one is the agent CLI.
        ], resolved.path);
  if (!opened.ok) {
    return {
      spoken: opened.error ?? `I couldn't open that in ${which === "code" ? "VS Code" : "Cursor"}.`,
      data: { error: opened.error, path: resolved.path },
      refused: true,
    };
  }
  return {
    spoken: resolved.spoken,
    data: { app: which, bin: opened.bin, path: resolved.path, candidates: resolved.candidates ?? [] },
  };
}

function openTerminal(cwd: string): LocalResult {
  if (cwd && !existsSync(cwd)) {
    return { spoken: "That folder doesn't exist.", data: { error: "cwd_missing", cwd }, refused: true };
  }
  const app = config.terminalApp;
  try {
    if (process.platform === "darwin") {
      const args = ["-na", app];
      if (cwd) args.push("--args", "--working-directory", cwd);
      spawn("open", args, { detached: true, stdio: "ignore" }).unref();
    } else {
      const bin = app.startsWith("/") ? app : "alacritty";
      spawn(bin, cwd ? ["--working-directory", cwd] : [], { detached: true, stdio: "ignore" }).unref();
    }
    return {
      spoken: cwd ? `Opening the terminal in ${cwd}.` : "Opening the terminal.",
      data: { app, cwd: cwd || null },
    };
  } catch (err) {
    return {
      spoken: `I couldn't open ${app}.`,
      data: { error: err instanceof Error ? err.message : String(err), app },
      refused: true,
    };
  }
}

function compactTask(t: TaskLogEntry, tz: string) {
  return {
    when: spokenTime(new Date(t.created_at), tz),
    asked: t.summary,
    answered: t.reply,
    tools: t.tools ?? (t.tool ? [t.tool] : []),
    channel: t.channel,
  };
}

/** Start of the period, as an ISO instant. */
function sinceIso(value: unknown, tz: string): string {
  const today = localDate(new Date(), tz);
  const v = typeof value === "string" ? value.trim().toLowerCase() : "yesterday";
  let day = addDays(today, -1);
  if (v === "today") day = today;
  else if (v === "week" || v === "last week") day = addDays(today, -7);
  else if (/^\d{4}-\d{2}-\d{2}/.test(v)) day = v.slice(0, 10);
  return zonedToUtc(day, "00:00", tz).toISOString();
}
