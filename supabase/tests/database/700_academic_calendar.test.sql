-- W3: academic calendar. Calendar editors and admins manage events and term dates; students
-- see published events of their audience; every change is recorded with a reason.
begin;
\ir _helpers.psql
select plan(39);

select tests.create_user('cal-admin@test.local', '{"full_name":"Admin","matric_number":"970000001"}') as adm \gset
select tests.create_user('cal-editor@test.local', '{"full_name":"Editor","matric_number":"970000002"}') as ed \gset
select tests.create_user('cal-s200@test.local', '{"full_name":"Two","matric_number":"970000003"}') as s200 \gset
select tests.create_user('cal-s300@test.local', '{"full_name":"Three","matric_number":"970000004"}') as s300 \gset
select tests.create_user('cal-pend@test.local', '{"full_name":"Pending","matric_number":"970000005"}') as pend \gset
select tests.create_user('cal-rep@test.local', '{"full_name":"Rep","matric_number":"970000006"}') as rep \gset
select tests.make_admin(:'adm');
select tests.set_verification(:'ed', 'verified');
select tests.set_verification(:'s200', 'verified');
select tests.set_verification(:'s300', 'verified');
select tests.set_verification(:'rep', 'verified');

insert into public.academic_sessions (id, label, starts_on, ends_on, is_current)
values ('00000000-0000-0000-0000-00000000e700', '2026/2027', '2026-10-01', '2027-09-30', true);
insert into public.semesters (id, session_id, number, label, starts_on, ends_on, is_current)
values ('00000000-0000-0000-0000-00000000f700', '00000000-0000-0000-0000-00000000e700', 1, 'First Semester', '2026-10-05', '2027-02-26', true);
select id as get209 from public.courses where course_code = 'GET209' \gset
insert into public.course_offerings (id, course_id, semester_id, level_code)
values ('00000000-0000-0000-0000-0000000a0700', :'get209', '00000000-0000-0000-0000-00000000f700', '200');
insert into public.student_placements (student_id, session_id, level_code, status) values
  (:'s200', '00000000-0000-0000-0000-00000000e700', '200', 'confirmed'),
  (:'s300', '00000000-0000-0000-0000-00000000e700', '300', 'confirmed'),
  (:'pend', '00000000-0000-0000-0000-00000000e700', '200', 'claimed');
insert into public.lecture_sessions (course_id, offering_id, lecture_date, start_time, end_time, venue, created_by) values
  (:'get209', '00000000-0000-0000-0000-0000000a0700', '2026-10-06', '09:00', '11:00', 'LT1', :'adm'),
  (:'get209', '00000000-0000-0000-0000-0000000a0700', '2027-02-20', '09:00', '11:00', 'LT1', :'adm');

-- Capability -------------------------------------------------------------------------------
select tests.authenticate_as(:'adm');
select throws_ok(format($$select public.grant_capability(%L, 'calendar_editor', '200', null, null, null, 'calendar duties for dept')$$, :'ed'),
  'P0001', 'A calendar editor has department-wide scope.', 'calendar editor cannot be scoped to a level');
select public.grant_capability(:'ed', 'calendar_editor', null, null, null, null, 'keeps the department calendar') as ed_grant \gset
select throws_ok(format($$select public.grant_capability(%L, 'calendar_editor', null, null, null, null, 'second grant attempt')$$, :'ed'),
  'P0001', 'That person is already a calendar editor.', 'a second active grant is refused');
select public.grant_capability(:'rep', 'level_coordinator', '200', null, null, null, 'course rep for level 200');
select tests.as_postgres();
select ok((select expires_at is not null from public.staff_assignments where id = :'ed_grant'), 'calendar editor grant expires');

select tests.authenticate_as(:'ed');
select ok(public.can_edit_calendar(), 'calendar editor can edit the calendar');
select ok(not public.has_capability('department_admin'), 'calendar editor is not an administrator');
select ok(not public.has_capability('level_coordinator', '200'), 'calendar editor is not a course rep');

select tests.authenticate_as(:'rep');
select ok(not public.can_edit_calendar(), 'a course rep cannot edit the calendar');
select throws_ok($$select public.save_academic_event(null, '00000000-0000-0000-0000-00000000e700', null, 'exam', 'Exams', null, null,
    '2027-02-01 00:00+01', null, true, '[{"audience_kind":"department"}]', null)$$,
  'P0001', 'Calendar editor access required.', 'a course rep cannot create events');

