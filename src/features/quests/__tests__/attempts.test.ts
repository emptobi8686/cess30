import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { byDeadline, dueLabel, latestAttemptByQuest, questNextStep } from "@/features/quests/attempts";

describe("quest attempts", () => {
  test("keeps the newest non-cancelled attempt per quest", () => {
    const rows = [
      { id: "new", quest_id: "q1", status: "pending", created_at: "2026-12-03T10:00:00Z" },
      { id: "cancelled", quest_id: "q1", status: "cancelled", created_at: "2026-12-04T10:00:00Z" },
      { id: "old", quest_id: "q1", status: "rejected", created_at: "2026-12-01T10:00:00Z" },
      { id: "other", quest_id: "q2", status: "approved", created_at: "2026-12-02T10:00:00Z" },
    ];
    const latest = latestAttemptByQuest(rows);
    assert.equal(latest.get("q1")?.id, "new");
    assert.equal(latest.get("q2")?.id, "other");
    assert.equal(latestAttemptByQuest([rows[1]]).size, 0);
  });

  test("next step follows the latest attempt and whether the quest is open", () => {
    assert.equal(questNextStep(undefined, true), "submit");
    assert.equal(questNextStep({ status: "rejected" }, true), "resubmit");
    assert.equal(questNextStep({ status: "rejected" }, false), "closed");
    assert.equal(questNextStep({ status: "pending" }, false), "waiting");
    assert.equal(questNextStep({ status: "approved" }, false), "done");
    assert.equal(questNextStep(undefined, false), "closed");
  });
});

describe("quest due labels", () => {
  const now = new Date("2026-12-05T12:00:00Z");
  const at = (hours: number) => new Date(now.getTime() + hours * 3_600_000).toISOString();

  test("relative labels and urgency", () => {
    assert.equal(dueLabel(null, now), null);
    assert.equal(dueLabel("not a date", now), null);
    assert.deepEqual(dueLabel(at(-1), now), { text: "Closed", tone: "overdue" });
    assert.deepEqual(dueLabel(at(0.5), now), { text: "Due within the hour", tone: "soon" });
    assert.deepEqual(dueLabel(at(1), now), { text: "Due in 1 hour", tone: "soon" });
    assert.deepEqual(dueLabel(at(30), now), { text: "Due in 1 day", tone: "soon" });
    assert.deepEqual(dueLabel(at(24 * 5), now), { text: "Due in 5 days", tone: "later" });
  });

  test("sorts by nearest deadline, then newest without one", () => {
    const q = (id: string, due: string | null, created: string) => ({ id, due_date: due, created_at: created });
    const sorted = [
      q("none-old", null, "2026-11-01"),
      q("late", "2026-12-20", "2026-11-01"),
      q("none-new", null, "2026-12-01"),
      q("soon", "2026-12-06", "2026-11-01"),
    ].sort(byDeadline);
    assert.deepEqual(sorted.map((x) => x.id), ["soon", "late", "none-new", "none-old"]);
  });
});
