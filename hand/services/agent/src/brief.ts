import type { PersonPrefs } from "@hand/protocol";

/** The morning brief: what Igor is asked, and when it is due. No I/O, so both runtimes share it. */

export const BRIEF_PROMPT =
  "This is my scheduled morning brief, not something I just typed. Call hand.brief, then write the brief for Slack: "
  + "the day's meetings, anything I own that is failing, and who needs me on Slack, as a few short lines. "
  + "Skip anything with nothing in it, and anything not connected. No greeting beyond a word or two.";

/** Send a brief this long after the set time at most, so a restart at 6pm does not send one. */
const WINDOW_MIN = 120;

export function briefDue(prefs: PersonPrefs, now = new Date()): { due: boolean; today: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: prefs.timezone,
      weekday: "short",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  if (!prefs.brief_dm || prefs.brief_last_sent === today) return { due: false, today };
  if (parts.weekday === "Sat" || parts.weekday === "Sun") return { due: false, today };
  const [bh, bm] = prefs.brief_time.split(":").map(Number);
  const minutes = Number(parts.hour) * 60 + Number(parts.minute) - (bh! * 60 + bm!);
  return { due: minutes >= 0 && minutes <= WINDOW_MIN, today };
}
