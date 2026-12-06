-- Migration 049: Notification matrix and scheduler health (W6).
--
-- One sweep, run by the notification scheduler every minute, turns recent events into
-- notifications for their audience:
--   * lecture cancelled, moved or room changed      (essential: cannot be muted)
--   * calendar event published                      (calendar toggle)
--   * calendar event moved, cancelled or restored   (essential)
--   * quest published                               (quest toggle)
--   * quest due within 48 hours, not yet submitted  (quest toggle)
--   * quest submission approved or rejected         (essential, submitter only)
--   * tutorial published                            (tutorial toggle)
--
-- Duplicate guards: every row carries a dedupe key tied to the event (and, for changes, to the
-- row's version), and inserts skip existing keys. A save that changes nothing material does
-- not bump the version, so it sends nothing; a repeat sweep sends nothing either.
--
-- Audiences are saved after their content row (replace_audiences is a separate call), which
-- is why this is a sweep over a short window rather than a trigger on the content row.

-- 1. Wider notification kinds ---------------------------------------------------------------
alter table public.notifications drop constraint if exists notifications_notification_type_check;
alter table public.notifications add constraint notifications_notification_type_check
  check (notification_type in (
    'lecture_reminder', 'study_reminder', 'announcement', 'system',
    'lecture_change', 'calendar', 'quest', 'quest_deadline', 'quest_decision', 'tutorial'));

alter table public.notifications drop constraint if exists notifications_source_type_check;
alter table public.notifications add constraint notifications_source_type_check
  check (source_type in (
    'lecture', 'study_session', 'announcement', 'system',
    'academic_event', 'quest', 'quest_submission', 'tutorial'));

-- 2. Preferences for the optional kinds ----------------------------------------------------
-- Essential kinds (lecture changes, calendar changes, quest decisions) have no switch, so a
-- student cannot mute them through the API either.
alter table public.notification_preferences
  add column if not exists quest_notifications_enabled boolean not null default true,
  add column if not exists tutorial_notifications_enabled boolean not null default true,
  add column if not exists calendar_notifications_enabled boolean not null default true;

-- 3. Lecture change tracking -----------------------------------------------------------------
alter table public.lecture_sessions
  add column if not exists version integer not null default 1 check (version >= 1),
  add column if not exists changed_at timestamptz;

create or replace function public.lecture_sessions_track_change()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'INSERT' then
    new.version := 1;
    new.changed_at := null;
    return new;
  end if;

  -- Clients cannot set these directly.
  new.version := old.version;
  new.changed_at := old.changed_at;

  if (new.lecture_date, new.start_time, new.end_time, new.venue, new.is_cancelled)
     is distinct from (old.lecture_date, old.start_time, old.end_time, old.venue, old.is_cancelled) then
    new.version := old.version + 1;
    new.changed_at := now();
  end if;
  return new;
end;
$$;

revoke all on function public.lecture_sessions_track_change() from public, anon, authenticated;

drop trigger if exists lecture_sessions_track_change on public.lecture_sessions;
create trigger lecture_sessions_track_change
before insert or update on public.lecture_sessions
for each row execute function public.lecture_sessions_track_change();

-- Students a lecture reaches: active enrolments in its offering; for legacy lectures without an
-- offering, students confirmed at the course's level this session (as lecture reminders).
create or replace function public.lecture_audience(p_lecture_id uuid)
returns table (user_id uuid)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select e.student_id
  from public.lecture_sessions l
  join public.course_enrollments e on e.offering_id = l.offering_id and e.status = 'active'
  where l.id = p_lecture_id and l.offering_id is not null
  union
  select sp.student_id
  from public.lecture_sessions l
  join public.courses c on c.id = l.course_id
  join public.student_placements sp
    on sp.level_code = c.level and sp.status = 'confirmed' and sp.session_id = public.current_session_id()
  where l.id = p_lecture_id and l.offering_id is null;
$$;

-- "N students affected" before a lecture is changed. Only staff who can edit the lecture.
create or replace function public.lecture_affected_count(p_lecture_id uuid)
returns integer
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  -- The same check as the lecture update policy (037).
  if not exists (
    select 1 from public.lecture_sessions l
    where l.id = p_lecture_id
      and public.has_capability('level_coordinator', null, l.course_id, l.offering_id)
  ) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  return (select count(*) from public.lecture_audience(p_lecture_id) a
          where public.notification_eligible(a.user_id));
end;
$$;

revoke all on function public.lecture_audience(uuid), public.lecture_affected_count(uuid)
  from public, anon, authenticated;
grant execute on function public.lecture_audience(uuid) to service_role;
grant execute on function public.lecture_affected_count(uuid) to authenticated, service_role;

-- 4. Scheduler health ------------------------------------------------------------------------
create table if not exists public.scheduler_runs (
  id bigint generated always as identity primary key,
  job text not null check (job in ('notifications', 'tutorial_links')),
  started_at timestamptz not null,
  finished_at timestamptz not null default now(),
  ok boolean not null,
  details jsonb not null default '{}'::jsonb,
  error text check (error is null or length(error) <= 200),
  constraint scheduler_runs_order check (finished_at >= started_at)
);
create index if not exists scheduler_runs_job_idx on public.scheduler_runs (job, finished_at desc);

alter table public.scheduler_runs enable row level security;
revoke all on public.scheduler_runs from anon, authenticated;
grant select on public.scheduler_runs to authenticated;
grant all on public.scheduler_runs to service_role;

drop policy if exists "Admins read scheduler runs" on public.scheduler_runs;
create policy "Admins read scheduler runs" on public.scheduler_runs
  for select to authenticated using (public.is_admin());

create or replace function public.record_scheduler_run(
  p_job text, p_started_at timestamptz, p_ok boolean, p_details jsonb default '{}'::jsonb, p_error text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.scheduler_runs (job, started_at, ok, details, error)
  values (p_job, p_started_at, p_ok, coalesce(p_details, '{}'::jsonb), left(p_error, 200));
  -- Keep two weeks of history.
  delete from public.scheduler_runs where job = p_job and finished_at < now() - interval '14 days';
end;
$$;

revoke all on function public.record_scheduler_run(text, timestamptz, boolean, jsonb, text) from public, anon, authenticated;
grant execute on function public.record_scheduler_run(text, timestamptz, boolean, jsonb, text) to service_role;

-- 5. The sweep -------------------------------------------------------------------------------
create or replace function public.enqueue_event_notifications(p_now timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_window constant interval := interval '2 days';
  v_lecture integer := 0;
  v_calendar_new integer := 0;
  v_calendar_change integer := 0;
  v_quest_new integer := 0;
  v_quest_due integer := 0;
  v_quest_decision integer := 0;
  v_tutorial integer := 0;
begin
  -- Lecture cancelled, moved or room changed (essential).
  with changed as (
    select l.id, l.version, l.is_cancelled, l.venue, l.lecture_date, l.start_time, l.end_time,
           c.course_code,
           ((l.lecture_date + l.start_time) at time zone 'Africa/Lagos') as starts_at
    from public.lecture_sessions l
    join public.courses c on c.id = l.course_id
    where l.version > 1
      and l.changed_at > p_now - v_window
      and ((l.lecture_date + l.start_time) at time zone 'Africa/Lagos') > p_now
  ),
  ins as (
    insert into public.notifications (
      user_id, title, message, notification_type, source_type, source_id, action_url,
      dedupe_key, push_requested, push_status, push_expires_at)
    select a.user_id,
           left(ch.course_code || case when ch.is_cancelled then ' lecture cancelled' else ' lecture changed' end, 160),
           left(case when ch.is_cancelled
                  then 'The ' || ch.course_code || ' lecture on ' || to_char(ch.lecture_date, 'Dy DD Mon')
                       || ' at ' || to_char(ch.start_time, 'HH24:MI') || ' is cancelled.'
                  else ch.course_code || ' is now on ' || to_char(ch.lecture_date, 'Dy DD Mon') || ', '
                       || to_char(ch.start_time, 'HH24:MI') || '–' || to_char(ch.end_time, 'HH24:MI')
                       || coalesce(' at ' || nullif(trim(ch.venue), ''), '') || '.'
                end, 500),
           'lecture_change', 'lecture', ch.id, '/timetable',
           'lecture_change:' || ch.id || ':v' || ch.version || ':' || a.user_id,
           coalesce(np.push_enabled, false),
           case when coalesce(np.push_enabled, false) then 'pending' else 'not_requested' end,
           ch.starts_at
    from changed ch
    cross join lateral public.lecture_audience(ch.id) a
    left join public.notification_preferences np on np.user_id = a.user_id
    where public.notification_eligible(a.user_id)
    on conflict (dedupe_key) do nothing
    returning 1
  )
  select count(*) into v_lecture from ins;

  -- Calendar event published (calendar toggle).
  with events as (
    select e.id, e.title, e.starts_at, e.created_by, e.updated_by
    from public.academic_events e
    where e.status = 'published'
      and e.published_at > p_now - v_window
      and coalesce(e.ends_at, e.starts_at) > p_now
  ),
  recipients as (
    select distinct ev.id as event_id, np.user_id, np.push_enabled
    from events ev
    join public.academic_event_audiences a on a.event_id = ev.id
    join public.notification_preferences np
      on np.calendar_notifications_enabled
     and public.audience_matches_for(np.user_id, a.audience_kind, a.department_id, a.level_code,
                                     a.course_id, a.offering_id, null, null)
    where np.user_id is distinct from ev.created_by
      and public.notification_eligible(np.user_id)
  ),
  ins as (
    insert into public.notifications (
      user_id, title, message, notification_type, source_type, source_id, action_url,
      dedupe_key, push_requested, push_status)
    select r.user_id,
           left('New on the calendar: ' || ev.title, 160),
           left(ev.title || ' on ' || to_char(ev.starts_at at time zone 'Africa/Lagos', 'Dy DD Mon YYYY') || '.', 500),
           'calendar', 'academic_event', ev.id, '/timetable/calendar',
           'calendar_new:' || ev.id || ':' || r.user_id,
           r.push_enabled, case when r.push_enabled then 'pending' else 'not_requested' end
    from recipients r join events ev on ev.id = r.event_id
    on conflict (dedupe_key) do nothing
    returning 1
  )
  select count(*) into v_calendar_new from ins;

  -- Calendar event moved, cancelled or restored (essential).
  with events as (
    select e.id, e.title, e.status, e.version, e.starts_at
    from public.academic_events e
    where e.status in ('published', 'cancelled')
      and e.version > 1
      and e.changed_at > p_now - v_window
      and coalesce(e.ends_at, e.starts_at) > p_now
  ),
  recipients as (
    select distinct ev.id as event_id, np.user_id, np.push_enabled
    from events ev
    join public.academic_event_audiences a on a.event_id = ev.id
    join public.notification_preferences np
      on public.audience_matches_for(np.user_id, a.audience_kind, a.department_id, a.level_code,
                                     a.course_id, a.offering_id, null, null)
    where public.notification_eligible(np.user_id)
  ),
  ins as (
    insert into public.notifications (
      user_id, title, message, notification_type, source_type, source_id, action_url,
      dedupe_key, push_requested, push_status)
    select r.user_id,
           left(ev.title || case when ev.status = 'cancelled' then ' cancelled' else ' updated' end, 160),
           left(case when ev.status = 'cancelled'
                  then ev.title || ' has been cancelled.'
                  else ev.title || ' is now on ' || to_char(ev.starts_at at time zone 'Africa/Lagos', 'Dy DD Mon YYYY') || '.'
                end, 500),
           'calendar', 'academic_event', ev.id, '/timetable/calendar',
           'calendar_change:' || ev.id || ':v' || ev.version || ':' || r.user_id,
           r.push_enabled, case when r.push_enabled then 'pending' else 'not_requested' end
    from recipients r join events ev on ev.id = r.event_id
    on conflict (dedupe_key) do nothing
    returning 1
  )
  select count(*) into v_calendar_change from ins;

  -- Quest published (quest toggle).
  with quests as (
    select q.id, q.title, q.xp_reward, q.due_date, q.created_by
    from public.quests q
    where q.is_active
      and q.created_at > p_now - v_window
      and (q.due_date is null or q.due_date > p_now)
  ),
  recipients as (
    select distinct q.id as quest_id, np.user_id, np.push_enabled
    from quests q
    join public.quest_audiences a on a.quest_id = q.id and a.audience_kind <> 'staff_only'
    join public.notification_preferences np
      on np.quest_notifications_enabled
     and public.audience_matches_for(np.user_id, a.audience_kind, a.department_id, a.level_code,
                                     a.course_id, a.offering_id, a.session_id, a.semester_id)
    where np.user_id is distinct from q.created_by
      and public.notification_eligible(np.user_id)
  ),
  ins as (
    insert into public.notifications (
      user_id, title, message, notification_type, source_type, source_id, action_url,
      dedupe_key, push_requested, push_status, push_expires_at)
    select r.user_id,
           left('New quest: ' || q.title, 160),
           left(q.title || ' is worth ' || q.xp_reward || ' XP'
                || coalesce('. Due ' || to_char(q.due_date at time zone 'Africa/Lagos', 'Dy DD Mon, HH24:MI'), '') || '.', 500),
           'quest', 'quest', q.id, '/quests',
           'quest_new:' || q.id || ':' || r.user_id,
           r.push_enabled, case when r.push_enabled then 'pending' else 'not_requested' end,
           q.due_date
    from recipients r join quests q on q.id = r.quest_id
    on conflict (dedupe_key) do nothing
    returning 1
  )
  select count(*) into v_quest_new from ins;

  -- Quest due within 48 hours and not yet submitted (quest toggle).
  with quests as (
    select q.id, q.title, q.due_date, q.created_by
    from public.quests q
    where q.is_active
      and q.due_date > p_now
      and q.due_date <= p_now + interval '48 hours'
  ),
  recipients as (
    select distinct q.id as quest_id, np.user_id, np.push_enabled
    from quests q
    join public.quest_audiences a on a.quest_id = q.id and a.audience_kind <> 'staff_only'
    join public.notification_preferences np
      on np.quest_notifications_enabled
     and public.audience_matches_for(np.user_id, a.audience_kind, a.department_id, a.level_code,
                                     a.course_id, a.offering_id, a.session_id, a.semester_id)
    where np.user_id is distinct from q.created_by
      and public.notification_eligible(np.user_id)
      and not exists (
        select 1 from public.quest_submissions s
        where s.quest_id = q.id and s.student_id = np.user_id and s.status in ('pending', 'approved'))
  ),
  ins as (
    insert into public.notifications (
      user_id, title, message, notification_type, source_type, source_id, action_url,
      dedupe_key, push_requested, push_status, push_expires_at)
    select r.user_id,
           left('Quest due soon: ' || q.title, 160),
           left(q.title || ' is due ' || to_char(q.due_date at time zone 'Africa/Lagos', 'Dy DD Mon, HH24:MI')
                || '. You have not submitted yet.', 500),
           'quest_deadline', 'quest', q.id, '/quests',
           'quest_due:' || q.id || ':' || r.user_id,
           r.push_enabled, case when r.push_enabled then 'pending' else 'not_requested' end,
           q.due_date
    from recipients r join quests q on q.id = r.quest_id
    on conflict (dedupe_key) do nothing
    returning 1
  )
  select count(*) into v_quest_due from ins;

  -- Quest submission approved or rejected (essential, the submitter only).
  with decided as (
    select s.id, s.student_id, s.status, s.reviewed_at, s.rejection_reason, q.id as quest_id, q.title, q.xp_reward
    from public.quest_submissions s
    join public.quests q on q.id = s.quest_id
    where s.status in ('approved', 'rejected')
      and s.reviewed_at > p_now - v_window
  ),
  ins as (
    insert into public.notifications (
      user_id, title, message, notification_type, source_type, source_id, action_url,
      dedupe_key, push_requested, push_status)
    select d.student_id,
           left(case when d.status = 'approved' then 'Quest approved: ' else 'Quest not approved: ' end || d.title, 160),
           left(case when d.status = 'approved'
                  then 'You earned ' || d.xp_reward || ' XP for ' || d.title || '.'
                  else 'Reason: ' || coalesce(d.rejection_reason, 'not given') || ' You can submit again.'
                end, 500),
           'quest_decision', 'quest_submission', d.id, '/quests',
           'quest_decision:' || d.id || ':' || d.status || ':' || floor(extract(epoch from d.reviewed_at))::bigint,
           coalesce(np.push_enabled, false),
           case when coalesce(np.push_enabled, false) then 'pending' else 'not_requested' end
    from decided d
    left join public.notification_preferences np on np.user_id = d.student_id
    on conflict (dedupe_key) do nothing
    returning 1
  )
  select count(*) into v_quest_decision from ins;

  -- Tutorial published (tutorial toggle). Includes tutors who publish their own.
  with tutorials as (
    select t.id, t.title, t.topic, t.created_by, t.published_by
    from public.tutorials t
    where t.status = 'published'
      and t.published_at > p_now - v_window
  ),
  recipients as (
    select distinct t.id as tutorial_id, np.user_id, np.push_enabled
    from tutorials t
    join public.tutorial_audiences a on a.tutorial_id = t.id and a.audience_kind <> 'staff_only'
    join public.notification_preferences np
      on np.tutorial_notifications_enabled
     and public.audience_matches_for(np.user_id, a.audience_kind, a.department_id, a.level_code,
                                     a.course_id, a.offering_id, a.session_id, a.semester_id)
    where np.user_id is distinct from t.created_by
      and np.user_id is distinct from t.published_by
      and public.notification_eligible(np.user_id)
  ),
  ins as (
    insert into public.notifications (
      user_id, title, message, notification_type, source_type, source_id, action_url,
      dedupe_key, push_requested, push_status)
    select r.user_id,
           left('New tutorial: ' || t.title, 160),
           left(t.title || ' (' || t.topic || ') is ready to watch.', 500),
           'tutorial', 'tutorial', t.id, '/tutorials/' || t.id,
           'tutorial_new:' || t.id || ':' || r.user_id,
           r.push_enabled, case when r.push_enabled then 'pending' else 'not_requested' end
    from recipients r join tutorials t on t.id = r.tutorial_id
    on conflict (dedupe_key) do nothing
    returning 1
  )
  select count(*) into v_tutorial from ins;

  return jsonb_build_object(
    'lecture_change', v_lecture,
    'calendar_new', v_calendar_new,
    'calendar_change', v_calendar_change,
    'quest_new', v_quest_new,
    'quest_deadline', v_quest_due,
    'quest_decision', v_quest_decision,
    'tutorial_new', v_tutorial);
end;
$$;

revoke all on function public.enqueue_event_notifications(timestamptz) from public, anon, authenticated;
grant execute on function public.enqueue_event_notifications(timestamptz) to service_role;
