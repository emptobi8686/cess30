import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseAnswers } from "../answers";

const Q1 = "11111111-1111-4111-8111-111111111111";
const Q2 = "22222222-2222-4222-8222-222222222222";

describe("parseAnswers", () => {
  it("keeps whole-number choices 0 to 5 for question ids", () => {
    assert.deepEqual(parseAnswers({ [Q1]: 0, [Q2]: 5 }), { ok: true, value: { [Q1]: 0, [Q2]: 5 } });
  });

  it("drops keys that are not question ids and choices out of range", () => {
    assert.deepEqual(parseAnswers({ [Q1]: 6, [Q2]: 1.5, other: 1, ["x".repeat(40)]: 2 }), { ok: true, value: {} });
    assert.deepEqual(parseAnswers({ [Q1]: "2", [Q2]: -1 }), { ok: true, value: {} });
  });

  it("refuses anything that is not a plain object", () => {
    for (const bad of [null, [], "x", 3, undefined]) assert.equal(parseAnswers(bad).ok, false);
  });

  it("refuses more than 20 answers", () => {
    const many = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`${String(i).padStart(8, "0")}-1111-4111-8111-111111111111`, 0]));
    assert.equal(parseAnswers(many).ok, false);
  });
});
