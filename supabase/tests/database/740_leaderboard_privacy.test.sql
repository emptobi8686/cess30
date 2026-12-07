-- W7: leaderboard display names are applied on the server.
begin;
\ir _helpers.psql
select plan(12);

select tests.create_user('lp-a@test.local', '{"full_name":"Ada Okafor Bello","matric_number":"993000001"}') as a \gset
select tests.create_user('lp-b@test.local', '{"full_name":"Bola Bakare","matric_number":"993000002"}') as b \gset
select tests.create_user('lp-c@test.local', '{"full_name":"Chi Chukwu","matric_number":"993000003"}') as c \gset
select tests.set_verification(:'a', 'verified');
select tests.set_verification(:'b', 'verified');
select tests.set_verification(:'c', 'verified');
update public.profiles set avatar_url = 'http://127.0.0.1:54321/storage/v1/object/public/profile-pictures/' || id || '/me.png' where id in (:'a', :'b', :'c');

insert into public.xp_ledger (user_id, quest_id, xp_amount, reason) values
  (:'a', null, 300, 'award'), (:'b', null, 200, 'award'), (:'c', null, 100, 'award');

select is((select leaderboard_display from public.profiles where id = :'a'), 'initials', 'initials is the default');
select is(public.name_initials('Ada Okafor Bello Musa'), 'A. O. B.', 'at most three initials');
select is(public.name_initials('  '), 'A student', 'a blank name falls back');

select tests.authenticate_as(:'b');
select lives_ok($$select public.set_leaderboard_display('full_name')$$, 'a student chooses full name');
select throws_ok($$select public.set_leaderboard_display('nickname')$$, '22023', null, 'unknown choices are refused');
select tests.authenticate_as(:'c');
select public.set_leaderboard_display('hidden');

select tests.authenticate_as(:'b');
select results_eq(
  $$select full_name, avatar_url is not null, rank from public.get_leaderboard() order by rank$$,
  $$values ('A. O. B.'::text, false, 1::bigint), ('Bola Bakare'::text, true, 2::bigint), ('A student'::text, false, 3::bigint)$$,
  'others see initials, full names and hidden students as chosen; ranks unchanged');

select tests.authenticate_as(:'c');
select is((select full_name from public.get_leaderboard() where user_id = :'c'), 'Chi Chukwu', 'a hidden student still sees their own name');
select ok((select avatar_url is not null from public.get_leaderboard() where user_id = :'c'), 'and their own picture');
select is((select full_name from public.get_leaderboard() where user_id = :'a'), 'A. O. B.', 'initials apply to everyone else');

select tests.authenticate_as(:'a');
select is((select leaderboard_display from public.profiles where id = :'b'), null, 'students cannot read another student''s setting');
select is((select count(*)::int from public.get_leaderboard() where full_name = 'Chi Chukwu'), 0, 'the hidden name is never sent to others');

select tests.as_anon();
select throws_ok($$select public.set_leaderboard_display('hidden')$$, '42501', null, 'anon cannot change settings');

select * from finish();
rollback;
