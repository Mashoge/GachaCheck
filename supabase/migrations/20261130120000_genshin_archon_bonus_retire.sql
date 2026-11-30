-- The event collector already lists the Archon Quest bonus window, as "Hour of Ruin" (ends 2026/12/15 14:59),
-- so the row added by hand in 20261130100000 showed it twice. Set aside here; the Story panel now reads
-- "Hour of Ruin" for its "Bonus rewards end in …" line.
update public.catalog_events
set status = 'rejected', review_note = 'Duplicate of the collected "Hour of Ruin" event'
where game = 'genshin' and version = '7.2' and kind = 'event' and name = 'Archon Quest bonus: Acts V & VI';
