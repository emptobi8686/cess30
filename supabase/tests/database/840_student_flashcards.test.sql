-- 060: students who can see a material read its published flashcards, and nothing else.
begin;
\ir _helpers.psql
select plan(7);

select tests.create_user('fc-admin@test.local', '{"full_name":"Admin","matric_number":"984000001"}') as adm \gset
select tests.create_user('fc-s200@test.local', '{"full_name":"Student A","matric_number":"984000002"}') as s1 \gset
select tests.create_user('fc-s300@test.local', '{"full_name":"Student C","matric_number":"984000003"}') as s3 \gset
select tests.make_admin(:'adm');
select tests.set_verification(u, 'verified') from unnest(array[:'adm', :'s1', :'s3']::uuid[]) as u;
insert into public.academic_sessions (id, label, starts_on, ends_on, is_current)
values ('00000000-0000-0000-0000-00000000e840', '2026/2027', '2026-10-01', '2027-09-30', true);
insert into public.student_placements (student_id, session_id, level_code, status) values
  (:'s1', '00000000-0000-0000-0000-00000000e840', '200', 'confirmed'),
  (:'s3', '00000000-0000-0000-0000-00000000e840', '300', 'confirmed');

\set doc '00000000-0000-0000-0000-00000000a840'
select tests.authenticate_as(:'adm');
insert into public.tutorials (id, title, topic, level_code, source_type, content_type, material_kind, created_by) values
  (:'doc', 'Soil mechanics notes', 'Soils', '200', 'tutor_upload', 'pdf', 'lecture_notes', :'adm');
select tests.as_postgres();
set local role service_role;
update public.tutorials set storage_provider = 'supabase', storage_path = id::text || '/00000000-0000-0000-0000-000000000001.pdf',
  file_mime = 'application/pdf', file_size_bytes = 4096, page_count = 10, upload_status = 'uploaded'
where id = :'doc';
-- 5 published cards from the current file, 1 draft, 1 removed, 1 from an older file.
insert into public.ai_flashcards (tutorial_id, front, back, source_page, source_path, status)
select :'doc', 'Front ' || n, 'Back ' || n, n,
  case when n = 8 then :'doc' || '/old.pdf' else :'doc' || '/00000000-0000-0000-0000-000000000001.pdf' end,
  case when n <= 5 or n = 8 then 'approved' when n = 6 then 'draft' else 'rejected' end
from generate_series(1, 8) as n;
reset role;

-- Before publishing, students see nothing.
select tests.authenticate_as(:'s1');
select is((select count(*)::int from public.ai_study_cards(:'doc')), 0, 'an unpublished material shows no cards');

select tests.authenticate_as(:'adm');
select public.replace_audiences('tutorial_audiences', :'doc', '[{"audience_kind":"level","level_code":"200"}]');
select public.self_publish_tutorial(:'doc');

select tests.authenticate_as(:'s1');
select is((select count(*)::int from public.ai_study_cards(:'doc')), 5, 'a student in the audience sees only published cards from the current file');
select is((select front || '|' || back || '|' || source_page from public.ai_study_cards(:'doc') limit 1), 'Front 1|Back 1|1',
  'cards come in page order with front, back and page');
select is((select count(*)::int from public.ai_flashcards), 0, 'the flashcards table itself stays closed to students');

select tests.authenticate_as(:'s3');
select is((select count(*)::int from public.ai_study_cards(:'doc')), 0, 'a student outside the audience sees no cards');

select tests.as_anon();
select throws_ok(format('select * from public.ai_study_cards(%L)', :'doc'), '42501', null, 'signed-out visitors cannot call it');

select tests.as_postgres();
select ok(not has_function_privilege('anon', 'public.ai_study_cards(uuid)', 'execute'), 'anon has no execute right');

select * from finish();
rollback;
