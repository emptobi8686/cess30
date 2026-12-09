-- Rollback for 060_student_flashcards: students lose the flashcard screen's data again.
drop function if exists public.ai_study_cards(uuid);
