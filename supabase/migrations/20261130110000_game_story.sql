-- STO-1: where you are in each game's story, and how much of it you've explored.
-- One row per game, made the first time you answer the Story panel's invite.
--   status:      'on' tracks it; 'off' means "Not for this game" (the panel stays hidden).
--   step_key:    the story step you're on now (the app's story list in src/data/story.ts);
--                null = not started on the listed chapter yet.
--   exploration: what you typed in per region or index entry, e.g.
--                {"Snezhnaya": {"v": 12}, "Anomalies": {"v": 77, "of": 91}}. None of the games share these
--                numbers, so they are always what you entered.
-- Purely additive: nothing existing changes.
create table public.game_story (
  game_id     uuid primary key references public.games (id) on delete cascade,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  status      text not null default 'on' check (status in ('on', 'off')),
  step_key    text check (char_length(step_key) between 1 and 60),
  exploration jsonb not null default '{}'::jsonb
    check (jsonb_typeof(exploration) = 'object' and pg_column_size(exploration) <= 4000),
  updated_at  timestamptz not null default now()
);
create index game_story_user_id_idx on public.game_story (user_id);

comment on table public.game_story is 'STO-1: your place in a game''s story and your exploration numbers.';

alter table public.game_story enable row level security;

-- Yours only, and only for a game that is yours
create policy "Owner manages own story" on public.game_story
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.games g where g.id = game_id and g.user_id = (select auth.uid()))
  );

revoke all on public.game_story from public, anon;
grant select, insert, update, delete on public.game_story to authenticated;
grant select, insert, update, delete on public.game_story to service_role;
