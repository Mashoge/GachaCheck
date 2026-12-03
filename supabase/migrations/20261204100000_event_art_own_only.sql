-- EVT-16 follow-up: official art only where it belongs to that one event.
--
-- The collector used each patch notes article's first picture as the art for every event read from it.
-- In practice that picture is the patch's cover (for NTE, a maintenance notice), so every WuWa or NTE event
-- of a patch showed the same image, which said nothing about the event. The collector no longer sends it
-- (Dec 4, 2026). Genshin's banners stay: its in-game feed gives each event its own, kept on your own copy of
-- the event (public.events.image_url), which this does not touch.
--
-- This clears the covers already copied onto the catalog's events. The ingest step that would fill them
-- (catalog_ingest_art) stays in place for a source that gives each event its own picture; with no image_url
-- in the payload it changes nothing.

update public.catalog_events
   set image_url = null
 where image_url is not null;
