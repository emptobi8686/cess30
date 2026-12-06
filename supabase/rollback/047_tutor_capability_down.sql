-- Rollback 047 (tutor capability). Fails while any tutor assignment exists:
-- revoke and delete those rows first. Self-published flags and events are dropped.
delete from public.tutorial_review_events where action = 'self_published';
delete from public.staff_assignment_events where action = 'publishing_changed';
drop function if exists public.popular_tutorials(integer, integer);
drop function if exists public.tutorial_engagement(uuid[]);
drop function if exists public.self_publish_tutorial(uuid);
drop function if exists public.set_tutor_publishing(uuid, boolean, text);

-- Restored from 046_academic_calendar.sql
create or replace function public.user_has_capability(
  p_user uuid, p_cap text, p_level_code text default null, p_course_id uuid default null, p_offering_id uuid default null
)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_level text := p_level_code;
begin
  if p_user is null then return false; end if;

  if exists (select 1 from public.user_roles where user_id = p_user and role = 'admin')
     or exists (
       select 1 from public.staff_assignments
       where user_id = p_user and capability = 'department_admin' and status = 'active'
         and revoked_at is null and (expires_at is null or expires_at > now())
     ) then
    return true;
  end if;

  -- Department-wide capabilities other than department_admin.
  if p_cap = 'calendar_editor' then
    return exists (
      select 1 from public.staff_assignments
      where user_id = p_user and capability = 'calendar_editor' and status = 'active'
        and revoked_at is null and (expires_at is null or expires_at > now())
    );
  end if;

  if p_cap <> 'level_coordinator' then return false; end if;

  if p_offering_id is not null then
    select level_code into v_level from public.course_offerings where id = p_offering_id;
  elsif p_course_id is not null and v_level is null then
    select level into v_level from public.courses where id = p_course_id;
  end if;
  if v_level is null then return false; end if;

  return exists (
    select 1 from public.staff_assignments
    where user_id = p_user and capability = 'level_coordinator' and level_code = v_level
      and status = 'active' and revoked_at is null and expires_at > now()
  );
end;
$$;

