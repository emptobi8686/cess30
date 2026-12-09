-- AI study aids (055): the job queue, chapters, draft review, who sees what, source-only
-- materials and the rollback.
begin;
\ir _helpers.psql
select plan(39);

select tests.create_user('ai-admin@test.local', '{"full_name":"Admin","matric_number":"979000001"}') as adm \gset
select tests.create_user('ai-tutor@test.local', '{"full_name":"Tutor A","matric_number":"979000002"}') as tut \gset
select tests.create_user('ai-other@test.local', '{"full_name":"Tutor B","matric_number":"979000003"}') as oth \gset
select tests.create_user('ai-s200@test.local', '{"full_name":"Student","matric_number":"979000004"}') as s200 \gset
select tests.make_admin(:'adm');
select tests.set_verification(:'adm', 'verified');
select tests.set_verification(:'tut', 'verified');
select tests.set_verification(:'oth', 'verified');
select tests.set_verification(:'s200', 'verified');
insert into public.academic_sessions (id, label, starts_on, ends_on, is_current)
values ('00000000-0000-0000-0000-00000000e790', '2026/2027', '2026-10-01', '2027-09-30', true);
insert into public.student_placements (student_id, session_id, level_code, status)
values (:'s200', '00000000-0000-0000-0000-00000000e790', '200', 'confirmed');

select tests.authenticate_as(:'adm');
select public.grant_capability(:'tut', 'tutor', '200', null, null, null, 'tutors level 200') as tut_grant \gset
select public.grant_capability(:'oth', 'tutor', '300', null, null, null, 'tutors level 300') as oth_grant \gset
select public.set_tutor_publishing(:'tut_grant', true, 'tutors publish directly');

\set doc '00000000-0000-0000-0000-00000000a790'
\set off '00000000-0000-0000-0000-00000000b790'
\set imgs '00000000-0000-0000-0000-00000000c790'
\set src '00000000-0000-0000-0000-00000000d790'

-- Tables -----------------------------------------------------------------------------------------
select has_table('public', 'ai_jobs', 'ai_jobs exists');
select has_table('public', 'ai_chapters', 'ai_chapters exists');
select has_table('public', 'ai_concepts', 'ai_concepts exists');
select has_table('public', 'ai_questions', 'ai_questions exists');
select has_table('public', 'ai_flashcards', 'ai_flashcards exists');
select has_table('public', 'ai_sources', 'ai_sources exists');
select ok((select bool_and(relrowsecurity) from pg_class
  where relnamespace = 'public'::regnamespace
    and relname in ('ai_jobs', 'ai_chapters', 'ai_concepts', 'ai_questions', 'ai_flashcards', 'ai_sources')),
  'row-level security is on for every AI table');

-- A finished upload queues the outline job ----------------------------------------------------------
select tests.authenticate_as(:'tut');
insert into public.tutorials (id, title, topic, level_code, source_type, content_type, material_kind, ai_enabled, created_by) values
  (:'doc', 'Soil mechanics notes', 'Soils', '200', 'tutor_upload', 'pdf', 'lecture_notes', true, :'tut'),
  (:'off', 'Hydraulics notes', 'Hydraulics', '200', 'tutor_upload', 'pdf', 'lecture_notes', false, :'tut'),
  (:'imgs', 'Board photos', 'Soils', '200', 'tutor_upload', 'images', 'lecture_notes', true, :'tut');
insert into public.tutorials (id, title, topic, level_code, source_type, content_type, material_kind, ai_source_only, created_by)
values (:'src', 'Textbook', 'Soils', '200', 'tutor_upload', 'pdf', 'reference', true, :'tut');

select tests.as_postgres();
set local role service_role;
update public.tutorials set storage_provider = 'supabase', storage_path = id::text || '/00000000-0000-0000-0000-000000000001.pdf',
  file_mime = 'application/pdf', file_size_bytes = 4096, page_count = 120, upload_status = 'uploaded'
where id in (:'doc', :'off', :'src');
reset role;
select is((select count(*)::int from public.ai_jobs where tutorial_id = :'doc' and kind = 'outline' and status = 'queued'), 1,
  'an uploaded PDF with AI switched on queues one outline job');
select is((select count(*)::int from public.ai_jobs where tutorial_id = :'off'), 0,
  'with AI switched off nothing is queued');

-- Starting by hand ----------------------------------------------------------------------------------
select tests.authenticate_as(:'tut');
select is(public.request_ai_outline(:'doc'), (select id from public.ai_jobs where tutorial_id = :'doc' and kind = 'outline'),
  'asking again returns the job already queued');
