-- EVT-19: our ImageKit Covers folder also accepts a genshin subfolder (same list as officialArt.ts).
-- Nothing fills it yet: Genshin events take their banner from the in-game feed.

create or replace function public.is_official_art(url text) returns boolean
language sql
immutable
set search_path = ''
as $$
  select char_length(url) <= 500
     and (url ~ '^https://(sdk\.hoyoverse\.com|hw-media-cdn-mingchao\.kurogame\.com|ntevmg\.perfectworld\.com)/'
          or url ~ '^https://clan\.akamai\.steamstatic\.com/images/46134382/[0-9a-f]{40}\.(jpg|png)$'
          or url ~ '^https://ik\.imagekit\.io/wyokynuaq4/Covers/(genshin|wuwa|nte)/[a-z0-9]+(-[a-z0-9]+)*\.(jpg|png|webp)$')
$$;
