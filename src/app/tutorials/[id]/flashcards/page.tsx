import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { DashboardShell } from "@/components/shared/dashboard-shell";
import { getStudyCards } from "@/features/ai-practice/queries";
import { getTutorialForStudent } from "@/features/tutorials/student-queries";
import { requireUserSession } from "@/lib/supabase/auth";
import { FlashcardDeck } from "../../_components/flashcards";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function FlashcardsPage(props: PageProps<"/tutorials/[id]/flashcards">) {
  await requireUserSession();
  const { id } = await props.params;
  if (!UUID.test(id)) notFound();
  const [detail, cards] = await Promise.all([getTutorialForStudent(id), getStudyCards(id)]);
  if (!detail || !cards || cards.length === 0) notFound();

  return (
    <DashboardShell currentLabel="Tutorials">
      <div className="mx-auto max-w-3xl space-y-5">
        <div className="space-y-1">
          <Link href={`/tutorials/${id}`} className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
            <ArrowLeft aria-hidden className="size-4" /> {detail.tutorial.title}
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">Flashcards</h1>
        </div>
        <FlashcardDeck cards={cards} />
      </div>
    </DashboardShell>
  );
}
