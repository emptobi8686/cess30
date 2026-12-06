import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { enrolmentTypeLabel, toMyCourses, totalUnits } from "@/features/timetable/my-courses";

const course = (id: string, code: string, units: number | null = 3) => ({
  id,
  course_code: code,
  course_title: `${code} title`,
  credit_units: units,
});

describe("my courses", () => {
  test("one row per course, sorted by code, with its next lecture", () => {
    const list = toMyCourses(
      [
        { course: course("c3", "CVE210"), type: "core" },
        { course: course("c1", "CVE201"), type: "carryover" },
        { course: course("c1", "CVE201"), type: "core" },
        { course: null, type: "core" },
        { course: course("c2", "CVE21", null), type: null },
      ],
      [
        { course_id: "c1", lecture_date: "2026-12-07", start_time: "08:00", end_time: "10:00", venue: "LT1" },
        { course_id: "c1", lecture_date: "2026-12-09", start_time: "08:00", end_time: "10:00", venue: "LT1" },
        { course_id: "c9", lecture_date: "2026-12-07", start_time: "08:00", end_time: "10:00", venue: "LT9" },
      ]
    );
    assert.deepEqual(list.map((c) => c.code), ["CVE21", "CVE201", "CVE210"]);
    const cve201 = list.find((c) => c.code === "CVE201");
    assert.equal(cve201?.type, "carryover");
    assert.deepEqual(cve201?.next, { date: "2026-12-07", start: "08:00", end: "10:00", venue: "LT1" });
    assert.equal(list.find((c) => c.code === "CVE210")?.next, null);
    assert.equal(totalUnits(list), 6);
  });

  test("labels enrolment types", () => {
    assert.equal(enrolmentTypeLabel("carryover"), "Carry-over");
    assert.equal(enrolmentTypeLabel(null), null);
    assert.equal(enrolmentTypeLabel("unknown"), null);
  });
});
