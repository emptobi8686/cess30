-- 058: level-200 students verify themselves by matric number.
--
-- Every level-200 matric number is 9 digits and starts with 250402 or 260402. The first time a
-- profile receives such a number (email sign-up, or the Google welcome step), the profile is
-- verified without an administrator and the student is placed (confirmed) at level 200 for the
-- current session, which also enrols them in the level's offerings (057).
-- * Other numbers keep the administrator review.
-- * A resubmission after rejection (request_reverification) still goes to an administrator.
-- * A number already used by another account is never given to a second one (unique constraint).
-- * Level 200 can only be requested with a level-200 matric number.
-- * Administrators can still suspend any account afterwards.
-- No existing rows change: there are no pending profiles with a level-200 matric number.

create or replace function public.is_level200_matric(p_matric text)
returns boolean
language sql
immutable
set search_path = pg_catalog
as $$
  select coalesce(p_matric ~ '^(250402|260402)[0-9]{3}$', false);
$$;

grant execute on function public.is_level200_matric(text) to anon, authenticated, service_role;

alter table public.student_placements drop constraint if exists student_placements_source_check;
alter table public.student_placements add constraint student_placements_source_check
  check (source in ('student_request', 'admin', 'legacy_backfill', 'auto_matric'));

-- Verifies and places a profile that has just received a level-200 matric number.
create or replace function public.auto_verify_level200()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_session uuid;
begin
  if new.verification_status <> 'pending' or not public.is_level200_matric(new.matric_number) then
    return new;
  end if;
  -- Only the first time a number is given; corrections after rejection stay with administrators.
  if tg_op = 'UPDATE' and old.matric_number is not null then
    return new;
  end if;

  perform set_config('blueprint.verification_rpc', 'on', true);
  update public.profiles
  set verification_status = 'verified',
      verification_reviewed_at = now(),
      verification_reviewed_by = null,
      verification_rejection_reason = null
  where id = new.id;
  perform set_config('blueprint.verification_rpc', 'off', true);

  insert into public.profile_verification_history (profile_id, previous_status, new_status, reviewed_by, note)
  values (new.id, 'pending', 'verified', new.id, 'Automatic: level 200 matric number');

  v_session := public.current_session_id();
  if v_session is not null then
    insert into public.student_placements (student_id, session_id, level_code, department_id, status, source, confirmed_at)
    values (new.id, v_session, '200', new.department_id, 'confirmed', 'auto_matric', now())
    on conflict (student_id, session_id) do update
      set level_code = '200', status = 'confirmed', source = 'auto_matric', confirmed_by = null, confirmed_at = now();

    perform set_config('blueprint.placement_rpc', 'on', true);
    update public.profiles set level = '200' where id = new.id;
    perform set_config('blueprint.placement_rpc', 'off', true);
  end if;

  return new;
end;
$$;

revoke all on function public.auto_verify_level200() from public, anon, authenticated;

drop trigger if exists profiles_auto_verify_level200 on public.profiles;
create trigger profiles_auto_verify_level200
  after insert or update of matric_number on public.profiles
  for each row execute function public.auto_verify_level200();

-- Level 200 is only for level-200 matric numbers (otherwise unchanged from 032).
create or replace function public.request_placement(p_level_code text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_session uuid := public.current_session_id();
  v_id uuid;
begin
  if v_uid is null then raise exception 'Authenticated session required.'; end if;
  if v_session is null then raise exception 'No academic session is open yet.'; end if;
  if not exists (select 1 from public.academic_levels where code = p_level_code) then
    raise exception 'Choose a valid level.';
  end if;
  if p_level_code = '200'
     and not public.is_level200_matric((select matric_number from public.profiles where id = v_uid)) then
    raise exception 'Level 200 is only for matric numbers that start with 250402 or 260402.';
  end if;

  if exists (
    select 1 from public.student_placements
    where student_id = v_uid and session_id = v_session and status = 'confirmed'
  ) then
    raise exception 'Your level for this session is already confirmed. Contact your course representative to change it.';
  end if;

  insert into public.student_placements (student_id, session_id, level_code, department_id, status, source)
  values (v_uid, v_session, p_level_code, (select department_id from public.profiles where id = v_uid), 'claimed', 'student_request')
  on conflict (student_id, session_id) do update
    set level_code = excluded.level_code, status = 'claimed', confirmed_by = null, confirmed_at = null
  returning id into v_id;

  return v_id;
end;
$$;
