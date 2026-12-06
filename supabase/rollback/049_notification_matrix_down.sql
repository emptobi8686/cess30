-- Rollback 049 (notification matrix and scheduler health). Deletes notifications of the new
-- kinds (they cannot satisfy the old constraints) and the scheduler history.
drop function if exists public.enqueue_event_notifications(timestamptz);
drop function if exists public.record_scheduler_run(text, timestamptz, boolean, jsonb, text);
drop table if exists public.scheduler_runs;
drop function if exists public.lecture_affected_count(uuid);
drop function if exists public.lecture_audience(uuid);
drop trigger if exists lecture_sessions_track_change on public.lecture_sessions;
drop function if exists public.lecture_sessions_track_change();
alter table public.lecture_sessions drop column if exists changed_at, drop column if exists version;

alter table public.notification_preferences
  drop column if exists quest_notifications_enabled,
  drop column if exists tutorial_notifications_enabled,
  drop column if exists calendar_notifications_enabled;

delete from public.notifications
where notification_type not in ('lecture_reminder', 'study_reminder', 'announcement', 'system')
   or source_type not in ('lecture', 'study_session', 'announcement', 'system');

alter table public.notifications drop constraint if exists notifications_notification_type_check;
alter table public.notifications add constraint notifications_notification_type_check
  check (notification_type in ('lecture_reminder', 'study_reminder', 'announcement', 'system'));
alter table public.notifications drop constraint if exists notifications_source_type_check;
alter table public.notifications add constraint notifications_source_type_check
  check (source_type in ('lecture', 'study_session', 'announcement', 'system'));
