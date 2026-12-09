-- Rollback for 061_xp_admin_controls. Refuses to run while any XP is removed: restore it first
-- with admin_restore_xp, or decide to keep it removed (then this rollback would count it again).
do $$
begin
  if exists (select 1 from public.xp_ledger where voided_at is not null) then
    raise exception 'Some XP is removed. Restore it (admin_restore_xp) before rolling back 061.';
  end if;
end $$;

drop function if exists public.admin_restore_xp(uuid);
drop function if exists public.admin_reset_xp(uuid, text);
drop function if exists public.admin_remove_xp(uuid[], text);

drop policy if exists "xp_ledger_select_own" on public.xp_ledger;
create policy "xp_ledger_select_own" on public.xp_ledger for select to authenticated
  using (user_id = (select auth.uid()));

drop index if exists public.idx_xp_ledger_void_batch;
drop index if exists public.xp_ledger_one_active_award_per_quest;
alter table public.xp_ledger add constraint xp_ledger_user_quest_unique unique (user_id, quest_id);
create unique index if not exists xp_ledger_one_award_per_quest on public.xp_ledger (user_id, quest_id) where quest_id is not null;

alter table public.xp_ledger drop constraint if exists xp_ledger_void_complete;
alter table public.xp_ledger
  drop column if exists void_batch,
  drop column if exists void_reason,
  drop column if exists voided_by,
  drop column if exists voided_at;

-- award_xp and get_leaderboard: re-run their definitions from 034_level_coordinator_writes.sql
-- and 050_leaderboard_privacy.sql (they still work with the columns gone only after that).
