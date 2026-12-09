-- W6: the notification matrix sweep. Each event reaches its audience once; unchanged saves send
-- nothing; essential notifications ignore the optional toggles; the scheduler log is admin-only.
begin;
\ir _helpers.psql
select plan(34);

select tests.create_user('en-admin@test.local', '{"full_name":"Admin","matric_number":"992000001"}') as adm \gset
select tests.create_user('en-admin2@test.local', '{"full_name":"Admin Two","matric_number":"992000002"}') as adm2 \gset
select tests.create_user('en-a300@test.local', '{"full_name":"A300","matric_number":"992000003"}') as a300 \gset
select tests.create_user('en-b300@test.local', '{"full_name":"B300 muted","matric_number":"992000004"}') as b300 \gset
select tests.create_user('en-c300@test.local', '{"full_name":"C300","matric_number":"992000005"}') as c300 \gset
select tests.create_user('en-p300@test.local', '{"full_name":"Pending 300","matric_number":"992000006"}') as p300 \gset
select tests.create_user('en-s200@test.local', '{"full_name":"S200","matric_number":"992000007"}') as s200 \gset
select tests.make_admin(:'adm');
select tests.make_admin(:'adm2');
select tests.set_verification(:'a300', 'verified');
select tests.set_verification(:'b300', 'verified');
select tests.set_verification(:'c300', 'verified');
select tests.set_verification(:'s200', 'verified');
-- b300 mutes everything that can be muted.
update public.notification_preferences
set quest_notifications_enabled = false, tutorial_notifications_enabled = false,
    calendar_notifications_enabled = false, lecture_reminders_enabled = false,
    announcement_notifications_enabled = false
where user_id = :'b300';

insert into public.academic_sessions (id, label, starts_on, ends_on, is_current)
values ('00000000-0000-0000-0000-00000000e730', '2026/2027', '2026-10-01', '2027-09-30', true);
insert into public.semesters (id, session_id, number, label, starts_on, ends_on, is_current)
values ('00000000-0000-0000-0000-00000000f730', '00000000-0000-0000-0000-00000000e730', 1, 'First Semester', '2026-10-05', '2027-02-26', true);
select id as get209 from public.courses where course_code = 'GET209' \gset
insert into public.course_offerings (id, course_id, semester_id, level_code)
values ('00000000-0000-0000-0000-0000000a0730', :'get209', '00000000-0000-0000-0000-00000000f730', '200');
insert into public.student_placements (student_id, session_id, level_code, status) values
  (:'a300', '00000000-0000-0000-0000-00000000e730', '300', 'confirmed'),
  (:'b300', '00000000-0000-0000-0000-00000000e730', '300', 'confirmed'),
  (:'c300', '00000000-0000-0000-0000-00000000e730', '300', 'confirmed'),
  (:'p300', '00000000-0000-0000-0000-00000000e730', '300', 'confirmed'),
  (:'s200', '00000000-0000-0000-0000-00000000e730', '200', 'confirmed');
insert into public.course_enrollments (student_id, offering_id, enrolment_type, status) values
  (:'s200', '00000000-0000-0000-0000-0000000a0730', 'core', 'active'),
  (:'b300', '00000000-0000-0000-0000-0000000a0730', 'carryover', 'active')
  on conflict (student_id, offering_id) do nothing; -- 057 already enrols confirmed students

-- Lectures ---------------------------------------------------------------------------------
insert into public.lecture_sessions (id, course_id, offering_id, lecture_date, start_time, end_time, venue, created_by)
values ('00000000-0000-0000-0000-00000000b730', :'get209', '00000000-0000-0000-0000-0000000a0730',
        ((now() at time zone 'Africa/Lagos') + interval '2 days')::date, '09:00', '11:00', 'LT1', :'adm');

select is((select version from public.lecture_sessions where id = '00000000-0000-0000-0000-00000000b730'), 1, 'a new lecture starts at version 1');
select public.enqueue_event_notifications();
select is((select count(*)::int from public.notifications where notification_type = 'lecture_change'), 0, 'a new lecture sends no change notice');

update public.lecture_sessions set venue = 'LT1', version = 40 where id = '00000000-0000-0000-0000-00000000b730';
select is((select version from public.lecture_sessions where id = '00000000-0000-0000-0000-00000000b730'), 1, 'an unchanged save keeps the version (and it cannot be written)');
select public.enqueue_event_notifications();
select is((select count(*)::int from public.notifications where notification_type = 'lecture_change'), 0, 'an unchanged save sends nothing');

