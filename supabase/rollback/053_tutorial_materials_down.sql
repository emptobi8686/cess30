-- Rollback 053 (tutorial materials).
--
-- Refuses to run while any uploaded video or PDF tutorial exists: dropping the columns would
-- lose where their files are. Withdraw and delete those tutorials (and their stored files)
-- first. The 'tutorial-files' bucket is left in place; delete it separately once it is empty.
do $$
begin
  if exists (select 1 from public.tutorials where content_type <> 'video_link') then
    raise exception 'Uploaded tutorial materials exist; remove them before rolling back 053.';
  end if;
end;
$$;

drop function if exists public.tutorial_authors(uuid[]);
drop trigger if exists tutorials_notify_author on public.tutorials;
drop function if exists public.tutorials_notify_author();
drop trigger if exists tutorials_upload_gate on public.tutorials;
drop function if exists public.tutorials_upload_gate();
drop trigger if exists tutorials_storage_guard on public.tutorials;
drop function if exists public.tutorials_storage_guard();

drop policy if exists "tutorial_files_insert" on storage.objects;
drop policy if exists "tutorial_files_select" on storage.objects;
drop policy if exists "tutorial_files_delete" on storage.objects;
drop function if exists public.can_read_tutorial_file(text);
drop function if exists public.can_write_tutorial_file(text);
drop function if exists public.tutorial_file_owner(text);

alter table public.tutorial_progress drop column if exists last_page;

drop index if exists public.tutorials_content_type_idx;
alter table public.tutorials drop constraint if exists tutorials_storage_path_owner;
alter table public.tutorials drop constraint if exists tutorials_upload_complete;
alter table public.tutorials drop constraint if exists tutorials_material_shape;
alter table public.tutorials drop constraint if exists tutorials_provider_ids;
alter table public.tutorials add constraint tutorials_provider_ids check (
  (provider = 'youtube' and provider_video_id ~ '^[A-Za-z0-9_-]{11}$')
  or (provider = 'vimeo' and provider_video_id ~ '^\d{6,12}$')
  or (provider = 'other_allowlisted' and provider_video_id is null)
);
alter table public.tutorials drop constraint if exists tutorials_source_type_check;
alter table public.tutorials add constraint tutorials_source_type_check
  check (source_type in ('youtube', 'ai_generated', 'external_platform', 'lecturer_recording', 'departmental'));
alter table public.tutorials alter column external_url set not null;
alter table public.tutorials alter column provider set not null;

alter table public.tutorials
  drop column if exists allow_download,
  drop column if exists upload_error,
  drop column if exists upload_status,
  drop column if exists page_count,
  drop column if exists file_size_bytes,
  drop column if exists file_mime,
  drop column if exists storage_path,
  drop column if exists storage_provider,
  drop column if exists material_kind,
  drop column if exists content_type;
