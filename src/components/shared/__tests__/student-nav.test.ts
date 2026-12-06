import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  STUDENT_SECTIONS,
  sectionForPage,
  sectionTabs,
  studentPageForPath,
} from "@/components/shared/student-nav";

describe("student navigation", () => {
  test("five destinations, in the order students see them", () => {
    assert.deepEqual(
      STUDENT_SECTIONS.map((s) => s.label),
      ["Home", "Timetable", "Learn", "Progress", "Updates"]
    );
    assert.equal(STUDENT_SECTIONS.find((s) => s.label === "Learn")?.href, "/tutorials");
  });

  test("every existing page belongs to one section", () => {
    assert.equal(sectionForPage("Overview"), "Home");
    assert.equal(sectionForPage("Timetable"), "Timetable");
    assert.equal(sectionForPage("My courses"), "Timetable");
    assert.equal(sectionForPage("Tutorials"), "Learn");
    assert.equal(sectionForPage("Quests"), "Progress");
    assert.equal(sectionForPage("Study Planner"), "Progress");
    assert.equal(sectionForPage("Leaderboard"), "Progress");
    assert.equal(sectionForPage("Notifications"), "Updates");
    assert.equal(sectionForPage("Announcements"), "Updates");
  });

  test("account pages and retired Library belong to no section", () => {
    assert.equal(sectionForPage("Settings"), null);
    assert.equal(sectionForPage("Profile"), null);
    assert.equal(sectionForPage("Library"), null);
  });

  test("Timetable, Progress and Updates have tabs; Home and Learn do not", () => {
    assert.deepEqual(sectionTabs("Timetable").map((t) => t.label), ["Schedule", "My courses", "Calendar"]);
    assert.deepEqual(sectionTabs("Progress").map((t) => t.label), ["My activity", "Study plan", "Leaderboard"]);
    assert.deepEqual(sectionTabs("Updates").map((t) => t.label), ["All updates", "Announcements"]);
    assert.deepEqual(sectionTabs("Home"), []);
    assert.deepEqual(sectionTabs("Learn"), []);
  });

  test("paths resolve to their page, for loading screens", () => {
    assert.equal(studentPageForPath("/dashboard"), "Overview");
    assert.equal(studentPageForPath("/quests"), "Quests");
    assert.equal(studentPageForPath("/timetable"), "Timetable");
    assert.equal(studentPageForPath("/timetable/courses"), "My courses");
    assert.equal(studentPageForPath("/timetable/calendar"), "Academic calendar");
    assert.equal(studentPageForPath("/tutorials/abc"), "Tutorials");
    assert.equal(studentPageForPath("/settings/profile"), "Settings");
    assert.equal(studentPageForPath("/library"), "");
  });
});
