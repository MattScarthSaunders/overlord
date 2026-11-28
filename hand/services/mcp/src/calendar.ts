import { config } from "./config.js";
import { addDays, localDate, parseWhen, rfc3339, spokenTime, zonedToUtc } from "./time.js";

/**
 * The person's own Google Calendar, through the refresh token they granted at the
 * portal (vault key "google"). Only their primary calendar.
 */

export const CALENDAR_TOOL_DEFS = [
  {
    name: "calendar.events",
    description:
      "The person's calendar events for a day or range (defaults to the rest of today). Use for \"what's on today\", \"am I free Thursday afternoon\", \"when's my 1:1 with Dan\".",
    inputSchema: {
      type: "object",
      properties: {
        date: { type: "string", description: "YYYY-MM-DD in their time zone, or today / tomorrow. Ignored when from is given." },
        from: { type: "string", description: "Start of range, local time YYYY-MM-DDTHH:MM" },
        to: { type: "string", description: "End of range, local time YYYY-MM-DDTHH:MM" },
        query: { type: "string", description: "Optional text to match in titles, attendees or descriptions" },
      },
    },
  },
  {
    name: "calendar.next_meeting",
    description: "The person's next calendar event that has not started, with who is in it and where.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "calendar.free_slots",
    description: "Free time on one day of the person's calendar, within working hours.",
    inputSchema: {
      type: "object",
      properties: {
        date: { type: "string", description: "YYYY-MM-DD, today or tomorrow. Default today." },
        duration_minutes: { type: "number", description: "Shortest useful slot. Default 30." },
        earliest: { type: "string", description: "HH:MM, default 09:00" },
        latest: { type: "string", description: "HH:MM, default 18:00" },
      },
    },
  },
  {
    name: "calendar.create_event",
    description:
      "Put an event in the person's calendar, optionally inviting colleagues by email. The person confirms before it is created.",
    inputSchema: {
      type: "object",
      required: ["title", "start"],
      properties: {
        title: { type: "string" },
        start: { type: "string", description: "Local time YYYY-MM-DDTHH:MM" },
        end: { type: "string", description: "Local time YYYY-MM-DDTHH:MM. Or give duration_minutes." },
        duration_minutes: { type: "number" },
        attendees: { type: "array", items: { type: "string" }, description: "Email addresses to invite" },
        description: { type: "string" },
        location: { type: "string" },
        video: { type: "boolean", description: "Add a Google Meet link" },
      },
    },
  },
] as const;

export function calendarConfigured(): boolean {
  return Boolean(config.googleClientId && config.googleClientSecret);
}

export class CalendarError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const accessTokens = new Map<string, { token: string; exp: number }>();

async function accessToken(refreshToken: string): Promise<string> {
  const hit = accessTokens.get(refreshToken);
  if (hit && hit.exp > Date.now() + 60_000) return hit.token;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: config.googleClientId,
      client_secret: config.googleClientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !json.access_token) {
    throw new CalendarError(
      json.error === "invalid_grant" ? "reconnect" : "token_failed",
      json.error === "invalid_grant"
        ? `Google access has expired or been revoked. Reconnect Calendar at ${config.setupHint}.`
        : `Google token refresh failed (${json.error ?? res.status}).`,
    );
  }
  accessTokens.set(refreshToken, { token: json.access_token, exp: Date.now() + (json.expires_in ?? 3600) * 1000 });
  return json.access_token;
}

