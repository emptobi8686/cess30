import { notFound } from "next/navigation";
import { AdminShell } from "@/components/shared/admin-shell";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getAudienceOptions } from "@/features/audiences/server";
import { getTrustedTutorLevels, getTutorialAdmin, getTutorialEngagement } from "@/features/tutorials/queries";
import { canOfferSelfPublish, engagementLabel } from "@/features/tutorials/workspace";
import { requireTutorialAuthorPage } from "@/lib/auth/access-server";
import { formatTimestamp } from "@/lib/dates";
import { TutorialForm } from "../_components/tutorial-form";
import { ReviewPanel, TutorialStatusControls } from "../_components/review-forms";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function AdminTutorialPage(props: PageProps<"/admin/tutorials/[id]">) {
  const { id } = await props.params;
  if (!UUID.test(id)) notFound();
  const access = await requireTutorialAuthorPage();
  const [detail, { courses }, trustedLevels, engagement] = await Promise.all([
    getTutorialAdmin(id),
    getAudienceOptions(),
    getTrustedTutorLevels(access.userId),
    getTutorialEngagement([id]),
  ]);
  if (!detail) notFound();
  const { tutorial: t, reviewerName, userId, canEdit } = detail;
  const isCreator = t.created_by === userId;
  const counts = engagementLabel(engagement.get(t.id));
  return (
    <AdminShell currentLabel="Tutorials">
      <div className="space-y-6">
        <PageHeader eyebrow={`Admin · Tutorials · ${t.status.replace("_", " ")}`} title={t.title}
          description={`Review: ${t.review_status.replace("_", " ")}${reviewerName ? ` by ${reviewerName}` : ""}${t.reviewed_at ? ` on ${formatTimestamp(t.reviewed_at, { day: "numeric", month: "short", year: "numeric" })}` : ""}`} />
        <div className="grid gap-6 lg:grid-cols-3 [&>*]:min-w-0">
          <Card className="lg:col-span-2">
            <CardHeader className="pb-3"><CardTitle className="text-base">Details</CardTitle></CardHeader>
            <CardContent>
              {canEdit ? <TutorialForm tutorial={t} courses={courses} /> : (
                <dl className="space-y-3 text-sm">
                  {t.external_url ? <div><dt className="font-medium">Video</dt><dd><a href={t.external_url} target="_blank" rel="noopener noreferrer" className="break-all text-primary hover:underline">{t.external_url}</a></dd></div> : null}
                  <div><dt className="font-medium">Topic</dt><dd>{t.topic}{t.level_code ? ` · Level ${t.level_code}` : ""}</dd></div>
                  {t.description ? <div><dt className="font-medium">Description</dt><dd className="whitespace-pre-line">{t.description}</dd></div> : null}
                  <div><dt className="font-medium">Learning objectives</dt><dd><ul className="list-disc pl-5">{t.learning_objectives.map((o) => <li key={o}>{o}</li>)}</ul></dd></div>
                </dl>
              )}
            </CardContent>
          </Card>
          <div className="space-y-6">
            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-base">Review</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-sm">
                {t.review_notes ? <p className="text-muted-foreground">Last notes: {t.review_notes}</p> : null}
                {isCreator ? (
                  <p className="text-muted-foreground">You created this tutorial, so another reviewer must approve it.</p>
                ) : !access.canReviewTutorials ? (
                  <p className="text-muted-foreground">A course representative, tutorial reviewer or administrator reviews tutorials.</p>
                ) : t.status !== "removed" ? <ReviewPanel id={t.id} /> : null}
                {counts ? <p className="text-muted-foreground">Students: {counts}.</p> : null}
              </CardContent>
            </Card>
            {canEdit ? <Card>
              <CardHeader className="pb-3"><CardTitle className="text-base">Status</CardTitle></CardHeader>
              <CardContent><TutorialStatusControls
                id={t.id}
                status={t.status}
                reviewStatus={t.review_status}
                canRemove={access.isStaff}
                canSelfPublish={canOfferSelfPublish(t, userId, trustedLevels)}
              /></CardContent>
            </Card> : null}
          </div>
        </div>
      </div>
    </AdminShell>
  );
}
