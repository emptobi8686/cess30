-- W4 tutors: scoped tutor capability, own drafts, no self-review, trusted publishing,
-- re-review on edit, AI still blocked, engagement counts and the popular threshold.
begin;
\ir _helpers.psql
select plan(40);

select tests.create_user('tt-admin@test.local', '{"full_name":"Admin","matric_number":"971000001"}') as adm \gset
select tests.create_user('tt-tutor@test.local', '{"full_name":"Tutor","matric_number":"971000002"}') as tut \gset
select tests.create_user('tt-trusted@test.local', '{"full_name":"Trusted","matric_number":"971000003"}') as tru \gset
select tests.create_user('tt-rep@test.local', '{"full_name":"Rep","matric_number":"971000004"}') as rep \gset
select tests.create_user('tt-s200@test.local', '{"full_name":"Two","matric_number":"971000005"}') as s200 \gset
select tests.create_user('tt-s300@test.local', '{"full_name":"Three","matric_number":"971000006"}') as s300 \gset
select tests.make_admin(:'adm');
select tests.set_verification(:'adm', 'verified');
select tests.set_verification(:'tut', 'verified');
select tests.set_verification(:'tru', 'verified');
select tests.set_verification(:'rep', 'verified');
select tests.set_verification(:'s200', 'verified');
select tests.set_verification(:'s300', 'verified');
insert into public.academic_sessions (id, label, starts_on, ends_on, is_current)
values ('00000000-0000-0000-0000-00000000e710', '2026/2027', '2026-10-01', '2027-09-30', true);
insert into public.student_placements (student_id, session_id, level_code, status) values
  (:'s200', '00000000-0000-0000-0000-00000000e710', '200', 'confirmed'),
  (:'s300', '00000000-0000-0000-0000-00000000e710', '300', 'confirmed');

-- Granting ----------------------------------------------------------------------------------
select tests.authenticate_as(:'adm');
select throws_ok(format($$select public.grant_capability(%L, 'tutor', null, null, null, null, 'tutors beams and frames')$$, :'tut'),
  'P0001', 'A tutor must be assigned to one level.', 'a tutor needs a level');
select public.grant_capability(:'tut', 'tutor', '200', null, null, null, 'tutors level 200 mechanics') as tut_grant \gset
select public.grant_capability(:'tru', 'tutor', '200', null, null, null, 'senior tutor for level 200') as tru_grant \gset
select public.grant_capability(:'rep', 'level_coordinator', '200', null, null, null, 'class representative 200') as rep_grant \gset
select throws_ok(format($$select public.grant_capability(%L, 'tutor', '200', null, null, null, 'duplicate tutor grant')$$, :'tut'),
  'P0001', 'That person is already a tutor for this level.', 'a second tutor grant for the same level is refused');
select throws_ok(format($$select public.set_tutor_publishing(%L, true, 'short')$$, :'tru_grant'),
  'P0001', 'Give a reason of at least 8 characters.', 'trust needs a reason');
select lives_ok(format($$select public.set_tutor_publishing(%L, true, 'consistently accurate tutorials')$$, :'tru_grant'), 'admin marks a tutor trusted');
select throws_ok(format($$select public.set_tutor_publishing(%L, true, 'reps cannot be trusted tutors')$$, :'rep_grant'),
  'P0001', 'That is not an active tutor assignment.', 'only tutor assignments carry the flag');
select is((select count(*)::int from public.staff_assignment_events where assignment_id = :'tru_grant' and action = 'publishing_changed'), 1,
  'changing publishing rights is logged');

-- A tutor is not a course rep ------------------------------------------------------------
select tests.authenticate_as(:'tut');
select ok(public.has_capability('tutor', '200'), 'tutor holds tutor for 200');
select ok(not public.has_capability('level_coordinator', '200'), 'a tutor never passes a course-rep check');
select ok(not public.has_capability('tutor', '300'), 'a tutor has no scope at another level');
select throws_ok(format($$select public.set_tutor_publishing(%L, true, 'promoting myself please')$$, :'tut_grant'),
  'P0001', 'Department administrator access required.', 'a tutor cannot change publishing rights');

