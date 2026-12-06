/**
 * Academic calendar: pure helpers shared by the admin pages, the student calendar and Home.
 *
 * Times are instants (timestamptz) shown in Africa/Lagos. An all-day event is stored as
 * Lagos midnight of its first day (starts_at) and, when it spans days, Lagos midnight of
 * its last day (ends_at), so the Lagos calendar date of each end is the day it covers.
 */

import { addDays, formatTimestamp, getLagosDateString, isValidDateString, lagosDateTimeLocalToUtcIso } from "@/lib/dates";
import { LEVEL_CODES } from "@/features/academic/validation";

export const EVENT_KINDS = ["registration", "exam", "holiday", "deadline", "department_event", "academic_activity"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const KIND_LABELS: Record<EventKind, string> = {
  registration: "Registration",
  exam: "Exams",
  holiday: "Holiday",
  deadline: "Deadline",
  department_event: "Department event",
  academic_activity: "Academic activity",
};

export const EVENT_STATUSES = ["draft", "published", "cancelled", "archived"] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export const STATUS_LABELS: Record<EventStatus, string> = {
  draft: "Draft",
  published: "Published",
  cancelled: "Cancelled",
  archived: "Archived",
};

export type CalendarEvent = {
  id: string;
  kind: EventKind;
  title: string;
  description: string | null;
  location: string | null;
  starts_at: string;
  ends_at: string | null;
  all_day: boolean;
  status: EventStatus;
  version: number;
  changed_at: string | null;
};

export function kindLabel(kind: string): string {
  return KIND_LABELS[kind as EventKind] ?? "Event";
}

export function statusLabel(status: string): string {
  return STATUS_LABELS[status as EventStatus] ?? status;
}

/** The Lagos calendar days an event covers: [first, last]. */
export function eventDays(event: Pick<CalendarEvent, "starts_at" | "ends_at">): { first: string; last: string } {
  const first = getLagosDateString(new Date(event.starts_at));
  const last = event.ends_at ? getLagosDateString(new Date(event.ends_at)) : first;
  return { first, last: last < first ? first : last };
}

export function coversDay(event: Pick<CalendarEvent, "starts_at" | "ends_at">, day: string): boolean {
  const { first, last } = eventDays(event);
  return first <= day && day <= last;
}

const DAY_FORMAT: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" };
const TIME_FORMAT: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" };

function time(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", { ...TIME_FORMAT, timeZone: "Africa/Lagos" });
}

/** "Mon 5 Jan" · "Mon 5 Jan – Fri 9 Jan" · "Mon 5 Jan, 09:00–11:00". */
export function formatEventWhen(event: Pick<CalendarEvent, "starts_at" | "ends_at" | "all_day">): string {
  const { first, last } = eventDays(event);
  const firstLabel = formatTimestamp(event.starts_at, DAY_FORMAT);
  if (event.all_day) {
    if (first === last || !event.ends_at) return firstLabel;
    return `${firstLabel} – ${formatTimestamp(event.ends_at, DAY_FORMAT)}`;
  }
  if (!event.ends_at) return `${firstLabel}, ${time(event.starts_at)}`;
  if (first === last) return `${firstLabel}, ${time(event.starts_at)}–${time(event.ends_at)}`;
  return `${firstLabel}, ${time(event.starts_at)} – ${formatTimestamp(event.ends_at, DAY_FORMAT)}, ${time(event.ends_at)}`;
}

/** "Changed on 3 Feb" once a published event has been moved, cancelled or restored. */
export function changedNote(event: Pick<CalendarEvent, "version" | "changed_at">): string | null {
  if (event.version <= 1 || !event.changed_at) return null;
  return `Changed on ${formatTimestamp(event.changed_at, { day: "numeric", month: "short" })}`;
}

/** Published or cancelled events touching [today, today + days - 1], soonest first. */
export function comingUp<T extends CalendarEvent>(events: T[], today: string, days = 14): T[] {
  const end = addDays(today, days - 1);
  return events
    .filter((event) => event.status === "published" || event.status === "cancelled")
    .filter((event) => {
      const { first, last } = eventDays(event);
      return last >= today && first <= end;
    })
    .sort(byStart);
}

export function byStart(a: Pick<CalendarEvent, "starts_at">, b: Pick<CalendarEvent, "starts_at">): number {
  return Date.parse(a.starts_at) - Date.parse(b.starts_at);
}

/** Events grouped by the month they start in ("2026-01"), in order. */
export function groupByMonth<T extends CalendarEvent>(events: T[]): Array<{ month: string; events: T[] }> {
  const groups = new Map<string, T[]>();
  for (const event of [...events].sort(byStart)) {
    const month = eventDays(event).first.slice(0, 7);
    groups.set(month, [...(groups.get(month) ?? []), event]);
  }
  return Array.from(groups, ([month, list]) => ({ month, events: list }));
}

export function monthLabel(month: string): string {
  return formatTimestamp(`${month}-15T12:00:00Z`, { month: "long", year: "numeric" });
}

export function isMonth(value: string | null | undefined): value is string {
  return !!value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const index = y * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** Monday-first weeks covering the month; days outside it are marked. */
export function monthGrid(month: string): Array<Array<{ date: string; inMonth: boolean }>> {
  const firstOfMonth = `${month}-01`;
  const weekday = new Date(`${firstOfMonth}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  let cursor = addDays(firstOfMonth, -((weekday + 6) % 7));
  const weeks: Array<Array<{ date: string; inMonth: boolean }>> = [];
  do {
    const week = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(cursor, i);
      return { date, inMonth: date.startsWith(month) };
    });
    weeks.push(week);
    cursor = addDays(cursor, 7);
  } while (cursor.startsWith(month));
  return weeks;
}

// ── Form input ─────────────────────────────────────────────────────────────────────────────

export type AudienceChoice = { audience_kind: "department" } | { audience_kind: "level"; level_code: string };

export type EventInput = {
  kind: EventKind;
  title: string;
  description: string | null;
  location: string | null;
  semesterId: string | null;
  allDay: boolean;
  startsAt: string;
  endsAt: string | null;
  audiences: AudienceChoice[];
  reason: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "department" or "level:200" checkboxes → audiences. The department wins over levels. */
export function parseAudienceChoices(values: string[]): AudienceChoice[] {
  if (values.includes("department")) return [{ audience_kind: "department" }];
  const levels = Array.from(new Set(values.filter((v) => v.startsWith("level:")).map((v) => v.slice(6))));
  return levels
    .filter((level) => (LEVEL_CODES as readonly string[]).includes(level))
    .sort()
    .map((level_code) => ({ audience_kind: "level", level_code }));
}

type FieldReader = { get(name: string): FormDataEntryValue | null; getAll(name: string): FormDataEntryValue[] };

function text(form: FieldReader, name: string): string {
  return String(form.get(name) ?? "").trim();
}

export function parseEventForm(form: FieldReader): { ok: true; value: EventInput } | { ok: false; error: string } {
  const kind = text(form, "kind");
  if (!(EVENT_KINDS as readonly string[]).includes(kind)) return { ok: false, error: "Choose what kind of event this is." };
  const title = text(form, "title");
  if (title.length < 3 || title.length > 160) return { ok: false, error: "Give the event a title (3 to 160 characters)." };
  const description = text(form, "description");
  if (description.length > 2000) return { ok: false, error: "Keep the description under 2000 characters." };
  const location = text(form, "location");
  if (location.length > 160) return { ok: false, error: "Keep the place under 160 characters." };
  const semesterId = text(form, "semesterId");
  if (semesterId && !UUID.test(semesterId)) return { ok: false, error: "Choose a valid semester." };

  const allDay = text(form, "allDay") !== "false";
  let startsAt: string;
  let endsAt: string | null = null;
  try {
    if (allDay) {
      const startDate = text(form, "startDate");
      const endDate = text(form, "endDate");
      if (!isValidDateString(startDate)) return { ok: false, error: "Choose the first day." };
      if (endDate && !isValidDateString(endDate)) return { ok: false, error: "Choose a valid last day." };
      if (endDate && endDate < startDate) return { ok: false, error: "The last day cannot be before the first day." };
      startsAt = lagosDateTimeLocalToUtcIso(`${startDate}T00:00`);
      endsAt = endDate && endDate !== startDate ? lagosDateTimeLocalToUtcIso(`${endDate}T00:00`) : null;
    } else {
      startsAt = lagosDateTimeLocalToUtcIso(text(form, "startsAt"));
      const ends = text(form, "endsAt");
      endsAt = ends ? lagosDateTimeLocalToUtcIso(ends) : null;
      if (endsAt && endsAt < startsAt) return { ok: false, error: "The event cannot end before it starts." };
    }
  } catch {
    return { ok: false, error: "Choose when the event starts." };
  }

  const audiences = parseAudienceChoices(form.getAll("audience").map(String));
  if (audiences.length === 0) return { ok: false, error: "Choose who the event is for." };
  const reason = text(form, "reason");

  return {
    ok: true,
    value: {
      kind: kind as EventKind,
      title,
      description: description || null,
      location: location || null,
      semesterId: semesterId || null,
      allDay,
      startsAt,
      endsAt,
      audiences,
      reason: reason || null,
    },
  };
}

/** Messages raised by migration 046 that are safe to show as-is. */
export const CALENDAR_RPC_MESSAGES = [
  "Calendar editor access required.",
  "Choose who the event is for (1 to 20 audiences).",
  "Choose who the event is for before publishing.",
  "The semester must belong to the chosen session.",
  "That event cannot be edited.",
  "Event not found.",
  "Give a reason for changing the date or place of a published event.",
  "Give a reason for cancelling or restoring an event.",
  "Give a reason for changing these dates.",
  "Give a reason of at least 8 characters.",
  "The start date must be before the end date.",
  "Academic session not found.",
  "Semester not found.",
] as const;

export function calendarRpcMessage(error: { code?: string; message?: string }, fallback: string): string {
  if (error.message && (CALENDAR_RPC_MESSAGES as readonly string[]).includes(error.message)) return error.message;
  if (error.message?.startsWith("An event cannot move from")) return "That change is not allowed for this event.";
  if (error.code === "23514") {
    if (error.message?.startsWith("Semester dates must fall within")) return error.message;
    return "Check the dates and details.";
  }
  return fallback;
}

// ── History ────────────────────────────────────────────────────────────────────────────────

export type HistoryRow = {
  id: number;
  entity_id: string;
  entity: "session" | "semester" | "event";
  action: "created" | "updated" | "deleted";
  status: string | null;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  reason: string | null;
  changed_at: string;
};

const FIELD_LABELS: Record<string, string> = {
  starts_at: "start",
  ends_at: "end",
  starts_on: "start date",
  ends_on: "end date",
  all_day: "all day",
  location: "place",
  title: "title",
  description: "description",
  kind: "kind",
  status: "status",
  semester_id: "semester",
  is_current: "current",
  label: "name",
};

const QUIET_FIELDS = new Set(["version", "changed_at", "published_at", "created_at", "id", "created_by"]);

/** A one-line summary of a history row, e.g. "Changed start, place" or "Cancelled". */
export function describeHistory(row: Pick<HistoryRow, "action" | "new_values">): string {
  if (row.action === "created") return "Created";
  if (row.action === "deleted") return "Deleted";
  const keys = Object.keys(row.new_values ?? {}).filter((key) => !QUIET_FIELDS.has(key));
  const status = row.new_values?.status;
  if (typeof status === "string" && keys.length === 1) {
    return { published: "Published", cancelled: "Cancelled", archived: "Archived" }[status] ?? `Status: ${status}`;
  }
  if (keys.length === 0) return "Updated";
  return `Changed ${keys.map((key) => FIELD_LABELS[key] ?? key.replace(/_/g, " ")).join(", ")}`;
}