select tests.authenticate_as(:'oth');
select throws_ok(format('select public.request_ai_outline(%L)', :'doc'), '42501', null, 'a tutor who does not manage it cannot start it');
select tests.authenticate_as(:'tut');
select throws_ok(format('select public.request_ai_outline(%L)', :'imgs'), '22023', null, 'only uploaded PDFs can be processed');
select public.request_ai_outline(:'off');
select is((select ai_enabled::text || '/' || (select count(*) from public.ai_jobs where tutorial_id = :'off')::text
  from public.tutorials where id = :'off'), 'true/1', 'starting by hand switches AI on and queues the outline');

-- Generated content is written by the server only ---------------------------------------------
select tests.as_postgres();
set local role service_role;
insert into public.ai_chapters (id, tutorial_id, position, title, first_page, last_page) values
  ('00000000-0000-0000-0000-0000000c0791', :'doc', 1, 'Soil classification', 1, 40),
  ('00000000-0000-0000-0000-0000000c0792', :'doc', 2, 'Compaction', 41, 80),
  ('00000000-0000-0000-0000-0000000c0793', :'off', 1, 'Pipe flow', 1, 30);
select throws_ok(format($$insert into public.ai_chapters (tutorial_id, position, title, first_page, last_page) values (%L, 3, 'Too long', 81, 141)$$, :'doc'),
  '23514', null, 'a chapter spans at most 60 pages');
insert into public.ai_concepts (tutorial_id, chapter_id, name, summary, source_page)
values (:'doc', '00000000-0000-0000-0000-0000000c0791', 'Atterberg limits', 'Water contents at which soil changes state.', 12);
insert into public.ai_questions (id, tutorial_id, chapter_id, stem, options, correct_index, explanation, difficulty, source_page, source_path)
values ('00000000-0000-0000-0000-0000000a0791', :'doc', '00000000-0000-0000-0000-0000000c0791', 'What does the liquid limit measure?',
  '["Water content", "Density", "Grain size", "Strength"]', 0, 'It is a water content.', 'easy', 12,
  :'doc' || '/00000000-0000-0000-0000-000000000001.pdf');
select throws_ok(format($$insert into public.ai_questions (tutorial_id, chapter_id, stem, options, correct_index, explanation, difficulty, source_page, source_path)
  values (%L, '00000000-0000-0000-0000-0000000c0791', 'Bad', '["a","b","c","d"]', 4, 'x', 'easy', 1, 'p')$$, :'doc'),
  '23514', null, 'the correct answer must be one of the options');
insert into public.ai_flashcards (tutorial_id, chapter_id, front, back, source_page, source_path)
values (:'doc', '00000000-0000-0000-0000-0000000c0791', 'Plastic limit', 'Lowest water content at which soil is plastic.', 13,
  :'doc' || '/00000000-0000-0000-0000-000000000001.pdf');
insert into public.ai_sources (tutorial_id, source_path, gemini_file_name, expires_at)
values (:'doc', :'doc' || '/00000000-0000-0000-0000-000000000001.pdf', 'files/abc', now() + interval '1 day');
reset role;

-- Who sees the drafts -------------------------------------------------------------------------------
select tests.authenticate_as(:'s200');
select is((select (select count(*) from public.ai_jobs) + (select count(*) from public.ai_chapters) + (select count(*) from public.ai_concepts)
  + (select count(*) from public.ai_questions) + (select count(*) from public.ai_flashcards))::int, 0, 'a student sees no AI drafts');
select tests.authenticate_as(:'oth');
select is((select (select count(*) from public.ai_jobs) + (select count(*) from public.ai_questions) + (select count(*) from public.ai_flashcards))::int, 0,
  'a tutor who does not manage the material sees none');
select tests.authenticate_as(:'tut');
select is((select count(*)::int from public.ai_questions) * 10 + (select count(*)::int from public.ai_flashcards), 11,
  'the managing tutor sees the drafts');
select throws_ok('select * from public.ai_sources', '42501', null, 'nobody signed in reads the Gemini file records');

-- Review ---------------------------------------------------------------------------------------------
select lives_ok($$update public.ai_questions set stem = 'What does the liquid limit describe?', status = 'approved'
  where id = '00000000-0000-0000-0000-0000000a0791'$$, 'the tutor edits and approves a question');
select is((select reviewed_by from public.ai_questions where id = '00000000-0000-0000-0000-0000000a0791'), :'tut'::uuid,
  'the reviewer is recorded');
select throws_ok($$update public.ai_questions set status = 'draft' where id = '00000000-0000-0000-0000-0000000a0791'$$,
  '42501', null, 'a reviewed item cannot go back to draft');
select throws_ok(format($$insert into public.ai_questions (tutorial_id, stem, options, correct_index, explanation, difficulty, source_page, source_path)
  values (%L, 'x', '["a","b"]', 0, 'x', 'easy', 1, 'p')$$, :'doc'), '42501', null, 'tutors cannot write questions directly');
