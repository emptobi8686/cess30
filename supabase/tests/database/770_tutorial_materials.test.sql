-- Tutorial materials (053): uploaded videos and PDFs, server-only file records, the upload
-- gate, file access, tutor notifications and the rollback.
begin;
\ir _helpers.psql
select plan(36);

select tests.create_user('tm-admin@test.local', '{"full_name":"Admin","matric_number":"977000001"}') as adm \gset
select tests.create_user('tm-tutor@test.local', '{"full_name":"Tutor One","matric_number":"977000002"}') as tut \gset
select tests.create_user('tm-other@test.local', '{"full_name":"Tutor Two","matric_number":"977000003"}') as oth \gset
select tests.create_user('tm-s200@test.local', '{"full_name":"Two","matric_number":"977000004"}') as s200 \gset
select tests.create_user('tm-s300@test.local', '{"full_name":"Three","matric_number":"977000005"}') as s300 \gset
select tests.make_admin(:'adm');
select tests.set_verification(:'adm', 'verified');
select tests.set_verification(:'tut', 'verified');
select tests.set_verification(:'oth', 'verified');
select tests.set_verification(:'s200', 'verified');
select tests.set_verification(:'s300', 'verified');
insert into public.academic_sessions (id, label, starts_on, ends_on, is_current)
values ('00000000-0000-0000-0000-00000000e770', '2026/2027', '2026-10-01', '2027-09-30', true);
insert into public.student_placements (student_id, session_id, level_code, status) values
  (:'s200', '00000000-0000-0000-0000-00000000e770', '200', 'confirmed'),
  (:'s300', '00000000-0000-0000-0000-00000000e770', '300', 'confirmed');

select tests.authenticate_as(:'adm');
select public.grant_capability(:'tut', 'tutor', '200', null, null, null, 'tutors level 200 mechanics') as tut_grant \gset
select public.grant_capability(:'oth', 'tutor', '200', null, null, null, 'another level 200 tutor') as oth_grant \gset
select public.set_tutor_publishing(:'tut_grant', true, 'tutors publish directly');

-- Creating materials ------------------------------------------------------------------------
select tests.authenticate_as(:'tut');
select throws_ok(format($$insert into public.tutorials (title, topic, level_code, source_type, content_type, material_kind, created_by,
  storage_provider, storage_path, upload_status)
values ('Sneaky', 'Beams', '200', 'tutor_upload', 'pdf', 'lecture_notes', %L,
  'supabase', '00000000-0000-0000-0000-00000000a770/00000000-0000-0000-0000-000000000001.pdf', 'uploaded')$$, :'tut'),
  '42501', null, 'a tutor cannot write storage columns at all');
insert into public.tutorials (id, title, topic, level_code, source_type, content_type, material_kind, created_by)
values ('00000000-0000-0000-0000-00000000a770', 'Beam notes', 'Beams', '200', 'tutor_upload', 'pdf', 'lecture_notes', :'tut');
select is((select upload_status || '/' || coalesce(storage_path, 'null') from public.tutorials where id = '00000000-0000-0000-0000-00000000a770'),
  'pending/null', 'a new PDF starts pending with no file');
insert into public.tutorials (id, title, topic, level_code, source_type, content_type, created_by)
values ('00000000-0000-0000-0000-00000000b770', 'Shear video', 'Beams', '200', 'tutor_upload', 'video_file', :'tut');
select is((select upload_status from public.tutorials where id = '00000000-0000-0000-0000-00000000b770'), 'pending', 'a new video upload starts pending');
-- Why the app supplies the id: reading the new row back applies the select policy, whose
-- can_manage_tutorial check cannot see the row inside the inserting statement.
select throws_ok($$insert into public.tutorials (title, topic, level_code, source_type, content_type, material_kind, created_by)
  values ('Returned', 'Beams', '200', 'tutor_upload', 'pdf', 'lecture_notes', auth.uid()) returning id$$,
  '42501', null, 'a tutor insert that reads the row back is refused, so the app sends the id instead');
select throws_ok($$insert into public.tutorials (title, topic, level_code, source_type, content_type, created_by)
  values ('Bad pdf', 'Beams', '200', 'tutor_upload', 'pdf', auth.uid())$$,
  '23514', null, 'a PDF needs a material kind');
