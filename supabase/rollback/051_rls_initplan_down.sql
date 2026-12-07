-- Rollback 051 (RLS init plans). Nothing to undo: 051 only rewrote auth.uid() as
-- (select auth.uid()) inside existing policies, which enforces exactly the same rules.
-- Rolling back 050 or earlier migrations restores their own policy text where they define one.
select 1;
