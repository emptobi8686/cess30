-- AI practice tests (056): students practise with approved questions; grading is on the server and
-- the answers stay hidden until a test is submitted.
begin;
\ir _helpers.psql
select plan(30);

select tests.create_user('pr-admin@test.local', '{"full_name":"Admin","matric_number":"980000001"}') as adm \gset
select tests.create_user('pr-tutor@test.local', '{"full_name":"Tutor","matric_number":"980000002"}') as tut \gset
select tests.create_user('pr-s200@test.local', '{"full_name":"Student A","matric_number":"980000003"}') as s1 \gset
select tests.create_user('pr-s200b@test.local', '{"full_name":"Student B","matric_number":"980000004"}') as s2 \gset
select tests.create_user('pr-s300@test.local', '{"full_name":"Student C","matric_number":"980000005"}') as s3 \gset
select tests.make_admin(:'adm');
select tests.set_verification(u, 'verified') from unnest(array[:'adm', :'tut', :'s1', :'s2', :'s3']::uuid[]) as u;
insert into public.academic_sessions (id, label, starts_on, ends_on, is_current)
values ('00000000-0000-0000-0000-00000000e800', '2026/2027', '2026-10-01', '2027-09-30', true);
insert into public.student_placements (student_id, session_id, level_code, status) values
  (:'s1', '00000000-0000-0000-0000-00000000e800', '200', 'confirmed'),
  (:'s2', '00000000-0000-0000-0000-00000000e800', '200', 'confirmed'),
  (:'s3', '00000000-0000-0000-0000-00000000e800', '300', 'confirmed');

select tests.authenticate_as(:'adm');
select public.grant_capability(:'tut', 'tutor', '200', null, null, null, 'tutors level 200') as tut_grant \gset
select public.set_tutor_publishing(:'tut_grant', true, 'tutors publish directly');

\set doc '00000000-0000-0000-0000-00000000a800'
\set empty '00000000-0000-0000-0000-00000000b800'

select tests.authenticate_as(:'tut');
insert into public.tutorials (id, title, topic, level_code, source_type, content_type, material_kind, created_by) values
  (:'doc', 'Soil mechanics notes', 'Soils', '200', 'tutor_upload', 'pdf', 'lecture_notes', :'tut'),
  (:'empty', 'Hydraulics notes', 'Hydraulics', '200', 'tutor_upload', 'pdf', 'lecture_notes', :'tut');
select tests.as_postgres();
set local role service_role;
update public.tutorials set storage_provider = 'supabase', storage_path = id::text || '/00000000-0000-0000-0000-000000000001.pdf',
  file_mime = 'application/pdf', file_size_bytes = 4096, page_count = 10, upload_status = 'uploaded'
where id in (:'doc', :'empty');
-- 12 approved questions (question n has correct option n % 4), one draft and one rejected.
insert into public.ai_questions (id, tutorial_id, stem, options, correct_index, explanation, difficulty, source_page, source_path, status)
select ('00000000-0000-0000-0000-0000000a08' || lpad(n::text, 2, '0'))::uuid, :'doc', 'Question ' || n,
  '["A", "B", "C", "D"]', n % 4, 'Because of rule ' || n, 'easy', 1 + n % 10, :'doc' || '/00000000-0000-0000-0000-000000000001.pdf',
  case when n <= 12 then 'approved' when n = 13 then 'draft' else 'rejected' end
from generate_series(1, 14) as n;
reset role;
select tests.authenticate_as(:'tut');
select public.replace_audiences('tutorial_audiences', :'doc', '[{"audience_kind":"level","level_code":"200"}]');
select public.replace_audiences('tutorial_audiences', :'empty', '[{"audience_kind":"level","level_code":"200"}]');
select public.self_publish_tutorial(:'doc');
select public.self_publish_tutorial(:'empty');

-- Tables -----------------------------------------------------------------------------------------
select has_table('public', 'ai_practice_attempts', 'ai_practice_attempts exists');
select has_table('public', 'ai_practice_answers', 'ai_practice_answers exists');
select ok((select bool_and(relrowsecurity) from pg_class
  where relnamespace = 'public'::regnamespace and relname in ('ai_practice_attempts', 'ai_practice_answers')),
  'row-level security is on for both practice tables');

-- Counting and starting ------------------------------------------------------------------------------
select tests.authenticate_as(:'s1');
select is(public.ai_practice_count(:'doc'), 12, 'a student who can see the material counts its approved questions only');
select tests.authenticate_as(:'s3');
select is(public.ai_practice_count(:'doc'), 0, 'a student who cannot see the material counts none');
select throws_ok(format('select public.start_ai_practice(%L)', :'doc'), '42501', 'You cannot practise with this material.',
  'a student who cannot see the material cannot start');

select tests.authenticate_as(:'s1');
select throws_ok(format('select public.start_ai_practice(%L)', :'empty'), '22023', 'There are no practice questions for this material yet.',
  'a material without approved questions cannot be practised');
select public.start_ai_practice(:'doc') as a1 \gset
select is((select total from public.ai_practice_attempts where id = :'a1'), 10, 'a test has 10 questions by default');
select public.start_ai_practice(:'doc', 50) as big \gset
select is((select total from public.ai_practice_attempts where id = :'big'), 12,
  'asking for more than exist gives all approved questions (at most 20)');
select public.start_ai_practice(:'doc', 1) as small \gset
select is((select total from public.ai_practice_attempts where id = :'small'), 5,
  'a test has at least 5 questions when there are enough');
