# Remote Migration Ledger

**Status: CAPTURED 2026-12-06. Remote is at 049; 050 and 051 are applied with the W7 release.**

The remote Supabase project was not reachable from the implementation session
(the Supabase connector listed no projects), so the ledger below has not been captured yet.

## Procedure (operator, read-only)

```bash
supabase link --project-ref <project-ref>
```

```bash
supabase migration list
```

Paste the full Local/Remote table below, with date and operator name.

## Captured ledger

| Date | Operator | Output |
|---|---|---|
| 2026-11-23 | Claude session (Supabase connector, owner-approved) | Before: remote at `013` (001–013 applied; 014/018/019 never applied, as predicted). Data: 1 profile, 7 courses, 1 role, no announcements/lectures/quests. |
| 2026-11-23 | same | Applied `014`–`038` in order, one transaction each, no errors. Versions renumbered from connector timestamps to `014`…`038` so `supabase migration list` matches the repo. |
| 2026-11-23 | same | Post-checks: every public table has RLS; no legacy admin-only policies left on courses/offerings/lectures/announcements/quests; all courses and profiles have `department_id`; backfill queued 1 review item (`profile_no_matric`). No academic session exists yet, so no placements were created. |
| 2026-11-24 | same | Scheduler set up (not a migration): `pg_cron` and `pg_net` enabled; Vault secrets `notifications_app_url` (https://cess30.vercel.app/api/cron/notifications) and `notifications_cron_secret`; job `blueprint-notification-dispatch` every minute. `040_tutorials` NOT applied (owner declined for now). |
| 2026-11-24 | same | `041_level_claims_count` (a requested level counts for level content) and `042_profile_backfill` (profiles for pre-030 accounts) applied to remote 2026-11-24 (recorded as versions `041`, `042`), ahead of the still-unapplied `040`. |
| 2026-11-25 | same | `043_quest_evidence_files` (photo/PDF quest evidence, own-folder uploads) applied to remote 2026-11-25 (recorded as version `043`). |
| 2026-11-24 | same | Applied `039_library` (version renumbered to `039`). Checks: `library` bucket private, 0 storage policies on it, all `library_*` tables have RLS, `search_library` runs. |
| 2026-12-05 | Claude session (Supabase connector, owner-approved) | `040_tutorials` applied (recorded as `040`). |
| 2026-12-05 → 06 | same | `044`–`049` applied through the connector, which recorded them under timestamp versions (`20261205211526_044_quest_resubmission` … `20261206185856_049_notification_matrix`). The names keep the repository number; `supabase migration list` shows these as remote-only timestamps, which is expected. |
| 2026-12-06 | same | `049_notification_matrix` checks: 5 functions present, `scheduler_runs` has RLS, 3 new preference columns, lecture `version`/`changed_at` and trigger present. Scheduler recorded 149 successful runs, none failed, in the first 2.5 hours. |
| 2026-12-07 | same | W7: `050_leaderboard_privacy` and `051_rls_initplan` applied (`20261207060916`, `20261207060931`). Checks: `profiles.leaderboard_display` present (default `initials`), `name_initials` and `set_leaderboard_display` present, 0 of 107 public policies use a bare `auth.uid()`. |
| 2026-12-07 | same, with the owner's explicit approval for the destructive change | W8: `052_retire_library` applied (`20261207062902`). Checks: 0 `library_*` tables and 0 Library functions remain, `replace_audiences` has no Library branch, the empty `library` bucket was kept at first. The removed rows are archived in `docs/archive/library-export.json`. |
| 2026-12-07 | same, owner asked for it | Deleted the empty `library` storage bucket (0 objects). Supabase blocks direct deletes from storage tables; the delete ran with `storage.allow_delete_query` set for that one transaction only, and only if the bucket had no objects. Buckets left: `profile-pictures`, `quest-evidence`. |
| 2026-12-07 | same, owner approved ("Proceed") | Tutorials: `053_tutorial_materials` applied (`20261207113419`). 0 tutorials existed, nothing deleted. Checks: 10 new `tutorials` columns and `tutorial_progress.last_page` present, private `tutorial-files` bucket (public = false), 3 `tutorial_files_*` storage policies, 3 triggers (`tutorials_storage_guard`, `tutorials_upload_gate`, `tutorials_notify_author`), 4 functions (`tutorial_file_owner`, `can_read_tutorial_file`, `can_write_tutorial_file`, `tutorial_authors`), RLS still on. Security advisor: no new finding types; the new SECURITY DEFINER helpers are in the intentional list (each checks `can_view_tutorial`/`can_manage_tutorial`). Buckets now: `profile-pictures`, `quest-evidence`, `tutorial-files`. |
| 2026-12-07 | same, owner approved ("Apply") | Tutorial image sets: `054_tutorial_images` applied (`20261207165444`). Before: 4 tutorials, all PDFs; after: the same 4, unchanged, nothing deleted. Checks: `tutorial_images` has RLS with 1 select policy, signed-in users cannot insert into it or call `tutorial_images_reorder`, triggers `tutorial_images_guard` and `tutorial_images_sync` present, `tutorial-files` bucket still private and now accepts PDF, JPEG, PNG and WebP, 3 `tutorial_files_*` storage policies. Security advisor: no new finding types, and none of the new functions are callable by `authenticated`. |
| 2026-12-08 | Claude session, written and tested locally only | AI study aids: `055_ai_study_aids` (rollback `supabase/rollback/055_ai_study_aids_down.sql`). **Applied 2026-12-09** with the owner's approval (remote version `20261209120506`). Adds two `tutorials` columns (default `false`, so existing rows read as before), six new `ai_*` tables with RLS, and the job functions; changes no existing rows. Local pgTAP: `790_ai_study_aids` 39/39. |
| 2026-12-09 | Claude session, written and tested locally only | AI practice tests: `056_ai_practice` (needs 055 first; rollback `supabase/rollback/056_ai_practice_down.sql`). **Applied 2026-12-09** with the owner's approval (remote version `20261209120551`); afterwards all eight `ai_*` tables showed RLS on and no existing tutorial had AI switched on. Adds two new tables (`ai_practice_attempts`, `ai_practice_answers`) with RLS and select-own policies, and the functions `ai_practice_count`, `start_ai_practice`, `get_ai_practice`, `submit_ai_practice`; changes no existing tables or rows. Local pgTAP: `800_ai_practice` 30/30; full local suite 585/585. |

## Static evidence (recorded 2026-11-23)

Migrations `014`, `018` and `019` contain PostgreSQL syntax errors
(`CREATE POLICY IF NOT EXISTS`; an unescaped `\'` literal). A migration that fails to
parse cannot have been applied as written, so the remote ledger is expected to stop at `013`.
| 2026-12-09 | Claude session, written and tested locally only | Automatic enrolment, practice from the current file, audience reach: `057_auto_enrolment_and_reach` (rollback `supabase/rollback/057_auto_enrolment_and_reach_down.sql`). **Applied 2026-12-09** with the owner's approval (remote version `20261209145657`). Before applying, the backfill would have added 0 rows (70 active enrolments already existed); afterwards there were still 70, both triggers and the three new functions were present, and `anon` cannot call `audience_reach`. Adds two triggers (confirmed placement → core enrolments at that level in that session; new offering → enrol that level's confirmed students), a one-time backfill that only inserts enrolments (`on conflict do nothing`; never drops, deletes or reactivates), restricts `ai_practice_count`/`start_ai_practice` to questions whose `source_path` is the material's current file, and adds `audience_reach(jsonb)` (staff/admin only, returns a count). The rollback keeps every enrolment created. Local pgTAP: `810_auto_enrolment_and_reach` 19/19; full local suite passes; four older tests now tolerate the automatic enrolment (`on conflict do nothing`) and `220_placements` expects it. |
| 2026-12-09 | Claude session, written and tested locally only | Level-200 self-verification: `058_level200_auto_verify` (rollback `supabase/rollback/058_level200_auto_verify_down.sql`). **Applied 2026-12-09** with the owner's approval (remote version `20261209154555`); afterwards the trigger was present and counts were unchanged (10 verified, 2 pending, 10 placements, 70 enrolments). The first time a profile receives a 9-digit matric number starting 250402 or 260402 it is verified (history note "Automatic: level 200 matric number") and placed, confirmed, at level 200 for the current session (new placement source `auto_matric`; 057 then enrols them). Other numbers and resubmissions after rejection still go to an administrator. `request_placement('200')` now requires a level-200 matric number. Changes no existing rows (no pending profile has such a number). Local pgTAP: `820_level200_auto_verify` 24/24; full local suite passes. |

