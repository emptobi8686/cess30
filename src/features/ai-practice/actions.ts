"use server";

/** Practice tests: start and submit. The database checks who may practise and grades the test. */
import { revalidatePath } from "next/cache";
import { guardStudentAction } from "@/lib/auth/guards";
import { logServerError } from "@/lib/errors";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/types";
import { parseAnswers, type PracticeView } from "./answers";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE = [
  "You cannot practise with this material.",
  "There are no practice questions for this material yet.",
  "You have reached today's practice limit. Try again tomorrow.",
  "This practice test is not yours.",
  "This practice test was already submitted.",
];
const message = (error: { message?: string }, fallback: string) =>
  error.message && SAFE.includes(error.message) ? error.message : fallback;

export async function startPracticeAction(tutorialId: string): Promise<ActionResult<{ attemptId: string }>> {
  const access = await guardStudentAction("full");
  if (!access.ok) return access;
  if (!UUID.test(tutorialId)) return { ok: false, error: "Material not found." };
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("start_ai_practice", { p_tutorial: tutorialId, p_count: 10 });
  if (error || !data) {
    if (error) logServerError("ai-practice.start", error);
    return { ok: false, error: message(error ?? {}, "The practice test could not start. Try again.") };
  }
  return { ok: true, data: { attemptId: String(data) } };
}

export async function submitPracticeAction(attemptId: string, answers: unknown): Promise<ActionResult<PracticeView>> {
  const access = await guardStudentAction("full");
  if (!access.ok) return access;
  if (!UUID.test(attemptId)) return { ok: false, error: "Practice test not found." };
  const parsed = parseAnswers(answers);
  if (!parsed.ok) return parsed;
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("submit_ai_practice", { p_attempt: attemptId, p_answers: parsed.value });
  if (error || !data) {
    if (error) logServerError("ai-practice.submit", error);
    return { ok: false, error: message(error ?? {}, "Your answers could not be submitted. Try again.") };
  }
  const view = data as PracticeView;
  revalidatePath(`/tutorials/${view.tutorial_id}`);
  return { ok: true, data: view };
}
