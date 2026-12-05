-- 044: a rejected submission can be resubmitted; only one pending or approved attempt at a
-- time; XP is awarded once per student per quest.
begin;
\ir _helpers.psql
select plan(8);

select tests.create_user('qr-admin@test.local', '{"full_name":"QR Admin","matric_number":"996000001"}') as adm \gset
select tests.create_user('qr-stu@test.local', '{"full_name":"QR Student","matric_number":"996000002"}') as stu \gset
select tests.make_admin(:'adm');
select tests.set_verification(:'stu', 'verified');

insert into public.quests (id, title, description, xp_reward, due_date, is_active, created_by) values
  ('00000000-0000-0000-0000-0000000e4401', 'Resubmit quest', 'Quest that can be retried', 30, now() + interval '7 days', true, :'adm');
insert into public.quest_audiences (quest_id, audience_kind, department_id)
values ('00000000-0000-0000-0000-0000000e4401', 'department', (select id from public.departments where code = 'CVE'));

\set submit 'insert into public.quest_submissions (quest_id, student_id, evidence_url) values (''00000000-0000-0000-0000-0000000e4401'', ' :'stu' '::uuid, ''https://example.com/evidence'')'

-- First attempt, rejected.
select tests.authenticate_as(:'stu');
select lives_ok(:'submit', 'student submits evidence');
select throws_ok(:'submit', '23505', null, 'a second attempt is refused while the first is pending');

select tests.as_postgres();
select id as first_sub from public.quest_submissions where student_id = :'stu' \gset
select tests.authenticate_as(:'adm');
select public.review_quest_submission(:'first_sub', 'rejected', 'The photo does not show the finished model');

-- Second attempt, approved.
select tests.authenticate_as(:'stu');
select lives_ok(:'submit', 'student can resubmit after a rejection');

select tests.as_postgres();
select id as second_sub from public.quest_submissions where student_id = :'stu' and status = 'pending' \gset
select tests.authenticate_as(:'adm');
select public.review_quest_submission(:'second_sub', 'approved', null);

select tests.authenticate_as(:'stu');
select throws_ok(:'submit', '23505', null, 'no new attempt once a submission is approved');

select tests.as_postgres();
select is((select count(*)::int from public.quest_submissions where student_id = :'stu' and status = 'rejected'), 1,
          'the rejected attempt is kept as history');
select is((select sum(xp_amount)::int from public.xp_ledger where user_id = :'stu'), 30, 'XP is awarded once');
select throws_ok(
  format($$insert into public.xp_ledger (user_id, quest_id, xp_amount, reason) values (%L, '00000000-0000-0000-0000-0000000e4401', 30, 'again')$$, :'stu'),
  '23505', null, 'the ledger refuses a second award for the same quest');
select lives_ok(
  format($$insert into public.xp_ledger (user_id, quest_id, xp_amount, reason) values (%L, null, 5, 'manual bonus')$$, :'stu'),
  'awards not tied to a quest are unaffected');

select * from finish();
rollback;
