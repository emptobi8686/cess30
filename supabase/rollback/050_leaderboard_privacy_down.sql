-- Rollback 050 (leaderboard display names). Restores get_leaderboard from 021_get_leaderboard_fix.sql
-- and drops each student's display choice.
drop function if exists public.set_leaderboard_display(text);

create or replace function public.get_leaderboard(p_period text default 'all-time')
returns table (
  user_id uuid,
  full_name text,
  avatar_url text,
  total_xp bigint,
  quests_completed bigint,
  rank bigint
)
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
    select p.id, p.full_name, p.avatar_url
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
    where bounds.starts_on is null
       or (x.created_at at time zone 'Africa/Lagos')::date between bounds.starts_on and bounds.ends_on
    group by x.user_id
  )
  select
    e.id as user_id,
    e.full_name,
    e.avatar_url,
    t.total_xp,
    t.quests_completed,
    rank() over (order by t.total_xp desc, e.full_name asc) as rank
  from totals t
  join eligible e on e.id = t.user_id
  order by rank, e.full_name;
$$;

revoke all on function public.get_leaderboard(text) from public, anon;
grant execute on function public.get_leaderboard(text) to authenticated, service_role;
drop function if exists public.name_initials(text);
alter table public.profiles drop column if exists leaderboard_display;
