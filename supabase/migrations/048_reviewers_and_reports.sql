-- Migration 048: Tutorial reviewers and student problem reports (workstream W5).
--
-- Adds:
--   * the tutorial_reviewer capability, scoped to one level: reviews tutorials for that level
--     (never their own) and reads them to do so. It cannot edit, publish or remove anything, and
--     it never passes a course-representative or tutor check;
--   * problem_reports: a student reports a timetable error, an academic correction or an app
--     problem. Timetable and academic reports reach the course representatives of the level and
--     administrators; app reports reach administrators only. Reporters are never shown to course
--     representatives (the app shows "a level 200 student").
-- Rollback: supabase/rollback/048_reviewers_and_reports_down.sql

-- 1. tutorial_reviewer -----------------------------------------------------------------------
alter table public.staff_assignments drop constraint if exists staff_assignments_capability_check;
alter table public.staff_assignments add constraint staff_assignments_capability_check
  check (capability in ('department_admin', 'level_coordinator', 'calendar_editor', 'tutor', 'tutorial_reviewer'));
alter table public.staff_assignments drop constraint if exists staff_assignments_scope;
alter table public.staff_assignments add constraint staff_assignments_scope check (
  (capability in ('department_admin', 'calendar_editor') and level_code is null and course_id is null and offering_id is null)
  or (capability in ('level_coordinator', 'tutor', 'tutorial_reviewer') and level_code is not null and course_id is null and offering_id is null)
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

  -- Level-scoped capabilities match their own capability only.
  if p_cap not in ('level_coordinator', 'tutor', 'tutorial_reviewer') then return false; end if;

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
  if p_cap not in ('department_admin', 'level_coordinator', 'calendar_editor', 'tutor', 'tutorial_reviewer') then
    raise exception 'That capability is not enabled yet.';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 8 then raise exception 'Give a reason of at least 8 characters.'; end if;
  if p_cap = 'level_coordinator' and (p_level is null or p_course is not null or p_offering is not null) then
    raise exception 'A course representative must be assigned to one level.';
  end if;
  if p_cap = 'tutor' and (p_level is null or p_course is not null or p_offering is not null) then
    raise exception 'A tutor must be assigned to one level.';
  end if;
  if p_cap = 'tutorial_reviewer' and (p_level is null or p_course is not null or p_offering is not null) then
    raise exception 'A tutorial reviewer must be assigned to one level.';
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

  if p_cap in ('level_coordinator', 'calendar_editor', 'tutor', 'tutorial_reviewer') then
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
        when 'tutorial_reviewer' then 'That person already reviews tutorials for this level.'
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

-- Reviewers: department admins, the course rep for the scope, or a tutorial reviewer for it.
-- Never the creator.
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
              and (public.user_has_capability(p_reviewer, 'level_coordinator', p_tutorial.level_code, p_tutorial.course_id, p_tutorial.offering_id)
                   or public.user_has_capability(p_reviewer, 'tutorial_reviewer', p_tutorial.level_code, p_tutorial.course_id, p_tutorial.offering_id))));
$$;

-- Read access for reviewing: a tutorial the caller may review that is not removed.
create or replace function public.can_review_tutorial(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.tutorials t
    where t.id = p_id and t.status <> 'removed' and public.tutorial_reviewer_allowed(auth.uid(), t)
  );
$$;

-- The review queue: tutorials waiting for review that the caller may review.
create or replace function public.tutorial_review_queue_ids()
returns setof uuid
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select t.id from public.tutorials t
  where t.status = 'in_review' and t.review_status in ('pending', 'changes_requested')
    and public.tutorial_reviewer_allowed(auth.uid(), t)
  order by t.updated_at
  limit 200;
$$;

drop policy if exists "tutorials_select" on public.tutorials;
create policy "tutorials_select" on public.tutorials for select to authenticated
  using (public.can_view_tutorial(id) or public.can_manage_tutorial(id) or public.can_review_tutorial(id));
drop policy if exists "tutorial_audiences_select" on public.tutorial_audiences;
create policy "tutorial_audiences_select" on public.tutorial_audiences for select to authenticated
  using (public.can_manage_tutorial(tutorial_id) or public.can_view_tutorial(tutorial_id) or public.can_review_tutorial(tutorial_id));

-- 2. Problem reports ----------------------------------------------------------------------
create table if not exists public.problem_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('timetable', 'academic', 'app')),
  level_code text check (level_code in ('100', '200', '300', '400', '500')),
  lecture_session_id uuid references public.lecture_sessions(id) on delete set null,
  course_id uuid references public.courses(id) on delete set null,
  page_path text check (page_path is null or (length(page_path) <= 200 and page_path like '/%')),
  details text not null check (length(trim(details)) between 10 and 2000),
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  resolved_by uuid references public.profiles(id) on delete set null,
  resolved_at timestamptz,
  resolution_note text check (resolution_note is null or length(resolution_note) <= 1000),
  created_at timestamptz not null default now(),
  constraint problem_reports_app_has_no_level check (kind <> 'app' or level_code is null),
  constraint problem_reports_resolution check (
    (status = 'open' and resolved_at is null and resolved_by is null)
    or (status <> 'open' and resolved_at is not null)
  )
);
create index if not exists problem_reports_open_idx on public.problem_reports (status, level_code, created_at);
create index if not exists problem_reports_reporter_idx on public.problem_reports (reporter_id, created_at desc);
alter table public.problem_reports enable row level security;

