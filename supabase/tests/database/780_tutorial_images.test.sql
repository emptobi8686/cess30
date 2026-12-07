-- Tutorial image sets (054): server-only image records, the count and publish gate, order,
-- file access, the published lock and the rollback.
begin;
\ir _helpers.psql
select plan(34);

select tests.create_user('ti-admin@test.local', '{"full_name":"Admin","matric_number":"978000001"}') as adm \gset
select tests.create_user('ti-tutor@test.local', '{"full_name":"Tutor One","matric_number":"978000002"}') as tut \gset
select tests.create_user('ti-other@test.local', '{"full_name":"Tutor Two","matric_number":"978000003"}') as oth \gset
select tests.create_user('ti-s200@test.local', '{"full_name":"Two","matric_number":"978000004"}') as s200 \gset
select tests.create_user('ti-s300@test.local', '{"full_name":"Three","matric_number":"978000005"}') as s300 \gset
select tests.make_admin(:'adm');
select tests.set_verification(:'adm', 'verified');
select tests.set_verification(:'tut', 'verified');
select tests.set_verification(:'oth', 'verified');
select tests.set_verification(:'s200', 'verified');
select tests.set_verification(:'s300', 'verified');
insert into public.academic_sessions (id, label, starts_on, ends_on, is_current)
values ('00000000-0000-0000-0000-00000000e780', '2026/2027', '2026-10-01', '2027-09-30', true);
insert into public.student_placements (student_id, session_id, level_code, status) values
  (:'s200', '00000000-0000-0000-0000-00000000e780', '200', 'confirmed'),
  (:'s300', '00000000-0000-0000-0000-00000000e780', '300', 'confirmed');

select tests.authenticate_as(:'adm');
select public.grant_capability(:'tut', 'tutor', '200', null, null, null, 'tutors level 200 surveying') as tut_grant \gset
select public.grant_capability(:'oth', 'tutor', '200', null, null, null, 'another level 200 tutor') as oth_grant \gset
select public.set_tutor_publishing(:'tut_grant', true, 'tutors publish directly');

\set set_id '00000000-0000-0000-0000-00000000a780'
\set pdf_id '00000000-0000-0000-0000-00000000b780'
\set img1 '00000000-0000-0000-0000-00000000a780/00000000-0000-0000-0000-000000000001.jpg'
\set img2 '00000000-0000-0000-0000-00000000a780/00000000-0000-0000-0000-000000000002.png'
\set img3 '00000000-0000-0000-0000-00000000a780/00000000-0000-0000-0000-000000000003.webp'

-- Creating an image set -----------------------------------------------------------------------
select tests.authenticate_as(:'tut');
select lives_ok(format($$insert into public.tutorials (id, title, topic, level_code, source_type, content_type, material_kind, allow_download, created_by)
  values (%L, 'Survey board notes', 'Levelling', '200', 'tutor_upload', 'images', 'lecture_notes', true, auth.uid())$$, :'set_id'),
  'a tutor creates an image set');
select is((select upload_status || '/' || coalesce(page_count::text, 'null') from public.tutorials where id = :'set_id'),
  'pending/null', 'a new image set starts pending with no images');
select throws_ok($$insert into public.tutorials (title, topic, level_code, source_type, content_type, created_by)
  values ('No kind', 'Levelling', '200', 'tutor_upload', 'images', auth.uid())$$,
  '23514', null, 'an image set needs a material kind');
insert into public.tutorials (id, title, topic, level_code, source_type, content_type, material_kind, created_by)
values (:'pdf_id', 'Levelling notes', 'Levelling', '200', 'tutor_upload', 'pdf', 'lecture_notes', :'tut');

-- Only the server records images ----------------------------------------------------------------
select throws_ok(format($$insert into public.tutorial_images (tutorial_id, position, storage_provider, storage_path, file_mime, file_size_bytes)
  values (%L, 1, 'r2', %L, 'image/jpeg', 1000)$$, :'set_id', :'img1'),
  '42501', null, 'a tutor cannot record an image');
select throws_ok(format($$update public.tutorials set page_count = 3 where id = %L$$, :'set_id'),
  '42501', null, 'a tutor cannot set the image count');
