import { notFound } from "next/navigation";
import { ArrowLeft, Check, ExternalLink, Layers } from "lucide-react";
import { DashboardShell } from "@/components/shared/dashboard-shell";
import { VideoEmbed } from "@/components/shared/video-embed";
import { buttonVariants } from "@/components/ui/button";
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
import { getStudyCards, practiceSummary } from "@/features/ai-practice/queries";
import { StudyRoom } from "../_components/study-room";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function TutorialPage(props: PageProps<"/tutorials/[id]">) {
  const user = await requireUserSession();
  const { id } = await props.params;
  if (!UUID.test(id)) notFound();
  const [detail, mine] = await Promise.all([getTutorialForStudent(id), getMyTutorialState(user.id)]);
  if (!detail) notFound();
  const { tutorial: t } = detail;
  const [related, media, authors, practice, cards] = await Promise.all([
    getRelatedTutorials(t),
    mediaFor(t),
    t.source_type === "tutor_upload" ? getTutorialAuthors([t.id]) : Promise.resolve(new Map<string, string>()),
    t.content_type === "pdf" ? practiceSummary(t.id) : Promise.resolve(null),
    t.content_type === "pdf" ? getStudyCards(t.id) : Promise.resolve(null),
  ]);
  const progress = mine.progress.get(t.id);
  const by = authors.get(t.id) ?? t.creator_name;
  const embed = t.content_type === "video_link" && t.embed_allowed && t.provider && t.provider !== "other_allowlisted" && t.provider_video_id
    ? embedUrlFor(t.provider === "youtube" ? { provider: "youtube", id: t.provider_video_id } : { provider: "vimeo", id: t.provider_video_id })
    : null;
  const providerLabel = t.provider === "youtube" ? "YouTube" : t.provider === "vimeo" ? "Vimeo" : t.provider_name ?? "the provider";

  const cardCount = cards?.length ?? 0;
  const questionCount = practice?.count ?? 0;
  const tags = [materialLabel(t), ...cardMeta(t)];

  const reader = (
    <div className="space-y-4 rounded-3xl border bg-card p-3 sm:p-5">
      <header className="space-y-2 px-1">
        <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">{t.title}</h1>
        <ul className="flex flex-wrap gap-1.5" aria-label="Details">
          {tags.map((tag) => <li key={tag} className="rounded-full bg-muted px-2.5 py-0.5 text-xs text-muted-foreground">{tag}</li>)}
        </ul>
      </header>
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
        <p role="status" className="rounded-2xl bg-muted/40 px-4 py-10 text-center text-sm text-muted-foreground">{media.reason}</p>
      ) : null}
    </div>
  );

  const about = (
    <div className="space-y-4 rounded-3xl border bg-card p-4">
      <Link href="/tutorials" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
        <ArrowLeft aria-hidden className="size-4" /> All tutorials
      </Link>
      <div className="space-y-1">
        <p className="text-sm font-medium">{t.topic}</p>
        {by ? <p className="text-sm text-muted-foreground">By {by}</p> : null}
      </div>
      {t.description ? <p className="text-sm leading-relaxed text-muted-foreground">{t.description}</p> : null}
      {t.learning_objectives.length > 0 ? (
        <div className="space-y-2">
          <h2 className="text-sm font-semibold">You will learn to</h2>
          <ul className="space-y-1.5 text-sm">
            {t.learning_objectives.map((o) => (
              <li key={o} className="flex gap-2"><Check aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />{o}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="flex flex-wrap items-start gap-2 border-t pt-4">
        <CompletionToggle tutorialId={t.id} initial={progress?.status === "completed"} />
        <SaveToggle tutorialId={t.id} initial={mine.saved.has(t.id)} />
        <ReportTutorial tutorialId={t.id} />
      </div>
      <AddToPlaylist tutorialId={t.id} playlists={mine.playlists.filter((p) => !p.is_official && p.owner_id === user.id)} />
    </div>
  );

  const study = (
    <div className="space-y-4 rounded-3xl border bg-card p-4">
      <h2 className="font-semibold">Study</h2>
      {questionCount > 0 ? <PracticeCard tutorialId={t.id} count={questionCount} last={practice?.last ?? null} /> : null}
      {cardCount > 0 ? (
        <div className="space-y-3 rounded-2xl border bg-card p-4" data-testid="flashcards-card">
          <div className="flex items-start gap-3">
            <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Layers className="size-5" /></span>
            <div>
              <h3 className="font-semibold">Flashcards</h3>
              <p className="text-sm text-muted-foreground">{cardCount} {cardCount === 1 ? "card" : "cards"} to test your memory.</p>
            </div>
          </div>
          <Link href={`/tutorials/${t.id}/flashcards`} className={buttonVariants({ variant: "outline", className: "w-full" })}>Open flashcards</Link>
        </div>
      ) : null}
      {questionCount === 0 && cardCount === 0 ? (
        <p className="rounded-2xl bg-muted/50 p-4 text-sm text-muted-foreground">No practice questions or flashcards for this material yet.</p>
      ) : null}
      {related.length > 0 ? (
        <section aria-label="Related tutorials" className="space-y-2 border-t pt-4">
          <h3 className="text-sm font-semibold">Related</h3>
          <ul className="space-y-1 text-sm">
            {related.map((r) => (
              <li key={r.id}>
                <Link href={`/tutorials/${r.id}`} className="block rounded-xl px-3 py-2 hover:bg-muted">
                  <span className="font-medium">{r.title}</span>
                  <span className="block text-xs text-muted-foreground">{r.topic}{mine.progress.get(r.id)?.status === "completed" ? ", completed" : ""}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );

  return (
    <DashboardShell currentLabel="Tutorials">
      <StudyRoom about={about} reader={reader} study={study} studyCount={(questionCount > 0 ? 1 : 0) + (cardCount > 0 ? 1 : 0)} />
    </DashboardShell>
  );
}
