-- Migration 045: close the "function callable by anon" advisor finding.
--
-- public.rls_auto_enable() is the event-trigger function behind Supabase's "enable RLS on
-- new tables" setting. It is SECURITY DEFINER and, like every new function, was executable
-- by PUBLIC, anon and authenticated. An event-trigger function cannot be called through the
-- API, but nobody needs EXECUTE on it: the event trigger fires it regardless of who runs
-- the DDL. Revoke it. No-op where the function does not exist (local stack, CI).

do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;
