import { CONFIRM_TTL_MS, type Channel } from "@hand/protocol";

/**
 * Actions waiting for the person's yes. The model only ever sees that one is
 * waiting, never its id: the agent confirms it when the person's own words say yes,
 * so a tool result or a confused model cannot approve anything.
 */
export interface PendingAction {
  id: string;
  person_id: string;
  tool: string;
  args: Record<string, unknown>;
  /** What will happen, in words to say aloud: "edit the wiki page a3/roadmap". */
  summary: string;
  expires_at: number;
}

/**
 * Where open actions live. In memory for the Node service; the Worker keeps them in
 * the person's Durable Object, which may sleep between the question and the yes.
 * One open action per person: putting a new one replaces the old.
 */
export interface PendingStore {
  put(action: PendingAction): Promise<void>;
  /** Remove and return. */
  take(id: string): Promise<PendingAction | undefined>;
}

const memory = new Map<string, PendingAction>();
let store: PendingStore = {
  async put(action) {
    const now = Date.now();
    for (const [id, p] of memory) if (p.person_id === action.person_id || p.expires_at < now - 60_000) memory.delete(id);
    memory.set(action.id, action);
  },
  async take(id) {
    const a = memory.get(id);
    memory.delete(id);
    return a;
  },
};

export function setPendingStore(s: PendingStore): void {
  store = s;
}

export async function createPending(opts: {
  person_id: string;
  tool: string;
  args: Record<string, unknown>;
  channel?: Channel;
}): Promise<PendingAction> {
  const action: PendingAction = {
    id: `pend_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
    person_id: opts.person_id,
    tool: opts.tool,
    args: opts.args,
    summary: describeAction(opts.tool, opts.args),
    expires_at: Date.now() + CONFIRM_TTL_MS[opts.channel ?? "device"],
  };
  await store.put(action);
  return action;
}

export type TakeResult =
  | { ok: true; action: PendingAction }
  | { ok: false; reason: "unknown" | "expired" | "wrong_person" };

/** Removes the action whatever the outcome; each one can be answered once. */
export async function takePending(id: string, personId: string): Promise<TakeResult> {
  const action = await store.take(id);
  if (!action) return { ok: false, reason: "unknown" };
  if (action.person_id !== personId) {
    await store.put(action);
    return { ok: false, reason: "wrong_person" };
  }
  if (action.expires_at < Date.now()) return { ok: false, reason: "expired" };
  return { ok: true, action };
}

function describeAction(tool: string, args: Record<string, unknown>): string {
  const s = (k: string) => (typeof args[k] === "string" ? (args[k] as string) : "");
  switch (tool) {
    case "wiki.edit":
      return `edit the wiki page ${s("path").replace(/\.md$/, "")}`;
    case "a3.org.cancel_job":
      return "cancel that A3 job";
    case "a3.org.terminate_dataset_run":
      return "stop that dataset run";
    case "a3.org.publish_project":
      return `publish the A3 project ${s("project")}`.trim();
    case "a3.org.create_project":
      return `create the A3 project ${s("name")}`.trim();
    case "calendar.create_event": {
      const who = Array.isArray(args.attendees) && args.attendees.length
        ? ` and invite ${args.attendees.length === 1 ? String(args.attendees[0]) : `${args.attendees.length} people`}`
        : "";
      return `put "${s("title")}" in your calendar at ${s("start").replace("T", " ").slice(0, 16)}${who}`;
    }
    case "slack.send_message":
      return `send that Slack message to ${s("to")}`;
    default:
      return `run ${tool.replace(/^[a-z0-9]+\./, "").replace(/[._]/g, " ")}`;
  }
}
