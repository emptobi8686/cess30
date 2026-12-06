"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { calendarRpcMessage, parseEventForm } from "@/features/calendar/core";
import { errorState, successState, type ActionState } from "@/lib/action-state";
import { accessErrorMessage, requireCalendarEditor } from "@/lib/auth/guards";
import { logServerError } from "@/lib/errors";
import { isValidDateString } from "@/lib/dates";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function revalidateCalendar(eventId?: string) {
  revalidatePath("/admin/academic/calendar");
  if (eventId) revalidatePath(`/admin/academic/calendar/${eventId}`);
  revalidatePath("/admin/academic/sessions");
  revalidatePath("/timetable/calendar");
  revalidatePath("/dashboard");
}

/** Creates a draft (no eventId) or saves changes to an event. */
export async function saveEventAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  let createdId: string | null = null;
  try {
    await requireCalendarEditor();
    const eventId = String(formData.get("eventId") ?? "").trim();
    if (eventId && !UUID.test(eventId)) return errorState("Event not found.");
    const sessionId = String(formData.get("sessionId") ?? "");
    if (!UUID.test(sessionId)) return errorState("Choose a session.");
    const parsed = parseEventForm(formData);
    if (!parsed.ok) return errorState(parsed.error);
    const input = parsed.value;

    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.rpc("save_academic_event", {
      p_id: eventId || null,
      p_session_id: sessionId,
      p_semester_id: input.semesterId,
      p_kind: input.kind,
      p_title: input.title,
      p_description: input.description,
      p_location: input.location,
      p_starts_at: input.startsAt,
      p_ends_at: input.endsAt,
      p_all_day: input.allDay,
      p_audiences: input.audiences,
      p_reason: input.reason,
    });
    if (error) {
      logServerError("calendar.saveEvent", error);
      return errorState(calendarRpcMessage(error, "The event could not be saved."));
    }
    revalidateCalendar(eventId || undefined);
    if (eventId) return successState("Event saved.");
    createdId = typeof data === "string" ? data : null;
  } catch (error) {
    return errorState(accessErrorMessage(error, "The event could not be saved."));
  }
  // Outside the try: redirect() throws to navigate.
  if (createdId) redirect(`/admin/academic/calendar/${createdId}?created=1`);
  return successState("Draft created.");
}

const STATUS_DONE: Record<string, string> = {
  published: "Published. Students in the audience can see it now.",
  cancelled: "Cancelled. Students still see it, marked as cancelled.",
  archived: "Archived. Students no longer see it.",
};

export async function setEventStatusAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await requireCalendarEditor();
    const eventId = String(formData.get("eventId") ?? "");
    const status = String(formData.get("status") ?? "");
    const reason = String(formData.get("reason") ?? "").trim();
    if (!UUID.test(eventId)) return errorState("Event not found.");
    if (!(status in STATUS_DONE)) return errorState("Choose a valid change.");
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.rpc("set_academic_event_status", { p_id: eventId, p_status: status, p_reason: reason || null });
    if (error) {
      logServerError("calendar.setStatus", error);
      return errorState(calendarRpcMessage(error, "The event could not be updated."));
    }
    revalidateCalendar(eventId);
    return successState(STATUS_DONE[status]);
  } catch (error) {
    return errorState(accessErrorMessage(error, "The event could not be updated."));
  }
}

export async function updateTermDatesAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await requireCalendarEditor();
    const kind = String(formData.get("kind") ?? "");
    const id = String(formData.get("id") ?? "");
    const startsOn = String(formData.get("starts_on") ?? "");
    const endsOn = String(formData.get("ends_on") ?? "");
    const reason = String(formData.get("reason") ?? "").trim();
    if (kind !== "session" && kind !== "semester") return errorState("Choose a session or semester.");
    if (!UUID.test(id)) return errorState("Choose a session or semester.");
    if (!isValidDateString(startsOn) || !isValidDateString(endsOn)) return errorState("Choose both dates.");
    if (startsOn >= endsOn) return errorState("The start date must be before the end date.");
    if (reason.length < 8) return errorState("Give a reason of at least 8 characters.");

    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.rpc("update_term_dates", {
      p_kind: kind,
      p_id: id,
      p_starts_on: startsOn,
      p_ends_on: endsOn,
      p_reason: reason,
    });
    if (error) {
      logServerError("calendar.updateTermDates", error);
      return errorState(calendarRpcMessage(error, "The dates could not be changed."));
    }
    revalidateCalendar();
    revalidatePath("/admin/academic", "layout");
    revalidatePath("/timetable");
    const outside = typeof data === "number" ? data : 0;
    return successState(
      outside > 0
        ? `Dates saved. ${outside} lecture${outside === 1 ? " falls" : "s fall"} outside the new dates; lectures were not moved, so check the timetable.`
        : "Dates saved."
    );
  } catch (error) {
    return errorState(accessErrorMessage(error, "The dates could not be changed."));
  }
}
