# AI Study Aids, Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When a tutor's PDF material finishes uploading, BLUEPRINT sends it to Google Gemini, splits it into chapters, and generates draft key concepts, CBT questions and flashcards per chosen chapter, which tutors review, edit, approve or reject. Students see nothing in Phase 1.

**Architecture:** A database trigger queues an `outline` job when a PDF with `ai_enabled` reaches `upload_status = 'uploaded'`. A `pg_cron` job calls `/api/cron/ai-jobs` every 2 minutes; the route claims one job, sends the PDF to Gemini (Files API, structured JSON output), validates the result with Zod and inserts drafts with the service role. Tutors pick chapters and review drafts on a new Study aids page under Tutor Studio; RLS limits every AI table to people who manage the tutorial.

**Tech Stack:** Next.js 16.4.6 (route handler, server actions), Supabase Postgres + RLS + pg_cron, Google Gemini API through the official JS SDK (`@google/genai`), Zod 4, pgTAP, Playwright.

**Spec:** The design agreed in chat on 2026-12-08 (summarised in "Decisions" below; this plan is its record).

## Decisions (the spec)

1. Trigger on a verified upload, never on a raw Storage event.
2. A queue table plus the existing cron pattern, not Supabase Edge Functions.
3. Phase 1 handles PDFs only (lecture notes, slides exported as PDF, textbooks). Image sets and videos come later.
4. Large documents are processed chapter by chapter: an `outline` job finds chapters and page ranges; the tutor selects chapters; one `chapter` job per selected chapter.
5. Every generated item carries a source page. Calculation questions are flagged "check this answer".
6. Everything is a draft until a tutor approves it. Nothing reaches students in Phase 1.
7. A material can be marked "source only": AI can read it, it can never be published to students.
8. Cost limits: at most 60 pages per chapter job, at most `AI_DAILY_JOB_LIMIT` jobs per 24 hours (default 40), at most 3 attempts per job.
9. Gemini key and model are server-only environment variables. Use the paid tier (owner decision, see Task 8).

## Global Constraints

- Migration `055_ai_study_aids.sql` is tested locally only. Applying it to production needs the owner's explicit approval after the usual explanation (why, changes, affected data, rollback).
- No secret in frontend code. `GEMINI_API_KEY` is read only in `src/lib/ai/gemini.ts`, which imports `server-only`.
- RLS stays on for every new table. New policies use `(select auth.uid())`, never a bare `auth.uid()` (enforced by `750_rls_initplan.test.sql`).
- Only the service role inserts generated content and changes job state.
- No existing rows change. The migration adds columns with defaults and new tables only.
- Do not hard-code a Gemini model ID. `GEMINI_MODEL` is required; if it or the key is missing, the worker records a skipped run and does nothing.
- Error text stored in the database or shown in the UI is a fixed, safe message (no model output, no stack, no key).
- Read the relevant guide in `node_modules/next/dist/docs/` before writing the route handler (AGENTS.md).
- Before writing `src/lib/ai/gemini.ts`, confirm against the current Gemini docs: the SDK package name, the file-upload call, the structured-output config field names, the PDF page and size limits, and the Files API retention period. The facts this plan assumes are listed in Task 4.
- Copy is plain English, consistent with existing Tutor Studio wording.

## Review Focus

1. **A PDF with no usable text or no table of contents** (scanned notes, slides). Expected: the outline falls back to page-range sections, never an error and never zero chapters. Test: `normalizeOutline` fallback tests, Task 3.
2. **Gemini returns malformed or partial JSON**, or an item with a wrong answer index. Expected: invalid items are dropped, valid ones kept, job succeeds if at least one item survived, else fails with "The AI returned nothing usable." Test: `parseChapterResult` tests, Task 3.
3. **The same job runs twice** (cron overlap, crash mid-run). Expected: a job is claimed by one run only; a job stuck in `running` for 15 minutes is reclaimed; drafts are not duplicated. Test: pgTAP claim tests, Task 1; worker replace-on-retry test, Task 5.
4. **A tutor withdraws or replaces the file while jobs are queued.** Expected: queued jobs for that tutorial are cancelled when `storage_path` changes; existing drafts stay for review but are marked from an older file. Test: pgTAP trigger test, Task 1.
5. **A tutor who does not manage this tutorial, or a student, reads or edits AI drafts.** Expected: nothing visible, every write refused. Test: pgTAP RLS tests, Task 1; e2e level isolation, Task 7.

