-- Migration 050: Leaderboard display names (W7).
--
-- Each student chooses how they appear to other students on the leaderboard: their full
-- name, their initials (the default), or hidden ("A student", no picture). get_leaderboard
-- applies the choice on the server, so other students never receive the hidden name.
-- A student always sees their own name. Ranking is unchanged.

alter table public.profiles
  add column if not exists leaderboard_display text not null default 'initials'
    check (leaderboard_display in ('full_name', 'initials', 'hidden'));

comment on column public.profiles.leaderboard_display is
  'How the student appears to others on the leaderboard: full_name, initials (default) or hidden.';

-- "Ada Okafor Bello" -> "A. O. B." (at most three initials).
create or replace function public.name_initials(p_name text)
returns text
language sql
immutable
set search_path = pg_catalog, public
as $$
  select coalesce(
    nullif(string_agg(upper(left(part, 1)) || '.', ' ' order by ord), ''),
    'A student')
  from (
    select part, ord
    from regexp_split_to_table(trim(coalesce(p_name, '')), '\s+') with ordinality as t(part, ord)
    where part <> ''
    order by ord
    limit 3
  ) words;
$$;

create or replace function public.set_leaderboard_display(p_display text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if p_display not in ('full_name', 'initials', 'hidden') then
    raise exception 'Choose full name, initials or hidden.' using errcode = '22023';
  end if;
  update public.profiles set leaderboard_display = p_display where id = auth.uid();
end;
$$;

revoke all on function public.set_leaderboard_display(text) from public, anon;
grant execute on function public.set_leaderboard_display(text) to authenticated;
grant execute on function public.name_initials(text) to authenticated, service_role;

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
    where bounds.starts_on is null
       or (x.created_at at time zone 'Africa/Lagos')::date between bounds.starts_on and bounds.ends_on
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

revoke all on function public.get_leaderboard(text) from public, anon;
grant execute on function public.get_leaderboard(text) to authenticated, service_role;
