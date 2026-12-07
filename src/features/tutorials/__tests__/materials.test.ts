import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  cardMeta, formatBytes, isNew, matchesFeedType, materialLabel, nextZoom, parseFeedType, resumeAt, resumePage, thumbnailFor,
} from "../materials";

const video = { content_type: "video_link" as const, material_kind: null };
const upload = { content_type: "video_file" as const, material_kind: null };
const notes = { content_type: "pdf" as const, material_kind: "lecture_notes" as const };
const pastQ = { content_type: "pdf" as const, material_kind: "past_questions" as const };

describe("feed type filter", () => {
  it("parses only known chips", () => {
    assert.equal(parseFeedType("notes"), "notes");
    assert.equal(parseFeedType("evil"), "all");
    assert.equal(parseFeedType(["videos"]), "all");
  });
  it("splits videos, lecture notes and other PDFs", () => {
    const all = [video, upload, notes, pastQ];
    assert.equal(all.filter((t) => matchesFeedType(t, "all")).length, 4);
    assert.deepEqual(all.filter((t) => matchesFeedType(t, "videos")), [video, upload]);
    assert.deepEqual(all.filter((t) => matchesFeedType(t, "notes")), [notes]);
    assert.deepEqual(all.filter((t) => matchesFeedType(t, "pdfs")), [pastQ]);
  });
  it("labels cards", () => {
    assert.equal(materialLabel(upload), "Video");
    assert.equal(materialLabel(notes), "Lecture notes");
    assert.equal(materialLabel(pastQ), "Past questions");
  });
});

describe("card facts", () => {
  it("marks materials from the last seven days as new", () => {
    const now = new Date("2026-12-07T12:00:00Z");
    assert.equal(isNew("2026-12-06T12:00:00Z", now), true);
    assert.equal(isNew("2026-11-30T11:00:00Z", now), false);
    assert.equal(isNew(null, now), false);
    assert.equal(isNew("2026-12-08T12:00:00Z", now), false, "a future date is not new");
  });
  it("only uses YouTube thumbnails for valid YouTube links", () => {
    assert.equal(thumbnailFor({ content_type: "video_link", provider: "youtube", provider_video_id: "dQw4w9WgXcQ" }), "https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg");
    assert.equal(thumbnailFor({ content_type: "video_link", provider: "vimeo", provider_video_id: "123456" }), null);
    assert.equal(thumbnailFor({ content_type: "video_file", provider: null, provider_video_id: null }), null);
  });
  it("formats sizes", () => {
    assert.equal(formatBytes(512), "512 B");
    assert.equal(formatBytes(2048), "2 KB");
    assert.equal(formatBytes(5 * 1024 * 1024), "5 MB");
    assert.equal(formatBytes(1.5 * 1024 * 1024), "1.5 MB");
    assert.equal(formatBytes(null), null);
  });
  it("shows only facts that exist", () => {
    assert.deepEqual(cardMeta({ ...notes, duration_seconds: null, page_count: 12, file_size_bytes: 2048 }), ["12 pages", "2 KB"]);
    assert.deepEqual(cardMeta({ ...notes, duration_seconds: null, page_count: null, file_size_bytes: null }), []);
    assert.deepEqual(cardMeta({ ...upload, duration_seconds: 125, page_count: null, file_size_bytes: 9e6 }), ["2 min"]);
  });
});

describe("resuming", () => {
  it("resumes videos unless barely started or nearly finished", () => {
    assert.equal(resumeAt(null, 600), 0);
    assert.equal(resumeAt(3, 600), 0);
    assert.equal(resumeAt(120.7, 600), 120);
    assert.equal(resumeAt(595, 600), 0);
  });
  it("keeps the PDF page inside the document", () => {
    assert.equal(resumePage(null, 10), 1);
    assert.equal(resumePage(4, 10), 4);
    assert.equal(resumePage(40, 10), 10);
  });
  it("steps zoom within bounds", () => {
    assert.equal(nextZoom(1, 1), 1.25);
    assert.equal(nextZoom(1, -1), 0.75);
    assert.equal(nextZoom(3, 1), 3);
    assert.equal(nextZoom(0.5, -1), 0.5);
    assert.equal(nextZoom(1.1, 1), 1.25);
    assert.equal(nextZoom(1.1, -1), 1);
  });
  it("handles image sets", () => {
    const board = { content_type: "images" as const, material_kind: "lecture_notes" as const };
    const sketches = { content_type: "images" as const, material_kind: "other" as const };
    const solved = { content_type: "images" as const, material_kind: "past_questions" as const };
    assert.ok(matchesFeedType(board, "notes"), "image lecture notes are lecture notes");
    assert.ok(matchesFeedType(board, "images") && matchesFeedType(sketches, "images") && matchesFeedType(solved, "images"));
    assert.ok(!matchesFeedType(sketches, "videos") && !matchesFeedType(sketches, "pdfs"), "an image set is not a video or a PDF");
    assert.equal(materialLabel(board), "Lecture notes");
    assert.equal(materialLabel(sketches), "Images");
    assert.equal(materialLabel(solved), "Past questions");
    assert.deepEqual(cardMeta({ ...board, duration_seconds: null, page_count: 6, file_size_bytes: null }), ["6 images"]);
    assert.deepEqual(cardMeta({ ...board, duration_seconds: null, page_count: 1, file_size_bytes: null }), ["1 image"]);
    assert.equal(parseFeedType("images"), "images");
  });
});