select public.replace_audiences('tutorial_audiences', :'set_id', '[{"audience_kind":"level","level_code":"200"}]');
select throws_ok(format($$select public.self_publish_tutorial(%L)$$, :'set_id'),
  '23514', 'Finish uploading the file before publishing.', 'an empty image set cannot be published');

-- Files into storage, as the tutor
select ok(public.can_write_tutorial_file(:'img1'), 'the tutor may upload a JPG into the set');
select ok(public.can_write_tutorial_file(:'img3'), 'and a WebP');
select ok(not public.can_write_tutorial_file('00000000-0000-0000-0000-00000000a780/00000000-0000-0000-0000-000000000004.pdf'),
  'but not a PDF into an image set');
select ok(not public.can_write_tutorial_file('00000000-0000-0000-0000-00000000b780/00000000-0000-0000-0000-000000000005.jpg'),
  'nor an image into a PDF material');
select tests.authenticate_as(:'oth');
select ok(not public.can_write_tutorial_file(:'img1'), 'another tutor may not upload into it');

-- The server records three checked images
select tests.as_postgres();
insert into storage.objects (bucket_id, name, owner) values
  ('tutorial-files', :'img1', :'tut'), ('tutorial-files', :'img2', :'tut'), ('tutorial-files', :'img3', :'tut'),
  ('tutorial-files', '00000000-0000-0000-0000-00000000a780/00000000-0000-0000-0000-000000000009.jpg', :'tut');
set local role service_role;
insert into public.tutorial_images (id, tutorial_id, position, storage_provider, storage_path, file_mime, file_size_bytes, width, height) values
  ('00000000-0000-0000-0000-0000000f0781', :'set_id', 1, 'supabase', :'img1', 'image/jpeg', 120000, 1600, 1200),
  ('00000000-0000-0000-0000-0000000f0782', :'set_id', 2, 'supabase', :'img2', 'image/png', 240000, 1600, 1200),
  ('00000000-0000-0000-0000-0000000f0783', :'set_id', 3, 'r2', :'img3', 'image/webp', 90000, null, null);
reset role;
select is((select upload_status || '/' || page_count from public.tutorials where id = :'set_id'), 'uploaded/3',
  'recording images marks the set uploaded with its count');

set local role service_role;
select throws_ok(format($$insert into public.tutorial_images (tutorial_id, position, storage_provider, storage_path, file_mime, file_size_bytes)
  values (%L, 4, 'r2', '00000000-0000-0000-0000-00000000a780/00000000-0000-0000-0000-000000000006.png', 'image/jpeg', 1000)$$, :'set_id'),
  '23514', null, 'the file type must match its name');
select throws_ok(format($$insert into public.tutorial_images (tutorial_id, position, storage_provider, storage_path, file_mime, file_size_bytes)
  values (%L, 21, 'r2', '00000000-0000-0000-0000-00000000a780/00000000-0000-0000-0000-000000000007.jpg', 'image/jpeg', 1000)$$, :'set_id'),
  '23514', null, 'a set holds at most 20 images');
select throws_ok(format($$insert into public.tutorial_images (tutorial_id, position, storage_provider, storage_path, file_mime, file_size_bytes)
  values (%L, 4, 'r2', '00000000-0000-0000-0000-00000000a780/00000000-0000-0000-0000-000000000008.jpg', 'image/jpeg', 10485761)$$, :'set_id'),
  '23514', null, 'an image can be up to 10 MB');
select throws_ok(format($$insert into public.tutorial_images (tutorial_id, position, storage_provider, storage_path, file_mime, file_size_bytes)
  values (%L, 1, 'r2', '00000000-0000-0000-0000-00000000b780/00000000-0000-0000-0000-000000000008.jpg', 'image/jpeg', 1000)$$, :'pdf_id'),
  '23514', null, 'a PDF material takes no images');

-- Order
select lives_ok(format($$select public.tutorial_images_reorder(%L, array['00000000-0000-0000-0000-0000000f0783', '00000000-0000-0000-0000-0000000f0781', '00000000-0000-0000-0000-0000000f0782']::uuid[])$$, :'set_id'),
  'the server reorders the set in one go');
select is((select string_agg(storage_path, ',' order by position) from public.tutorial_images where tutorial_id = :'set_id'),
  :'img3' || ',' || :'img1' || ',' || :'img2', 'the new order holds');
