import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { aiConfig, chooseAiClient, describeAiError, fakeAiClient, isAiBusy, tryModels } from "../ai-config";
import { chapterPrompt, outlinePrompt } from "../../../features/ai-study/prompts";

describe("aiConfig", () => {
  it("is null without a key or without a model", () => {
    assert.equal(aiConfig({}), null);
    assert.equal(aiConfig({ GEMINI_API_KEY: "k" }), null);
    assert.equal(aiConfig({ GEMINI_MODEL: "m" }), null);
  });

  it("returns both when set", () => {
    assert.deepEqual(aiConfig({ GEMINI_API_KEY: "k", GEMINI_MODEL: "m" }), { apiKey: "k", model: "m", fallbackModel: null });
  });

  it("reads an optional backup model, ignoring one equal to the main model", () => {
    assert.equal(aiConfig({ GEMINI_API_KEY: "k", GEMINI_MODEL: "m", GEMINI_FALLBACK_MODEL: " b " })?.fallbackModel, "b");
    assert.equal(aiConfig({ GEMINI_API_KEY: "k", GEMINI_MODEL: "m", GEMINI_FALLBACK_MODEL: "m" })?.fallbackModel, null);
  });
});

describe("chooseAiClient", () => {
  const fake = fakeAiClient({ outline: { chapters: [] }, chapter: {} });
  const real = fakeAiClient({ outline: { chapters: [{ title: "real" }] }, chapter: {} });
  const make = { fake: () => fake, gemini: () => real };

  it("uses the fake only when asked for and not on Vercel", () => {
    assert.equal(chooseAiClient({ AI_FAKE_PROVIDER: "1" }, make), fake);
    assert.equal(chooseAiClient({ AI_FAKE_PROVIDER: "1", VERCEL: "1", GEMINI_API_KEY: "k", GEMINI_MODEL: "m" }, make), real);
  });

  it("uses Gemini when configured and nothing otherwise", () => {
    assert.equal(chooseAiClient({ GEMINI_API_KEY: "k", GEMINI_MODEL: "m" }, make), real);
    assert.equal(chooseAiClient({ VERCEL: "1" }, make), null);
  });
});

describe("fakeAiClient", () => {
  it("answers an outline prompt with the outline and anything else with the chapter", async () => {
    const ai = fakeAiClient({ outline: { chapters: ["o"] }, chapter: { questions: ["c"] } });
    const file = await ai.uploadPdf(new Uint8Array([1, 2, 3]), "notes.pdf");
    assert.ok(file.fileUri.length > 0);
    assert.ok(file.expiresAt.getTime() > Date.now());
    assert.deepEqual((await ai.generateJson(file.fileUri, outlinePrompt(10), {})).json, { chapters: ["o"] });
    assert.deepEqual((await ai.generateJson(file.fileUri, chapterPrompt({ title: "x", firstPage: 1, lastPage: 2 }), {})).json, { questions: ["c"] });
  });
});

describe("parseModelJson", () => {
  it("parses a JSON reply, also inside a code fence", async () => {
    const { parseModelJson } = await import("../ai-config");
    assert.deepEqual(parseModelJson('{"a":1}'), { a: 1 });
    assert.deepEqual(parseModelJson('```json\n{"a":1}\n```'), { a: 1 });
  });

  it("throws AiBadResponse for an empty or broken reply", async () => {
    const { parseModelJson } = await import("../ai-config");
    assert.throws(() => parseModelJson(undefined), { message: "AiBadResponse" });
    assert.throws(() => parseModelJson("{not json"), { message: "AiBadResponse" });
  });
});

describe("describeAiError: a log-safe reason for a failed AI call", () => {
  it("keeps the step, Google's status and message, and hides keys", () => {
    const cause = Object.assign(new Error('{"error":{"code":404,"message":"models/gemini-x is not found for key AIzaSyA1234567890abcdefghijklmnopqrstuv"}}'), { status: 404 });
    const error = new Error("AiRequestFailed", { cause });
    (error as Error & { step?: string }).step = "generate";
    const described = describeAiError(error);
    assert.equal(described.step, "generate");
    assert.equal(described.status, 404);
    assert.match(described.message, /models\/gemini-x is not found/);
    assert.doesNotMatch(described.message, /AIza/);
    assert.ok(described.message.length <= 300);
  });
  it("copes with plain errors and non-errors", () => {
    assert.deepEqual(describeAiError(new Error("AiBadResponse")), { step: null, status: null, message: "AiBadResponse" });
    assert.deepEqual(describeAiError("boom"), { step: null, status: null, message: "unknown" });
  });
});

const googleError = (status: number, message = "x") =>
  new Error("AiRequestFailed", { cause: Object.assign(new Error(message), { status }) });

describe("isAiBusy: Google is overloaded or rate-limiting, so trying later can work", () => {
  it("is true for 503 and 429", () => {
    assert.equal(isAiBusy(googleError(503)), true);
    assert.equal(isAiBusy(googleError(429)), true);
  });
  it("is true for UNAVAILABLE or high-demand wording without a status", () => {
    assert.equal(isAiBusy(new Error("AiRequestFailed", { cause: new Error('{"status":"UNAVAILABLE"}') })), true);
    assert.equal(isAiBusy(new Error("AiRequestFailed", { cause: new Error("experiencing high demand") })), true);
  });
  it("is false for other failures", () => {
    assert.equal(isAiBusy(googleError(400)), false);
    assert.equal(isAiBusy(new Error("AiBadResponse")), false);
    assert.equal(isAiBusy("nope"), false);
  });
});

describe("tryModels: the backup model is used only when the main one is busy", () => {
  it("uses the main model when it answers", async () => {
    const used: string[] = [];
    assert.equal(await tryModels(["main", "backup"], async (m) => { used.push(m); return m; }), "main");
    assert.deepEqual(used, ["main"]);
  });
  it("moves to the backup when the main model is busy", async () => {
    const used: string[] = [];
    const result = await tryModels(["main", "backup"], async (m) => { used.push(m); if (m === "main") throw googleError(503); return m; });
    assert.equal(result, "backup");
    assert.deepEqual(used, ["main", "backup"]);
  });
  it("does not try the backup for other errors", async () => {
    const used: string[] = [];
    await assert.rejects(tryModels(["main", "backup"], async (m) => { used.push(m); throw googleError(400); }));
    assert.deepEqual(used, ["main"]);
  });
  it("throws the last busy error when every model is busy", async () => {
    await assert.rejects(tryModels(["main", "backup"], async () => { throw googleError(503); }), (e: unknown) => isAiBusy(e));
  });
});
