import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildLearnSections, learnHref, parseLearnFilters, relatedTutorials, type LearnTutorial } from "../learn";

function pick<T extends object>(value: T, expected: Partial<T>): Partial<T> {
  return Object.fromEntries(Object.keys(expected).map((k) => [k, value[k as keyof T]])) as Partial<T>;
}

const LEVELS = ["100", "200", "300", "400", "500"] as const;
const C1 = "11111111-1111-4111-8111-111111111111";
const C2 = "22222222-2222-4222-8222-222222222222";

function t(id: string, over: Partial<LearnTutorial> = {}): LearnTutorial {
  return { id, title: id, topic: "Beams", course_id: null, level_code: "200", source_type: "youtube", duration_seconds: 600, published_at: "2026-11-01T00:00:00Z", ...over };
}

describe("parseLearnFilters", () => {
  it("reads the feed type chip without treating it as a search", () => {
    const f = parseLearnFilters({ type: "notes" }, LEVELS, null);
    assert.equal(f.type, "notes");
    assert.equal(f.active, false);
    assert.equal(parseLearnFilters({ type: "x" }, LEVELS, null).type, "all");
    assert.equal(learnHref({ type: "all", topic: "Beams" }), "/tutorials?topic=Beams");
    assert.equal(learnHref({ type: "pdfs" }), "/tutorials?type=pdfs");
  });
  it("defaults to the student's level and no filters", () => {
    assert.deepEqual(parseLearnFilters({}, LEVELS, "200"), { q: "", level: "200", courseId: null, topic: null, source: null, type: "all", active: false });
  });
  it("accepts known values and ignores unknown ones", () => {
    const f = parseLearnFilters({ q: " shear ", level: "300", course: C1, topic: "Beams", source: "youtube" }, LEVELS, "200");
    assert.deepEqual(pick(f, { q: "shear", level: "300", courseId: C1, topic: "Beams", source: "youtube", active: true }), { q: "shear", level: "300", courseId: C1, topic: "Beams", source: "youtube", active: true });
    const bad = parseLearnFilters({ level: "999", course: "not-a-uuid", source: "ai_generated" }, LEVELS, "200");
    assert.deepEqual(pick(bad, { level: "200", courseId: null, source: null }), { level: "200", courseId: null, source: null });
  });
  it("level=all removes the level filter", () => {
    assert.deepEqual(pick(parseLearnFilters({ level: "all" }, LEVELS, "200"), { level: null, active: true }), { level: null, active: true });
  });
  it("never offers AI-generated as a source", () => {
    assert.equal(parseLearnFilters({ source: "ai_generated" }, LEVELS, null).source, null);
  });
});

describe("learnHref", () => {
  it("drops empty values", () => {
    assert.equal(learnHref({ topic: "Beams", course: null, q: "" }), "/tutorials?topic=Beams");
    assert.equal(learnHref({}), "/tutorials");
  });
});

describe("buildLearnSections", () => {
  const rows = [
    t("old", { published_at: "2026-01-01T00:00:00Z", course_id: C1 }),
    t("new", { published_at: "2026-11-20T00:00:00Z", course_id: C1, topic: "Trusses" }),
    t("mid", { published_at: "2026-06-01T00:00:00Z", course_id: C2 }),
    t("done", { published_at: "2026-10-01T00:00:00Z", course_id: C1 }),
  ];
  const sections = buildLearnSections(rows, {
    progress: new Map([["mid", { status: "in_progress" }], ["done", { status: "completed" }]]),
    myCourseIds: new Set([C1]),
    popularIds: ["mid", "missing", "old"],
  });

  it("continue learning holds only in-progress tutorials", () => {
    assert.deepEqual(sections.continueLearning.map((r) => r.id), ["mid"]);
  });
  it("for your courses skips started ones (in progress is under continue learning)", () => {
    const started = buildLearnSections([t("a", { course_id: C1 })], { progress: new Map([["a", { status: "in_progress" }]]), myCourseIds: new Set([C1]), popularIds: [] });
    assert.deepEqual(started.forYourCourses, []);
  });
  it("for your courses skips completed ones, newest first", () => {
    assert.deepEqual(sections.forYourCourses.map((r) => r.id), ["new", "old"]);
  });
  it("popular keeps database order and drops tutorials the student cannot see", () => {
    assert.deepEqual(sections.popular.map((r) => r.id), ["mid", "old"]);
  });
  it("recently added is newest first and limited", () => {
    const limited = buildLearnSections(rows, { progress: new Map(), myCourseIds: new Set(), popularIds: [], limit: 2 });
    assert.deepEqual(limited.recentlyAdded.map((r) => r.id), ["new", "done"]);
  });
  it("counts topics and courses", () => {
    assert.deepEqual(sections.topics, [{ topic: "Beams", count: 3 }, { topic: "Trusses", count: 1 }]);
    assert.deepEqual(sections.courseIds[0], { courseId: C1, count: 3 });
  });
});

describe("relatedTutorials", () => {
  it("prefers the same course, then topic, then level, and excludes itself", () => {
    const current = t("cur", { course_id: C1, topic: "Beams" });
    const related = relatedTutorials(current, [
      current,
      t("level-only", { topic: "Soils" }),
      t("topic", { course_id: C2, level_code: "300" }),
      t("course", { course_id: C1, topic: "Trusses", level_code: "300" }),
      t("unrelated", { topic: "Soils", level_code: "400" }),
    ]);
    assert.deepEqual(related.map((r) => r.id), ["course", "topic", "level-only"]);
  });
  it("returns at most four", () => {
    const current = t("cur");
    assert.equal(relatedTutorials(current, Array.from({ length: 9 }, (_, i) => t(`r${i}`))).length, 4);
  });
});
