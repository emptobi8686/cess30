import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { jobLabel } from "../labels";

describe("jobLabel", () => {
  it("names each job state for tutors", () => {
    assert.equal(jobLabel(null, 0), null);
    assert.equal(jobLabel({ status: "queued", error: null }, 0), "Waiting");
    assert.equal(jobLabel({ status: "running", error: null }, 0), "Working");
    assert.equal(jobLabel({ status: "failed", error: "The file could not be read." }, 0), "Failed: The file could not be read.");
    assert.equal(jobLabel({ status: "succeeded", error: null }, 3), "Ready to review");
    assert.equal(jobLabel({ status: "succeeded", error: null }, 0), "Reviewed");
    assert.equal(jobLabel({ status: "cancelled", error: null }, 0), null);
  });
});
