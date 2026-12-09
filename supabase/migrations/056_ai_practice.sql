-- 056: AI practice tests (study aids, phase 2).
--
-- Students who can see a published material practise with the questions its tutor approved.
--   * ai_practice_attempts / ai_practice_answers: a student's tests. Students read only their own;
--     nobody signed in writes them directly, only through the functions below.
--   * The answers never reach the browser early: students still cannot read ai_questions (055), and
--     get_ai_practice returns the correct option and explanation only for a submitted test.
--   * Grading happens here, once: a test cannot be submitted twice.
-- Changes no existing rows. Rollback: supabase/rollback/056_ai_practice_down.sql.

create table if not exists public.ai_practice_attempts (
  id uuid primary key default gen_random_uuid(),
  tutorial_id uuid not null references public.tutorials(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  question_ids uuid[] not null check (cardinality(question_ids) between 1 and 20),
  total integer not null check (total between 1 and 20),
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  score integer check (score >= 0),
  constraint ai_practice_attempts_scored check ((submitted_at is null) = (score is null))
);
create index if not exists ai_practice_attempts_user_idx on public.ai_practice_attempts (user_id, started_at desc);
create index if not exists ai_practice_attempts_tutorial_idx on public.ai_practice_attempts (tutorial_id);
comment on table public.ai_practice_attempts is 'A student''s practice test from approved AI questions (056). Written only by the practice functions.';

create table if not exists public.ai_practice_answers (
  attempt_id uuid not null references public.ai_practice_attempts(id) on delete cascade,
  position integer not null check (position between 1 and 20),
  -- No foreign key: a question removed later must not erase the student's record.
  question_id uuid not null,
  chosen_index integer check (chosen_index between 0 and 5),
  is_correct boolean not null,
  primary key (attempt_id, position)
);

alter table public.ai_practice_attempts enable row level security;
alter table public.ai_practice_answers enable row level security;
revoke all on public.ai_practice_attempts, public.ai_practice_answers from anon, authenticated;
grant select on public.ai_practice_attempts, public.ai_practice_answers to authenticated;
grant all on public.ai_practice_attempts, public.ai_practice_answers to service_role;

drop policy if exists ai_practice_attempts_select_own on public.ai_practice_attempts;
create policy ai_practice_attempts_select_own on public.ai_practice_attempts for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists ai_practice_answers_select_own on public.ai_practice_answers;
create policy ai_practice_answers_select_own on public.ai_practice_answers for select to authenticated
  using (exists (select 1 from public.ai_practice_attempts a where a.id = attempt_id and a.user_id = (select auth.uid())));

-- How many approved questions a student can practise with (0 when they cannot see the material).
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

-- The test as the student sees it. Answers and explanations only once submitted. Internal.
create or replace function public.ai_practice_view(p_attempt uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'id', a.id,
    'tutorial_id', a.tutorial_id,
    'submitted', a.submitted_at is not null,
    'score', a.score,
    'total', a.total,
    'items', coalesce((
      select jsonb_agg(
        case when a.submitted_at is null
          then jsonb_build_object('id', x.qid, 'position', x.pos, 'stem', q.stem, 'options', q.options)
          else jsonb_build_object('id', x.qid, 'position', x.pos, 'stem', q.stem, 'options', q.options,
            'correct_index', q.correct_index, 'explanation', q.explanation, 'source_page', q.source_page,
            'chosen', ans.chosen_index, 'is_correct', coalesce(ans.is_correct, false))
        end order by x.pos)
      from unnest(a.question_ids) with ordinality as x(qid, pos)
      left join public.ai_questions q on q.id = x.qid
      left join public.ai_practice_answers ans on ans.attempt_id = a.id and ans.position = x.pos
      where a.submitted_at is not null or q.id is not null
    ), '[]'::jsonb))
  from public.ai_practice_attempts a
  where a.id = p_attempt;
$$;

create or replace function public.get_ai_practice(p_attempt uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if not exists (select 1 from public.ai_practice_attempts where id = p_attempt and user_id = auth.uid()) then
    raise exception 'This practice test is not yours.' using errcode = '42501';
  end if;
  return public.ai_practice_view(p_attempt);
end;
$$;

-- Grades a test once. p_answers maps question id -> chosen option (0-5); anything else is unanswered.
create or replace function public.submit_ai_practice(p_attempt uuid, p_answers jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_attempt public.ai_practice_attempts%rowtype;
  v_answers jsonb := case when jsonb_typeof(p_answers) = 'object' then p_answers else '{}'::jsonb end;
begin
  select * into v_attempt from public.ai_practice_attempts where id = p_attempt for update;
  if not found or v_attempt.user_id is distinct from auth.uid() then
    raise exception 'This practice test is not yours.' using errcode = '42501';
  end if;
  if v_attempt.submitted_at is not null then
    raise exception 'This practice test was already submitted.' using errcode = '22023';
  end if;

  insert into public.ai_practice_answers (attempt_id, position, question_id, chosen_index, is_correct)
  select v_attempt.id, x.pos, x.qid, c.idx, (c.idx is not null and q.correct_index = c.idx)
  from unnest(v_attempt.question_ids) with ordinality as x(qid, pos)
  left join public.ai_questions q on q.id = x.qid
  cross join lateral (
    select case
      when q.id is not null
        and jsonb_typeof(v_answers -> x.qid::text) = 'number'
        and (v_answers ->> x.qid::text) ~ '^[0-5]$'
        and (v_answers ->> x.qid::text)::integer < jsonb_array_length(q.options)
      then (v_answers ->> x.qid::text)::integer
    end as idx
  ) c;

  update public.ai_practice_attempts
  set submitted_at = now(),
      score = (select count(*)::integer from public.ai_practice_answers where attempt_id = v_attempt.id and is_correct)
  where id = v_attempt.id;
  return public.ai_practice_view(v_attempt.id);
end;
$$;

revoke all on function public.ai_practice_count(uuid), public.start_ai_practice(uuid, integer), public.ai_practice_view(uuid),
  public.get_ai_practice(uuid), public.submit_ai_practice(uuid, jsonb) from public, anon;
revoke all on function public.ai_practice_view(uuid) from authenticated;
grant execute on function public.ai_practice_count(uuid), public.start_ai_practice(uuid, integer),
  public.get_ai_practice(uuid), public.submit_ai_practice(uuid, jsonb) to authenticated;
grant execute on function public.ai_practice_count(uuid), public.start_ai_practice(uuid, integer), public.ai_practice_view(uuid),
  public.get_ai_practice(uuid), public.submit_ai_practice(uuid, jsonb) to service_role;
