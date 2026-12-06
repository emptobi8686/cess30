-- Rollback 048 (tutorial reviewers and problem reports). Fails while any tutorial_reviewer
-- assignment exists: revoke and delete those rows first. Problem reports are dropped.
drop function if exists public.resolve_problem_report(uuid, text, text);
drop function if exists public.report_problem(text, text, uuid, uuid, text);
drop table if exists public.problem_reports;
drop function if exists public.can_handle_problem_report(text, text);

drop policy if exists "tutorials_select" on public.tutorials;
create policy "tutorials_select" on public.tutorials for select to authenticated
  using (public.can_view_tutorial(id) or public.can_manage_tutorial(id));
drop policy if exists "tutorial_audiences_select" on public.tutorial_audiences;
create policy "tutorial_audiences_select" on public.tutorial_audiences for select to authenticated
  using (public.can_manage_tutorial(tutorial_id) or public.can_view_tutorial(tutorial_id));
drop function if exists public.tutorial_review_queue_ids();
drop function if exists public.can_review_tutorial(uuid);

-- Restored from 040_tutorials.sql
create or replace function public.tutorial_reviewer_allowed(p_reviewer uuid, p_tutorial public.tutorials)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select p_reviewer is not null
     and p_reviewer <> p_tutorial.created_by
     and (public.user_has_capability(p_reviewer, 'department_admin')
          or ((p_tutorial.level_code is not null or p_tutorial.course_id is not null or p_tutorial.offering_id is not null)
              and public.user_has_capability(p_reviewer, 'level_coordinator', p_tutorial.level_code, p_tutorial.course_id, p_tutorial.offering_id)));
$$;

-- Restored from 047_tutor_capability.sql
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

  if p_cap not in ('level_coordinator', 'tutor') then return false; end if;

  if p_offering_id is not null then
    select level_code into v_level from public.course_offerings where id = p_offering_id;
  elsif p_course_id is not null and v_level is null then
    select level into v_level from public.courses where id = p_course_id;
  end if;
  if v_level is null then return false; end if;

  return exists (
    select 1 from public.staff_assignments
    where user_id = p_user and capability = p_cap and level_code = v_level
      and status = 'active' and revoked_at is null and expires_at > now()
  );
end;
$$;

-- Restored from 047_tutor_capability.sql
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
  if p_cap not in ('department_admin', 'level_coordinator', 'calendar_editor', 'tutor') then
    raise exception 'That capability is not enabled yet.';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 8 then raise exception 'Give a reason of at least 8 characters.'; end if;
  if p_cap = 'level_coordinator' and (p_level is null or p_course is not null or p_offering is not null) then
    raise exception 'A course representative must be assigned to one level.';
  end if;
  if p_cap = 'tutor' and (p_level is null or p_course is not null or p_offering is not null) then
    raise exception 'A tutor must be assigned to one level.';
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

  if p_cap in ('level_coordinator', 'calendar_editor', 'tutor') then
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
      raise exception '%', case p_cap
        when 'calendar_editor' then 'That person is already a calendar editor.'
        when 'tutor' then 'That person is already a tutor for this level.'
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

alter table public.staff_assignments drop constraint if exists staff_assignments_capability_check;
alter table public.staff_assignments add constraint staff_assignments_capability_check
  check (capability in ('department_admin', 'level_coordinator', 'calendar_editor', 'tutor'));
alter table public.staff_assignments drop constraint if exists staff_assignments_scope;
alter table public.staff_assignments add constraint staff_assignments_scope check (
  (capability in ('department_admin', 'calendar_editor') and level_code is null and course_id is null and offering_id is null)
  or (capability in ('level_coordinator', 'tutor') and level_code is not null and course_id is null and offering_id is null)
);
