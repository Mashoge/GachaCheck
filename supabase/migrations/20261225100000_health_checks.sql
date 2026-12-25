-- G2-7: knowing when something breaks before I notice it myself.
-- The event collector reports every run here (through the ingest function, with its secret), and the
-- reminder job reads it to send a Discord alert when a collector stops, keeps failing or keeps finding
-- nothing. Nobody reads or writes this table from the app.

create table public.collector_runs (
  id     bigint generated always as identity primary key,
  source text not null check (source ~ '^[a-z0-9_-]{1,30}$'),           -- the collector's game: wuwa, nte
  ok     boolean not null,
  found  integer check (found is null or found >= 0),                    -- events in the patch notes; null = nothing current to read
  note   text check (note is null or char_length(note) <= 300),          -- what went wrong, in the collector's words
  at     timestamptz not null default now()
);
create index collector_runs_source_at_idx on public.collector_runs (source, at desc);
alter table public.collector_runs enable row level security; -- no policies: the server functions only
comment on table public.collector_runs is 'G2-7: one row per event-collector run, kept 90 days, for the failure alerts.';

-- The alerts are deduplicated in notify_log like any reminder
alter table public.notify_log drop constraint notify_log_kind_check;
alter table public.notify_log add constraint notify_log_kind_check check (kind in ('stamina', 'nudge', 'event', 'reset', 'timer', 'health'));