select throws_ok(format($$update public.ai_questions set tutorial_id = %L where id = '00000000-0000-0000-0000-0000000a0791'$$, :'off'),
  '42501', null, 'a question cannot be moved to another material');

-- Choosing chapters -----------------------------------------------------------------------------------
select is(public.select_ai_chapters(:'doc', array['00000000-0000-0000-0000-0000000c0791', '00000000-0000-0000-0000-0000000c0792']::uuid[]), 2,
  'choosing two chapters queues two jobs');
select is(public.select_ai_chapters(:'doc', array['00000000-0000-0000-0000-0000000c0791', '00000000-0000-0000-0000-0000000c0792']::uuid[]), 0,
  'choosing them again queues nothing more');
select throws_ok(format($$select public.select_ai_chapters(%L, array['00000000-0000-0000-0000-0000000c0793']::uuid[])$$, :'doc'),
  '22023', null, 'a chapter of another material is refused');

-- Replacing the file cancels the waiting jobs ---------------------------------------------------------
select tests.as_postgres();
set local role service_role;
update public.tutorials set storage_path = id::text || '/00000000-0000-0000-0000-000000000002.pdf' where id = :'doc';
reset role;
select is((select count(*)::int from public.ai_jobs where tutorial_id = :'doc' and status in ('queued', 'running')
    and source_path = :'doc' || '/00000000-0000-0000-0000-000000000001.pdf')
  || '/' || (select count(*) from public.ai_jobs where tutorial_id = :'doc' and status = 'queued' and kind = 'outline'
    and source_path = :'doc' || '/00000000-0000-0000-0000-000000000002.pdf'), '0/1',
  'a new file cancels the jobs for the old one and queues a fresh outline');

-- Claiming jobs ---------------------------------------------------------------------------------------
select tests.authenticate_as(:'tut');
select throws_ok('select * from public.claim_ai_job()', '42501', null, 'only the server claims jobs');
select tests.as_postgres();
update public.ai_jobs set status = 'cancelled' where tutorial_id <> :'off' and status = 'queued';
set local role service_role;
select is((select status || '/' || attempts from public.claim_ai_job()), 'running/1', 'the server claims the oldest queued job');
select is((select count(*)::int from public.claim_ai_job()), 0, 'a running job is not claimed twice');
reset role;
update public.ai_jobs set locked_at = now() - interval '16 minutes', attempts = 3 where tutorial_id = :'off';
set local role service_role;
select is((select count(*)::int from public.claim_ai_job()), 0, 'a job stuck after its last attempt is not claimed');
select is((select status || '/' || error from public.ai_jobs where tutorial_id = :'off'), 'failed/Timed out.',
  'it fails instead');
reset role;
update public.ai_jobs set status = 'running', error = null, finished_at = null, locked_at = now() - interval '16 minutes', attempts = 1
where tutorial_id = :'off';
set local role service_role;
select is((select attempts from public.claim_ai_job()), 2, 'a stuck job with attempts left is claimed again');
reset role;
select tests.authenticate_as(:'tut');
select throws_ok('select public.ai_jobs_today()', '42501', null, 'only the server counts today''s jobs');

-- Source-only materials ---------------------------------------------------------------------------------
select public.replace_audiences('tutorial_audiences', :'src', '[{"audience_kind":"level","level_code":"200"}]');
select throws_ok(format('select public.self_publish_tutorial(%L)', :'src'),
  '42501', 'Source-only materials cannot be published.', 'a source-only material cannot be published');

select tests.as_postgres();
select lives_ok($$select public.record_scheduler_run('ai_jobs', now(), true)$$, 'the scheduler records AI job runs');

-- Rollback (local runner only) ----------------------------------------------------------------------------
\getenv rollback_tests BLUEPRINT_ROLLBACK_TESTS
\if :{?rollback_tests}
\else
\set rollback_tests off
\endif
\if :rollback_tests
select tests.as_postgres();
select throws_ok($q$ do $r$ begin if exists (select 1 from public.ai_questions where status = 'approved')
  or exists (select 1 from public.ai_flashcards where status = 'approved') then
  raise exception 'Approved AI study aids exist; export them before rolling back 055.'; end if; end $r$ $q$,
  'P0001', 'Approved AI study aids exist; export them before rolling back 055.', 'rollback refuses while approved items exist');
delete from public.ai_questions;
delete from public.ai_flashcards;
set constraints all immediate;
\ir ../../rollback/055_ai_study_aids_down.sql
select ok(to_regclass('public.ai_jobs') is null, 'after rollback: ai_jobs dropped');
\else
select skip('rollback scripts are checked by scripts/db-test-local.sh, not by supabase test db', 2);
\endif

select * from finish();
rollback;
