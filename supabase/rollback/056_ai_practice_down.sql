-- Rollback for 056_ai_practice. Refuses while students have practice results, so their records are
-- never lost silently: export them first (ai_practice_attempts, ai_practice_answers).
do $$
begin
  if exists (select 1 from public.ai_practice_attempts) then
    raise exception 'Practice attempts exist; export them before rolling back 056.';
  end if;
end;
$$;

drop function if exists public.submit_ai_practice(uuid, jsonb);
drop function if exists public.get_ai_practice(uuid);
drop function if exists public.ai_practice_view(uuid);
drop function if exists public.start_ai_practice(uuid, integer);
drop function if exists public.ai_practice_count(uuid);
drop table if exists public.ai_practice_answers;
drop table if exists public.ai_practice_attempts;
