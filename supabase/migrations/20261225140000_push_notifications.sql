-- G2-2: reminders as real notifications on my phone, alongside (or instead of) Discord.
-- Each browser or phone that turns notifications on saves its Web Push subscription here. The reminder job
-- sends to them with GachaCheck's own VAPID key pair (the private key is a function secret, never here).

create table public.push_subscriptions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint      text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh        text not null check (char_length(p256dh) between 80 and 100),  -- the device's public key, base64url
  auth          text not null check (char_length(auth) between 16 and 30),     -- its 16-byte secret, base64url
  label         text not null default 'This device' check (char_length(label) between 1 and 60),
  created_at    timestamptz not null default now(),
  last_sent_at  timestamptz,
  failures      smallint not null default 0 check (failures >= 0)
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);
comment on table public.push_subscriptions is 'G2-2: one row per device with phone notifications on.';

alter table public.push_subscriptions enable row level security;

create policy "Owner manages own push devices" on public.push_subscriptions
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.push_subscriptions from public, anon;
-- Devices are added and removed by their owner; the counters are only the reminder job's
grant select, insert, delete on public.push_subscriptions to authenticated;
grant update (label) on public.push_subscriptions to authenticated;
grant select, insert, update, delete on public.push_subscriptions to service_role;

-- A handful of devices is plenty, and it keeps one account from filling the table
create function public.limit_push_devices() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.push_subscriptions where user_id = new.user_id) >= 10 then
    raise exception 'You can turn notifications on for up to 10 devices. Remove one first.' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger push_subscriptions_limit before insert on public.push_subscriptions
  for each row execute function public.limit_push_devices();
revoke all on function public.limit_push_devices() from public, anon, authenticated;

-- Where reminders go: Discord (as before), my devices, or both
alter table public.user_settings add column reminder_channel text not null default 'discord'
  check (reminder_channel in ('discord', 'push', 'both'));
comment on column public.user_settings.reminder_channel is 'G2-2: discord, push (my devices) or both.';
