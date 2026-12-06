import Link from "next/link";
import { DashboardShell } from "@/components/shared/dashboard-shell";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { getAcademicContext } from "@/features/academic/context";
import {
  changedNote,
  coversDay,
  formatEventWhen,
  groupByMonth,
  isMonth,
  kindLabel,
  monthGrid,
  monthLabel,
  shiftMonth,
  type CalendarEvent,
} from "@/features/calendar/core";
import { getVisibleEvents } from "@/features/calendar/queries";
import { addDays, formatDisplayDate, getLagosDateString, lagosDateTimeLocalToUtcIso } from "@/lib/dates";
import { requireUserSession } from "@/lib/supabase/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function EventLine({ event }: { event: CalendarEvent }) {
  const cancelled = event.status === "cancelled";
  const changed = changedNote(event);
  return (
    <li className="space-y-1 py-3" data-testid="calendar-event">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`font-medium ${cancelled ? "text-muted-foreground line-through" : ""}`}>{event.title}</span>
        <Badge variant="outline">{kindLabel(event.kind)}</Badge>
        {cancelled ? <Badge variant="destructive">Cancelled</Badge> : null}
      </div>
      <p className="text-sm text-muted-foreground">
        {formatEventWhen(event)}
        {event.location ? ` · ${event.location}` : ""}
      </p>
      {changed ? <p className="text-xs font-medium text-amber-700 dark:text-amber-400">{changed}</p> : null}
      {event.description && !cancelled ? <p className="text-sm">{event.description}</p> : null}
    </li>
  );
}

export default async function StudentCalendarPage(props: PageProps<"/timetable/calendar">) {
  const user = await requireUserSession();
  const params = await props.searchParams;
  const today = getLagosDateString();
  const view = params.view === "month" ? "month" : "list";
  const month = typeof params.month === "string" && isMonth(params.month) ? params.month : today.slice(0, 7);

  const range =
    view === "month"
      ? { from: `${month}-01`, to: addDays(`${shiftMonth(month, 1)}-01`, -1) }
      : { from: today, to: addDays(today, 180) };
  const supabase = await createServerSupabaseClient();
  const [academic, { data: profile }, events] = await Promise.all([
    getAcademicContext(),
    supabase.from("profiles").select("full_name, nickname, avatar_url").eq("id", user.id).maybeSingle(),
    getVisibleEvents({
      from: lagosDateTimeLocalToUtcIso(`${range.from}T00:00`),
      to: lagosDateTimeLocalToUtcIso(`${range.to}T23:59`),
    }),
  ]);

  const tab = (active: boolean) =>
    `rounded-full border px-3 py-1 text-xs ${active ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`;

  return (
    <DashboardShell
      currentLabel="Academic calendar"
      displayName={(profile?.nickname || profile?.full_name) ?? undefined}
      avatarUrl={profile?.avatar_url ?? null}
      academic={academic}
    >
      <div className="space-y-6">
        <PageHeader
          eyebrow={academic.sessionLabel ?? "Academic calendar"}
          title="Academic calendar"
          description="Registration, exams, holidays and deadlines from the department. Changes are marked so you never miss a move."
        />

        <nav aria-label="Calendar view" className="flex flex-wrap items-center gap-2">
          <Link href="/timetable/calendar" className={tab(view === "list")} aria-current={view === "list" ? "page" : undefined}>List</Link>
          <Link href={`/timetable/calendar?view=month&month=${month}`} className={tab(view === "month")} aria-current={view === "month" ? "page" : undefined}>Month</Link>
        </nav>

        {view === "list" ? (
          events.length === 0 ? (
            <EmptyState
              title="Nothing on the calendar yet"
              description="Dates the department publishes, such as registration, exams and holidays, appear here."
            />
          ) : (
            <div className="space-y-4">
              {groupByMonth(events).map((group) => (
                <Card key={group.month} className="px-4 py-2">
                  <h3 className="pt-2 text-sm font-semibold">{monthLabel(group.month)}</h3>
                  <ul className="divide-y divide-border/60">
                    {group.events.map((event) => <EventLine key={event.id} event={event} />)}
                  </ul>
                </Card>
              ))}
            </div>
          )
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <Link href={`/timetable/calendar?view=month&month=${shiftMonth(month, -1)}`} className="text-sm text-primary hover:underline">
                ← {monthLabel(shiftMonth(month, -1))}
              </Link>
              <h3 className="text-base font-semibold">{monthLabel(month)}</h3>
              <Link href={`/timetable/calendar?view=month&month=${shiftMonth(month, 1)}`} className="text-sm text-primary hover:underline">
                {monthLabel(shiftMonth(month, 1))} →
              </Link>
            </div>
            <Card className="overflow-hidden p-0">
              <table className="w-full table-fixed border-collapse text-xs">
                <caption className="sr-only">{monthLabel(month)}</caption>
                <thead>
                  <tr>
                    {WEEKDAYS.map((day) => (
                      <th key={day} scope="col" className="border-b border-border/60 py-2 font-medium text-muted-foreground">{day}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {monthGrid(month).map((week) => (
                    <tr key={week[0].date}>
                      {week.map(({ date, inMonth }) => {
                        const dayEvents = events.filter((event) => coversDay(event, date));
                        return (
                          <td
                            key={date}
                            className={`h-16 border border-border/40 p-1 align-top sm:h-24 ${inMonth ? "" : "bg-muted/30 text-muted-foreground"} ${date === today ? "bg-primary/5" : ""}`}
                          >
                            <span className={`block text-[0.7rem] ${date === today ? "font-bold text-primary" : ""}`}>
                              <span className="sr-only">{formatDisplayDate(date)}</span>
                              <span aria-hidden>{Number(date.slice(8))}</span>
                            </span>
                            <ul className="space-y-0.5">
                              {dayEvents.slice(0, 3).map((event) => (
                                <li
                                  key={event.id}
                                  title={event.title}
                                  className={`truncate rounded px-1 ${event.status === "cancelled" ? "text-muted-foreground line-through" : "bg-primary/10 text-primary"}`}
                                >
                                  {event.title}
                                </li>
                              ))}
                              {dayEvents.length > 3 ? <li className="text-muted-foreground">+{dayEvents.length - 3} more</li> : null}
                            </ul>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
            {events.length > 0 ? (
              <Card className="px-4 py-2">
                <h3 className="pt-2 text-sm font-semibold">In {monthLabel(month)}</h3>
                <ul className="divide-y divide-border/60">
                  {events.map((event) => <EventLine key={event.id} event={event} />)}
                </ul>
              </Card>
            ) : (
              <p className="text-sm text-muted-foreground">Nothing published for {monthLabel(month)}.</p>
            )}
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
