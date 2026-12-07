-- 054: tutorial image sets.
--
-- Tutors can upload up to 20 images (JPG, PNG or WebP) as one material, for example photos of
-- handwritten notes or board pages. Students page through them in reading order, like the PDF
-- reader.
--
--   * tutorials.content_type gains 'images'. The images themselves are rows in tutorial_images,
--     one per image, numbered 1, 2, 3... (position). tutorials.page_count holds how many there
--     are and upload_status becomes 'uploaded' once there is at least one; both are kept in step
--     by a trigger, so a set with no images can never be published.
--   * As with PDFs, only the server (service role), after reading back each stored file and
--     checking it really is an image, records it. Signed-in users cannot insert, change or
--     delete tutorial_images rows; they can only read the ones for materials they manage or can
--     see.
--   * Files go to Cloudflare R2 when it is set up, otherwise to the private tutorial-files bucket
--     (which now also accepts the three image types).
--   * The set cannot change while the material is published: withdraw it first, as with PDFs.
--
-- Existing rows are not changed. Every existing tutorial still satisfies the rewritten checks
-- (they only add the 'images' case).

-- 1. The new material type -------------------------------------------------------------------
alter table public.tutorials drop constraint if exists tutorials_content_type_check;
alter table public.tutorials add constraint tutorials_content_type_check
  check (content_type in ('video_link', 'video_file', 'pdf', 'images'));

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
  -- An image set keeps its files in tutorial_images, so the single-file columns stay empty.
  or (content_type = 'images' and external_url is null and provider is null and material_kind is not null
     and storage_provider is null and storage_path is null and file_mime is null and file_size_bytes is null
     and upload_status <> 'none')
);

alter table public.tutorials drop constraint if exists tutorials_upload_complete;
alter table public.tutorials add constraint tutorials_upload_complete check (
  upload_status <> 'uploaded'
  or (content_type = 'images' and page_count is not null)
  or (storage_provider is not null and storage_path is not null and file_mime is not null and file_size_bytes is not null)
);

comment on column public.tutorials.content_type is
  'video_link (YouTube/Vimeo), video_file (MP4 in R2), pdf (R2 or tutorial-files bucket) or images (rows in tutorial_images).';
comment on column public.tutorials.page_count is 'PDF: number of pages. Image set: number of images (kept by a trigger).';

-- 2. The images of a set ---------------------------------------------------------------------
create table if not exists public.tutorial_images (
  id uuid primary key default gen_random_uuid(),
  tutorial_id uuid not null references public.tutorials (id) on delete cascade,
  position smallint not null check (position between 1 and 20),
  storage_provider text not null check (storage_provider in ('supabase', 'r2')),
  storage_path text not null unique
    check (storage_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'),
  file_mime text not null check (file_mime in ('image/jpeg', 'image/png', 'image/webp')),
  file_size_bytes integer not null check (file_size_bytes between 1 and 10485760),
  width integer check (width between 1 and 20000),
  height integer check (height between 1 and 20000),
  created_at timestamptz not null default now(),
  constraint tutorial_images_path_owner check (split_part(storage_path, '/', 1) = tutorial_id::text),
  constraint tutorial_images_type_matches check (
    (file_mime = 'image/jpeg' and storage_path like '%.jpg')
    or (file_mime = 'image/png' and storage_path like '%.png')
    or (file_mime = 'image/webp' and storage_path like '%.webp')),
  -- Deferred, so renumbering after a move or a removal can swap positions in one statement.
  constraint tutorial_images_position_unique unique (tutorial_id, position) deferrable initially deferred
);

comment on table public.tutorial_images is
  'Images of an image-set tutorial, in reading order. Written only by the server after it has checked each stored file.';

alter table public.tutorial_images enable row level security;
revoke all on public.tutorial_images from public, anon, authenticated;
grant select on public.tutorial_images to authenticated;
grant all on public.tutorial_images to service_role;

drop policy if exists "tutorial_images_select" on public.tutorial_images;
create policy "tutorial_images_select" on public.tutorial_images for select to authenticated
  using (public.can_manage_tutorial(tutorial_id) or public.can_view_tutorial(tutorial_id));

-- Only image sets take images, and never while published (this applies to the server too).
create or replace function public.tutorial_images_guard()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_type text;
  v_status text;
begin
  select content_type, status into v_type, v_status
  from public.tutorials where id = coalesce(new.tutorial_id, old.tutorial_id);
  -- The tutorial itself is being deleted (cascade): nothing to protect.
  if not found then
    return coalesce(new, old);
  end if;
  if tg_op <> 'DELETE' and v_type <> 'images' then
    raise exception 'Only image sets take images.' using errcode = '23514';
  end if;
  if v_status = 'published' then
    raise exception 'Withdraw this material before changing its images.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (new.tutorial_id <> old.tutorial_id or new.storage_path <> old.storage_path
     or new.storage_provider <> old.storage_provider or new.file_mime <> old.file_mime
     or new.file_size_bytes <> old.file_size_bytes) then
    raise exception 'Only the order of an image can change.' using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$$;
