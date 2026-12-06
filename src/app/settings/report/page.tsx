import { DashboardShell } from "@/components/shared/dashboard-shell";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { REPORT_KINDS, REPORT_KIND_SHORT, type ReportKind } from "@/features/reports/core";
import { getMyReports } from "@/features/reports/queries";
import { getSessionById } from "@/features/timetable/queries";
import { formatTimestamp } from "@/lib/dates";
import { requireUserSession } from "@/lib/supabase/auth";
import { ReportProblemForm } from "./report-form";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATUS_LABELS = { open: "Open", resolved: "Fixed", dismissed: "Closed" } as const;

export default async function ReportProblemPage(props: PageProps<"/settings/report">) {
  const user = await requireUserSession();
  const params = await props.searchParams;
  const str = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : "");
  const kind: ReportKind = (REPORT_KINDS as readonly string[]).includes(str("kind")) ? (str("kind") as ReportKind) : "timetable";
  const lectureId = UUID.test(str("lecture")) ? str("lecture") : null;
  const from = str("from");
  const pagePath = from.startsWith("/") && !from.startsWith("//") ? from.slice(0, 200) : null;
  const [lecture, mine] = await Promise.all([
    lectureId ? getSessionById(lectureId).catch(() => null) : Promise.resolve(null),
    getMyReports(user.id),
  ]);
  const lectureLabel = lecture
    ? `${lecture.courses?.course_code ?? "Lecture"} on ${lecture.lecture_date} at ${lecture.start_time.slice(0, 5)}, ${lecture.venue}`
    : null;

  return (
    <DashboardShell currentLabel="Settings">
      <div className="space-y-6">
        <PageHeader eyebrow="Help" title="Report a problem" description="Tell us about a wrong lecture time or venue, a mistake in your courses or calendar, or something in BLUEPRINT that is not working." />
        <div className="grid gap-6 lg:grid-cols-3 [&>*]:min-w-0">
          <Card className="lg:col-span-2">
            <CardContent className="py-6">
              <ReportProblemForm kind={kind} lectureId={lecture ? lectureId : null} lectureLabel={lectureLabel} pagePath={pagePath} />
            </CardContent>
          </Card>
          <Card className="h-fit">
            <CardHeader className="pb-2"><CardTitle className="text-base">Your reports</CardTitle></CardHeader>
            <CardContent>
              {mine.length === 0 ? <p className="text-sm text-muted-foreground">You have not sent any reports.</p> : (
                <ul className="space-y-3 text-sm">
                  {mine.map((r) => (
                    <li key={r.id}>
                      <p className="font-medium">{REPORT_KIND_SHORT[r.kind]} · {STATUS_LABELS[r.status]}</p>
                      <p className="line-clamp-2 text-muted-foreground">{r.details}</p>
                      {r.resolution_note ? <p className="text-xs">Reply: {r.resolution_note}</p> : null}
                      <p className="text-xs text-muted-foreground">{formatTimestamp(r.created_at, { day: "numeric", month: "short" })}</p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </DashboardShell>
  );
}
