# AI study aids: setup

Tutors can ask BLUEPRINT to draft practice questions (CBT) and flashcards from a PDF they uploaded.
Google Gemini writes them and they are published at once (students see them once the material
itself is published). Tutors can edit or remove any item afterwards.

Until the steps below are done, the feature stays hidden: the PDF form shows no AI checkboxes,
and the scheduler route records "not configured" and does nothing.

## How it works

1. A tutor uploads a PDF with **Make practice questions and flashcards with AI** ticked (or clicks
   **Make study aids** on the material's **Study aids** page). The database queues an *outline* job.
2. Every two minutes `pg_cron` calls `/api/cron/ai-jobs`, which runs at most two jobs.
   - Outline: a PDF of 60 pages or fewer becomes one chapter that is drafted straight away. A longer
     PDF is split into chapters (each at most 60 pages); the tutor chooses which ones to draft.
   - Chapter: Gemini reads those pages and returns key ideas, questions and flashcards. Every item is
     checked (length limits, exactly one correct option, page inside the chapter); bad items are dropped.
3. Every item that passes the checks is published straight away. Questions that involve a calculation
   are still marked **Check this answer** on the Study aids page so the tutor knows which to look at
   first. Drafts made before this change can be published with **Publish chapter**.
4. Failed calls retry after 5 and 10 minutes; after the third failure the job shows a short reason
   ("The AI service did not respond.", "The AI returned nothing usable." or "The file could not be read.").
5. A **daily limit** (default 40 jobs, `AI_DAILY_JOB_LIMIT`) caps cost: it counts jobs started in the last 24 hours, and further jobs wait until that count drops.

**Source only** materials (for example a textbook chapter) are read by the AI but can never be
published. Students cannot reach their study aids yet either, because practice (below) only covers
published materials; delivering study aids from source-only files is an open owner decision.

## Practice tests for students (phase 2, migration 056)

- A published PDF with approved questions shows a **Practice questions** card to the students who can
  see the material: the number of checked questions, the last score, and **Start practice**.
- A test has 10 questions picked at random from the approved ones (the database allows 5 to 20).
  Students may start at most **30 tests in 24 hours**.
- Before a test is submitted the browser only receives the question and its options: the correct
  answer and the explanation are added by the database after submission. Marking happens in the
  database, against the question as it is at that moment; a question deleted in between counts as
  not answered.
- Each test is visible only to the student who took it. Tutors and admins do not see students' scores
  in this phase.

## What is sent to Google

Only the PDF the tutor chose and the instructions for the drafts. No student data is sent. Uploaded
files are held by Gemini for about 48 hours and reused while more than an hour remains.

Use the **paid tier** (a Google Cloud project with billing turned on). On the unpaid tier Google may
use what is sent to improve its products; on the paid tier it does not.

## Owner steps (in order)

1. **Approve and apply migration 055** (`supabase/migrations/055_ai_study_aids.sql`). It adds two
   `tutorials` columns that default to `false`, six new `ai_*` tables with row-level security, and the
   job functions. It changes no existing rows. Rollback: `supabase/rollback/055_ai_study_aids_down.sql`
   (it refuses to run once approved study aids exist, so they are never lost silently).
   Then **approve and apply migration 056** (`supabase/migrations/056_ai_practice.sql`) for student
   practice tests. It adds two new tables (`ai_practice_attempts`, `ai_practice_answers`) with
   row-level security and four functions; it changes no existing tables or rows. Rollback:
   `supabase/rollback/056_ai_practice_down.sql` (it refuses once students have taken tests). Until 056
   is applied, the practice card simply does not appear.
2. **Create a Gemini API key** in Google AI Studio, on a project with billing enabled.
3. **Add to Vercel** (project `cess30`, *Production* only, never in chat or in code):
   - `GEMINI_API_KEY`: the key.
   - `GEMINI_MODEL`: the Gemini model to use (there is no built-in default on purpose; choose a
     current model that accepts PDF input and JSON output).
   - optional `GEMINI_FALLBACK_MODEL`: a second model, used only when Google says the main model is
     busy or failing (429, 500, 503, or too slow). Must also accept PDF input and JSON output.
   - optional `AI_DAILY_JOB_LIMIT` (whole number; default 40).

   Replies are streamed. A model moves straight on to the backup (no waiting between them) when Google
   answers 429, 500 or 503, or when no reply starts within 45 seconds (chapter lists) or 90 seconds
   (questions and flashcards; the model reads the pages and thinks before it writes). One model is
   given at most 150 seconds and both together 230 seconds, inside the 300-second function limit.
   If every model is busy, the job waits 3 minutes and tries again without using one of its 3 tries;
   after 2 hours of busy replies it stops with "Google's AI was busy for too long."
   Fixed instructions go in the model's system instruction. Chapter lists ask for a small thinking
   budget (faster); questions keep the model's normal thinking so answers stay correct. A model that
   does not accept a thinking budget is asked again without one.
   Then redeploy.
4. **Schedule the worker:** run `supabase/schedule_ai_jobs.sql` in the Supabase SQL editor. It uses the
   same Vault secrets as the notifications job.
5. **Check:** after a few minutes,
   `select finished_at, ok, details, error from scheduler_runs where job = 'ai_jobs' order by finished_at desc limit 5;`
   shows runs with `ok = true`. Then upload a short PDF and open its **Study aids** page.

To pause it: `select cron.unschedule('blueprint-ai-jobs');` (re-create it from the script later).
Removing `GEMINI_API_KEY` also stops it safely: runs are recorded as not configured.

## Technical notes

- SDK: `@google/genai` 3.6.1 (pinned). Confirmed from its bundled type definitions: `ai.files.upload`
  takes a `Blob` plus `config.mimeType` and returns a file with `name`, `uri`, `expirationTime` and
  `state` (`PROCESSING`, `ACTIVE` or `FAILED`); `ai.files.get({ name })` polls it;
  `ai.models.generateContent` takes `config.responseMimeType = "application/json"` and
  `config.responseJsonSchema`; the reply is `response.text`, and token counts are
  `usageMetadata.promptTokenCount` and `candidatesTokenCount`.
- The file URI is stored in `ai_sources.gemini_file_name`.
- Tests use a fake provider (`AI_FAKE_PROVIDER=1`, ignored on Vercel) that answers from
  `e2e/fixtures/ai-fake.json`.
- Code: `src/lib/ai/` (provider), `src/features/ai-study/` (worker, checks, review),
  `src/app/api/cron/ai-jobs/route.ts`, `src/app/admin/tutorials/[id]/study-aids/`.
