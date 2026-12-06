"use client";

import { useActionState, useState } from "react";
import { FormStatus } from "@/components/shared/form-status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { LEVEL_CODES } from "@/features/academic/validation";
import { EVENT_KINDS, KIND_LABELS, type EventStatus } from "@/features/calendar/core";
import { saveEventAction, setEventStatusAction, updateTermDatesAction } from "@/features/calendar/actions";
import { IDLE_ACTION_STATE } from "@/lib/action-state";
import { getLagosDateString, utcIsoToLagosDateTimeLocal } from "@/lib/dates";

const SELECT = "h-9 w-full rounded-lg border border-input bg-background px-2 text-sm";

export type EventFormValues = {
  id: string;
  kind: string;
  title: string;
  description: string | null;
  location: string | null;
  semester_id: string | null;
  starts_at: string;
  ends_at: string | null;
  all_day: boolean;
  status: EventStatus;
  audiences: Array<{ audience_kind: string; level_code: string | null }>;
};

function lagosDay(iso: string | null): string {
  return iso ? getLagosDateString(new Date(iso)) : "";
}

export function EventForm({
  sessionId,
  semesters,
  event,
}: {
  sessionId: string;
  semesters: Array<{ id: string; label: string }>;
  event?: EventFormValues;
}) {
  const [state, action, pending] = useActionState(saveEventAction, IDLE_ACTION_STATE);
  const [allDay, setAllDay] = useState(event?.all_day ?? true);
  const id = (field: string) => `event-${event?.id ?? "new"}-${field}`;
  const isPublic = event?.status === "published" || event?.status === "cancelled";
  const forDepartment = !event || event.audiences.some((a) => a.audience_kind === "department");
  const levels = new Set(event?.audiences.filter((a) => a.audience_kind === "level").map((a) => a.level_code) ?? []);

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="sessionId" value={sessionId} />
      {event ? <input type="hidden" name="eventId" value={event.id} /> : null}
      <input type="hidden" name="allDay" value={allDay ? "true" : "false"} />

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={id("title")}>Title</Label>
          <Input id={id("title")} name="title" defaultValue={event?.title} minLength={3} maxLength={160} required placeholder="e.g. First semester examinations" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={id("kind")}>Kind</Label>
          <select id={id("kind")} name="kind" defaultValue={event?.kind ?? "academic_activity"} className={SELECT}>
            {EVENT_KINDS.map((kind) => <option key={kind} value={kind}>{KIND_LABELS[kind]}</option>)}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={id("semester")}>Semester</Label>
          <select id={id("semester")} name="semesterId" defaultValue={event?.semester_id ?? ""} className={SELECT}>
            <option value="">Whole session</option>
            {semesters.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={id("location")}>Place (optional)</Label>
          <Input id={id("location")} name="location" defaultValue={event?.location ?? ""} maxLength={160} placeholder="e.g. Faculty of Engineering auditorium" />
        </div>
      </div>

      <fieldset className="space-y-3">
        <legend className="text-sm font-medium">When</legend>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
          All day
        </label>
        {allDay ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={id("start-date")}>First day</Label>
              <Input id={id("start-date")} name="startDate" type="date" defaultValue={lagosDay(event?.starts_at ?? null)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={id("end-date")}>Last day (optional)</Label>
              <Input id={id("end-date")} name="endDate" type="date" defaultValue={lagosDay(event?.ends_at ?? null)} />
            </div>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={id("starts")}>Starts (Lagos time)</Label>
              <Input id={id("starts")} name="startsAt" type="datetime-local" defaultValue={utcIsoToLagosDateTimeLocal(event?.starts_at)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={id("ends")}>Ends (optional)</Label>
              <Input id={id("ends")} name="endsAt" type="datetime-local" defaultValue={utcIsoToLagosDateTimeLocal(event?.ends_at)} />
            </div>
          </div>
        )}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Who it is for</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" name="audience" value="department" defaultChecked={forDepartment} />
            Whole department
          </label>
          {LEVEL_CODES.map((level) => (
            <label key={level} className="flex items-center gap-2">
              <input type="checkbox" name="audience" value={`level:${level}`} defaultChecked={levels.has(level)} />
              Level {level}
            </label>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Whole department includes every level and students still awaiting verification.</p>
      </fieldset>

      <div className="space-y-1.5">
        <Label htmlFor={id("description")}>Details (optional)</Label>
        <Textarea id={id("description")} name="description" defaultValue={event?.description ?? ""} maxLength={2000} rows={3} />
      </div>

      {isPublic ? (
        <div className="space-y-1.5">
          <Label htmlFor={id("reason")}>Reason for the change</Label>
          <Input id={id("reason")} name="reason" maxLength={300} placeholder="Needed when you move the date or place; students see the event marked as changed" />
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : event ? "Save changes" : "Create draft"}</Button>
        <FormStatus state={state} />
      </div>
    </form>
  );
}

const TRANSITIONS: Record<EventStatus, Array<{ status: "published" | "cancelled" | "archived"; label: string; needsReason: boolean }>> = {
  draft: [
    { status: "published", label: "Publish", needsReason: false },
    { status: "archived", label: "Archive draft", needsReason: false },
  ],
  published: [
    { status: "cancelled", label: "Cancel event", needsReason: true },
    { status: "archived", label: "Archive", needsReason: false },
  ],
  cancelled: [
    { status: "published", label: "Restore", needsReason: true },
    { status: "archived", label: "Archive", needsReason: false },
  ],
  archived: [],
};

export function EventStatusForm({ eventId, status }: { eventId: string; status: EventStatus }) {
  const [state, action, pending] = useActionState(setEventStatusAction, IDLE_ACTION_STATE);
  const options = TRANSITIONS[status];
  if (options.length === 0) return <p className="text-sm text-muted-foreground">Archived events cannot be changed.</p>;
  const reasonId = `status-reason-${eventId}`;
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="eventId" value={eventId} />
      {options.some((o) => o.needsReason) ? (
        <div className="space-y-1.5">
          <Label htmlFor={reasonId}>Reason (needed to cancel or restore)</Label>
          <Input id={reasonId} name="reason" maxLength={300} placeholder="e.g. Senate moved the exam period" />
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <Button
            key={option.status}
            type="submit"
            name="status"
            value={option.status}
            size="sm"
            variant={option.status === "published" ? "default" : "outline"}
            disabled={pending}
          >
            {option.label}
          </Button>
        ))}
      </div>
      <FormStatus state={state} />
    </form>
  );
}

export function TermDatesForm({
  kind,
  id,
  label,
  startsOn,
  endsOn,
}: {
  kind: "session" | "semester";
  id: string;
  label: string;
  startsOn: string;
  endsOn: string;
}) {
  const [state, action, pending] = useActionState(updateTermDatesAction, IDLE_ACTION_STATE);
  const field = (name: string) => `term-${id}-${name}`;
  return (
    <details className="group rounded-lg border border-border/60 px-3 py-2 text-sm">
      <summary className="cursor-pointer text-primary">Change dates of {label}</summary>
      <form action={action} className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_2fr_auto] sm:items-end">
        <input type="hidden" name="kind" value={kind} />
        <input type="hidden" name="id" value={id} />
        <div className="space-y-1.5">
          <Label htmlFor={field("start")}>Starts</Label>
          <Input id={field("start")} name="starts_on" type="date" defaultValue={startsOn} required />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={field("end")}>Ends</Label>
          <Input id={field("end")} name="ends_on" type="date" defaultValue={endsOn} required />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={field("reason")}>Reason</Label>
          <Input id={field("reason")} name="reason" minLength={8} maxLength={300} required placeholder="e.g. Senate approved a two-week extension" />
        </div>
        <Button type="submit" variant="outline" disabled={pending}>{pending ? "Saving…" : "Save dates"}</Button>
        <div className="sm:col-span-4">
          <FormStatus state={state} />
          <p className="mt-1 text-xs text-muted-foreground">Lectures are never moved automatically. You are told how many fall outside the new dates.</p>
        </div>
      </form>
    </details>
  );
}
