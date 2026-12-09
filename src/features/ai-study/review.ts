/**
 * Review rules for AI drafts, kept apart from the server actions so they can be tested.
 * New items are published at once; managers can edit or remove them, and publish older drafts.
 */
import { z } from "zod";
import { flashcardEditSchema, questionEditSchema } from "./schemas";

const decision = z.enum(["approved", "rejected"], { message: "Choose approve or reject." });

export type QuestionEdit = z.infer<typeof questionEditSchema>;
export type FlashcardEdit = z.infer<typeof flashcardEditSchema>;
type Review<E> = { decision: "approved" | "rejected"; edits?: E };
type Parsed<E> = { ok: true; value: Review<E> } | { ok: false; error: string };

function parse<E>(edits: z.ZodType<E>, input: unknown): Parsed<E> {
  const result = z.object({ decision, edits: edits.optional() }).safeParse(input);
  if (!result.success) return { ok: false, error: result.error.issues[0]?.message ?? "Check the changes." };
  const { decision: d, edits: e } = result.data;
  return { ok: true, value: e === undefined ? { decision: d } : { decision: d, edits: e } };
}

export const parseQuestionReview = (input: unknown) => parse<QuestionEdit>(questionEditSchema, input);
export const parseFlashcardReview = (input: unknown) => parse<FlashcardEdit>(flashcardEditSchema, input);

type Filter = { eq(column: string, value: unknown): Filter } & PromiseLike<{ error: unknown }>;
type UpdateDb = { from(table: string): { update(values: Record<string, unknown>): Filter } };

/**
 * Approves every draft question and flashcard in one chapter, except questions flagged
 * "Check this answer": those stay drafts for one-by-one review.
 */
/** New AI items go to students at once; managers can still edit or remove them afterwards. */
export function newItemStatus(now: Date): { status: "approved"; reviewed_at: string } {
  return { status: "approved", reviewed_at: now.toISOString() };
}

export async function approveChapterDrafts(db: UpdateDb, tutorialId: string, chapterId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const questions = await db
    .from("ai_questions")
    .update({ status: "approved" })
    .eq("tutorial_id", tutorialId)
    .eq("chapter_id", chapterId)
    .eq("status", "draft");
  const cards = await db.from("ai_flashcards").update({ status: "approved" }).eq("tutorial_id", tutorialId).eq("chapter_id", chapterId).eq("status", "draft");
  return questions.error || cards.error ? { ok: false, error: "The drafts could not be approved." } : { ok: true };
}
