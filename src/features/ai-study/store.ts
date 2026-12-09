import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { MATERIAL_BUCKET, PDF_MAX_BYTES } from "@/features/tutorials/material-file";
import { r2Config, r2SignedUrl } from "@/lib/storage/r2";
import type { AiJob, AiJobStore, TutorialSource } from "./worker";
import { newItemStatus } from "./review";

function check<T>(result: { data: T; error: { code?: string; message: string } | null }): T {
  if (result.error) throw new Error(`Database error ${result.error.code ?? ""}`.trim());
  return result.data;
}

async function chapterIdsWithItems(db: SupabaseClient, tutorialId: string): Promise<Set<string>> {
  const lists = await Promise.all(
    (["ai_questions", "ai_flashcards", "ai_concepts"] as const).map(async (table) =>
      check(await db.from(table).select("chapter_id").eq("tutorial_id", tutorialId).not("chapter_id", "is", null)),
    ),
  );
  return new Set(lists.flat().map((row) => (row as { chapter_id: string }).chapter_id));
}

/** The worker's database access through the service role (server only; RLS does not apply). */
export function supabaseAiJobStore(db: SupabaseClient): AiJobStore {
  return {
    async jobsToday() {
      return Number(check(await db.rpc("ai_jobs_today")) ?? 0);
    },

    async claim() {
      const rows = check(await db.rpc("claim_ai_job")) as AiJob[] | null;
      return rows?.[0] ?? null;
    },

    async tutorial(tutorialId) {
      const row = check(
        await db.from("tutorials").select("storage_path, storage_provider, page_count").eq("id", tutorialId).maybeSingle(),
      ) as { storage_path: string | null; storage_provider: TutorialSource["storageProvider"]; page_count: number | null } | null;
      return row ? { storagePath: row.storage_path, storageProvider: row.storage_provider, pageCount: row.page_count } : null;
    },

    async readFile(tutorial) {
      if (!tutorial.storagePath) throw new Error("No file");
      let bytes: Uint8Array;
      if (tutorial.storageProvider === "r2") {
        const config = r2Config();
        if (!config) throw new Error("R2 not configured");
        const response = await fetch(r2SignedUrl(config, { method: "GET", key: tutorial.storagePath, expiresIn: 300 }));
        if (!response.ok) throw new Error(`R2 ${response.status}`);
        bytes = new Uint8Array(await response.arrayBuffer());
      } else {
        const { data, error } = await db.storage.from(MATERIAL_BUCKET).download(tutorial.storagePath);
        if (error || !data) throw new Error("Download failed");
        bytes = new Uint8Array(await data.arrayBuffer());
      }
      if (bytes.byteLength === 0 || bytes.byteLength > PDF_MAX_BYTES) throw new Error("Bad size");
      return bytes;
    },

    async source(tutorialId) {
      const row = check(
        await db.from("ai_sources").select("source_path, gemini_file_name, expires_at").eq("tutorial_id", tutorialId).maybeSingle(),
      ) as { source_path: string; gemini_file_name: string; expires_at: string } | null;
      return row ? { sourcePath: row.source_path, fileUri: row.gemini_file_name, expiresAt: new Date(row.expires_at) } : null;
    },

    async saveSource(tutorialId, source) {
      check(
        await db.from("ai_sources").upsert({
          tutorial_id: tutorialId,
          source_path: source.sourcePath,
          gemini_file_name: source.fileUri,
          expires_at: source.expiresAt.toISOString(),
          updated_at: new Date().toISOString(),
        }),
      );
    },

    async replaceChapters(tutorialId, chapters) {
      const keep = await chapterIdsWithItems(db, tutorialId);
      const existing = check(await db.from("ai_chapters").select("id, position").eq("tutorial_id", tutorialId)) as { id: string; position: number }[];
      const drop = existing.filter((c) => !keep.has(c.id)).map((c) => c.id);
      if (drop.length) check(await db.from("ai_chapters").delete().in("id", drop));
      let position = Math.max(0, ...existing.filter((c) => keep.has(c.id)).map((c) => c.position));
      const rows = chapters.map((c) => ({
        tutorial_id: tutorialId,
        position: ++position,
        title: c.title,
        first_page: c.firstPage,
        last_page: c.lastPage,
      }));
      if (!rows.length) return [];
      const inserted = check(await db.from("ai_chapters").insert(rows).select("id, position")) as { id: string; position: number }[];
      return inserted.sort((a, b) => a.position - b.position).map((c) => c.id);
    },

    async selectAndQueue(tutorialId, chapterId, sourcePath, createdBy) {
      check(await db.from("ai_chapters").update({ selected: true }).eq("id", chapterId));
      check(
        await db.rpc("ai_enqueue", { p_tutorial: tutorialId, p_kind: "chapter", p_chapter: chapterId, p_path: sourcePath, p_by: createdBy }),
      );
    },

    async chapter(chapterId) {
      const row = check(
        await db.from("ai_chapters").select("id, title, first_page, last_page").eq("id", chapterId).maybeSingle(),
      ) as { id: string; title: string; first_page: number; last_page: number } | null;
      return row ? { id: row.id, title: row.title, firstPage: row.first_page, lastPage: row.last_page } : null;
    },

    async replaceChapterDrafts(job, result) {
      const chapterId = job.chapter_id;
      if (!chapterId) throw new Error("Chapter job without a chapter");
      for (const table of ["ai_questions", "ai_flashcards"] as const) {
        check(await db.from(table).delete().eq("chapter_id", chapterId).eq("source_path", job.source_path).eq("status", "draft"));
      }
      check(await db.from("ai_concepts").delete().eq("chapter_id", chapterId));
      const base = { tutorial_id: job.tutorial_id, chapter_id: chapterId };
      const published = newItemStatus(new Date());
      if (result.concepts.length) {
        check(await db.from("ai_concepts").insert(result.concepts.map((c) => ({ ...base, name: c.name, summary: c.summary, source_page: c.source_page }))));
      }
      if (result.questions.length) {
        check(
          await db.from("ai_questions").insert(
            result.questions.map((q) => ({
              ...base,
              source_path: job.source_path,
              stem: q.stem,
              options: q.options,
              correct_index: q.correct_index,
              explanation: q.explanation,
              difficulty: q.difficulty,
              source_page: q.source_page,
              needs_answer_check: q.involves_calculation,
              ...published,
            })),
          ),
        );
      }
      if (result.flashcards.length) {
        check(
          await db.from("ai_flashcards").insert(
            result.flashcards.map((f) => ({ ...base, source_path: job.source_path, front: f.front, back: f.back, source_page: f.source_page, ...published })),
          ),
        );
      }
    },

    async finish(jobId, finish) {
      check(
        await db
          .from("ai_jobs")
          .update({
            status: finish.status,
            error: finish.error ?? null,
            finished_at: new Date().toISOString(),
            locked_at: null,
            input_tokens: finish.inputTokens,
            output_tokens: finish.outputTokens,
          })
          .eq("id", jobId),
      );
    },

    async retry(jobId, runAfter, extra) {
      check(
        await db
          .from("ai_jobs")
          .update({
            status: "queued",
            run_after: runAfter.toISOString(),
            locked_at: null,
            ...(extra?.attempts !== undefined ? { attempts: extra.attempts } : {}),
            ...(extra?.error !== undefined ? { error: extra.error } : {}),
          })
          .eq("id", jobId),
      );
    },
  };
}
