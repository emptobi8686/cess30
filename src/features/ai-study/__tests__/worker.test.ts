import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fakeAiClient, type AiClient, type AskOptions } from "@/lib/ai/ai-config";
import { STUDY_AID_SYSTEM } from "../prompts";
import type { Chapter } from "../normalize";
import type { ChapterResult } from "../schemas";
import { AI_BUSY, AI_BUSY_TOO_LONG, runOneAiJob, type AiJob, type AiJobStore, type JobFinish, type TutorialSource } from "../worker";

const NOW = new Date("2026-12-08T10:00:00Z");
const T = "11111111-1111-4111-8111-111111111111";
const PATH = `${T}/22222222-2222-4222-8222-222222222222.pdf`;

const question = (stem: string, page = 3) => ({
  stem,
  options: ["A", "B", "C", "D"],
  correct_index: 1,
  explanation: "Because B.",
  difficulty: "medium",
  source_page: page,
  involves_calculation: stem.includes("Calculate"),
});
const chapterReply = {
  concepts: [{ name: "Consistency", summary: "How soil behaves with water.", source_page: 2 }],
  questions: [question("What is the liquid limit?"), question("Calculate the plasticity index.")],
  flashcards: [{ front: "Liquid limit", back: "Water content where soil flows.", source_page: 4 }],
};
const outlineReply = {
  chapters: [
    { title: "Soil consistency", first_page: 1, last_page: 40 },
    { title: "Compaction", first_page: 41, last_page: 80 },
    { title: "Consolidation", first_page: 81, last_page: 120 },
  ],
};

type Stored = { id: string; position: number; title: string; firstPage: number; lastPage: number; selected: boolean; hasItems: boolean };

function memoryStore(opts: { job: AiJob | null; tutorial?: Partial<TutorialSource>; today?: number; chapters?: Stored[]; readFails?: boolean }) {
  const state = {
    claimed: 0,
    uploads: 0,
    finished: [] as { id: string; finish: JobFinish }[],
    retried: [] as { id: string; runAfter: Date; extra?: { attempts?: number; error?: string | null } }[],
    chapters: [...(opts.chapters ?? [])],
    queued: [] as string[],
    drafts: new Map<string, ChapterResult & { sourcePath: string }>(),
    source: null as { sourcePath: string; fileUri: string; expiresAt: Date } | null,
  };
  const tutorial: TutorialSource = { storagePath: PATH, storageProvider: "supabase", pageCount: 120, ...opts.tutorial };
  let nextId = 100;
  const store: AiJobStore = {
    async jobsToday() {
      return opts.today ?? 0;
    },
    async claim() {
      state.claimed += 1;
      return opts.job;
    },
    async tutorial() {
      return tutorial;
    },
    async readFile() {
      if (opts.readFails) throw new Error("download failed");
      return new Uint8Array([37, 80, 68, 70]);
    },
    async source() {
      return state.source;
    },
    async saveSource(_t, s) {
      state.source = s;
    },
    async replaceChapters(_t, chapters: Chapter[]) {
      const kept = state.chapters.filter((c) => c.hasItems);
      let position = Math.max(0, ...kept.map((c) => c.position));
      const added = chapters.map((c) => ({ id: `ch-${nextId++}`, position: ++position, ...c, selected: false, hasItems: false }));
      state.chapters = [...kept, ...added];
      return added.map((c) => c.id);
    },
    async selectAndQueue(_t, chapterId) {
      const c = state.chapters.find((x) => x.id === chapterId);
      if (c) c.selected = true;
      state.queued.push(chapterId);
    },
    async chapter(id) {
      const c = state.chapters.find((x) => x.id === id);
      return c ? { id: c.id, title: c.title, firstPage: c.firstPage, lastPage: c.lastPage } : null;
    },
    async replaceChapterDrafts(job, result) {
      state.drafts.set(job.chapter_id!, { ...result, sourcePath: job.source_path });
    },
    async finish(id, finish) {
      state.finished.push({ id, finish });
    },
    async retry(id, runAfter, extra) {
      state.retried.push({ id, runAfter, extra });
    },
  };
  return { store, state };
}

