import assert from "node:assert/strict";
import { test } from "node:test";
import { visibleAdminNav, workspaceHref } from "../admin-nav";

const ADMIN = { isAdmin: true, isStaff: true, canEditCalendar: true };
const REP = { isAdmin: false, isStaff: true, canEditCalendar: false };
const EDITOR = { isAdmin: false, isStaff: false, canEditCalendar: true };

test("course representatives do not see verification, staff management or the calendar", () => {
  const labels = visibleAdminNav(REP).map((item) => item.label);
  assert.ok(!labels.includes("Verifications"));
  assert.ok(!labels.includes("Staff"));
  assert.ok(!labels.includes("Calendar"));
  assert.ok(labels.includes("Timetable") && labels.includes("Academic"));
});

test("a calendar editor who is not a course rep sees only the calendar", () => {
  assert.deepEqual(visibleAdminNav(EDITOR).map((item) => item.label), ["Calendar"]);
});

test("a course rep who also edits the calendar sees both", () => {
  const labels = visibleAdminNav({ ...REP, canEditCalendar: true }).map((item) => item.label);
  assert.ok(labels.includes("Calendar") && labels.includes("Timetable"));
  assert.ok(!labels.includes("Staff"));
});

test("admins see everything", () => {
  assert.equal(visibleAdminNav(ADMIN, { tutorials: true }).length, 11);
});

test("Library is retired from the admin menu (decision 0005)", () => {
  assert.ok(!visibleAdminNav(ADMIN, { tutorials: true }).some((item) => (item.label as string) === "Library"));
});

test("a tutor sees only Tutorials", () => {
  const TUTOR = { isAdmin: false, isStaff: false, canEditCalendar: false, isTutor: true };
  assert.deepEqual(visibleAdminNav(TUTOR, { tutorials: true }).map((item) => item.label), ["Tutorials"]);
  assert.deepEqual(visibleAdminNav(TUTOR, { tutorials: false }), []);
});

test("course reps still see Tutorials", () => {
  assert.ok(visibleAdminNav(REP, { tutorials: true }).some((item) => item.label === "Tutorials"));
});

test("the Workspace menu leads somewhere each role can open", () => {
  assert.equal(workspaceHref([{ capability: "department_admin" }]), "/admin");
  assert.equal(workspaceHref([{ capability: "level_coordinator" }, { capability: "tutor" }]), "/admin");
  assert.equal(workspaceHref([{ capability: "calendar_editor" }]), "/admin/academic/calendar");
  assert.equal(workspaceHref([{ capability: "tutor" }]), "/admin/tutorials");
  assert.equal(workspaceHref([{ capability: "tutorial_reviewer" }]), "/admin/tutorials?tab=review");
  assert.equal(workspaceHref([]), null);
});

test("course reps see the student reports queue; tutors do not", () => {
  assert.ok(visibleAdminNav(REP, { tutorials: true }).some((item) => item.label === "Reports"));
  const TUTOR = { isAdmin: false, isStaff: false, canEditCalendar: false, isTutor: true };
  assert.ok(!visibleAdminNav(TUTOR, { tutorials: true }).some((item) => item.label === "Reports"));
});

test("a rep who is also a calendar editor and tutor sees one merged menu", () => {
  const labels = visibleAdminNav({ ...REP, canEditCalendar: true, isTutor: true }, { tutorials: true }).map((item) => item.label);
  for (const label of ["Overview", "Calendar", "Tutorials", "Reports"] as const) assert.ok(labels.includes(label), label);
  assert.ok(!labels.includes("Staff") && !labels.includes("Verifications"));
});