---

## File Structure

| File | Responsibility |
| --- | --- |
| `supabase/migrations/055_ai_study_aids.sql` | Tables, RLS, triggers, RPCs |
| `supabase/rollback/055_ai_study_aids_down.sql` | Rollback |
| `supabase/tests/database/790_ai_study_aids.test.sql` | pgTAP |
| `supabase/schedule_ai_jobs.sql` | Cron job, run by hand per environment |
| `src/features/ai-study/schemas.ts` | Zod schemas + the JSON schemas sent to Gemini |
| `src/features/ai-study/normalize.ts` | Outline and chapter-result validation, pure functions |
| `src/features/ai-study/prompts.ts` | Prompt text builders, pure functions |
| `src/lib/ai/gemini.ts` | `AiClient` interface, Gemini implementation, fake for tests |
| `src/features/ai-study/worker.ts` | Claim, run and finish one job |
| `src/app/api/cron/ai-jobs/route.ts` | Cron entry point |
| `src/features/ai-study/actions.ts` | Server actions: start, choose chapters, review |
| `src/features/ai-study/queries.ts` | Reads for the Study aids page |
| `src/app/admin/tutorials/[id]/study-aids/page.tsx` + `_components/*` | Tutor UI |
| `src/lib/scheduler/record.ts` | Add `"ai_jobs"` to `SchedulerJob` |
| `docs/ops/AI_SETUP.md`, `docs/ops/MIGRATION_LEDGER.md`, privacy page | Docs |

---

### Task 1: Migration 055 with pgTAP

**Files:**
- Create: `supabase/migrations/055_ai_study_aids.sql`, `supabase/rollback/055_ai_study_aids_down.sql`, `supabase/tests/database/790_ai_study_aids.test.sql`

**Interfaces:**
- Produces (columns on `public.tutorials`): `ai_enabled boolean not null default false`, `ai_source_only boolean not null default false`. Authenticated may insert and update both (column grants), RLS as for other tutor columns.
- Produces tables (all RLS on; `select` for authenticated where `can_manage_tutorial(tutorial_id)`; all writes service_role unless stated):
  - `ai_jobs(id uuid pk, tutorial_id uuid fk cascade, kind text check in ('outline','chapter'), chapter_id uuid null fk ai_chapters cascade, status text check in ('queued','running','succeeded','failed','cancelled') default 'queued', attempts int default 0 check 0..3, source_path text not null, error text null, run_after timestamptz default now(), locked_at timestamptz, created_by uuid, created_at, finished_at, input_tokens int, output_tokens int)`; partial unique index on `(tutorial_id, kind, coalesce(chapter_id, uuid_nil))` where status in ('queued','running').
  - `ai_chapters(id, tutorial_id, position int, title text 1..200, first_page int, last_page int, page_span check last-first < 60, selected boolean default false, unique (tutorial_id, position))`. Authenticated may update `selected` only through `select_ai_chapters`.
  - `ai_concepts(id, tutorial_id, chapter_id, name 1..200, summary 1..1000, source_page int)`.
  - `ai_questions(id, tutorial_id, chapter_id, stem 1..1000, options jsonb (array of 2..6 non-empty strings, each ≤ 300), correct_index int (within options), explanation 1..1500, difficulty check in ('easy','medium','hard'), source_page int, needs_answer_check boolean default false, source_path text, status check in ('draft','approved','rejected') default 'draft', reviewed_by uuid, reviewed_at timestamptz, created_at)`.
  - `ai_flashcards(id, tutorial_id, chapter_id, front 1..300, back 1..1000, source_page, source_path, status, reviewed_by, reviewed_at, created_at)`.
  - `ai_sources(tutorial_id pk, source_path, gemini_file_name, expires_at)`: service_role only, no authenticated policy.
