-- Rollback for 058_level200_auto_verify. New level-200 sign-ups go back to administrator review
-- and any student can request level 200 again.
-- Kept on purpose: profiles already verified automatically, their placements and enrolments
-- (students rely on them; an administrator can suspend an account), and the 'auto_matric'
-- placement source value, which those placement rows still use.
drop trigger if exists profiles_auto_verify_level200 on public.profiles;
drop function if exists public.auto_verify_level200();

-- 032 version of request_placement (no level-200 matric check):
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

drop function if exists public.is_level200_matric(text);
