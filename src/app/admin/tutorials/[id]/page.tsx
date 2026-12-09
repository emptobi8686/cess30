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
import { EditMaterialForm, ReplaceFile } from "../_components/material-form";
import { mediaFor } from "@/features/tutorials/media";
import { cardMeta, materialLabel } from "@/features/tutorials/materials";
import { PdfViewer } from "@/app/tutorials/_components/pdf-viewer";
import { VideoPlayer } from "@/app/tutorials/_components/video-player";
import { ImageViewer } from "@/app/tutorials/_components/image-viewer";
import { ImageSetEditor } from "../_components/image-set";
import { ReviewPanel, TutorialStatusControls } from "../_components/review-forms";
import { ButtonLink } from "@/components/ui/button-link";
import { getAiSettings } from "@/features/ai-study/queries";
import { aiAvailable } from "@/lib/ai/ai-config";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATUS_WORDS: Record<string, string> = {
  draft: "draft", pending_review: "waiting for review", published: "published", archived: "withdrawn", removed: "taken down",
};

/** One plain sentence about the review, e.g. "Approved by Ada on 3 Dec 2026." */
function reviewLine(review: string, by: string | null, on: string | null): string {
  const who = `${by ? ` by ${by}` : ""}${on ? ` on ${on}` : ""}`;
  if (review === "approved") return `Approved${who}.`;
  if (review === "changes_requested") return `Changes asked for${who}. See the notes under Review.`;
  if (review === "rejected") return `Not approved${who}.`;
  return "Not reviewed yet.";
}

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
  const params = await props.searchParams;
  const upload = t.content_type !== "video_link";
  const media = upload ? await mediaFor(t) : null;
  const canReplace = canEdit && upload && t.status !== "published" && t.status !== "removed";
  const imageSet = t.content_type === "images";
  // Study aids: only for PDFs, only where they are set up and the database has the AI columns.
  const aiSettings = canEdit && t.content_type === "pdf" ? await getAiSettings(t.id) : null;
  const ai = aiAvailable() ? aiSettings : null;
  return (
    <AdminShell currentLabel="Tutorials">
      <div className="space-y-6">
        <PageHeader eyebrow={`Tutorials: ${STATUS_WORDS[t.status] ?? t.status}`} title={t.title}
          description={reviewLine(t.review_status, reviewerName, t.reviewed_at ? formatTimestamp(t.reviewed_at, { day: "numeric", month: "short", year: "numeric" }) : null)} />
        <div className="grid gap-6 lg:grid-cols-3 [&>*]:min-w-0">
          {upload ? (
            <Card className="lg:col-span-2">
              <CardHeader className="pb-3"><CardTitle className="text-base">{imageSet ? "Images" : "File"}</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-sm">
                {params.uploaded === "1" ? <p role="status" className="text-primary">Uploaded and checked. Look it over below, then publish when you are ready.</p> : null}
                {imageSet && params.upload === "failed" ? (
                  <p role="alert" className="text-destructive">
                    Not every image uploaded. The ones that did are below; add the rest again.
                  </p>
                ) : null}
                {!imageSet && (params.upload === "failed" || t.upload_status === "failed") ? (
                  <p role="alert" className="text-destructive">
                    The upload did not finish{t.upload_error ? `: ${t.upload_error}` : "."} Your details are saved. Choose the file again to retry.
                  </p>
                ) : null}
                {t.upload_status === "pending" && params.upload !== "failed" ? (
                  <p className="text-muted-foreground">{imageSet ? "No images yet. Add them below." : "No file yet. Upload it below."}</p>
                ) : null}
                {t.upload_status === "uploaded" ? <p className="text-muted-foreground">{[materialLabel(t), ...cardMeta(t)].join(" · ")}</p> : null}
                {media?.kind === "pdf" ? <PdfViewer tutorialId={t.id} src={media.url} downloadUrl={media.downloadUrl} title={t.title} lastPage={null} trackProgress={false} /> : null}
                {media?.kind === "video" ? <VideoPlayer tutorialId={t.id} src={media.url} title={t.title} lastPosition={null} trackProgress={false} /> : null}
                {media?.kind === "images" ? <ImageViewer tutorialId={t.id} images={media.images} title={t.title} lastPage={null} trackProgress={false} /> : null}
                {media?.kind === "unavailable" && t.upload_status === "uploaded" ? <p className="text-muted-foreground">{media.reason}</p> : null}
                {canReplace && imageSet ? (
                  <ImageSetEditor tutorialId={t.id} images={media?.kind === "images" ? media.images.map(({ id, url }) => ({ id, url })) : []} />
                ) : null}
                {canReplace && !imageSet ? <ReplaceFile tutorial={t} failed={t.upload_status === "failed" || params.upload === "failed"} /> : null}
                {canEdit && upload && t.status === "published" ? (
                  <p className="text-muted-foreground">
                    {imageSet
                      ? "To change the images: press Withdraw under Status, make your changes, then publish again."
                      : "To change the file: press Withdraw under Status, upload the new file, then publish again."}
                  </p>
                ) : null}
              </CardContent>
            </Card>
          ) : null}
          <Card className="lg:col-span-2">
            <CardHeader className="pb-3"><CardTitle className="text-base">Details</CardTitle></CardHeader>
            <CardContent>
              {canEdit ? (upload ? <EditMaterialForm tutorial={t} courses={courses} ai={ai} /> : <TutorialForm tutorial={t} courses={courses} />) : (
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
            {ai ? <Card>
              <CardHeader className="pb-3"><CardTitle className="text-base">Study aids</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p className="text-muted-foreground">AI makes practice questions and flashcards from this PDF. Students get them once this material is published. You can edit or remove any.</p>
                <ButtonLink href={`/admin/tutorials/${t.id}/study-aids`} size="sm">Study aids</ButtonLink>
              </CardContent>
            </Card> : null}
            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-base">Review</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-sm">
                {t.review_notes ? <p className="text-muted-foreground">Last notes: {t.review_notes}</p> : null}
                {isCreator && access.isAdmin ? (
                  <p className="text-muted-foreground">You made this. As an admin you can publish it yourself under Status.</p>
                ) : isCreator ? (
                  <p className="text-muted-foreground">You made this, so someone else checks it before it goes to students.</p>
                ) : !access.canReviewTutorials ? (
                  <p className="text-muted-foreground">A course rep, reviewer or admin checks it before it goes to students.</p>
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
                canSelfPublish={canOfferSelfPublish(t, userId, trustedLevels, access.isAdmin)}
                sourceOnly={aiSettings?.sourceOnly ?? false}
              /></CardContent>
            </Card> : null}
          </div>
        </div>
      </div>
    </AdminShell>
  );
}
