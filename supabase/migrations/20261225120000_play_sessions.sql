-- G2-12, part 2: "What did you do?" after a session. GachaCheck notices a session from my ticks and stamina
-- spends; when it's over, Today asks once what I did in it (a few chips). Answering "Not now" saves the
-- session with no activities, so it isn't asked again. The answers feed the routine panel.

create function public.short_labels(labels text[]) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(bool_and(char_length(x) between 1 and 30), true) from unnest(labels) as x
$$;

create table public.play_sessions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid(),
  game_id     uuid not null,
  started_at  timestamptz not null,
  ended_at    timestamptz not null,
  activities  text[] not null default '{}'
    check (coalesce(array_length(activities, 1), 0) <= 8 and public.short_labels(activities)),
  created_at  timestamptz not null default now(),
  check (ended_at >= started_at and ended_at - started_at <= interval '1 day'),
  unique (game_id, started_at),
  -- The same owner as the game (G2-6's rule for every child row)
  foreign key (game_id, user_id) references public.games (id, user_id) on delete cascade
);
create index play_sessions_user_started_idx on public.play_sessions (user_id, started_at desc);
comment on table public.play_sessions is 'G2-12: what I did in a play session, asked once after it on Today.';

alter table public.play_sessions enable row level security;

create policy "Owner manages own play sessions" on public.play_sessions
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.play_sessions from public, anon;
grant select, insert, update, delete on public.play_sessions to authenticated;
grant select, insert, update, delete on public.play_sessions to service_role;

-- Kept a year, which is plenty for "what I usually do"
create function public.trim_play_sessions() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.play_sessions where user_id = new.user_id and started_at < now() - interval '365 days';
  return null;
end;
$$;
create trigger play_sessions_trim after insert on public.play_sessions
  for each row execute function public.trim_play_sessions();
revoke all on function public.trim_play_sessions() from public, anon, authenticated;
