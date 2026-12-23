-- G2-4 stamina log. Run in the Supabase SQL Editor: everything happens in one transaction and is rolled
-- back. Each check raises an exception when it fails; "G2-4 stamina log: all checks passed" means it worked.
begin;

-- Two guests (new accounts are refused since ACC-1; guests get the same rules)
insert into auth.users (id, aud, role, is_anonymous) values
  ('b0000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', true),
  ('b0000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', true);
insert into public.games (id, user_id, name, timezone, daily_reset_time, weekly_reset_day)
  values ('b1000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Test', 'Asia/Manila', '04:00', 1);
insert into public.stamina_meters (id, user_id, game_id, name, cap, minutes_per_point, current_value, value_recorded_at)
  values ('b2000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001',
          'Resin', 200, 8, 50, now() - interval '2 hours');

do $$
declare
  v_meter constant uuid := 'b2000000-0000-4000-8000-000000000001';
  v_count int;
begin
  -- A new meter logs its first value
  select count(*) into v_count from public.stamina_log where meter_id = v_meter;
  if v_count <> 1 then raise exception 'expected 1 row after insert, got %', v_count; end if;

  -- Setting a value logs it, with the cap and rate as they were
  update public.stamina_meters set current_value = 10, value_recorded_at = now() where id = v_meter;
  if not exists (select 1 from public.stamina_log where meter_id = v_meter and value = 10 and cap = 200 and minutes_per_point = 8) then
    raise exception 'a new value was not logged';
  end if;

  -- A rename or a new ping level is not a new value
  update public.stamina_meters set name = 'Original Resin', ping_at = 180 where id = v_meter;
  select count(*) into v_count from public.stamina_log where meter_id = v_meter;
  if v_count <> 2 then raise exception 'a rename was logged (% rows)', v_count; end if;

  -- Rows older than 120 days go when the meter is next set
  insert into public.stamina_log (user_id, meter_id, value, cap, minutes_per_point, recorded_at)
    values ('b0000000-0000-4000-8000-000000000001', v_meter, 1, 200, 8, now() - interval '200 days');
  update public.stamina_meters set current_value = 30, value_recorded_at = now() where id = v_meter;
  if exists (select 1 from public.stamina_log where meter_id = v_meter and recorded_at < now() - interval '120 days') then
    raise exception 'old rows were not pruned';
  end if;
end
$$;

-- Each person reads only their own rows, and nobody writes them directly
set local role authenticated;
select set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-000000000002', true);
do $$
begin
  if exists (select 1 from public.stamina_log) then raise exception 'another person''s stamina log is visible'; end if;
  begin
    insert into public.stamina_log (user_id, meter_id, value, cap, minutes_per_point, recorded_at)
      values ('b0000000-0000-4000-8000-000000000002', 'b2000000-0000-4000-8000-000000000001', 1, 200, 8, now());
    raise exception 'a client could write the stamina log';
  exception when insufficient_privilege then null;
  end;
end
$$;
select set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-000000000001', true);
do $$
begin
  if (select count(*) from public.stamina_log) <> 3 then raise exception 'the owner can''t read their stamina log'; end if;
  raise notice 'G2-4 stamina log: all checks passed';
end
$$;

rollback;
