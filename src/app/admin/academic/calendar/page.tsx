import Link from "next/link";
import { AdminShell } from "@/components/shared/admin-shell";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getAcademicSessions } from "@/features/academic/queries";
import { EVENT_KINDS, EVENT_STATUSES, KIND_LABELS, STATUS_LABELS, changedNote, formatEventWhen, kindLabel, statusLabel } from "@/features/calendar/core";
import { getSessionEvents } from "@/features/calendar/queries";
import { requireCalendarEditorPage } from "@/lib/auth/access-server";
import { EventForm } from "../_components/calendar-forms";

export const dynamic = "force-dynamic";

function audienceSummary(audiences: Array<{ audience_kind: string; level_code: string | null }>): string {
  if (audiences.length === 0) return "No audience yet";
  if (audiences.some((a) => a.audience_kind === "department")) return "Whole department";
  return audiences.map((a) => (a.audience_kind === "level" ? `Level ${a.level_code}` : "Course")).join(", ");
}

export default async function AdminCalendarPage(props: PageProps<"/admin/academic/calendar">) {
  await requireCalendarEditorPage();
  const params = await props.searchParams;
  const sessions = await getAcademicSessions();
  const requested = typeof params.session === "string" ? params.session : null;
  const session = sessions.find((s) => s.id === requested) ?? sessions.find((s) => s.is_current) ?? sessions[0] ?? null;
  const kind = typeof params.kind === "string" && (EVENT_KINDS as readonly string[]).includes(params.kind) ? params.kind : null;
  const status = typeof params.status === "string" && (EVENT_STATUSES as readonly string[]).includes(params.status) ? params.status : null;

  const all = session ? await getSessionEvents(session.id) : [];
  const events = all.filter((e) => (!kind || e.kind === kind) && (status ? e.status === status : e.status !== "archived"));

  const href = (next: { session?: string; kind?: string | null; status?: string | null }) => {
    const q = new URLSearchParams();
    const s = next.session ?? session?.id;
    if (s) q.set("session", s);
    const k = next.kind === undefined ? kind : next.kind;
    const st = next.status === undefined ? status : next.status;
    if (k) q.set("kind", k);
    if (st) q.set("status", st);
    return `/admin/academic/calendar?${q.toString()}`;
  };
  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1 ${active ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`;

  return (
    <AdminShell currentLabel="Calendar">
      <div className="space-y-6">
        <PageHeader
          eyebrow="Admin · Academic"
          title="Academic calendar"
          description="Registration, exams, holidays and deadlines. New events start as drafts; students see them once published."
          action={<Link href="/admin/academic/sessions" className="text-sm text-primary hover:underline">Term dates</Link>}
        />

        {!session ? (
          <p className="text-sm text-muted-foreground">
            Create an academic session first in{" "}
            <Link href="/admin/academic/sessions" className="text-primary hover:underline">Sessions &amp; semesters</Link>.
          </p>
        ) : (
          <>
            {sessions.length > 1 ? (
              <nav aria-label="Session" className="flex flex-wrap gap-2 text-xs">
                {sessions.map((s) => (
                  <Link key={s.id} href={href({ session: s.id })} className={chip(s.id === session.id)} aria-current={s.id === session.id ? "page" : undefined}>
                    {s.label}
                  </Link>
                ))}
              </nav>
            ) : null}

            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-base">New event in {session.label}</CardTitle></CardHeader>
              <CardContent>
                <EventForm sessionId={session.id} semesters={session.semesters.map((s) => ({ id: s.id, label: s.label }))} />
              </CardContent>
            </Card>

            <div className="space-y-2">
              <nav aria-label="Filter by kind" className="flex flex-wrap gap-2 text-xs">
                <Link href={href({ kind: null })} className={chip(!kind)}>All kinds</Link>
                {EVENT_KINDS.map((k) => (
                  <Link key={k} href={href({ kind: k })} className={chip(kind === k)}>{KIND_LABELS[k]}</Link>
                ))}
              </nav>
              <nav aria-label="Filter by status" className="flex flex-wrap gap-2 text-xs">
                <Link href={href({ status: null })} className={chip(!status)}>Current</Link>
                {EVENT_STATUSES.map((s) => (
                  <Link key={s} href={href({ status: s })} className={chip(status === s)}>{STATUS_LABELS[s]}</Link>
                ))}
              </nav>
            </div>

            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-base">Events ({events.length})</CardTitle></CardHeader>
              <CardContent>
                {events.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No events match. Create one above.</p>
                ) : (
                  <ul className="divide-y divide-border/60">
                    {events.map((event) => {
                      const changed = changedNote(event);
                      return (
                        <li key={event.id} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">
                          <div className="min-w-0 space-y-1">
                            <Link href={`/admin/academic/calendar/${event.id}`} className={`font-medium text-primary hover:underline ${event.status === "cancelled" ? "line-through" : ""}`}>
                              {event.title}
                            </Link>
                            <p className="text-muted-foreground">
                              {formatEventWhen(event)} · {kindLabel(event.kind)} · {audienceSummary(event.academic_event_audiences)}
                            </p>
                            {changed ? <p className="text-xs text-amber-700 dark:text-amber-400">{changed}</p> : null}
                          </div>
                          <Badge variant={event.status === "published" ? "default" : event.status === "cancelled" ? "destructive" : "outline"}>
                            {statusLabel(event.status)}
                          </Badge>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </AdminShell>
  );
}
