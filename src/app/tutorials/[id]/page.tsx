import { notFound } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { DashboardShell } from "@/components/shared/dashboard-shell";
import { PageHeader } from "@/components/shared/page-header";
import { VideoEmbed } from "@/components/shared/video-embed";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import Link from "next/link";
import { getMyTutorialState, getRelatedTutorials, getTutorialForStudent } from "@/features/tutorials/student-queries";
import { embedUrlFor } from "@/features/tutorials/video-url";
import { getTutorialAuthors, mediaFor } from "@/features/tutorials/media";
import { cardMeta, materialLabel } from "@/features/tutorials/materials";
import { requireUserSession } from "@/lib/supabase/auth";
import { AddToPlaylist, CompletionToggle, ReportTutorial, SaveToggle } from "../_components/tutorial-actions";
import { PdfViewer } from "../_components/pdf-viewer";
import { ImageViewer } from "../_components/image-viewer";
import { VideoPlayer } from "../_components/video-player";
import { PracticeCard } from "../_components/practice";
import { practiceSummary } from "@/features/ai-practice/queries";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function TutorialPage(props: PageProps<"/tutorials/[id]">) {
  const user = await requireUserSession();
  const { id } = await props.params;
  if (!UUID.test(id)) notFound();
  const [detail, mine] = await Promise.all([getTutorialForStudent(id), getMyTutorialState(user.id)]);
  if (!detail) notFound();
  const { tutorial: t } = detail;
  const [related, media, authors, practice] = await Promise.all([
    getRelatedTutorials(t),
    mediaFor(t),
    t.source_type === "tutor_upload" ? getTutorialAuthors([t.id]) : Promise.resolve(new Map<string, string>()),
    t.content_type === "pdf" ? practiceSummary(t.id) : Promise.resolve(null),
  ]);
  const progress = mine.progress.get(t.id);
  const by = authors.get(t.id) ?? t.creator_name;
  const facts = [materialLabel(t), ...cardMeta(t)].join(" · ");
  const embed = t.content_type === "video_link" && t.embed_allowed && t.provider && t.provider !== "other_allowlisted" && t.provider_video_id
    ? embedUrlFor(t.provider === "youtube" ? { provider: "youtube", id: t.provider_video_id } : { provider: "vimeo", id: t.provider_video_id })
    : null;
  const providerLabel = t.provider === "youtube" ? "YouTube" : t.provider === "vimeo" ? "Vimeo" : t.provider_name ?? "the provider";

  return (
    <DashboardShell currentLabel="Tutorials">
      <div className="space-y-6">
        <PageHeader eyebrow={`Tutorials · ${t.topic}`} title={t.title} description={t.description ?? ""} />
        <div className="grid gap-6 lg:grid-cols-3 [&>*]:min-w-0">
          <div className="space-y-3 lg:col-span-2">
            <p className="text-xs text-muted-foreground">{facts}</p>
            {embed ? <VideoEmbed embedUrl={embed} title={t.title} /> : null}
            {t.content_type === "video_link" && t.external_url ? (
              <a href={t.external_url} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: embed ? "ghost" : "default" })}>
                <ExternalLink className="mr-2 h-4 w-4" /> Open on {providerLabel}
              </a>
            ) : null}
            {media?.kind === "video" ? (
              <VideoPlayer tutorialId={t.id} src={media.url} title={t.title} lastPosition={progress?.last_position_seconds ?? null} />
            ) : null}
            {media?.kind === "pdf" ? (
              <PdfViewer tutorialId={t.id} src={media.url} downloadUrl={media.downloadUrl} title={t.title} lastPage={progress?.last_page ?? null} />
            ) : null}
            {media?.kind === "images" ? (
              <ImageViewer tutorialId={t.id} images={media.images} title={t.title} lastPage={progress?.last_page ?? null} />
            ) : null}
            {media?.kind === "unavailable" ? (
              <p role="status" className="rounded-xl border bg-muted/40 px-4 py-10 text-center text-sm text-muted-foreground">{media.reason}</p>
            ) : null}
            <div className="flex flex-wrap items-start gap-3">
              <CompletionToggle tutorialId={t.id} initial={progress?.status === "completed"} />
              <SaveToggle tutorialId={t.id} initial={mine.saved.has(t.id)} />
              <ReportTutorial tutorialId={t.id} />
            </div>
            <AddToPlaylist tutorialId={t.id} playlists={mine.playlists.filter((p) => !p.is_official && p.owner_id === user.id)} />
          </div>
          {t.learning_objectives.length > 0 || by ? (
            <Card className="h-fit">
              {t.learning_objectives.length > 0 ? (
                <CardHeader className="pb-2"><CardTitle className="text-base">You will learn to</CardTitle></CardHeader>
              ) : null}
              <CardContent className={t.learning_objectives.length > 0 ? undefined : "pt-4"}>
                {t.learning_objectives.length > 0 ? <ul className="list-disc space-y-1 pl-5 text-sm">{t.learning_objectives.map((o) => <li key={o}>{o}</li>)}</ul> : null}
                {by ? <p className={t.learning_objectives.length > 0 ? "mt-3 text-xs text-muted-foreground" : "text-sm text-muted-foreground"}>By {by}</p> : null}
              </CardContent>
            </Card>
          ) : null}
          {practice && practice.count > 0 ? (
            <div className="lg:col-start-3"><PracticeCard tutorialId={t.id} count={practice.count} last={practice.last} /></div>
          ) : null}
          {related.length > 0 ? (
            <section aria-label="Related tutorials" className="space-y-2 lg:col-start-3">
              <h2 className="text-base font-semibold">Related</h2>
              <ul className="divide-y divide-border/60 rounded-xl border text-sm">
                {related.map((r) => (
                  <li key={r.id} className="px-4 py-3">
                    <Link href={`/tutorials/${r.id}`} className="font-medium hover:underline">{r.title}</Link>
                    <p className="text-xs text-muted-foreground">{r.topic}{mine.progress.get(r.id)?.status === "completed" ? " · Completed" : ""}</p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
    </DashboardShell>
  );
}
