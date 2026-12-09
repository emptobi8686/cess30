-- 059: an administrator publishes their own tutorial without a second reviewer. Everyone else's
-- rules are unchanged.
begin;
\ir _helpers.psql
select plan(9);

select tests.create_user('sp-admin@test.local', '{"full_name":"Admin","matric_number":"983000001"}') as adm \gset
select tests.create_user('sp-admin2@test.local', '{"full_name":"Admin Two","matric_number":"983000002"}') as adm2 \gset
select tests.create_user('sp-tutor@test.local', '{"full_name":"Tutor","matric_number":"983000003"}') as tut \gset
select tests.make_admin(:'adm');
select tests.make_admin(:'adm2');
select tests.set_verification(:'adm', 'verified');
select tests.set_verification(:'adm2', 'verified');
select tests.set_verification(:'tut', 'verified');
insert into public.academic_sessions (id, label, starts_on, ends_on, is_current)
values ('00000000-0000-0000-0000-00000000e830', '2026/2027', '2026-10-01', '2027-09-30', true);

select tests.authenticate_as(:'adm');
select public.grant_capability(:'tut', 'tutor', '200', null, null, null, 'tutors level 200 mechanics') as tut_grant \gset

-- The administrator's own tutorial ------------------------------------------------------------------
insert into public.tutorials (id, title, topic, level_code, source_type, provider, provider_video_id, external_url, learning_objectives, created_by)
values ('00000000-0000-0000-0000-00000000a830', 'Bending moments', 'Beams', '300', 'youtube', 'youtube', 'dQw4w9WgXcQ',
  'https://www.youtube.com/watch?v=dQw4w9WgXcQ', array['Draw a BMD'], :'adm');
select throws_ok($$select public.self_publish_tutorial('00000000-0000-0000-0000-00000000a830')$$,
  'P0001', 'Choose who should see this tutorial before publishing it.', 'an administrator still needs an audience');
select public.replace_audiences('tutorial_audiences', '00000000-0000-0000-0000-00000000a830', '[{"audience_kind":"department"}]');
select throws_ok($$update public.tutorials set status = 'published' where id = '00000000-0000-0000-0000-00000000a830'$$,
  'P0001', 'This tutorial must be reviewed and approved before publishing.', 'a plain update still never skips review');
select lives_ok($$select public.self_publish_tutorial('00000000-0000-0000-0000-00000000a830')$$,
  'an administrator publishes their own tutorial directly, to any audience');
select is((select status || '/' || self_published::text from public.tutorials where id = '00000000-0000-0000-0000-00000000a830'),
  'published/true', 'it is published and marked self-published');
select is((select notes from public.tutorial_review_events where tutorial_id = '00000000-0000-0000-0000-00000000a830' and action = 'self_published'),
  'Published without review by an administrator.', 'and the direct publish is recorded');

-- Only the author --------------------------------------------------------------------------------
insert into public.tutorials (id, title, topic, level_code, source_type, provider, provider_video_id, external_url, learning_objectives, created_by)
values ('00000000-0000-0000-0000-00000000b830', 'Torsion', 'Shafts', '300', 'youtube', 'youtube', 'dQw4w9WgXcQ',
  'https://www.youtube.com/watch?v=dQw4w9WgXcQ', array['Find shear stress'], :'adm');
select public.replace_audiences('tutorial_audiences', '00000000-0000-0000-0000-00000000b830', '[{"audience_kind":"department"}]');
select tests.authenticate_as(:'adm2');
select throws_ok($$select public.self_publish_tutorial('00000000-0000-0000-0000-00000000b830')$$,
  'P0001', 'Only the author can publish without review.', 'another administrator cannot publish it without review');

-- Tutors are unchanged ---------------------------------------------------------------------------------
select tests.authenticate_as(:'tut');
insert into public.tutorials (id, title, topic, level_code, source_type, provider, provider_video_id, external_url, learning_objectives, created_by)
values ('00000000-0000-0000-0000-00000000c830', 'Shear force', 'Beams', '200', 'youtube', 'youtube', 'dQw4w9WgXcQ',
  'https://www.youtube.com/watch?v=dQw4w9WgXcQ', array['Draw an SFD'], :'tut');
select public.replace_audiences('tutorial_audiences', '00000000-0000-0000-0000-00000000c830', '[{"audience_kind":"level","level_code":"200"}]');
select throws_ok($$select public.self_publish_tutorial('00000000-0000-0000-0000-00000000c830')$$,
  'P0001', 'You are not trusted to publish without review for this level.', 'a tutor without direct publishing is still refused');

-- The flag cannot be borrowed ----------------------------------------------------------------------------
select throws_ok($$select set_config('blueprint.self_publish', '00000000-0000-0000-0000-00000000c830', true);
  update public.tutorials set status = 'published' where id = '00000000-0000-0000-0000-00000000c830'$$,
  'P0001', 'This tutorial must be reviewed and approved before publishing.', 'a tutor cannot borrow the self-publish flag');
select is((select status from public.tutorials where id = '00000000-0000-0000-0000-00000000c830'), 'draft', 'the tutor''s tutorial is still a draft');

select * from finish();
rollback;
