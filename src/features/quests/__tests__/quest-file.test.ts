import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { cleanFileName, fileKindOf } from "@/features/quests/quest-file";

describe("quest files", () => {
  test("the kind comes from the stored path's extension", () => {
    const base = "11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222";
    assert.equal(fileKindOf(`${base}.jpg`), "image");
    assert.equal(fileKindOf(`${base}.png`), "image");
    assert.equal(fileKindOf(`${base}.webp`), "image");
    assert.equal(fileKindOf(`${base}.pdf`), "pdf");
    assert.equal(fileKindOf("../etc/passwd"), null);
    assert.equal(fileKindOf(null), null);
  });

  test("file names are trimmed to a short, safe label", () => {
    assert.equal(cleanFileName("  C:\\Users\\Ada\\Beam diagram.PNG "), "Beam diagram.PNG");
    assert.equal(cleanFileName("folder/notes.pdf"), "notes.pdf");
    assert.equal(cleanFileName("bad\u0000name\u0007.pdf"), "badname.pdf");
    assert.equal(cleanFileName(""), null);
    assert.equal(cleanFileName("x".repeat(300) + ".pdf")!.length, 120);
  });
});
