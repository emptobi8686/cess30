import assert from "node:assert/strict";
import { test } from "node:test";
import { describeSchedulerHealth, schedulerHealth } from "../health";

const NOW = new Date("2026-12-06T12:00:00Z");
const at = (minutesAgo: number) => new Date(NOW.getTime() - minutesAgo * 60_000).toISOString();

test("no runs recorded", () => {
  assert.deepEqual(schedulerHealth(null, null, NOW), { state: "never" });
  assert.equal(describeSchedulerHealth({ state: "never" }), "No runs recorded yet.");
});

test("a recent successful run is ok", () => {
  const health = schedulerHealth({ finished_at: at(2), ok: true, error: null }, { finished_at: at(2) }, NOW);
  assert.deepEqual(health, { state: "ok", minutesAgo: 2 });
  assert.equal(describeSchedulerHealth(health), "Last run 2 min ago.");
});

test("a run under a minute old reads as just now", () => {
  const health = schedulerHealth({ finished_at: at(0), ok: true, error: null }, null, NOW);
  assert.equal(describeSchedulerHealth(health), "Last run just now.");
});

test("a successful run more than ten minutes old is late", () => {
  const health = schedulerHealth({ finished_at: at(11), ok: true, error: null }, { finished_at: at(11) }, NOW);
  assert.equal(health.state, "late");
  assert.match(describeSchedulerHealth(health), /may have stopped/);
});

test("exactly ten minutes is still ok", () => {
  assert.equal(schedulerHealth({ finished_at: at(10), ok: true, error: null }, null, NOW).state, "ok");
});

test("a failed last run is failing and names the last success", () => {
  const health = schedulerHealth({ finished_at: at(1), ok: false, error: "Error" }, { finished_at: at(180) }, NOW);
  assert.deepEqual(health, { state: "failing", minutesAgo: 1, error: "Error", lastSuccessMinutesAgo: 180 });
  assert.equal(describeSchedulerHealth(health), "Failing: last run 1 min ago did not complete (Error). Last success 3 h ago.");
});

test("failing with no success on record", () => {
  const health = schedulerHealth({ finished_at: at(5), ok: false, error: null }, null, NOW);
  assert.match(describeSchedulerHealth(health), /No successful run on record\.$/);
});

test("clock skew never gives a negative age", () => {
  const health = schedulerHealth({ finished_at: at(-3), ok: true, error: null }, null, NOW);
  assert.deepEqual(health, { state: "ok", minutesAgo: 0 });
});