select throws_ok($$insert into public.tutorials (title, topic, level_code, source_type, content_type, external_url, provider, provider_video_id, created_by)
  values ('Odd', 'Beams', '200', 'tutor_upload', 'video_file', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube', 'dQw4w9WgXcQ', auth.uid())$$,
  '23514', null, 'an uploaded video cannot also be a link');
select lives_ok($$insert into public.tutorials (title, topic, level_code, source_type, provider, provider_video_id, external_url, created_by)
  values ('Link still works', 'Beams', '200', 'youtube', 'youtube', 'dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', auth.uid())$$,
  'video links work as before');

select throws_ok($$update public.tutorials set upload_status = 'uploaded' where id = '00000000-0000-0000-0000-00000000a770'$$,
  '42501', null, 'a tutor cannot mark an upload finished');
select throws_ok($$update public.tutorials set storage_path = '00000000-0000-0000-0000-00000000a770/00000000-0000-0000-0000-000000000009.pdf' where id = '00000000-0000-0000-0000-00000000a770'$$,
  '42501', null, 'a tutor cannot point a material at a file');
select throws_ok($$update public.tutorials set content_type = 'video_file', material_kind = null where id = '00000000-0000-0000-0000-00000000a770'$$,
  '42501', null, 'the type is fixed');
select lives_ok($$update public.tutorials set title = 'Beam notes (week 1)' where id = '00000000-0000-0000-0000-00000000a770'$$, 'ordinary edits still work');

-- Publishing waits for the file ------------------------------------------------------------
select public.replace_audiences('tutorial_audiences', '00000000-0000-0000-0000-00000000a770', '[{"audience_kind":"level","level_code":"200"}]');
select throws_ok($$select public.self_publish_tutorial('00000000-0000-0000-0000-00000000a770')$$,
  '23514', 'Finish uploading the file before publishing.', 'a material cannot be published before its upload finishes');

-- The PDF goes into storage (as the tutor), then the server records it.
select ok(public.can_write_tutorial_file('00000000-0000-0000-0000-00000000a770/00000000-0000-0000-0000-000000000001.pdf'), 'the tutor may upload the file');
select ok(not public.can_write_tutorial_file('00000000-0000-0000-0000-00000000a770/../x.pdf'), 'malformed names are refused');
select tests.authenticate_as(:'oth');
select ok(not public.can_write_tutorial_file('00000000-0000-0000-0000-00000000a770/00000000-0000-0000-0000-000000000001.pdf'), 'another tutor may not upload into it');
select is((select count(*)::int from public.tutorials where id = '00000000-0000-0000-0000-00000000a770' and status = 'draft'), 0,
  'another tutor cannot see the draft');
update public.tutorials set title = 'Hijacked' where id = '00000000-0000-0000-0000-00000000a770';
select tests.as_postgres();
select is((select title from public.tutorials where id = '00000000-0000-0000-0000-00000000a770'), 'Beam notes (week 1)',
  'another tutor cannot edit it');

select tests.as_postgres();
insert into storage.objects (bucket_id, name, owner) values
  ('tutorial-files', '00000000-0000-0000-0000-00000000a770/00000000-0000-0000-0000-000000000001.pdf', :'tut'),
  ('tutorial-files', '00000000-0000-0000-0000-00000000a770/00000000-0000-0000-0000-000000000002.pdf', :'tut');
set local role service_role;
update public.tutorials set storage_provider = 'supabase',
  storage_path = '00000000-0000-0000-0000-00000000a770/00000000-0000-0000-0000-000000000001.pdf',
  file_mime = 'application/pdf', file_size_bytes = 2048, page_count = 12, upload_status = 'uploaded'
where id = '00000000-0000-0000-0000-00000000a770';
reset role;
select pass('the server records the checked upload');
select throws_ok($$update public.tutorials set storage_path = '00000000-0000-0000-0000-00000000b770/00000000-0000-0000-0000-000000000001.pdf' where id = '00000000-0000-0000-0000-00000000a770'$$,
  '23514', null, 'a file path must belong to its own tutorial');

-- Students cannot read the draft's file -------------------------------------------------------
select tests.authenticate_as(:'s200');
select ok(not public.can_read_tutorial_file('00000000-0000-0000-0000-00000000a770/00000000-0000-0000-0000-000000000001.pdf'), 'a draft file is not readable by students');

select tests.authenticate_as(:'tut');
select lives_ok($$select public.self_publish_tutorial('00000000-0000-0000-0000-00000000a770')$$, 'the tutor publishes directly once the file is in');
select ok(not public.can_write_tutorial_file('00000000-0000-0000-0000-00000000a770/00000000-0000-0000-0000-000000000003.pdf'), 'no new uploads into a published material');

select tests.as_postgres();
set local role service_role;
select throws_ok($$update public.tutorials set storage_path = '00000000-0000-0000-0000-00000000a770/00000000-0000-0000-0000-000000000002.pdf' where id = '00000000-0000-0000-0000-00000000a770'$$,
  '42501', 'Withdraw this material before replacing its file.', 'a published file cannot be swapped');
reset role;

select tests.authenticate_as(:'s200');
select ok(public.can_read_tutorial_file('00000000-0000-0000-0000-00000000a770/00000000-0000-0000-0000-000000000001.pdf'), 'a level 200 student reads the published file');
select ok(not public.can_read_tutorial_file('00000000-0000-0000-0000-00000000a770/00000000-0000-0000-0000-000000000002.pdf'), 'but not an old or stray file next to it');
select tests.authenticate_as(:'s300');
select ok(not public.can_read_tutorial_file('00000000-0000-0000-0000-00000000a770/00000000-0000-0000-0000-000000000001.pdf'), 'a level 300 student cannot read it');

-- Tutor names on uploaded materials ----------------------------------------------------------
select tests.authenticate_as(:'s200');
select is((select author_name from public.tutorial_authors(array['00000000-0000-0000-0000-00000000a770'::uuid])), 'Tutor One',
  'a student sees who uploaded a material they can open');
select tests.authenticate_as(:'s300');
select is((select count(*)::int from public.tutorial_authors(array['00000000-0000-0000-0000-00000000a770'::uuid])), 0,
  'but not for materials they cannot open');
select tests.authenticate_as(:'s200');
select is((select count(*)::int from public.tutorial_authors(array['00000000-0000-0000-0000-00000000b770'::uuid])), 0,
  'nor for unpublished ones');

-- PDFs may live in R2 too ----------------------------------------------------------------
select tests.authenticate_as(:'tut');
insert into public.tutorials (id, title, topic, level_code, source_type, content_type, material_kind, created_by)
values ('00000000-0000-0000-0000-00000000c770', 'Past questions', 'Beams', '200', 'tutor_upload', 'pdf', 'past_questions', :'tut');
select tests.as_postgres();
set local role service_role;
select lives_ok($$update public.tutorials set storage_provider = 'r2',
  storage_path = '00000000-0000-0000-0000-00000000c770/00000000-0000-0000-0000-000000000005.pdf',
  file_mime = 'application/pdf', file_size_bytes = 4096, upload_status = 'uploaded'
  where id = '00000000-0000-0000-0000-00000000c770'$$, 'a PDF can be stored in R2');
reset role;

-- PDF reading position ------------------------------------------------------------------------
select tests.authenticate_as(:'s200');
select lives_ok($$insert into public.tutorial_progress (user_id, tutorial_id, status, last_page) values (auth.uid(), '00000000-0000-0000-0000-00000000a770', 'in_progress', 4)$$,
  'a student saves the page they reached');

-- Tutors hear about takedowns ----------------------------------------------------------------
select tests.authenticate_as(:'adm');
update public.tutorials set status = 'removed', removal_reason = 'Copyright complaint from the publisher'
where id = '00000000-0000-0000-0000-00000000a770';
select tests.as_postgres();
select is((select count(*)::int from public.notifications where user_id = :'tut' and source_id = '00000000-0000-0000-0000-00000000a770'
  and title = 'Your tutorial was taken down' and message like '%Copyright complaint%'), 1, 'the tutor is told why it was taken down');
select tests.authenticate_as(:'tut');
update public.tutorials set status = 'archived' where id = '00000000-0000-0000-0000-00000000b770';
select lives_ok($$update public.tutorials set status = 'draft' where id = '00000000-0000-0000-0000-00000000b770'$$,
  'a withdrawn material can go back to drafts');
select tests.as_postgres();
select is((select count(*)::int from public.notifications where user_id = :'tut' and source_id = '00000000-0000-0000-0000-00000000b770'), 0,
  'no notification for the tutor''s own changes');

-- Rollback (local runner only) ----------------------------------------------------------------
\getenv rollback_tests BLUEPRINT_ROLLBACK_TESTS
\if :{?rollback_tests}
\else
\set rollback_tests off
\endif
\if :rollback_tests
select tests.as_postgres();
select throws_ok($q$ do $r$ begin if exists (select 1 from public.tutorials where content_type <> 'video_link') then
  raise exception 'Uploaded tutorial materials exist; remove them before rolling back 053.'; end if; end $r$ $q$,
  'P0001', 'Uploaded tutorial materials exist; remove them before rolling back 053.', 'rollback refuses while uploads exist');
delete from public.tutorials where content_type <> 'video_link';
\ir ../../rollback/053_tutorial_materials_down.sql
select ok(not exists (select 1 from information_schema.columns where table_name = 'tutorials' and column_name = 'content_type'), 'after rollback: columns dropped');
\else
select skip('rollback scripts are checked by scripts/db-test-local.sh, not by supabase test db', 2);
\endif

select * from finish();
rollback;
