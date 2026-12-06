import Link from "next/link";
import { AdminShell } from "@/components/shared/admin-shell";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { REPORT_KIND_SHORT } from "@/features/reports/core";
import { getReportsQueue } from "@/features/reports/queries";
import { formatTimestamp } from "@/lib/dates";
import { getAccessContext } from "@/lib/auth/access-server";
import { ResolveReportForm } from "./resolve-form";

export const dynamic = "force-dynamic";

export default async function ReportsPage(props: PageProps<"/admin/reports">) {
  const params = await props.searchParams;
  const tab = params.tab === "closed" ? "closed" : "open";
  const [access, reports] = await Promise.all([getAccessContext(), getReportsQueue(tab)]);
  const scope = access?.isAdmin ? "every level and app problems" : `level ${access?.staffLevels.join(", ")} timetable and academic reports`;
  return (
    <AdminShell currentLabel="Reports">
      <div className="space-y-6">
        <PageHeader eyebrow="Workspace · Reports" title="Student reports"
          description={`Problems students reported: ${scope}. Your reply is shown to the student.`} />
        <nav aria-label="Report status" className="flex flex-wrap gap-2 text-sm">
          {(["open", "closed"] as const).map((key) => (
            <Link key={key} href={`/admin/reports?tab=${key}`} aria-current={key === tab ? "page" : undefined}
              className={key === tab ? "rounded-lg bg-primary px-3 py-1.5 text-primary-foreground" : "rounded-lg border px-3 py-1.5 hover:bg-muted"}>
              {key === "open" ? "Open" : "Closed"}
            </Link>
          ))}
        </nav>
        {reports.length === 0 ? <p className="text-sm text-muted-foreground">{tab === "open" ? "No open reports." : "Nothing closed yet."}</p> : (
          <ul className="space-y-3">
            {reports.map((r) => (
              <li key={r.id}><Card><CardContent className="space-y-2 py-4 text-sm">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border px-2 py-0.5 text-xs">{REPORT_KIND_SHORT[r.kind]}</span>
                  <span className="text-muted-foreground">{r.reporter} · {formatTimestamp(r.created_at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                </p>
                {r.lecture ? <p className="text-muted-foreground">Lecture: {r.lecture.course ?? "Course"} on {r.lecture.date} at {r.lecture.start.slice(0, 5)}, {r.lecture.venue}</p> : null}
                {r.page_path ? <p className="text-muted-foreground">Page: <span className="font-mono text-xs">{r.page_path}</span></p> : null}
                <p className="whitespace-pre-line">{r.details}</p>
                {r.status === "open" ? <ResolveReportForm reportId={r.id} /> : (
                  <p className="text-xs text-muted-foreground">{r.status === "resolved" ? "Fixed" : "Dismissed"}{r.resolution_note ? `: ${r.resolution_note}` : ""}</p>
                )}
              </CardContent></Card></li>
            ))}
          </ul>
        )}
      </div>
    </AdminShell>
  );
}