async function gcal<T>(refreshToken: string, path: string, init?: { method?: string; query?: Record<string, string>; body?: unknown }): Promise<T> {
  const url = new URL(`https://www.googleapis.com/calendar/v3/${path}`);
  for (const [k, v] of Object.entries(init?.query ?? {})) url.searchParams.set(k, v);
  const res = await fetch(url, {
    method: init?.method ?? "GET",
    headers: {
      authorization: `Bearer ${await accessToken(refreshToken)}`,
      ...(init?.body ? { "content-type": "application/json" } : {}),
    },
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok) throw new CalendarError(`http_${res.status}`, `Google Calendar ${res.status}: ${json.error?.message ?? "error"}`);
  return json;
}

interface GEvent {
  id: string;
  summary?: string;
  status?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  location?: string;
  hangoutLink?: string;
  htmlLink?: string;
  organizer?: { email?: string; self?: boolean };
  attendees?: { email?: string; displayName?: string; self?: boolean; responseStatus?: string; resource?: boolean }[];
  description?: string;
  transparency?: string;
}

export interface CalEvent {
  title: string;
  start: string;
  end: string;
  /** Said aloud: "Tue 3 Nov, 14:30". */
  when: string;
  all_day: boolean;
  location?: string;
  video?: string;
  attendees: string[];
  my_response?: string;
  organizer?: string;
  link?: string;
}

function simplify(e: GEvent, tz: string): CalEvent {
  const allDay = Boolean(e.start?.date && !e.start?.dateTime);
  const start = e.start?.dateTime ?? e.start?.date ?? "";
  const end = e.end?.dateTime ?? e.end?.date ?? "";
  const people = (e.attendees ?? []).filter((a) => !a.self && !a.resource);
  return {
    title: e.summary ?? "(no title)",
    start,
    end,
    when: allDay ? `${start} (all day)` : spokenTime(new Date(start), tz),
    all_day: allDay,
    location: e.location,
    video: e.hangoutLink,
    attendees: people.slice(0, 8).map((a) => a.displayName ?? a.email ?? "?").concat(people.length > 8 ? [`+${people.length - 8} more`] : []),
    my_response: e.attendees?.find((a) => a.self)?.responseStatus,
    organizer: e.organizer?.self ? "you" : e.organizer?.email,
    link: e.htmlLink,
  };
}

async function listEvents(refreshToken: string, from: Date, to: Date, tz: string, q?: string): Promise<CalEvent[]> {
  const json = await gcal<{ items?: GEvent[] }>(refreshToken, "calendars/primary/events", {
    query: {
      timeMin: from.toISOString(),
      timeMax: to.toISOString(),
      singleEvents: "true",
      orderBy: "startTime",
      maxResults: "50",
      timeZone: tz,
      ...(q ? { q } : {}),
    },
  });
  return (json.items ?? [])
    .filter((e) => e.status !== "cancelled" && e.attendees?.find((a) => a.self)?.responseStatus !== "declined")
    .map((e) => simplify(e, tz));
}

function dayOf(value: unknown, tz: string): string {
  const today = localDate(new Date(), tz);
  const v = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!v || v === "today") return today;
  if (v === "tomorrow") return addDays(today, 1);
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  return today;
}

export type CalendarResult = { spoken: string; result: unknown; refused?: boolean };

