import assert from "node:assert/strict";
import { test } from "node:test";
import { reachMessage } from "../reach";

const OFFERING = { audience_kind: "offering", offering_id: "00000000-0000-0000-0000-0000000a0301" } as const;
const LEVEL = { audience_kind: "level", level_code: "200" } as const;

test("no message while the count is unknown or there is no audience", () => {
  assert.equal(reachMessage(null, [LEVEL]), null);
  assert.equal(reachMessage(0, []), null);
});

test("staff-only audiences get no student count", () => {
  assert.equal(reachMessage(0, [{ audience_kind: "staff_only" }]), null);
});

test("counts are worded for one and many", () => {
  assert.deepEqual(reachMessage(1, [LEVEL]), { tone: "ok", text: "Reaches 1 verified student." });
  assert.deepEqual(reachMessage(70, [LEVEL]), { tone: "ok", text: "Reaches 70 verified students." });
});

test("zero warns, and explains enrolment when a course or offering is chosen", () => {
  assert.deepEqual(reachMessage(0, [LEVEL]), {
    tone: "warn",
    text: "Reaches no students yet. Check that students at this level have confirmed placements.",
  });
  assert.deepEqual(reachMessage(0, [OFFERING]), {
    tone: "warn",
    text: "Reaches no students yet. Course and offering audiences only reach enrolled students; students are enrolled when their level is confirmed.",
  });
});
