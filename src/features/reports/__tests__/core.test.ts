import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseReportForm, reporterLabel, reportRpcMessage } from "../core";

const form = (values: Record<string, string>) => ({ get: (name: string) => values[name] ?? null });
const LECTURE = "11111111-1111-4111-8111-111111111111";

describe("parseReportForm", () => {
  it("accepts a timetable report with a lecture", () => {
    const parsed = parseReportForm(form({ kind: "timetable", details: "Wrong hall for CVE201.", lectureId: LECTURE, pagePath: "/timetable" }));
    assert.deepEqual(parsed, { ok: true, value: { kind: "timetable", details: "Wrong hall for CVE201.", lectureId: LECTURE, pagePath: "/timetable" } });
  });
  it("rejects unknown kinds and short details", () => {
    assert.deepEqual(parseReportForm(form({ kind: "other", details: "Something long enough" })), { ok: false, error: "Choose what the problem is about." });
    assert.deepEqual(parseReportForm(form({ kind: "app", details: "short" })), { ok: false, error: "Describe the problem in at least 10 characters." });
  });
  it("drops a lecture on app reports and unsafe paths", () => {
    const parsed = parseReportForm(form({ kind: "app", details: "The page will not load.", lectureId: LECTURE, pagePath: "//evil.example" }));
    assert.ok(parsed.ok);
    if (parsed.ok) {
      assert.equal(parsed.value.lectureId, null);
      assert.equal(parsed.value.pagePath, null);
    }
  });
});

describe("reporterLabel", () => {
  it("hides the reporter from course representatives", () => {
    assert.equal(reporterLabel({ level_code: "200" }, "Ada Obi", false), "A level 200 student");
    assert.equal(reporterLabel({ level_code: null }, null, false), "A student");
  });
  it("shows the name to administrators", () => {
    assert.equal(reporterLabel({ level_code: "200" }, "Ada Obi", true), "Ada Obi");
  });
});

describe("reportRpcMessage", () => {
  it("passes known messages and hides the rest", () => {
    assert.equal(reportRpcMessage({ message: "This report is already closed." }, "fallback"), "This report is already closed.");
    assert.equal(reportRpcMessage({ message: "permission denied for table problem_reports" }, "fallback"), "fallback");
  });
});
