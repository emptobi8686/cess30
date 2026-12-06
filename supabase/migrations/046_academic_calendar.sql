-- Migration 046: Academic calendar (workstream W3).
--
-- Adds:
--   * the calendar_editor capability (department-wide, expires with the session);
--   * academic_events and academic_event_audiences (deny by default, same audience model as
--     announcements);
--   * academic_calendar_history, an append-only record of every change to sessions,
--     semesters and events: previous values, new values, who, when, reason and status;
--   * RPCs to save events, change their status and edit session or semester dates. A
--     reason is required whenever a published event's date or place changes, an event is
--     cancelled or restored, or a session's or semester's dates change.
--
-- Rules that do not cascade: changing a semester's dates never moves lectures (the RPC
-- returns how many lectures now fall outside it), and events never touch course offerings.
-- Rollback: supabase/rollback/046_academic_calendar_down.sql

-- 1. Capability: calendar_editor -----------------------------------------------------------
alter table public.staff_assignments drop constraint if exists staff_assignments_capability_check;
alter table public.staff_assignments add constraint staff_assignments_capability_check
  check (capability in ('department_admin', 'level_coordinator', 'calendar_editor'));
alter table public.staff_assignments drop constraint if exists staff_assignments_scope;
alter table public.staff_assignments add constraint staff_assignments_scope check (
  (capability in ('department_admin', 'calendar_editor') and level_code is null and course_id is null and offering_id is null)
  or (capability = 'level_coordinator' and level_code is not null and course_id is null and offering_id is null)
);

create or replace function public.user_has_capability(
  p_user uuid, p_cap text, p_level_code text default null, p_course_id uuid default null, p_offering_id uuid default null
)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_level text := p_level_code;
begin
  if p_user is null then return false; end if;

  if exists (select 1 from public.user_roles where user_id = p_user and role = 'admin')
     or exists (
       select 1 from public.staff_assignments
       where user_id = p_user and capability = 'department_admin' and status = 'active'
         and revoked_at is null and (expires_at is null or expires_at > now())
     ) then
    return true;
  end if;

  -- Department-wide capabilities other than department_admin.
  if p_cap = 'calendar_editor' then
    return exists (
      select 1 from public.staff_assignments
      where user_id = p_user and capability = 'calendar_editor' and status = 'active'
        and revoked_at is null and (expires_at is null or expires_at > now())
    );
  end if;

  if p_cap <> 'level_coordinator' then return false; end if;

  if p_offering_id is not null then
    select level_code into v_level from public.course_offerings where id = p_offering_id;
  elsif p_course_id is not null and v_level is null then
    select level into v_level from public.courses where id = p_course_id;
  end if;
  if v_level is null then return false; end if;

  return exists (
    select 1 from public.staff_assignments
    where user_id = p_user and capability = 'level_coordinator' and level_code = v_level
      and status = 'active' and revoked_at is null and expires_at > now()
  );
end;
$$;

