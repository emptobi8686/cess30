-- 055: AI study aids, phase 1.
--
-- Tutors can let BLUEPRINT send an uploaded PDF to Google Gemini, which finds its chapters and
-- drafts key concepts, multiple-choice questions and flashcards per chosen chapter. Drafts are
-- seen only by people who manage the material, and nothing reaches students in this phase.
--
--   * tutorials.ai_enabled: the tutor wants study aids for this PDF.
--   * tutorials.ai_source_only: the file may be read by the AI but never published to students.
--   * ai_jobs: the queue. A finished upload queues an outline job; choosing chapters queues one
--     job per chapter. Only the server (service role) claims and finishes jobs.
--   * ai_chapters, ai_concepts, ai_questions, ai_flashcards: generated content, written only by
--     the server. Tutors may edit questions and flashcards and approve or reject them.
--   * ai_sources: which Gemini file holds which upload (server only).
--
-- Nothing existing changes: two columns with defaults and new tables only.

-- 1. Tutorial switches --------------------------------------------------------------------------
alter table public.tutorials
  add column if not exists ai_enabled boolean not null default false,
  add column if not exists ai_source_only boolean not null default false;
comment on column public.tutorials.ai_enabled is 'The tutor asked for AI study aids from this PDF.';
comment on column public.tutorials.ai_source_only is 'The file is only a source for AI study aids and can never be published.';
grant insert (ai_enabled, ai_source_only) on public.tutorials to authenticated;
grant update (ai_enabled, ai_source_only) on public.tutorials to authenticated;

