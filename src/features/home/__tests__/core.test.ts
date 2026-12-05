import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { needsAttention, visitWindow, whatChanged } from "@/features/home/core";

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const now = new Date("2026-12-05T12:00:00Z");
const t = now.getTime();

describe("visit window", () => {
  test("first visit: nothing to compare with", () => {
    assert.deepEqual(visitWindow(undefined, now), { since: null, next: `v1::${t}` });
    assert.deepEqual(visitWindow("garbage", now), { since: null, next: `v1::${t}` });
  });

  test("a new visit counts from the previous one", () => {
    const cur = t - 2 * DAY;
    const w = visitWindow(`v1::${cur}`, now);
    assert.equal(w.since, new Date(cur).toISOString());
    assert.equal(w.next, `v1:${cur}:${t}`);
  });

  test("refreshing within the same visit keeps the same window", () => {
    const prev = t - DAY;
    const cur = t - 10 * MIN;
    const w = visitWindow(`v1:${prev}:${cur}`, now);
    assert.equal(w.since, new Date(prev).toISOString());
    assert.equal(w.next, `v1:${prev}:${cur}`);
    assert.equal(visitWindow(`v1::${cur}`, now).since, null);
  });

  test("looks back at most 14 days and ignores clocks in the future", () => {
    assert.equal(visitWindow(`v1::${t - 60 * DAY}`, now).since, new Date(t - 14 * DAY).toISOString());
    assert.equal(visitWindow(`v1::${t + DAY}`, now).since, null);
  });
});

describe("needs attention", () => {
  const iso = (ms: number) => new Date(ms).toISOString();
  const quests = [
    { id: "late", title: "Bridge model", due_date: iso(t + 5 * DAY) },
    { id: "soon", title: "Survey log", due_date: iso(t + 6 * 3_600_000) },
    { id: "far", title: "Essay", due_date: iso(t + 20 * DAY) },
    { id: "closed", title: "Old", due_date: iso(t - DAY) },
    { id: "nodue", title: "Open ended", due_date: null },
    { id: "rejected", title: "Concrete test", due_date: null },
    { id: "pending", title: "Site visit", due_date: iso(t + DAY) },
  ];
  const latest = new Map([
    ["rejected", { status: "rejected" }],
    ["pending", { status: "pending" }],
  ]);

  test("lists quests due within a week, resubmissions and overdue study, nearest first", () => {
    const items = needsAttention({ quests, latestByQuest: latest, overdueStudySessions: 2, now });
    assert.deepEqual(items.map((i) => i.key), ["quest-soon", "quest-late", "quest-rejected", "study-overdue"]);
    assert.equal(items[0].tone, "soon");
    assert.equal(items[2].title, "Resubmit: Concrete test");
    assert.equal(items[3].title, "2 study sessions overdue");
  });

  test("is empty when nothing is due", () => {
    assert.deepEqual(needsAttention({ quests: [], latestByQuest: new Map(), overdueStudySessions: 0, now }), []);
  });
});

describe("what changed", () => {
  test("merges sources newest first and labels lecture changes", () => {
    const since = "2026-12-03T00:00:00Z";
    const items = whatChanged({
      since,
      announcements: [{ id: "a1", title: "Exam venue", published_at: "2026-12-04T09:00:00Z" }],
      quests: [{ id: "q1", title: "Bridge model", created_at: "2026-12-03T09:00:00Z" }],
      lectures: [
        { id: "l1", lecture_date: "2026-12-08", is_cancelled: true, created_at: "2026-11-01T00:00:00Z", updated_at: "2026-12-05T08:00:00Z", courses: { course_code: "CVE201" } },
        { id: "l2", lecture_date: "2026-12-09", is_cancelled: false, created_at: "2026-12-04T10:00:00Z", updated_at: "2026-12-04T10:00:00Z", courses: { course_code: "CVE203" } },
        { id: "l3", lecture_date: "2026-12-10", is_cancelled: false, created_at: "2026-11-01T00:00:00Z", updated_at: "2026-12-03T10:00:00Z", courses: null },
      ],
      tutorials: [{ id: "t1", title: "Moments", published_at: "2026-12-03T12:00:00Z" }],
    });
    assert.deepEqual(items.map((i) => i.label), [
      "Lecture cancelled", "New lecture", "Announcement", "New tutorial", "Lecture changed", "New quest",
    ]);
    assert.equal(items[0].title, "CVE201 on 2026-12-08");
    assert.equal(items[4].title, "Lecture on 2026-12-10");
  });
});
