# AI Study Aids Phase 2: Student Practice Tests Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Students who can see a published PDF practise with the questions a tutor approved, in a CBT-style test that is graded on the server.

**Architecture:** Migration 056 adds attempts and answers (students read only their own) and four security-definer RPCs: a question count, start, read and submit. The correct answers never reach the browser before submission: students still cannot select `ai_questions` (RLS from 055), and the read RPC returns answers only for a submitted attempt. The Next.js side is a card on the student tutorial page and one practice page per attempt.

**Tech Stack:** Supabase Postgres (RLS, plpgsql), Next.js 16 App Router (server components + server actions), Zod, node:test, pgTAP, Playwright.

**Spec:** Phase 1 plan `docs/superpowers/plans/2026-12-08-ai-study-aids-phase1.md` ("Not in Phase 1") and the owner's request: approved questions are "delivered to students as interactive practice tests".

## Global Constraints

- No migration is applied remotely, nothing is deployed, without the owner's explicit approval.
- Do not disable RLS. Policies use `(select auth.uid())` (test 750). Security-definer functions use `set search_path = pg_catalog, public`.
- Students never receive `correct_index` or `explanation` for an unsubmitted attempt.
- Only `status = 'approved'` questions of a tutorial the student can view (`can_view_tutorial`) are used.
- A test has 5–20 questions (default 10, fewer if fewer are approved).
- Attempts are limited to 30 per student per day ("You have reached today's practice limit. Try again tomorrow.").
- Copy is plain English; students see "Drafted with AI and checked by your tutor."
- The code must deploy safely before 056 is applied: the practice card is hidden when the RPC is missing.

## Review Focus

1. **A student submits twice or edits the request** (double click, replayed action). Expected: the second submit is refused; the score is never recomputed. Test: pgTAP "submitting again is refused".
2. **A question is rejected or edited after an attempt started.** Expected: grading uses the question as it is at submission; a deleted question counts as unanswered, never crashes. Test: pgTAP grade after edit.
3. **Someone reads another student's attempt** by guessing its id. Expected: refused with 42501. Test: pgTAP.
4. **A material is withdrawn mid-attempt.** Expected: submit still grades (the student already saw the questions), new attempts are refused. Test: pgTAP.
5. **Answers payload is malformed** (unknown question id, index out of range, not JSON). Expected: unknown ids ignored, bad indexes treated as unanswered, server action rejects non-objects. Test: unit `parseAnswers` + pgTAP.

---

### Task 1: Migration 056 and pgTAP 800

**Files:** Create `supabase/migrations/056_ai_practice.sql`, `supabase/rollback/056_ai_practice_down.sql`, `supabase/tests/database/800_ai_practice.test.sql`.

**Produces:**
- Tables `ai_practice_attempts (id, tutorial_id, user_id, question_ids uuid[] 1..20, started_at, submitted_at, score, total)` and `ai_practice_answers (attempt_id, question_id, position, chosen_index null, is_correct)`; RLS select-own only; no insert/update grants to `authenticated`.
- `ai_practice_count(p_tutorial uuid) returns integer`: approved questions if `can_view_tutorial`, else 0.
- `start_ai_practice(p_tutorial uuid, p_count integer default 10) returns uuid`: 42501 "You cannot practise with this material." / 22023 "There are no practice questions for this material yet." / 22023 daily limit message.
- `get_ai_practice(p_attempt uuid) returns jsonb`: `{tutorial_id, submitted, score, total, items:[{id, stem, options, chosen?, correct_index?, explanation?, source_page?, is_correct?}]}`; answers only when submitted; 42501 "This practice test is not yours." otherwise.
- `submit_ai_practice(p_attempt uuid, p_answers jsonb) returns jsonb` (same shape, submitted); 22023 "This practice test was already submitted."
- [ ] Steps: write pgTAP (tables + RLS, count, start rules, no answers before submit, grading, double submit, other user, withdrawn material, edited/deleted question, limit), see it fail, write migration, pass, full local suite, commit.

### Task 2: Practice feature module

**Files:** Create `src/features/ai-practice/{answers.ts,queries.ts,actions.ts}`, `src/features/ai-practice/__tests__/answers.test.ts`.
**Produces:** `parseAnswers(input): {ok:true, value: Record<uuid, number>} | {ok:false, error}`; `PracticeView` type matching `get_ai_practice`; `practiceSummary(tutorialId) → {count, lastScore: {score,total}|null} | null`; `getPractice(attemptId) → PracticeView | null`; actions `startPracticeAction(tutorialId)` → `{ok, attemptId}`, `submitPracticeAction(attemptId, answers)`.
- [ ] Steps: unit tests for `parseAnswers` (rejects non-object, drops non-uuid keys, keeps integers 0–5 only), fail, implement, pass, typecheck, commit.

### Task 3: Student UI

**Files:** Create `src/app/tutorials/[id]/practice/[attempt]/page.tsx`, `src/app/tutorials/_components/practice.tsx` (client: `PracticeCard`, `PracticeTest`); Modify `src/app/tutorials/[id]/page.tsx` (card).
- Card: "Practice questions" · "N questions checked by your tutor" · button "Start practice" · "Last score: S/T" · footnote "Drafted with AI and checked by your tutor."
- Test page: numbered questions with radio options (A–F), "Submit answers" (confirm when some are unanswered: "You have N unanswered questions. Submit anyway?"), then score "S out of T", each question marked Correct/Incorrect/Not answered, the correct option, explanation, "Page N", and "Practise again".
- [ ] Steps: implement, typecheck, lint, build, commit.

### Task 4: End-to-end and docs

**Files:** Modify `e2e/study-aids.spec.ts`; `docs/ops/AI_SETUP.md`, `docs/ops/MIGRATION_LEDGER.md`.
- e2e: after review, the admin adds a level-200 audience and publishes; a level-200 student (Paula) sees "Practice questions", starts, the page HTML contains no explanation text before submitting, answers, submits, sees a score and explanations; another student opening the attempt URL gets "Page not found".
- [ ] Steps: write, run in CI (workflow_dispatch), docs, commit, push.

## Not in Phase 2

Delivering study aids from **source-only** files (they cannot be published, and students only see published materials; needs an owner decision), flashcards with spaced repetition (Phase 3), analytics (Phase 4).
