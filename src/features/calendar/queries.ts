import "server-only";

import { createServerSupabaseClient } from "@/lib/supabase/server";
import { logServerError } from "@/lib/errors";
import type { CalendarEvent, HistoryRow } from "@/features/calendar/core";

const EVENT_COLUMNS =
  "id, session_id, semester_id, kind, title, description, location, starts_at, ends_at, all_day, status, version, changed_at, published_at, updated_at";

const LOOKBACK_MS = 120 * 24 * 60 * 60 * 1000;

export type CalendarAudience = { audience_kind: string; level_code: string | null };

export type AdminCalendarEvent = CalendarEvent & {
  session_id: string;
  semester_id: string | null;
  published_at: string | null;
  updated_at: string;
  academic_event_audiences: CalendarAudience[];
};

/**
 * Events the signed-in student may see between two instants (RLS: published or cancelled
 * events whose audience matches them). Returns [] when the calendar cannot be read, so a
 * calendar problem never takes Home down.
 */
export async function getVisibleEvents(range: { from: string; to: string }): Promise<CalendarEvent[]> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("academic_events")
    .select(EVENT_COLUMNS)
    .in("status", ["published", "cancelled"])
    .lte("starts_at", range.to)
    // Long events (an exam period, a semester break) start well before the window.
    .gte("starts_at", new Date(new Date(range.from).getTime() - LOOKBACK_MS).toISOString())
    .order("starts_at")
    .limit(300);
  if (error) {
    logServerError("calendar.visibleEvents", error);
    return [];
  }
  return ((data ?? []) as CalendarEvent[]).filter((event) => Date.parse(event.ends_at ?? event.starts_at) >= Date.parse(range.from));
}

/** Every event in a session for editors (drafts and archived included). */
export async function getSessionEvents(sessionId: string): Promise<AdminCalendarEvent[]> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("academic_events")
    .select(`${EVENT_COLUMNS}, academic_event_audiences ( audience_kind, level_code )`)
    .eq("session_id", sessionId)
    .order("starts_at");
  if (error) throw new Error("Could not load calendar events.");
  return (data ?? []) as AdminCalendarEvent[];
}

export async function getEventForEditor(id: string): Promise<AdminCalendarEvent | null> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("academic_events")
    .select(`${EVENT_COLUMNS}, academic_event_audiences ( audience_kind, level_code )`)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error("Could not load the event.");
  return (data as AdminCalendarEvent | null) ?? null;
}

/** Change history (editors only under RLS), newest first. */
export async function getCalendarHistory(filter: { entity: "event"; entityId: string } | { entity: "term"; limit?: number }): Promise<HistoryRow[]> {
  const supabase = await createServerSupabaseClient();
  let query = supabase
    .from("academic_calendar_history")
    .select("id, entity, entity_id, action, status, old_values, new_values, reason, changed_at")
    .order("changed_at", { ascending: false })
    .order("id", { ascending: false });
  query =
    filter.entity === "event"
      ? query.eq("entity", "event").eq("entity_id", filter.entityId).limit(50)
      : query.in("entity", ["session", "semester"]).eq("action", "updated").limit(filter.limit ?? 10);
  const { data, error } = await query;
  if (error) {
    logServerError("calendar.history", error);
    return [];
  }
  return (data ?? []) as HistoryRow[];
}
