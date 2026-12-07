/**
 * The student Learn page: filters and sections built from tutorials the student can already
 * see (RLS and search_tutorials decide that). Pure, so it is unit-tested.
 */
import { parseFeedType, type FeedType } from "./materials";

export type LearnTutorial = {
  id: string;
  title: string;
  topic: string;
  course_id: string | null;
  level_code: string | null;
  source_type: string;
  duration_seconds: number | null;
  published_at: string | null;
};

export const SOURCE_LABELS: Record<string, string> = {
  youtube: "YouTube",
  external_platform: "Approved sites",
  lecturer_recording: "Lecturer recordings",
  departmental: "Department",
  tutor_upload: "Tutor uploads",
};

export type LearnFilters = {
  q: string;
  level: string | null;
  courseId: string | null;
  topic: string | null;
  source: string | null;
  /** Feed chip: All / Videos / Lecture notes / PDFs. Narrows every section, not a search by itself. */
  type: FeedType;
  /** True when the student asked for anything beyond the default view. */
  active: boolean;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseLearnFilters(
  params: Record<string, string | string[] | undefined>,
  levelCodes: readonly string[],
  defaultLevel: string | null
): LearnFilters {
  const str = (key: string) => (typeof params[key] === "string" ? (params[key] as string).trim() : "");
  const q = str("q").slice(0, 100);
  const levelParam = str("level");
  const level = levelParam === "all" ? null : levelCodes.includes(levelParam) ? levelParam : defaultLevel;
  const course = str("course");
  const courseId = UUID.test(course) ? course : null;
  const topic = str("topic").slice(0, 80) || null;
  const sourceParam = str("source");
  const source = sourceParam in SOURCE_LABELS ? sourceParam : null;
  const type = parseFeedType(params.type);
  const active = Boolean(q || courseId || topic || source || levelParam);
  return { q, level, courseId, topic, source, type, active };
}

/** Query string for a filter link, dropping empty values. */
export function learnHref(filters: Partial<Record<"q" | "level" | "course" | "topic" | "source" | "type", string | null>>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value && !(key === "type" && value === "all")) params.set(key, value);
  const query = params.toString();
  return query ? `/tutorials?${query}` : "/tutorials";
}

const byNewest = (a: LearnTutorial, b: LearnTutorial) =>
  (b.published_at ? Date.parse(b.published_at) : 0) - (a.published_at ? Date.parse(a.published_at) : 0);

export type LearnSections<T extends LearnTutorial> = {
  continueLearning: T[];
  forYourCourses: T[];
  popular: T[];
  recentlyAdded: T[];
  topics: Array<{ topic: string; count: number }>;
  courseIds: Array<{ courseId: string; count: number }>;
};

export function buildLearnSections<T extends LearnTutorial>(
  tutorials: readonly T[],
  input: {
    progress: ReadonlyMap<string, { status: string }>;
    myCourseIds: ReadonlySet<string>;
    /** Tutorial ids in popularity order (already thresholded by the database). */
    popularIds: readonly string[];
    limit?: number;
  }
): LearnSections<T> {
  const limit = input.limit ?? 6;
  const byId = new Map(tutorials.map((t) => [t.id, t]));
  const newest = [...tutorials].sort(byNewest);
  const status = (t: T) => input.progress.get(t.id)?.status;

  const continueLearning = newest.filter((t) => status(t) === "in_progress").slice(0, limit);
  // Not yet started: in-progress ones are already under "Continue learning".
  const forYourCourses = newest
    .filter((t) => t.course_id && input.myCourseIds.has(t.course_id) && !status(t))
    .slice(0, limit);
  const popular = input.popularIds.map((id) => byId.get(id)).filter((t): t is T => Boolean(t)).slice(0, limit);
  const recentlyAdded = newest.slice(0, limit);

  const count = (keys: Array<string | null>) => {
    const counts = new Map<string, number>();
    for (const key of keys) if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
    return counts;
  };
  const topics = [...count(tutorials.map((t) => t.topic)).entries()]
    .map(([topic, n]) => ({ topic, count: n }))
    .sort((a, b) => b.count - a.count || a.topic.localeCompare(b.topic));
  const courseIds = [...count(tutorials.map((t) => t.course_id)).entries()]
    .map(([courseId, n]) => ({ courseId, count: n }))
    .sort((a, b) => b.count - a.count || a.courseId.localeCompare(b.courseId));

  return { continueLearning, forYourCourses, popular, recentlyAdded, topics, courseIds };
}

/** Up to `limit` other tutorials: same course first, then same topic, then same level; newest first within each. */
export function relatedTutorials<T extends LearnTutorial>(current: LearnTutorial, candidates: readonly T[], limit = 4): T[] {
  const score = (t: T) =>
    (current.course_id && t.course_id === current.course_id ? 4 : 0) +
    (t.topic.toLowerCase() === current.topic.toLowerCase() ? 2 : 0) +
    (current.level_code && t.level_code === current.level_code ? 1 : 0);
  return candidates
    .filter((t) => t.id !== current.id && score(t) > 0)
    .sort((a, b) => score(b) - score(a) || byNewest(a, b))
    .slice(0, limit);
}