-- Restored from 046_academic_calendar.sql
create or replace function public.grant_capability(
  p_user uuid, p_cap text, p_level text, p_course uuid, p_offering uuid, p_expires timestamptz, p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_expires timestamptz := p_expires;
  v_id uuid;
begin
  if not public.user_has_capability(v_uid, 'department_admin') then
    raise exception 'Department administrator access required.';
  end if;
  if p_user = v_uid then raise exception 'You cannot grant a capability to yourself.'; end if;
  if p_cap not in ('department_admin', 'level_coordinator', 'calendar_editor') then
    raise exception 'That capability is not enabled yet.';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 8 then raise exception 'Give a reason of at least 8 characters.'; end if;
  if p_cap = 'level_coordinator' and (p_level is null or p_course is not null or p_offering is not null) then
    raise exception 'A course representative must be assigned to one level.';
  end if;
  if p_cap = 'department_admin' and (p_level is not null or p_course is not null or p_offering is not null) then
    raise exception 'A department administrator has department-wide scope.';
  end if;
  if p_cap = 'calendar_editor' and (p_level is not null or p_course is not null or p_offering is not null) then
    raise exception 'A calendar editor has department-wide scope.';
  end if;
  if not exists (select 1 from public.profiles where id = p_user and verification_status = 'verified') then
    raise exception 'Only verified students can be given staff capabilities.';
  end if;

  if p_cap in ('level_coordinator', 'calendar_editor') then
    if v_expires is null then
      select ((ends_on + 1)::timestamp at time zone 'Africa/Lagos') into v_expires
      from public.academic_sessions where is_current;
      if v_expires is null then raise exception 'Open an academic session before appointing course representatives.'; end if;
    end if;
    if v_expires <= now() then raise exception 'The expiry must be in the future.'; end if;
    if exists (
      select 1 from public.staff_assignments
      where user_id = p_user and capability = p_cap and level_code is not distinct from p_level and status = 'active'
        and revoked_at is null and expires_at > now()
    ) then
      raise exception '%', case when p_cap = 'calendar_editor'
        then 'That person is already a calendar editor.'
        else 'That person is already the course representative for this level.' end;
    end if;
  end if;

  insert into public.staff_assignments (user_id, capability, level_code, granted_by, expires_at, status, reason)
  values (p_user, p_cap, p_level, v_uid, v_expires,
          case when p_cap = 'department_admin' then 'pending_approval' else 'active' end, trim(p_reason))
  returning id into v_id;

  insert into public.staff_assignment_events (assignment_id, action, actor, details)
  values (v_id, 'granted', v_uid, jsonb_build_object('capability', p_cap, 'level_code', p_level, 'reason', trim(p_reason)));
  return v_id;
end;
$$;

-- Restored from 040_tutorials.sql
create or replace function public.can_manage_tutorial(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.is_admin() or (
    public.holds_capability('level_coordinator')
    and exists (select 1 from public.tutorials where id = p_id)
    and not exists (
      select 1 from public.tutorial_audiences a
      where a.tutorial_id = p_id and not public.audience_row_allowed(a.audience_kind, a.level_code, a.course_id, a.offering_id))
    and (
      exists (select 1 from public.tutorial_audiences where tutorial_id = p_id)
      or exists (select 1 from public.tutorials where id = p_id and created_by = auth.uid())
    )
  );
$$;

-- Restored from 040_tutorials.sql
create or replace function public.tutorials_publication_gate()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  -- Re-review on change: editing a published AI tutorial unpublishes it.
  if tg_op = 'UPDATE' and old.status = 'published' and new.is_ai_generated
     and (new.title is distinct from old.title or new.description is distinct from old.description
          or new.learning_objectives is distinct from old.learning_objectives
          or new.external_url is distinct from old.external_url or new.provider_video_id is distinct from old.provider_video_id) then
    new.status := 'in_review';
    new.review_status := 'pending';
    new.academic_reviewer_id := null;
    new.reviewed_at := null;
    insert into public.tutorial_review_events (tutorial_id, action, actor, notes)
    values (new.id, 'reset_on_edit', auth.uid(), 'Edited after publication; needs a new review.');
    return new;
  end if;

  if new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published') then
    if new.review_status <> 'approved' then
      raise exception 'This tutorial must be reviewed and approved before publishing.';
    end if;
    if not exists (select 1 from public.tutorial_audiences where tutorial_id = new.id) then
      raise exception 'Choose who should see this tutorial before publishing it.';
    end if;
    if new.is_ai_generated and not public.tutorial_reviewer_allowed(new.academic_reviewer_id, new) then
      raise exception 'AI-generated tutorials need an approval from a different, authorised reviewer.';
    end if;
    new.published_by := coalesce(new.published_by, auth.uid());
    new.published_at := coalesce(new.published_at, now());
  end if;
  if new.status = 'removed' and (tg_op = 'INSERT' or old.status is distinct from 'removed') then
    new.removed_at := coalesce(new.removed_at, now());
  end if;
  return new;
end;
$$;

-- Restored from 040_tutorials.sql
create or replace function public.replace_audiences(p_table text, p_owner uuid, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_row jsonb;
  v_count integer := 0;
  v_dept uuid;
  v_rows jsonb := coalesce(p_rows, '[]'::jsonb);
begin
  if p_table not in ('announcement_audiences', 'quest_audiences', 'library_resource_audiences', 'tutorial_audiences') then
    raise exception 'Unknown audience table.';
  end if;
  if jsonb_typeof(v_rows) <> 'array' or jsonb_array_length(v_rows) > 20 then
    raise exception 'Give at most 20 audiences.';
  end if;
  if (p_table = 'announcement_audiences' and not public.can_manage_announcement(p_owner))
     or (p_table = 'quest_audiences' and not public.can_manage_quest(p_owner))
     or (p_table = 'library_resource_audiences' and not public.can_manage_library_resource(p_owner))
     or (p_table = 'tutorial_audiences' and not public.can_manage_tutorial(p_owner)) then
    raise exception 'You cannot change who sees this.';
  end if;

  for v_row in select * from jsonb_array_elements(v_rows) loop
    if not public.audience_row_allowed(v_row->>'audience_kind', v_row->>'level_code', (v_row->>'course_id')::uuid, (v_row->>'offering_id')::uuid) then
      raise exception 'You cannot target that audience.';
    end if;
  end loop;

  select id into v_dept from public.departments where code = 'CVE';

  if p_table = 'announcement_audiences' then
    delete from public.announcement_audiences where announcement_id = p_owner;
    insert into public.announcement_audiences (announcement_id, audience_kind, department_id, level_code, course_id, offering_id, session_id, semester_id, created_by)
    select p_owner, r->>'audience_kind', case when r->>'audience_kind' = 'department' then coalesce((r->>'department_id')::uuid, v_dept) end,
           r->>'level_code', (r->>'course_id')::uuid, (r->>'offering_id')::uuid, (r->>'session_id')::uuid, (r->>'semester_id')::uuid, auth.uid()
    from jsonb_array_elements(v_rows) r;
  elsif p_table = 'quest_audiences' then
    delete from public.quest_audiences where quest_id = p_owner;
    insert into public.quest_audiences (quest_id, audience_kind, department_id, level_code, course_id, offering_id, session_id, semester_id, created_by)
    select p_owner, r->>'audience_kind', case when r->>'audience_kind' = 'department' then coalesce((r->>'department_id')::uuid, v_dept) end,
           r->>'level_code', (r->>'course_id')::uuid, (r->>'offering_id')::uuid, (r->>'session_id')::uuid, (r->>'semester_id')::uuid, auth.uid()
    from jsonb_array_elements(v_rows) r;
  elsif p_table = 'library_resource_audiences' then
    delete from public.library_resource_audiences where resource_id = p_owner;
    insert into public.library_resource_audiences (resource_id, audience_kind, department_id, level_code, course_id, offering_id, session_id, semester_id, created_by)
    select p_owner, r->>'audience_kind', case when r->>'audience_kind' = 'department' then coalesce((r->>'department_id')::uuid, v_dept) end,
           r->>'level_code', (r->>'course_id')::uuid, (r->>'offering_id')::uuid, (r->>'session_id')::uuid, (r->>'semester_id')::uuid, auth.uid()
    from jsonb_array_elements(v_rows) r;
  else
    delete from public.tutorial_audiences where tutorial_id = p_owner;
    insert into public.tutorial_audiences (tutorial_id, audience_kind, department_id, level_code, course_id, offering_id, session_id, semester_id, created_by)
    select p_owner, r->>'audience_kind', case when r->>'audience_kind' = 'department' then coalesce((r->>'department_id')::uuid, v_dept) end,
           r->>'level_code', (r->>'course_id')::uuid, (r->>'offering_id')::uuid, (r->>'session_id')::uuid, (r->>'semester_id')::uuid, auth.uid()
    from jsonb_array_elements(v_rows) r;
  end if;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

drop policy if exists "tutorials_insert" on public.tutorials;
create policy "tutorials_insert" on public.tutorials for insert to authenticated
  with check (created_by = auth.uid() and public.holds_capability('level_coordinator') and status in ('draft', 'in_review'));
drop policy if exists "tutorials_update" on public.tutorials;
create policy "tutorials_update" on public.tutorials for update to authenticated
  using (public.can_manage_tutorial(id)) with check (public.can_manage_tutorial(id));

drop function if exists public.tutorial_audience_allowed(text, text, uuid, uuid);
drop function if exists public.tutor_may_publish(uuid, text, uuid, uuid);

alter table public.tutorial_review_events drop constraint if exists tutorial_review_events_action_check;
alter table public.tutorial_review_events add constraint tutorial_review_events_action_check
  check (action in ('submitted', 'approved', 'changes_requested', 'rejected', 'reset_on_edit', 'auto_hidden'));
alter table public.tutorials drop column if exists self_published;

alter table public.staff_assignment_events drop constraint if exists staff_assignment_events_action_check;
alter table public.staff_assignment_events add constraint staff_assignment_events_action_check
  check (action in ('granted', 'approved', 'revoked', 'expired'));
alter table public.staff_assignments drop constraint if exists staff_assignments_may_publish;
alter table public.staff_assignments drop constraint if exists staff_assignments_capability_check;
alter table public.staff_assignments add constraint staff_assignments_capability_check
  check (capability in ('department_admin', 'level_coordinator', 'calendar_editor'));
alter table public.staff_assignments drop constraint if exists staff_assignments_scope;
alter table public.staff_assignments add constraint staff_assignments_scope check (
  (capability in ('department_admin', 'calendar_editor') and level_code is null and course_id is null and offering_id is null)
  or (capability = 'level_coordinator' and level_code is not null and course_id is null and offering_id is null)
);
alter table public.staff_assignments drop column if exists may_publish;
