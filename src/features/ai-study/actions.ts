"use server";

/**
 * Study aids: what a tutor does on the Study aids page. Every call uses the tutor's own session,
 * so the database checks they manage the material (RLS and the RPCs in migration 055).
 */
import { revalidatePath } from "next/cache";
import { accessErrorMessage, requireTutorialAuthor } from "@/lib/auth/guards";
import { logServerError } from "@/lib/errors";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { approveChapterDrafts, parseFlashcardReview, parseQuestionReview } from "./review";

type Result = { ok: true } | { ok: false; error: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function refresh(tutorialId: string) {
  revalidatePath(`/admin/tutorials/${tutorialId}/study-aids`);
}

/** Database messages from our own functions are written for people; anything else is not shown. */
function friendly(error: { code?: string; message?: string }, fallback: string): string {
  return error.code === "42501" || error.code === "22023" ? (error.message ?? fallback) : fallback;
}

export async function startStudyAidsAction(tutorialId: string): Promise<Result> {
  try {
    await requireTutorialAuthor();
    if (!UUID.test(tutorialId)) return { ok: false, error: "Material not found." };
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.rpc("request_ai_outline", { p_tutorial: tutorialId });
    if (error) {
      logServerError("ai-study.start", error);
      return { ok: false, error: friendly(error, "Study aids could not be started.") };
    }
    refresh(tutorialId);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: accessErrorMessage(error, "Study aids could not be started.") };
  }
}

export async function chooseChaptersAction(tutorialId: string, chapterIds: string[]): Promise<Result> {
  try {
    await requireTutorialAuthor();
    if (!UUID.test(tutorialId) || !Array.isArray(chapterIds) || chapterIds.length === 0 || chapterIds.length > 500 || !chapterIds.every((id) => UUID.test(id))) {
      return { ok: false, error: "Choose at least one chapter." };
    }
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.rpc("select_ai_chapters", { p_tutorial: tutorialId, p_chapters: chapterIds });
    if (error) {
      logServerError("ai-study.chapters", error);
      return { ok: false, error: friendly(error, "The chapters could not be queued.") };
    }
    refresh(tutorialId);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: accessErrorMessage(error, "The chapters could not be queued.") };
  }
}

async function review(table: "ai_questions" | "ai_flashcards", id: string, values: Record<string, unknown>): Promise<Result> {
  if (!UUID.test(id)) return { ok: false, error: "Item not found." };
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.from(table).update(values).eq("id", id).in("status", ["draft", "approved"]).select("tutorial_id").maybeSingle();
  if (error || !data) {
    if (error) logServerError(`ai-study.review.${table}`, error);
    return { ok: false, error: "This item could not be saved. It may already be removed." };
  }
  refresh((data as { tutorial_id: string }).tutorial_id);
  return { ok: true };
}

export async function reviewQuestionAction(id: string, input: unknown): Promise<Result> {
  try {
    await requireTutorialAuthor();
    const parsed = parseQuestionReview(input);
    if (!parsed.ok) return parsed;
    return await review("ai_questions", id, { ...(parsed.value.edits ?? {}), status: parsed.value.decision });
  } catch (error) {
    return { ok: false, error: accessErrorMessage(error, "This item could not be saved.") };
  }
}

export async function reviewFlashcardAction(id: string, input: unknown): Promise<Result> {
  try {
    await requireTutorialAuthor();
    const parsed = parseFlashcardReview(input);
    if (!parsed.ok) return parsed;
    return await review("ai_flashcards", id, { ...(parsed.value.edits ?? {}), status: parsed.value.decision });
  } catch (error) {
    return { ok: false, error: accessErrorMessage(error, "This item could not be saved.") };
  }
}

export async function approveChapterDraftsAction(tutorialId: string, chapterId: string): Promise<Result> {
  try {
    await requireTutorialAuthor();
    if (!UUID.test(tutorialId) || !UUID.test(chapterId)) return { ok: false, error: "Chapter not found." };
    const supabase = await createServerSupabaseClient();
    const result = await approveChapterDrafts(supabase, tutorialId, chapterId);
    refresh(tutorialId);
    return result;
  } catch (error) {
    return { ok: false, error: accessErrorMessage(error, "The drafts could not be approved.") };
  }
}