const job = (over: Partial<AiJob> = {}): AiJob => ({
  id: "job-1",
  tutorial_id: T,
  kind: "outline",
  chapter_id: null,
  source_path: PATH,
  attempts: 1,
  created_by: "33333333-3333-4333-8333-333333333333",
  ...over,
});

function countingAi(inner: AiClient, counter: { uploads: number }): AiClient {
  return {
    uploadPdf: async (b, n) => {
      counter.uploads += 1;
      return inner.uploadPdf(b, n);
    },
    generateJson: inner.generateJson,
  };
}

const fake = () => fakeAiClient({ outline: outlineReply, chapter: chapterReply });
const failing: AiClient = {
  uploadPdf: async () => ({ fileUri: "fake://x", expiresAt: new Date(NOW.getTime() + 48 * 3600e3) }),
  generateJson: async () => {
    throw new Error("AiRequestFailed");
  },
};
const run = (store: AiJobStore, ai: AiClient = fake(), dailyLimit = 40) => runOneAiJob({ store, ai, now: () => NOW, dailyLimit });

describe("runOneAiJob", () => {
  it("is idle when no job is queued", async () => {
    const { store } = memoryStore({ job: null });
    assert.deepEqual(await run(store), { outcome: "idle" });
  });

  it("stops at the daily limit without claiming a job", async () => {
    const { store, state } = memoryStore({ job: job(), today: 40 });
    assert.deepEqual(await run(store), { outcome: "limit" });
    assert.equal(state.claimed, 0);
  });

  it("turns an outline into chapters and records success", async () => {
    const { store, state } = memoryStore({ job: job() });
    const result = await run(store);
    assert.deepEqual(result, { outcome: "succeeded", jobId: "job-1" });
    assert.deepEqual(state.chapters.map((c) => [c.title, c.firstPage, c.lastPage]), [
      ["Soil consistency", 1, 40],
      ["Compaction", 41, 80],
      ["Consolidation", 81, 120],
    ]);
    assert.equal(state.queued.length, 0);
    assert.equal(state.finished[0].finish.status, "succeeded");
    assert.ok(state.source?.fileUri.startsWith("fake://"));
  });

  it("asks for the outline with light thinking and for chapter items with full thinking", async () => {
    const seen: AskOptions[] = [];
    const spy = (inner: AiClient): AiClient => ({
      uploadPdf: inner.uploadPdf,
      generateJson: (uri, prompt, schema, options) => {
        seen.push(options);
        return inner.generateJson(uri, prompt, schema, options);
      },
    });
    await run(memoryStore({ job: job() }).store, spy(fake()));
    const ch: Stored = { id: "c1", position: 1, title: "Soil consistency", firstPage: 1, lastPage: 40, selected: true, hasItems: false };
    await run(memoryStore({ job: job({ kind: "chapter", chapter_id: "c1" }), chapters: [ch] }).store, spy(fake()));
    assert.deepEqual(seen, [
      { system: STUDY_AID_SYSTEM, lightThinking: true },
      { system: STUDY_AID_SYSTEM, lightThinking: false },
    ]);
  });

  it("keeps chapters that already have items when the outline is redone", async () => {
    const old: Stored = { id: "old", position: 1, title: "Old", firstPage: 1, lastPage: 10, selected: true, hasItems: true };
    const empty: Stored = { id: "empty", position: 2, title: "Empty", firstPage: 11, lastPage: 20, selected: false, hasItems: false };
    const { store, state } = memoryStore({ job: job(), chapters: [old, empty] });
    await run(store);
    assert.deepEqual(state.chapters.map((c) => c.id).slice(0, 1), ["old"]);
    assert.ok(!state.chapters.some((c) => c.id === "empty"));
    assert.deepEqual(state.chapters.map((c) => c.position), [1, 2, 3, 4]);
  });

  it("selects and queues the whole of a short document without asking the AI for an outline", async () => {
    const calls = { uploads: 0 };
    const { store, state } = memoryStore({ job: job(), tutorial: { pageCount: 45 } });
    await run(store, countingAi(fake(), calls));
    assert.deepEqual(state.chapters.map((c) => [c.title, c.firstPage, c.lastPage]), [["Pages 1–45", 1, 45]]);
    assert.deepEqual(state.queued, [state.chapters[0].id]);
    assert.equal(calls.uploads, 0);
  });

  it("saves chapter drafts and flags calculation answers for checking", async () => {
    const ch: Stored = { id: "c1", position: 1, title: "Soil consistency", firstPage: 1, lastPage: 40, selected: true, hasItems: false };
    const { store, state } = memoryStore({ job: job({ kind: "chapter", chapter_id: "c1" }), chapters: [ch] });
    assert.deepEqual(await run(store), { outcome: "succeeded", jobId: "job-1" });
    const drafts = state.drafts.get("c1")!;
    assert.equal(drafts.questions.length, 2);
    assert.deepEqual(drafts.questions.map((q) => q.involves_calculation), [false, true]);
    assert.equal(drafts.flashcards.length, 1);
    assert.equal(drafts.sourcePath, PATH);
  });

  it("reuses an uploaded file that has more than an hour left", async () => {
    const calls = { uploads: 0 };
    const ch: Stored = { id: "c1", position: 1, title: "A", firstPage: 1, lastPage: 40, selected: true, hasItems: false };
    const { store, state } = memoryStore({ job: job({ kind: "chapter", chapter_id: "c1" }), chapters: [ch] });
    state.source = { sourcePath: PATH, fileUri: "fake://kept", expiresAt: new Date(NOW.getTime() + 2 * 3600e3) };
    await run(store, countingAi(fake(), calls));
    assert.equal(calls.uploads, 0);
    state.source = { sourcePath: PATH, fileUri: "fake://old", expiresAt: new Date(NOW.getTime() + 30 * 60e3) };
    await run(store, countingAi(fake(), calls));
    assert.equal(calls.uploads, 1);
  });

  it("retries a failed request five minutes per attempt later", async () => {
    const ch: Stored = { id: "c1", position: 1, title: "A", firstPage: 1, lastPage: 40, selected: true, hasItems: false };
    const { store, state } = memoryStore({ job: job({ kind: "chapter", chapter_id: "c1", attempts: 2 }), chapters: [ch] });
    assert.deepEqual(await run(store, failing), { outcome: "retry", jobId: "job-1" });
    assert.equal(state.retried[0].runAfter.toISOString(), "2026-12-08T10:10:00.000Z");
    assert.equal(state.finished.length, 0);
  });

  it("fails with a safe message on the third attempt", async () => {
    const ch: Stored = { id: "c1", position: 1, title: "A", firstPage: 1, lastPage: 40, selected: true, hasItems: false };
    const { store, state } = memoryStore({ job: job({ kind: "chapter", chapter_id: "c1", attempts: 3 }), chapters: [ch] });
    assert.deepEqual(await run(store, failing), { outcome: "failed", jobId: "job-1" });
    assert.deepEqual(state.finished[0].finish, { status: "failed", error: "The AI service did not respond.", inputTokens: 0, outputTokens: 0 });
  });

  it("says the AI returned nothing usable when no item survives the checks", async () => {
    const ch: Stored = { id: "c1", position: 1, title: "A", firstPage: 1, lastPage: 40, selected: true, hasItems: false };
    const { store, state } = memoryStore({ job: job({ kind: "chapter", chapter_id: "c1", attempts: 3 }), chapters: [ch] });
    await run(store, fakeAiClient({ outline: outlineReply, chapter: { questions: [question("Out of range", 99)] } }));
    assert.equal(state.finished[0].finish.error, "The AI returned nothing usable.");
  });

  it("says the file could not be read when the download fails", async () => {
    const { store, state } = memoryStore({ job: job({ attempts: 3 }), readFails: true });
    await run(store);
    assert.equal(state.finished[0].finish.error, "The file could not be read.");
  });

  it("re-running a chapter replaces its drafts instead of adding more", async () => {
    const ch: Stored = { id: "c1", position: 1, title: "A", firstPage: 1, lastPage: 40, selected: true, hasItems: false };
    const { store, state } = memoryStore({ job: job({ kind: "chapter", chapter_id: "c1" }), chapters: [ch] });
    await run(store);
    await run(store);
    assert.equal(state.drafts.get("c1")!.questions.length, 2);
  });

  it("cancels a job whose file has since been replaced", async () => {
    const { store, state } = memoryStore({ job: job(), tutorial: { storagePath: `${T}/44444444-4444-4444-8444-444444444444.pdf` } });
    assert.deepEqual(await run(store), { outcome: "succeeded", jobId: "job-1" });
    assert.equal(state.finished[0].finish.status, "cancelled");
    assert.equal(state.chapters.length, 0);
  });
});

