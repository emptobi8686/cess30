import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { confirmsResetAll, parseXpReason, RESET_ALL_PHRASE, summariseXp, type XpEntry } from "../xp";

const entry = (over: Partial<XpEntry>): XpEntry => ({
  id: "e", user_id: "u1", quest_id: null, xp_amount: 10, reason: "Quest", created_at: "2026-12-01T10:00:00Z",
  voided_at: null, void_reason: null, void_batch: null, ...over,
});

describe("parseXpReason", () => {
  it("needs 3 to 300 characters and trims", () => {
    assert.deepEqual(parseXpReason("  New season "), { ok: true, value: "New season" });
    assert.equal(parseXpReason("ab").ok, false);
    assert.equal(parseXpReason("x".repeat(301)).ok, false);
    assert.equal(parseXpReason(null).ok, false);
  });
});

describe("confirmsResetAll", () => {
  it("accepts only the exact phrase, ignoring case and outer spaces", () => {
    assert.equal(RESET_ALL_PHRASE, "RESET ALL XP");
    assert.equal(confirmsResetAll(" reset all xp "), true);
    assert.equal(confirmsResetAll("reset all"), false);
    assert.equal(confirmsResetAll(null), false);
  });
});

describe("summariseXp", () => {
  it("totals only XP that counts, per student, highest first", () => {
    const { students } = summariseXp([
      entry({ id: "a", user_id: "u1", xp_amount: 50 }),
      entry({ id: "b", user_id: "u1", xp_amount: 30, voided_at: "2026-12-02T00:00:00Z", void_reason: "Mistake", void_batch: "b1" }),
      entry({ id: "c", user_id: "u2", xp_amount: 80 }),
    ]);
    assert.deepEqual(students.map((s) => [s.user_id, s.total, s.entries.length]), [["u2", 80, 1], ["u1", 50, 1]]);
  });

  it("groups removals by batch, newest first, with their XP and student count", () => {
    const { removals } = summariseXp([
      entry({ id: "a", user_id: "u1", xp_amount: 50, voided_at: "2026-12-03T00:00:00Z", void_reason: "New season", void_batch: "b2" }),
      entry({ id: "b", user_id: "u2", xp_amount: 20, voided_at: "2026-12-03T00:00:00Z", void_reason: "New season", void_batch: "b2" }),
      entry({ id: "c", user_id: "u1", xp_amount: 5, voided_at: "2026-12-01T00:00:00Z", void_reason: "Mistake", void_batch: "b1" }),
    ]);
    assert.deepEqual(removals.map((r) => [r.batch, r.reason, r.entries, r.xp, r.students]), [["b2", "New season", 2, 70, 2], ["b1", "Mistake", 1, 5, 1]]);
  });
});
