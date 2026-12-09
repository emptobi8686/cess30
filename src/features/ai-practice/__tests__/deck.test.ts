import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isDone, mark, move, reviewMissed, shuffled, startDeck } from "../deck";

describe("flashcard deck", () => {
  it("starts on the first card with nothing marked", () => {
    const d = startDeck(["a", "b", "c"]);
    assert.deepEqual(d, { cards: ["a", "b", "c"], index: 0, known: [], again: [] });
    assert.equal(isDone(d), false);
  });

  it("marking moves to the next card and remembers the answer", () => {
    let d = startDeck(["a", "b", "c"]);
    d = mark(d, "known");
    d = mark(d, "again");
    assert.equal(d.index, 2);
    assert.deepEqual(d.known, ["a"]);
    assert.deepEqual(d.again, ["b"]);
  });

  it("marking the same card twice keeps only the last answer", () => {
    let d = startDeck(["a", "b"]);
    d = mark(d, "again");
    d = move(d, -1);
    d = mark(d, "known");
    assert.deepEqual(d.known, ["a"]);
    assert.deepEqual(d.again, []);
  });

  it("is done after the last card, and reviewing starts a deck of the missed ones", () => {
    let d = startDeck(["a", "b", "c"]);
    d = mark(mark(mark(d, "known"), "again"), "again");
    assert.equal(isDone(d), true);
    assert.deepEqual(reviewMissed(d), startDeck(["b", "c"]));
  });

  it("moving stays inside the deck", () => {
    const d = startDeck(["a", "b"]);
    assert.equal(move(d, -1).index, 0);
    assert.equal(move(move(move(d, 1), 1), 1).index, 1);
  });

  it("shuffles every card exactly once", () => {
    const order = shuffled(["a", "b", "c", "d"], () => 0);
    assert.deepEqual([...order].sort(), ["a", "b", "c", "d"]);
    assert.notDeepEqual(order, ["a", "b", "c", "d"]);
  });
});
