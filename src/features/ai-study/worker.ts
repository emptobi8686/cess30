/**
 * Runs one queued AI job: reads the PDF, asks the AI, checks the reply and saves drafts.
 * Database access goes through AiJobStore so this logic can be tested without Supabase;
 * the Supabase version is in store.ts (server only).
 */
import { isAiBusy, type AiClient, type AiUsage } from "@/lib/ai/ai-config";
import { MAX_CHAPTER_PAGES, NOTHING_USABLE, normalizeOutline, parseChapterResult, type Chapter } from "./normalize";
import { AI_BUSY, AI_BUSY_TOO_LONG } from "./labels";
import { STUDY_AID_SYSTEM, chapterPrompt, outlinePrompt } from "./prompts";

export { AI_BUSY, AI_BUSY_TOO_LONG };
import { chapterJsonSchema, outlineJsonSchema, type ChapterResult } from "./schemas";

export type AiJob = {
  id: string;
  tutorial_id: string;
  kind: "outline" | "chapter";
  chapter_id: string | null;
  source_path: string;
  /** Already counts this run: claim_ai_job adds one when it claims. */
  attempts: number;
  created_by: string | null;
  /** When the job was queued (claim_ai_job returns the whole row). */
  created_at?: string;
};

export type TutorialSource = { storagePath: string | null; storageProvider: "supabase" | "r2" | null; pageCount: number | null };
export type SavedSource = { sourcePath: string; fileUri: string; expiresAt: Date };
export type JobFinish = { status: "succeeded" | "failed" | "cancelled"; error?: string; inputTokens: number; outputTokens: number };

export interface AiJobStore {
  jobsToday(): Promise<number>;
  claim(): Promise<AiJob | null>;
  tutorial(tutorialId: string): Promise<TutorialSource | null>;
  readFile(tutorial: TutorialSource): Promise<Uint8Array>;
  source(tutorialId: string): Promise<SavedSource | null>;
  saveSource(tutorialId: string, source: SavedSource): Promise<void>;
  /** Removes chapters with no generated items, adds these after the kept ones, returns the new ids in order. */
  replaceChapters(tutorialId: string, chapters: Chapter[]): Promise<string[]>;
  selectAndQueue(tutorialId: string, chapterId: string, sourcePath: string, createdBy: string | null): Promise<void>;
  chapter(chapterId: string): Promise<({ id: string } & Chapter) | null>;
  /** Replaces this chapter's draft items for the job's file with these (so a re-run never duplicates). */
  replaceChapterDrafts(job: AiJob, result: ChapterResult): Promise<void>;
  finish(jobId: string, finish: JobFinish): Promise<void>;
  /** Queues the job again; attempts gives a try back, error is the note shown while it waits. */
  retry(jobId: string, runAfter: Date, extra?: { attempts?: number; error?: string | null }): Promise<void>;
}

export type RunResult = { outcome: "idle" | "limit" | "succeeded" | "failed" | "retry"; jobId?: string };

export const MAX_ATTEMPTS = 3;
const RETRY_STEP_MS = 5 * 60 * 1000;
const BUSY_RETRY_MS = 3 * 60 * 1000;
const BUSY_GIVE_UP_MS = 2 * 60 * 60 * 1000;

const REUSE_MARGIN_MS = 60 * 60 * 1000;

const FILE_UNREADABLE = "The file could not be read.";
const NO_RESPONSE = "The AI service did not respond.";

class JobError extends Error {
  constructor(readonly safeMessage: string) {
    super(safeMessage);
  }
}

function safeMessage(error: unknown): string {
  if (error instanceof JobError) return error.safeMessage;
  if (error instanceof Error && error.message === "AiBadResponse") return NOTHING_USABLE;
  return NO_RESPONSE;
}

export type AttemptError = { jobId: string; kind: AiJob["kind"]; attempt: number; error: unknown };