- Produces authenticated updates on `ai_questions` (`stem, options, correct_index, explanation, difficulty, status`) and `ai_flashcards` (`front, back, status`): RLS update policy `can_manage_tutorial(tutorial_id)`; trigger `ai_items_review_stamp` sets `reviewed_by = (select auth.uid())`, `reviewed_at = now()` whenever status changes and refuses status changes back to `draft`.
- Produces RPCs (security definer, `search_path = pg_catalog, public`, execute granted to `authenticated` unless stated):
  - `request_ai_outline(p_tutorial uuid) returns uuid`: requires `can_manage_tutorial`, `content_type = 'pdf'`, `upload_status = 'uploaded'`; sets `ai_enabled = true`; inserts a queued outline job (returns existing id if one is queued or running).
  - `select_ai_chapters(p_tutorial uuid, p_chapters uuid[]) returns int`: requires `can_manage_tutorial`; sets `selected`; queues a chapter job for each newly selected chapter with no succeeded job for the current `source_path`; returns jobs queued. Error 22023 if an id is not a chapter of this tutorial.
  - `claim_ai_job() returns setof ai_jobs` (service_role only): first marks `running` jobs with `locked_at < now() - interval '15 minutes'` as `queued` (or `failed` with error "Timed out." when `attempts = 3`); then `for update skip locked` takes the oldest queued job with `run_after <= now()`, sets `running`, `attempts + 1`, `locked_at = now()`, returns it.
  - `ai_jobs_today() returns int` (service_role only): jobs with `attempts > 0` and `created_at > now() - interval '24 hours'`.