-- Own drafts within scope ----------------------------------------------------------------
select throws_ok(format($$insert into public.tutorials (title, topic, level_code, source_type, provider, provider_video_id, external_url, created_by)
  values ('Level 300 thing', 'Frames', '300', 'youtube', 'youtube', 'dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', %L)$$, :'tut'),
  '42501', null, 'a tutor cannot create outside their level');
insert into public.tutorials (id, title, topic, level_code, source_type, provider, provider_video_id, external_url, learning_objectives, created_by)
values ('00000000-0000-0000-0000-00000000b710', 'Bending moments', 'Beams', '200', 'youtube', 'youtube', 'dQw4w9WgXcQ',
  'https://www.youtube.com/watch?v=dQw4w9WgXcQ', array['Draw a BMD'], :'tut');
select pass('a tutor creates a draft at their level');
select throws_ok($$select public.replace_audiences('tutorial_audiences', '00000000-0000-0000-0000-00000000b710', '[{"audience_kind":"department"}]')$$,
  'P0001', 'You cannot target that audience.', 'a tutor cannot target the whole department');
select lives_ok($$select public.replace_audiences('tutorial_audiences', '00000000-0000-0000-0000-00000000b710', '[{"audience_kind":"level","level_code":"200"}]')$$,
  'a tutor targets their own level');
select throws_ok($$update public.tutorials set level_code = '300' where id = '00000000-0000-0000-0000-00000000b710'$$,
  '42501', null, 'a tutor cannot move a tutorial to another level');
select throws_ok($$update public.tutorials set status = 'published' where id = '00000000-0000-0000-0000-00000000b710'$$,
  'P0001', 'This tutorial must be reviewed and approved before publishing.', 'an untrusted tutor cannot publish unreviewed');
select throws_ok($$select public.self_publish_tutorial('00000000-0000-0000-0000-00000000b710')$$,
  'P0001', 'You are not trusted to publish without review for this level.', 'an untrusted tutor cannot self-publish');
select throws_ok($$select public.review_tutorial('00000000-0000-0000-0000-00000000b710', 'approved', 'I think it is great.')$$,
  'P0001', 'You cannot review your own content.', 'a tutor cannot review their own');
select lives_ok($$update public.tutorials set status = 'in_review' where id = '00000000-0000-0000-0000-00000000b710'$$, 'tutor submits for review');
select throws_ok($$select public.replace_audiences('announcement_audiences', gen_random_uuid(), '[{"audience_kind":"level","level_code":"200"}]')$$,
  'P0001', 'You cannot change who sees this.', 'a tutor gains nothing on announcements');

-- Course rep reviews; the tutor publishes; an untrusted edit sends it back ----------------
select tests.authenticate_as(:'rep');
select lives_ok($$select public.review_tutorial('00000000-0000-0000-0000-00000000b710', 'approved', 'Checked against the notes.')$$,
  'the course rep for the level approves');
select tests.authenticate_as(:'tut');
select lives_ok($$update public.tutorials set status = 'published' where id = '00000000-0000-0000-0000-00000000b710'$$, 'tutor publishes after approval');
update public.tutorials set title = 'Bending moments, revised' where id = '00000000-0000-0000-0000-00000000b710';
select tests.as_postgres();
select is((select status || '/' || review_status from public.tutorials where id = '00000000-0000-0000-0000-00000000b710'), 'in_review/pending',
  'an untrusted tutor''s edit sends a published tutorial back to review');
select is((select count(*)::int from public.tutorial_review_events where tutorial_id = '00000000-0000-0000-0000-00000000b710' and action = 'reset_on_edit'), 1,
  'the reset is recorded');

-- Trusted tutor publishes without review ---------------------------------------------------
select tests.authenticate_as(:'tru');
insert into public.tutorials (id, title, topic, level_code, source_type, provider, provider_video_id, external_url, learning_objectives, created_by)
values ('00000000-0000-0000-0000-00000000c710', 'Shear force', 'Beams', '200', 'youtube', 'youtube', 'dQw4w9WgXcQ',
  'https://www.youtube.com/watch?v=dQw4w9WgXcQ', array['Draw an SFD'], :'tru');
select throws_ok($$select public.self_publish_tutorial('00000000-0000-0000-0000-00000000c710')$$,
  'P0001', 'Choose who should see this tutorial before publishing it.', 'self-publishing still needs an audience');
