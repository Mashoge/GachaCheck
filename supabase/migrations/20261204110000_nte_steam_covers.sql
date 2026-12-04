-- EVT-17: NTE event covers from NTE's own Steam announcements.
--
-- NTE's publisher posts one Steam announcement per event, each with its own cover picture (Dec 4, 2026).
-- The collector reads them and sends a list of { name, image_url }; each cover goes to the NTE catalog
-- event with the same name (catalog_name_key), if it has no art yet. The picture is only linked: the
-- browser loads it from Steam's image server, and the card credits Perfect World.
--
-- Changes:
--   1. is_official_art also accepts NTE's own folder on Steam's image server (46134382), Steam's hash-named
--      files only, so no other game's or user's picture there passes. Same list as officialArt.ts.
--   2. catalog_ingest_named_art(p): attaches the payload's art list by name.
--   3. catalog_ingest calls it too and adds its count to the reply's "art". Nothing else changes.

-- ============================================================
-- 1. The host check
-- ============================================================
create or replace function public.is_official_art(url text) returns boolean
language sql
immutable
set search_path = ''
as $$
  select char_length(url) <= 500
     and (url ~ '^https://(sdk\.hoyoverse\.com|hw-media-cdn-mingchao\.kurogame\.com|ntevmg\.perfectworld\.com)/'
          or url ~ '^https://clan\.akamai\.steamstatic\.com/images/46134382/[0-9a-f]{40}\.(jpg|png)$')
$$;

-- ============================================================
-- 2. Covers matched by name
-- ============================================================
create function public.catalog_ingest_named_art(p jsonb) returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.catalog_events c
     set image_url = a.cover
    from (
      select distinct on (public.catalog_name_key(art ->> 'name'))
             public.catalog_name_key(art ->> 'name') as name_key, art ->> 'image_url' as cover
        from jsonb_array_elements(coalesce(p -> 'art', '[]'::jsonb)) art
       where public.is_official_art(art ->> 'image_url')
    ) a
   where c.game = p ->> 'game'
     and c.name_key = a.name_key
     and c.image_url is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.catalog_ingest_named_art(jsonb) from public, anon, authenticated;
grant execute on function public.catalog_ingest_named_art(jsonb) to service_role;

-- ============================================================
-- 3. The entry point: as before, plus the named covers
-- ============================================================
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
    art      := public.catalog_ingest_art(p) + public.catalog_ingest_named_art(p);
    return result || jsonb_build_object('versions', versions -> 'counts', 'version_items', versions -> 'items', 'art', art, 'dry_run', false);
  end if;

  begin
    result   := public.catalog_ingest_apply(p);
    versions := public.catalog_ingest_versions(p);
    art      := public.catalog_ingest_art(p) + public.catalog_ingest_named_art(p);
    raise exception using errcode = 'GC001', message = 'dry run: rolling back';
  exception when sqlstate 'GC001' then
    null;   -- every write in this block is undone; result, versions and art keep their values
  end;
  return result || jsonb_build_object('versions', versions -> 'counts', 'version_items', versions -> 'items', 'art', art, 'dry_run', true);
end;
$$;

revoke all on function public.catalog_ingest(jsonb, boolean) from public, anon, authenticated;
grant execute on function public.catalog_ingest(jsonb, boolean) to service_role;
