import Link from "next/link";
import { AdminShell } from "@/components/shared/admin-shell";
import { PageHeader } from "@/components/shared/page-header";
import { ButtonLink } from "@/components/ui/button-link";
import { Card, CardContent } from "@/components/ui/card";
import { audienceBadge } from "@/features/audiences/schema";
import { getOpenTutorialReports, getTutorialAdminList, getTutorialEngagement } from "@/features/tutorials/queries";
import { engagementLabel, workspaceTabs } from "@/features/tutorials/workspace";
import { materialLabel } from "@/features/tutorials/materials";
import { requireTutorialAuthorPage } from "@/lib/auth/access-server";
import { ResolveTutorialReport } from "./_components/review-forms";

export const dynamic = "force-dynamic";

export default async function AdminTutorialsPage(props: PageProps<"/admin/tutorials">) {
  const access = await requireTutorialAuthorPage();
  const params = await props.searchParams;
  // Tutors write, reviewers review, course representatives and administrators also handle reports.
  const tabs = workspaceTabs(access);
  const tab = tabs.find((t) => t.key === params.tab)?.key ?? tabs[0].key;
  const [rows, reports] = await Promise.all([tab === "reported" ? Promise.resolve([]) : getTutorialAdminList(tab), getOpenTutorialReports()]);
  const engagement = tab === "published" ? await getTutorialEngagement(rows.map((t) => t.id)) : new Map();
  return (
    <AdminShell currentLabel="Tutorials">
      <div className="space-y-6">
        <PageHeader eyebrow={access.isStaff ? "Admin · Tutorials" : "Workspace · Tutorials"} title="Tutorials"
          description={access.isStaff
            ? "Videos, notes and PDFs for each level. Appointed tutors publish straight away; everyone else's work is checked first."
            : access.canAuthorTutorials
              ? `Your tutorials for level ${access.tutorLevels.join(", ")}. Add a PDF, images, a video or a link, then publish when it is ready.`
              : `Tutorials waiting for you to check at level ${access.reviewerLevels.join(", ")}. You can approve or ask for changes, but not edit them or check your own.`} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav aria-label="Tutorial queues" className="flex flex-wrap gap-2 text-sm">
            {tabs.map((t) => (
              <Link key={t.key} href={`/admin/tutorials?tab=${t.key}`} aria-current={t.key === tab ? "page" : undefined}
                className={t.key === tab ? "rounded-lg bg-primary px-3 py-1.5 text-primary-foreground" : "rounded-lg border px-3 py-1.5 hover:bg-muted"}>
                {t.label}{t.key === "reported" && reports.length ? ` (${reports.length})` : ""}
              </Link>
            ))}
          </nav>
          {access.canAuthorTutorials ? <ButtonLink href="/admin/tutorials/new">Add material</ButtonLink> : null}
        </div>
        {tab === "reported" ? (
          reports.length === 0 ? <p className="text-sm text-muted-foreground">No open reports.</p> : (
            <ul className="space-y-3">
              {reports.map((r) => (
                <li key={r.id}><Card><CardContent className="space-y-2 py-4 text-sm">
                  <p><Link href={`/admin/tutorials/${r.tutorial_id}`} className="font-medium hover:underline">{r.tutorials?.title ?? "Tutorial"}</Link>
                    <span className="ml-2 rounded-full border px-2 py-0.5 text-xs">{r.reason.replace("_", " ")}</span></p>
                  {r.details ? <p className="text-muted-foreground">{r.details}</p> : null}
                  <ResolveTutorialReport reportId={r.id} />
                </CardContent></Card></li>
              ))}
            </ul>
          )
        ) : rows.length === 0 ? <p className="text-sm text-muted-foreground">Nothing here.</p> : (
          <ul className="divide-y divide-border/60 rounded-xl border text-sm">
            {rows.map((t) => (
              <li key={t.id} className="px-4 py-3">
                <Link href={`/admin/tutorials/${t.id}`} className="font-medium hover:underline">{t.title}</Link>
                <p className="text-xs text-muted-foreground">
                  {materialLabel(t)} · {t.topic} · {audienceBadge(t.tutorial_audiences)} · {t.status.replace("_", " ")}
                  {t.upload_status === "pending" ? " · file not uploaded yet" : t.upload_status === "failed" ? ` · upload failed${t.upload_error ? `: ${t.upload_error}` : ""}` : ""}
                  {t.status === "in_review" || t.review_status !== "pending" ? ` · review: ${t.review_status.replace("_", " ")}` : ""}
{t.link_status !== "ok" && t.link_status !== "unchecked" ? ` · link: ${t.link_status.replace("_", " ")}` : ""}
                  {engagementLabel(engagement.get(t.id)) ? ` · ${engagementLabel(engagement.get(t.id))}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </AdminShell>
  );
}