## Advisor notes after 038 (2026-11-23)

- `authenticated` can execute ~44 SECURITY DEFINER RPCs: intentional; each checks the caller inside (auth.uid(), is_admin, has_capability).
- `public.rls_auto_enable()` is executable by `anon`: not created by this repository (likely the dashboard's auto-RLS event trigger). Review in the dashboard; revoke EXECUTE from anon if not needed.
- Pre-existing: `push_subscriptions` has RLS with no policies (service-role only by design), `citext` extension in `public`, leaked-password protection disabled in Auth settings.

## Advisor review for W7 (2026-12-06)

- **Fixed:** `auth_rls_initplan` (44 policies). `051_rls_initplan` rewrites `auth.uid()` as `(select auth.uid())`; the rules are unchanged. `750_rls_initplan.test.sql` fails if a new policy uses a bare `auth.uid()`.
- **Reviewed, intentional:** 66 SECURITY DEFINER functions callable by `authenticated`. Every function that changes data checks the caller. The read-only ones without a caller check (`offering_for`, `semester_for_date`, `quest_is_open`, `quest_level`) return reference values only; `popular_tutorials` and `tutorial_engagement` filter by `can_view_tutorial` / `can_manage_tutorial`, and `popular_tutorials` returns nothing until 5 students have completed tutorials.
- **By design:** `push_subscriptions` has RLS with no policies (service role only).
- **Owner action:** turn on leaked-password protection (Supabase dashboard → Authentication → Passwords). It is a project setting, not SQL.
- **Deferred:** `citext` in `public`. Moving it changes how functions with `search_path = pg_catalog, public` resolve the type, so it needs its own change and tests.
- **Informational, not changed:** 97 foreign keys without covering indexes (mostly `created_by`/`updated_by` audit columns, never filtered on), 22 unused indexes on small tables, 12 tables with more than one permissive policy for a role (admin and own-row policies kept separate on purpose). The `library_*` findings go away with W8.
| 2026-12-09 | Claude session, written and tested locally only | Administrator self-publish: `059_admin_self_publish` (rollback `supabase/rollback/059_admin_self_publish_down.sql`). **Applied 2026-12-09** with the owner's approval (remote version `20261209164209`); afterwards both functions held the new rule and published tutorials were unchanged (7). At the owner's request an administrator may publish their own tutorial without a second reviewer, to any audience, through `self_publish_tutorial` (still author-only, still needs an audience, still refused for AI-written and source-only materials; recorded as "Published without review by an administrator."). `tutorials_publication_gate` accepts that self-publish. Tutors' rules and reviews of other people's work are unchanged. Changes no existing rows. Local pgTAP: `830_admin_self_publish` 9/9; full local suite 638/638. |
| 2026-12-09 | Claude session, written and tested locally only | Student flashcards: `060_student_flashcards` (rollback `supabase/rollback/060_student_flashcards_down.sql`). **Applied 2026-12-09** with the owner's approval (remote version `20261209225218`); afterwards the function was security definer with a fixed search path, callable by signed-in users and not by anonymous visitors, and 61 published flashcards existed. Adds one read-only function, `ai_study_cards(tutorial)`, so a student can read the published flashcards of a material they can see (same visibility check as the material itself, `can_view_tutorial`; only approved cards for the current file). Callable by signed-in users only. Changes no tables, policies or rows. Until it is applied the student page simply hides flashcards. Local pgTAP: `840_student_flashcards` 7/7. |
