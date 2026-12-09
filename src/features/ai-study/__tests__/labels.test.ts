import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { jobLabel, outlineWaitingText, WAIT_HINT } from "../labels";

describe("jobLabel", () => {
  it("names each job state for tutors", () => {
    assert.equal(jobLabel(null, 0), null);
    assert.equal(jobLabel({ status: "queued", error: null }, 0), "In the queue");
    assert.equal(jobLabel({ status: "running", error: null }, 0), "Making questions and flashcards");
    assert.equal(jobLabel({ status: "failed", error: "The file could not be read." }, 0), "Failed: The file could not be read.");
    assert.equal(jobLabel({ status: "succeeded", error: null }, 3), "Ready to review");
    assert.equal(jobLabel({ status: "succeeded", error: null }, 0), "Published");
    assert.equal(jobLabel({ status: "cancelled", error: null }, 0), null);
  });

  it("says when a job is waiting because Google's AI is busy", () => {
    assert.equal(jobLabel({ status: "queued", error: "Google's AI is busy. Trying again automatically." }, 0), "In the queue: Google's AI is busy");
  });
});

describe("outlineWaitingText", () => {
  it("explains a busy wait, otherwise says chapters are being found", () => {
    assert.equal(outlineWaitingText(null), "Finding chapters…");
    assert.equal(outlineWaitingText({ status: "running", error: null }), "Finding chapters…");
    assert.equal(outlineWaitingText({ status: "queued", error: "Google's AI is busy. Trying again automatically." }),
      "Google's AI is busy right now. BLUEPRINT keeps trying automatically; you can leave this page.");
  });
});

describe("WAIT_HINT", () => {
  it("tells tutors they can leave the page while the work carries on", () => {
    assert.match(WAIT_HINT, /you can leave this page/i);
    assert.match(WAIT_HINT, /updates by itself/i);
  });
});
