# BLUEPRINT operations runbook

Production: https://cess30.vercel.app (Vercel project `cess30`). Database, auth and storage: Supabase project `keshrmnrobarrdkhyqjt`.

**Never paste secret values into this repository, a pull request, a chat or a ticket.** Record rotations in [SECRETS_ROTATION.md](SECRETS_ROTATION.md) by name, date and person only.

---

## 1. Deploying a change

Every change ships through a pull request into `master`. Vercel builds every push and deploys `master` to production.

1. **Open a pull request.** CI runs four checks:
   - typecheck, lint, unit tests and build;
   - migrations and pgTAP on a local Supabase stack;
   - Playwright end-to-end tests;
   - the Vercel preview.
2. **Wait for CI to pass.** A failing job may be re-run once. If it fails again, find the cause before merging. Known flaky test: the 4.5 MB avatar upload in `e2e/avatar.spec.ts`; see the handoff doc.
3. **Apply the migration first, if the PR has one** (section 2). New code may read new columns, so the database must be ready before the code deploys.
4. **Squash-merge** the pull request.
5. **Verify** (section 4).

## 2. Database migrations

- Migrations live in `supabase/migrations/NNN_name.sql` and are applied **in number order**, each exactly once. [MIGRATION_LEDGER.md](MIGRATION_LEDGER.md) records what production has.
- **Before applying,** search the file for `drop table`, `truncate` and `delete from`. Anything destructive needs the owner's explicit approval at that moment, even if the release was already approved.
- **Apply** with the Supabase CLI (`supabase db push`) or the Supabase dashboard SQL editor, one migration per transaction.
- **Afterwards,** spot-check the new objects (tables, columns, functions, RLS on) and add a ledger row.
- Locally, `bash scripts/db-test-local.sh` applies every migration to a throwaway Postgres and runs the pgTAP suite. A new migration must keep it passing. It also sets `BLUEPRINT_ROLLBACK_TESTS=1`, which runs the rollback checks.
- New RLS policies must write `(select auth.uid())`, not a bare `auth.uid()`. `750_rls_initplan.test.sql` enforces this.

## 3. Rolling back

| What went wrong | What to do |
| --- | --- |
| A bad deploy, database unchanged | In Vercel, promote the previous production deployment (Deployments → the last good one → Promote), or revert the merge commit on `master`. |
| A bad migration | Run its script from `supabase/rollback/NNN_name_down.sql`, then revert the code that depends on it. Read the script's header first: some refuse to run while certain rows exist, and some delete rows that only the new version can hold. |
| Both | Promote the previous deployment first, so the old code runs, then roll back the migration. |

Roll back migrations newest first, one at a time.

## 4. Verifying a release

1. Vercel shows the production deployment as **Ready** for the merge commit.
2. Runtime errors in the last 15 minutes: none new.
3. `GET https://cess30.vercel.app/api/health` returns `200` with `{"status":"ok","database":"ok",…}`.
4. The admin overview's **Notification scheduler** card says *Running* (a successful run in the last 10 minutes).

## 5. Scheduled jobs

| Job | What calls it | Where to check |
| --- | --- | --- |
| Notifications: reminders, the W6 event sweep, push delivery. Every minute. | `pg_cron` job `blueprint-notification-dispatch` posts to `/api/cron/notifications` with `Authorization: Bearer CRON_SECRET` (see `supabase/schedule_notifications.sql` and [NOTIFICATIONS_SETUP.md](../NOTIFICATIONS_SETUP.md)) | Admin overview card; `select * from scheduler_runs where job = 'notifications' order by finished_at desc limit 20;` |
| Tutorial link check. Weekly. | `pg_cron`, see `supabase/schedule_tutorial_links.sql` | `scheduler_runs` with `job = 'tutorial_links'` |
| AI study aids worker. Every 2 minutes, at most 2 jobs per call. | `pg_cron` job `blueprint-ai-jobs`, see `supabase/schedule_ai_jobs.sql` and [AI_SETUP.md](AI_SETUP.md) | `scheduler_runs` with `job = 'ai_jobs'`; jobs in `ai_jobs` (`status`, `error`) |

**If the card says Late:**
1. Check the job in Supabase: `select * from cron.job_run_details order by start_time desc limit 20;`.
2. Check that the Vault secrets `notifications_app_url` and `notifications_cron_secret` exist.

**If it says Failing:** the error name is shown on the card and in `scheduler_runs.error`. The full detail is in the Vercel runtime logs for `/api/cron/notifications`.

## 6. Uptime monitoring

`/api/health` is safe to poll from outside. It needs no sign-in, returns no data, and makes one database ping with nothing read. It returns `503` when the database is unreachable.

To set up a monitor:
1. Point any HTTP monitor (UptimeRobot, Better Stack, Vercel's own checks, …) at the URL every 1–5 minutes.
2. Alert on a non-200 response or a timeout over 10 seconds.
3. Send alerts to the department contact.

The owner chooses and signs up for the service. Nothing has been signed up on their behalf.

## 7. Secrets

The secrets, by name only, are:
- `SUPABASE_SERVICE_ROLE_KEY` (server only)
- `CRON_SECRET` (also in Supabase Vault)
- `VAPID_PRIVATE_KEY`
- the Google OAuth client secret (in Supabase Auth)

Rotation steps and history are in [SECRETS_ROTATION.md](SECRETS_ROTATION.md). After rotating anything in Vercel, redeploy production; values take effect only on a new deployment.

Public configuration (not secret):
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `NEXT_PUBLIC_VAPID_PUBLIC_KEY`
- `NEXT_PUBLIC_SITE_URL` (`https://cess30.vercel.app`, production only)
- `NEXT_PUBLIC_FEATURE_TUTORIALS`

## 8. Incidents

1. **Confirm and size it.**
   - Is `/api/health` failing?
   - What do the Vercel runtime errors show?
   - Is the Supabase project status page reporting an outage?
2. **Stop the harm.**
   - If a deploy caused it, promote the previous deployment (section 3).
   - If notifications are going out wrongly, pause the cron job: `select cron.unschedule('blueprint-notification-dispatch');`. Re-create it from `supabase/schedule_notifications.sql` afterwards.
3. **Tell people.** Post a short notice to students through an announcement once the app works again, or through the department's usual channel if it doesn't.
4. **If a secret may have leaked,** rotate it straight away (section 7) and record the rotation.
5. **Write it up.** Note what happened, the timeline, the fix, and what prevents it next time. Keep the write-up in `docs/ops/incidents/`.

## 9. Owner to-dos that cannot be done from code

- Turn on leaked-password protection: Supabase → Authentication → Passwords.
- Fill in the two bracketed placeholders on `/privacy` (`src/app/privacy/page.tsx`): retention and deletion, and a privacy contact.
- Choose an uptime monitor (section 6).
