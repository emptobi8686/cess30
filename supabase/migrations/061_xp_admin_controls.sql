-- 061_xp_admin_controls
-- Why: administrators asked to remove wrongly awarded XP and to reset XP (one student, or everyone
-- for a new season). The XP ledger is add-only by design, so instead of deleting rows this marks
-- them removed ("voided"): removed XP stops counting everywhere, the row keeps who removed it,
-- when and why, and a removal can be undone.
-- What changes:
--   * xp_ledger gets voided_at, voided_by, void_reason and void_batch (all empty for existing rows).
--   * "One award per quest" now applies to XP that still counts, so a student whose quest XP was
--     removed can earn it again (for example after a resubmission is approved).
--   * award_xp ignores removed awards when checking for a duplicate; get_leaderboard leaves them out.
--   * Students no longer see their own removed entries (row-level security); administrators see all.
--   * New administrator-only functions: admin_remove_xp (chosen entries), admin_reset_xp (one
--     student, or everyone when no student is given) and admin_restore_xp (undo one removal).
-- Affected data: no existing row changes; the new columns start empty.
-- Rollback: supabase/rollback/061_xp_admin_controls_down.sql. It restores the old rules; it
--   refuses to run while any entry is removed, so restore those first (or decide to keep them).

alter table public.xp_ledger
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by uuid references auth.users(id) on delete set null,
  add column if not exists void_reason text,
  add column if not exists void_batch uuid;

alter table public.xp_ledger
  add constraint xp_ledger_void_complete check (
    (voided_at is null and void_reason is null and void_batch is null)
    or (voided_at is not null and void_batch is not null and length(trim(void_reason)) between 3 and 300)
  );

comment on column public.xp_ledger.voided_at is 'When an administrator removed this XP (061). Removed XP does not count anywhere.';
comment on column public.xp_ledger.void_batch is 'Groups the entries removed together, so the removal can be undone in one step.';

-- One award per quest, counting only XP that still counts.
alter table public.xp_ledger drop constraint if exists xp_ledger_user_quest_unique;
drop index if exists public.xp_ledger_one_award_per_quest;
create unique index if not exists xp_ledger_one_active_award_per_quest
  on public.xp_ledger (user_id, quest_id)
  where quest_id is not null and voided_at is null;
create index if not exists idx_xp_ledger_void_batch on public.xp_ledger (void_batch) where void_batch is not null;

-- Students see only XP that counts; administrators keep seeing everything.
drop policy if exists "xp_ledger_select_own" on public.xp_ledger;
create policy "xp_ledger_select_own"
  on public.xp_ledger
  for select
  to authenticated
  using (user_id = (select auth.uid()) and voided_at is null);