export async function runOneAiJob(deps: {
  store: AiJobStore;
  ai: AiClient;
  now?: () => Date;
  dailyLimit: number;
  /** Called for every failed attempt (also those that will be retried), for the server log. */
  onAttemptError?: (info: AttemptError) => void;
}): Promise<RunResult> {
  const { store, ai } = deps;
  const now = deps.now ?? (() => new Date());

  if ((await store.jobsToday()) >= deps.dailyLimit) return { outcome: "limit" };
  const job = await store.claim();
  if (!job) return { outcome: "idle" };

  const usage: AiUsage = { inputTokens: 0, outputTokens: 0 };
  try {
    const tutorial = await store.tutorial(job.tutorial_id);
    if (!tutorial || tutorial.storagePath !== job.source_path) {
      await store.finish(job.id, { status: "cancelled", ...usage });
      return { outcome: "succeeded", jobId: job.id };
    }

    const fileUri = async (): Promise<string> => {
      const saved = await store.source(job.tutorial_id);
      if (saved && saved.sourcePath === job.source_path && saved.expiresAt.getTime() > now().getTime() + REUSE_MARGIN_MS) {
        return saved.fileUri;
      }
      let bytes: Uint8Array;
      try {
        bytes = await store.readFile(tutorial);
      } catch {
        throw new JobError(FILE_UNREADABLE);
      }
      const file = await ai.uploadPdf(bytes, job.source_path.split("/").pop() ?? "material.pdf");
      await store.saveSource(job.tutorial_id, { sourcePath: job.source_path, ...file });
      return file.fileUri;
    };
    const ask = async (prompt: string, schema: object, lightThinking: boolean): Promise<unknown> => {
      const reply = await ai.generateJson(await fileUri(), prompt, schema, { system: STUDY_AID_SYSTEM, lightThinking });
      usage.inputTokens += reply.usage.inputTokens;
      usage.outputTokens += reply.usage.outputTokens;
      return reply.json;
    };

    if (job.kind === "outline") {
      const pages = tutorial.pageCount;
      if (!pages) throw new JobError(FILE_UNREADABLE);
      if (pages <= MAX_CHAPTER_PAGES) {
        const [id] = await store.replaceChapters(job.tutorial_id, [{ title: `Pages 1–${pages}`, firstPage: 1, lastPage: pages }]);
        await store.selectAndQueue(job.tutorial_id, id, job.source_path, job.created_by);
      } else {
        const chapters = normalizeOutline(await ask(outlinePrompt(pages), outlineJsonSchema, true), pages);
        await store.replaceChapters(job.tutorial_id, chapters);
      }
    } else {
      const chapter = job.chapter_id ? await store.chapter(job.chapter_id) : null;
      if (!chapter) {
        await store.finish(job.id, { status: "cancelled", ...usage });
        return { outcome: "succeeded", jobId: job.id };
      }
      const parsed = parseChapterResult(await ask(chapterPrompt(chapter), chapterJsonSchema, false), chapter);
      if (!parsed.ok) throw new JobError(parsed.error);
      await store.replaceChapterDrafts(job, parsed.value);
    }

    await store.finish(job.id, { status: "succeeded", ...usage });
    return { outcome: "succeeded", jobId: job.id };
  } catch (error) {
    deps.onAttemptError?.({ jobId: job.id, kind: job.kind, attempt: job.attempts, error });
    if (isAiBusy(error)) {
      // A busy service is not the job's fault: wait a little and do not use up a try, for up to two hours.
      const age = job.created_at ? now().getTime() - new Date(job.created_at).getTime() : 0;
      if (age < BUSY_GIVE_UP_MS) {
        await store.retry(job.id, new Date(now().getTime() + BUSY_RETRY_MS), { attempts: Math.max(0, job.attempts - 1), error: AI_BUSY });
        return { outcome: "retry", jobId: job.id };
      }
      await store.finish(job.id, { status: "failed", error: AI_BUSY_TOO_LONG, ...usage });
      return { outcome: "failed", jobId: job.id };
    }
    if (job.attempts < MAX_ATTEMPTS) {
      await store.retry(job.id, new Date(now().getTime() + RETRY_STEP_MS * job.attempts), { error: null });
      return { outcome: "retry", jobId: job.id };
    }
    await store.finish(job.id, { status: "failed", error: safeMessage(error), ...usage });
    return { outcome: "failed", jobId: job.id };
  }
}
