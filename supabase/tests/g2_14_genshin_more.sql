-- G2-14: the extra HoYoLAB numbers in public.sync_genshin (weekly boss discounts, Realm Currency,
-- expeditions, Parametric Transformer), and that an unchanged Resin isn't saved again.
--
-- Run in the Supabase SQL Editor (paste the whole file, click Run). Needs an account with a Genshin Impact
-- game. Everything happens in one transaction that is rolled back at the end, so nothing of yours changes.
-- It finishes with a results table: every row should show pass = true.
begin;

create temp table g214 (n int, scenario text, expected text, got text, pass boolean) on commit drop;
create function pg_temp.check(n int, scenario text, expected text, got text) returns void language sql as $$
  insert into g214 values (n, scenario, expected, coalesce(got, '(nothing)'), coalesce(got, '(nothing)') = expected)
$$;

do $$
declare
  v_user  uuid;
  v_game  public.games;
  v_key   text := 'gcs_' || repeat('ab', 32);
  v_kid   uuid;
  v_res   jsonb;
  v_meter public.stamina_meters;
  v_at    timestamptz;
  v_ready timestamptz;
  v_week  timestamptz;
  v_local timestamp;
  v_start timestamp;
begin
  select * into v_game from public.games g
  where g.preset_id = 'genshin' and exists (select 1 from auth.users u where u.id = g.user_id and not coalesce(u.is_anonymous, false))
  order by g.created_at limit 1;
  if v_game.id is null then raise exception 'Use an account with a Genshin Impact game to run this test.'; end if;
  v_user := v_game.user_id;

  -- A clean slate inside this transaction: Resin, the two tasks, no Realm Currency or timers yet
  delete from public.stamina_meters where game_id = v_game.id and preset_key in ('resin', 'helper:realm-currency');
  insert into public.stamina_meters (user_id, game_id, name, cap, minutes_per_point, current_value, value_recorded_at, preset_key)
  values (v_user, v_game.id, 'Original Resin', 200, 8, 100, now() - interval '80 minutes', 'resin');
  delete from public.game_timers where game_id = v_game.id;
  if not exists (select 1 from public.tasks where game_id = v_game.id and preset_key = 'weekly-bosses' and not archived) then
    insert into public.tasks (user_id, game_id, title, preset_key, frequency) values (v_user, v_game.id, 'Weekly bosses', 'weekly-bosses', 'weekly');
  end if;
  delete from public.completions c using public.tasks t where c.task_id = t.id and t.game_id = v_game.id and t.preset_key = 'weekly-bosses';
  insert into public.sync_keys (user_id, label, key_hash, key_hint) values (v_user, 'ZZ G2-14', encode(sha256(convert_to(v_key, 'UTF8')), 'hex'), 'abab') returning id into v_kid;

  -- 1. An old helper's four values still work
  v_res := public.sync_genshin(v_key, 110, 720, false);
  perform pg_temp.check(1, 'old helper: four values still sync', 'not_sent', v_res ->> 'bosses');

  -- 2. Resin that matches what GachaCheck expects isn't saved again (80 min at 8 min a point = +10)
  select value_recorded_at into v_at from public.stamina_meters where game_id = v_game.id and preset_key = 'resin';
  update public.sync_keys set last_used_at = null where id = v_kid;
  perform public.sync_genshin(v_key, 110, 720, false);
  perform pg_temp.check(2, 'unchanged Resin keeps its time (one ping per fill-up), but is marked as just seen', 'true true',
    ((select value_recorded_at from public.stamina_meters where game_id = v_game.id and preset_key = 'resin') = v_at)::text || ' ' ||
    ((select confirmed_at from public.stamina_meters where game_id = v_game.id and preset_key = 'resin') = now())::text);

  -- 3. Weekly bosses: discounts left, then none left ticks the task for this week, once
  update public.sync_keys set last_used_at = null where id = v_kid;
  v_res := public.sync_genshin(v_key, 110, 720, false, 2, 3);
  perform pg_temp.check(3, 'discounts left: not ticked', 'not_done', v_res ->> 'bosses');
  update public.sync_keys set last_used_at = null where id = v_kid;
  v_res := public.sync_genshin(v_key, 110, 720, false, 0, 3);
  perform pg_temp.check(4, 'no discounts left: weekly bosses ticked', 'ticked', v_res ->> 'bosses');
  v_local := now() at time zone v_game.timezone;
  v_start := v_local::date - (((extract(dow from v_local::date)::int - (v_game.weekly_reset_day % 7)) + 7) % 7) + v_game.daily_reset_time;
  if v_start > v_local then v_start := v_start - interval '7 days'; end if;
  v_week := v_start at time zone v_game.timezone;
  perform pg_temp.check(5, 'ticked for this week (its weekly reset)', 'true',
    exists (select 1 from public.completions c join public.tasks t on t.id = c.task_id
            where t.game_id = v_game.id and t.preset_key = 'weekly-bosses' and c.period_start = v_week)::text);
  update public.sync_keys set last_used_at = null where id = v_kid;
  v_res := public.sync_genshin(v_key, 110, 720, false, 0, 3);
  perform pg_temp.check(6, 'again: already ticked', 'already', v_res ->> 'bosses');
  perform pg_temp.check(7, 'discounts saved for the game page', '0/3',
    (select value || '/' || max from public.game_timers where game_id = v_game.id and key = 'boss-discounts'));

  -- 4. Realm Currency: added with HoYoLAB's cap and rate; the same value later isn't saved again
  update public.sync_keys set last_used_at = null where id = v_kid;
  v_res := public.sync_genshin(v_key, 110, 720, false, 0, 3, 1200, 2400, 144000);
  perform pg_temp.check(8, 'Realm Currency meter added', 'added', v_res ->> 'realm');
  select * into v_meter from public.stamina_meters where game_id = v_game.id and preset_key = 'helper:realm-currency';
  perform pg_temp.check(9, 'cap and rate from HoYoLAB (1200 in 40 h = 2 min a point)', '2400 2.00', v_meter.cap || ' ' || v_meter.minutes_per_point);
  update public.sync_keys set last_used_at = null where id = v_kid;
  v_res := public.sync_genshin(v_key, 110, 720, false, 0, 3, 1200, 2400, 144000);
  perform pg_temp.check(10, 'same value: unchanged', 'unchanged', v_res ->> 'realm');
  update public.sync_keys set last_used_at = null where id = v_kid;
  v_res := public.sync_genshin(v_key, 110, 720, false, 0, 3, 0, 2400, 288000);
  perform pg_temp.check(11, 'collected: updated', 'updated', v_res ->> 'realm');

  -- 5. Expeditions: ready when the last is back; HoYoLAB's countdown doesn't move the saved time
  update public.sync_keys set last_used_at = null where id = v_kid;
  perform public.sync_genshin(v_key, 110, 720, false, 0, 3, 0, 2400, 288000, 5, 5, 2, 3600, 0);
  select ready_at into v_ready from public.game_timers where game_id = v_game.id and key = 'expeditions';
  perform pg_temp.check(12, 'expeditions ready in an hour, 2 of 5 back', 'true 2/5',
    (abs(extract(epoch from v_ready - (now() + interval '1 hour'))) < 2)::text || ' ' ||
    (select value || '/' || max from public.game_timers where game_id = v_game.id and key = 'expeditions'));
  update public.sync_keys set last_used_at = null where id = v_kid;
  perform public.sync_genshin(v_key, 110, 720, false, 0, 3, 0, 2400, 288000, 5, 5, 2, 3550, 0);
  perform pg_temp.check(13, 'a few seconds off: same ready time', 'true',
    ((select ready_at from public.game_timers where game_id = v_game.id and key = 'expeditions') = v_ready)::text);
  update public.sync_keys set last_used_at = null where id = v_kid;
  perform public.sync_genshin(v_key, 110, 720, false, 0, 3, 0, 2400, 288000, 0, 5, 0, null, 0);
  perform pg_temp.check(14, 'none out: nothing to wait for', 'true',
    ((select ready_at from public.game_timers where game_id = v_game.id and key = 'expeditions') is null)::text);

  -- 6. Transformer: ready now; not unlocked removes it
  perform pg_temp.check(15, 'Transformer ready', 'true',
    ((select ready_at from public.game_timers where game_id = v_game.id and key = 'transformer') <= now())::text);
  update public.sync_keys set last_used_at = null where id = v_kid;
  perform public.sync_genshin(v_key, 110, 720, false, 0, 3, 0, 2400, 288000, 0, 5, 0, null, null);
  perform pg_temp.check(16, 'Transformer not unlocked: no timer', 'false',
    exists (select 1 from public.game_timers where game_id = v_game.id and key = 'transformer')::text);

  -- 7. Out-of-range numbers are refused
  update public.sync_keys set last_used_at = null where id = v_kid;
  begin
    perform public.sync_genshin(v_key, 110, 720, false, 99, 3);
    perform pg_temp.check(17, 'out-of-range discounts refused', 'refused', 'accepted');
  exception when others then
    perform pg_temp.check(17, 'out-of-range discounts refused', 'refused', 'refused');
  end;
end
$$;

select * from g214 order by n;
rollback;