describe("runOneAiJob reports every failed attempt", () => {
  it("tells the caller why an attempt failed, even when it will retry", async () => {
    const ch: Stored = { id: "c1", position: 1, title: "A", firstPage: 1, lastPage: 40, selected: true, hasItems: false };
    const { store } = memoryStore({ job: job({ kind: "chapter", chapter_id: "c1", attempts: 1 }), chapters: [ch] });
    const seen: Array<{ jobId: string; kind: string; attempt: number; error: unknown }> = [];
    const result = await runOneAiJob({ store, ai: failing, now: () => NOW, dailyLimit: 40, onAttemptError: (info) => seen.push(info) });
    assert.equal(result.outcome, "retry");
    assert.equal(seen.length, 1);
    assert.deepEqual({ ...seen[0], error: (seen[0].error as Error).message }, { jobId: "job-1", kind: "chapter", attempt: 1, error: "AiRequestFailed" });
  });
});

describe("Google's AI service is busy", () => {
  const busy = () => new Error("AiRequestFailed", { cause: Object.assign(new Error("This model is currently experiencing high demand."), { status: 503 }) });
  const busyAi = (): AiClient => ({
    async uploadPdf() {
      return { fileUri: "fake://f", expiresAt: new Date(NOW.getTime() + 48 * 3600 * 1000) };
    },
    async generateJson() {
      throw busy();
    },
  });

  it("retries in 3 minutes without using up a try, and says why", async () => {
    const { store, state } = memoryStore({ job: job({ attempts: 3, created_at: new Date(NOW.getTime() - 30 * 60 * 1000).toISOString() }) });
    const result = await runOneAiJob({ store, ai: busyAi(), now: () => NOW, dailyLimit: 10 });
    assert.equal(result.outcome, "retry");
    assert.equal(state.finished.length, 0);
    assert.deepEqual(state.retried[0].extra, { attempts: 2, error: AI_BUSY });
    assert.equal(state.retried[0].runAfter.getTime(), NOW.getTime() + 3 * 60 * 1000);
  });

  it("gives up after two hours of trying", async () => {
    const { store, state } = memoryStore({ job: job({ attempts: 3, created_at: new Date(NOW.getTime() - 121 * 60 * 1000).toISOString() }) });
    const result = await runOneAiJob({ store, ai: busyAi(), now: () => NOW, dailyLimit: 10 });
    assert.equal(result.outcome, "failed");
    assert.equal(state.finished[0].finish.error, AI_BUSY_TOO_LONG);
  });

  it("other failures clear the busy note when they retry", async () => {
    const broken: AiClient = { ...busyAi(), async generateJson() { throw new Error("AiRequestFailed", { cause: Object.assign(new Error("bad"), { status: 400 }) }); } };
    const { store, state } = memoryStore({ job: job({ attempts: 1 }) });
    await runOneAiJob({ store, ai: broken, now: () => NOW, dailyLimit: 10 });
    assert.deepEqual(state.retried[0].extra, { error: null });
    assert.equal(state.retried[0].runAfter.getTime(), NOW.getTime() + 5 * 60 * 1000);
  });
});
