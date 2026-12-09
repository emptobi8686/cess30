-- 057: automatic enrolment, practice from the current file only, and audience reach.
begin;
\ir _helpers.psql
select plan(19);

select tests.create_user('ae-admin@test.local', '{"full_name":"Admin","matric_number":"981000001"}') as adm \gset
select tests.create_user('ae-s1@test.local', '{"full_name":"Student A","matric_number":"981000002"}') as s1 \gset
select tests.create_user('ae-s2@test.local', '{"full_name":"Student B","matric_number":"981000003"}') as s2 \gset
select tests.create_user('ae-s3@test.local', '{"full_name":"Student C","matric_number":"981000004"}') as s3 \gset
select tests.create_user('ae-s4@test.local', '{"full_name":"Student D","matric_number":"981000005"}') as s4 \gset
select tests.make_admin(:'adm');
select tests.set_verification(u, 'verified') from unnest(array[:'adm', :'s1', :'s2', :'s3']::uuid[]) as u;

\set sess '00000000-0000-0000-0000-00000000e810'
\set sem '00000000-0000-0000-0000-00000000f810'
insert into public.academic_sessions (id, label, starts_on, ends_on, is_current)
values (:'sess', '2026/2027', '2026-10-01', '2027-09-30', true);
insert into public.semesters (id, session_id, number, label, starts_on, ends_on, is_current)
values (:'sem', :'sess', 1, 'First Semester', '2026-10-05', '2027-02-26', true);
insert into public.course_offerings (course_id, semester_id, level_code, status)
select id, :'sem', '400', case course_code when 'GET211' then 'cancelled' else 'planned' end
from public.courses where course_code in ('GET209', 'GET211');
select id as off209 from public.course_offerings where semester_id = :'sem' and status = 'planned' \gset

-- Placements ------------------------------------------------------------------------------------
insert into public.student_placements (student_id, session_id, level_code, status) values
  (:'s1', :'sess', '400', 'confirmed'),
  (:'s2', :'sess', '400', 'claimed'),
  (:'s3', :'sess', '300', 'confirmed');
select is((select count(*)::int from public.course_enrollments where student_id = :'s1'), 1,
  'a confirmed placement enrols the student in the level''s offerings');
select is((select enrolment_type || '/' || source || '/' || status from public.course_enrollments where student_id = :'s1'),
  'core/auto_level/active', 'as a core, automatic, active enrolment');
select is((select count(*)::int from public.course_enrollments e join public.course_offerings o on o.id = e.offering_id
  where e.student_id = :'s1' and o.status = 'cancelled'), 0, 'cancelled offerings are skipped');
select is((select count(*)::int from public.course_enrollments where student_id = :'s2'), 0, 'a claimed placement enrols nobody');
select is((select count(*)::int from public.course_enrollments where student_id = :'s3'), 0, 'other levels are not enrolled');

update public.student_placements set status = 'confirmed' where student_id = :'s2';
select is((select count(*)::int from public.course_enrollments where student_id = :'s2'), 1, 'confirming later enrols the student');

-- A dropped enrolment stays dropped.
update public.course_enrollments set status = 'dropped' where student_id = :'s2';
update public.student_placements set status = 'confirmed', note = 'touched' where student_id = :'s2';
update public.student_placements set status = 'claimed' where student_id = :'s2';
update public.student_placements set status = 'confirmed' where student_id = :'s2';
select is((select status from public.course_enrollments where student_id = :'s2'), 'dropped', 'a dropped enrolment is not reactivated');

-- New offerings ----------------------------------------------------------------------------------
insert into public.course_offerings (course_id, semester_id, level_code)
select id, :'sem', '400' from public.courses where course_code = 'GET205' returning id as off205 \gset
select is((select count(*)::int from public.course_enrollments where offering_id = :'off205'), 2,
  'a new offering enrols the confirmed students of its level');

