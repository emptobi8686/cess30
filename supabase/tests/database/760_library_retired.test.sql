-- W8: the Library tables and functions are gone; replace_audiences no longer knows them.
begin;
\ir _helpers.psql
select plan(9);

select ok(not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                      where n.nspname = 'public' and c.relname like 'library\_%' and c.relkind = 'r'),
          'no Library tables remain');
select ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                      where n.nspname = 'public' and p.proname like '%library%'),
          'no Library functions remain');
select ok(position('library' in pg_get_functiondef('public.replace_audiences(text, uuid, jsonb)'::regprocedure)) = 0,
          'replace_audiences has no Library branch');
select ok(to_regprocedure('public.replace_audiences(text, uuid, jsonb)') is not null, 'replace_audiences still exists for the other tables');

select tests.create_user('lr-admin@test.local', '{"full_name":"Lib Admin","matric_number":"994000001"}') as adm \gset
select tests.make_admin(:'adm');
select tests.authenticate_as(:'adm');
select throws_ok($$select public.replace_audiences('library_resource_audiences', gen_random_uuid(), '[]'::jsonb)$$,
                 'P0001', 'Unknown audience table.', 'the Library audience table is refused');

-- Rollback (local runner only) ----------------------------------------------------------------
\getenv rollback_tests BLUEPRINT_ROLLBACK_TESTS
\if :{?rollback_tests}
\else
\set rollback_tests off
\endif
\if :rollback_tests
select tests.as_postgres();
\ir ../../rollback/052_retire_library_down.sql
select ok(to_regclass('public.library_resources') is not null and to_regclass('public.library_access_log') is not null,
          'after rollback: tables are back');
select ok(to_regprocedure('public.can_view_library_resource(uuid)') is not null and exists (select 1 from storage.buckets where id = 'library'), 'after rollback: functions and the bucket are back');
select ok(position('library_resource_audiences' in pg_get_functiondef('public.replace_audiences(text, uuid, jsonb)'::regprocedure)) > 0,
          'after rollback: replace_audiences knows the Library again');
select ok(not exists (select 1 from pg_policies where schemaname = 'public' and tablename like 'library\_%'
                      and (coalesce(qual, '') || coalesce(with_check, '')) ~ '(?<!SELECT )auth\.uid\(\)(?! AS uid)'),
          'after rollback: Library policies use the wrapped auth.uid()');
\else
select skip('rollback scripts are checked by scripts/db-test-local.sh, not by supabase test db', 4);
\endif

select * from finish();
rollback;
