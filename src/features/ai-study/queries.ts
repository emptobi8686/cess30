import "server-only";

import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Study aids for one material, read with the signed-in user's session: row-level security
 * shows them only to people who can manage the material.
 */

import type { JobState } from "./labels";
export type { JobState };
export type ChapterView = {
  id: string;
  position: number;
  title: string;
  firstPage: number;
  lastPage: number;
  selected: boolean;
  job: JobState | null;
  drafts: number;
};
export type QuestionDraft = {
  id: string;
  chapter_id: string | null;
  stem: string;
  options: string[];
  correct_index: number;
  explanation: string;
  difficulty: "easy" | "medium" | "hard";
  source_page: number;
  needs_answer_check: boolean;
  /** draft: students do not see it yet; approved: students see it. */
  status: "draft" | "approved";
};
export type FlashcardDraft = { id: string; chapter_id: string | null; front: string; back: string; source_page: number; status: "draft" | "approved" };

export type StudyAids = {
  enabled: boolean;
  sourceOnly: boolean;
  outline: JobState | null;
  chapters: ChapterView[];
  questions: QuestionDraft[];
  flashcards: FlashcardDraft[];
  approved: { questions: number; flashcards: number };
  /** A job is waiting or running, so the page should keep refreshing. */
  active: boolean;
};

type JobRow = { kind: "outline" | "chapter"; chapter_id: string | null; status: JobState["status"]; error: string | null; source_path: string; created_at: string };

/** Returns null when study aids are not available (for example before migration 055). */
export async function getStudyAids(tutorialId: string): Promise<StudyAids | null> {
  const supabase = await createServerSupabaseClient();
  const settings = await supabase.from("tutorials").select("ai_enabled, ai_source_only, storage_path").eq("id", tutorialId).maybeSingle();
  if (settings.error || !settings.data) return null;
  const { ai_enabled, ai_source_only, storage_path } = settings.data as { ai_enabled: boolean; ai_source_only: boolean; storage_path: string | null };

  const [chapters, jobs, questions, flashcards, approvedQ, approvedF] = await Promise.all([
    supabase.from("ai_chapters").select("id, position, title, first_page, last_page, selected").eq("tutorial_id", tutorialId).order("position"),
    supabase.from("ai_jobs").select("kind, chapter_id, status, error, source_path, created_at").eq("tutorial_id", tutorialId).order("created_at", { ascending: false }).limit(500),
    supabase
      .from("ai_questions")
      .select("id, chapter_id, stem, options, correct_index, explanation, difficulty, source_page, needs_answer_check, status")
      .eq("tutorial_id", tutorialId)
      .in("status", ["draft", "approved"])
      .order("source_page")
      .limit(500),
    supabase.from("ai_flashcards").select("id, chapter_id, front, back, source_page, status").eq("tutorial_id", tutorialId).in("status", ["draft", "approved"]).order("source_page").limit(500),
    supabase.from("ai_questions").select("id", { count: "exact", head: true }).eq("tutorial_id", tutorialId).eq("status", "approved"),
    supabase.from("ai_flashcards").select("id", { count: "exact", head: true }).eq("tutorial_id", tutorialId).eq("status", "approved"),
  ]);
  if (chapters.error || jobs.error || questions.error || flashcards.error) return null;

  // Newest job first: the first one seen for the outline, and for each chapter, is the current one.
  const current = (jobs.data as JobRow[]).filter((j) => j.source_path === storage_path && j.status !== "cancelled");
  const latest = new Map<string, JobState>();
  for (const job of current) {
    const key = job.kind === "outline" ? "outline" : job.chapter_id ?? "";
    if (!latest.has(key)) latest.set(key, { status: job.status, error: job.error });
  }

  const questionRows = questions.data as QuestionDraft[];
  const flashcardRows = flashcards.data as FlashcardDraft[];
  const draftsIn = (chapterId: string) =>
    questionRows.filter((q) => q.chapter_id === chapterId && q.status === "draft").length +
    flashcardRows.filter((f) => f.chapter_id === chapterId && f.status === "draft").length;

  const chapterViews = (chapters.data as Array<{ id: string; position: number; title: string; first_page: number; last_page: number; selected: boolean }>).map((c) => ({
    id: c.id,
    position: c.position,
    title: c.title,
    firstPage: c.first_page,
    lastPage: c.last_page,
    selected: c.selected,
    job: latest.get(c.id) ?? null,
    drafts: draftsIn(c.id),
  }));

  return {
    enabled: ai_enabled,
    sourceOnly: ai_source_only,
    outline: latest.get("outline") ?? null,
    chapters: chapterViews,
    questions: questionRows,
    flashcards: flashcardRows,
    approved: { questions: approvedQ.count ?? 0, flashcards: approvedF.count ?? 0 },
    active: [...latest.values()].some((j) => j.status === "queued" || j.status === "running"),
  };
}

/** The two AI settings of a material, or null when they cannot be read (study aids unavailable). */
export async function getAiSettings(tutorialId: string): Promise<{ enabled: boolean; sourceOnly: boolean } | null> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.from("tutorials").select("ai_enabled, ai_source_only").eq("id", tutorialId).maybeSingle();
  if (error || !data) return null;
  const row = data as { ai_enabled: boolean; ai_source_only: boolean };
  return { enabled: row.ai_enabled, sourceOnly: row.ai_source_only };
}
