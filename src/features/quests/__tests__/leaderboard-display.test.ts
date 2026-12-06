import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_LEADERBOARD_DISPLAY, LEADERBOARD_DISPLAY_OPTIONS, parseLeaderboardDisplay } from "../leaderboard-display";

test("the three choices match the database check (050_leaderboard_privacy.sql)", () => {
  assert.deepEqual(LEADERBOARD_DISPLAY_OPTIONS.map((o) => o.value), ["full_name", "initials", "hidden"]);
});

test("initials is the default, as in the database", () => {
  assert.equal(DEFAULT_LEADERBOARD_DISPLAY, "initials");
});

test("only known choices parse", () => {
  assert.equal(parseLeaderboardDisplay("hidden"), "hidden");
  assert.equal(parseLeaderboardDisplay("nickname"), null);
  assert.equal(parseLeaderboardDisplay(null), null);
  assert.equal(parseLeaderboardDisplay(["hidden"]), null);
});
