-- Migration 053: Tutorial materials (uploaded videos and PDFs).
--
-- Until now a tutorial was always a link to a YouTube or Vimeo video. This adds two kinds of
-- uploaded material, kept in the same table so feeds, audiences, saves, progress, reports and
-- notifications keep working unchanged:
--   * video_file: an MP4 a tutor uploads to Cloudflare R2;
--   * pdf: lecture notes, past questions and other PDFs. Stored in Cloudflare R2 when it is set
--     up (downloads from R2 are free, so student reading does not use the Supabase plan's
--     bandwidth), otherwise in the private 'tutorial-files' bucket. storage_provider records
--     which, so both can coexist.
--
-- Safety rules enforced here, not only in the app:
--   * Only the server (service role), after checking the uploaded object, can record where a
--     file is stored and mark the upload finished. A signed-in user cannot point a tutorial
--     at a file, or claim an upload succeeded.
--   * Upload status is separate from publication: a finished upload is not visible to anyone
--     until the tutorial is published, and an uploaded material cannot be published until its
--     upload is finished.
--   * A published material's file cannot be swapped; withdraw it first.
--   * Students read files through short-lived signed URLs. For the Supabase bucket the storage
--     policy only grants them for the current file of a tutorial they can already see; for R2
--     the server signs only after loading the tutorial through RLS.
--   * Tutors hear when someone else takes their tutorial down or reviews it.
-- Production held no tutorials when this was written.

-- 1. New columns -----------------------------------------------------------------------------
alter table public.tutorials
  add column if not exists content_type text not null default 'video_link'
    check (content_type in ('video_link', 'video_file', 'pdf')),
  add column if not exists material_kind text
    check (material_kind in ('lecture_notes', 'past_questions', 'reference', 'practice', 'other')),
  add column if not exists storage_provider text check (storage_provider in ('supabase', 'r2')),
  add column if not exists storage_path text
    check (storage_path is null or storage_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|mp4)$'),
  add column if not exists file_mime text check (file_mime in ('application/pdf', 'video/mp4')),
  add column if not exists file_size_bytes bigint check (file_size_bytes > 0),
  add column if not exists page_count integer check (page_count between 1 and 5000),
  add column if not exists upload_status text not null default 'none'
    check (upload_status in ('none', 'pending', 'uploaded', 'failed')),
  add column if not exists upload_error text check (upload_error is null or length(upload_error) <= 300),
  add column if not exists allow_download boolean not null default true;

comment on column public.tutorials.content_type is 'video_link (YouTube/Vimeo), video_file (MP4 in R2) or pdf (tutorial-files bucket).';
comment on column public.tutorials.upload_status is
  'none for links; pending, uploaded or failed for files. Set only by the server. Independent of status (publication).';
comment on column public.tutorials.storage_path is '<tutorial id>/<object id>.<pdf|mp4>, set only by the server after checking the object.';

-- Links keep their URL and provider; uploads have neither.
alter table public.tutorials alter column external_url drop not null;
alter table public.tutorials alter column provider drop not null;

alter table public.tutorials drop constraint if exists tutorials_source_type_check;
alter table public.tutorials add constraint tutorials_source_type_check
  check (source_type in ('youtube', 'ai_generated', 'external_platform', 'lecturer_recording', 'departmental', 'tutor_upload'));

alter table public.tutorials drop constraint if exists tutorials_provider_ids;
alter table public.tutorials add constraint tutorials_provider_ids check (
  provider is null
  or (provider = 'youtube' and provider_video_id ~ '^[A-Za-z0-9_-]{11}$')
  or (provider = 'vimeo' and provider_video_id ~ '^\d{6,12}$')
  or (provider = 'other_allowlisted' and provider_video_id is null)
);

alter table public.tutorials drop constraint if exists tutorials_material_shape;
alter table public.tutorials add constraint tutorials_material_shape check (
  (content_type = 'video_link' and external_url is not null and provider is not null
     and material_kind is null and storage_path is null and upload_status = 'none')
  or (content_type = 'video_file' and external_url is null and provider is null and material_kind is null
     and coalesce(storage_provider, 'r2') = 'r2' and coalesce(file_mime, 'video/mp4') = 'video/mp4'
     and coalesce(storage_path, '.mp4') like '%.mp4' and upload_status <> 'none')
  or (content_type = 'pdf' and external_url is null and provider is null and material_kind is not null
     and coalesce(storage_provider, 'supabase') in ('supabase', 'r2') and coalesce(file_mime, 'application/pdf') = 'application/pdf'
     and coalesce(storage_path, '.pdf') like '%.pdf' and upload_status <> 'none')
);

