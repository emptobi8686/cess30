import "server-only";

import { createServerSupabaseClient } from "@/lib/supabase/server";
import { toMyCourses, type MyCourse, type MyCoursesSource } from "@/features/timetable/my-courses";

const COURSE = "courses ( id, course_code, course_title, credit_units )";

type OfferingRow = { courses: unknown; semesters?: unknown };

function one<T>(value: unknown): T | null {
  // PostgREST returns a to-one join as an object; be tolerant of an array.
  return (Array.isArray(value) ? (value[0] ?? null) : (value ?? null)) as T | null;
}

/**
 * The student's courses this semester. Their active enrolments when there are any;
 * otherwise the courses offered to their level this semester (so the list is useful
 * before an admin runs enrolment), or nothing without a level.
 */
export async function getMyCourses(levelCode: string | null, today: string): Promise<{ source: MyCoursesSource; courses: MyCourse[] }> {
  const supabase = await createServerSupabaseClient();

  const { data: enrolled } = await supabase
    .from("course_enrollments")
    .select(`enrolment_type, course_offerings!inner ( ${COURSE}, semesters!inner ( is_current ) )`)
    .eq("status", "active")
    .eq("course_offerings.semesters.is_current", true);

  let source: MyCoursesSource = "none";
  let rows: Array<{ course: ReturnType<typeof one<{ id: string; course_code: string; course_title: string; credit_units: number | null }>>; type: string | null }> = [];

  if (enrolled && enrolled.length > 0) {
    source = "enrolled";
    rows = enrolled.map((e) => ({
      course: one(one<OfferingRow>(e.course_offerings)?.courses),
      type: (e.enrolment_type as string) ?? null,
    }));
  } else if (levelCode) {
    const { data: offered } = await supabase
      .from("course_offerings")
      .select(`${COURSE}, semesters!inner ( is_current )`)
      .eq("level_code", levelCode)
      .in("status", ["planned", "active"])
      .eq("semesters.is_current", true);
    source = "level";
    rows = (offered ?? []).map((o) => ({ course: one(o.courses), type: null }));
  }

  if (rows.length === 0) return { source, courses: [] };

  const courseIds = rows.map((r) => r.course?.id).filter((id): id is string => Boolean(id));
  const { data: upcoming } = await supabase
    .from("lecture_sessions")
    .select("course_id, lecture_date, start_time, end_time, venue")
    .in("course_id", courseIds)
    .eq("is_cancelled", false)
    .gte("lecture_date", today)
    .order("lecture_date", { ascending: true })
    .order("start_time", { ascending: true })
    .limit(200);

  return { source, courses: toMyCourses(rows, upcoming ?? []) };
}
