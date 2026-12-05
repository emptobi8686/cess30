import { DashboardShell } from "@/components/shared/dashboard-shell";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { FEATURES } from "@/config/features";

/**
 * Learn is the home of Tutorials. Until migration 040 is applied and
 * NEXT_PUBLIC_FEATURE_TUTORIALS=true, every Tutorials address explains that videos
 * are on the way instead of showing "not found" (the Learn tab always points here).
 */
export default function TutorialsLayout({ children }: { children: React.ReactNode }) {
  if (FEATURES.tutorials) return <>{children}</>;
  return (
    <DashboardShell currentLabel="Tutorials">
      <div className="space-y-6">
        <PageHeader
          eyebrow="Learn"
          title="Tutorials are on the way"
          description="Short videos chosen for your courses, each checked by a course representative or the department before it appears here."
        />
        <EmptyState
          title="No tutorials yet"
          description="Course representatives are choosing videos for the hardest topics in each course. They will appear here as soon as they are published."
        />
      </div>
    </DashboardShell>
  );
}
