import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canOfferSelfPublish, engagementLabel, engagementMap, workspaceTabs } from "../workspace";

const draft = { created_by: "me", level_code: "200", status: "draft", is_ai_generated: false };

describe("canOfferSelfPublish", () => {
  it("offers it to a trusted author at their level", () => {
    assert.equal(canOfferSelfPublish(draft, "me", ["200"]), true);
    assert.equal(canOfferSelfPublish({ ...draft, status: "in_review" }, "me", ["200"]), true);
  });
  it("never for someone else's tutorial, another level, AI content or a published one", () => {
    assert.equal(canOfferSelfPublish(draft, "other", ["200"]), false);
    assert.equal(canOfferSelfPublish(draft, "me", ["300"]), false);
    assert.equal(canOfferSelfPublish({ ...draft, level_code: null }, "me", ["200"]), false);
    assert.equal(canOfferSelfPublish({ ...draft, is_ai_generated: true }, "me", ["200"]), false);
    assert.equal(canOfferSelfPublish({ ...draft, status: "published" }, "me", ["200"]), false);
  });
});

describe("canOfferSelfPublish for administrators", () => {
  it("offers it on their own draft at any level, or none", () => {
    assert.equal(canOfferSelfPublish(draft, "me", [], true), true);
    assert.equal(canOfferSelfPublish({ ...draft, level_code: null }, "me", [], true), true);
  });
  it("still never for someone else's tutorial, AI content or a published one", () => {
    assert.equal(canOfferSelfPublish(draft, "other", [], true), false);
    assert.equal(canOfferSelfPublish({ ...draft, is_ai_generated: true }, "me", [], true), false);
    assert.equal(canOfferSelfPublish({ ...draft, status: "published" }, "me", [], true), false);
  });
});

describe("engagement", () => {
  it("labels counts only", () => {
    assert.equal(engagementLabel({ saves: 1, completions: 0 }), "1 save · 0 completed");
    assert.equal(engagementLabel({ saves: 3, completions: 2 }), "3 saves · 2 completed");
    assert.equal(engagementLabel(undefined), null);
  });
  it("maps rows by tutorial", () => {
    assert.deepEqual(engagementMap([{ tutorial_id: "a", saves: 2, completions: 1 }]).get("a"), { saves: 2, completions: 1 });
    assert.equal(engagementMap(null).size, 0);
  });
});

describe("workspaceTabs", () => {
  const keys = (a: { isStaff: boolean; canAuthorTutorials: boolean; canReviewTutorials: boolean }) => workspaceTabs(a).map((t) => t.key);
  it("tutors get their own queues, not reviews or reports", () => {
    assert.deepEqual(keys({ isStaff: false, canAuthorTutorials: true, canReviewTutorials: false }), ["mine", "draft", "in_review", "published", "failed", "links"]);
  });
  it("reviewers get only the review queue", () => {
    assert.deepEqual(keys({ isStaff: false, canAuthorTutorials: false, canReviewTutorials: true }), ["review"]);
  });
  it("staff get everything", () => {
    assert.equal(keys({ isStaff: true, canAuthorTutorials: true, canReviewTutorials: true }).length, 8);
  });
});
