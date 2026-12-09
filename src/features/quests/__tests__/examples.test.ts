import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { QUEST_EXAMPLES } from "../examples";
import { questUpsertSchema } from "../validation";

describe("QUEST_EXAMPLES", () => {
  it("offers several examples with different titles", () => {
    assert.ok(QUEST_EXAMPLES.length >= 6);
    assert.equal(new Set(QUEST_EXAMPLES.map((e) => e.title)).size, QUEST_EXAMPLES.length);
  });

  it("each one passes the same checks as a real quest", () => {
    for (const e of QUEST_EXAMPLES) {
      const parsed = questUpsertSchema.safeParse({ title: e.title, description: e.description, xp_reward: e.xp, due_date: "", is_active: "on", audiences: "[]" });
      assert.ok(parsed.success || !parsed.error.issues.some((i) => ["title", "description", "xp_reward"].includes(String(i.path[0]))), `${e.title}: ${parsed.success ? "" : JSON.stringify(parsed.error.issues)}`);
    }
  });
});
