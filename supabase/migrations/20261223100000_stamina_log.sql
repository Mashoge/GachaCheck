-- G2-4: a small history of stamina values. The meter row only keeps the latest value, so "how long did
-- this meter sit full last week" can't be worked out afterwards. From now on, every time a meter's value
-- is set (a spend button, typing a value, or the PC helper's sync) one row is added here. The app only
-- reads it; rows are written by the trigger and kept for 120 days.

create table public.stamina_log (
  id                bigint generated always as identity primary key,
  user_id           uuid not null references auth.users (id) on delete cascade,
  meter_id          uuid not null references public.stamina_meters (id) on delete cascade,
  value             integer not null check (value >= 0),
  cap               integer not null check (cap > 0),           -- as they were then, so old rows stay right
  minutes_per_point numeric(6, 2) not null check (minutes_per_point > 0),
  recorded_at       timestamptz not null
);
create index stamina_log_meter_time_idx on public.stamina_log (meter_id, recorded_at);
create index stamina_log_user_time_idx on public.stamina_log (user_id, recorded_at);

alter table public.stamina_log enable row level security;
create policy "Owner reads own stamina log" on public.stamina_log
  for select to authenticated
  using (user_id = (select auth.uid()));
grant select on public.stamina_log to authenticated;
grant select, insert, update, delete on public.stamina_log to service_role;

-- One row each time the value or its time changes (not for renames or a new ping level)
create or replace function public.log_stamina_value() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT'
     or new.current_value is distinct from old.current_value
     or new.value_recorded_at is distinct from old.value_recorded_at then
    insert into public.stamina_log (user_id, meter_id, value, cap, minutes_per_point, recorded_at)
      values (new.user_id, new.id, new.current_value, new.cap, new.minutes_per_point, new.value_recorded_at);
    -- Keep 120 days per meter (cheap: uses the meter/time index)
    delete from public.stamina_log
      where meter_id = new.id and recorded_at < now() - interval '120 days';
  end if;
  return new;
end
$$;
revoke all on function public.log_stamina_value() from public, anon, authenticated;

create trigger stamina_meters_log_value
  after insert or update of current_value, value_recorded_at on public.stamina_meters
  for each row execute function public.log_stamina_value();

comment on table public.stamina_log is 'G2-4: stamina values over time (written by a trigger on stamina_meters, kept 120 days), for "time spent full" in the weekly recap.';
