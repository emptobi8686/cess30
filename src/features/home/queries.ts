import "server-only";

import { FEATURES } from "@/config/features";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { whatChanged, type ChangeItem } from "@/features/home/core";

/**
 * Everything the student can see that appeared or changed since `since`. Each source is
 * read through the student's own session, so row-level security decides what is visible
 * exactly as it does on the source page. A source that fails is left out, not fatal.
 */
export async function getChangesSince(since: string, today: string): Promise<ChangeItem[]> {
  const supabase = await createServerSupabaseClient();
  const nowIso = new Date().toISOString();

  const [announcements, quests, lectures, tutorials] = await Promise.all([
    supabase
      .from("announcements")
      .select("id, title, published_at")
      .eq("is_published", true)
      .gt("published_at", since)
      .lte("published_at", nowIso)
      .order("published_at", { ascending: false })
      .limit(5),
    supabase
      .from("quests")
      .select("id, title, created_at")
      .eq("is_active", true)
      .gt("created_at", since)
      .order("created_at", { ascending: false })
      .limit(5),
    // Upcoming lectures only: a change to a lecture that has already happened is noise.
    supabase
      .from("lecture_sessions")
      .select("id, lecture_date, is_cancelled, created_at, updated_at, courses ( course_code )")
      .gt("updated_at", since)
      .gte("lecture_date", today)
      .order("updated_at", { ascending: false })
      .limit(8),
    FEATURES.tutorials
      ? supabase
          .from("tutorials")
          .select("id, title, published_at")
          .eq("status", "published")
          .gt("published_at", since)
          .order("published_at", { ascending: false })
          .limit(3)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const rows = <T,>(result: { data: unknown; error: unknown }): T[] =>
    result.error ? [] : ((result.data ?? []) as T[]);

  return whatChanged({
    since,
    announcements: rows(announcements),
    quests: rows(quests),
    lectures: rows<Parameters<typeof whatChanged>[0]["lectures"][number]>(lectures).map((l) => ({
      ...l,
      // PostgREST returns a to-one join as an object, but types it loosely.
      courses: Array.isArray(l.courses) ? (l.courses[0] ?? null) : l.courses,
    })),
    tutorials: rows(tutorials),
  });
}
