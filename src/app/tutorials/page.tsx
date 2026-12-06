import Link from "next/link";
import { DashboardShell } from "@/components/shared/dashboard-shell";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { getAcademicContext } from "@/features/academic/context";
import { LEVEL_CODES } from "@/features/academic/validation";
import { getMyCourses } from "@/features/timetable/my-courses-queries";
import { buildLearnSections, learnHref, parseLearnFilters, SOURCE_LABELS } from "@/features/tutorials/learn";
import type { TutorialRow } from "@/features/tutorials/queries";
import { getCourseLabels, getMyTutorialState, getPopularTutorialIds, searchTutorials } from "@/features/tutorials/student-queries";
import { getLagosDateString } from "@/lib/dates";
import { requireUserSession } from "@/lib/supabase/auth";
import { NewPlaylist } from "./_components/tutorial-actions";

export const dynamic = "force-dynamic";

const SELECT = "h-9 w-full rounded-lg border border-input bg-background px-2 text-sm";

function minutes(s: number | null) {
  return s ? ` · ${Math.max(1, Math.round(s / 60))} min` : "";
}

function TutorialList({
  items,
  progress,
  courseLabels,
}: {
  items: TutorialRow[];
  progress: Map<string, { status: string }>;
  courseLabels: Map<string, string>;
}) {
  return (
    <ul className="divide-y divide-border/60 rounded-xl border">
      {items.map((t) => {
        const status = progress.get(t.id)?.status;
        const course = t.course_id ? courseLabels.get(t.course_id)?.split(" ")[0] : null;
        return (
          <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <div className="min-w-0">
              <Link href={`/tutorials/${t.id}`} className="font-medium hover:underline">{t.title}</Link>
              <p className="text-xs text-muted-foreground">
                {course ? `${course} · ` : ""}{t.topic}{minutes(t.duration_seconds)}
              </p>
            </div>
            {status === "completed" ? <span className="text-xs font-medium text-primary">Completed</span>
              : status === "in_progress" ? <span className="text-xs text-muted-foreground">In progress</span> : null}
          </li>
        );
      })}
    </ul>
  );
}

