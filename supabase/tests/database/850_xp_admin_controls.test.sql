-- 061: administrators remove, reset and restore XP; removed XP stops counting; records are kept.
begin;
\ir _helpers.psql
select plan(17);

select tests.create_user('xp-admin@test.local', '{"full_name":"Admin","matric_number":"985000001"}') as adm \gset
select tests.create_user('xp-s1@test.local', '{"full_name":"Ada Student","matric_number":"985000002"}') as s1 \gset
select tests.create_user('xp-s2@test.local', '{"full_name":"Bola Student","matric_number":"985000003"}') as s2 \gset
select tests.make_admin(:'adm');
select tests.set_verification(u, 'verified') from unnest(array[:'adm', :'s1', :'s2']::uuid[]) as u;

\set q1 '00000000-0000-0000-0000-0000000085a1'
\set q2 '00000000-0000-0000-0000-0000000085a2'
select tests.as_postgres();
set local role service_role;
insert into public.quests (id, title, description, xp_reward, created_by) values
  (:'q1', 'Site visit report', 'Write up the site visit', 50, :'adm'),
  (:'q2', 'Survey practical', 'Level a traverse', 30, :'adm');
insert into public.xp_ledger (user_id, quest_id, xp_amount, reason) values
  (:'s1', :'q1', 50, 'Site visit report'),
  (:'s1', :'q2', 30, 'Survey practical'),
  (:'s2', :'q1', 50, 'Site visit report');
reset role;

-- Only administrators.
select tests.authenticate_as(:'s1');
select throws_ok(format($$select public.admin_reset_xp(%L, 'cheating')$$, :'s1'), '42501', null, 'a student cannot reset XP');
select throws_ok($$select public.admin_reset_xp(null, 'new season')$$, '42501', null, 'a student cannot reset everyone');
select throws_ok(format($$select public.admin_restore_xp(%L)$$, gen_random_uuid()), '42501', null, 'a student cannot restore XP');

-- Remove one entry.
select tests.authenticate_as(:'adm');
select throws_ok(
  format($$select public.admin_remove_xp(array[(select id from public.xp_ledger where user_id = %L and quest_id = %L)], 'x')$$, :'s1', :'q2'),
  '22023', null, 'a reason is required');
select is(
  public.admin_remove_xp(array[(select id from public.xp_ledger where user_id = :'s1' and quest_id = :'q2')], 'Awarded by mistake'),
  1, 'an administrator removes one entry');
select is((select total_xp from public.get_leaderboard('all-time') where user_id = :'s1'), 50::bigint, 'removed XP no longer counts on the leaderboard');
select is((select count(*)::int from public.xp_ledger), 3, 'the removed entry is kept, not deleted');
select isnt((select voided_by from public.xp_ledger where user_id = :'s1' and quest_id = :'q2'), null, 'who removed it is recorded');

select tests.authenticate_as(:'s1');
select is((select count(*)::int from public.xp_ledger), 1, 'the student no longer sees the removed entry');

-- The quest XP can be earned again, and restoring then does not double it.
select tests.as_postgres();
set local role service_role;
select lives_ok(format($$insert into public.xp_ledger (user_id, quest_id, xp_amount, reason) values (%L, %L, 30, 'Survey practical (again)')$$, :'s1', :'q2'),
  'removed quest XP can be awarded again');
select throws_ok(format($$insert into public.xp_ledger (user_id, quest_id, xp_amount, reason) values (%L, %L, 30, 'Twice')$$, :'s1', :'q2'),
  '23505', null, 'but a quest still counts only once');
reset role;
select tests.authenticate_as(:'adm');
select is(public.admin_restore_xp((select void_batch from public.xp_ledger where user_id = :'s1' and quest_id = :'q2' and voided_at is not null)),
  0, 'restoring skips an entry whose quest XP was earned again');

-- Reset everyone, then undo it.
select is(public.admin_reset_xp(null, 'New season'), 3, 'reset everyone removes every counting entry');
select is((select count(*)::int from public.get_leaderboard('all-time')), 0, 'the leaderboard is empty after a full reset');
select is(public.admin_restore_xp((select void_batch from public.xp_ledger where reason = 'Site visit report' and user_id = :'s2')),
  3, 'the reset can be undone in one step');
select is((select total_xp from public.get_leaderboard('all-time') where user_id = :'s2'), 50::bigint, 'XP counts again after the undo');

-- Reset one student only.
select is(public.admin_reset_xp(:'s2', 'Duplicate account'), 1, 'reset one student touches only their XP');

select * from finish();
rollback;
