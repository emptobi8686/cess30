import Link from "next/link";
import { notFound } from "next/navigation";
import { DashboardShell } from "@/components/shared/dashboard-shell";
import { PageHeader } from "@/components/shared/page-header";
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
      <div className="mx-auto max-w-3xl space-y-6">
        <PageHeader eyebrow="Tutorials · Practice" title={title}
          description={view.submitted ? "Your marked answers." : `${view.total} questions. Choose one answer for each, then submit.`} />
        {detail ? <Link href={`/tutorials/${id}`} className="text-sm text-primary hover:underline">Back to the material</Link> : null}
        <PracticeTest view={view} />
      </div>
    </DashboardShell>
  );
}
