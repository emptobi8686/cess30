import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { STUDY_AID_SYSTEM, chapterPrompt, outlinePrompt } from "../prompts";
import { chapterJsonSchema, chapterSchema, outlineJsonSchema, questionItemSchema } from "../schemas";

const question = {
  stem: "What does the liquid limit measure?",
  options: ["Water content", "Density", "Grain size", "Strength"],
  correct_index: 0,
  explanation: "It is the water content at the change from plastic to liquid.",
  difficulty: "easy",
  source_page: 12,
  involves_calculation: false,
};

describe("chapterPrompt", () => {
  it("names the page range and the chapter title", () => {
    const p = chapterPrompt({ title: "Soil classification", firstPage: 12, lastPage: 40 });
    assert.match(p, /pages 12 to 40/);
    assert.match(p, /Soil classification/);
  });

  it("asks for questions with one correct answer and page references only from the range", () => {
    const p = chapterPrompt({ title: "Compaction", firstPage: 1, lastPage: 9 });
    assert.match(p, /exactly one correct/i);
    assert.match(p, /source_page/);
    assert.match(p, /involves_calculation/);
  });
});

describe("STUDY_AID_SYSTEM", () => {
  it("holds the fixed rules once, so each request only carries what changes", () => {
    assert.match(STUDY_AID_SYSTEM, /civil engineering/);
    assert.match(STUDY_AID_SYSTEM, /only the attached document/i);
    assert.match(STUDY_AID_SYSTEM, /counting the first page as 1/);
    assert.doesNotMatch(chapterPrompt({ title: "x", firstPage: 1, lastPage: 2 }), /civil engineering/);
    assert.doesNotMatch(outlinePrompt(10), /civil engineering/);
  });
});

describe("outlinePrompt", () => {
  it("states the page count", () => {
    assert.match(outlinePrompt(320), /320/);
  });
});

describe("chapterSchema", () => {
  it("accepts a valid result", () => {
    const r = chapterSchema.safeParse({
      concepts: [{ name: "Atterberg limits", summary: "Water contents at which soil changes state.", source_page: 12 }],
      questions: [question],
      flashcards: [{ front: "Plastic limit", back: "Lowest water content at which soil is plastic.", source_page: 13 }],
    });
    assert.equal(r.success, true);
  });

  it("rejects an answer index outside the options", () => {
    assert.equal(questionItemSchema.safeParse({ ...question, correct_index: 4 }).success, false);
  });

  it("rejects one option or seven options", () => {
    assert.equal(questionItemSchema.safeParse({ ...question, options: ["a"], correct_index: 0 }).success, false);
    assert.equal(questionItemSchema.safeParse({ ...question, options: ["a", "b", "c", "d", "e", "f", "g"] }).success, false);
  });

  it("rejects a stem longer than the database allows", () => {
    assert.equal(questionItemSchema.safeParse({ ...question, stem: "x".repeat(1001) }).success, false);
  });
});

describe("JSON schemas for the model", () => {
  it("require every field and use only simple types", () => {
    const text = JSON.stringify([outlineJsonSchema, chapterJsonSchema]);
    assert.doesNotMatch(text, /anyOf|oneOf|allOf/);
    const q = (chapterJsonSchema as unknown as { properties: { questions: { items: { required: string[] } } } }).properties.questions.items;
    assert.deepEqual([...q.required].sort(), Object.keys(question).sort());
  });
});
