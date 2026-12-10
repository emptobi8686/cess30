import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { audienceSummary, hasAudience, toggleAudience } from "@/features/audiences/picker";
import type { AudienceInput } from "@/features/audiences/schema";

const L200: AudienceInput = { audience_kind: "level", level_code: "200" };
const L300: AudienceInput = { audience_kind: "level", level_code: "300" };
const COURSE: AudienceInput = { audience_kind: "course", course_id: "11111111-1111-4111-8111-111111111111" };

describe("audience picker helpers", () => {
  test("toggling adds a missing audience and removes a chosen one", () => {
    const added = toggleAudience([], L200);
    assert.deepEqual(added, [L200]);
    assert.equal(hasAudience(added, { audience_kind: "level", level_code: "200" }), true);
    assert.deepEqual(toggleAudience([L200, L300], { audience_kind: "level", level_code: "200" }), [L300]);
  });

  test("the summary names nobody when the list is empty", () => {
    assert.equal(audienceSummary([], {}), null);
  });

  test("the summary reads as one plain sentence", () => {
    const labels = { [COURSE.audience_kind === "course" ? COURSE.course_id : ""]: "CVE201" };
    assert.equal(audienceSummary([L200], labels), "Students in Level 200.");
    assert.equal(audienceSummary([L200, L300, COURSE], labels), "Students in Level 200, Level 300 and CVE201.");
    assert.equal(audienceSummary([{ audience_kind: "department" }], labels), "Every student in the department.");
    assert.equal(audienceSummary([{ audience_kind: "staff_only" }], labels), "Staff only. No student can see it.");
    assert.equal(audienceSummary([{ audience_kind: "staff_only" }, L200], labels), "Students in Level 200, and staff.");
  });
});
