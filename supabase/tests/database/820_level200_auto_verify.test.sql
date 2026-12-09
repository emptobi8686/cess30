-- 058: level-200 students whose matric number is 9 digits starting 250402 or 260402 are verified
-- and placed at level 200 automatically the first time the number is given. Level 200 cannot be
-- requested with any other matric number.
begin;
\ir _helpers.psql
select plan(24);

select tests.create_user('av-admin@test.local', '{"full_name":"Admin","matric_number":"982000001"}') as adm \gset
select tests.make_admin(:'adm');
select tests.set_verification(:'adm', 'verified');
insert into public.academic_sessions (id, label, starts_on, ends_on, is_current)
values ('00000000-0000-0000-0000-00000000e820', '2026/2027', '2026-10-01', '2027-09-30', true);
insert into public.semesters (id, session_id, number, label, starts_on, ends_on, is_current)
values ('00000000-0000-0000-0000-00000000f820', '00000000-0000-0000-0000-00000000e820', 1, 'First Semester', '2026-10-05', '2027-02-26', true);
insert into public.course_offerings (course_id, semester_id, level_code)
select id, '00000000-0000-0000-0000-00000000f820', '200' from public.courses where course_code = 'GET209';

-- The pattern ---------------------------------------------------------------------------------
select ok(public.is_level200_matric('250402001'), '250402 + 3 digits matches');
select ok(public.is_level200_matric('260402999'), '260402 + 3 digits matches');
select ok(not public.is_level200_matric('25040200'), '8 digits do not match');
select ok(not public.is_level200_matric('2504020011'), '10 digits do not match');
select ok(not public.is_level200_matric('250403001'), 'another programme code does not match');
select ok(not public.is_level200_matric('25040200A'), 'letters do not match');
select ok(not public.is_level200_matric(null), 'no matric number does not match');

-- Email sign-up with a level-200 matric number ---------------------------------------------------
select tests.create_user('av-a@test.local', '{"full_name":"Auto A","matric_number":"250402101"}') as a \gset
select is((select verification_status from public.profiles where id = :'a'), 'verified', 'a level-200 matric number is verified at sign-up');
select is((select level_code || ':' || status || ':' || source from public.student_placements where student_id = :'a'),
  '200:confirmed:auto_matric', 'and placed at level 200 for the current session');
select is((select count(*)::int from public.course_enrollments where student_id = :'a'), 1, 'and enrolled in the level''s offerings');
select is((select new_status || ':' || coalesce(note, '') from public.profile_verification_history where profile_id = :'a'),
  'verified:Automatic: level 200 matric number', 'the automatic decision is recorded');

-- Other numbers still wait for an administrator ----------------------------------------------------
select tests.create_user('av-b@test.local', '{"full_name":"Manual B","matric_number":"190408012"}') as b \gset
select is((select verification_status from public.profiles where id = :'b'), 'pending', 'another matric number stays pending');
select is((select count(*)::int from public.student_placements where student_id = :'b'), 0, 'and gets no placement');

-- A taken number is not verified for the second account ---------------------------------------------
select tests.create_user('av-dup@test.local', '{"full_name":"Duplicate","matric_number":"250402101"}') as dup \gset
select is((select verification_status || ':' || coalesce(matric_number, 'none') from public.profiles where id = :'dup'),
  'pending:none', 'a matric number already in use is not given to a second account');

-- Google sign-up: the number is added later -----------------------------------------------------------
select tests.create_user('av-g@test.local', '{"full_name":"Google G"}') as g \gset
select is((select verification_status from public.profiles where id = :'g'), 'pending', 'no matric number yet: pending');
select tests.authenticate_as(:'g');
update public.profiles set matric_number = '260402202' where id = :'g';
select tests.as_postgres();
select is((select verification_status from public.profiles where id = :'g'), 'verified', 'adding a level-200 matric number later verifies too');
select is((select level_code || ':' || status from public.student_placements where student_id = :'g'), '200:confirmed', 'and places at level 200');

-- A rejected student who resubmits goes back to an administrator -------------------------------------
select tests.create_user('av-r@test.local', '{"full_name":"Rejected R","matric_number":"190408013"}') as r \gset
select tests.set_verification(:'r', 'rejected');
select tests.authenticate_as(:'r');
select public.request_reverification('250402303');
select tests.as_postgres();
select is((select verification_status from public.profiles where id = :'r'), 'pending', 'a resubmission after rejection is reviewed by an administrator');

-- Level 200 needs a level-200 matric number -----------------------------------------------------------
select tests.set_verification(:'b', 'verified');
select tests.authenticate_as(:'b');
select throws_ok($$select public.request_placement('200')$$, 'P0001',
  'Level 200 is only for matric numbers that start with 250402 or 260402.', 'another matric number cannot request level 200');
select lives_ok($$select public.request_placement('300')$$, 'it can request another level');
select tests.authenticate_as(:'adm');
select is(public.confirm_placements(array(select id from public.student_placements where student_id = :'b'), 'confirmed', null), 1,
  'staff confirm other levels as before');

-- Students cannot fake it --------------------------------------------------------------------------------
select tests.create_user('av-h@test.local', '{"full_name":"Hacker H"}') as h \gset
select tests.authenticate_as(:'h');
select throws_ok(format($$update public.profiles set verification_status = 'verified' where id = %L$$, :'h'), 'P0001',
  'Verification details can only be changed through the verification workflow.', 'students still cannot verify themselves directly');

-- Rollback (local runner only) ----------------------------------------------------------------------
\getenv rollback_tests BLUEPRINT_ROLLBACK_TESTS
\if :{?rollback_tests}
\else
\set rollback_tests off
\endif
\if :rollback_tests
select tests.as_postgres();
\ir ../../rollback/058_level200_auto_verify_down.sql
select is((select verification_status from public.profiles where id = :'a'), 'verified', 'after rollback: verified students stay verified');
select tests.create_user('av-after@test.local', '{"full_name":"After","matric_number":"250402909"}') as after \gset
select is((select verification_status from public.profiles where id = :'after'), 'pending', 'after rollback: new sign-ups wait for an administrator');
\else
select skip('rollback scripts are checked by scripts/db-test-local.sh, not by supabase test db', 2);
\endif

select * from finish();
rollback;