select tests.authenticate_as(:'s200');
select throws_ok($$select public.save_academic_event(null, '00000000-0000-0000-0000-00000000e700', null, 'exam', 'Exams', null, null,
    '2027-02-01 00:00+01', null, true, '[{"audience_kind":"department"}]', null)$$,
  'P0001', 'Calendar editor access required.', 'a student cannot create events');
select throws_ok($$insert into public.academic_events (session_id, kind, title, starts_at) values ('00000000-0000-0000-0000-00000000e700', 'exam', 'Direct', now())$$,
  '42501', null, 'no direct writes to events');

-- Draft, publish, audience ------------------------------------------------------------------
select tests.authenticate_as(:'ed');
select public.save_academic_event(null, '00000000-0000-0000-0000-00000000e700', '00000000-0000-0000-0000-00000000f700', 'exam',
  'First semester examinations', 'Written papers for all levels.', 'Faculty halls',
  '2027-02-08 00:00+01', '2027-02-19 00:00+01', true, '[{"audience_kind":"department"}]', null) as ev_dept \gset
select public.save_academic_event(null, '00000000-0000-0000-0000-00000000e700', null, 'deadline',
  'Level 300 project proposal', null, null, '2026-12-01 12:00+01', null, false,
  '[{"audience_kind":"level","level_code":"300"}]', null) as ev_300 \gset
select throws_ok($$select public.save_academic_event(null, '00000000-0000-0000-0000-00000000e700', null, 'exam', 'No audience', null, null,
    '2027-02-01 00:00+01', null, true, '[]', null)$$,
  'P0001', 'Choose who the event is for (1 to 20 audiences).', 'an event needs an audience');
select is((select status from public.academic_events where id = :'ev_dept'), 'draft', 'new events are drafts');

select tests.authenticate_as(:'s200');
select is((select count(*)::int from public.academic_events), 0, 'students do not see drafts');

select tests.authenticate_as(:'ed');
select public.set_academic_event_status(:'ev_dept', 'published', null);
select public.set_academic_event_status(:'ev_300', 'published', null);
select ok((select published_at is not null from public.academic_events where id = :'ev_dept'), 'publishing stamps published_at');

select tests.authenticate_as(:'s200');
select is((select array_agg(id order by title) from public.academic_events), array[:'ev_dept'::uuid], 'level-200 student sees the department event only');
select tests.authenticate_as(:'s300');
select is((select count(*)::int from public.academic_events), 2, 'level-300 student sees both events');
select tests.authenticate_as(:'pend');
select is((select array_agg(id) from public.academic_events), array[:'ev_dept'::uuid], 'pending student sees department events only');

-- Changes need a reason, bump the version and are recorded --------------------------------
select tests.authenticate_as(:'ed');
select throws_ok(format($$select public.save_academic_event(%L, '00000000-0000-0000-0000-00000000e700', '00000000-0000-0000-0000-00000000f700', 'exam',
    'First semester examinations', 'Written papers for all levels.', 'Faculty halls',
    '2027-02-15 00:00+01', '2027-02-26 00:00+01', true, '[{"audience_kind":"department"}]', null)$$, :'ev_dept'),
  'P0001', 'Give a reason for changing the date or place of a published event.', 'moving a published event needs a reason');
select public.save_academic_event(:'ev_dept', '00000000-0000-0000-0000-00000000e700', '00000000-0000-0000-0000-00000000f700', 'exam',
  'First semester examinations', 'Written papers for all levels.', 'Faculty halls',
  '2027-02-15 00:00+01', '2027-02-26 00:00+01', true, '[{"audience_kind":"department"}]', 'Senate moved exams by a week');
select is((select version from public.academic_events where id = :'ev_dept'), 2, 'a date change bumps the version');
select ok((select changed_at is not null from public.academic_events where id = :'ev_dept'), 'a date change marks the event changed');

select public.save_academic_event(:'ev_dept', '00000000-0000-0000-0000-00000000e700', '00000000-0000-0000-0000-00000000f700', 'exam',
  'First semester examinations (all levels)', 'Written papers for all levels.', 'Faculty halls',
  '2027-02-15 00:00+01', '2027-02-26 00:00+01', true, '[{"audience_kind":"department"}]', null);
