-- G2-15: the PC helper also sends your Archon Quest progress (every sync) and exploration per region (every
-- few hours) from HoYoLAB. They're kept in game_story.hoyolab, apart from what you typed; the app moves your
-- place forward from them and fills in the regions HoYoLAB reports.
-- sync_genshin gets two more optional arguments; older helpers keep working (they send neither).

alter table public.game_story add column hoyolab jsonb
  check (hoyolab is null or (jsonb_typeof(hoyolab) = 'object' and pg_column_size(hoyolab) <= 8000));
comment on column public.game_story.hoyolab is 'G2-15: story and exploration as HoYoLAB last showed them (PC helper).';

drop function public.sync_genshin(text, integer, integer, boolean, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer);

create or replace function public.sync_genshin(
  p_key text, p_resin integer, p_full_in integer, p_commissions boolean,
  p_bosses_left integer default null, p_bosses_limit integer default null,
  p_realm integer default null, p_realm_max integer default null, p_realm_full_in integer default null,
  p_expeditions_out integer default null, p_expeditions_max integer default null,
  p_expeditions_back integer default null, p_expeditions_in integer default null,
  p_transformer_in integer default null,
  p_story jsonb default null, p_exploration jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key    public.sync_keys;
  v_game   public.games;
  v_meter  public.stamina_meters;
  v_task   uuid;
  v_now    timestamptz := now();
  v_local  timestamp;
  v_start  timestamp;
  v_day    timestamptz;
  v_week   timestamptz;
  v_rate   numeric;
  v_done   text := 'not_done';
  v_bosses text := 'not_sent';
  v_realm  text := 'not_sent';
  v_saved  boolean;
  v_result jsonb;
  v_story  text := 'not_sent';
  v_hoyo   jsonb := '{}'::jsonb;
  v_quests jsonb;
  v_areas  jsonb;
begin
  -- The key first: nothing else happens without a valid one
  if p_key is null or p_key !~ '^gcs_[0-9a-f]{64}$' then
    raise exception 'Not a valid helper key.' using errcode = '28000';
  end if;
  select * into v_key from public.sync_keys where key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex');
  if not found then
    raise exception 'This helper key was cancelled or never existed. Make a new one on the Games page.' using errcode = '28000';
  end if;

  -- At most once a minute per key
  if v_key.last_used_at is not null and v_key.last_used_at > v_now - interval '1 minute' then
    return jsonb_build_object('skipped', 'too_soon');
  end if;

  if p_resin is null or p_resin not between 0 and 2000 then
    raise exception 'Resin must be a whole number from 0 to 2000.' using errcode = '22023';
  end if;
  if p_full_in is not null and p_full_in not between 0 and 604800 then
    raise exception 'Time until full must be between 0 seconds and a week.' using errcode = '22023';
  end if;
  if (p_bosses_left is not null and p_bosses_left not between 0 and 10) or (p_bosses_limit is not null and p_bosses_limit not between 0 and 10)
     or (p_realm is not null and p_realm not between 0 and 100000) or (p_realm_max is not null and p_realm_max not between 1 and 100000)
     or (p_realm_full_in is not null and p_realm_full_in not between 0 and 2592000)
     or (p_expeditions_out is not null and p_expeditions_out not between 0 and 20) or (p_expeditions_max is not null and p_expeditions_max not between 0 and 20)
     or (p_expeditions_back is not null and p_expeditions_back not between 0 and 20) or (p_expeditions_in is not null and p_expeditions_in not between 0 and 172800)
     or (p_transformer_in is not null and p_transformer_in not between 0 and 1209600) then
    raise exception 'One of the HoYoLAB numbers is out of range.' using errcode = '22023';
  end if;

  -- Story and exploration (G2-15): checked here, before anything is saved
  if p_story is not null and (jsonb_typeof(p_story) <> 'object' or pg_column_size(p_story) > 6000
     or (p_story ? 'quests' and (jsonb_typeof(p_story->'quests') <> 'array' or jsonb_array_length(p_story->'quests') > 20))) then
    raise exception 'The story from HoYoLAB is not in the expected shape.' using errcode = '22023';
  end if;
  if p_exploration is not null and (jsonb_typeof(p_exploration) <> 'object' or pg_column_size(p_exploration) > 3000
     or (select count(*) from jsonb_object_keys(p_exploration)) > 30
     or exists (select 1 from jsonb_each(p_exploration) e
                where char_length(e.key) not between 1 and 60
                   or case when jsonb_typeof(e.value) = 'number' then (e.value)::numeric not between 0 and 100 else true end)) then
    raise exception 'The exploration from HoYoLAB is not in the expected shape.' using errcode = '22023';
  end if;

  select * into v_game from public.games
  where user_id = v_key.user_id and preset_id = 'genshin'
  order by created_at limit 1;
  if not found then
    raise exception 'There is no Genshin Impact game on your GachaCheck account.' using errcode = 'P0002';
  end if;

  -- Resin
  select * into v_meter from public.stamina_meters where game_id = v_game.id and preset_key = 'resin';
  if found then
    perform public.apply_synced_meter(v_meter, p_resin, p_full_in, v_now);
  end if;

  -- The game's day and week, from its resets (as the app works them out)
  v_local := v_now at time zone v_game.timezone;
  v_start := v_local::date + date_trunc('minute', v_game.daily_reset_time::interval);
  if v_start > v_local then
    v_start := v_start - interval '1 day';
  end if;
  v_day := v_start at time zone v_game.timezone;
  v_start := v_local::date
    - (((extract(dow from v_local::date)::integer - (v_game.weekly_reset_day % 7)) + 7) % 7)
    + date_trunc('minute', v_game.daily_reset_time::interval);
  if v_start > v_local then
    v_start := v_start - interval '7 days';
  end if;
  v_week := v_start at time zone v_game.timezone;

  -- Commissions: ticked once for today
  select id into v_task from public.tasks
  where game_id = v_game.id and preset_key = 'commissions' and not archived
  limit 1;
  if v_task is null then
    v_done := 'no_task';
  elsif coalesce(p_commissions, false) then
    insert into public.completions (user_id, task_id, period_start, completed_at)
    values (v_key.user_id, v_task, v_day, v_now)
    on conflict (task_id, period_start) do nothing;
    v_done := case when found then 'ticked' else 'already' end;
  end if;

  -- Weekly bosses: ticked once for this week when no discounts are left
  if p_bosses_left is not null then
    perform public.apply_game_timer(v_key.user_id, v_game.id, 'boss-discounts', null, p_bosses_left, p_bosses_limit, v_now);
    v_task := null;
    select id into v_task from public.tasks
    where game_id = v_game.id and preset_key = 'weekly-bosses' and not archived
    limit 1;
    if v_task is null then
      v_bosses := 'no_task';
    elsif p_bosses_left = 0 then
      insert into public.completions (user_id, task_id, period_start, completed_at)
      values (v_key.user_id, v_task, v_week, v_now)
      on conflict (task_id, period_start) do nothing;
      v_bosses := case when found then 'ticked' else 'already' end;
    else
      v_bosses := 'not_done';
    end if;
  end if;

  -- Realm Currency: a meter of its own, with the cap and refill rate HoYoLAB gives (they depend on your
  -- teapot). The rate only changes when it's off by more than 5%, so the meter doesn't jitter.
  if p_realm is not null and p_realm_max is not null then
    v_rate := case when p_realm < p_realm_max and coalesce(p_realm_full_in, 0) > 0
                   then round((p_realm_full_in::numeric / (p_realm_max - p_realm)) / 60, 2) end;
    select * into v_meter from public.stamina_meters where game_id = v_game.id and preset_key = 'helper:realm-currency';
    if not found then
      insert into public.stamina_meters (user_id, game_id, preset_key, name, cap, minutes_per_point, sort_order, current_value, value_recorded_at)
      values (v_key.user_id, v_game.id, 'helper:realm-currency', 'Realm Currency', p_realm_max, greatest(0.01, coalesce(v_rate, 2)), 10, p_realm, v_now);
      v_realm := 'added';
    else
      if v_meter.cap <> p_realm_max or (v_rate is not null and v_rate > 0 and abs(v_rate - v_meter.minutes_per_point) > v_meter.minutes_per_point * 0.05) then
        update public.stamina_meters
        set cap = p_realm_max, minutes_per_point = case when v_rate is not null and v_rate > 0 then v_rate else minutes_per_point end
        where id = v_meter.id
        returning * into v_meter;
      end if;
      v_saved := public.apply_synced_meter(v_meter, p_realm, p_realm_full_in, v_now);
      v_realm := case when v_saved then 'updated' else 'unchanged' end;
    end if;
  end if;

  -- Expeditions: ready when the last one is back (none out: nothing to wait for)
  if p_expeditions_out is not null then
    perform public.apply_game_timer(v_key.user_id, v_game.id, 'expeditions',
      case when p_expeditions_out = 0 then null else v_now + make_interval(secs => coalesce(p_expeditions_in, 0)) end,
      coalesce(p_expeditions_back, 0), p_expeditions_out, v_now);
  end if;

  -- Parametric Transformer: ready time, or no row when it isn't unlocked
  if p_transformer_in is not null then
    perform public.apply_game_timer(v_key.user_id, v_game.id, 'transformer', v_now + make_interval(secs => p_transformer_in), null, null, v_now);
  elsif p_expeditions_out is not null then
    -- The new helper sent the rest but no Transformer: it isn't unlocked
    delete from public.game_timers where game_id = v_game.id and key = 'transformer';
  end if;

  -- Story and exploration: kept as HoYoLAB shows them, next to your own place. The app moves your place
  -- forward from them (it knows each game's list of acts); your own taps and numbers stay yours.
  if p_story is not null or p_exploration is not null then
    select coalesce(hoyolab, '{}'::jsonb) into v_hoyo from public.game_story where game_id = v_game.id;
    v_hoyo := coalesce(v_hoyo, '{}'::jsonb);
    if p_story is not null then
      select coalesce(jsonb_agg(jsonb_build_object(
               'num', left(coalesce(q->>'num', ''), 80),
               'title', left(coalesce(q->>'title', ''), 120),
               'status', left(coalesce(q->>'status', ''), 40))), '[]'::jsonb)
      into v_quests
      from jsonb_array_elements(coalesce(p_story->'quests', '[]'::jsonb)) q
      where jsonb_typeof(q) = 'object';
      v_hoyo := v_hoyo || jsonb_build_object('quests', v_quests,
        'all_main_done', coalesce((p_story->>'all_main_done')::boolean, false), 'story_at', v_now);
    end if;
    if p_exploration is not null then
      select coalesce(jsonb_object_agg(e.key, jsonb_build_object('v', round((e.value)::numeric, 1))), '{}'::jsonb)
      into v_areas from jsonb_each(p_exploration) e;
      v_hoyo := v_hoyo || jsonb_build_object('exploration', v_areas, 'explored_at', v_now);
    end if;
    -- Not set up yet: the helper says where you are, so the Story panel starts on (not "Not for this game")
    insert into public.game_story (game_id, user_id, status, hoyolab, updated_at)
    values (v_game.id, v_key.user_id, 'on', v_hoyo, v_now)
    on conflict (game_id) do update set hoyolab = excluded.hoyolab;
    v_story := 'saved';
  end if;

  v_result := jsonb_build_object('resin', p_resin, 'commissions', v_done, 'bosses', v_bosses, 'realm', v_realm, 'story', v_story, 'at', v_now);
  update public.sync_keys set last_used_at = v_now, last_result = v_result where id = v_key.id;
  return v_result;
end;
$$;

revoke all on function public.sync_genshin(text, integer, integer, boolean, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.sync_genshin(text, integer, integer, boolean, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer, jsonb, jsonb) to anon, authenticated;
