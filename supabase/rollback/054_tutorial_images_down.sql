-- Rollback 054 (tutorial image sets).
--
-- Refuses to run while any image-set tutorial exists: dropping tutorial_images would lose where
-- their files are. Withdraw and delete those tutorials (and their stored images) first.
do $$
begin
  if exists (select 1 from public.tutorials where content_type = 'images') then
    raise exception 'Image-set tutorials exist; remove them before rolling back 054.';
  end if;
end;
$$;

-- Storage back to PDFs only (053).
drop policy if exists "tutorial_files_delete" on storage.objects;
create policy "tutorial_files_delete" on storage.objects for delete to authenticated
  using (
    bucket_id = 'tutorial-files' and public.can_write_tutorial_file(name)
    and not exists (select 1 from public.tutorials t where t.storage_path = name)
  );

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

update storage.buckets set allowed_mime_types = array['application/pdf'] where id = 'tutorial-files';

drop function if exists public.tutorial_images_reorder(uuid, uuid[]);
drop trigger if exists tutorial_images_sync on public.tutorial_images;
drop function if exists public.tutorial_images_sync();
drop trigger if exists tutorial_images_guard on public.tutorial_images;
drop function if exists public.tutorial_images_guard();
drop table if exists public.tutorial_images;

alter table public.tutorials drop constraint if exists tutorials_upload_complete;
alter table public.tutorials add constraint tutorials_upload_complete check (
  upload_status <> 'uploaded'
  or (storage_provider is not null and storage_path is not null and file_mime is not null and file_size_bytes is not null)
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

alter table public.tutorials drop constraint if exists tutorials_content_type_check;
alter table public.tutorials add constraint tutorials_content_type_check
  check (content_type in ('video_link', 'video_file', 'pdf'));

comment on column public.tutorials.content_type is 'video_link (YouTube/Vimeo), video_file (MP4 in R2) or pdf (tutorial-files bucket).';
comment on column public.tutorials.page_count is null;