-- 2. Tables -------------------------------------------------------------------------------------
create or replace function public.ai_question_shape_ok(p_options jsonb, p_correct integer)
returns boolean
language sql
immutable
set search_path = pg_catalog
as $$
  select case
    when p_options is null or jsonb_typeof(p_options) <> 'array' then false
    when jsonb_array_length(p_options) not between 2 and 6 then false
    when p_correct is null or p_correct < 0 or p_correct >= jsonb_array_length(p_options) then false
    else not exists (
      select 1 from jsonb_array_elements(p_options) e
      where jsonb_typeof(e) <> 'string' or char_length(btrim(e #>> '{}')) = 0 or char_length(e #>> '{}') > 300)
  end;
$$;

create table if not exists public.ai_chapters (
  id uuid primary key default gen_random_uuid(),
  tutorial_id uuid not null references public.tutorials(id) on delete cascade,
  position integer not null check (position between 1 and 500),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  first_page integer not null check (first_page >= 1),
  last_page integer not null,
  selected boolean not null default false,
  created_at timestamptz not null default now(),
  constraint ai_chapters_page_span check (last_page >= first_page and last_page - first_page < 60),
  constraint ai_chapters_position_unique unique (tutorial_id, position)
);

create table if not exists public.ai_jobs (
  id uuid primary key default gen_random_uuid(),
  tutorial_id uuid not null references public.tutorials(id) on delete cascade,
  kind text not null check (kind in ('outline', 'chapter')),
  chapter_id uuid references public.ai_chapters(id) on delete cascade,
  status text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  attempts integer not null default 0 check (attempts between 0 and 3),
  source_path text not null,
  error text check (error is null or char_length(error) <= 200),
  run_after timestamptz not null default now(),
  locked_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  input_tokens integer check (input_tokens is null or input_tokens >= 0),
  output_tokens integer check (output_tokens is null or output_tokens >= 0),
  constraint ai_jobs_chapter_kind check ((kind = 'chapter') = (chapter_id is not null))
);
create unique index if not exists ai_jobs_one_active on public.ai_jobs
  (tutorial_id, kind, coalesce(chapter_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where status in ('queued', 'running');
create index if not exists ai_jobs_queue_idx on public.ai_jobs (status, run_after, created_at);
create index if not exists ai_jobs_tutorial_idx on public.ai_jobs (tutorial_id, created_at desc);

create table if not exists public.ai_concepts (
  id uuid primary key default gen_random_uuid(),
  tutorial_id uuid not null references public.tutorials(id) on delete cascade,
  chapter_id uuid not null references public.ai_chapters(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  summary text not null check (char_length(btrim(summary)) between 1 and 1000),
  source_page integer not null check (source_page >= 1),
  created_at timestamptz not null default now()
);
create index if not exists ai_concepts_chapter_idx on public.ai_concepts (chapter_id);

create table if not exists public.ai_questions (
  id uuid primary key default gen_random_uuid(),
  tutorial_id uuid not null references public.tutorials(id) on delete cascade,
  chapter_id uuid references public.ai_chapters(id) on delete set null,
  stem text not null check (char_length(btrim(stem)) between 1 and 1000),
  options jsonb not null,
  correct_index integer not null,
  explanation text not null check (char_length(btrim(explanation)) between 1 and 1500),
  difficulty text not null check (difficulty in ('easy', 'medium', 'hard')),
  source_page integer not null check (source_page >= 1),
  needs_answer_check boolean not null default false,
  source_path text not null,
  status text not null default 'draft' check (status in ('draft', 'approved', 'rejected')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint ai_questions_shape check (public.ai_question_shape_ok(options, correct_index))
);
create index if not exists ai_questions_tutorial_idx on public.ai_questions (tutorial_id, status);
create index if not exists ai_questions_chapter_idx on public.ai_questions (chapter_id);

create table if not exists public.ai_flashcards (
  id uuid primary key default gen_random_uuid(),
  tutorial_id uuid not null references public.tutorials(id) on delete cascade,
  chapter_id uuid references public.ai_chapters(id) on delete set null,
  front text not null check (char_length(btrim(front)) between 1 and 300),
  back text not null check (char_length(btrim(back)) between 1 and 1000),
  source_page integer not null check (source_page >= 1),
  source_path text not null,
  status text not null default 'draft' check (status in ('draft', 'approved', 'rejected')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists ai_flashcards_tutorial_idx on public.ai_flashcards (tutorial_id, status);
create index if not exists ai_flashcards_chapter_idx on public.ai_flashcards (chapter_id);

create table if not exists public.ai_sources (
  tutorial_id uuid primary key references public.tutorials(id) on delete cascade,
  source_path text not null,
  gemini_file_name text not null check (char_length(gemini_file_name) <= 300),
  expires_at timestamptz not null,
  updated_at timestamptz not null default now()
);

-- 3. Access -------------------------------------------------------------------------------------
alter table public.ai_jobs enable row level security;
alter table public.ai_chapters enable row level security;
alter table public.ai_concepts enable row level security;
alter table public.ai_questions enable row level security;
alter table public.ai_flashcards enable row level security;
alter table public.ai_sources enable row level security;

revoke all on public.ai_jobs, public.ai_chapters, public.ai_concepts, public.ai_questions,
  public.ai_flashcards, public.ai_sources from public, anon, authenticated;
grant select on public.ai_jobs, public.ai_chapters, public.ai_concepts, public.ai_questions,
  public.ai_flashcards to authenticated;
grant update (stem, options, correct_index, explanation, difficulty, status) on public.ai_questions to authenticated;
grant update (front, back, status) on public.ai_flashcards to authenticated;
grant all on public.ai_jobs, public.ai_chapters, public.ai_concepts, public.ai_questions,
  public.ai_flashcards, public.ai_sources to service_role;

drop policy if exists "ai_jobs_select" on public.ai_jobs;
create policy "ai_jobs_select" on public.ai_jobs for select to authenticated
  using (public.can_manage_tutorial(tutorial_id));
drop policy if exists "ai_chapters_select" on public.ai_chapters;
create policy "ai_chapters_select" on public.ai_chapters for select to authenticated
  using (public.can_manage_tutorial(tutorial_id));
drop policy if exists "ai_concepts_select" on public.ai_concepts;
create policy "ai_concepts_select" on public.ai_concepts for select to authenticated
  using (public.can_manage_tutorial(tutorial_id));
drop policy if exists "ai_questions_select" on public.ai_questions;
create policy "ai_questions_select" on public.ai_questions for select to authenticated
  using (public.can_manage_tutorial(tutorial_id));
drop policy if exists "ai_questions_update" on public.ai_questions;
create policy "ai_questions_update" on public.ai_questions for update to authenticated
  using (public.can_manage_tutorial(tutorial_id)) with check (public.can_manage_tutorial(tutorial_id));
drop policy if exists "ai_flashcards_select" on public.ai_flashcards;
create policy "ai_flashcards_select" on public.ai_flashcards for select to authenticated
  using (public.can_manage_tutorial(tutorial_id));
drop policy if exists "ai_flashcards_update" on public.ai_flashcards;
create policy "ai_flashcards_update" on public.ai_flashcards for update to authenticated
  using (public.can_manage_tutorial(tutorial_id)) with check (public.can_manage_tutorial(tutorial_id));
-- ai_sources: no policy; the service role only.

-- 4. Review stamp -------------------------------------------------------------------------------
create or replace function public.ai_items_review_stamp()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'draft' then
      raise exception 'A reviewed item cannot go back to draft.' using errcode = '42501';
    end if;
    new.reviewed_by := (select auth.uid());
    new.reviewed_at := now();
  end if;
  return new;
end;
$$;
revoke all on function public.ai_items_review_stamp() from public, anon, authenticated;
drop trigger if exists ai_questions_review_stamp on public.ai_questions;
create trigger ai_questions_review_stamp before update on public.ai_questions
for each row execute function public.ai_items_review_stamp();
drop trigger if exists ai_flashcards_review_stamp on public.ai_flashcards;
create trigger ai_flashcards_review_stamp before update on public.ai_flashcards
for each row execute function public.ai_items_review_stamp();

-- 5. Queue --------------------------------------------------------------------------------------
create or replace function public.ai_enqueue(p_tutorial uuid, p_kind text, p_chapter uuid, p_path text, p_by uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
begin
  select id into v_id from public.ai_jobs
  where tutorial_id = p_tutorial and kind = p_kind and chapter_id is not distinct from p_chapter
    and status in ('queued', 'running');
  if v_id is not null then
    return v_id;
  end if;
  insert into public.ai_jobs (tutorial_id, kind, chapter_id, source_path, created_by)
  values (p_tutorial, p_kind, p_chapter, p_path, p_by)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.ai_enqueue(uuid, text, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.ai_enqueue(uuid, text, uuid, text, uuid) to service_role;

create or replace function public.request_ai_outline(p_tutorial uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  t public.tutorials;
begin
  if not public.can_manage_tutorial(p_tutorial) then
    raise exception 'You cannot manage this material.' using errcode = '42501';
  end if;
  select * into t from public.tutorials where id = p_tutorial;
  if t.content_type <> 'pdf' or t.upload_status <> 'uploaded' or t.storage_path is null then
    raise exception 'Only uploaded PDFs can be turned into study aids.' using errcode = '22023';
  end if;
  if not t.ai_enabled then
    update public.tutorials set ai_enabled = true where id = p_tutorial;
  end if;
  return public.ai_enqueue(p_tutorial, 'outline', null, t.storage_path, auth.uid());
end;
$$;
revoke all on function public.request_ai_outline(uuid) from public, anon;
grant execute on function public.request_ai_outline(uuid) to authenticated, service_role;

create or replace function public.select_ai_chapters(p_tutorial uuid, p_chapters uuid[])
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_path text;
  v_chapter uuid;
  v_count integer := 0;
begin
  if not public.can_manage_tutorial(p_tutorial) then
    raise exception 'You cannot manage this material.' using errcode = '42501';
  end if;
  if exists (
    select 1 from unnest(coalesce(p_chapters, '{}'::uuid[])) as x(id)
    where not exists (select 1 from public.ai_chapters c where c.id = x.id and c.tutorial_id = p_tutorial)
  ) then
    raise exception 'Choose chapters of this material.' using errcode = '22023';
  end if;
  select storage_path into v_path from public.tutorials where id = p_tutorial;
  if v_path is null then
    raise exception 'This material has no file.' using errcode = '22023';
  end if;

  update public.ai_chapters set selected = true where tutorial_id = p_tutorial and id = any(p_chapters);
  for v_chapter in
    select id from public.ai_chapters where tutorial_id = p_tutorial and id = any(p_chapters) order by position
  loop
    if not exists (
      select 1 from public.ai_jobs
      where chapter_id = v_chapter and source_path = v_path and status in ('queued', 'running', 'succeeded')
    ) then
      perform public.ai_enqueue(p_tutorial, 'chapter', v_chapter, v_path, auth.uid());
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;
revoke all on function public.select_ai_chapters(uuid, uuid[]) from public, anon;
grant execute on function public.select_ai_chapters(uuid, uuid[]) to authenticated, service_role;

-- Takes the oldest due job. Jobs left running for 15 minutes (a crashed run) go back to the
-- queue, or fail once they have used their three attempts.
create or replace function public.claim_ai_job()
returns setof public.ai_jobs
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  update public.ai_jobs
  set status = case when attempts >= 3 then 'failed' else 'queued' end,
      error = case when attempts >= 3 then 'Timed out.' else error end,
      finished_at = case when attempts >= 3 then now() else null end,
      locked_at = null
  where status = 'running' and locked_at < now() - interval '15 minutes';

  return query
  update public.ai_jobs j
  set status = 'running', attempts = j.attempts + 1, locked_at = now()
  where j.id = (
    select q.id from public.ai_jobs q
    where q.status = 'queued' and q.run_after <= now()
    order by q.created_at, q.id
    limit 1
    for update skip locked
  )
  returning j.*;
end;
$$;
revoke all on function public.claim_ai_job() from public, anon, authenticated;
grant execute on function public.claim_ai_job() to service_role;

create or replace function public.ai_jobs_today()
returns integer
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select count(*)::integer from public.ai_jobs where attempts > 0 and created_at > now() - interval '24 hours';
$$;
revoke all on function public.ai_jobs_today() from public, anon, authenticated;
grant execute on function public.ai_jobs_today() to service_role;

-- 6. Tutorial triggers --------------------------------------------------------------------------
create or replace function public.tutorials_ai_queue()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.storage_path is distinct from old.storage_path then
    update public.ai_jobs set status = 'cancelled', finished_at = now(), locked_at = null
    where tutorial_id = new.id and status in ('queued', 'running');
  end if;
  if new.content_type = 'pdf' and new.ai_enabled and new.upload_status = 'uploaded' and new.storage_path is not null
     and (old.upload_status is distinct from 'uploaded'
          or new.storage_path is distinct from old.storage_path
          or not old.ai_enabled) then
    perform public.ai_enqueue(new.id, 'outline', null, new.storage_path, new.created_by);
  end if;
  return null;
end;
$$;
revoke all on function public.tutorials_ai_queue() from public, anon, authenticated;
drop trigger if exists tutorials_ai_queue on public.tutorials;
create trigger tutorials_ai_queue after update on public.tutorials
for each row execute function public.tutorials_ai_queue();

create or replace function public.tutorials_source_only_guard()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.ai_source_only and new.status = 'published' then
    raise exception 'Source-only materials cannot be published.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.tutorials_source_only_guard() from public, anon, authenticated;
drop trigger if exists tutorials_source_only_guard on public.tutorials;
create trigger tutorials_source_only_guard before insert or update on public.tutorials
for each row execute function public.tutorials_source_only_guard();

-- 7. Scheduler health ---------------------------------------------------------------------------
alter table public.scheduler_runs drop constraint if exists scheduler_runs_job_check;
alter table public.scheduler_runs add constraint scheduler_runs_job_check
  check (job in ('notifications', 'tutorial_links', 'ai_jobs'));
