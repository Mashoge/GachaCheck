-- Genshin 7.2: the Archon Quest bonus window for Chapter VII Acts V and VI.
-- The quests stay forever, but finishing them before 2026/12/15 14:59 server time pays extra Primogems.
-- The collector doesn't read this from the events notice, so it is added by hand. locked_at keeps the
-- collector from ever overwriting it. It then shows on Events, and in Coming up once it's within a day.
-- Source: https://genshin.hoyoverse.com/m/en/news/detail/167187
insert into public.catalog_events
  (game, version, kind, name, name_key, starts_local, ends_local, time_basis, start_rule, official_url, status, review_note, locked_at)
values
  ('genshin', '7.2', 'event', 'Archon Quest bonus: Acts V & VI',
   public.catalog_name_key('Archon Quest bonus: Acts V & VI'),
   null, '2026-12-15 14:59:00', 'server_local', 'after_update',
   'https://genshin.hoyoverse.com/m/en/news/detail/167187', 'confirmed',
   'Added by hand: Chapter VII Acts V-VI completion bonus', now())
on conflict do nothing;
