import assert from "node:assert/strict";
import { test } from "node:test";
import { isLevel200Matric, matricSavedMessage } from "../matric";

test("level-200 matric numbers are 9 digits starting 250402 or 260402", () => {
  assert.equal(isLevel200Matric("250402001"), true);
  assert.equal(isLevel200Matric(" 260402999 "), true);
  for (const bad of ["25040200", "2504020011", "250403001", "25040200A", "", "190408012"]) {
    assert.equal(isLevel200Matric(bad), false, bad);
  }
});

test("the saved message says what actually happened", () => {
  assert.equal(matricSavedMessage("verified"), "Matriculation number saved. You're verified as a level 200 student.");
  assert.equal(matricSavedMessage("pending"), "Matriculation number saved. Your profile is pending administrator review.");
});
