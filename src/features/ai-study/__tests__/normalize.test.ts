import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizeOutline, parseChapterResult } from "../normalize";

const q = (over: Record<string, unknown> = {}) => ({
  stem: "What does the liquid limit measure?",
  options: ["Water content", "Density", "Grain size", "Strength"],
  correct_index: 0,
  explanation: "It is a water content.",
  difficulty: "easy",
  source_page: 12,
  involves_calculation: false,
  ...over,
});
const card = (over: Record<string, unknown> = {}) => ({ front: "Plastic limit", back: "Lowest water content at which soil is plastic.", source_page: 13, ...over });

describe("normalizeOutline", () => {
  it("falls back to 30-page sections when the model returns nothing usable", () => {
    assert.deepEqual(normalizeOutline("garbage", 95), [
      { title: "Pages 1–30", firstPage: 1, lastPage: 30 },
      { title: "Pages 31–60", firstPage: 31, lastPage: 60 },
      { title: "Pages 61–90", firstPage: 61, lastPage: 90 },
      { title: "Pages 91–95", firstPage: 91, lastPage: 95 },
    ]);
  });

  it("falls back when every chapter is outside the document", () => {
    const out = normalizeOutline({ chapters: [{ title: "Ghost", first_page: 200, last_page: 210 }] }, 20);
    assert.deepEqual(out, [{ title: "Pages 1–20", firstPage: 1, lastPage: 20 }]);
  });

  it("splits a chapter longer than 60 pages into parts", () => {
    const out = normalizeOutline({ chapters: [{ title: "Hydraulics", first_page: 1, last_page: 150 }] }, 150);
    assert.deepEqual(out, [
      { title: "Hydraulics (part 1)", firstPage: 1, lastPage: 60 },
      { title: "Hydraulics (part 2)", firstPage: 61, lastPage: 120 },
      { title: "Hydraulics (part 3)", firstPage: 121, lastPage: 150 },
    ]);
  });

  it("sorts chapters and trims overlaps", () => {
    const out = normalizeOutline({ chapters: [
      { title: "Two", first_page: 15, last_page: 40 },
      { title: "One", first_page: 1, last_page: 20 },
    ] }, 40);
    assert.deepEqual(out, [
      { title: "One", firstPage: 1, lastPage: 20 },
      { title: "Two", firstPage: 21, lastPage: 40 },
    ]);
  });

  it("drops chapters that end before they start and clamps the last page", () => {
    const out = normalizeOutline({ chapters: [
      { title: "Backwards", first_page: 10, last_page: 5 },
      { title: "Tail", first_page: 30, last_page: 45 },
    ] }, 40);
    assert.deepEqual(out, [{ title: "Tail", firstPage: 30, lastPage: 40 }]);
  });
});

describe("parseChapterResult", () => {
  const range = { firstPage: 10, lastPage: 20 };

  it("keeps valid items and drops invalid ones", () => {
    const r = parseChapterResult({
      concepts: [],
      questions: [q(), q({ stem: "Bad index", correct_index: 9 }), q({ stem: "Off range", source_page: 500 })],
      flashcards: [],
    }, range);
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.value.questions.length, 1);
    assert.equal(r.dropped, 2);
  });

  it("removes duplicate question stems regardless of case and spacing", () => {
    const r = parseChapterResult({ concepts: [], questions: [q(), q({ stem: "  what does the LIQUID limit measure? " })], flashcards: [card()] }, range);
    assert.equal(r.ok && r.value.questions.length, 1);
  });

  it("trims whitespace from text", () => {
    const r = parseChapterResult({ concepts: [], questions: [], flashcards: [card({ front: "  Plastic limit  " })] }, range);
    assert.equal(r.ok && r.value.flashcards[0].front, "Plastic limit");
  });

  it("fails when nothing usable is left", () => {
    assert.deepEqual(parseChapterResult({ concepts: [], questions: [q({ correct_index: 9 })], flashcards: [] }, range),
      { ok: false, error: "The AI returned nothing usable." });
  });

  it("fails on input that is not an object", () => {
    assert.equal(parseChapterResult("text", range).ok, false);
    assert.equal(parseChapterResult(null, range).ok, false);
  });

  it("treats missing lists as empty", () => {
    const r = parseChapterResult({ flashcards: [card()] }, range);
    assert.equal(r.ok && r.value.questions.length, 0);
  });
});
