-- Rollback 044. Restoring "one non-cancelled submission per quest" fails while a student
-- has a rejected attempt and a newer attempt for the same quest; cancel or remove the
-- older rejected rows first.
drop index if exists public.xp_ledger_one_award_per_quest;
drop index if exists public.quest_submissions_one_open_per_student;
create unique index if not exists quest_submissions_one_active_per_student
  on public.quest_submissions (quest_id, student_id)
  where status <> 'cancelled';
