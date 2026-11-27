-- SUP-5: skip one task for its current cycle (a daily until the daily reset, a weekly until the weekly
-- reset, an endgame mode until its cycle ends). A skipped task leaves progress, "what's left" and
-- reminders until then and comes back on its own; nothing is ticked, so skipping is never "done".
-- Null = not skipped. Covered by the existing "Owner manages own tasks" policy and table grants.

alter table public.tasks add column skipped_until timestamptz;

comment on column public.tasks.skipped_until is
  'SUP-5: skipped until this moment (the end of the cycle it was skipped in); null = not skipped.';
