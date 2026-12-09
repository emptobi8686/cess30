/**
 * Practice tests (study aids, phase 2): the browser sends { questionId: chosenOption }. This keeps
 * only well-formed entries; the database grades them and ignores ids that are not in the test.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_QUESTIONS = 20;

export type Answers = Record<string, number>;

export function parseAnswers(input: unknown): { ok: true; value: Answers } | { ok: false; error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "Your answers could not be read. Try again." };
  const entries = Object.entries(input as Record<string, unknown>);
  if (entries.length > MAX_QUESTIONS) return { ok: false, error: "Your answers could not be read. Try again." };
  const value: Answers = {};
  for (const [id, choice] of entries) {
    if (UUID.test(id) && Number.isInteger(choice) && (choice as number) >= 0 && (choice as number) <= 5) value[id] = choice as number;
  }
  return { ok: true, value };
}

/** One question of a test, as get_ai_practice / submit_ai_practice return it. */
export type PracticeItem = {
  id: string;
  position: number;
  stem: string | null;
  options: string[] | null;
  correct_index?: number | null;
  explanation?: string | null;
  source_page?: number | null;
  chosen?: number | null;
  is_correct?: boolean;
};

export type PracticeView = {
  id: string;
  tutorial_id: string;
  submitted: boolean;
  score: number | null;
  total: number;
  items: PracticeItem[];
};