update public.lecture_sessions set venue = 'LT2' where id = '00000000-0000-0000-0000-00000000b730';
select is((select version from public.lecture_sessions where id = '00000000-0000-0000-0000-00000000b730'), 2, 'a room change bumps the version');
select is((public.enqueue_event_notifications() ->> 'lecture_change')::int, 2, 'the sweep reports two lecture-change notices');
select results_eq(
  $$select user_id from public.notifications where notification_type = 'lecture_change' order by 1$$,
  format($$select unnest(array[%L, %L]::uuid[]) order by 1$$, :'s200', :'b300'),
  'the offering''s students get it, including one who muted lecture reminders');
select ok((select message like '%at LT2.' from public.notifications where notification_type = 'lecture_change' and user_id = :'s200'), 'the notice gives the new room');
select is((public.enqueue_event_notifications() ->> 'lecture_change')::int, 0, 'a second sweep sends nothing more');

update public.lecture_sessions set is_cancelled = true, cancelled_at = now() where id = '00000000-0000-0000-0000-00000000b730';
select public.enqueue_event_notifications();
select is((select count(*)::int from public.notifications where notification_type = 'lecture_change' and title = 'GET209 lecture cancelled'), 2, 'cancelling sends a cancellation notice');

-- "N students affected" is for staff who can edit the lecture.
select tests.authenticate_as(:'adm');
select is(public.lecture_affected_count('00000000-0000-0000-0000-00000000b730'), 2, 'admins see how many students a change reaches');
select tests.authenticate_as(:'s200');
select throws_ok($$select public.lecture_affected_count('00000000-0000-0000-0000-00000000b730')$$, '42501', null, 'students cannot count the audience');
select tests.as_postgres();

-- Quests -----------------------------------------------------------------------------------
update public.notification_preferences set push_enabled = true where user_id = :'c300';
insert into public.quests (id, title, description, xp_reward, due_date, created_by)
values ('00000000-0000-0000-0000-00000000c730', 'Survey a bench mark', 'Level a bench mark near the faculty and record it.', 50, now() + interval '30 hours', :'adm');
insert into public.quest_audiences (quest_id, audience_kind, level_code)
values ('00000000-0000-0000-0000-00000000c730', 'level', '300');
select tests.authenticate_as(:'a300');
insert into public.quest_submissions (quest_id, student_id, evidence_url)
values ('00000000-0000-0000-0000-00000000c730', :'a300', 'https://example.com/a300');
select tests.authenticate_as(:'b300');
insert into public.quest_submissions (quest_id, student_id, evidence_url)
values ('00000000-0000-0000-0000-00000000c730', :'b300', 'https://example.com/b300');
select tests.as_postgres();

select public.enqueue_event_notifications();
select results_eq(
  $$select user_id from public.notifications where notification_type = 'quest' order by 1$$,
  format($$select unnest(array[%L, %L]::uuid[]) order by 1$$, :'a300', :'c300'),
  'a new quest reaches verified level-300 students with quest notifications on');
select results_eq(
  $$select user_id from public.notifications where notification_type = 'quest_deadline'$$,
  format($$select %L::uuid$$, :'c300'),
  'the 48-hour reminder skips students who already submitted');
select ok(not exists (select 1 from public.notifications where user_id = :'p300'), 'pending students get nothing');
select ok(not exists (select 1 from public.notifications where user_id = :'adm' and notification_type in ('quest', 'quest_deadline')), 'the creator gets nothing');

select tests.authenticate_as(:'adm');
select id as sub_a from public.quest_submissions where student_id = :'a300' \gset
select id as sub_b from public.quest_submissions where student_id = :'b300' \gset
select public.review_quest_submission(:'sub_a', 'approved', null);
select public.review_quest_submission(:'sub_b', 'rejected', 'The photo does not show the staff reading.');
select tests.as_postgres();

select is((public.enqueue_event_notifications() ->> 'quest_decision')::int, 2, 'two decisions, two notices');
select ok((select message = 'You earned 50 XP for Survey a bench mark.' from public.notifications where notification_type = 'quest_decision' and user_id = :'a300'), 'approval gives the XP');
select ok((select message like 'Reason: The photo does not show%' from public.notifications where notification_type = 'quest_decision' and user_id = :'b300'), 'rejection gives the reason, even to a student who muted quests');
select is((public.enqueue_event_notifications() ->> 'quest_decision')::int, 0, 'decisions are not sent twice');

