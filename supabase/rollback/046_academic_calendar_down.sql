-- Rollback 046 (academic calendar). Fails while any calendar_editor assignment exists:
-- revoke and delete those rows first. Event data and change history are dropped.
drop trigger if exists academic_sessions_history on public.academic_sessions;
drop trigger if exists semesters_history on public.semesters;
drop trigger if exists academic_sessions_date_reason on public.academic_sessions;
drop trigger if exists semesters_date_reason on public.semesters;
drop function if exists public.update_term_dates(text, uuid, date, date, text);
drop function if exists public.set_academic_event_status(uuid, text, text);
drop function if exists public.save_academic_event(uuid, uuid, uuid, text, text, text, text, timestamptz, timestamptz, boolean, jsonb, text);
drop table if exists public.academic_calendar_history;
drop table if exists public.academic_event_audiences;
drop table if exists public.academic_events;
drop function if exists public.can_view_academic_event(uuid);
drop function if exists public.academic_events_guard();
drop function if exists public.require_term_date_reason();
drop function if exists public.record_calendar_history();
drop function if exists public.calendar_change_reason();
drop function if exists public.can_edit_calendar();

alter table public.staff_assignments drop constraint if exists staff_assignments_capability_check;
alter table public.staff_assignments add constraint staff_assignments_capability_check
  check (capability in ('department_admin', 'level_coordinator'));
alter table public.staff_assignments drop constraint if exists staff_assignments_scope;
alter table public.staff_assignments add constraint staff_assignments_scope check (
  (capability = 'department_admin' and level_code is null and course_id is null and offering_id is null)
  or (capability = 'level_coordinator' and level_code is not null and course_id is null and offering_id is null)
);

-- Restore the 033 definitions.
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
  if p_cap not in ('department_admin', 'level_coordinator') then
    raise exception 'That capability is not enabled yet.';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 8 then raise exception 'Give a reason of at least 8 characters.'; end if;
  if p_cap = 'level_coordinator' and (p_level is null or p_course is not null or p_offering is not null) then
    raise exception 'A course representative must be assigned to one level.';
  end if;
  if p_cap = 'department_admin' and (p_level is not null or p_course is not null or p_offering is not null) then
    raise exception 'A department administrator has department-wide scope.';
  end if;
  if not exists (select 1 from public.profiles where id = p_user and verification_status = 'verified') then
    raise exception 'Only verified students can be given staff capabilities.';
  end if;

  if p_cap = 'level_coordinator' then
    if v_expires is null then
      select ((ends_on + 1)::timestamp at time zone 'Africa/Lagos') into v_expires
      from public.academic_sessions where is_current;
      if v_expires is null then raise exception 'Open an academic session before appointing course representatives.'; end if;
    end if;
    if v_expires <= now() then raise exception 'The expiry must be in the future.'; end if;
    if exists (
      select 1 from public.staff_assignments
      where user_id = p_user and capability = p_cap and level_code = p_level and status = 'active'
        and revoked_at is null and expires_at > now()
    ) then
      raise exception 'That person is already the course representative for this level.';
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
