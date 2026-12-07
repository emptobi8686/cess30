-- Migration 052: Retire the Library (W8).
--
-- The Library was replaced by Tutorials; its pages already redirect (src/config/redirects.ts).
-- Production held one draft resource and one audience row, no files, bookmarks, reports or
-- access-log rows, and the private 'library' bucket held no objects. Those rows are archived in
-- docs/archive/library-export.json before this runs.
--
-- Drops the six Library tables and their functions, and removes the Library branch from
-- replace_audiences. The 'library' storage bucket is not touched here: it was deleted
-- separately through the storage guard on 2026-12-07, with the owner's approval. The 'library_manager' capability name is left in place.
-- Rollback: supabase/rollback/052_retire_library_down.sql.

-- 1. replace_audiences without the Library branch (from 047_tutor_capability.sql).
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
  if p_table not in ('announcement_audiences', 'quest_audiences', 'tutorial_audiences') then
    raise exception 'Unknown audience table.';
  end if;
  if jsonb_typeof(v_rows) <> 'array' or jsonb_array_length(v_rows) > 20 then
    raise exception 'Give at most 20 audiences.';
  end if;
  if (p_table = 'announcement_audiences' and not public.can_manage_announcement(p_owner))
     or (p_table = 'quest_audiences' and not public.can_manage_quest(p_owner))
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

-- 2. search_library returns rows of library_resources, so it goes before the tables.
drop function if exists public.search_library(text, uuid, text, text, uuid, integer, integer);

-- 3. The tables (policies, triggers and indexes go with them). Listed together so the
-- resources <-> files foreign keys need no CASCADE; anything else depending on them fails loudly.
drop table if exists
  public.library_access_log,
  public.library_reports,
  public.library_bookmarks,
  public.library_resource_audiences,
  public.library_files,
  public.library_resources;

-- 4. Functions only the Library used (their policies and trigger went with the tables).
drop function if exists public.managed_library_resource_ids();
drop function if exists public.can_manage_library_resource(uuid);
drop function if exists public.can_view_library_resource(uuid);
drop function if exists public.library_resource_rules();
drop function if exists public.library_tags_text(text[]);
