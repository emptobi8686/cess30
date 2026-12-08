-- Rollback for 055_ai_study_aids.
-- Refuses while approved questions or flashcards exist: they are a tutor's reviewed work.
-- Drafts, chapters, concepts and the job history are removed with their tables.
do $$
begin
  if exists (select 1 from public.ai_questions where status = 'approved')
     or exists (select 1 from public.ai_flashcards where status = 'approved') then
    raise exception 'Approved AI study aids exist; export them before rolling back 055.';
  end if;
end;
$$;

alter table public.scheduler_runs drop constraint if exists scheduler_runs_job_check;
delete from public.scheduler_runs where job = 'ai_jobs';
alter table public.scheduler_runs add constraint scheduler_runs_job_check
  check (job in ('notifications', 'tutorial_links'));

drop trigger if exists tutorials_source_only_guard on public.tutorials;
drop function if exists public.tutorials_source_only_guard();
drop trigger if exists tutorials_ai_queue on public.tutorials;
drop function if exists public.tutorials_ai_queue();

drop function if exists public.ai_jobs_today();
drop function if exists public.claim_ai_job();
drop function if exists public.select_ai_chapters(uuid, uuid[]);
drop function if exists public.request_ai_outline(uuid);
drop function if exists public.ai_enqueue(uuid, text, uuid, text, uuid);

drop table if exists public.ai_sources;
drop table if exists public.ai_flashcards;
drop table if exists public.ai_questions;
drop table if exists public.ai_concepts;
drop table if exists public.ai_jobs;
drop table if exists public.ai_chapters;
drop function if exists public.ai_items_review_stamp();
drop function if exists public.ai_question_shape_ok(jsonb, integer);

revoke insert (ai_enabled, ai_source_only) on public.tutorials from authenticated;
revoke update (ai_enabled, ai_source_only) on public.tutorials from authenticated;
alter table public.tutorials drop column if exists ai_source_only, drop column if exists ai_enabled;