revoke all on function public.tutorial_images_guard() from public, anon, authenticated;
drop trigger if exists tutorial_images_guard on public.tutorial_images;
create trigger tutorial_images_guard before insert or update or delete on public.tutorial_images
for each row execute function public.tutorial_images_guard();

-- Keep the image count and upload status of the set in step with its rows.
create or replace function public.tutorial_images_sync()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid := coalesce(new.tutorial_id, old.tutorial_id);
  v_count integer;
begin
  select count(*) into v_count from public.tutorial_images where tutorial_id = v_id;
  update public.tutorials
     set page_count = nullif(v_count, 0),
         upload_status = case when v_count > 0 then 'uploaded' else 'pending' end,
         upload_error = null
   where id = v_id and content_type = 'images';
  return null;
end;
$$;
revoke all on function public.tutorial_images_sync() from public, anon, authenticated;
drop trigger if exists tutorial_images_sync on public.tutorial_images;
create trigger tutorial_images_sync after insert or delete on public.tutorial_images
for each row execute function public.tutorial_images_sync();

-- Put a set's images in the given order (1, 2, 3...). The list must name every image of the set
-- exactly once. Server only: the app checks that the caller manages the tutorial first.
create or replace function public.tutorial_images_reorder(p_tutorial_id uuid, p_ids uuid[])
returns void
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if coalesce(array_length(p_ids, 1), 0) <> (select count(*) from public.tutorial_images where tutorial_id = p_tutorial_id)
     or coalesce(array_length(p_ids, 1), 0) <> (select count(distinct x) from unnest(p_ids) x)
     or exists (select 1 from unnest(p_ids) x
                where not exists (select 1 from public.tutorial_images i where i.id = x and i.tutorial_id = p_tutorial_id)) then
    raise exception 'The new order must list every image of this set once.' using errcode = '22023';
  end if;
  update public.tutorial_images i
     set position = array_position(p_ids, i.id)
   where i.tutorial_id = p_tutorial_id and i.position is distinct from array_position(p_ids, i.id);
end;
$$;
revoke all on function public.tutorial_images_reorder(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.tutorial_images_reorder(uuid, uuid[]) to service_role;

-- 3. Storage: the private bucket also takes images -------------------------------------------
update storage.buckets
   set allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
 where id = 'tutorial-files';

create or replace function public.tutorial_file_owner(p_name text)
returns uuid
language sql
immutable
set search_path = pg_catalog
as $$
  select case
    when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png|webp)$'
    then split_part(p_name, '/', 1)::uuid
  end;
$$;

-- Readers: the people who manage the tutorial, and anyone who can see the published tutorial,
-- but only for files it currently uses (its PDF, or one of its recorded images).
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
      or exists (
        select 1 from public.tutorial_images i
        where i.tutorial_id = public.tutorial_file_owner(p_name) and i.storage_path = p_name
          and public.can_view_tutorial(i.tutorial_id))
    );
$$;

-- Writers: the people who manage the tutorial, while it is not published, and only a file of
-- the tutorial's own type (a PDF into a PDF material, an image into an image set).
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
      where t.id = public.tutorial_file_owner(p_name) and t.status <> 'published'
        and ((t.content_type = 'pdf' and p_name like '%.pdf')
          or (t.content_type = 'images' and p_name ~ '\.(jpg|png|webp)$')));
$$;

-- Deleting a file that is not in use (an abandoned or replaced upload).
drop policy if exists "tutorial_files_delete" on storage.objects;
create policy "tutorial_files_delete" on storage.objects for delete to authenticated
  using (
    bucket_id = 'tutorial-files' and public.can_write_tutorial_file(name)
    and not exists (select 1 from public.tutorials t where t.storage_path = name)
    and not exists (select 1 from public.tutorial_images i where i.storage_path = name)
  );
