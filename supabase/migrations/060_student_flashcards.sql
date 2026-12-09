-- 060_student_flashcards
-- Why: students had no way to see flashcards. Flashcards are readable only by people who manage
-- the material (row-level security on ai_flashcards), so the new student flashcard screen needs
-- a narrow, read-only way in.
-- What changes: one read-only function, ai_study_cards(tutorial), which returns the published
-- (approved) flashcards made from the material's current file, and only to someone who can see
-- that material (the same check as practice questions). Drafts, rejected cards and cards from a
-- replaced file are never returned. No table, policy or row changes.
-- Rollback: supabase/rollback/060_student_flashcards_down.sql (drops the function).

create or replace function public.ai_study_cards(p_tutorial uuid)
returns table (id uuid, front text, back text, source_page integer)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select f.id, f.front, f.back, f.source_page
  from public.ai_flashcards f
  join public.tutorials t on t.id = f.tutorial_id
  where f.tutorial_id = p_tutorial
    and f.status = 'approved'
    and f.source_path = t.storage_path
    and public.can_view_tutorial(p_tutorial)
  order by f.source_page, f.created_at, f.id;
$$;

revoke all on function public.ai_study_cards(uuid) from public, anon;
grant execute on function public.ai_study_cards(uuid) to authenticated, service_role;