alter table public.tutorials drop constraint if exists tutorials_upload_complete;
alter table public.tutorials add constraint tutorials_upload_complete check (
  upload_status <> 'uploaded'
  or (storage_provider is not null and storage_path is not null and file_mime is not null and file_size_bytes is not null)
);

alter table public.tutorials drop constraint if exists tutorials_storage_path_owner;
alter table public.tutorials add constraint tutorials_storage_path_owner
  check (storage_path is null or split_part(storage_path, '/', 1) = id::text);

create index if not exists tutorials_content_type_idx on public.tutorials (content_type, status, published_at desc);

-- Users may set the type and kind of a material, and whether it can be downloaded. The storage
-- and upload columns are deliberately not granted: only the server writes them (see section 2).
grant insert (content_type, material_kind, allow_download) on public.tutorials to authenticated;
grant update (material_kind, allow_download) on public.tutorials to authenticated;

-- PDF reading position.
alter table public.tutorial_progress add column if not exists last_page integer check (last_page between 1 and 5000);

-- 2. Storage columns are written by the server only ------------------------------------------
-- Runs for signed-in and anonymous callers. The service role (the server, after it has checked
-- the object) and database owners are not restricted.
create or replace function public.tutorials_storage_guard()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    if tg_op = 'UPDATE' and old.status = 'published' and new.status = 'published'
       and new.storage_path is distinct from old.storage_path then
      raise exception 'Withdraw this material before replacing its file.' using errcode = '42501';
    end if;
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.storage_provider := null;
    new.storage_path := null;
    new.file_mime := null;
    new.file_size_bytes := null;
    new.page_count := null;
    new.upload_error := null;
    new.upload_status := case when new.content_type = 'video_link' then 'none' else 'pending' end;
    return new;
  end if;

  if new.content_type is distinct from old.content_type then
    raise exception 'The type of a material cannot change. Create a new one instead.' using errcode = '42501';
  end if;
  if new.storage_provider is distinct from old.storage_provider or new.storage_path is distinct from old.storage_path
     or new.file_mime is distinct from old.file_mime or new.file_size_bytes is distinct from old.file_size_bytes
     or new.page_count is distinct from old.page_count or new.upload_status is distinct from old.upload_status
     or new.upload_error is distinct from old.upload_error then
    raise exception 'Files are recorded by BLUEPRINT after upload.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.tutorials_storage_guard() from public, anon, authenticated;
drop trigger if exists tutorials_storage_guard on public.tutorials;
create trigger tutorials_storage_guard before insert or update on public.tutorials
for each row execute function public.tutorials_storage_guard();

-- 3. An uploaded material is published only once its file is in place -----------------------
create or replace function public.tutorials_upload_gate()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.status = 'published' and new.content_type <> 'video_link' and new.upload_status <> 'uploaded' then
    raise exception 'Finish uploading the file before publishing.' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.tutorials_upload_gate() from public, anon, authenticated;
drop trigger if exists tutorials_upload_gate on public.tutorials;
create trigger tutorials_upload_gate before insert or update on public.tutorials
for each row execute function public.tutorials_upload_gate();

-- 4. Private bucket for PDFs ------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tutorial-files', 'tutorial-files', false, 52428800, array['application/pdf'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- The tutorial a storage object belongs to, from its name; null for anything malformed.
create or replace function public.tutorial_file_owner(p_name text)
returns uuid
language sql
immutable
set search_path = pg_catalog
as $$
  select case
    when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$'
    then split_part(p_name, '/', 1)::uuid
  end;
$$;

