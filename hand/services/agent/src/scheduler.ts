import { BRIEF_PROMPT, briefDue } from "./brief.js";
import { listPeople, setPrefs } from "./gateway.js";
import { runTextTurn } from "./runtime.js";
import { dmPerson } from "./slack.js";

/**
 * The morning brief as a Slack DM, for people who asked for one ("send me a brief
 * every morning"). Working days only, at their time in their zone, once a day.
 */
export { BRIEF_PROMPT, briefDue };

export async function tickBriefs(now = new Date()): Promise<number> {
  let sent = 0;
  for (const p of await listPeople()) {
    const { due, today } = briefDue(p.prefs, now);
    if (!due) continue;
    // Mark first: a slow or failed send must not become two briefs.
    await setPrefs(p.id, { brief_last_sent: today });
    try {
      const { reply } = await runTextTurn({ person_id: p.id, text: BRIEF_PROMPT, channel: "slack", ephemeral: true, turn_id: `brief-${today}` });
      await dmPerson(p.email, reply);
      sent++;
      console.log(`[agent] morning brief sent to ${p.email}`);
    } catch (err) {
      console.warn(`[agent] morning brief for ${p.email} failed`, err);
    }
  }
  return sent;
}

export function startScheduler(): () => void {
  const timer = setInterval(() => void tickBriefs().catch((err) => console.warn("[agent] brief tick", err)), 60_000);
  return () => clearInterval(timer);
}
