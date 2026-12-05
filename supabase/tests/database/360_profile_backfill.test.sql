-- Accounts created before 030 had no profile row; 042 backfills students only.
-- Runs under `supabase test db` (CI), which cannot disable triggers on auth.users or read
-- supabase/migrations: the pre-030 state is recreated by deleting the profiles the current
-- trigger makes, and the statement below is migration 042's insert, verbatim.
begin;
\ir _helpers.psql
select plan(3);

select tests.create_user('early-360@test.local', '{"name":"Early Student"}') as early \gset
select tests.create_user('boss-360@test.local', '{}') as boss \gset
select tests.make_admin(:'boss');
delete from public.profiles where id in (:'early', :'boss');

-- Migration 042, verbatim.
insert into public.profiles (id, full_name, matric_number, department, department_id, level, avatar_url, verification_status)
select
  u.id,
  coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', ''),
  null,
  'Civil Engineering',
  (select id from public.departments where name = 'Civil Engineering'),
  '200',
  null,
  'pending'
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id)
  and not exists (select 1 from public.user_roles r where r.user_id = u.id and r.role = 'admin')
on conflict (id) do nothing;

select is(
  (select verification_status::text from public.profiles where id = :'early'),
  'pending', 'early sign-up now has a pending profile');
select is(
  (select full_name from public.profiles where id = :'early'),
  'Early Student', 'name copied from Google metadata');
select is(
  (select count(*)::int from public.profiles where id = :'boss'),
  0, 'admin account left without a student profile');

select * from finish();
rollback;