export async function runCalendarTool(opts: {
  tool: string;
  args: Record<string, unknown>;
  refreshToken: string | undefined;
  tz: string;
  externalSend: boolean;
}): Promise<CalendarResult> {
  const { tool, args, tz } = opts;
  if (!calendarConfigured()) {
    return { spoken: "Calendar is not set up on this Igor server.", result: { error: "calendar_not_configured" }, refused: true };
  }
  if (!opts.refreshToken) {
    return {
      spoken: `Your calendar isn't connected. Connect Google Calendar at ${config.setupHint}, then ask again.`,
      result: { error: "missing_credential", missing: "google" },
      refused: true,
    };
  }
  const rt = opts.refreshToken;
  try {
    switch (tool) {
      case "calendar.events": {
        let from: Date;
        let to: Date;
        const fromArg = typeof args.from === "string" ? parseWhen(args.from, tz) : null;
        if (fromArg) {
          from = fromArg;
          to = (typeof args.to === "string" ? parseWhen(args.to, tz) : null) ?? new Date(from.getTime() + 24 * 3600_000);
        } else {
          const day = dayOf(args.date, tz);
          from = zonedToUtc(day, "00:00", tz);
          to = zonedToUtc(addDays(day, 1), "00:00", tz);
          // "What's on today" means what is left of it.
          if (day === localDate(new Date(), tz) && !args.date) from = new Date(Math.max(from.getTime(), Date.now() - 30 * 60_000));
        }
        const events = await listEvents(rt, from, to, tz, typeof args.query === "string" ? args.query : undefined);
        return {
          spoken: events.length ? `${events.length} event${events.length === 1 ? "" : "s"}.` : "Nothing in the calendar for that time.",
          result: { time_zone: tz, from: rfc3339(from, tz), to: rfc3339(to, tz), events },
        };
      }
      case "calendar.next_meeting": {
        const now = new Date();
        const events = await listEvents(rt, now, new Date(now.getTime() + 7 * 24 * 3600_000), tz);
        const next = events.find((e) => !e.all_day && new Date(e.start) > now);
        return {
          spoken: next ? `Next is ${next.title} at ${next.when}.` : "Nothing in the next week.",
          result: { next: next ?? null, minutes_until: next ? Math.round((new Date(next.start).getTime() - now.getTime()) / 60_000) : null },
        };
      }
      case "calendar.free_slots": {
        const day = dayOf(args.date, tz);
        const minutes = Math.max(10, Number(args.duration_minutes ?? 30) || 30);
        const earliest = typeof args.earliest === "string" ? args.earliest : "09:00";
        const latest = typeof args.latest === "string" ? args.latest : "18:00";
        let cursor = zonedToUtc(day, earliest, tz);
        const stop = zonedToUtc(day, latest, tz);
        if (cursor < new Date()) cursor = new Date(Math.ceil(Date.now() / (15 * 60_000)) * 15 * 60_000);
        const busy = (await listEvents(rt, cursor, stop, tz)).filter((e) => !e.all_day);
        const slots: { from: string; to: string; minutes: number }[] = [];
        for (const e of busy) {
          const s = new Date(e.start);
          if (s.getTime() - cursor.getTime() >= minutes * 60_000) {
            slots.push({ from: spokenTime(cursor, tz, false), to: spokenTime(s, tz, false), minutes: Math.round((s.getTime() - cursor.getTime()) / 60_000) });
          }
          const en = new Date(e.end);
          if (en > cursor) cursor = en;
        }
        if (stop.getTime() - cursor.getTime() >= minutes * 60_000) {
          slots.push({ from: spokenTime(cursor, tz, false), to: spokenTime(stop, tz, false), minutes: Math.round((stop.getTime() - cursor.getTime()) / 60_000) });
        }
        return {
          spoken: slots.length ? `${slots.length} free slot${slots.length === 1 ? "" : "s"}.` : "No free slots that long.",
          result: { date: day, time_zone: tz, slots },
        };
      }
      case "calendar.create_event": {
        const start = typeof args.start === "string" ? parseWhen(args.start, tz) : null;
        if (!start) return { spoken: "I need a start time for that.", result: { error: "start_required" }, refused: true };
        const end =
          (typeof args.end === "string" ? parseWhen(args.end, tz) : null)
          ?? new Date(start.getTime() + (Number(args.duration_minutes ?? 30) || 30) * 60_000);
        const attendees = Array.isArray(args.attendees) ? args.attendees.map(String).filter((a) => a.includes("@")) : [];
        if (attendees.length && !opts.externalSend) {
          return {
            spoken: "Your mandate keeps invitations as drafts, so I can't invite people. I can put it in your own calendar instead.",
            result: { refused: true, reason: "external_send_off" },
            refused: true,
          };
        }
        const created = await gcal<GEvent>(rt, "calendars/primary/events", {
          method: "POST",
          query: { sendUpdates: attendees.length ? "all" : "none", ...(args.video ? { conferenceDataVersion: "1" } : {}) },
          body: {
            summary: String(args.title ?? "Hold"),
            description: typeof args.description === "string" ? args.description : undefined,
            location: typeof args.location === "string" ? args.location : undefined,
            start: { dateTime: rfc3339(start, tz), timeZone: tz },
            end: { dateTime: rfc3339(end, tz), timeZone: tz },
            attendees: attendees.map((email) => ({ email })),
            ...(args.video
              ? { conferenceData: { createRequest: { requestId: `hand-${Date.now()}`, conferenceSolutionKey: { type: "hangoutsMeet" } } } }
              : {}),
          },
        });
        const ev = simplify(created, tz);
        return { spoken: `Added ${ev.title} at ${ev.when}.`, result: { created: ev } };
      }
      default:
        return { spoken: `I don't know the calendar tool ${tool}.`, result: { error: "unknown_tool" }, refused: true };
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[mcp] ${tool} failed`, msg);
    return { spoken: msg, result: { error: msg, code: err instanceof CalendarError ? err.code : undefined }, refused: true };
  }
}

/** Today's remaining events, for the brief. Empty when not connected. */
export async function todaysEvents(refreshToken: string | undefined, tz: string): Promise<CalEvent[] | null> {
  if (!calendarConfigured() || !refreshToken) return null;
  const day = localDate(new Date(), tz);
  try {
    return await listEvents(refreshToken, new Date(Date.now() - 15 * 60_000), zonedToUtc(addDays(day, 1), "00:00", tz), tz);
  } catch (err) {
    console.warn("[mcp] brief calendar failed", err instanceof Error ? err.message : err);
    return null;
  }
}
