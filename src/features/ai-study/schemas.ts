import { z } from "zod";

/**
 * What the model must return, twice over: Zod schemas that the server checks every item with,
 * and plain JSON Schemas sent to Gemini as the required response shape. Length limits match
 * the database checks in migration 055.
 */

const page = z.number().int().min(1);
const text = (max: number) => z.string().trim().min(1).max(max);

export const outlineChapterSchema = z.object({
  title: text(200),
  first_page: page,
  last_page: page,
});
export const outlineSchema = z.object({ chapters: z.array(z.unknown()) });
export type OutlineChapter = z.infer<typeof outlineChapterSchema>;

export const conceptItemSchema = z.object({ name: text(200), summary: text(1000), source_page: page });

const questionFields = {
  stem: text(1000),
  options: z.array(text(300)).min(2).max(6),
  correct_index: z.number().int().min(0),
  explanation: text(1500),
  difficulty: z.enum(["easy", "medium", "hard"]),
};
const answerInOptions = { message: "The correct answer must be one of the options." };

export const questionItemSchema = z
  .object({ ...questionFields, source_page: page, involves_calculation: z.boolean() })
  .refine((q) => q.correct_index < q.options.length, answerInOptions);

/** What a reviewer may change on a question. */
export const questionEditSchema = z.object(questionFields).refine((q) => q.correct_index < q.options.length, answerInOptions);

const flashcardFields = { front: text(300), back: text(1000) };
export const flashcardItemSchema = z.object({ ...flashcardFields, source_page: page });
/** What a reviewer may change on a flashcard. */
export const flashcardEditSchema = z.object(flashcardFields);

export const chapterSchema = z.object({
  concepts: z.array(conceptItemSchema),
  questions: z.array(questionItemSchema),
  flashcards: z.array(flashcardItemSchema),
});

export type ConceptItem = z.infer<typeof conceptItemSchema>;
export type QuestionItem = z.infer<typeof questionItemSchema>;
export type FlashcardItem = z.infer<typeof flashcardItemSchema>;
export type ChapterResult = z.infer<typeof chapterSchema>;

const str = { type: "string" } as const;
const int = { type: "integer" } as const;
const obj = (properties: Record<string, object>) => ({ type: "object", properties, required: Object.keys(properties) });

export const outlineJsonSchema = obj({
  chapters: { type: "array", items: obj({ title: str, first_page: int, last_page: int }) },
});

export const chapterJsonSchema = obj({
  concepts: { type: "array", items: obj({ name: str, summary: str, source_page: int }) },
  questions: {
    type: "array",
    items: obj({
      stem: str,
      options: { type: "array", items: str },
      correct_index: int,
      explanation: str,
      difficulty: { type: "string", enum: ["easy", "medium", "hard"] },
      source_page: int,
      involves_calculation: { type: "boolean" },
    }),
  },
  flashcards: { type: "array", items: obj({ front: str, back: str, source_page: int }) },
});