select is((select version from public.academic_events where id = :'ev_dept'), 2, 'a title-only edit needs no reason and keeps the version');

select is((select count(*)::int from public.academic_calendar_history where entity = 'event' and entity_id = :'ev_dept'), 4,
  'history: created, published, moved, renamed');
select is((select reason from public.academic_calendar_history
           where entity = 'event' and entity_id = :'ev_dept' and action = 'updated' and new_values ? 'starts_at'),
  'Senate moved exams by a week', 'the reason is recorded');
select ok((select (old_values->>'starts_at') is not null and (new_values->>'starts_at') is not null and changed_by = :'ed'::uuid
           from public.academic_calendar_history
           where entity = 'event' and entity_id = :'ev_dept' and action = 'updated' and new_values ? 'starts_at'),
  'history keeps old value, new value and who');

select throws_ok(format($$select public.set_academic_event_status(%L, 'cancelled', null)$$, :'ev_300'),
  'P0001', 'Give a reason for cancelling or restoring an event.', 'cancelling needs a reason');
select public.set_academic_event_status(:'ev_300', 'cancelled', 'Proposal merged into the final project');
select public.set_academic_event_status(:'ev_300', 'archived', null);
select throws_ok(format($$select public.set_academic_event_status(%L, 'published', 'bring it back please')$$, :'ev_300'),
  'P0001', 'An event cannot move from archived to published.', 'archived events cannot be republished');

select tests.authenticate_as(:'s300');
select is((select count(*)::int from public.academic_events), 1, 'archived events are hidden from students');

-- Cancelled events stay visible -------------------------------------------------------------
select tests.authenticate_as(:'ed');
select public.set_academic_event_status(:'ev_dept', 'cancelled', 'Exams postponed until further notice');
select tests.authenticate_as(:'s200');
select is((select status from public.academic_events where id = :'ev_dept'), 'cancelled', 'students still see a cancelled event');

-- History is append-only and staff-only -----------------------------------------------------
select is((select count(*)::int from public.academic_calendar_history), 0, 'students cannot read history');
select tests.authenticate_as(:'ed');
select throws_ok($$insert into public.academic_calendar_history (entity, entity_id, action) values ('event', gen_random_uuid(), 'updated')$$,
  '42501', null, 'history cannot be written directly');
select throws_ok($$delete from public.academic_calendar_history$$, '42501', null, 'history cannot be deleted');

-- Term dates ------------------------------------------------------------------------------
select throws_ok($$select public.update_term_dates('semester', '00000000-0000-0000-0000-00000000f700', '2026-10-12', '2027-02-12', 'short')$$,
  'P0001', 'Give a reason of at least 8 characters.', 'term date changes need a reason');
select is(public.update_term_dates('semester', '00000000-0000-0000-0000-00000000f700', '2026-10-12', '2027-02-12', 'Senate approved a revised calendar'),
  2, 'returns the number of lectures now outside the semester');
select tests.as_postgres();
select is((select array_agg(lecture_date order by lecture_date) from public.lecture_sessions where offering_id = '00000000-0000-0000-0000-0000000a0700'),
  array['2026-10-06'::date, '2027-02-20'::date], 'lectures are not moved');
select is((select reason from public.academic_calendar_history where entity = 'semester' and entity_id = '00000000-0000-0000-0000-00000000f700' order by id desc limit 1),
  'Senate approved a revised calendar', 'term date change is recorded with its reason');

select tests.authenticate_as(:'adm');
-- Each API request is its own transaction; clear the reason this test transaction still holds.
select set_config('blueprint.calendar_reason', '', true);
select throws_ok($$update public.semesters set ends_on = '2027-03-05' where id = '00000000-0000-0000-0000-00000000f700'$$,
  'P0001', 'Give a reason for changing these dates.', 'direct date edits without a reason are refused');
select lives_ok($$select public.set_current_session('00000000-0000-0000-0000-00000000e700')$$, 'making a session current still works');

-- Revoking the capability removes access ----------------------------------------------------
select public.revoke_capability(:'ed_grant', 'term of office ended');
select tests.authenticate_as(:'ed');
select ok(not public.can_edit_calendar(), 'a revoked calendar editor loses access');
select is((select count(*)::int from public.academic_events where status = 'draft'), 0, 'and no longer sees drafts');

select * from finish();
rollback;