create or replace function public.grant_capability(
  p_user uuid, p_cap text, p_level text, p_course uuid, p_offering uuid, p_expires timestamptz, p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_expires timestamptz := p_expires;
  v_id uuid;
begin
  if not public.user_has_capability(v_uid, 'department_admin') then
    raise exception 'Department administrator access required.';
  end if;
  if p_user = v_uid then raise exception 'You cannot grant a capability to yourself.'; end if;
  if p_cap not in ('department_admin', 'level_coordinator', 'calendar_editor') then
    raise exception 'That capability is not enabled yet.';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 8 then raise exception 'Give a reason of at least 8 characters.'; end if;
  if p_cap = 'level_coordinator' and (p_level is null or p_course is not null or p_offering is not null) then
    raise exception 'A course representative must be assigned to one level.';
  end if;
  if p_cap = 'department_admin' and (p_level is not null or p_course is not null or p_offering is not null) then
    raise exception 'A department administrator has department-wide scope.';
  end if;
  if p_cap = 'calendar_editor' and (p_level is not null or p_course is not null or p_offering is not null) then
    raise exception 'A calendar editor has department-wide scope.';
  end if;
  if not exists (select 1 from public.profiles where id = p_user and verification_status = 'verified') then
    raise exception 'Only verified students can be given staff capabilities.';
  end if;

  if p_cap in ('level_coordinator', 'calendar_editor') then
    if v_expires is null then
      select ((ends_on + 1)::timestamp at time zone 'Africa/Lagos') into v_expires
      from public.academic_sessions where is_current;
      if v_expires is null then raise exception 'Open an academic session before appointing course representatives.'; end if;
    end if;
    if v_expires <= now() then raise exception 'The expiry must be in the future.'; end if;
    if exists (
      select 1 from public.staff_assignments
      where user_id = p_user and capability = p_cap and level_code is not distinct from p_level and status = 'active'
        and revoked_at is null and expires_at > now()
    ) then
      raise exception '%', case when p_cap = 'calendar_editor'
        then 'That person is already a calendar editor.'
        else 'That person is already the course representative for this level.' end;
    end if;
  end if;

  insert into public.staff_assignments (user_id, capability, level_code, granted_by, expires_at, status, reason)
  values (p_user, p_cap, p_level, v_uid, v_expires,
          case when p_cap = 'department_admin' then 'pending_approval' else 'active' end, trim(p_reason))
  returning id into v_id;

  insert into public.staff_assignment_events (assignment_id, action, actor, details)
  values (v_id, 'granted', v_uid, jsonb_build_object('capability', p_cap, 'level_code', p_level, 'reason', trim(p_reason)));
  return v_id;
end;
$$;

-- Administrators and calendar editors.
create or replace function public.can_edit_calendar()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.user_has_capability(auth.uid(), 'calendar_editor');
$$;

-- 2. Events and audiences ------------------------------------------------------------------
create table if not exists public.academic_events (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.academic_sessions(id) on delete restrict,
  semester_id uuid references public.semesters(id) on delete restrict,
  kind text not null check (kind in ('registration', 'exam', 'holiday', 'deadline', 'department_event', 'academic_activity')),
  title text not null check (length(trim(title)) between 3 and 160),
  description text check (description is null or length(description) <= 2000),
  location text check (location is null or length(location) <= 160),
  starts_at timestamptz not null,
  ends_at timestamptz,
  all_day boolean not null default true,
  status text not null default 'draft' check (status in ('draft', 'published', 'cancelled', 'archived')),
  version integer not null default 1 check (version >= 1),
  published_at timestamptz,
  changed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint academic_events_range check (ends_at is null or ends_at >= starts_at)
);
create index if not exists academic_events_starts_idx on public.academic_events (starts_at) where status in ('published', 'cancelled');
create index if not exists academic_events_session_idx on public.academic_events (session_id, status);

create table if not exists public.academic_event_audiences (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.academic_events(id) on delete cascade,
  audience_kind text not null check (audience_kind in ('department', 'level', 'course', 'offering')),
  department_id uuid references public.departments(id) on delete cascade,
  level_code text references public.academic_levels(code),
  course_id uuid references public.courses(id) on delete cascade,
  offering_id uuid references public.course_offerings(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint academic_event_audiences_targets check (
    (audience_kind = 'department' and level_code is null and course_id is null and offering_id is null)
    or (audience_kind = 'level' and level_code is not null and course_id is null and offering_id is null)
    or (audience_kind = 'course' and course_id is not null and level_code is null and offering_id is null)
    or (audience_kind = 'offering' and offering_id is not null and level_code is null and course_id is null)
  )
);
create index if not exists academic_event_audiences_event_idx on public.academic_event_audiences (event_id);

-- 3. Append-only change history ------------------------------------------------------------
create table if not exists public.academic_calendar_history (
  id bigint generated always as identity primary key,
  entity text not null check (entity in ('session', 'semester', 'event')),
  entity_id uuid not null,
  action text not null check (action in ('created', 'updated', 'deleted')),
  status text,
  old_values jsonb,
  new_values jsonb,
  reason text,
  changed_by uuid references auth.users(id) on delete set null,
  changed_at timestamptz not null default now()
);
create index if not exists academic_calendar_history_entity_idx on public.academic_calendar_history (entity, entity_id, changed_at desc);

-- The reason for the change in progress, set by the RPCs below for this transaction only.
create or replace function public.calendar_change_reason()
returns text
language sql
stable
set search_path = pg_catalog, public
as $$
  select nullif(trim(coalesce(current_setting('blueprint.calendar_reason', true), '')), '');
$$;

create or replace function public.record_calendar_history()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_entity text := case tg_table_name
    when 'academic_sessions' then 'session'
    when 'semesters' then 'semester'
    else 'event' end;
  v_old jsonb;
  v_new jsonb;
  v_ignore text[] := array['updated_at', 'updated_by'];
  v_key text;
  v_changed_old jsonb := '{}'::jsonb;
  v_changed_new jsonb := '{}'::jsonb;
begin
  if tg_op = 'INSERT' then
    insert into public.academic_calendar_history (entity, entity_id, action, status, new_values, reason, changed_by)
    values (v_entity, new.id, 'created', to_jsonb(new)->>'status', to_jsonb(new) - v_ignore, public.calendar_change_reason(), auth.uid());
    return new;
  elsif tg_op = 'DELETE' then
    insert into public.academic_calendar_history (entity, entity_id, action, status, old_values, reason, changed_by)
    values (v_entity, old.id, 'deleted', to_jsonb(old)->>'status', to_jsonb(old) - v_ignore, public.calendar_change_reason(), auth.uid());
    return old;
  end if;

  v_old := to_jsonb(old) - v_ignore;
  v_new := to_jsonb(new) - v_ignore;
  for v_key in select jsonb_object_keys(v_new) loop
    if v_new->v_key is distinct from v_old->v_key then
      v_changed_old := v_changed_old || jsonb_build_object(v_key, v_old->v_key);
      v_changed_new := v_changed_new || jsonb_build_object(v_key, v_new->v_key);
    end if;
  end loop;
  if v_changed_new = '{}'::jsonb then return new; end if;

  insert into public.academic_calendar_history (entity, entity_id, action, status, old_values, new_values, reason, changed_by)
  values (v_entity, new.id, 'updated', v_new->>'status', v_changed_old, v_changed_new, public.calendar_change_reason(), auth.uid());
  return new;
end;
$$;

-- Date changes to sessions and semesters must carry a reason (set by update_term_dates).
create or replace function public.require_term_date_reason()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if (new.starts_on, new.ends_on) is distinct from (old.starts_on, old.ends_on)
     and public.calendar_change_reason() is null then
    raise exception 'Give a reason for changing these dates.';
  end if;
  return new;
end;
$$;

-- Published events: a date or place change needs a reason, bumps the version and marks it
-- changed; cancelling or restoring needs a reason too.
create or replace function public.academic_events_guard()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_material boolean;
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, auth.uid());
    if new.status = 'published' then new.published_at := coalesce(new.published_at, now()); end if;
    return new;
  end if;

  v_material := (new.starts_at, new.ends_at, new.all_day, new.location)
                is distinct from (old.starts_at, old.ends_at, old.all_day, old.location);

  if old.status in ('published', 'cancelled') and v_material then
    if public.calendar_change_reason() is null then
      raise exception 'Give a reason for changing the date or place of a published event.';
    end if;
    new.version := old.version + 1;
    new.changed_at := now();
  end if;

  if new.status is distinct from old.status then
    if new.status = 'cancelled' or (old.status = 'cancelled' and new.status = 'published') then
      if public.calendar_change_reason() is null then
        raise exception 'Give a reason for cancelling or restoring an event.';
      end if;
      if not v_material then
        new.version := old.version + 1;
        new.changed_at := now();
      end if;
    end if;
    if new.status = 'published' and old.status = 'draft' then
      new.published_at := now();
    end if;
    if not (
      (old.status = 'draft' and new.status in ('published', 'archived'))
      or (old.status = 'published' and new.status in ('cancelled', 'archived'))
      or (old.status = 'cancelled' and new.status in ('published', 'archived'))
    ) then
      raise exception 'An event cannot move from % to %.', old.status, new.status;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists academic_events_guard on public.academic_events;
create trigger academic_events_guard before insert or update on public.academic_events
  for each row execute function public.academic_events_guard();

drop trigger if exists academic_sessions_date_reason on public.academic_sessions;
create trigger academic_sessions_date_reason before update on public.academic_sessions
  for each row execute function public.require_term_date_reason();
drop trigger if exists semesters_date_reason on public.semesters;
create trigger semesters_date_reason before update on public.semesters
  for each row execute function public.require_term_date_reason();

drop trigger if exists academic_sessions_history on public.academic_sessions;
create trigger academic_sessions_history after insert or update or delete on public.academic_sessions
  for each row execute function public.record_calendar_history();
drop trigger if exists semesters_history on public.semesters;
create trigger semesters_history after insert or update or delete on public.semesters
  for each row execute function public.record_calendar_history();
drop trigger if exists academic_events_history on public.academic_events;
create trigger academic_events_history after insert or update or delete on public.academic_events
  for each row execute function public.record_calendar_history();

-- 4. Visibility ----------------------------------------------------------------------------
-- Published and cancelled events reach their audience (cancelled ones stay visible so nobody
-- turns up). Pending and rejected students see department-wide events, as with announcements.
create or replace function public.can_view_academic_event(p_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_status text;
begin
  if public.can_edit_calendar() then
    return exists (select 1 from public.academic_events where id = p_id);
  end if;
  if not exists (select 1 from public.academic_events where id = p_id and status in ('published', 'cancelled')) then
    return false;
  end if;
  v_status := public.my_verification_status();
  if v_status = 'verified' then
    return exists (
      select 1 from public.academic_event_audiences a
      where a.event_id = p_id
        and public.audience_matches(a.audience_kind, a.department_id, a.level_code, a.course_id, a.offering_id, null, null));
  elsif v_status in ('pending', 'rejected') then
    return exists (
      select 1 from public.academic_event_audiences a
      where a.event_id = p_id and a.audience_kind = 'department'
        and public.audience_matches(a.audience_kind, a.department_id, a.level_code, a.course_id, a.offering_id, null, null));
  end if;
  return false;
end;
$$;

-- 5. Write RPCs ----------------------------------------------------------------------------
-- Creates (p_id null) or edits an event and replaces its audience. New events are drafts.
-- p_audiences: [{"audience_kind":"department"} | {"audience_kind":"level","level_code":"200"} | ...]
create or replace function public.save_academic_event(
  p_id uuid,
  p_session_id uuid,
  p_semester_id uuid,
  p_kind text,
  p_title text,
  p_description text,
  p_location text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_all_day boolean,
  p_audiences jsonb,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid := p_id;
  v_dept uuid;
  v_row jsonb;
begin
  if not public.can_edit_calendar() then raise exception 'Calendar editor access required.'; end if;
  if jsonb_typeof(coalesce(p_audiences, '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_audiences, '[]'::jsonb)) not between 1 and 20 then
    raise exception 'Choose who the event is for (1 to 20 audiences).';
  end if;
  for v_row in select * from jsonb_array_elements(p_audiences) loop
    if coalesce(v_row->>'audience_kind', '') not in ('department', 'level', 'course', 'offering') then
      raise exception 'Unknown audience.';
    end if;
  end loop;
  if p_semester_id is not null and not exists (
    select 1 from public.semesters where id = p_semester_id and session_id = p_session_id
  ) then
    raise exception 'The semester must belong to the chosen session.';
  end if;

  perform set_config('blueprint.calendar_reason', coalesce(p_reason, ''), true);

  if v_id is null then
    insert into public.academic_events (session_id, semester_id, kind, title, description, location, starts_at, ends_at, all_day, created_by)
    values (p_session_id, p_semester_id, p_kind, trim(p_title), nullif(trim(coalesce(p_description, '')), ''),
            nullif(trim(coalesce(p_location, '')), ''), p_starts_at, p_ends_at, coalesce(p_all_day, true), auth.uid())
    returning id into v_id;
  else
    update public.academic_events
    set session_id = p_session_id, semester_id = p_semester_id, kind = p_kind, title = trim(p_title),
        description = nullif(trim(coalesce(p_description, '')), ''), location = nullif(trim(coalesce(p_location, '')), ''),
        starts_at = p_starts_at, ends_at = p_ends_at, all_day = coalesce(p_all_day, true)
    where id = v_id and status <> 'archived';
    if not found then raise exception 'That event cannot be edited.'; end if;
  end if;

  select id into v_dept from public.departments where code = 'CVE';
  delete from public.academic_event_audiences where event_id = v_id;
  insert into public.academic_event_audiences (event_id, audience_kind, department_id, level_code, course_id, offering_id, created_by)
  select v_id, r->>'audience_kind',
         case when r->>'audience_kind' = 'department' then coalesce((r->>'department_id')::uuid, v_dept) end,
         case when r->>'audience_kind' = 'level' then r->>'level_code' end,
         case when r->>'audience_kind' = 'course' then (r->>'course_id')::uuid end,
         case when r->>'audience_kind' = 'offering' then (r->>'offering_id')::uuid end,
         auth.uid()
  from jsonb_array_elements(p_audiences) r;

  return v_id;
end;
$$;

create or replace function public.set_academic_event_status(p_id uuid, p_status text, p_reason text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.can_edit_calendar() then raise exception 'Calendar editor access required.'; end if;
  if p_status not in ('published', 'cancelled', 'archived') then raise exception 'Unknown status.'; end if;
  if p_status = 'published' and not exists (select 1 from public.academic_event_audiences where event_id = p_id) then
    raise exception 'Choose who the event is for before publishing.';
  end if;
  perform set_config('blueprint.calendar_reason', coalesce(p_reason, ''), true);
  update public.academic_events set status = p_status where id = p_id;
  if not found then raise exception 'Event not found.'; end if;
end;
$$;

-- Edits a session's or semester's dates with a reason. Lectures are never moved: returns the
-- number of lectures in the term's offerings that now fall outside its dates.
create or replace function public.update_term_dates(p_kind text, p_id uuid, p_starts_on date, p_ends_on date, p_reason text)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_outside integer := 0;
begin
  if not public.can_edit_calendar() then raise exception 'Calendar editor access required.'; end if;
  if length(trim(coalesce(p_reason, ''))) < 8 then raise exception 'Give a reason of at least 8 characters.'; end if;
  if p_starts_on is null or p_ends_on is null or p_starts_on >= p_ends_on then
    raise exception 'The start date must be before the end date.';
  end if;
  perform set_config('blueprint.calendar_reason', trim(p_reason), true);

  if p_kind = 'session' then
    update public.academic_sessions set starts_on = p_starts_on, ends_on = p_ends_on where id = p_id;
    if not found then raise exception 'Academic session not found.'; end if;
    select count(*)::int into v_outside
    from public.lecture_sessions l
    join public.course_offerings o on o.id = l.offering_id
    join public.semesters s on s.id = o.semester_id
    where s.session_id = p_id and (l.lecture_date < p_starts_on or l.lecture_date > p_ends_on);
  elsif p_kind = 'semester' then
    update public.semesters set starts_on = p_starts_on, ends_on = p_ends_on where id = p_id;
    if not found then raise exception 'Semester not found.'; end if;
    select count(*)::int into v_outside
    from public.lecture_sessions l
    join public.course_offerings o on o.id = l.offering_id
    where o.semester_id = p_id and (l.lecture_date < p_starts_on or l.lecture_date > p_ends_on);
  else
    raise exception 'Unknown term.';
  end if;
  return v_outside;
end;
$$;

-- 6. Row level security --------------------------------------------------------------------
alter table public.academic_events enable row level security;
alter table public.academic_event_audiences enable row level security;
alter table public.academic_calendar_history enable row level security;

revoke all on public.academic_events, public.academic_event_audiences, public.academic_calendar_history from anon, authenticated;
grant select on public.academic_events, public.academic_event_audiences, public.academic_calendar_history to authenticated;
grant all on public.academic_events, public.academic_event_audiences to service_role;
grant select on public.academic_calendar_history to service_role;

drop policy if exists "academic_events_select" on public.academic_events;
create policy "academic_events_select" on public.academic_events for select to authenticated
  using (public.can_view_academic_event(id));
drop policy if exists "academic_event_audiences_select" on public.academic_event_audiences;
create policy "academic_event_audiences_select" on public.academic_event_audiences for select to authenticated
  using (public.can_view_academic_event(event_id));
drop policy if exists "academic_calendar_history_select" on public.academic_calendar_history;
create policy "academic_calendar_history_select" on public.academic_calendar_history for select to authenticated
  using (public.can_edit_calendar());

-- 7. Function privileges -------------------------------------------------------------------
revoke all on function
  public.can_edit_calendar(), public.can_view_academic_event(uuid),
  public.save_academic_event(uuid, uuid, uuid, text, text, text, text, timestamptz, timestamptz, boolean, jsonb, text),
  public.set_academic_event_status(uuid, text, text),
  public.update_term_dates(text, uuid, date, date, text),
  public.record_calendar_history(), public.require_term_date_reason(), public.academic_events_guard(),
  public.calendar_change_reason()
from public, anon;
grant execute on function
  public.can_edit_calendar(), public.can_view_academic_event(uuid),
  public.save_academic_event(uuid, uuid, uuid, text, text, text, text, timestamptz, timestamptz, boolean, jsonb, text),
  public.set_academic_event_status(uuid, text, text),
  public.update_term_dates(text, uuid, date, date, text),
  public.calendar_change_reason()
to authenticated, service_role;
revoke all on function public.record_calendar_history(), public.require_term_date_reason(), public.academic_events_guard()
from authenticated;
