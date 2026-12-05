/**
 * "My courses": the student's courses this semester with their next lecture. Pure, so it
 * is unit-tested; src/features/timetable/my-courses-queries.ts supplies the rows.
 */

export type MyCoursesSource = "enrolled" | "level" | "none";

export type MyCourse = {
  courseId: string;
  code: string;
  title: string;
  units: number | null;
  /** Enrolment type ("core", "carryover", ...) when the list comes from enrolments. */
  type: string | null;
  next: { date: string; start: string; end: string; venue: string } | null;
};

type CourseRow = { id: string; course_code: string; course_title: string; credit_units: number | null };
type LectureRow = { course_id: string; lecture_date: string; start_time: string; end_time: string; venue: string };

export function toMyCourses(
  rows: ReadonlyArray<{ course: CourseRow | null; type: string | null }>,
  upcoming: ReadonlyArray<LectureRow>
): MyCourse[] {
  // Upcoming lectures arrive in date and time order: the first per course is the next one.
  const nextByCourse = new Map<string, LectureRow>();
  for (const l of upcoming) if (!nextByCourse.has(l.course_id)) nextByCourse.set(l.course_id, l);

  const seen = new Set<string>();
  const courses: MyCourse[] = [];
  for (const { course, type } of rows) {
    if (!course || seen.has(course.id)) continue;
    seen.add(course.id);
    const next = nextByCourse.get(course.id);
    courses.push({
      courseId: course.id,
      code: course.course_code,
      title: course.course_title,
      units: course.credit_units ?? null,
      type,
      next: next ? { date: next.lecture_date, start: next.start_time, end: next.end_time, venue: next.venue } : null,
    });
  }
  return courses.sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true }));
}

export function totalUnits(courses: readonly MyCourse[]): number {
  return courses.reduce((sum, c) => sum + (c.units ?? 0), 0);
}

const TYPE_LABEL: Record<string, string> = {
  core: "Core",
  carryover: "Carry-over",
  elective: "Elective",
  audit: "Audit",
};

export function enrolmentTypeLabel(type: string | null): string | null {
  return type ? (TYPE_LABEL[type] ?? null) : null;
}
