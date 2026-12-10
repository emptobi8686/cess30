-- Rollback for 062_quest_attachments.
--
-- Refuses while any quest still has an attachment, so no file is silently orphaned. To roll
-- back anyway: remove the attachments in the app (Edit quest -> Remove file) first.
-- The quest-files bucket is left in place (Supabase refuses to drop a bucket that holds
-- objects); delete it from the dashboard once it is empty if you no longer want it.

do $$
begin
  if exists (select 1 from public.quests where attachment_path is not null) then
    raise exception 'Some quests still have attached files. Remove them first.';
  end if;
end $$;

alter table public.quests drop constraint if exists quests_attachment_name_shape;
alter table public.quests drop constraint if exists quests_attachment_path_format;
alter table public.quests drop column if exists attachment_name;
alter table public.quests drop column if exists attachment_path;
