import "server-only";

import { createServerSupabaseClient } from "@/lib/supabase/server";
import { relatedTutorials } from "./learn";
import { TUTORIAL_SELECT, type TutorialRow } from "./queries";

export async function searchTutorials(f: {
  q: string;
  level: string | null;
  source: string | null;
  courseId?: string | null;
  topic?: string | null;
}): Promise<TutorialRow[]> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("search_tutorials", {
    p_query: f.q,
    p_level_code: f.level,
    p_source_type: f.source,
    p_course_id: f.courseId ?? null,
    p_topic: f.topic ?? null,
    p_limit: 50,
  });
  if (error) throw new Error("Could not search tutorials.");
  return (data ?? []) as TutorialRow[];
}

export async function getMyTutorialState(userId: string) {
  const supabase = await createServerSupabaseClient();
  const [{ data: saves }, { data: progress }, { data: playlists }] = await Promise.all([
    supabase.from("tutorial_saves").select("tutorial_id").eq("user_id", userId),
    supabase.from("tutorial_progress").select("tutorial_id, status, percent_watched, last_position_seconds, last_page").eq("user_id", userId),
    supabase.from("tutorial_playlists").select("id, title, is_official, owner_id").eq("status", "active").order("is_official", { ascending: false }).order("title"),
  ]);
  return {
    saved: new Set((saves ?? []).map((s) => s.tutorial_id)),
    progress: new Map((progress ?? []).map((p) => [p.tutorial_id, p])),
    playlists: (playlists ?? []) as Array<{ id: string; title: string; is_official: boolean; owner_id: string | null }>,
  };
}

export async function getTutorialForStudent(id: string) {
  const supabase = await createServerSupabaseClient();
  const { data } = await supabase.from("tutorials").select(TUTORIAL_SELECT).eq("id", id).eq("status", "published").maybeSingle();
  if (!data) return null;
  const tutorial = data as unknown as TutorialRow;
  return { tutorial };
}

export async function getPlaylist(id: string) {
  const supabase = await createServerSupabaseClient();
  const { data: playlist } = await supabase.from("tutorial_playlists").select("id, title, description, is_official, owner_id").eq("id", id).maybeSingle();
  if (!playlist) return null;
  const { data: items } = await supabase.from("tutorial_playlist_items")
    .select("position, tutorials ( id, title, topic, duration_seconds )")
    .eq("playlist_id", id).order("position");
  return {
    playlist,
    items: ((items ?? []) as unknown as Array<{ position: number; tutorials: { id: string; title: string; topic: string; duration_seconds: number | null } | null }>)
      .filter((i) => i.tutorials),
  };
}

/** Tutorial ids by recent completions. Empty until enough different students have finished something. */
export async function getPopularTutorialIds(): Promise<string[]> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("popular_tutorials", { p_days: 30, p_limit: 6 });
  if (error) return [];
  return ((data ?? []) as Array<{ tutorial_id: string }>).map((row) => row.tutorial_id);
}

/** Course codes for filter labels. */
export async function getCourseLabels(ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const supabase = await createServerSupabaseClient();
  const { data } = await supabase.from("courses").select("id, course_code, course_title").in("id", ids.slice(0, 100));
  return new Map((data ?? []).map((c) => [c.id as string, `${c.course_code} ${c.course_title}`]));
}

/** Up to four published tutorials related by course, topic or level (only ones this student can see). */
export async function getRelatedTutorials(current: TutorialRow): Promise<TutorialRow[]> {
  const [byCourse, byTopic, byLevel] = await Promise.all([
    current.course_id ? searchTutorials({ q: "", level: null, source: null, courseId: current.course_id }) : Promise.resolve([]),
    searchTutorials({ q: "", level: null, source: null, topic: current.topic }),
    current.level_code ? searchTutorials({ q: "", level: current.level_code, source: null }) : Promise.resolve([]),
  ]).catch(() => [[], [], []] as TutorialRow[][]);
  const unique = new Map([...byCourse, ...byTopic, ...byLevel].map((t) => [t.id, t]));
  return relatedTutorials(current, [...unique.values()]);
}
