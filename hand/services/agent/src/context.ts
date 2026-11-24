import { formatMandateShort, type Channel } from "@hand/protocol";
import { config } from "./config.js";
import type { PersonCtx } from "./gateway.js";

/**
 * The per-turn facts Hexi needs and cannot look up: what time it is where the
 * person is, who they are, what they own, what is connected, what they asked
 * Hexi to remember and what Hexi did for them lately.
 */
export function buildContext(opts: {
  ctx: PersonCtx;
  channel: Channel;
  toolNames: string[];
  now?: Date;
  /** The mic was opened by the wake word: see "Wake word" in instructions.md. */
  wake?: boolean;
}): string[] {
  const { ctx, channel } = opts;
  const now = opts.now ?? new Date();
  const tz = ctx.prefs.timezone;
  const has = (prefix: string) => opts.toolNames.some((n) => n.startsWith(prefix));
  const lines: string[] = [];

  lines.push(
    `Now: ${new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(now)} (${tz}).`,
  );
  lines.push(
    channel === "slack"
      ? "Channel: Slack DM. The reply is read, not heard: up to about 120 words, Slack mrkdwn and links are fine."
      : "Channel: the desk puck. The reply is spoken and captioned.",
  );
  if (opts.wake) lines.push("Opened by: the wake word. Check it was said to you (see Wake word).");

  const who = [ctx.person.title, ctx.person.team].filter(Boolean).join(", ");
  lines.push(`Person: ${ctx.person.name} <${ctx.person.email}>${who ? `, ${who}` : ""}${ctx.person.role_group ? `, ${ctx.person.role_group}` : ""}.`);
  if (ctx.mandate) lines.push(`Mandate: ${formatMandateShort(ctx.mandate)}; external send ${ctx.mandate.limits.external_send ? "on" : "off (drafts only)"}.`);

  const owned = ctx.ownership?.resources ?? [];
  if (owned.length) {
    lines.push(`Owns (overall ${ctx.ownership?.aggregate ?? "unknown"}):`);
    for (const r of owned.slice(0, 8)) lines.push(`  - ${r.name} (${r.kind}): ${r.health}${r.reason ? `, ${r.reason}` : ""}`);
  }

  const setup = config.setupHint;
  lines.push("Connected:");
  lines.push(`  A3: ${ctx.credentials.a3 ? "yes" : `no, paste a token in ${setup}`}`);
  lines.push(`  Hotel Universe: ${ctx.credentials.hotel ? "yes" : `no, paste a key in ${setup}`}`);
  lines.push(`  Google Calendar: ${has("calendar.") ? "yes" : ctx.connected.google ? "connected, but not available on the server" : `no, connect it in ${setup}`}`);
  lines.push(`  Reading their Slack: ${has("slack.mentions") ? "yes" : `no, connect Slack in ${setup}`}`);
  lines.push(`  Slack DMs from Hexi: ${has("slack.message_me") ? "yes" : "not configured on the server"}`);
  lines.push(`  Wiki: ${has("wiki.") ? "yes (shared service)" : "not configured on the server"}`);
  lines.push(`Morning brief by Slack: ${ctx.prefs.brief_dm ? `on, ${ctx.prefs.brief_time} on working days` : "off"}.`);

  if (ctx.memories.length) {
    lines.push("They asked you to remember:");
    for (const m of ctx.memories) lines.push(`  - ${m.text}`);
  }

  const recent = ctx.tasks.filter((t) => t.reply !== undefined).slice(0, 5);
  if (recent.length) {
    lines.push("What you did for them recently (newest first):");
    for (const t of recent) lines.push(`  - ${ago(new Date(t.created_at), now)}: "${t.summary.slice(0, 80)}"${t.tools?.length ? ` [${t.tools.join(", ")}]` : ""}`);
  }
  return lines;
}

function ago(at: Date, now: Date): string {
  const min = Math.round((now.getTime() - at.getTime()) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}
