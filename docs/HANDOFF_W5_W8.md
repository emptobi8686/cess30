# Handoff: remaining workstreams W5–W8

Updated: 2026-12-06 (UTC)

This handoff lets the next agent finish the BLUEPRINT transformation plan. W0–W8 are shipped to production, and the empty `library` storage bucket has been deleted at the owner's request. Nothing in the plan remains.

The user's standing instruction is **"complete the remaining phases and deploy after"**. For each workstream that means:

1. Open its own PR with tests.
2. Get CI green.
3. Apply its migration to production.
4. Merge.
5. Verify production.

**W8 is destructive: confirm with the user immediately before applying it**, even with that instruction in place.

---

## 1. Where things stand

| Workstream | State | Production migration | PR |
| --- | --- | --- | --- |
| W0–W3 | Shipped | up to `046_academic_calendar` | merged |
| W4 Tutors and Learn page | Shipped. Live deploy Ready; no runtime errors after release | `047_tutor_capability` applied | [#10](https://github.com/emptobi8686/cess30/pull/10), merged as `2f6aeaa` |
| W5 Tutorial reviewers, problem reports, Workspace menu | Shipped. All CI green; live deploy Ready; no runtime errors after release | `048_reviewers_and_reports` applied | [#11](https://github.com/emptobi8686/cess30/pull/11), merged as `f6ac111` |
| W6 Notifications matrix and scheduler health | Shipped. Master CI green; live deploy Ready; scheduler recording successful runs every minute | `049_notification_matrix` applied | [#12](https://github.com/emptobi8686/cess30/pull/12), merged as `1a4cc74` |
| W7 Privacy and operations | Shipped. All CI green; live deploy Ready; `/api/health` returns 200; no runtime errors | `050_leaderboard_privacy`, `051_rls_initplan` applied | [#13](https://github.com/emptobi8686/cess30/pull/13), merged as `fe9aaf6` |
| W8 Library phase L2 (drop tables) | Shipped with the owner's explicit approval (2026-12-07). The empty `library` bucket was deleted afterwards at the owner's request | `052_retire_library` applied | [#14](https://github.com/emptobi8686/cess30/pull/14) |

**Fixed IDs:**
- Supabase project: `keshrmnrobarrdkhyqjt`
- Vercel project: `prj_dG5Vb5kfXDIwYPr5zwtgyH4au0hK`, team `team_MDhuoF5VuVEDiXb7OWnmyyyL`
- Production URL: cess30.vercel.app
- Repository: `emptobi8686/cess30`
- Working branch: `claude/upbeat-lovelace-rot6of` (push to no other branch)

---

## 2. W5 (done)

Shipped in [PR #11](https://github.com/emptobi8686/cess30/pull/11):
- The `tutorial_reviewer` capability, scoped to one level.
- `problem_reports`, written only through `report_problem` and `resolve_problem_report`.
- Pages: `/settings/report` and `/admin/reports`.
- The merged Workspace menu.

Closing a report confirms through the app-wide toast (`useAnnouncedActionState`), because the closed report leaves the Open list. Reuse that pattern for any form that disappears after it succeeds.

**Per-phase release steps** (as done for W4 and W5):
1. CI green.
2. Grep the migration for `drop table`, `truncate` and `delete from`.
3. Apply it with `mcp__Supabase__apply_migration`, then spot-check the new objects with `execute_sql`.
4. Squash-merge via `gh api -X PUT .../pulls/<n>/merge`.
5. Sync the branch:
   ```bash
   git fetch origin master && git merge --no-edit FETCH_HEAD && git push
   ```
6. Check that `list_deployments` (production) is READY and `get_runtime_errors` (15m) is empty.

**Known flaky test:** `e2e/avatar.spec.ts` (the 4.5 MB upload) fails intermittently on CI with the same code. It failed on the W5 master run and on PR #12, and passed on master after the W6 merge. The cause hasn't been found yet; it isn't related to W5 or W6.

## 3. W6 (done): notifications matrix and scheduler health (P1)

**Goal:** each event in the matrix notifies only its audience, once; unchanged saves send nothing; the scheduler's last run shows on the admin overview.

**Events to cover:**

| Event | Recipients | Notes |
| --- | --- | --- |
| Lecture cancelled, moved or room changed | Students in that offering/level (existing audience functions) | Only when time/room/status actually changes. Show "N students affected" before saving |
| Calendar event published, moved or cancelled (W3) | Event audience | Reason already recorded in `academic_calendar_history` |
| Quest published | Quest audience | |
| Quest submission approved or rejected | The submitter | Include outcome and XP |
| Tutorial published | Tutorial audience | Including tutor self-publish (W4) |
| Quest due in 48 hours | Audience members who haven't submitted | Scheduled job |

**Where things are now:**
- Existing type constraint (`supabase/migrations/013_notifications.sql:9`): `notification_type in ('lecture_reminder','study_reminder','announcement','system')`. `source_type` has a matching constraint.
- W6 needs a migration (049) that widens both constraints.
- Deduplication: `notifications.dedupe_key` is globally unique. Reminder keys embed the user id. Use keys such as `quest_decision:<submission>:<status>` and `lecture_change:<history row id>:<user>`, so repeated saves don't send twice.
- Delivery code:
  - `src/lib/notifications/` (`rows.ts` holds pure, testable helpers; `delivery.ts` is server-only).
  - Cron route: `src/app/api/cron/notifications`.
  - Scheduled by `supabase/schedule_notifications.sql` (pg_cron calling the route every minute).
- Essential notifications (quest decisions, cancellations) must not be mutable in `notification_preferences`. Enforce this in the database or in the preference action, not only in the UI.
- **Scheduler health:** record each cron run (start, finish, counts, error) in a small table that only the service role can write. Show "Last run N min ago / failing" on the admin overview (`src/app/admin/page.tsx`).

**Tests:**
- pgTAP: recipients per event, no duplicate on a second identical save, no notification on an unchanged save.
- Unit tests for the pure helpers.
- e2e: admin overview shows scheduler status.

---

## 4. W7: privacy and operations (P0 before the student pilot)

| Item | What to do |
| --- | --- |
| Privacy policy | A `/privacy` page, linked from sign-in and registration. **Don't invent legal or academic facts:** cover only what the app actually stores (profile, matric number, timetable data, quest evidence files, push subscriptions, problem reports). Leave contact and retention placeholders for the user to fill in. |
| Report a problem | **Done in W5.** Just link it from the privacy page and footer. |
| Leaderboard display names | A per-student preference (full name / initials / hidden). The leaderboard RPC (see `021_get_leaderboard_fix`) must apply it on the server. Default to initials unless the user decides otherwise. Needs a migration. |
| `NEXT_PUBLIC_SITE_URL` | Check it's set to the production URL in Vercel. Use `mcp__Vercel__filter_project_envs` and never print values. Set it with `create_project_env` / `edit_project_env` if it's missing. |
| Supabase advisor fixes | Run `mcp__Supabase__get_advisors` (security, then performance). Fix the real findings in a migration. Don't weaken RLS. |
| Uptime check | A lightweight `/api/health` route (DB ping with no data, no secrets) plus instructions for an external monitor. Don't sign up for services on the user's behalf. |
| Deploy runbook | `docs/ops/RUNBOOK.md`: deploy, migration order, rollback scripts in `supabase/rollback/`, secrets rotation (link `docs/ops/SECRETS_ROTATION.md`), and incident steps. |

Also update `docs/ops/MIGRATION_LEDGER.md` with 047, 048 and the new migrations.

---

## 5. W8: Library phase L2 (P2, destructive; **ask the user first**)

Phase L1 is done: Library is removed from the app (decision `docs/decisions/0005-library-retirement-and-transformation-decisions.md`). The data still exists: **1 draft resource and 1 audience row**, with no files, bookmarks, reports or downloads.

1. **Export** the draft resource and its audience row to `docs/archive/library-export.json` (read-only SQL via `mcp__Supabase__execute_sql`). Commit it.
2. **Check the `library` storage bucket** is empty: `select count(*) from storage.objects where bucket_id = 'library'`.
3. **Write the migration** (next free number). It:
   - drops the 6 tables: resources, files, audiences, bookmarks, reports, access log;
   - drops the 4 functions: `can_view_library_resource`, `can_manage_library_resource`, `managed_library_resource_ids`, `search_library`;
   - takes `library_resource_audiences` out of `replace_audiences` (which was redefined in 047, so start from that version).

   Also write a rollback script and remove the `500_library` pgTAP test in the same PR.
4. **Stop and ask the user** for explicit confirmation before applying to production. Show them the exported rows and the drop list.
5. Delete the bucket last, and only with approval.

---

## 6. Working conventions (keep these)

**Security and data rules (the user's rules):**
- **Never print** secrets, service-role keys, OAuth secrets, database credentials or tokens.
- **Don't invent** academic information or test results.
- Never weaken RLS or self-review protections.
- AI-generated videos stay blocked.
- Don't expose student personal data.
- No model identifiers in commits, PRs or code.

**GitHub and git:**
- GraphQL is refused, so use `gh api` REST only.
- Subscribe to PR activity after opening a PR. Bot comments from **ECC Tools** are generic and need no action.
- curl to production is blocked; use `mcp__Vercel__web_fetch_vercel_url`.
- Commit trailer:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01B1faBqV8cMBRfzwNpctNWk
  ```
- PR body ends with:
  ```
  🤖 Generated with [Claude Code](https://claude.com/claude-code)

  https://claude.ai/code/session_01B1faBqV8cMBRfzwNpctNWk
  ```

**Local checks:**
- `npx tsc --noEmit`. After adding routes, run `npx next typegen`; if types are stale, run `rm -rf .next/dev/types` first.
- `npm run lint`.
- `npm test`: node:test via tsx, **not vitest**. Don't use `assert.partialDeepStrictEqual`.
- `bash scripts/db-test-local.sh [files]` runs pgTAP. Helpers: `tests.create_user`, `authenticate_as`, `as_postgres`, `make_admin`, `set_verification`. Rollback checks are gated by `BLUEPRINT_ROLLBACK_TESTS`.

**UI harness:**
1. `node scripts/ui-harness/mock-supabase.mjs &`
2. Start the app against the mock:
   ```bash
   NEXT_PUBLIC_FEATURE_TUTORIALS=true NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_ANON_KEY=mock SUPABASE_SERVICE_ROLE_KEY=mock NEXT_PUBLIC_SITE_URL=http://localhost:3100 npx next dev -p 3100
   ```
3. `node scripts/ui-harness/check-viewports.mjs http://localhost:3100 <out> --shots --only=/path`

**e2e:**
- Seeded users (all `@e2e.test`): admin, verified, placed (level 200), carry (level 300), pending.
- State-changing tests run only on `chromium-desktop`.
- In Playwright, `getByLabel` matches substrings unless you pass `{ exact: true }`.

**UI rules:**
- For a link styled as a button, use `ButtonLink` (`src/components/ui/button-link.tsx`). `Button` with `nativeButton={false}` gets `role="button"`, which breaks link semantics and tests.
- This is Next.js 16: middleware lives in `src/proxy.ts`. Read `node_modules/next/dist/docs/` before using unfamiliar APIs (see `AGENTS.md`).
