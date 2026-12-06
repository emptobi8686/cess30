import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { mergeUpdates, parseUpdateFilter } from "@/features/notifications/updates";

const n = (id: string, type: string, read: boolean, at: string, source?: { type: string; id: string }) => ({
  id,
  title: `N ${id}`,
  message: "msg",
  notification_type: type as "announcement",
  source_type: (source?.type ?? "system") as "announcement",
  source_id: source?.id ?? null,
  action_url: `/x/${id}`,
  is_read: read,
  created_at: at,
});
const a = (id: string, at: string) => ({ id, title: `A ${id}`, content: "body", published_at: at });

const notifications = [
  n("1", "lecture_reminder", false, "2026-12-05T08:00:00Z"),
  n("2", "announcement", true, "2026-12-04T08:00:00Z", { type: "announcement", id: "a1" }),
  n("3", "system", false, "2026-12-03T08:00:00Z"),
  n("4", "study_reminder", true, "2026-12-01T08:00:00Z"),
];
const announcements = [a("a1", "2026-12-04T07:59:00Z"), a("a2", "2026-12-02T08:00:00Z")];
const safeHref = (url: string | null) => url ?? "/";

describe("updates feed", () => {
  test("unread first, then everything else newest first; notified announcements appear once", () => {
    const { unread, earlier } = mergeUpdates({ notifications, announcements, filter: "all", safeHref });
    assert.deepEqual(unread.map((i) => i.key), ["n-1", "n-3"]);
    assert.deepEqual(earlier.map((i) => i.key), ["n-2", "a-a2", "n-4"]);
    assert.equal(earlier[1].notificationId, null);
    assert.equal(earlier[1].href, "/announcements");
  });

  test("filters", () => {
    const keys = (filter: Parameters<typeof mergeUpdates>[0]["filter"]) => {
      const r = mergeUpdates({ notifications, announcements, filter, safeHref });
      return [...r.unread, ...r.earlier].map((i) => i.key);
    };
    assert.deepEqual(keys("unread"), ["n-1", "n-3"]);
    assert.deepEqual(keys("announcements"), ["n-2", "a-a2"]);
    assert.deepEqual(keys("reminders"), ["n-1", "n-4"]);
  });

  test("quest deadlines count as reminders; quest decisions and lecture changes do not", () => {
    const rows = [
      n("q1", "quest_deadline", false, "2026-12-05T09:00:00Z"),
      n("q2", "quest_decision", false, "2026-12-05T10:00:00Z"),
      n("l1", "lecture_change", false, "2026-12-05T11:00:00Z"),
    ];
    const r = mergeUpdates({ notifications: rows, announcements: [], filter: "reminders", safeHref });
    assert.deepEqual(r.unread.map((i) => i.key), ["n-q1"]);
    const all = mergeUpdates({ notifications: rows, announcements: [], filter: "all", safeHref });
    assert.deepEqual(all.unread.map((i) => i.category), ["Timetable change", "Quest review", "Quest due"]);
  });

  test("unknown filters fall back to all", () => {
    assert.equal(parseUpdateFilter("read"), "all");
    assert.equal(parseUpdateFilter(["unread"]), "unread");
    assert.equal(parseUpdateFilter(undefined), "all");
  });
});
