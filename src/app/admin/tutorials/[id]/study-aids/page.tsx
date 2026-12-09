import { notFound } from "next/navigation";
import { AdminShell } from "@/components/shared/admin-shell";
import { PageHeader } from "@/components/shared/page-header";
import { ButtonLink } from "@/components/ui/button-link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getStudyAids } from "@/features/ai-study/queries";
import { getTutorialAdmin } from "@/features/tutorials/queries";
import { aiAvailable } from "@/lib/ai/ai-config";
import { requireTutorialAuthorPage } from "@/lib/auth/access-server";
import { jobLabel, outlineWaitingText, WAIT_HINT } from "@/features/ai-study/labels";
import { AutoRefresh, ChapterPicker, StartButton } from "./_components/chapter-picker";
import { FlashcardReview } from "./_components/flashcard-review";
import { QuestionReview } from "./_components/question-review";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

export default async function StudyAidsPage(props: PageProps<"/admin/tutorials/[id]/study-aids">) {
  const { id } = await props.params;
  if (!UUID.test(id)) notFound();
  await requireTutorialAuthorPage();
  const detail = await getTutorialAdmin(id);
  if (!detail || !detail.canEdit) notFound();
  const t = detail.tutorial;
  const aids = t.content_type === "pdf" ? await getStudyAids(id) : null;
  const available = aiAvailable();

  const back = <ButtonLink href={`/admin/tutorials/${id}`} variant="outline" size="sm">Back to the material</ButtonLink>;
  const shell = (body: React.ReactNode) => (
    <AdminShell currentLabel="Tutorials">
      <div className="space-y-6">
        <PageHeader eyebrow="Study aids" title={t.title}
          description="AI makes practice questions and flashcards from this PDF. Students get them as soon as they are made. Edit or remove any that are wrong." />
        {back}
        {body}
      </div>
    </AdminShell>
  );

  if (t.content_type !== "pdf") return shell(<p className="text-sm text-muted-foreground">Study aids can only be made from PDFs.</p>);
  if (!aids) return shell(<p className="text-sm text-muted-foreground">Study aids are not available yet.</p>);

  const drafts = aids.questions.filter((q) => q.status === "draft").length + aids.flashcards.filter((f) => f.status === "draft").length;
  const summary =
    `${plural(aids.approved.questions, "question")} and ${plural(aids.approved.flashcards, "flashcard")} published` +
    (drafts > 0 ? `; ${plural(drafts, "older draft")} not yet published` : "");
  // Drafts (made before items were published at once) first, then what students already see.
  const byStatus = <T extends { status: "draft" | "approved" }>(items: T[]) => [...items].sort((a, b) => (a.status === b.status ? 0 : a.status === "draft" ? -1 : 1));
  const outlineStatus = jobLabel(aids.outline, 0);
  const notStarted = !aids.outline && aids.chapters.length === 0;

  return shell(
    <>
      <AutoRefresh active={aids.active} />
      <p className="text-sm font-medium" data-testid="ai-summary">{summary}</p>
      {aids.active && aids.chapters.length > 0 ? <p className="text-xs text-muted-foreground">{WAIT_HINT}</p> : null}
      {aids.sourceOnly ? <p className="text-sm text-muted-foreground">Source only: students never see this file, only the study aids made from it.</p> : null}

      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-base">Chapters</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm">
          {t.upload_status !== "uploaded" ? (
            <p className="text-muted-foreground">Upload the PDF first.</p>
          ) : notStarted ? (
            available ? (
              <>
                <p className="text-muted-foreground">The PDF is sent to Google Gemini. First it finds the chapters, then you choose which ones to make questions and flashcards for.</p>
                <StartButton tutorialId={id} />
              </>
            ) : (
              <p className="text-muted-foreground">AI study aids are not set up on this site yet.</p>
            )
          ) : aids.chapters.length === 0 ? (
            aids.outline?.status === "failed" ? (
              <>
                <p role="alert" className="text-destructive">{outlineStatus}</p>
                {available ? <StartButton tutorialId={id} label="Try again" /> : null}
              </>
            ) : (
              <div className="space-y-1">
                <p role="status" className="flex items-center gap-2 text-muted-foreground">
                  <span aria-hidden className="size-2 animate-pulse rounded-full bg-primary motion-reduce:animate-none" />
                  {outlineWaitingText(aids.outline)}
                </p>
                <p className="text-xs text-muted-foreground">{WAIT_HINT}</p>
              </div>
            )
          ) : (
            <>
              <p className="text-muted-foreground">Tick the chapters you want questions and flashcards for. Each chapter is made on its own, so you can start with one.</p>
              <ChapterPicker tutorialId={id} chapters={aids.chapters} />
            </>
          )}
        </CardContent>
      </Card>

      {aids.questions.length > 0 ? (
        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-base">Questions</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {byStatus(aids.questions).map((q) => <QuestionReview key={q.id} question={q} />)}
          </CardContent>
        </Card>
      ) : null}

      {aids.flashcards.length > 0 ? (
        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-base">Flashcards</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {byStatus(aids.flashcards).map((f) => <FlashcardReview key={f.id} card={f} />)}
          </CardContent>
        </Card>
      ) : null}
    </>,
  );
}
