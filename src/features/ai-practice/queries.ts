import "server-only";

import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { PracticeView } from "./answers";

/**
 * Practice tests, read with the student's own session. Both return null when practice is not
 * available (for example before migration 056), so the page simply hides it.
 */
export async function practiceSummary(tutorialId: string): Promise<{ count: number; last: { score: number; total: number } | null } | null> {
  const supabase = await createServerSupabaseClient();
  const count = await supabase.rpc("ai_practice_count", { p_tutorial: tutorialId });
  if (count.error) return null;
  const last = await supabase
    .from("ai_practice_attempts")
    .select("score, total")
    .eq("tutorial_id", tutorialId)
    .not("submitted_at", "is", null)
    .order("submitted_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const row = last.data as { score: number; total: number } | null;
  return { count: Number(count.data ?? 0), last: row ? { score: row.score, total: row.total } : null };
}

export async function getPractice(attemptId: string): Promise<PracticeView | null> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("get_ai_practice", { p_attempt: attemptId });
  return error || !data ? null : (data as PracticeView);
}

export type StudyCard = { id: string; front: string; back: string; source_page: number };

/**
 * Published flashcards for a material the student can see (migration 060). Null when the
 * feature is not available yet, so the page hides flashcards instead of failing.
 */
export async function getStudyCards(tutorialId: string): Promise<StudyCard[] | null> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("ai_study_cards", { p_tutorial: tutorialId });
  return error ? null : ((data ?? []) as StudyCard[]);
}