select is((select count(*)::int from public.ai_practice_attempts a, unnest(a.question_ids) as q(id)
  join public.ai_questions x on x.id = q.id where a.user_id = :'s1' and x.status <> 'approved'), 0,
  'only approved questions are used');

-- No answers before submitting ---------------------------------------------------------------------
select is(jsonb_array_length(public.get_ai_practice(:'a1') -> 'items'), 10, 'the student reads the 10 questions');
select is((select count(*)::int from jsonb_array_elements(public.get_ai_practice(:'a1') -> 'items') as i
  where i ? 'correct_index' or i ? 'explanation' or i ? 'is_correct'), 0, 'no answers or explanations before submitting');
select is((select count(*)::int from public.ai_questions), 0, 'students still cannot read the question bank');
select throws_ok(format($$insert into public.ai_practice_attempts (tutorial_id, user_id, question_ids, total)
  values (%L, %L, array[gen_random_uuid()], 1)$$, :'doc', :'s1'), '42501', null, 'students cannot write attempts directly');

-- Other students ------------------------------------------------------------------------------------
select tests.authenticate_as(:'s2');
select throws_ok(format('select public.get_ai_practice(%L)', :'a1'), '42501', 'This practice test is not yours.', 'another student cannot read it');
select throws_ok(format($$select public.submit_ai_practice(%L, '{}')$$, :'a1'), '42501', 'This practice test is not yours.',
  'another student cannot submit it');
select is((select count(*)::int from public.ai_practice_attempts), 0, 'another student sees no attempts');

-- Submitting ----------------------------------------------------------------------------------------
select tests.authenticate_as(:'s1');
-- Answer the first three correctly (the student cannot read correct_index, so build it as postgres).
select tests.as_postgres();
select jsonb_object_agg(q.id::text, x.correct_index) as answers
from (select u.qid as id, u.ord from public.ai_practice_attempts a, unnest(a.question_ids) with ordinality as u(qid, ord) where a.id = :'a1') q
join public.ai_questions x on x.id = q.id where q.ord <= 3 \gset
select tests.authenticate_as(:'s1');
select public.submit_ai_practice(:'a1', :'answers'::jsonb) as result \gset
select is((:'result'::jsonb ->> 'score')::int, 3, 'three right answers score 3');
select is((:'result'::jsonb ->> 'total')::int, 10, 'out of 10');
select is((select count(*)::int from jsonb_array_elements(:'result'::jsonb -> 'items') as i where i ? 'correct_index' and i ? 'explanation'), 10,
  'after submitting every question shows its answer and explanation');
select is((select count(*)::int from jsonb_array_elements(:'result'::jsonb -> 'items') as i where (i ->> 'is_correct')::boolean), 3,
  'each answer is marked');
select throws_ok(format($$select public.submit_ai_practice(%L, '{}')$$, :'a1'), '22023', 'This practice test was already submitted.',
  'a test cannot be submitted twice');
select is((select score from public.ai_practice_attempts where id = :'a1'), 3, 'the score is not recomputed');
select is((select count(*)::int || '/' || count(chosen_index)::int from public.ai_practice_answers where attempt_id = :'a1'), '10/3',
  'every question is recorded, unanswered ones without a choice');

-- Bad answers, edits and deletions -------------------------------------------------------------------
select public.start_ai_practice(:'doc', 5) as a2 \gset
select tests.as_postgres();
select (question_ids)[1] as q1, (question_ids)[2] as q2 from public.ai_practice_attempts where id = :'a2' \gset
update public.ai_questions set correct_index = 3 where id = :'q1';
delete from public.ai_questions where id = :'q2';
select tests.authenticate_as(:'s1');
select is((public.submit_ai_practice(:'a2', jsonb_build_object(:'q1', 3, :'q2', 0, gen_random_uuid()::text, 1)) ->> 'score')::int, 1,
  'grading uses the question as it is now; a deleted question and unknown ids score nothing');
select public.start_ai_practice(:'doc', 5) as a3 \gset
select tests.as_postgres();
select (question_ids)[1] as q3 from public.ai_practice_attempts where id = :'a3' \gset
select tests.authenticate_as(:'s1');
select is((public.submit_ai_practice(:'a3', jsonb_build_object(:'q3', 9)) ->> 'score')::int, 0, 'an out-of-range choice counts as unanswered');

-- Daily limit ----------------------------------------------------------------------------------------
select tests.as_postgres();
insert into public.ai_practice_attempts (tutorial_id, user_id, question_ids, total)
select :'doc', :'s2', array['00000000-0000-0000-0000-0000000a0801'::uuid], 1 from generate_series(1, 30);
select tests.authenticate_as(:'s2');
select throws_ok(format('select public.start_ai_practice(%L)', :'doc'), '22023', 'You have reached today''s practice limit. Try again tomorrow.',
  'at most 30 tests a day');


-- Withdrawn material (last: it changes the material) ---------------------------------------------------------------------------------
select tests.authenticate_as(:'s1');
select public.start_ai_practice(:'doc') as a4 \gset
select tests.as_postgres();
update public.tutorials set status = 'archived' where id = :'doc';
select tests.authenticate_as(:'s1');
select lives_ok(format($$select public.submit_ai_practice(%L, '{}')$$, :'a4'), 'a test already started can still be submitted');
select throws_ok(format('select public.start_ai_practice(%L)', :'doc'), '42501', null, 'no new test once the material is withdrawn');

select * from finish();
rollback;
