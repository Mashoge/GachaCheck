-- REM-8: reminders can @mention you, so Discord notifies your phone even when the channel only
-- notifies on mentions. The reminder function adds <@discord_user_id> to each message and lets
-- Discord ping that one user only (allowed_mentions), never @everyone or roles.
--
-- A Discord user ID is a public number (Developer Mode → right-click your name → Copy User ID), not a
-- secret, so it lives with your other reminder settings. Null = no mention (as before).
--
-- user_settings already has row-level security ("Owner manages own settings") and table-wide grants,
-- so the new column is covered without changes. REM-6's switch (reset_message_enabled) and the
-- 'reset' kind in notify_log already exist from the first migration.

alter table public.user_settings
  add column discord_user_id text
    constraint user_settings_discord_user_id_check check (discord_user_id ~ '^[0-9]{17,20}$');

comment on column public.user_settings.discord_user_id is
  'REM-8: your Discord user ID; reminders @mention you when it is set.';
