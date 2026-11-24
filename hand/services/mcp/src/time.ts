/** Wall-clock helpers for a person's own time zone, without a date library. */

/** YYYY-MM-DD for `at` in `tz`. */
export function localDate(at: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/** Minutes the zone is ahead of UTC at `at`. */
export function zoneOffsetMinutes(at: Date, tz: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  const asUtc = Date.UTC(+parts.year!, +parts.month! - 1, +parts.day!, +parts.hour!, +parts.minute!, +parts.second!);
  return Math.round((asUtc - at.getTime()) / 60_000);
}

/** The instant a local wall-clock time ("2026-11-03", "14:30") happens in `tz`. */
export function zonedToUtc(date: string, time: string, tz: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const guess = new Date(Date.UTC(y!, m! - 1, d!, hh ?? 0, mm ?? 0));
  // Two passes settle the offset across a DST change.
  let at = new Date(guess.getTime() - zoneOffsetMinutes(guess, tz) * 60_000);
  at = new Date(guess.getTime() - zoneOffsetMinutes(at, tz) * 60_000);
  return at;
}

/**
 * Read a time the model wrote. With an offset or Z it is exact; a bare
 * "2026-11-03T14:30" or "2026-11-03 14:30" is the person's local time.
 */
export function parseWhen(value: string, tz: string): Date | null {
  const v = value.trim();
  if (!v) return null;
  if (/[zZ]$|[+-]\d\d:?\d\d$/.test(v)) {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{1,2}:\d{2}))?/.exec(v);
  if (!m) return null;
  return zonedToUtc(m[1]!, m[2] ?? "00:00", tz);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "Tue 3 Nov, 14:30" in the person's zone. */
export function spokenTime(at: Date, tz: string, withDay = true): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    ...(withDay ? { weekday: "short", day: "numeric", month: "short" } : {}),
    hour: "2-digit",
    minute: "2-digit",
  }).format(at);
}

/** "14:30" style local time with an explicit offset, for APIs that want RFC 3339. */
export function rfc3339(at: Date, tz: string): string {
  const off = zoneOffsetMinutes(at, tz);
  const local = new Date(at.getTime() + off * 60_000).toISOString().slice(0, 19);
  const sign = off >= 0 ? "+" : "-";
  const abs = Math.abs(off);
  return `${local}${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}
