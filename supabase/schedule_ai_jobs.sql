-- Study aids (AI) worker. Run once per environment AFTER migration 055 is applied and
-- GEMINI_API_KEY and GEMINI_MODEL are set in Vercel (docs/ops/AI_SETUP.md). Uses the same Vault
-- secrets as schedule_notifications.sql (notifications_app_url = the full /api/cron/notifications URL,
-- notifications_cron_secret). Every two minutes; each call runs at most two jobs.
select cron.unschedule('blueprint-ai-jobs') where exists (select 1 from cron.job where jobname = 'blueprint-ai-jobs');
select cron.schedule(
  'blueprint-ai-jobs',
  '*/2 * * * *',
  $$
  select net.http_post(
    url := replace((select decrypted_secret from vault.decrypted_secrets where name = 'notifications_app_url'), '/api/cron/notifications', '/api/cron/ai-jobs'),
    headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'notifications_cron_secret')),
    body := '{}'::jsonb
  );
  $$
);
