import assert from "node:assert/strict";
import { test } from "node:test";
import { healthResponse } from "../status";

const NOW = new Date("2026-12-06T12:00:00Z");

test("healthy database answers 200 ok", () => {
  assert.deepEqual(healthResponse(true, NOW), {
    status: 200,
    body: { status: "ok", database: "ok", checkedAt: "2026-12-06T12:00:00.000Z" },
  });
});

test("unreachable database answers 503 so monitors alert", () => {
  const result = healthResponse(false, NOW);
  assert.equal(result.status, 503);
  assert.equal(result.body.status, "degraded");
  assert.equal(result.body.database, "unreachable");
});

test("the body has only status fields", () => {
  assert.deepEqual(Object.keys(healthResponse(true, NOW).body).sort(), ["checkedAt", "database", "status"]);
});
