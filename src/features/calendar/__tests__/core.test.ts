import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  calendarRpcMessage,
  changedNote,
  comingUp,
  coversDay,
  describeHistory,
  eventDays,
  formatEventWhen,
  groupByMonth,
  isMonth,
  monthGrid,
  parseAudienceChoices,
  parseEventForm,
  shiftMonth,
  type CalendarEvent,
} from "../core";

function event(partial: Partial<CalendarEvent>): CalendarEvent {
  return {
    id: "e1",
    kind: "exam",
    title: "Exams",
    description: null,
    location: null,
    starts_at: "2026-01-04T23:00:00.000Z", // 5 Jan 00:00 Lagos
    ends_at: null,
    all_day: true,
    status: "published",
    version: 1,
    changed_at: null,
    ...partial,
  };
}

function form(fields: Record<string, string | string[]>) {
  return {
    get: (name: string) => {
      const v = fields[name];
      return v === undefined ? null : Array.isArray(v) ? v[0] : v;
    },
    getAll: (name: string) => {
      const v = fields[name];
      return v === undefined ? [] : Array.isArray(v) ? v : [v];
    },
  };
}

describe("event days in Lagos", () => {
  test("an all-day event stored as Lagos midnight covers that Lagos day", () => {
    assert.deepEqual(eventDays(event({})), { first: "2026-01-05", last: "2026-01-05" });
  });

  test("a multi-day event covers each day through its last", () => {
    const e = event({ ends_at: "2026-01-08T23:00:00.000Z" });
    assert.deepEqual(eventDays(e), { first: "2026-01-05", last: "2026-01-09" });
    assert.ok(coversDay(e, "2026-01-07"));
    assert.ok(!coversDay(e, "2026-01-10"));
  });

  test("formats all-day, ranged and timed events", () => {
    assert.match(formatEventWhen(event({})), /5 Jan/);
    assert.match(formatEventWhen(event({ ends_at: "2026-01-08T23:00:00.000Z" })), /5 Jan.*–.*9 Jan/);
    const timed = event({ all_day: false, starts_at: "2026-01-05T08:00:00.000Z", ends_at: "2026-01-05T10:00:00.000Z" });
    assert.match(formatEventWhen(timed), /09:00–11:00/);
  });
});

describe("changed note", () => {
  test("only shows once an event changed after publishing", () => {
    assert.equal(changedNote(event({})), null);
    assert.equal(changedNote(event({ version: 2, changed_at: null })), null);
    assert.match(changedNote(event({ version: 2, changed_at: "2026-02-03T10:00:00Z" })) ?? "", /^Changed on 3 Feb/);
  });
});

describe("coming up", () => {
  const events = [
    event({ id: "past", starts_at: "2025-12-20T23:00:00Z" }),
    event({ id: "later", starts_at: "2026-01-20T23:00:00Z" }),
    event({ id: "soon", starts_at: "2026-01-06T23:00:00Z" }),
    event({ id: "ongoing", starts_at: "2025-12-31T23:00:00Z", ends_at: "2026-01-09T23:00:00Z" }),
    event({ id: "cancelled", starts_at: "2026-01-07T23:00:00Z", status: "cancelled" }),
    event({ id: "draft", starts_at: "2026-01-07T23:00:00Z", status: "draft" }),
    event({ id: "edge", starts_at: "2026-01-17T23:00:00Z" }),
  ];
  test("keeps published and cancelled events in the next 14 days, soonest first", () => {
    assert.deepEqual(comingUp(events, "2026-01-05").map((e) => e.id), ["ongoing", "soon", "cancelled", "edge"]);
  });
});

describe("months", () => {
  test("grid starts on Monday and covers the whole month", () => {
    const grid = monthGrid("2026-02"); // 1 Feb 2026 is a Sunday
    assert.equal(grid[0][0].date, "2026-01-26");
    assert.equal(grid[0][6].date, "2026-02-01");
    assert.ok(grid.every((week) => week.length === 7));
    assert.equal(grid.at(-1)?.at(-1)?.date, "2026-03-01");
    assert.ok(!grid[0][0].inMonth && grid[0][6].inMonth);
  });

  test("shifts across years and validates", () => {
    assert.equal(shiftMonth("2026-01", -1), "2025-12");
    assert.equal(shiftMonth("2025-12", 1), "2026-01");
    assert.ok(isMonth("2026-09"));
    assert.ok(!isMonth("2026-13") && !isMonth("x") && !isMonth(null));
  });

  test("groups events by the month they start", () => {
    const groups = groupByMonth([
      event({ id: "b", starts_at: "2026-02-01T10:00:00Z" }),
      event({ id: "a", starts_at: "2026-01-10T10:00:00Z" }),
      event({ id: "c", starts_at: "2026-02-05T10:00:00Z" }),
    ]);
    assert.deepEqual(groups.map((g) => [g.month, g.events.map((e) => e.id)]), [["2026-01", ["a"]], ["2026-02", ["b", "c"]]]);
  });
});

