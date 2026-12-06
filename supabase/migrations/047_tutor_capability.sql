-- Migration 047: Tutors and trusted publishing (workstream W4).
--
-- Adds:
--   * the tutor capability, scoped to one level (granted by a department admin, expires with
--     the session, logged like every other assignment);
--   * a "may publish without review" flag on tutor assignments, changed only by a department
--     admin through set_tutor_publishing (logged);
--   * tutors may create tutorials for their level and manage their own; they never review;
--   * self_publish_tutorial: a trusted tutor publishes their own tutorial at once, recorded as
--     self-published. Never for AI-generated content (which stays disabled outright);
--   * edits by anyone who is not trusted for the tutorial's scope send an approved or
--     published tutorial back to review;
--   * tutorial_engagement (save and completion counts for one's own tutorials) and
--     popular_tutorials (shown only once at least 5 students completed something).
-- Rollback: supabase/rollback/047_tutor_capability_down.sql

-- 1. Capability ----------------------------------------------------------------------------
alter table public.staff_assignments add column if not exists may_publish boolean not null default false;

alter table public.staff_assignments drop constraint if exists staff_assignments_capability_check;
alter table public.staff_assignments add constraint staff_assignments_capability_check
  check (capability in ('department_admin', 'level_coordinator', 'calendar_editor', 'tutor'));
alter table public.staff_assignments drop constraint if exists staff_assignments_scope;
alter table public.staff_assignments add constraint staff_assignments_scope check (
  (capability in ('department_admin', 'calendar_editor') and level_code is null and course_id is null and offering_id is null)
  or (capability in ('level_coordinator', 'tutor') and level_code is not null and course_id is null and offering_id is null)
);
alter table public.staff_assignments drop constraint if exists staff_assignments_may_publish;
alter table public.staff_assignments add constraint staff_assignments_may_publish
  check (not may_publish or capability = 'tutor');

alter table public.staff_assignment_events drop constraint if exists staff_assignment_events_action_check;
alter table public.staff_assignment_events add constraint staff_assignment_events_action_check
  check (action in ('granted', 'approved', 'revoked', 'expired', 'publishing_changed'));

-- Level-scoped capabilities (level_coordinator, tutor) match their own capability only: a tutor
-- never passes a course-representative check.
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

  if p_cap not in ('level_coordinator', 'tutor') then return false; end if;

  if p_offering_id is not null then
    select level_code into v_level from public.course_offerings where id = p_offering_id;
  elsif p_course_id is not null and v_level is null then
    select level into v_level from public.courses where id = p_course_id;
  end if;
  if v_level is null then return false; end if;

  return exists (
    select 1 from public.staff_assignments
    where user_id = p_user and capability = p_cap and level_code = v_level
      and status = 'active' and revoked_at is null and expires_at > now()
  );
end;
$$;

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
  if p_cap not in ('department_admin', 'level_coordinator', 'calendar_editor', 'tutor') then
    raise exception 'That capability is not enabled yet.';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 8 then raise exception 'Give a reason of at least 8 characters.'; end if;
  if p_cap = 'level_coordinator' and (p_level is null or p_course is not null or p_offering is not null) then
    raise exception 'A course representative must be assigned to one level.';
  end if;
  if p_cap = 'tutor' and (p_level is null or p_course is not null or p_offering is not null) then
    raise exception 'A tutor must be assigned to one level.';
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

  if p_cap in ('level_coordinator', 'calendar_editor', 'tutor') then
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
      raise exception '%', case p_cap
        when 'calendar_editor' then 'That person is already a calendar editor.'
        when 'tutor' then 'That person is already a tutor for this level.'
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

-- Marks a tutor as trusted to publish without review (or withdraws it). Department admins only.
create or replace function public.set_tutor_publishing(p_assignment uuid, p_may_publish boolean, p_reason text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.staff_assignments%rowtype;
begin
  if not public.user_has_capability(v_uid, 'department_admin') then
    raise exception 'Department administrator access required.';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 8 then raise exception 'Give a reason of at least 8 characters.'; end if;
  select * into v_row from public.staff_assignments where id = p_assignment for update;
  if not found or v_row.capability <> 'tutor' or v_row.status <> 'active' or v_row.revoked_at is not null then
    raise exception 'That is not an active tutor assignment.';
  end if;
  if v_row.user_id = v_uid then raise exception 'You cannot change your own publishing rights.'; end if;
  update public.staff_assignments set may_publish = coalesce(p_may_publish, false) where id = p_assignment;
  insert into public.staff_assignment_events (assignment_id, action, actor, details)
  values (p_assignment, 'publishing_changed', v_uid,
          jsonb_build_object('may_publish', coalesce(p_may_publish, false), 'reason', trim(p_reason)));
end;
$$;

-- True when p_user is a tutor trusted to publish within this level/course/offering.
create or replace function public.tutor_may_publish(p_user uuid, p_level_code text, p_course_id uuid, p_offering_id uuid)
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
  if p_offering_id is not null then
    select level_code into v_level from public.course_offerings where id = p_offering_id;
  elsif p_course_id is not null and v_level is null then
    select level into v_level from public.courses where id = p_course_id;
  end if;
  if v_level is null then return false; end if;
  return exists (
    select 1 from public.staff_assignments
    where user_id = p_user and capability = 'tutor' and level_code = v_level and may_publish
      and status = 'active' and revoked_at is null and expires_at > now()
  );
end;
$$;

-- 2. Tutorials -----------------------------------------------------------------------------
alter table public.tutorials add column if not exists self_published boolean not null default false;

alter table public.tutorial_review_events drop constraint if exists tutorial_review_events_action_check;
alter table public.tutorial_review_events add constraint tutorial_review_events_action_check
  check (action in ('submitted', 'approved', 'changes_requested', 'rejected', 'reset_on_edit', 'auto_hidden', 'self_published'));

-- Audiences a person may give a tutorial: the shared rule (admins, course reps in scope), plus a
-- tutor's own level, course or offering. Used for tutorials only: tutors gain nothing on
-- announcements, quests or the library.
create or replace function public.tutorial_audience_allowed(p_kind text, p_level_code text, p_course_id uuid, p_offering_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.audience_row_allowed(p_kind, p_level_code, p_course_id, p_offering_id)
    or case p_kind
         when 'level' then public.has_capability('tutor', p_level_code)
         when 'course' then public.has_capability('tutor', null, p_course_id)
         when 'offering' then public.has_capability('tutor', null, null, p_offering_id)
         else false
       end;
$$;

-- Administrators; course reps whose scope covers every audience; tutors for their own
-- tutorials within their level.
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
  ) or (
    exists (
      select 1 from public.tutorials t
      where t.id = p_id and t.created_by = auth.uid()
        and public.has_capability('tutor', t.level_code, t.course_id, t.offering_id))
    and not exists (
      select 1 from public.tutorial_audiences a
      where a.tutorial_id = p_id and not public.tutorial_audience_allowed(a.audience_kind, a.level_code, a.course_id, a.offering_id))
  );
$$;

create or replace function public.tutorials_publication_gate()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  -- Set only by self_publish_tutorial; checked again here so it can never be borrowed.
  v_self boolean := coalesce(current_setting('blueprint.self_publish', true), '') = new.id::text
    and public.tutor_may_publish(auth.uid(), new.level_code, new.course_id, new.offering_id);
  v_content_changed boolean;
  v_trusted boolean;
begin
  if tg_op = 'UPDATE' then
    v_content_changed := new.title is distinct from old.title or new.description is distinct from old.description
      or new.topic is distinct from old.topic or new.learning_objectives is distinct from old.learning_objectives
      or new.external_url is distinct from old.external_url or new.provider_video_id is distinct from old.provider_video_id
      or new.level_code is distinct from old.level_code or new.course_id is distinct from old.course_id
      or new.offering_id is distinct from old.offering_id;

    -- Re-review on change: editing a published AI tutorial unpublishes it.
    if old.status = 'published' and new.is_ai_generated and v_content_changed then
      new.status := 'in_review';
      new.review_status := 'pending';
      new.academic_reviewer_id := null;
      new.reviewed_at := null;
      new.self_published := false;
      insert into public.tutorial_review_events (tutorial_id, action, actor, notes)
      values (new.id, 'reset_on_edit', v_uid, 'Edited after publication; needs a new review.');
      return new;
    end if;

    -- An approved or published tutorial edited by someone not trusted for its scope goes back
    -- to review, so unreviewed content never reaches students.
    if v_content_changed and v_uid is not null and (old.status = 'published' or old.review_status = 'approved') then
      v_trusted := public.user_has_capability(v_uid, 'department_admin')
        or ((new.level_code is not null or new.course_id is not null or new.offering_id is not null)
            and (public.user_has_capability(v_uid, 'level_coordinator', new.level_code, new.course_id, new.offering_id)
                 or public.tutor_may_publish(v_uid, new.level_code, new.course_id, new.offering_id)));
      if not v_trusted then
        new.status := case when old.status = 'published' then 'in_review' else new.status end;
        new.review_status := 'pending';
        new.academic_reviewer_id := null;
        new.reviewed_at := null;
        new.self_published := false;
        insert into public.tutorial_review_events (tutorial_id, action, actor, notes)
        values (new.id, 'reset_on_edit', v_uid, 'Edited after approval; needs a new review.');
        return new;
      end if;
    end if;
  end if;

  if new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published') then
    if new.is_ai_generated and v_self then
      raise exception 'AI-generated tutorials always need an independent review.';
    end if;
    if new.review_status <> 'approved' and not v_self then
      raise exception 'This tutorial must be reviewed and approved before publishing.';
    end if;
    if not exists (select 1 from public.tutorial_audiences where tutorial_id = new.id) then
      raise exception 'Choose who should see this tutorial before publishing it.';
    end if;
    if new.is_ai_generated and not public.tutorial_reviewer_allowed(new.academic_reviewer_id, new) then
      raise exception 'AI-generated tutorials need an approval from a different, authorised reviewer.';
    end if;
    new.self_published := v_self;
    new.published_by := coalesce(new.published_by, v_uid);
    new.published_at := coalesce(new.published_at, now());
  end if;
  if new.status = 'removed' and (tg_op = 'INSERT' or old.status is distinct from 'removed') then
    new.removed_at := coalesce(new.removed_at, now());
  end if;
  return new;
end;
$$;

-- A trusted tutor publishes their own tutorial without review. Recorded as self-published.
create or replace function public.self_publish_tutorial(p_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_t public.tutorials%rowtype;
begin
  if v_uid is null then raise exception 'Authenticated session required.'; end if;
  select * into v_t from public.tutorials where id = p_id for update;
  if not found then raise exception 'Tutorial not found.'; end if;
  if v_t.created_by <> v_uid then raise exception 'Only the author can publish without review.'; end if;
  if v_t.is_ai_generated or v_t.source_type = 'ai_generated' then
    raise exception 'AI-generated tutorials always need an independent review.';
  end if;
  if v_t.status not in ('draft', 'in_review') then raise exception 'Only drafts and tutorials in review can be published.'; end if;
  if not public.tutor_may_publish(v_uid, v_t.level_code, v_t.course_id, v_t.offering_id) then
    raise exception 'You are not trusted to publish without review for this level.';
  end if;
  if not exists (select 1 from public.tutorial_audiences where tutorial_id = p_id) then
    raise exception 'Choose who should see this tutorial before publishing it.';
  end if;
  if exists (
    select 1 from public.tutorial_audiences a
    where a.tutorial_id = p_id
      and not (a.audience_kind in ('level', 'course', 'offering')
               and public.has_capability('tutor', a.level_code, a.course_id, a.offering_id))
  ) then
    raise exception 'You can only publish to your own level.';
  end if;

  perform set_config('blueprint.self_publish', p_id::text, true);
  update public.tutorials set status = 'published' where id = p_id;
  perform set_config('blueprint.self_publish', '', true);
  insert into public.tutorial_review_events (tutorial_id, action, actor, notes)
  values (p_id, 'self_published', v_uid, 'Published without review by a trusted tutor.');
end;
$$;

-- Tutors and course reps may create tutorials within their scope.
drop policy if exists "tutorials_insert" on public.tutorials;
create policy "tutorials_insert" on public.tutorials for insert to authenticated
  with check (
    created_by = auth.uid() and status in ('draft', 'in_review')
    and (public.holds_capability('level_coordinator') or public.has_capability('tutor', level_code, course_id, offering_id))
  );
-- After an update the row must still be within the editor's scope (a tutor cannot move a
-- tutorial to another level).
drop policy if exists "tutorials_update" on public.tutorials;
create policy "tutorials_update" on public.tutorials for update to authenticated
  using (public.can_manage_tutorial(id))
  with check (
    public.can_manage_tutorial(id)
    and (public.holds_capability('level_coordinator') or public.has_capability('tutor', level_code, course_id, offering_id))
  );

-- replace_audiences: tutorials use tutorial_audience_allowed; the others are unchanged.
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
    if p_table = 'tutorial_audiences' then
      if not public.tutorial_audience_allowed(v_row->>'audience_kind', v_row->>'level_code', (v_row->>'course_id')::uuid, (v_row->>'offering_id')::uuid) then
        raise exception 'You cannot target that audience.';
      end if;
    elsif not public.audience_row_allowed(v_row->>'audience_kind', v_row->>'level_code', (v_row->>'course_id')::uuid, (v_row->>'offering_id')::uuid) then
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

-- 3. Counts ----------------------------------------------------------------------------------
-- Saves and completions for tutorials the caller manages. Counts only: never who.
create or replace function public.tutorial_engagement(p_ids uuid[])
returns table (tutorial_id uuid, saves integer, completions integer)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select t.id,
         (select count(*)::int from public.tutorial_saves s where s.tutorial_id = t.id),
         (select count(*)::int from public.tutorial_progress p where p.tutorial_id = t.id and p.status = 'completed')
  from public.tutorials t
  where t.id = any(coalesce(p_ids, '{}')) and public.can_manage_tutorial(t.id)
  limit 200;
$$;

-- Most completed tutorials in the last p_days that the caller may see. Returns nothing until
-- at least 5 different students have completed something in that window, so a "popular" list
-- is never built from one or two people.
create or replace function public.popular_tutorials(p_days integer default 30, p_limit integer default 6)
returns table (tutorial_id uuid, completions integer)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  with recent as (
    select p.tutorial_id, p.user_id
    from public.tutorial_progress p
    where p.status = 'completed'
      and p.completed_at > now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 90))
  )
  select r.tutorial_id, count(*)::int
  from recent r
  where (select count(distinct user_id) from recent) >= 5
    and public.can_view_tutorial(r.tutorial_id)
  group by r.tutorial_id
  order by count(*) desc, r.tutorial_id
  limit least(greatest(coalesce(p_limit, 6), 1), 12);
$$;

-- 4. Function privileges -------------------------------------------------------------------
revoke all on function
  public.set_tutor_publishing(uuid, boolean, text), public.tutor_may_publish(uuid, text, uuid, uuid),
  public.tutorial_audience_allowed(text, text, uuid, uuid), public.self_publish_tutorial(uuid),
  public.tutorial_engagement(uuid[]), public.popular_tutorials(integer, integer)
from public, anon;
grant execute on function
  public.set_tutor_publishing(uuid, boolean, text), public.tutorial_audience_allowed(text, text, uuid, uuid),
  public.self_publish_tutorial(uuid), public.tutorial_engagement(uuid[]), public.popular_tutorials(integer, integer)
to authenticated, service_role;
revoke all on function public.tutor_may_publish(uuid, text, uuid, uuid) from authenticated;
grant execute on function public.tutor_may_publish(uuid, text, uuid, uuid) to service_role;
revoke all on function public.tutorials_publication_gate() from public, anon, authenticated;
