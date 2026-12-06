-- Rollback for 045: restore the default EXECUTE grants on public.rls_auto_enable().
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    grant execute on function public.rls_auto_enable() to public, anon, authenticated;
  end if;
end $$;
