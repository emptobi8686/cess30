import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { aiAvailable } from "@/lib/ai/ai-config";
import { approveChapterDrafts, newItemStatus, parseFlashcardReview, parseQuestionReview } from "../review";

const edit = { stem: "What is the liquid limit?", options: ["A", "B", "C", "D"], correct_index: 1, explanation: "Because B.", difficulty: "easy" };

describe("parseQuestionReview", () => {
  it("accepts an approval with a valid edit", () => {
    const parsed = parseQuestionReview({ decision: "approved", edits: edit });
    assert.equal(parsed.ok, true);
  });

  it("rejects five options with the correct answer at index 5", () => {
    const parsed = parseQuestionReview({ decision: "approved", edits: { ...edit, options: ["A", "B", "C", "D", "E"], correct_index: 5 } });
    assert.deepEqual(parsed, { ok: false, error: "The correct answer must be one of the options." });
  });

  it("rejects an unknown decision and accepts a plain rejection", () => {
    assert.equal(parseQuestionReview({ decision: "draft" }).ok, false);
    assert.deepEqual(parseQuestionReview({ decision: "rejected" }), { ok: true, value: { decision: "rejected" } });
  });
});

describe("parseFlashcardReview", () => {
  it("checks the edited card's length limits", () => {
    assert.equal(parseFlashcardReview({ decision: "approved", edits: { front: "x".repeat(301), back: "y" } }).ok, false);
    assert.equal(parseFlashcardReview({ decision: "approved", edits: { front: "Front", back: "Back" } }).ok, true);
  });
});

type Call = { table: string; values: Record<string, unknown>; filters: Array<[string, string, unknown]> };

function recordingDb() {
  const calls: Call[] = [];
  const db = {
    from(table: string) {
      return {
        update(values: Record<string, unknown>) {
          const call: Call = { table, values, filters: [] };
          calls.push(call);
          const builder = {
            eq(column: string, value: unknown) {
              call.filters.push(["eq", column, value]);
              return builder;
            },
            then(resolve: (r: { error: null }) => void) {
              resolve({ error: null });
            },
          };
          return builder;
        },
      };
    },
  };
  return { db, calls };
}

describe("newItemStatus", () => {
  it("publishes new AI items at once, stamped with when", () => {
    const now = new Date("2026-12-09T10:00:00Z");
    assert.deepEqual(newItemStatus(now), { status: "approved", reviewed_at: "2026-12-09T10:00:00.000Z" });
  });
});

describe("approveChapterDrafts", () => {
  it("publishes every draft in the chapter, calculation questions included", async () => {
    const { db, calls } = recordingDb();
    assert.deepEqual(await approveChapterDrafts(db as unknown as Parameters<typeof approveChapterDrafts>[0], "t1", "c1"), { ok: true });
    const questions = calls.find((c) => c.table === "ai_questions")!;
    const cards = calls.find((c) => c.table === "ai_flashcards")!;
    assert.deepEqual(questions.values, { status: "approved" });
    assert.deepEqual(questions.filters, [
      ["eq", "tutorial_id", "t1"],
      ["eq", "chapter_id", "c1"],
      ["eq", "status", "draft"],
    ]);
    assert.deepEqual(cards.filters, [
      ["eq", "tutorial_id", "t1"],
      ["eq", "chapter_id", "c1"],
      ["eq", "status", "draft"],
    ]);
  });
});

describe("aiAvailable", () => {
  it("is on with a key and model, or with the fake outside Vercel", () => {
    assert.equal(aiAvailable({}), false);
    assert.equal(aiAvailable({ GEMINI_API_KEY: "k", GEMINI_MODEL: "m" }), true);
    assert.equal(aiAvailable({ AI_FAKE_PROVIDER: "1" }), true);
    assert.equal(aiAvailable({ AI_FAKE_PROVIDER: "1", VERCEL: "1" }), false);
  });
});
