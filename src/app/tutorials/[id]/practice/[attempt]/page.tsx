import Link from "next/link";
import { notFound } from "next/navigation";
import { DashboardShell } from "@/components/shared/dashboard-shell";
import { ArrowLeft } from "lucide-react";
import { getPractice } from "@/features/ai-practice/queries";
import { getTutorialForStudent } from "@/features/tutorials/student-queries";
import { requireUserSession } from "@/lib/supabase/auth";
import { PracticeTest } from "../../../_components/practice";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function PracticePage(props: PageProps<"/tutorials/[id]/practice/[attempt]">) {
  await requireUserSession();
  const { id, attempt } = await props.params;
  if (!UUID.test(id) || !UUID.test(attempt)) notFound();
  // Only the student who started the test can read it (the database refuses anyone else).
  const view = await getPractice(attempt);
  if (!view || view.tutorial_id !== id) notFound();
  const detail = await getTutorialForStudent(id);
  const title = detail?.tutorial.title ?? "Practice test";

  return (
    <DashboardShell currentLabel="Tutorials">
      <div className="mx-auto max-w-5xl space-y-5">
        <div className="space-y-1">
          {detail ? (
            <Link href={`/tutorials/${id}`} className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
              <ArrowLeft aria-hidden className="size-4" /> {title}
            </Link>
          ) : null}
          <h1 className="text-2xl font-semibold tracking-tight">{view.submitted ? "Your results" : "Practice test"}</h1>
          {view.submitted ? null : <p className="text-sm text-muted-foreground">Choose one answer for each question. You can go back and change answers before you submit.</p>}
        </div>
        <PracticeTest view={view} />
      </div>
    </DashboardShell>
  );
}
