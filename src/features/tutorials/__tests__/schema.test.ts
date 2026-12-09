import assert from "node:assert/strict";
import { describe, it, test } from "node:test";
import { materialSchema, tutorialSchema } from "../schema";

const base = {
  title: "Shear force diagrams",
  description: "Worked example.",
  topic: "Beams",
  learning_objectives: "Draw an SFD\nFind maximum shear",
  video_url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  duration_minutes: "",
  course_id: "",
  level_code: "200",
};

test("a YouTube tutorial parses and keeps one objective per line", () => {
  const r = tutorialSchema.safeParse(base);
  assert.equal(r.success, true);
  assert.deepEqual(r.success && r.data.learning_objectives, ["Draw an SFD", "Find maximum shear"]);
  assert.deepEqual(r.success && r.data.video, { provider: "youtube", id: "dQw4w9WgXcQ" });
});

test("at most 8 learning objectives, each 5-200 characters", () => {
  const nine = Array.from({ length: 9 }, (_, i) => `Objective number ${i}`).join("\n");
  assert.equal(tutorialSchema.safeParse({ ...base, learning_objectives: nine }).success, false);
  assert.equal(tutorialSchema.safeParse({ ...base, learning_objectives: "abc" }).success, false);
});

test("non-allow-listed or look-alike URLs are rejected", () => {
  assert.equal(tutorialSchema.safeParse({ ...base, video_url: "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ" }).success, false);
  assert.equal(tutorialSchema.safeParse({ ...base, video_url: "https://example.org/video" }).success, false);
});

test("duration is entered in minutes and stored in seconds", () => {
  const r = tutorialSchema.safeParse({ ...base, duration_minutes: "12" });
  assert.equal(r.success && r.data.duration_seconds, 720);
});

describe("materialSchema", () => {
  const material = { title: "Beam notes", topic: "Beams", level_code: "200" };
  it("needs a kind for PDFs and drops it for videos", () => {
    assert.equal(materialSchema.safeParse({ ...material, content_type: "pdf" }).success, false);
    const pdf = materialSchema.parse({ ...material, content_type: "pdf", material_kind: "lecture_notes", allow_download: "on" });
    assert.equal(pdf.material_kind, "lecture_notes");
    assert.equal(pdf.allow_download, true);
    assert.deepEqual(pdf.learning_objectives, []);
    const video = materialSchema.parse({ ...material, content_type: "video_file", material_kind: "lecture_notes" });
    assert.equal(video.material_kind, null);
    assert.equal(video.allow_download, false);
  });
  it("needs a kind for image sets too", () => {
    assert.equal(materialSchema.safeParse({ ...material, content_type: "images" }).success, false);
    const set = materialSchema.parse({ ...material, content_type: "images", material_kind: "past_questions", allow_download: "on" });
    assert.equal(set.material_kind, "past_questions");
    assert.equal(set.allow_download, true);
  });
  it("reads the AI settings only for PDFs whose form showed them", () => {
    const pdf = { ...material, content_type: "pdf", material_kind: "lecture_notes" };
    assert.equal(materialSchema.parse(pdf).ai, null);
    assert.deepEqual(materialSchema.parse({ ...pdf, ai_fields: "1", ai_enabled: "on" }).ai, { enabled: true, sourceOnly: false });
    assert.deepEqual(materialSchema.parse({ ...pdf, ai_fields: "1", ai_source_only: "on" }).ai, { enabled: false, sourceOnly: true });
    assert.equal(materialSchema.parse({ ...material, content_type: "images", material_kind: "other", ai_fields: "1", ai_enabled: "on" }).ai, null);
  });
  it("refuses links and unknown kinds", () => {
    assert.equal(materialSchema.safeParse({ ...material, content_type: "video_link" }).success, false);
    assert.equal(materialSchema.safeParse({ ...material, content_type: "pdf", material_kind: "memes" }).success, false);
  });
});