select public.replace_audiences('tutorial_audiences', '00000000-0000-0000-0000-00000000c710', '[{"audience_kind":"level","level_code":"200"}]');
select throws_ok($$update public.tutorials set status = 'published' where id = '00000000-0000-0000-0000-00000000c710'$$,
  'P0001', 'This tutorial must be reviewed and approved before publishing.', 'a plain update never skips review, even for a trusted tutor');
select lives_ok($$select public.self_publish_tutorial('00000000-0000-0000-0000-00000000c710')$$, 'a trusted tutor self-publishes');
select is((select status || '/' || self_published::text from public.tutorials where id = '00000000-0000-0000-0000-00000000c710'), 'published/true',
  'it is published and marked self-published');
update public.tutorials set description = 'Now with a worked example.' where id = '00000000-0000-0000-0000-00000000c710';
select is((select status from public.tutorials where id = '00000000-0000-0000-0000-00000000c710'), 'published', 'a trusted tutor''s edit stays published');

select tests.authenticate_as(:'s200');
select is((select count(*)::int from public.tutorials where id = '00000000-0000-0000-0000-00000000c710'), 1, 'a level-200 student sees it');
select tests.authenticate_as(:'s300');
select is((select count(*)::int from public.tutorials where id = '00000000-0000-0000-0000-00000000c710'), 0, 'a level-300 student does not');

-- Another tutor's tutorial is out of reach ------------------------------------------------
select tests.authenticate_as(:'tut');
update public.tutorials set title = 'Hijacked' where id = '00000000-0000-0000-0000-00000000c710';
select tests.as_postgres();
select is((select title from public.tutorials where id = '00000000-0000-0000-0000-00000000c710'), 'Shear force', 'a tutor cannot edit someone else''s tutorial');

-- Counts --------------------------------------------------------------------------------------
insert into public.tutorial_saves (user_id, tutorial_id) values (:'s200', '00000000-0000-0000-0000-00000000c710');
insert into public.tutorial_progress (user_id, tutorial_id, status, completed_at) values (:'s200', '00000000-0000-0000-0000-00000000c710', 'completed', now());
select tests.authenticate_as(:'tru');
select is((select saves || '/' || completions from public.tutorial_engagement(array['00000000-0000-0000-0000-00000000c710'::uuid])), '1/1',
  'the author sees save and completion counts');
select tests.authenticate_as(:'tut');
select is((select count(*)::int from public.tutorial_engagement(array['00000000-0000-0000-0000-00000000c710'::uuid])), 0,
  'other tutors see no counts');
select tests.authenticate_as(:'s200');
select is((select count(*)::int from public.popular_tutorials()), 0, 'popular stays empty below 5 completers');

-- Revoking ends tutor access --------------------------------------------------------------
select tests.authenticate_as(:'adm');
select public.revoke_capability(:'tru_grant', 'stepping down this term');
select tests.authenticate_as(:'tru');
select throws_ok($$select public.self_publish_tutorial('00000000-0000-0000-0000-00000000c710')$$,
  'P0001', 'Only drafts and tutorials in review can be published.', 'already published');
select ok(not public.has_capability('tutor', '200'), 'a revoked tutor loses the capability');

-- Rollback (local runner only; CI cannot see supabase/rollback).
\getenv rollback_tests BLUEPRINT_ROLLBACK_TESTS
\if :{?rollback_tests}
\else
\set rollback_tests off
\endif
\if :rollback_tests
select tests.as_postgres();
delete from public.staff_assignment_events where assignment_id in (select id from public.staff_assignments where capability = 'tutor');
delete from public.staff_assignments where capability = 'tutor';
\ir ../../rollback/047_tutor_capability_down.sql
select ok(not exists (select 1 from pg_proc where proname in ('self_publish_tutorial', 'set_tutor_publishing', 'tutor_may_publish', 'tutorial_engagement', 'popular_tutorials')), 'after rollback: tutor functions gone');
select ok(not exists (select 1 from information_schema.columns where table_name = 'tutorials' and column_name = 'self_published'), 'after rollback: self_published dropped');
select tests.authenticate_as(:'rep');
select ok(public.has_capability('level_coordinator', '200'), 'after rollback: course reps still work');
\else
select skip('rollback scripts are checked by scripts/db-test-local.sh, not by supabase test db', 3);
\endif

select * from finish();
rollback;