-- Audience reach ---------------------------------------------------------------------------------
select tests.authenticate_as(:'s1');
select throws_ok($$select public.audience_reach('[]')$$, '42501', 'Staff access required.', 'students cannot count audiences');
select tests.authenticate_as(:'adm');
select is(public.audience_reach('[]'), 0, 'an empty audience reaches nobody');
select is(public.audience_reach(jsonb_build_array(jsonb_build_object('audience_kind', 'offering', 'offering_id', :'off209'))), 1,
  'an offering reaches its actively enrolled students (the dropped one is not counted)');
select is(public.audience_reach('[{"audience_kind":"level","level_code":"400"},{"audience_kind":"level","level_code":"300"}]'), 3,
  'several audiences count each student once');
select is(public.audience_reach('[{"audience_kind":"staff_only"}]'), 0, 'staff-only reaches no students');
select tests.as_postgres();
insert into public.student_placements (student_id, session_id, level_code, status) values (:'s4', :'sess', '400', 'confirmed');
select tests.authenticate_as(:'adm');
select is(public.audience_reach('[{"audience_kind":"level","level_code":"400"}]'), 2, 'unverified students are not counted');

-- Practice uses the current file only -------------------------------------------------------------
\set doc '00000000-0000-0000-0000-00000000a810'
select tests.as_postgres();
insert into public.tutorials (id, title, topic, level_code, source_type, content_type, material_kind, created_by, review_status,
  storage_provider, storage_path, file_mime, file_size_bytes, page_count, upload_status)
values (:'doc', 'Notes', 'Soils', '400', 'tutor_upload', 'pdf', 'lecture_notes', :'adm', 'approved',
  'supabase', :'doc' || '/00000000-0000-0000-0000-000000000002.pdf', 'application/pdf', 4096, 10, 'uploaded');
insert into public.tutorial_audiences (tutorial_id, audience_kind, level_code) values (:'doc', 'level', '400');
update public.tutorials set status = 'published', published_at = now() where id = :'doc';
insert into public.ai_questions (tutorial_id, stem, options, correct_index, explanation, difficulty, source_page, source_path, status)
select :'doc', 'Q' || n, '["A","B","C","D"]', 0, 'E', 'easy', 1, :'doc' || case when n <= 6 then '/00000000-0000-0000-0000-000000000002.pdf' else '/00000000-0000-0000-0000-000000000001.pdf' end, 'approved'
from generate_series(1, 10) as n;
select tests.authenticate_as(:'s1');
select is(public.ai_practice_count(:'doc'), 6, 'questions from a replaced file are not counted');
select public.start_ai_practice(:'doc', 20) as att \gset
select tests.as_postgres();
select is((select count(*)::int from public.ai_practice_attempts a, unnest(a.question_ids) as q(id)
  join public.ai_questions x on x.id = q.id where a.id = :'att' and x.source_path = :'doc' || '/00000000-0000-0000-0000-000000000002.pdf'), 6,
  'a test only uses questions from the current file');

-- Rollback (local runner only) ----------------------------------------------------------------------
\getenv rollback_tests BLUEPRINT_ROLLBACK_TESTS
\if :{?rollback_tests}
\else
\set rollback_tests off
\endif
\if :rollback_tests
select tests.as_postgres();
select count(*)::int as kept from public.course_enrollments \gset
\ir ../../rollback/057_auto_enrolment_and_reach_down.sql
select is((select count(*)::int from public.course_enrollments), :kept, 'after rollback: enrolments are kept');
insert into public.student_placements (student_id, session_id, level_code, status) values (:'s3', :'sess', '400', 'confirmed')
  on conflict (student_id, session_id) do update set level_code = '400';
select is((select count(*)::int from public.course_enrollments where student_id = :'s3'), 0, 'after rollback: no automatic enrolment');
select tests.authenticate_as(:'s1');
select is(public.ai_practice_count(:'doc'), 10, 'after rollback: practice counts every approved question again');
\else
select skip('rollback scripts are checked by scripts/db-test-local.sh, not by supabase test db', 3);
\endif

select * from finish();
rollback;