-- Readers: the people who manage the tutorial, and anyone who can see the published tutorial,
-- but only for the file it currently points at.
create or replace function public.can_read_tutorial_file(p_name text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.tutorial_file_owner(p_name) is not null
    and (
      public.can_manage_tutorial(public.tutorial_file_owner(p_name))
      or exists (
        select 1 from public.tutorials t
        where t.id = public.tutorial_file_owner(p_name) and t.storage_path = p_name
          and public.can_view_tutorial(t.id))
    );
$$;

-- Writers: the people who manage the tutorial, while it is not published.
create or replace function public.can_write_tutorial_file(p_name text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.tutorial_file_owner(p_name) is not null
    and public.can_manage_tutorial(public.tutorial_file_owner(p_name))
    and exists (
      select 1 from public.tutorials t
      where t.id = public.tutorial_file_owner(p_name) and t.content_type = 'pdf' and t.status <> 'published');
$$;

revoke all on function public.can_read_tutorial_file(text), public.can_write_tutorial_file(text) from public, anon;
grant execute on function public.can_read_tutorial_file(text), public.can_write_tutorial_file(text) to authenticated, service_role;
grant execute on function public.tutorial_file_owner(text) to authenticated, service_role;

drop policy if exists "tutorial_files_insert" on storage.objects;
create policy "tutorial_files_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'tutorial-files' and public.can_write_tutorial_file(name));
drop policy if exists "tutorial_files_select" on storage.objects;
create policy "tutorial_files_select" on storage.objects for select to authenticated
  using (bucket_id = 'tutorial-files' and public.can_read_tutorial_file(name));
-- Deleting a file that is not the current one (an abandoned or replaced upload).
drop policy if exists "tutorial_files_delete" on storage.objects;
create policy "tutorial_files_delete" on storage.objects for delete to authenticated
  using (
    bucket_id = 'tutorial-files' and public.can_write_tutorial_file(name)
    and not exists (select 1 from public.tutorials t where t.storage_path = name)
  );

-- 5. Tell tutors when someone else reviews or takes down their tutorial ----------------------
create or replace function public.tutorials_notify_author()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
  v_title text;
  v_message text;
  v_kind text;
  v_push boolean;
begin
  if v_actor is not null and v_actor = new.created_by then
    return new;
  end if;

  if new.status = 'removed' and old.status is distinct from 'removed' then
    v_kind := 'removed';
    v_title := 'Your tutorial was taken down';
    v_message := '"' || new.title || '" is no longer visible to students.'
      || coalesce(' Reason: ' || new.removal_reason, '');
  elsif new.review_status is distinct from old.review_status and new.review_status in ('approved', 'changes_requested', 'rejected') then
    v_kind := new.review_status;
    v_title := case new.review_status
      when 'approved' then 'Your tutorial was approved'
      when 'changes_requested' then 'Changes requested on your tutorial'
      else 'Your tutorial was not approved' end;
    v_message := '"' || new.title || '"' || coalesce('. Reviewer: ' || new.review_notes, '.');
  elsif new.status = 'in_review' and old.status = 'published' and new.review_status = 'pending' then
    v_kind := 'hidden';
    v_title := 'Your tutorial is back in review';
    v_message := '"' || new.title || '" was hidden from students until it is reviewed again.';
  else
    return new;
  end if;

  select coalesce(np.push_enabled, false) into v_push
  from (select 1) one left join public.notification_preferences np on np.user_id = new.created_by;

  insert into public.notifications (
    user_id, title, message, notification_type, source_type, source_id, action_url,
    dedupe_key, push_requested, push_status, push_expires_at)
  values (
    new.created_by, left(v_title, 160), left(v_message, 500), 'tutorial', 'tutorial', new.id,
    '/admin/tutorials/' || new.id,
    'tutorial_author:' || new.id || ':' || v_kind || ':' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
    coalesce(v_push, false),
    case when coalesce(v_push, false) then 'pending' else 'not_requested' end,
    case when coalesce(v_push, false) then now() + interval '1 day' end)
  on conflict (dedupe_key) do nothing;
  return new;
end;
$$;
revoke all on function public.tutorials_notify_author() from public, anon, authenticated;
drop trigger if exists tutorials_notify_author on public.tutorials;
create trigger tutorials_notify_author after update on public.tutorials
for each row execute function public.tutorials_notify_author();

-- 6. Tutor names on uploaded materials ---------------------------------------------------------
-- Students cannot read other people's profiles. This returns only the full name of the tutor
-- who uploaded a material, and only for materials the caller can already see. Video links keep
-- their own creator_name field and are not covered.
create or replace function public.tutorial_authors(p_ids uuid[])
returns table (tutorial_id uuid, author_name text)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select t.id, p.full_name
  from public.tutorials t
  join public.profiles p on p.id = t.created_by
  where t.id = any ((coalesce(p_ids, '{}'::uuid[]))[1:100])
    and t.source_type = 'tutor_upload'
    and (public.can_view_tutorial(t.id) or public.can_manage_tutorial(t.id));
$$;
revoke all on function public.tutorial_authors(uuid[]) from public, anon;
grant execute on function public.tutorial_authors(uuid[]) to authenticated;
