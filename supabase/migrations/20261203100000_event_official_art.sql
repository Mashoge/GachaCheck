-- EVT-16: official event art, shown straight from the publisher's own image servers.
--
-- Decided Dec 3, 2026, replacing the Nov 19 rule (event_pictures migration) that the app never gathers
-- pictures: events now carry a link to the publisher's own art, which the browser loads from the
-- publisher's server and the card credits. Nothing is copied, stored or served by GachaCheck, and only
-- the three official image hosts are accepted (the same list as supabase/functions/_shared/officialArt.ts):
--   Genshin  sdk.hoyoverse.com                   each event notice's banner, from the in-game feed
--   WuWa     hw-media-cdn-mingchao.kurogame.com  the patch notes' cover, on that patch's events
--   NTE      ntevmg.perfectworld.com             the patch notes' cover, on that patch's events
-- Your own picture (EVT-11) still wins over the official art when you set one.
--
-- Changes:
--   1. public.is_official_art(url): the host check, used by both columns below.
--   2. image_url on public.events (filled by the Genshin feed) and on public.catalog_events.
--   3. catalog_ingest_art(p): after each collector run, events read from an article with a cover get it
--      (only where none is set, so a reviewer's choice stays). catalog_ingest calls it; nothing else changes.
--   4. The user_events view gains a last column, image_url. Nothing else in it changes.
-- No existing rows change; the next feed and collector runs fill the art in.

-- ============================================================
-- 1. The host check
-- ============================================================
create function public.is_official_art(url text) returns boolean
language sql
immutable
set search_path = ''
as $$
  select url ~ '^https://(sdk\.hoyoverse\.com|hw-media-cdn-mingchao\.kurogame\.com|ntevmg\.perfectworld\.com)/'
     and char_length(url) <= 500
$$;

comment on function public.is_official_art(text) is
  'EVT-16: true for an https link on a game publisher''s own image server (see officialArt.ts).';

-- ============================================================
-- 2. The columns
-- ============================================================
alter table public.events
  add column image_url text
    constraint events_image_url_check check (image_url is null or public.is_official_art(image_url));

comment on column public.events.image_url is
  'EVT-16: the official banner for this event (Genshin feed), loaded from the publisher''s server.';

alter table public.catalog_events
  add column image_url text
    constraint catalog_events_image_url_check check (image_url is null or public.is_official_art(image_url));

comment on column public.catalog_events.image_url is
  'EVT-16: official art for this event (the cover of the article it was read from), loaded from the publisher''s server.';

-- ============================================================
-- 3. Covers from the collector
-- ============================================================
-- p is the payload the ingest Edge Function has already checked (image_url is official or null)
create function public.catalog_ingest_art(p jsonb) returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.catalog_events c
     set image_url = a.cover
    from (
      select distinct on (s.event_id) s.event_id, art ->> 'image_url' as cover
        from jsonb_array_elements(p -> 'articles') art
        join public.source_articles sa
          on sa.source = p ->> 'source' and sa.external_id = art ->> 'external_id'
        join public.catalog_event_sources s on s.article_id = sa.id
       where public.is_official_art(art ->> 'image_url')
       order by s.event_id, sa.published_at desc nulls last
    ) a
   where c.id = a.event_id
     and c.image_url is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.catalog_ingest_art(jsonb) from public, anon, authenticated;
grant execute on function public.catalog_ingest_art(jsonb) to service_role;

-- The entry point, unchanged except that it now also fills in covers (and reports how many),
-- inside the same rolled-back block on a dry run.
create or replace function public.catalog_ingest(p jsonb, p_dry boolean default false) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  result   jsonb;
  versions jsonb;
  art      integer;
begin
  if not p_dry then
    result   := public.catalog_ingest_apply(p);
    versions := public.catalog_ingest_versions(p);
    art      := public.catalog_ingest_art(p);
    return result || jsonb_build_object('versions', versions -> 'counts', 'version_items', versions -> 'items', 'art', art, 'dry_run', false);
  end if;

  begin
    result   := public.catalog_ingest_apply(p);
    versions := public.catalog_ingest_versions(p);
    art      := public.catalog_ingest_art(p);
    raise exception using errcode = 'GC001', message = 'dry run: rolling back';
  exception when sqlstate 'GC001' then
    null;   -- every write in this block is undone; result, versions and art keep their values
  end;
  return result || jsonb_build_object('versions', versions -> 'counts', 'version_items', versions -> 'items', 'art', art, 'dry_run', true);
end;
$$;

revoke all on function public.catalog_ingest(jsonb, boolean) from public, anon, authenticated;
grant execute on function public.catalog_ingest(jsonb, boolean) to service_role;

-- ============================================================
-- 4. The view: the same as before (event_pictures migration) plus image_url as the last column
-- ============================================================
create or replace view public.user_events
with (security_invoker = true)
as
with cat as (
  -- Confirmed catalog events for each of a user's games, with times turned into real moments
  select
    c.id                as catalog_event_id,
    g.user_id,
    g.id                as game_id,
    c.name,
    c.name_key,
    c.kind,
    c.official_url,
    case
      -- No printed start: an "after update" event starts when its version went live (if known)
      when c.starts_local is null then case when c.start_rule = 'after_update' then v.released_at end
      when c.time_basis = 'server_local' then c.starts_local at time zone g.timezone
      else (c.starts_local - make_interval(mins => c.utc_offset_minutes)) at time zone 'UTC'
    end                 as starts_at,
    case
      when c.time_basis = 'server_local' then c.ends_local at time zone g.timezone
      else (c.ends_local - make_interval(mins => c.utc_offset_minutes)) at time zone 'UTC'
    end                 as ends_at,
    s.user_id is not null             as has_state,
    s.completed_at,
    s.note,
    coalesce(s.remind, true)          as remind,
    coalesce(s.hidden, false)         as hidden,
    s.picture_path,
    c.image_url
  from public.games g
  join public.catalog_events c
    on c.game = g.preset_id
   and c.server_scope in ('all', g.server)
  left join public.catalog_versions v on v.game = c.game and v.version = c.version
  left join public.user_settings us on us.user_id = g.user_id
  left join public.user_event_state s on s.event_id = c.id and s.user_id = g.user_id
  where c.status = 'confirmed'
    and c.kind in ('event', 'web_event')          -- banners and endgame cycles are not listed as events
    and c.ends_local is not null
    and (c.kind <> 'web_event' or coalesce(us.show_web_events, true))
),
own as (
  select e.*, public.catalog_name_key(e.name) as name_key
  from public.events e
  where not e.hidden
),
-- Possible pairs: same game, ends within a day, and the names are equal
-- or one is the start of the other (whole words only, shorter name at least 4 characters)
cand as (
  select
    own.id as own_id,
    cat.catalog_event_id,
    own.completed_at,
    cat.name_key = own.name_key                                           as exact,
    count(*) over (partition by own.id)                                   as candidates,
    bool_or(cat.name_key = own.name_key) over (partition by own.id)       as has_exact
  from own
  join cat
    on cat.game_id = own.game_id
   and abs(extract(epoch from (own.ends_at - cat.ends_at))) <= 86400
   and (
        cat.name_key = own.name_key
     or (length(own.name_key) >= 4 and left(cat.name_key, length(own.name_key) + 1) = own.name_key || ' ')
     or (length(cat.name_key) >= 4 and left(own.name_key, length(cat.name_key) + 1) = cat.name_key || ' ')
   )
),
-- A user's own entry for an event the catalog also has:
-- an exact match always counts; a partial match counts only when it is the single candidate
dup as (
  select own_id, catalog_event_id, completed_at
  from cand
  where exact or (not has_exact and candidates = 1)
)
-- Catalog events (unless the user hid them)
select
  'cat:' || cat.catalog_event_id::text  as id,
  'catalog'::text                       as origin,
  cat.user_id,
  cat.game_id,
  cat.name,
  cat.starts_at,
  cat.ends_at,
  cat.note,
  cat.remind,
  -- Until the user touches the catalog event, a done mark on their own duplicate carries over
  case when cat.has_state then cat.completed_at
       else (select max(d.completed_at) from dup d where d.catalog_event_id = cat.catalog_event_id)
  end                                   as completed_at,
  'catalog'::text                       as source,
  cat.kind,
  cat.official_url,
  cat.catalog_event_id,
  null::uuid                            as own_event_id,
  cat.picture_path,
  -- EVT-16: the catalog's official art, or the banner the Genshin feed gave your own copy of it
  coalesce(cat.image_url,
           (select max(o.image_url) from dup d join own o on o.id = d.own_id
             where d.catalog_event_id = cat.catalog_event_id)) as image_url
from cat
where not cat.hidden

union all

-- The user's own events, except duplicates of a catalog event
select
  own.id::text,
  'own'::text,
  own.user_id,
  own.game_id,
  own.name,
  own.starts_at,
  own.ends_at,
  own.note,
  own.remind,
  own.completed_at,
  own.source,
  'event'::text,
  null::text,
  null::uuid,
  own.id,
  own.picture_path,
  own.image_url
from own
where not exists (select 1 from dup d where d.own_id = own.id);