describe("form parsing", () => {
  test("department wins over levels; unknown levels are dropped", () => {
    assert.deepEqual(parseAudienceChoices(["level:200", "department"]), [{ audience_kind: "department" }]);
    assert.deepEqual(parseAudienceChoices(["level:300", "level:200", "level:999", "level:200"]), [
      { audience_kind: "level", level_code: "200" },
      { audience_kind: "level", level_code: "300" },
    ]);
  });

  test("an all-day event becomes Lagos midnights", () => {
    const parsed = parseEventForm(form({ kind: "exam", title: "Exams", startDate: "2026-01-05", endDate: "2026-01-09", audience: "department" }));
    assert.ok(parsed.ok);
    if (!parsed.ok) return;
    assert.equal(parsed.value.startsAt, "2026-01-04T23:00:00.000Z");
    assert.equal(parsed.value.endsAt, "2026-01-08T23:00:00.000Z");
    assert.equal(parsed.value.allDay, true);
  });

  test("a single-day event has no end", () => {
    const parsed = parseEventForm(form({ kind: "holiday", title: "Holiday", startDate: "2026-01-05", endDate: "2026-01-05", audience: "level:200" }));
    assert.ok(parsed.ok && parsed.value.endsAt === null);
  });

  test("a timed event reads Lagos wall-clock times", () => {
    const parsed = parseEventForm(form({ kind: "department_event", title: "Seminar", allDay: "false", startsAt: "2026-01-05T09:00", endsAt: "2026-01-05T11:00", audience: "department" }));
    assert.ok(parsed.ok && parsed.value.startsAt === "2026-01-05T08:00:00.000Z" && parsed.value.endsAt === "2026-01-05T10:00:00.000Z");
  });

  test("refuses missing or inconsistent input", () => {
    const base = { kind: "exam", title: "Exams", startDate: "2026-01-05", audience: "department" };
    assert.deepEqual(parseEventForm(form({ ...base, kind: "party" })), { ok: false, error: "Choose what kind of event this is." });
    assert.deepEqual(parseEventForm(form({ ...base, title: "x" })), { ok: false, error: "Give the event a title (3 to 160 characters)." });
    assert.deepEqual(parseEventForm(form({ ...base, endDate: "2026-01-01" })), { ok: false, error: "The last day cannot be before the first day." });
    assert.deepEqual(parseEventForm(form({ ...base, audience: [] })), { ok: false, error: "Choose who the event is for." });
    assert.deepEqual(parseEventForm(form({ ...base, startDate: "" })), { ok: false, error: "Choose the first day." });
    assert.deepEqual(
      parseEventForm(form({ ...base, allDay: "false", startsAt: "2026-01-05T11:00", endsAt: "2026-01-05T09:00" })),
      { ok: false, error: "The event cannot end before it starts." }
    );
  });
});

describe("messages and history", () => {
  test("shows known database messages and hides others", () => {
    assert.equal(calendarRpcMessage({ message: "Give a reason for cancelling or restoring an event." }, "x"), "Give a reason for cancelling or restoring an event.");
    assert.equal(calendarRpcMessage({ message: "An event cannot move from draft to cancelled." }, "x"), "That change is not allowed for this event.");
    assert.equal(calendarRpcMessage({ message: "relation secret_table does not exist" }, "fallback"), "fallback");
    assert.equal(
      calendarRpcMessage({ code: "23514", message: "Semester dates must fall within the academic session (2025-09-01 to 2026-08-31)." }, "x"),
      "Semester dates must fall within the academic session (2025-09-01 to 2026-08-31)."
    );
  });

  test("summarises history rows", () => {
    assert.equal(describeHistory({ action: "created", new_values: {} }), "Created");
    assert.equal(describeHistory({ action: "updated", new_values: { status: "cancelled", version: 2, changed_at: "x" } }), "Cancelled");
    assert.equal(describeHistory({ action: "updated", new_values: { starts_at: "x", location: "y", version: 2 } }), "Changed start, place");
  });
});
