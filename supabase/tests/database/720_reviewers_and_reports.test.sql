-- W5: tutorial reviewers (review only, own level, never own content) and problem reports
-- (routed to the level's course reps and admins; app reports to admins only).
begin;
\ir _helpers.psql
select plan(35);

select tests.create_user('rr-admin@test.local', '{"full_name":"Admin","matric_number":"972000001"}') as adm \gset
select tests.create_user('rr-reviewer@test.local', '{"full_name":"Reviewer","matric_number":"972000002"}') as rev \gset
select tests.create_user('rr-tutor@test.local', '{"full_name":"Tutor","matric_number":"972000003"}') as tut \gset
select tests.create_user('rr-rep2@test.local', '{"full_name":"Rep Two","matric_number":"972000004"}') as rep2 \gset
select tests.create_user('rr-rep3@test.local', '{"full_name":"Rep Three","matric_number":"972000005"}') as rep3 \gset
select tests.create_user('rr-s200@test.local', '{"full_name":"Student","matric_number":"972000006"}') as s200 \gset
select tests.create_user('rr-sus@test.local', '{"full_name":"Suspended","matric_number":"972000007"}') as sus \gset
select tests.make_admin(:'adm');
select tests.set_verification(:'adm', 'verified');
select tests.set_verification(:'rev', 'verified');
select tests.set_verification(:'tut', 'verified');
select tests.set_verification(:'rep2', 'verified');
select tests.set_verification(:'rep3', 'verified');
select tests.set_verification(:'s200', 'verified');
select tests.set_verification(:'sus', 'suspended');
insert into public.academic_sessions (id, label, starts_on, ends_on, is_current)
values ('00000000-0000-0000-0000-00000000e720', '2026/2027', '2026-10-01', '2027-09-30', true);
insert into public.student_placements (student_id, session_id, level_code, status) values
  (:'s200', '00000000-0000-0000-0000-00000000e720', '200', 'confirmed');

-- Granting ---------------------------------------------------------------------------------
select tests.authenticate_as(:'adm');
select throws_ok(format($$select public.grant_capability(%L, 'tutorial_reviewer', null, null, null, null, 'reviews structures videos')$$, :'rev'),
  'P0001', 'A tutorial reviewer must be assigned to one level.', 'a reviewer needs a level');
select public.grant_capability(:'rev', 'tutorial_reviewer', '200', null, null, null, 'reviews structures videos') as rev_grant \gset
select throws_ok(format($$select public.grant_capability(%L, 'tutorial_reviewer', '200', null, null, null, 'second reviewer grant')$$, :'rev'),
  'P0001', 'That person already reviews tutorials for this level.', 'duplicate reviewer grant refused');
select public.grant_capability(:'tut', 'tutor', '200', null, null, null, 'tutors level 200 mechanics');
select public.grant_capability(:'rep2', 'level_coordinator', '200', null, null, null, 'class representative 200');
select public.grant_capability(:'rep3', 'level_coordinator', '300', null, null, null, 'class representative 300');

-- A reviewer is not a rep or a tutor ---------------------------------------------------------
select tests.authenticate_as(:'rev');
select ok(public.has_capability('tutorial_reviewer', '200'), 'reviewer holds the capability for 200');
select ok(not public.has_capability('level_coordinator', '200'), 'a reviewer never passes a course-rep check');
select ok(not public.has_capability('tutor', '200'), 'a reviewer is not a tutor');
select throws_ok($$insert into public.tutorials (title, topic, level_code, source_type, provider, provider_video_id, external_url, created_by)
  values ('Mine', 'Beams', '200', 'youtube', 'youtube', 'dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', auth.uid())$$,
  '42501', null, 'a reviewer cannot create tutorials');

-- A tutor's draft reaches the reviewer's queue ------------------------------------------------
select tests.authenticate_as(:'tut');
insert into public.tutorials (id, title, topic, level_code, source_type, provider, provider_video_id, external_url, learning_objectives, created_by)
values ('00000000-0000-0000-0000-00000000b720', 'Bending moments', 'Beams', '200', 'youtube', 'youtube', 'dQw4w9WgXcQ',
  'https://www.youtube.com/watch?v=dQw4w9WgXcQ', array['Draw a BMD'], :'tut');
select public.replace_audiences('tutorial_audiences', '00000000-0000-0000-0000-00000000b720', '[{"audience_kind":"level","level_code":"200"}]');
select tests.authenticate_as(:'rev');
select is((select count(*)::int from public.tutorials where id = '00000000-0000-0000-0000-00000000b720'), 1, 'the reviewer reads a draft at their level');
select is((select count(*)::int from public.tutorial_review_queue_ids()), 0, 'a draft is not in the queue yet');
select tests.authenticate_as(:'tut');
update public.tutorials set status = 'in_review' where id = '00000000-0000-0000-0000-00000000b720';
select tests.authenticate_as(:'rev');
select is((select array_agg(x) from public.tutorial_review_queue_ids() x), array['00000000-0000-0000-0000-00000000b720'::uuid], 'submitted tutorial is in the queue');
update public.tutorials set title = 'Edited by reviewer' where id = '00000000-0000-0000-0000-00000000b720';
select tests.as_postgres();
select is((select title from public.tutorials where id = '00000000-0000-0000-0000-00000000b720'), 'Bending moments', 'a reviewer cannot edit');
select tests.authenticate_as(:'rev');
select lives_ok($$select public.review_tutorial('00000000-0000-0000-0000-00000000b720', 'changes_requested', 'Add the sign convention.')$$, 'the reviewer requests changes');
select tests.authenticate_as(:'rep3');
select is((select count(*)::int from public.tutorials where id = '00000000-0000-0000-0000-00000000b720'), 0, 'another level''s rep cannot see it');
select throws_ok($$select public.review_tutorial('00000000-0000-0000-0000-00000000b720', 'approved', 'Looks fine to me.')$$,
  'P0001', 'You cannot review this tutorial.', 'another level''s rep cannot review');

-- The reviewer's own tutorial: never reviewable by them --------------------------------------
select tests.as_postgres();
insert into public.tutorials (id, title, topic, level_code, source_type, provider, provider_video_id, external_url, learning_objectives, created_by, status)
values ('00000000-0000-0000-0000-00000000c720', 'Own', 'Beams', '200', 'youtube', 'youtube', 'dQw4w9WgXcQ',
  'https://www.youtube.com/watch?v=dQw4w9WgXcQ', array['x'], :'rev', 'in_review');
select tests.authenticate_as(:'rev');
select throws_ok($$select public.review_tutorial('00000000-0000-0000-0000-00000000c720', 'approved', 'Approving my own.')$$,
  'P0001', 'You cannot review your own content.', 'a reviewer cannot review their own');
select ok(not ('00000000-0000-0000-0000-00000000c720'::uuid in (select public.tutorial_review_queue_ids())), 'own tutorial is not in their queue');

-- Revoking the reviewer ends access ------------------------------------------------------------
select tests.authenticate_as(:'adm');
select public.revoke_capability(:'rev_grant', 'end of review duty');
select tests.authenticate_as(:'rev');
select is((select count(*)::int from public.tutorials where id = '00000000-0000-0000-0000-00000000b720'), 0, 'a revoked reviewer loses read access');

-- Problem reports ------------------------------------------------------------------------------
select tests.authenticate_as(:'s200');
select throws_ok($$select public.report_problem('timetable', 'short')$$, 'P0001', 'Describe the problem in at least 10 characters.', 'details are required');
select throws_ok($$select public.report_problem('other', 'Something is wrong here.')$$, 'P0001', 'Choose what the problem is about.', 'kind is checked');
select public.report_problem('timetable', 'The Tuesday CVE201 lecture is in the wrong hall.') as tt_report \gset
select public.report_problem('app', 'The quests page did not load on my phone.', null, null, '/quests') as app_report \gset
select is((select level_code from public.problem_reports where id = :'tt_report'), '200', 'a timetable report takes the reporter''s level');
select is((select level_code from public.problem_reports where id = :'app_report'), null, 'an app report has no level');
select throws_ok($$insert into public.problem_reports (reporter_id, kind, details) values (auth.uid(), 'app', 'direct insert attempt')$$,
  '42501', null, 'reports cannot be inserted directly');
select is((select count(*)::int from public.problem_reports), 2, 'the reporter sees their own reports');

select tests.authenticate_as(:'rep2');
select is((select count(*)::int from public.problem_reports), 1, 'the level-200 rep sees the timetable report only');
select throws_ok(format($$select public.resolve_problem_report(%L, 'resolved', null)$$, :'app_report'),
  'P0001', 'You cannot handle this report.', 'a rep cannot close an app report');
select throws_ok(format($$select public.resolve_problem_report(%L, 'dismissed', 'no')$$, :'tt_report'),
  'P0001', 'Add a note of at least 8 characters to dismiss a report.', 'dismissing needs a note');
select lives_ok(format($$select public.resolve_problem_report(%L, 'resolved', 'Venue corrected to LT2.')$$, :'tt_report'), 'the rep resolves it');
select throws_ok(format($$select public.resolve_problem_report(%L, 'resolved', null)$$, :'tt_report'),
  'P0001', 'This report is already closed.', 'a closed report stays closed');
select throws_ok(format($$update public.problem_reports set status = 'open' where id = %L$$, :'tt_report'),
  '42501', null, 'reports cannot be updated directly');

select tests.authenticate_as(:'rep3');
select is((select count(*)::int from public.problem_reports), 0, 'another level''s rep sees nothing');

select tests.authenticate_as(:'adm');
select lives_ok(format($$select public.resolve_problem_report(%L, 'resolved', 'Fixed in the next release.')$$, :'app_report'), 'an admin closes the app report');

select tests.authenticate_as(:'sus');
select throws_ok($$select public.report_problem('app', 'I want to report something here.')$$, 'P0001', 'Your account cannot send reports.', 'suspended accounts cannot report');

select tests.authenticate_as(:'s200');
select public.report_problem('app', 'Report number three for the limit.');
select public.report_problem('app', 'Report number four for the limit.');
select public.report_problem('app', 'Report number five for the limit.');
select throws_ok($$select public.report_problem('app', 'Report number six for the limit.')$$, 'P0001', 'You have sent 5 reports today. Try again tomorrow.', 'five reports a day');

-- Rollback (local runner only) ----------------------------------------------------------------
\getenv rollback_tests BLUEPRINT_ROLLBACK_TESTS
\if :{?rollback_tests}
\else
\set rollback_tests off
\endif
\if :rollback_tests
select tests.as_postgres();
delete from public.staff_assignment_events where assignment_id in (select id from public.staff_assignments where capability = 'tutorial_reviewer');
delete from public.staff_assignments where capability = 'tutorial_reviewer';
\ir ../../rollback/048_reviewers_and_reports_down.sql
select ok(to_regclass('public.problem_reports') is null, 'after rollback: problem_reports dropped');
select ok(not exists (select 1 from pg_proc where proname in ('can_review_tutorial', 'tutorial_review_queue_ids', 'report_problem')), 'after rollback: functions dropped');
select tests.authenticate_as(:'rep2');
select ok(public.has_capability('level_coordinator', '200'), 'after rollback: course reps still work');
\else
select skip('rollback scripts are checked by scripts/db-test-local.sh, not by supabase test db', 3);
\endif

select * from finish();
rollback;