function Section({ title, children, empty }: { title: string; children: React.ReactNode; empty?: boolean }) {
  if (empty) return null;
  return (
    <section aria-label={title} className="space-y-2">
      <h2 className="text-base font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export default async function TutorialsPage(props: PageProps<"/tutorials">) {
  const user = await requireUserSession();
  const params = await props.searchParams;
  const academic = await getAcademicContext();
  // No default level: RLS already limits tutorials to the student's own audiences.
  const filters = parseLearnFilters(params, LEVEL_CODES, null);

  // Everything this student can see (RLS decides), for sections and filter options.
  const [all, mine, popularIds, myCourses] = await Promise.all([
    searchTutorials({ q: "", level: null, source: null }),
    getMyTutorialState(user.id),
    filters.active ? Promise.resolve([]) : getPopularTutorialIds(),
    filters.active ? Promise.resolve({ courses: [] }) : getMyCourses(academic.levelCode, getLagosDateString()).catch(() => ({ courses: [] })),
  ]);
  const results = filters.active
    ? await searchTutorials({ q: filters.q, level: filters.level, source: filters.source, courseId: filters.courseId, topic: filters.topic })
    : [];
  const sections = buildLearnSections(all, {
    progress: mine.progress,
    myCourseIds: new Set(myCourses.courses.map((c) => c.courseId)),
    popularIds,
  });
  const courseLabels = await getCourseLabels(sections.courseIds.map((c) => c.courseId));
  const saved = all.filter((t) => mine.saved.has(t.id));
  const sources = Array.from(new Set(all.map((t) => t.source_type))).filter((s) => s in SOURCE_LABELS);
  const list = (items: TutorialRow[]) => <TutorialList items={items} progress={mine.progress} courseLabels={courseLabels} />;

  return (
    <DashboardShell currentLabel="Tutorials" academic={academic}>
      <div className="space-y-6">
        <PageHeader eyebrow="Learn" title="Video tutorials" description="Short videos picked for your courses and reviewed before you see them. Mark them completed as you go." />
        <Card><CardContent className="py-4">
          <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_repeat(4,1fr)_auto] lg:items-end" action="/tutorials" role="search">
            <div className="space-y-1 sm:col-span-2 lg:col-span-1">
              <label htmlFor="tu-q" className="text-sm font-medium">Search</label>
              <Input id="tu-q" name="q" defaultValue={filters.q} maxLength={100} placeholder="e.g. shear force" />
            </div>
            <div className="space-y-1">
              <label htmlFor="tu-course-filter" className="text-sm font-medium">Course</label>
              <select id="tu-course-filter" name="course" defaultValue={filters.courseId ?? ""} className={SELECT}>
                <option value="">Any course</option>
                {sections.courseIds.map((c) => <option key={c.courseId} value={c.courseId}>{courseLabels.get(c.courseId) ?? "Course"}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="tu-topic-filter" className="text-sm font-medium">Topic</label>
              <select id="tu-topic-filter" name="topic" defaultValue={filters.topic ?? ""} className={SELECT}>
                <option value="">Any topic</option>
                {sections.topics.map((t) => <option key={t.topic} value={t.topic}>{t.topic}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="tu-level-filter" className="text-sm font-medium">Level</label>
              <select id="tu-level-filter" name="level" defaultValue={filters.level ?? "all"} className={SELECT}>
                <option value="all">Any level</option>
                {LEVEL_CODES.map((l) => <option key={l} value={l}>Level {l}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="tu-source-filter" className="text-sm font-medium">Source</label>
              <select id="tu-source-filter" name="source" defaultValue={filters.source ?? ""} className={SELECT}>
                <option value="">Any source</option>
                {sources.map((s) => <option key={s} value={s}>{SOURCE_LABELS[s]}</option>)}
              </select>
            </div>
            <div className="flex gap-2">
              <Button type="submit">Search</Button>
              {filters.active ? <ButtonLink variant="ghost" href="/tutorials">Clear</ButtonLink> : null}
            </div>
          </form>
        </CardContent></Card>

        {filters.active ? (
          <section aria-label="Results" className="space-y-2">
            <h2 className="text-base font-semibold">{results.length === 1 ? "1 tutorial" : `${results.length} tutorials`}</h2>
            {results.length === 0 ? <p className="text-sm text-muted-foreground">No tutorials match. Try another topic or clear the filters.</p> : list(results)}
          </section>
        ) : all.length === 0 ? (
          <p className="text-sm text-muted-foreground">No tutorials for you yet. Your course representatives add them during the semester.</p>
        ) : (
          <div className="space-y-6">
            <Section title="Continue learning" empty={sections.continueLearning.length === 0}>{list(sections.continueLearning)}</Section>
            <Section title="For your courses" empty={sections.forYourCourses.length === 0}>{list(sections.forYourCourses)}</Section>
            <Section title="Popular this month" empty={sections.popular.length === 0}>{list(sections.popular)}</Section>
            <Section title="Recently added">{list(sections.recentlyAdded)}</Section>
            <div className="grid gap-6 md:grid-cols-2">
              <Section title="Browse by topic">
                <ul className="flex flex-wrap gap-2 text-sm">
                  {sections.topics.slice(0, 20).map((t) => (
                    <li key={t.topic}>
                      <Link href={learnHref({ topic: t.topic, level: "all" })} className="inline-flex rounded-full border px-3 py-1 hover:bg-muted">
                        {t.topic} <span className="ml-1 text-muted-foreground">{t.count}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Section>
              <Section title="Browse by course" empty={sections.courseIds.length === 0}>
                <ul className="flex flex-wrap gap-2 text-sm">
                  {sections.courseIds.slice(0, 20).map((c) => (
                    <li key={c.courseId}>
                      <Link href={learnHref({ course: c.courseId, level: "all" })} className="inline-flex rounded-full border px-3 py-1 hover:bg-muted">
                        {courseLabels.get(c.courseId)?.split(" ")[0] ?? "Course"} <span className="ml-1 text-muted-foreground">{c.count}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Section>
            </div>
          </div>
        )}

        <div className="grid gap-6 md:grid-cols-2">
          <section aria-label="Saved" className="space-y-2">
            <h2 className="text-base font-semibold">Saved</h2>
            {saved.length === 0 ? <p className="text-sm text-muted-foreground">Save tutorials to find them here.</p> : (
              <ul className="space-y-1 text-sm">{saved.map((t) => <li key={t.id}><Link href={`/tutorials/${t.id}`} className="hover:underline">{t.title}</Link></li>)}</ul>
            )}
          </section>
          <section aria-label="Playlists" className="space-y-2">
            <h2 className="text-base font-semibold">Playlists</h2>
            <ul className="space-y-1 text-sm">
              {mine.playlists.map((p) => (
                <li key={p.id}><Link href={`/tutorials/playlists/${p.id}`} className="hover:underline">{p.title}</Link>{p.is_official ? <span className="ml-2 text-xs text-muted-foreground">Official</span> : null}</li>
              ))}
            </ul>
            <NewPlaylist />
          </section>
        </div>
      </div>
    </DashboardShell>
  );
}
