-- Migration 051: RLS policies evaluate auth.uid() once per query (W7, Supabase advisor
-- auth_rls_initplan).
--
-- A bare auth.uid() in a policy is re-evaluated for every row; wrapping it as
-- (select auth.uid()) lets Postgres evaluate it once as an init plan. The rule each policy
-- enforces is unchanged: only the call is rewritten, through ALTER POLICY, so roles, commands
-- and permissive/restrictive settings stay as they are. Calls already wrapped are left alone.

do $$
declare
  pol record;
  v_using text;
  v_check text;
  v_sql text;
begin
  for pol in
    select schemaname, tablename, policyname, qual, with_check
    from pg_policies
    where schemaname = 'public'
      and (coalesce(qual, '') ~ 'auth\.uid\(\)' or coalesce(with_check, '') ~ 'auth\.uid\(\)')
  loop
    -- Protect calls that are already wrapped, rewrite the rest, then restore.
    v_using := pol.qual;
    v_check := pol.with_check;
    if v_using is not null then
      v_using := replace(v_using, 'SELECT auth.uid() AS uid', '__WRAPPED_UID__');
      v_using := replace(v_using, 'auth.uid()', '(select auth.uid())');
      v_using := replace(v_using, '__WRAPPED_UID__', 'SELECT auth.uid() AS uid');
    end if;
    if v_check is not null then
      v_check := replace(v_check, 'SELECT auth.uid() AS uid', '__WRAPPED_UID__');
      v_check := replace(v_check, 'auth.uid()', '(select auth.uid())');
      v_check := replace(v_check, '__WRAPPED_UID__', 'SELECT auth.uid() AS uid');
    end if;

    if v_using is distinct from pol.qual or v_check is distinct from pol.with_check then
      v_sql := format('alter policy %I on %I.%I', pol.policyname, pol.schemaname, pol.tablename);
      if v_using is not null then v_sql := v_sql || format(' using (%s)', v_using); end if;
      if v_check is not null then v_sql := v_sql || format(' with check (%s)', v_check); end if;
      execute v_sql;
    end if;
  end loop;
end;
$$;
