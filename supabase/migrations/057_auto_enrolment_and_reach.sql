-- 057: students reach course-offering content without a manual enrolment step; practice tests use
-- only questions made from the material's current file; staff can see how many students an
-- audience reaches before they publish.
--
-- 1. Auto-enrolment. When a student's placement becomes 'confirmed', they are enrolled ('core',
--    source 'auto_level') in every non-cancelled offering at their level in that session's
--    semesters (the same rule as the existing "Enrol all confirmed students" button). When a new
--    offering is created, the confirmed students of its session and level are enrolled. Rows are only ever added (on conflict do nothing); nothing
--    is dropped or deleted, so manual drops and carry-overs are left alone.
-- 2. Backfill. Existing confirmed placements get the same enrolments once.
-- 3. Practice. ai_practice_count and start_ai_practice ignore questions whose source_path is not
--    the material's current storage_path (questions from a replaced file).
-- 4. audience_reach(rows): how many verified students an audience list reaches. Staff and admins.

-- 1a. Enrol one confirmed placement ------------------------------------------------------------
create or replace function public.enrol_confirmed_placement()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.status = 'confirmed' then
    insert into public.course_enrollments (student_id, offering_id, enrolment_type, source, created_by)
    select new.student_id, o.id, 'core', 'auto_level', auth.uid()
    from public.course_offerings o
    join public.semesters s on s.id = o.semester_id
    where s.session_id = new.session_id
      and o.level_code = new.level_code
      and o.status <> 'cancelled'
    on conflict (student_id, offering_id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists student_placements_auto_enrol on public.student_placements;
create trigger student_placements_auto_enrol
  after insert or update of status, level_code, session_id on public.student_placements
  for each row execute function public.enrol_confirmed_placement();

-- 1b. Enrol confirmed students in a newly created offering -------------------------------------
create or replace function public.enrol_level_into_new_offering()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.status <> 'cancelled' then
    insert into public.course_enrollments (student_id, offering_id, enrolment_type, source, created_by)
    select p.student_id, new.id, 'core', 'auto_level', auth.uid()
    from public.semesters s
    join public.student_placements p
      on p.session_id = s.session_id and p.level_code = new.level_code and p.status = 'confirmed'
    where s.id = new.semester_id
    on conflict (student_id, offering_id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists course_offerings_auto_enrol on public.course_offerings;
create trigger course_offerings_auto_enrol
  after insert on public.course_offerings
  for each row execute function public.enrol_level_into_new_offering();

revoke all on function public.enrol_confirmed_placement(), public.enrol_level_into_new_offering()
  from public, anon, authenticated;

-- 2. One-time backfill (adds rows only) --------------------------------------------------------
insert into public.course_enrollments (student_id, offering_id, enrolment_type, source, created_by)
select p.student_id, o.id, 'core', 'auto_level', null
from public.student_placements p
join public.semesters s on s.session_id = p.session_id
join public.course_offerings o on o.semester_id = s.id and o.level_code = p.level_code
where p.status = 'confirmed'
  and o.status <> 'cancelled'
on conflict (student_id, offering_id) do nothing;

-- 3. Practice uses the current file only -------------------------------------------------------
create or replace function public.ai_practice_count(p_tutorial uuid)
returns integer
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case when public.can_view_tutorial(p_tutorial)
    then (select count(*)::integer from public.ai_questions q
          join public.tutorials t on t.id = q.tutorial_id
          where q.tutorial_id = p_tutorial and q.status = 'approved' and q.source_path = t.storage_path)
    else 0 end;
$$;

create or replace function public.start_ai_practice(p_tutorial uuid, p_count integer default 10)
returns uuid
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_ids uuid[];
  v_id uuid;
begin
  if v_uid is null or not public.can_view_tutorial(p_tutorial) then
    raise exception 'You cannot practise with this material.' using errcode = '42501';
  end if;
  if (select count(*) from public.ai_practice_attempts
      where user_id = v_uid and started_at > now() - interval '24 hours') >= 30 then
    raise exception 'You have reached today''s practice limit. Try again tomorrow.' using errcode = '22023';
  end if;
  select array_agg(id) into v_ids from (
    select q.id from public.ai_questions q
    join public.tutorials t on t.id = q.tutorial_id
    where q.tutorial_id = p_tutorial and q.status = 'approved' and q.source_path = t.storage_path
    order by random()
    limit least(greatest(coalesce(p_count, 10), 5), 20)
  ) x;
  if v_ids is null then
    raise exception 'There are no practice questions for this material yet.' using errcode = '22023';
  end if;
  insert into public.ai_practice_attempts (tutorial_id, user_id, question_ids, total)
  values (p_tutorial, v_uid, v_ids, cardinality(v_ids))
  returning id into v_id;
  return v_id;
end;
$$;

-- 4. Audience reach ----------------------------------------------------------------------------
create or replace function public.audience_reach(p_rows jsonb)
returns integer
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if not (public.is_admin() or exists (
    select 1 from public.staff_assignments
    where user_id = auth.uid() and status = 'active' and revoked_at is null
      and (expires_at is null or expires_at > now()))) then
    raise exception 'Staff access required.' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    return 0;
  end if;
  if jsonb_array_length(p_rows) > 20 then
    raise exception 'Choose at most 20 audiences.' using errcode = '22023';
  end if;
  return (
    select count(*)::integer from public.profiles p
    where p.verification_status = 'verified'
      and not exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role = 'admin')
      and exists (
        select 1 from jsonb_array_elements(p_rows) r
        where public.audience_matches_for(p.id, r->>'audience_kind',
          nullif(r->>'department_id', '')::uuid, nullif(r->>'level_code', ''),
          nullif(r->>'course_id', '')::uuid, nullif(r->>'offering_id', '')::uuid, null, null)));
end;
$$;

revoke all on function public.audience_reach(jsonb) from public, anon;
grant execute on function public.audience_reach(jsonb) to authenticated, service_role;
