-- W7: every public policy evaluates auth.uid() once per query (051_rls_initplan.sql).
begin;
\ir _helpers.psql
select plan(2);

select ok(
  (select count(*) from pg_policies where schemaname = 'public'
     and (coalesce(qual, '') ~ 'auth\.uid\(\)' or coalesce(with_check, '') ~ 'auth\.uid\(\)')) > 0,
  'policies still check the signed-in user');

select is_empty(
  $$select policyname from pg_policies
    where schemaname = 'public'
      and (replace(coalesce(qual, ''), 'SELECT auth.uid() AS uid', '') ~ 'auth\.uid\(\)'
        or replace(coalesce(with_check, ''), 'SELECT auth.uid() AS uid', '') ~ 'auth\.uid\(\)')$$,
  'no policy calls auth.uid() once per row');

select * from finish();
rollback;