select throws_ok(format($$select public.tutorial_images_reorder(%L, array['00000000-0000-0000-0000-0000000f0783', '00000000-0000-0000-0000-0000000f0781']::uuid[])$$, :'set_id'),
  '22023', null, 'a new order must name every image');
select throws_ok(format($$update public.tutorial_images set storage_path = %L where id = '00000000-0000-0000-0000-0000000f0781'$$,
  '00000000-0000-0000-0000-00000000a780/00000000-0000-0000-0000-000000000009.jpg'),
  '42501', 'Only the order of an image can change.', 'an image cannot be pointed at another file');
reset role;
select tests.authenticate_as(:'tut');
select throws_ok(format($$select public.tutorial_images_reorder(%L, array['00000000-0000-0000-0000-0000000f0781', '00000000-0000-0000-0000-0000000f0782', '00000000-0000-0000-0000-0000000f0783']::uuid[])$$, :'set_id'),
  '42501', null, 'tutors cannot call the reorder function directly');

-- Reading -------------------------------------------------------------------------------------
select is((select count(*)::int from public.tutorial_images where tutorial_id = :'set_id'), 3, 'the tutor sees the images of their draft');
select tests.authenticate_as(:'s200');
select is((select count(*)::int from public.tutorial_images where tutorial_id = :'set_id'), 0, 'students see no images of a draft');
select ok(not public.can_read_tutorial_file(:'img1'), 'nor read its files');

select tests.authenticate_as(:'tut');
select lives_ok(format($$select public.self_publish_tutorial(%L)$$, :'set_id'), 'the tutor publishes the set');
select ok(not public.can_write_tutorial_file('00000000-0000-0000-0000-00000000a780/00000000-0000-0000-0000-00000000000a.jpg'),
  'no new uploads into a published set');

select tests.authenticate_as(:'s200');
select is((select count(*)::int from public.tutorial_images where tutorial_id = :'set_id'), 3, 'a level 200 student sees the images');
select ok(public.can_read_tutorial_file(:'img2'), 'and reads a recorded image');
select ok(not public.can_read_tutorial_file('00000000-0000-0000-0000-00000000a780/00000000-0000-0000-0000-000000000009.jpg'),
  'but not a stray file next to them');
select tests.authenticate_as(:'s300');
select ok(not public.can_read_tutorial_file(:'img2'), 'a level 300 student cannot read it');

-- Published lock ------------------------------------------------------------------------------
select tests.as_postgres();
set local role service_role;
select throws_ok($$delete from public.tutorial_images where id = '00000000-0000-0000-0000-0000000f0781'$$,
  '42501', 'Withdraw this material before changing its images.', 'a published set cannot lose an image');
reset role;

-- Removing the last image sends the set back to pending ----------------------------------------
select tests.authenticate_as(:'tut');
update public.tutorials set status = 'archived' where id = :'set_id';
select tests.as_postgres();
set local role service_role;
delete from public.tutorial_images where tutorial_id = :'set_id';
reset role;
select is((select upload_status || '/' || coalesce(page_count::text, 'null') from public.tutorials where id = :'set_id'), 'pending/null',
  'with no images left the set is pending again');

-- Rollback (local runner only) ----------------------------------------------------------------
\getenv rollback_tests BLUEPRINT_ROLLBACK_TESTS
\if :{?rollback_tests}
\else
\set rollback_tests off
\endif
\if :rollback_tests
select tests.as_postgres();
select throws_ok($q$ do $r$ begin if exists (select 1 from public.tutorials where content_type = 'images') then
  raise exception 'Image-set tutorials exist; remove them before rolling back 054.'; end if; end $r$ $q$,
  'P0001', 'Image-set tutorials exist; remove them before rolling back 054.', 'rollback refuses while image sets exist');
delete from public.tutorials where content_type = 'images';
set constraints all immediate;
\ir ../../rollback/054_tutorial_images_down.sql
select ok(to_regclass('public.tutorial_images') is null, 'after rollback: tutorial_images dropped');
\else
select skip('rollback scripts are checked by scripts/db-test-local.sh, not by supabase test db', 2);
\endif

select * from finish();
rollback;
