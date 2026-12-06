import { CalendarClock, MapPin } from "lucide-react";
import { DashboardShell } from "@/components/shared/dashboard-shell";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { requireUserSession } from "@/lib/supabase/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { formatDisplayDate, formatTime, getLagosDateString } from "@/lib/dates";
import { getAcademicContext } from "@/features/academic/context";
import { getMyCourses } from "@/features/timetable/my-courses-queries";
import { enrolmentTypeLabel, totalUnits } from "@/features/timetable/my-courses";

export const dynamic = "force-dynamic";

export default async function MyCoursesPage() {
  const user = await requireUserSession();
  const supabase = await createServerSupabaseClient();
  const today = getLagosDateString();

  const [academic, { data: profile }] = await Promise.all([
    getAcademicContext(),
    supabase.from("profiles").select("full_name, nickname, avatar_url").eq("id", user.id).maybeSingle(),
  ]);
  const { source, courses } = await getMyCourses(academic.levelCode, today).catch(() => ({
    source: "none" as const,
    courses: [],
  }));
  const units = totalUnits(courses);

  const description =
    source === "enrolled"
      ? "The courses you are enrolled in this semester, with each one's next lecture."
      : source === "level"
        ? `Courses offered to Level ${academic.levelCode} this semester. Your own list appears here once your enrolment is recorded.`
        : "Your courses appear here once you choose your level for this session.";

  return (
    <DashboardShell
      currentLabel="My courses"
      displayName={(profile?.nickname || profile?.full_name) ?? undefined}
      avatarUrl={profile?.avatar_url ?? null}
      academic={academic}
    >
      <div className="space-y-6">
        <PageHeader
          eyebrow={academic.semesterLabel ?? "This semester"}
          title="My courses"
          description={description}
        />

        {courses.length === 0 ? (
          source === "none" ? (
            <EmptyState
              title="Choose your level first"
              description="Your timetable, courses and announcements follow your level."
              action={{ label: "Choose your level", href: "/settings/profile" }}
            />
          ) : (
            <EmptyState
              title="No courses yet"
              description="No courses have been set up for this semester yet. Check back once the timetable is published."
            />
          )
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              {courses.length} course{courses.length === 1 ? "" : "s"}
              {units > 0 ? ` · ${units} unit${units === 1 ? "" : "s"}` : ""}
            </p>
            <Card className="border-border/80 bg-card py-0">
              <ul className="divide-y divide-border/60">
                {courses.map((c) => {
                  const type = enrolmentTypeLabel(c.type);
                  return (
                    <li key={c.courseId} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-primary">{c.code}</span>
                          {type && type !== "Core" ? <Badge variant="outline" className="text-[11px]">{type}</Badge> : null}
                          {c.units ? <span className="text-xs text-muted-foreground">{c.units} units</span> : null}
                        </div>
                        <p className="mt-0.5 text-sm font-medium text-foreground">{c.title}</p>
                      </div>
                      <div className="shrink-0 text-xs text-muted-foreground sm:text-right">
                        {c.next ? (
                          <>
                            <p className="flex items-center gap-1.5 sm:justify-end">
                              <CalendarClock className="h-3.5 w-3.5" aria-hidden />
                              <span>
                                Next: {c.next.date === today ? "Today" : formatDisplayDate(c.next.date, { weekday: "short", day: "numeric", month: "short" })},{" "}
                                {formatTime(c.next.start)}
                              </span>
                            </p>
                            <p className="mt-0.5 flex items-center gap-1.5 sm:justify-end">
                              <MapPin className="h-3.5 w-3.5" aria-hidden />
                              {c.next.venue}
                            </p>
                          </>
                        ) : (
                          <p>No upcoming lecture scheduled</p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Card>
          </>
        )}
      </div>
    </DashboardShell>
  );
}
