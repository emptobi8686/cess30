-- Rollback for 057_auto_enrolment_and_reach. Stops automatic enrolment, removes the reach count and
-- restores the 056 practice functions (questions from earlier files count again).
-- Enrolments the migration or its triggers created are KEPT: they are real enrolments students now
-- rely on to see content. To list them: source = 'auto_level' and created_at after the 057 apply time.
drop trigger if exists student_placements_auto_enrol on public.student_placements;
drop trigger if exists course_offerings_auto_enrol on public.course_offerings;
drop function if exists public.enrol_confirmed_placement();
drop function if exists public.enrol_level_into_new_offering();
drop function if exists public.audience_reach(jsonb);

-- 056 versions:
create or replace function public.ai_practice_count(p_tutorial uuid)
returns integer
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case when public.can_view_tutorial(p_tutorial)
    then (select count(*)::integer from public.ai_questions where tutorial_id = p_tutorial and status = 'approved')
    else 0 end;
$$;

-- Starts a test of 5-20 random approved questions (default 10; fewer when fewer exist).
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
    select id from public.ai_questions
    where tutorial_id = p_tutorial and status = 'approved'
    order by random()
    limit least(greatest(coalesce(p_count, 10), 5), 20)
  ) q;
  if v_ids is null then
    raise exception 'There are no practice questions for this material yet.' using errcode = '22023';
  end if;
  insert into public.ai_practice_attempts (tutorial_id, user_id, question_ids, total)
  values (p_tutorial, v_uid, v_ids, cardinality(v_ids))
  returning id into v_id;
  return v_id;
end;
$$;

