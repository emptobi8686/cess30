import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminShell } from "@/components/shared/admin-shell";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getAcademicSessions } from "@/features/academic/queries";
import { changedNote, describeHistory, formatEventWhen, kindLabel, statusLabel } from "@/features/calendar/core";
import { getCalendarHistory, getEventForEditor } from "@/features/calendar/queries";
import { requireCalendarEditorPage } from "@/lib/auth/access-server";
import { formatTimestamp } from "@/lib/dates";
import { EventForm, EventStatusForm } from "../../_components/calendar-forms";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function AdminCalendarEventPage(props: PageProps<"/admin/academic/calendar/[id]">) {
  await requireCalendarEditorPage();
  const { id } = await props.params;
  const search = await props.searchParams;
  if (!UUID.test(id)) notFound();
  const [event, history, sessions] = await Promise.all([
    getEventForEditor(id),
    getCalendarHistory({ entity: "event", entityId: id }),
    getAcademicSessions(),
  ]);
  if (!event) notFound();
  const session = sessions.find((s) => s.id === event.session_id);
  const changed = changedNote(event);

  return (
    <AdminShell currentLabel="Calendar">
      <div className="space-y-6">
        <Link href={`/admin/academic/calendar?session=${event.session_id}`} className="text-sm text-primary hover:underline">← Academic calendar</Link>
        <PageHeader
          eyebrow={`Admin · Calendar · ${kindLabel(event.kind)}`}
          title={event.title}
          description={`${formatEventWhen(event)}${event.location ? ` · ${event.location}` : ""}`}
          action={<Badge variant={event.status === "published" ? "default" : event.status === "cancelled" ? "destructive" : "outline"}>{statusLabel(event.status)}</Badge>}
        />
        {search.created ? <p role="status" className="text-sm text-primary">Draft created. Publish it when it is ready for students.</p> : null}
        {changed ? <p className="text-sm text-amber-700 dark:text-amber-400">{changed} (version {event.version})</p> : null}

        <div className="grid gap-6 lg:grid-cols-3 [&>*]:min-w-0">
          <Card className="lg:col-span-2">
            <CardHeader className="pb-3"><CardTitle className="text-base">Details</CardTitle></CardHeader>
            <CardContent>
              {event.status === "archived" ? (
                <p className="text-sm text-muted-foreground">Archived events are kept for the record and cannot be edited.</p>
              ) : (
                <EventForm
                  sessionId={event.session_id}
                  semesters={(session?.semesters ?? []).map((s) => ({ id: s.id, label: s.label }))}
                  event={{ ...event, audiences: event.academic_event_audiences }}
                />
              )}
            </CardContent>
          </Card>
          <div className="space-y-6">
            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-base">Status</CardTitle></CardHeader>
              <CardContent><EventStatusForm eventId={event.id} status={event.status} /></CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-base">History</CardTitle></CardHeader>
              <CardContent>
                {history.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No changes recorded yet.</p>
                ) : (
                  <ol aria-label="Change history" className="space-y-3 text-sm">
                    {history.map((row) => (
                      <li key={row.id} className="space-y-0.5">
                        <p className="font-medium">{describeHistory(row)}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatTimestamp(row.changed_at, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                        </p>
                        {row.reason ? <p className="text-xs">Reason: {row.reason}</p> : null}
                      </li>
                    ))}
                  </ol>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </AdminShell>
  );
}
