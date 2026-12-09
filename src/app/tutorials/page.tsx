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
import { getTutorialAuthors } from "@/features/tutorials/media";
import { FEED_TYPE_LABELS, FEED_TYPES, matchesFeedType } from "@/features/tutorials/materials";
import type { TutorialRow } from "@/features/tutorials/queries";
import { getCourseLabels, getMyTutorialState, getPopularTutorialIds, searchTutorials } from "@/features/tutorials/student-queries";
import { getLagosDateString } from "@/lib/dates";
import { requireUserSession } from "@/lib/supabase/auth";
import { MaterialGrid, type CardContext } from "./_components/material-card";
import { NewPlaylist } from "./_components/tutorial-actions";

export const dynamic = "force-dynamic";

const SELECT = "h-9 w-full rounded-lg border border-input bg-background px-2 text-sm";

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
  const [everything, mine, popularIds, myCourses] = await Promise.all([
    searchTutorials({ q: "", level: null, source: null }),
    getMyTutorialState(user.id),
    filters.active ? Promise.resolve([]) : getPopularTutorialIds(),
    filters.active ? Promise.resolve({ courses: [] }) : getMyCourses(academic.levelCode, getLagosDateString()).catch(() => ({ courses: [] })),
  ]);
  const byType = (items: TutorialRow[]) => items.filter((t) => matchesFeedType(t, filters.type));
  const all = byType(everything);
  const results = filters.active
    ? byType(await searchTutorials({ q: filters.q, level: filters.level, source: filters.source, courseId: filters.courseId, topic: filters.topic }))
    : [];
  const sections = buildLearnSections(all, {
    progress: mine.progress,
    myCourseIds: new Set(myCourses.courses.map((c) => c.courseId)),
    popularIds,
  });
  const shown = [...all, ...results];
  const [courseLabels, authors] = await Promise.all([
    getCourseLabels([...new Set([...sections.courseIds.map((c) => c.courseId), ...results.flatMap((t) => (t.course_id ? [t.course_id] : []))])]),
    getTutorialAuthors([...new Set(shown.filter((t) => t.source_type === "tutor_upload").map((t) => t.id))]),
  ]);
  const saved = everything.filter((t) => mine.saved.has(t.id));
  const sources = Array.from(new Set(everything.map((t) => t.source_type))).filter((s) => s in SOURCE_LABELS);
  const ctx: CardContext = {
    progress: mine.progress,
    courseCodes: new Map([...courseLabels].map(([id, label]) => [id, label.split(" ")[0]])),
    authors,
    now: new Date(),
  };
  const list = (items: TutorialRow[]) => <MaterialGrid items={items} ctx={ctx} />;
  const typeHref = (type: string) => learnHref({
    q: filters.q || null, level: params.level === "all" ? "all" : filters.level, course: filters.courseId, topic: filters.topic, source: filters.source, type,
  });
  const typeNoun = filters.type === "all" ? "materials" : FEED_TYPE_LABELS[filters.type].toLowerCase();

  return (
    <DashboardShell currentLabel="Tutorials" academic={academic}>
      <div className="reveal-children space-y-6">
        <PageHeader eyebrow="Learn" title="Tutorials" description="Videos, lecture notes and PDFs for your courses, from your tutors and course representatives. Pick up where you left off." />
        <nav aria-label="Material type" className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <ul className="flex gap-2">
            {FEED_TYPES.map((type) => (
              <li key={type}>
                <Link href={typeHref(type)} aria-current={filters.type === type ? "page" : undefined}
                  className={`inline-flex h-9 items-center whitespace-nowrap rounded-full border px-4 text-sm transition-colors ${filters.type === type ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted"}`}>
                  {FEED_TYPE_LABELS[type]}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <Card><CardContent className="py-4">
          <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_repeat(4,1fr)_auto] lg:items-end" action="/tutorials" role="search">
            {filters.type !== "all" ? <input type="hidden" name="type" value={filters.type} /> : null}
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
              {filters.active ? <ButtonLink variant="ghost" href={learnHref({ type: filters.type })}>Clear</ButtonLink> : null}
            </div>
          </form>
        </CardContent></Card>

        {filters.active ? (
          <section aria-label="Results" className="space-y-2">
            <h2 className="text-base font-semibold">{results.length === 1 ? "1 result" : `${results.length} results`}</h2>
            {results.length === 0 ? <p className="text-sm text-muted-foreground">Nothing matches. Try another topic or clear the filters.</p> : list(results)}
          </section>
        ) : all.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {everything.length === 0
              ? "Nothing here for you yet. Your tutors and course representatives add videos and notes during the semester."
              : `No ${typeNoun} for you yet.`}
          </p>
        ) : (
          <div className="space-y-6">
            <Section title="Continue learning" empty={sections.continueLearning.length === 0}>{list(sections.continueLearning)}</Section>
            <Section title="For your courses" empty={sections.forYourCourses.length === 0}>{list(sections.forYourCourses)}</Section>
            <Section title="Popular this month" empty={sections.popular.length === 0}>{list(sections.popular)}</Section>
            <Section title="Latest uploads">{list(sections.recentlyAdded)}</Section>
            <div className="grid gap-6 md:grid-cols-2">
              <Section title="Browse by topic">
                <ul className="flex flex-wrap gap-2 text-sm">
                  {sections.topics.slice(0, 20).map((t) => (
                    <li key={t.topic}>
                      <Link href={learnHref({ topic: t.topic, level: "all", type: filters.type })} className="inline-flex rounded-full border px-3 py-1 hover:bg-muted">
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
                      <Link href={learnHref({ course: c.courseId, level: "all", type: filters.type })} className="inline-flex rounded-full border px-3 py-1 hover:bg-muted">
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
            {saved.length === 0 ? <p className="text-sm text-muted-foreground">Save videos and notes to find them here.</p> : (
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
