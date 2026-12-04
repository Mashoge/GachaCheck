-- EVT-19: covers kept in GachaCheck's own ImageKit folder, for events the publisher posted no cover for.
--
-- The collector sends them in the same art list as the publisher covers (catalog_ingest_named_art), so
-- they only fill events that have no picture yet. is_official_art accepts our account's Covers folder,
-- one subfolder per game, plain event-name files only. Same list as officialArt.ts.

create or replace function public.is_official_art(url text) returns boolean
language sql
immutable
set search_path = ''
as $$
  select char_length(url) <= 500
     and (url ~ '^https://(sdk\.hoyoverse\.com|hw-media-cdn-mingchao\.kurogame\.com|ntevmg\.perfectworld\.com)/'
          or url ~ '^https://clan\.akamai\.steamstatic\.com/images/46134382/[0-9a-f]{40}\.(jpg|png)$'
          or url ~ '^https://ik\.imagekit\.io/wyokynuaq4/Covers/(wuwa|nte)/[a-z0-9]+(-[a-z0-9]+)*\.(jpg|png|webp)$')
$$;