create or replace function public.award_xp(p_user_id uuid, p_quest_id uuid, p_xp_amount integer, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_ledger_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authenticated session required.';
  end if;

  if not public.is_admin() and current_setting('blueprint.quest_review_rpc', true) is distinct from 'on' then
    raise exception 'Administrator access required to award XP.';
  end if;

  if p_user_id is null then
    raise exception 'User is required.';
  end if;

  if p_xp_amount is null or p_xp_amount <= 0 then
    raise exception 'XP amount must be a positive integer.';
  end if;

  if p_xp_amount > 10000 then
    raise exception 'XP amount cannot exceed 10000 per award.';
  end if;

  if length(trim(coalesce(p_reason, ''))) < 1 or length(trim(coalesce(p_reason, ''))) > 200 then
    raise exception 'Reason must be between 1 and 200 characters.';
  end if;

  if p_quest_id is not null then
    if not exists (select 1 from public.quests where id = p_quest_id) then
      raise exception 'Referenced quest does not exist.';
    end if;

    if exists (
      select 1 from public.xp_ledger
      where user_id = p_user_id and quest_id = p_quest_id and voided_at is null
    ) then
      raise exception 'XP already awarded for user % on quest %.', p_user_id, p_quest_id;
    end if;
  end if;

  insert into public.xp_ledger (user_id, quest_id, xp_amount, reason, created_at)
  values (p_user_id, p_quest_id, p_xp_amount, trim(p_reason), now())
  returning id into v_ledger_id;

  return v_ledger_id;
end;
$$;

create or replace function public.get_leaderboard(p_period text default 'all-time')
returns table (user_id uuid, full_name text, avatar_url text, total_xp bigint, quests_completed bigint, rank bigint)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  with params as (
    select
      case
        when p_period in ('all-time', 'weekly', 'monthly') then p_period
        else public.leaderboard_invalid_period(p_period)
      end as period,
      (now() at time zone 'Africa/Lagos')::date as today
  ),
  bounds as (
    select
      params.period,
      case params.period
        when 'weekly' then params.today - ((extract(isodow from params.today)::int) - 1)
        when 'monthly' then date_trunc('month', params.today)::date
        else null
      end as starts_on,
      case params.period
        when 'weekly' then params.today - ((extract(isodow from params.today)::int) - 1) + 6
        when 'monthly' then (date_trunc('month', params.today) + interval '1 month - 1 day')::date
        else null
      end as ends_on
    from params
  ),
  eligible as (
    select p.id, p.full_name, p.avatar_url, p.leaderboard_display
    from public.profiles p
    where p.verification_status = 'verified'
      and not exists (
        select 1 from public.user_roles r where r.user_id = p.id and r.role = 'admin'
      )
  ),
  totals as (
    select
      x.user_id,
      sum(x.xp_amount)::bigint as total_xp,
      count(x.quest_id)::bigint as quests_completed
    from public.xp_ledger x
    cross join bounds
    where x.voided_at is null
      and (bounds.starts_on is null
        or (x.created_at at time zone 'Africa/Lagos')::date between bounds.starts_on and bounds.ends_on)
    group by x.user_id
  ),
  ranked as (
    select e.*, t.total_xp, t.quests_completed,
           rank() over (order by t.total_xp desc, e.full_name asc) as rank
    from totals t
    join eligible e on e.id = t.user_id
  )
  select
    r.id as user_id,
    case
      when r.id = auth.uid() or r.leaderboard_display = 'full_name' then r.full_name
      when r.leaderboard_display = 'initials' then public.name_initials(r.full_name)
      else 'A student'
    end as full_name,
    case when r.id = auth.uid() or r.leaderboard_display = 'full_name' then r.avatar_url end as avatar_url,
    r.total_xp,
    r.quests_completed,
    r.rank
  from ranked r
  order by r.rank, r.full_name;
$$;

-- Remove chosen entries. Returns how many were removed.
create or replace function public.admin_remove_xp(p_entry_ids uuid[], p_reason text)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_count integer;
begin
  if not public.is_admin() then
    raise exception 'Only administrators can remove XP.' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 300 then
    raise exception 'Give a reason of 3 to 300 characters.' using errcode = '22023';
  end if;
  update public.xp_ledger
     set voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason), void_batch = gen_random_uuid()
   where id = any(coalesce(p_entry_ids, '{}')) and voided_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Reset XP to zero for one student, or for everyone when p_user is null. Returns how many entries
-- were removed; all of them share one batch, so admin_restore_xp can undo the reset.
create or replace function public.admin_reset_xp(p_user uuid, p_reason text)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_count integer;
  v_batch uuid := gen_random_uuid();
begin
  if not public.is_admin() then
    raise exception 'Only administrators can reset XP.' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 300 then
    raise exception 'Give a reason of 3 to 300 characters.' using errcode = '22023';
  end if;
  update public.xp_ledger
     set voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason), void_batch = v_batch
   where voided_at is null and (p_user is null or user_id = p_user);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Undo one removal or reset. An entry whose quest XP was earned again since then stays removed
-- (a student cannot hold the same quest's XP twice). Returns how many entries count again.
create or replace function public.admin_restore_xp(p_batch uuid)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_count integer;
begin
  if not public.is_admin() then
    raise exception 'Only administrators can restore XP.' using errcode = '42501';
  end if;
  update public.xp_ledger x
     set voided_at = null, voided_by = null, void_reason = null, void_batch = null
   where x.void_batch = p_batch
     and (x.quest_id is null or not exists (
       select 1 from public.xp_ledger y
       where y.user_id = x.user_id and y.quest_id = x.quest_id and y.voided_at is null
     ));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.admin_remove_xp(uuid[], text) from public, anon;
revoke all on function public.admin_reset_xp(uuid, text) from public, anon;
revoke all on function public.admin_restore_xp(uuid) from public, anon;
grant execute on function public.admin_remove_xp(uuid[], text) to authenticated, service_role;
grant execute on function public.admin_reset_xp(uuid, text) to authenticated, service_role;
grant execute on function public.admin_restore_xp(uuid) to authenticated, service_role;
