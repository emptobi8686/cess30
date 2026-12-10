-- Migration 062: the person who makes a quest can attach one picture or PDF to it
-- (a diagram, a worksheet, a photo of the site). Students who can see the quest see it on
-- the quest card.
--
-- The file lives in a new private bucket, quest-files, at "<uploader id>/<random id>.<ext>".
-- Nobody reads or writes the bucket directly: the app makes a one-time upload link on the
-- server after checking the caller can manage quests, and opens files through a short-lived
-- signed link after checking (with the caller's own row-level security) that they can see
-- the quest. So this migration adds no storage policies for signed-in users.
--
-- Existing quests are unchanged: both new columns start empty.

alter table public.quests add column if not exists attachment_path text;
alter table public.quests add column if not exists attachment_name text;

alter table public.quests drop constraint if exists quests_attachment_path_format;
alter table public.quests add constraint quests_attachment_path_format
  check (attachment_path is null
         or attachment_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$');

alter table public.quests drop constraint if exists quests_attachment_name_shape;
alter table public.quests add constraint quests_attachment_name_shape
  check ((attachment_path is null and attachment_name is null)
         or (attachment_path is not null and attachment_name is not null
             and length(attachment_name) between 1 and 120));

comment on column public.quests.attachment_path is
  'Picture or PDF attached by the quest maker, in the private quest-files bucket (<uploader id>/<id>.<ext>). 062.';
comment on column public.quests.attachment_name is
  'The attached file''s original name, shown to students. 062.';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('quest-files', 'quest-files', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