-- Who handles a report: administrators always; course reps of its level for timetable and
-- academic reports.
create or replace function public.can_handle_problem_report(p_kind text, p_level_code text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.user_has_capability(auth.uid(), 'department_admin')
      or (p_kind in ('timetable', 'academic') and p_level_code is not null
          and public.user_has_capability(auth.uid(), 'level_coordinator', p_level_code));
$$;

drop policy if exists "problem_reports_select" on public.problem_reports;
create policy "problem_reports_select" on public.problem_reports for select to authenticated
  using (reporter_id = auth.uid() or public.can_handle_problem_report(kind, level_code));
-- Writes go through report_problem and resolve_problem_report only.
revoke all on public.problem_reports from anon, authenticated;
grant select on public.problem_reports to authenticated;

create or replace function public.report_problem(
  p_kind text, p_details text, p_lecture_session_id uuid default null, p_course_id uuid default null, p_page_path text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_status text;
  v_level text;
  v_course uuid := p_course_id;
  v_id uuid;
begin
  if v_uid is null then raise exception 'Authenticated session required.'; end if;
  select verification_status into v_status from public.profiles where id = v_uid;
  if v_status is null or v_status = 'suspended' then raise exception 'Your account cannot send reports.'; end if;
  if p_kind not in ('timetable', 'academic', 'app') then raise exception 'Choose what the problem is about.'; end if;
  if length(trim(coalesce(p_details, ''))) < 10 then raise exception 'Describe the problem in at least 10 characters.'; end if;
  if length(trim(p_details)) > 2000 then raise exception 'Keep the description under 2000 characters.'; end if;
  if (select count(*) from public.problem_reports where reporter_id = v_uid and created_at > now() - interval '1 day') >= 5 then
    raise exception 'You have sent 5 reports today. Try again tomorrow.';
  end if;

  if p_kind <> 'app' then
    if p_lecture_session_id is not null then
      select course_id into v_course from public.lecture_sessions where id = p_lecture_session_id;
      if not found then raise exception 'That lecture no longer exists.'; end if;
    end if;
    if v_course is not null then
      select level into v_level from public.courses where id = v_course;
    end if;
    if v_level is null then
      select sp.level_code into v_level from public.student_placements sp
      where sp.student_id = v_uid and sp.session_id = public.current_session_id();
    end if;
  else
    v_course := null;
  end if;

  insert into public.problem_reports (reporter_id, kind, level_code, lecture_session_id, course_id, page_path, details)
  values (v_uid, p_kind, v_level, case when p_kind = 'app' then null else p_lecture_session_id end, v_course,
          nullif(left(trim(coalesce(p_page_path, '')), 200), ''), trim(p_details))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.resolve_problem_report(p_id uuid, p_decision text, p_note text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.problem_reports%rowtype;
begin
  if v_uid is null then raise exception 'Authenticated session required.'; end if;
  if p_decision not in ('resolved', 'dismissed') then raise exception 'Choose how to close the report.'; end if;
  select * into v_row from public.problem_reports where id = p_id for update;
  if not found then raise exception 'Report not found.'; end if;
  if not public.can_handle_problem_report(v_row.kind, v_row.level_code) then raise exception 'You cannot handle this report.'; end if;
  if v_row.reporter_id = v_uid then raise exception 'You cannot close your own report.'; end if;
  if v_row.status <> 'open' then raise exception 'This report is already closed.'; end if;
  if p_decision = 'dismissed' and length(trim(coalesce(p_note, ''))) < 8 then
    raise exception 'Add a note of at least 8 characters to dismiss a report.';
  end if;
  update public.problem_reports
  set status = p_decision, resolved_by = v_uid, resolved_at = now(),
      resolution_note = nullif(left(trim(coalesce(p_note, '')), 1000), '')
  where id = p_id;
end;
$$;

-- 3. Function privileges -------------------------------------------------------------------
revoke all on function
  public.can_review_tutorial(uuid), public.tutorial_review_queue_ids(), public.can_handle_problem_report(text, text),
  public.report_problem(text, text, uuid, uuid, text), public.resolve_problem_report(uuid, text, text)
from public, anon;
grant execute on function
  public.can_review_tutorial(uuid), public.tutorial_review_queue_ids(), public.can_handle_problem_report(text, text),
  public.report_problem(text, text, uuid, uuid, text), public.resolve_problem_report(uuid, text, text)
to authenticated, service_role;
revoke all on function public.tutorial_reviewer_allowed(uuid, public.tutorials) from public, anon, authenticated;