-- Calendar ---------------------------------------------------------------------------------
select set_config('blueprint.calendar_reason', '', true);
insert into public.academic_events (id, session_id, kind, title, starts_at, status, created_by)
values ('00000000-0000-0000-0000-00000000d730', '00000000-0000-0000-0000-00000000e730', 'exam', 'Level 300 tests', now() + interval '10 days', 'published', :'adm');
insert into public.academic_event_audiences (event_id, audience_kind, level_code)
values ('00000000-0000-0000-0000-00000000d730', 'level', '300');
select is((public.enqueue_event_notifications() ->> 'calendar_new')::int, 2, 'a published event reaches its audience (not the muted student)');
select is((public.enqueue_event_notifications() ->> 'calendar_new')::int, 0, 'and only once');

update public.academic_events set title = 'Level 300 tests (CA)' where id = '00000000-0000-0000-0000-00000000d730';
select is((public.enqueue_event_notifications() ->> 'calendar_change')::int, 0, 'a title-only edit is not a change notice');

select set_config('blueprint.calendar_reason', 'Clash with faculty exams', true);
update public.academic_events set starts_at = now() + interval '12 days' where id = '00000000-0000-0000-0000-00000000d730';
select is((public.enqueue_event_notifications() ->> 'calendar_change')::int, 3, 'moving it reaches everyone in the audience, the muted student too');

-- Tutorials --------------------------------------------------------------------------------
select tests.authenticate_as(:'adm');
insert into public.tutorials (id, title, topic, level_code, source_type, provider, provider_video_id, external_url, learning_objectives, created_by)
values ('00000000-0000-0000-0000-00000000a730', 'Levelling basics', 'Surveying', '300', 'youtube', 'youtube', 'dQw4w9WgXcQ',
        'https://www.youtube.com/watch?v=dQw4w9WgXcQ', array['Book a rise-and-fall table'], auth.uid());
select public.replace_audiences('tutorial_audiences', '00000000-0000-0000-0000-00000000a730', '[{"audience_kind":"level","level_code":"300"}]');
select tests.as_postgres();
select is((public.enqueue_event_notifications() ->> 'tutorial_new')::int, 0, 'a draft tutorial sends nothing');
select tests.authenticate_as(:'adm2');
select public.review_tutorial('00000000-0000-0000-0000-00000000a730', 'approved', 'Checked against the survey notes.');
select tests.authenticate_as(:'adm');
update public.tutorials set status = 'published' where id = '00000000-0000-0000-0000-00000000a730';
select tests.as_postgres();
select is((public.enqueue_event_notifications() ->> 'tutorial_new')::int, 2, 'publishing reaches the audience (not the muted student)');
select is((select action_url from public.notifications where notification_type = 'tutorial' and user_id = :'a300'),
  '/tutorials/00000000-0000-0000-0000-00000000a730', 'the notice opens the tutorial');

select ok(not exists (select 1 from public.notifications where push_requested and user_id <> :'c300'), 'push is only requested for students who turned it on');
select ok((select bool_and(push_requested and push_status = 'pending') from public.notifications where user_id = :'c300'), 'and always for the student who did');

-- Access -----------------------------------------------------------------------------------
select tests.authenticate_as(:'a300');
select throws_ok($$select public.enqueue_event_notifications()$$, '42501', null, 'students cannot run the sweep');
select throws_ok($$select public.record_scheduler_run('notifications', now(), true)$$, '42501', null, 'students cannot write scheduler runs');
select tests.as_postgres();
select public.record_scheduler_run('notifications', now() - interval '2 seconds', true, '{"lecture_change":2}');
select tests.authenticate_as(:'a300');
select is((select count(*)::int from public.scheduler_runs), 0, 'students cannot read scheduler runs');
select tests.authenticate_as(:'adm');
select is((select count(*)::int from public.scheduler_runs where ok), 1, 'admins read the last run');
select throws_ok($$insert into public.scheduler_runs (job, started_at, ok) values ('notifications', now(), true)$$, '42501', null, 'admins cannot write runs directly');
select tests.as_postgres();

select * from finish();
rollback;
