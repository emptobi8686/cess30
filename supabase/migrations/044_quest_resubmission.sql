-- Migration 044: a rejected quest submission can be resubmitted (transformation W2).
--
--   * At most one pending or approved submission per student per quest. Rejected and
--     cancelled attempts stay as history and no longer block a new attempt, so a student
--     can correct their evidence while the quest is open (quest_is_open still applies).
--   * XP is awarded once per student per quest: approval needs a pending row, and an
--     approved row blocks any new attempt. The ledger also refuses a second quest award.

drop index if exists public.quest_submissions_one_active_per_student;
create unique index if not exists quest_submissions_one_open_per_student
  on public.quest_submissions (quest_id, student_id)
  where status in ('pending', 'approved');

create unique index if not exists xp_ledger_one_award_per_quest
  on public.xp_ledger (user_id, quest_id)
  where quest_id is not null;

comment on index public.quest_submissions_one_open_per_student is
  'One pending or approved submission per student per quest; rejected and cancelled attempts are history.';
comment on index public.xp_ledger_one_award_per_quest is
  'A student earns a quest''s XP once, however many attempts they make.';