- Produces triggers on `tutorials`:
  - `tutorials_ai_enqueue` (after update): when `upload_status` becomes `'uploaded'`, `content_type = 'pdf'` and `ai_enabled`, queue an outline job (`created_by = auth.uid()` or the tutorial's author).
  - `tutorials_ai_cancel` (after update): when `storage_path` changes, set queued and running jobs for that tutorial to `cancelled`.
  - `tutorials_source_only_guard` (before insert or update): refuse `status = 'published'` when `ai_source_only` (42501, "Source-only materials cannot be published.").
- Extends the `scheduler_runs.job` check to include `'ai_jobs'`.

- [ ] **Step 1: Write `790_ai_study_aids.test.sql`** with fixtures from the existing tutorial tests (an admin, two tutors at different levels, a verified student, one uploaded PDF tutorial managed by tutor A). Assertions:
  - `has_table` for the five public tables; `row_security_active` on each.
  - Student and tutor B: `select count(*)` from each AI table is 0 after the service role inserts one row of each.
  - Tutor A sees those rows; can update `ai_questions.stem` and set `status = 'approved'`; `reviewed_by` equals tutor A; setting `status = 'draft'` again throws.
  - Tutor A cannot insert into `ai_questions` (42501) and cannot update `ai_questions.tutorial_id` (42501, column grant).
  - `request_ai_outline` as tutor B throws 42501; as tutor A returns a uuid; calling it twice returns the same uuid.
  - `request_ai_outline` on a `video_link` tutorial throws 22023.
  - Setting `upload_status = 'uploaded'` on a fresh PDF tutorial with `ai_enabled = true` creates exactly one queued outline job; with `ai_enabled = false` creates none.
  - Changing `storage_path` sets the queued job to `cancelled`.
  - `select_ai_chapters` queues one job per new chapter, returns 0 when called again with the same ids, throws 22023 for another tutorial's chapter.
  - Inserting a chapter with `last_page - first_page = 60` throws 23514.
  - `ai_questions` with `correct_index = 4` and 4 options throws 23514.
  - `claim_ai_job` as authenticated throws 42501; as service role returns the oldest job, status `running`, attempts 1; a second call returns no row while only that job exists.
  - A `running` job with `locked_at = now() - interval '16 minutes'` and `attempts = 3` becomes `failed` on the next claim.
  - Publishing a tutorial with `ai_source_only = true` throws 42501 with the exact message.
  - Rollback check under `BLUEPRINT_ROLLBACK_TESTS` (same pattern as `780`, including `set constraints all immediate`).
- [ ] **Step 2: Run and see it fail.** `bash scripts/db-test-local.sh /abs/path/supabase/tests/database/790_ai_study_aids.test.sql`. Expected: fails on `has_table`.
- [ ] **Step 3: Write the migration and rollback.** The rollback refuses while any `ai_questions` or `ai_flashcards` row has `status = 'approved'`, then drops in reverse order and restores the `scheduler_runs` check.
- [ ] **Step 4: Run the whole local suite.** `bash scripts/db-test-local.sh`. Expected: all files pass, including `750_rls_initplan`, with and without rollback tests.
- [ ] **Step 5: Commit.** `git commit -m "AI study aids: migration 055 (queue, chapters, drafts, review RLS)"`

### Task 2: Schemas and prompts

**Files:**
- Create: `src/features/ai-study/schemas.ts`, `src/features/ai-study/prompts.ts`, `src/features/ai-study/__tests__/prompts.test.ts`

**Interfaces:**
- Produces:
  - `OutlineResult = { chapters: { title: string; first_page: number; last_page: number }[] }` with Zod `outlineSchema` and `outlineJsonSchema` (plain JSON Schema object for Gemini).
  - `ChapterResult = { concepts: { name; summary; source_page }[]; questions: { stem; options: string[]; correct_index; explanation; difficulty: "easy"|"medium"|"hard"; source_page; involves_calculation: boolean }[]; flashcards: { front; back; source_page }[] }` with `chapterSchema`, `chapterJsonSchema`. Length limits equal the table checks in Task 1.
  - `outlinePrompt(pageCount: number): string`
  - `chapterPrompt(c: { title: string; firstPage: number; lastPage: number }): string`. Asks for 5–10 concepts, 10–15 four-option questions with one correct answer, 10–15 flashcards; every item from pages `firstPage`–`lastPage` only; `source_page` is the printed PDF page index (1-based); set `involves_calculation` when the answer needs arithmetic; no content outside the document.
- [ ] **Step 1: Tests.** `chapterPrompt` contains `"pages 12 to 40"` for 12/40 and the title; `outlinePrompt(320)` contains `"320"`; `chapterSchema.safeParse` rejects `correct_index: 4` with 4 options and accepts a valid sample.
- [ ] **Step 2: Run, see failures.** `npm test`
- [ ] **Step 3: Implement.** Keep the JSON schemas to object/array/string/integer/boolean with `required` lists (no unions).
- [ ] **Step 4: Run, all pass.** `npm test`
- [ ] **Step 5: Commit.**

### Task 3: Normalising model output

**Files:**
- Create: `src/features/ai-study/normalize.ts`, `src/features/ai-study/__tests__/normalize.test.ts`

**Interfaces:**
- Consumes: Task 2 types.
- Produces:
  - `normalizeOutline(raw: unknown, pageCount: number): { title: string; firstPage: number; lastPage: number }[]`. Drops chapters outside `1..pageCount` or with `last < first`; sorts by `firstPage`; trims overlaps; splits any chapter longer than 60 pages into parts titled `"<title> (part n)"`; if nothing valid remains, returns sections of 30 pages titled `"Pages a–b"`.
  - `parseChapterResult(raw: unknown, range: { firstPage: number; lastPage: number }): { ok: true; value: ChapterResult; dropped: number } | { ok: false; error: "The AI returned nothing usable." }`. Parses each item separately; drops invalid items and items whose `source_page` is outside the range; trims whitespace; removes duplicate question stems (case-insensitive); `ok: false` when no question and no flashcard survived.
- [ ] **Step 1: Tests.**
  - `normalizeOutline(garbage, 95)` returns 4 sections: 1–30, 31–60, 61–90, 91–95.
  - A 150-page chapter becomes 3 parts of at most 60 pages.
  - Overlap `[1–20, 15–40]` becomes `[1–20, 21–40]`.
  - `parseChapterResult` with 3 questions (one with `correct_index: 9`, one with `source_page: 500`) keeps 1 and reports `dropped: 2`.
  - All items invalid → `{ ok: false, error: "The AI returned nothing usable." }`.
  - Non-object input (string, null) → `ok: false`.
- [ ] **Step 2–4: Fail, implement, pass** (`npm test`).
- [ ] **Step 5: Commit.**

### Task 4: Gemini client

**Files:**
- Create: `src/lib/ai/gemini.ts`, `src/lib/ai/__tests__/gemini.test.ts`
- Modify: `package.json` (add `@google/genai`, exact version pinned)

**Interfaces:**
- Produces:
  ```ts
  export type AiUsage = { inputTokens: number; outputTokens: number };
  export interface AiClient {
    uploadPdf(bytes: Uint8Array, displayName: string): Promise<{ fileName: string; expiresAt: Date }>;
    generateJson(fileName: string, prompt: string, jsonSchema: object): Promise<{ json: unknown; usage: AiUsage }>;
  }
  export function aiConfig(env?: NodeJS.ProcessEnv): { apiKey: string; model: string } | null; // null if either var missing
  export function geminiClient(config: { apiKey: string; model: string }): AiClient;
  export function fakeAiClient(responses: { outline: unknown; chapter: unknown }): AiClient; // tests and e2e only
  export function aiClientFromEnv(): AiClient | null; // fake when AI_FAKE_PROVIDER === "1" and VERCEL is unset; else gemini or null
  ```
- Facts to confirm in the current docs before coding (record what you found in `docs/ops/AI_SETUP.md`): SDK `@google/genai`; upload with `ai.files.upload`; generate with `ai.models.generateContent` and `config.responseMimeType = "application/json"` plus the schema field (`responseSchema` or `responseJsonSchema`); PDF limit believed to be 1,000 pages and 50 MB; Files API keeps files about 48 hours; usage counts in `usageMetadata`.
- [ ] **Step 1: Tests.** `aiConfig({})` is null; `aiConfig({GEMINI_API_KEY:"k"})` is null (model missing); `aiClientFromEnv` returns the fake only when `AI_FAKE_PROVIDER=1` and `VERCEL` unset; the fake returns the outline response for a prompt from `outlinePrompt` and the chapter response otherwise.
- [ ] **Step 2–4: Fail, implement, pass.** `gemini.ts` starts with `import "server-only"`. `generateJson` parses the text response with `JSON.parse` and throws `new Error("AiBadResponse")` on failure; network or API errors are rethrown as `new Error("AiRequestFailed")` so no provider text leaks.
- [ ] **Step 5: Commit.**

### Task 5: Worker and cron route

**Files:**
- Create: `src/features/ai-study/worker.ts`, `src/features/ai-study/__tests__/worker.test.ts`, `src/app/api/cron/ai-jobs/route.ts`, `supabase/schedule_ai_jobs.sql`
- Modify: `src/lib/scheduler/record.ts` (`SchedulerJob` adds `"ai_jobs"`)

**Interfaces:**
- Consumes: Tasks 1–4. Reads the PDF bytes with the admin Supabase client (`storage.from("tutorial-files").download`) or an R2 GET through `r2SignedUrl(config, { method: "GET", key, expiresIn: 300 })`, by `storage_provider`.
- Produces: `runOneAiJob(deps: { db: SupabaseClient; ai: AiClient; now?: () => Date; dailyLimit: number }): Promise<{ outcome: "idle" | "limit" | "succeeded" | "failed" | "retry"; jobId?: string }>`.
  - Calls `ai_jobs_today()`; at or over `dailyLimit` returns `limit` without claiming.
  - Claims with `claim_ai_job()`; none → `idle`.
  - Job's `source_path` differs from the tutorial's current `storage_path` → mark `cancelled`, return `succeeded`.
  - Reuses `ai_sources.gemini_file_name` when same `source_path` and `expires_at > now + 1 hour`; else downloads and uploads, then upserts `ai_sources`.
  - Outline: `normalizeOutline`, then in one transaction-like sequence delete chapters that have no generated items and insert new ones (keep chapters with items). If `page_count ≤ 60`, mark the single chapter selected and queue its job through the service role.
  - Chapter: `parseChapterResult`; delete this chapter's `draft` questions, flashcards and concepts for this `source_path` (retry safety), then insert; `needs_answer_check = involves_calculation`.
  - Success: `succeeded`, `finished_at`, token counts. Failure: if `attempts < 3`, back to `queued` with `run_after = now + 5 minutes × attempts`, outcome `retry`; else `failed` with the safe message ("The AI service did not respond." for `AiRequestFailed`, "The AI returned nothing usable." for parsing, "The file could not be read." for download errors).
- Route: `POST /api/cron/ai-jobs`, `runtime = "nodejs"`, `maxDuration = 300` (check the Next.js guide and the Vercel plan limit first), `isAuthorizedCron` check, `aiClientFromEnv()` null → `recordSchedulerRun("ai_jobs", started, { ok: true, details: { skipped: "not_configured" } })`. Runs up to 2 jobs per call while under 240 seconds elapsed. Records a scheduler run like the notifications route.
- `schedule_ai_jobs.sql`: job `blueprint-ai-jobs`, `*/2 * * * *`, same Vault secrets with `replace(..., '/api/cron/notifications', '/api/cron/ai-jobs')`.
- [ ] **Step 1: Tests with `fakeAiClient` and an in-memory db stub** following the existing notification worker tests: idle, limit, outline success with 3 chapters, short document auto-selects one chapter, chapter success inserts items with `needs_answer_check`, retry after `AiRequestFailed` sets `run_after` 5 minutes later, third failure becomes `failed` with the safe message, re-running a chapter job does not duplicate drafts, stale `source_path` cancels.
- [ ] **Step 2–4: Fail, implement, pass.** Also a route test: missing or wrong bearer → 401.
- [ ] **Step 5: Commit.**

### Task 6: Tutor UI: Study aids page

**Files:**
- Create: `src/features/ai-study/actions.ts`, `src/features/ai-study/queries.ts`, `src/app/admin/tutorials/[id]/study-aids/page.tsx`, `src/app/admin/tutorials/[id]/study-aids/_components/{chapter-picker,question-review,flashcard-review}.tsx`
- Modify: `src/app/admin/tutorials/_components/material-form.tsx` (two checkboxes on PDF materials), `src/app/admin/tutorials/[id]/page.tsx` (link "Study aids"), `src/features/tutorials/schema.ts` (`ai_enabled`, `ai_source_only` booleans)

**Interfaces:**
- Consumes: Task 1 RPCs and grants (user Supabase client, so RLS applies).
- Produces server actions (each returns `{ ok: true } | { ok: false; error: string }` and calls `revalidatePath` for the page):
  - `startStudyAidsAction(tutorialId)` → `request_ai_outline`.
  - `chooseChaptersAction(tutorialId, chapterIds: string[])` → `select_ai_chapters`.
  - `reviewQuestionAction(id, { decision: "approved" | "rejected"; edits?: { stem; options; correct_index; explanation; difficulty } })`, validated with the Task 2 Zod item schema.
  - `reviewFlashcardAction(id, { decision; edits?: { front; back } })`.
  - `approveChapterDraftsAction(tutorialId, chapterId)` approves every draft question and flashcard in the chapter except those with `needs_answer_check` (those stay for individual review).
- Copy and behaviour:
  - Material form (PDF only): checkbox "Make practice questions and flashcards with AI" (default checked when `aiConfig()` is set on the server, hidden otherwise) and checkbox "Source only: students never see this file". Help text: "The file is sent to Google Gemini to create drafts. Only you and other managers see the drafts until you approve them."
  - Study aids page states: not started (button "Make study aids"), "Finding chapters…", chapter list with checkboxes, page ranges and per-chapter status (Waiting, Working, Ready to review, Failed: <safe message>, with "Try again"), review list.
  - Question card: stem, four options with the correct one marked, explanation, difficulty, "Page N", badge "Check this answer" when flagged, buttons "Approve", "Edit", "Reject".
  - Counts at the top: "N questions and M flashcards waiting for review".
  - Page auto-refreshes every 15 seconds while any job is queued or running (`router.refresh` on an interval, cleared when none).
- [ ] **Step 1: Unit tests** for the action input validation (rejects 5 options with `correct_index` 5, accepts a valid edit) and for `approveChapterDraftsAction` skipping flagged questions (with a stubbed client).
- [ ] **Step 2–4: Fail, implement, pass.** Then `npm run typecheck && npm run lint && npm run build`.
- [ ] **Step 5: Commit.**

### Task 7: End-to-end test

**Files:**
- Create: `e2e/study-aids.spec.ts`, `e2e/fixtures/ai-fake.json`
- Modify: `.github/workflows/*.yml` e2e job env: `AI_FAKE_PROVIDER=1`, `GEMINI_MODEL=fake`, `AI_DAILY_JOB_LIMIT=40`

**Interfaces:**
- Consumes: the e2e seed users, `makePdf` or an existing small PDF fixture, `signIn` from `e2e/support/auth.ts`. The test triggers the worker by POSTing to `/api/cron/ai-jobs` with the CI `CRON_SECRET`.
- [ ] **Step 1: Write the test.**
  - Tutor uploads a 3-page PDF with "Make practice questions…" checked; the page says "Finding chapters…".
  - POST the cron route twice; reload; the chapter "Pages 1–3" shows "Ready to review" and "15 questions and 12 flashcards waiting for review" (counts from the fixture).
  - Approve one question, reject one, edit one stem; reload; the counts drop by 3 and the edit is kept.
  - A flagged question has "Check this answer" and is left by "Approve all in chapter".
  - A student at the same level opens the tutorial: no Study aids link, and `/admin/tutorials/<id>/study-aids` redirects away.
  - "Source only" material: the Publish button is refused with "Source-only materials cannot be published."
- [ ] **Step 2: Run locally against the CI stack** (`npx playwright test e2e/study-aids.spec.ts --trace off`). Expected: pass.
- [ ] **Step 3: Commit.**

### Task 8: Docs, privacy and release preparation

**Files:**
- Create: `docs/ops/AI_SETUP.md`
- Modify: `docs/ops/MIGRATION_LEDGER.md` (055 row, "not applied"), `docs/ops/RUNBOOK.md` (scheduled jobs table), the privacy page (one paragraph: tutor materials marked for AI are sent to Google Gemini; students' personal data is never sent), `docs/ops/SECRETS_ROTATION.md` (name `GEMINI_API_KEY`, no value)

- [ ] **Step 1: Write `AI_SETUP.md`:** create a Gemini API key on a billing-enabled Google Cloud project (paid tier, so Google does not use the materials to improve its products), add `GEMINI_API_KEY` and `GEMINI_MODEL` in Vercel (Production only), optional `AI_DAILY_JOB_LIMIT`, run `supabase/schedule_ai_jobs.sql`, check the admin scheduler card shows "ai_jobs". Include the confirmed SDK facts from Task 4.
- [ ] **Step 2: Full verification.** `npm run typecheck && npm run lint && npm test && npm run build` and `bash scripts/db-test-local.sh`. All pass.
- [ ] **Step 3: Commit, push, open the pull request.** Then stop: ask the owner to approve migration 055 (explaining why, the changes, that no existing rows change, and the rollback), to add the two Vercel variables, and to run the schedule script.

---

## Not in Phase 1

Student practice tests and server-side grading (Phase 2), flashcard study with spaced repetition (Phase 3), image sets and slides as PPTX, analytics (Phase 4).
