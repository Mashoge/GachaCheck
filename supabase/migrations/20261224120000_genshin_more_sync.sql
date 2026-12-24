-- G2-14: more from HoYoLAB for Genshin. The PC helper already sends Resin and commissions; now it can also
-- send the weekly boss discounts left, Realm Currency, expeditions and the Parametric Transformer.
--   - Weekly bosses: when no discounts are left, the "Weekly bosses" task ticks itself for this week.
--   - Realm Currency: a meter the helper keeps (preset_key 'helper:realm-currency'), with its real cap and
--     refill rate, so it pings before it caps like Resin.
--   - Expeditions and the Transformer: when they're ready, in game_timers, for Today, the game page and a
--     Discord ping.
-- Also: a value that matches what GachaCheck already expects is no longer saved again. Saving it every 15
-- minutes gave Resin a new "entered at" time each sync, which could repeat its Discord ping every run.

-- ---------- Timers the helper reports ----------
create table public.game_timers (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  game_id    uuid not null,
  key        text not null check (key in ('expeditions', 'transformer', 'boss-discounts')),
  ready_at   timestamptz,   -- when it's ready (in the past once it is); null when there's nothing to wait for
  value      integer,       -- expeditions back / discounts left
  max        integer,       -- expeditions out / discount limit
  updated_at timestamptz not null default now(),
  unique (game_id, key),
  constraint game_timers_game_id_fkey foreign key (game_id, user_id) references public.games (id, user_id) on delete cascade
);
alter table public.game_timers enable row level security;
create policy "Owner reads own game timers" on public.game_timers
  for select to authenticated
  using (user_id = (select auth.uid()));
grant select on public.game_timers to authenticated;
grant select, insert, update, delete on public.game_timers to service_role;
comment on table public.game_timers is 'G2-14: expeditions, Parametric Transformer and weekly boss discounts from HoYoLAB, written by sync_genshin.';

-- When a sync last saw a meter's value unchanged. The value isn't saved again (that keeps the "entered at"
-- time, and so the Discord ping, steady), but the app still knows the value is fresh, not an old estimate.
alter table public.stamina_meters add column confirmed_at timestamptz;

-- Pings for expeditions and the Transformer are logged as 'timer' (one per ready time)
alter table public.notify_log drop constraint notify_log_kind_check;
alter table public.notify_log add constraint notify_log_kind_check check (kind in ('stamina', 'nudge', 'event', 'reset', 'timer'));

-- ---------- Preset sync keeps the helper's meters ----------
create or replace function public.sync_game_preset(p_game_id uuid, p_preset jsonb)
returns boolean -- true = the game was synced; false = it was already on this version
language plpgsql
set search_path = public
as $$
declare
  v_game public.games;
  v_version integer;
  v_next_order integer;
  v_meter record;
  v_target uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  v_version := (p_preset ->> 'version')::integer;
  if v_version is null
     or coalesce(p_preset ->> 'preset_id', '') = ''
     or coalesce(p_preset ->> 'server', '') = ''
     or coalesce(p_preset ->> 'timezone', '') = ''
     or jsonb_typeof(p_preset -> 'tasks') is distinct from 'array'
     or jsonb_typeof(p_preset -> 'meters') is distinct from 'array'
     or exists (select 1 from jsonb_array_elements(p_preset -> 'tasks') as e(v) where coalesce(e.v ->> 'key', '') = '')
     or exists (select 1 from jsonb_array_elements(p_preset -> 'meters') as e(v) where coalesce(e.v ->> 'key', '') = '') then
    raise exception 'Preset data is incomplete';
  end if;

  -- Lock the game so two open tabs syncing at once take turns instead of both inserting tasks
  select * into v_game from public.games where id = p_game_id for update;
  if not found then
    raise exception 'Game not found or access denied';
  end if;
  if v_game.preset_id is distinct from p_preset ->> 'preset_id' then
    raise exception 'This game was not added from the % preset', p_preset ->> 'preset_id';
  end if;
  if coalesce(v_game.preset_version, 0) >= v_version then
    return false; -- another tab already did it
  end if;

  -- ---------- Tasks ----------
  -- Where new preset tasks go when your own order is kept: after every active task
  select coalesce(max(sort_order), -1) + 1 into v_next_order
  from public.tasks where game_id = p_game_id and not archived;

  update public.tasks as t
  set title         = p.title,
      frequency     = p.frequency,
      category      = coalesce(p.category, 'routine'),
      optional      = coalesce(p.optional, false),
      note          = p.note,
      monthly_day   = p.monthly_day,
      cycle_days    = p.cycle_days,
      cycle_anchor  = coalesce(p.cycle_anchor, t.cycle_anchor),
      cycle_ends_at = case
                        when t.cycle_ends_at is null then p.cycle_ends_at
                        when p.cycle_ends_at is null then t.cycle_ends_at
                        when date_trunc('minute', t.cycle_ends_at) >= date_trunc('minute', p.cycle_ends_at) then t.cycle_ends_at
                        else p.cycle_ends_at
                      end,
      weekly_target = case when p.raw ? 'weekly_target' then p.weekly_target else t.weekly_target end,
      sort_order    = case when v_game.task_order_customized then t.sort_order else p.ord end,
      archived      = false
  from (
    select x.*, e.v as raw, (e.n - 1)::integer as ord
    from jsonb_array_elements(p_preset -> 'tasks') with ordinality as e(v, n)
    cross join lateral jsonb_to_record(e.v) as x(
      key text, title text, frequency text, category text, optional boolean, note text,
      monthly_day smallint, cycle_anchor date, cycle_days smallint, cycle_ends_at timestamp, weekly_target smallint)
  ) as p
  where t.game_id = p_game_id and t.preset_key = p.key;

  insert into public.tasks (
    user_id, game_id, preset_key, title, frequency, category, optional, hidden, note,
    monthly_day, cycle_anchor, cycle_days, cycle_ends_at, weekly_target, sort_order)
  select v_game.user_id, p_game_id, p.key, p.title, p.frequency, coalesce(p.category, 'routine'),
         coalesce(p.optional, false), coalesce(p.optional, false), p.note,
         p.monthly_day, p.cycle_anchor, p.cycle_days, p.cycle_ends_at, p.weekly_target,
         case when v_game.task_order_customized
              then v_next_order + (row_number() over (order by p.ord))::integer - 1
              else p.ord end
  from (
    select x.*, (e.n - 1)::integer as ord
    from jsonb_array_elements(p_preset -> 'tasks') with ordinality as e(v, n)
    cross join lateral jsonb_to_record(e.v) as x(
      key text, title text, frequency text, category text, optional boolean, note text,
      monthly_day smallint, cycle_anchor date, cycle_days smallint, cycle_ends_at timestamp, weekly_target smallint)
  ) as p
  where not exists (select 1 from public.tasks as t where t.game_id = p_game_id and t.preset_key = p.key);

  update public.tasks as t
  set archived = true
  where t.game_id = p_game_id
    and t.preset_key is not null
    and not t.archived
    and not exists (select 1 from jsonb_array_elements(p_preset -> 'tasks') as e(v) where e.v ->> 'key' = t.preset_key);

  -- ---------- Stamina meters ----------
  -- Normal meters first, so an overflow meter can point at the meter that must be full first
  for v_meter in
    select m.key, m.name, m.cap, m.minutes_per_point, m.fills_when_full_of_key, (e.n - 1)::integer as ord
    from jsonb_array_elements(p_preset -> 'meters') with ordinality as e(v, n)
    cross join lateral jsonb_to_record(e.v) as m(
      key text, name text, cap integer, minutes_per_point numeric, fills_when_full_of_key text)
    order by (m.fills_when_full_of_key is not null), e.n
  loop
    v_target := null;
    if v_meter.fills_when_full_of_key is not null then
      select id into v_target from public.stamina_meters
      where game_id = p_game_id and preset_key = v_meter.fills_when_full_of_key;
    end if;

    update public.stamina_meters
    set name = v_meter.name,
        cap = v_meter.cap,
        minutes_per_point = v_meter.minutes_per_point,
        sort_order = v_meter.ord,
        fills_when_full_of = v_target
    where game_id = p_game_id and preset_key = v_meter.key;

    if not found then
      insert into public.stamina_meters (user_id, game_id, preset_key, name, cap, minutes_per_point, sort_order, fills_when_full_of)
      values (v_game.user_id, p_game_id, v_meter.key, v_meter.name, v_meter.cap, v_meter.minutes_per_point, v_meter.ord, v_target);
    end if;
  end loop;

  -- Meters the PC helper keeps (preset_key 'helper:...', such as Realm Currency) aren't the preset's to remove
  delete from public.stamina_meters as m
  where m.game_id = p_game_id
    and (m.preset_key is null
         or (m.preset_key not like 'helper:%'
             and not exists (select 1 from jsonb_array_elements(p_preset -> 'meters') as e(v) where e.v ->> 'key' = m.preset_key)));

  -- ---------- The game itself, and the version, together ----------
  update public.games
  set name             = p_preset ->> 'name',
      server           = p_preset ->> 'server',
      timezone         = p_preset ->> 'timezone',
      daily_reset_time = (p_preset ->> 'daily_reset_time')::time,
      weekly_reset_day = (p_preset ->> 'weekly_reset_day')::smallint,
      preset_version   = v_version
  where id = p_game_id;

  return true;
end;
$$;

-- ---------- The sync itself ----------
-- The old four-argument version goes; the new one takes the same four first, so an old helper still works.
drop function public.sync_genshin(text, integer, integer, boolean);

-- Sets a meter from a synced value, unless it's what GachaCheck already expects (within a point). Lines the
-- refill up with "full in" the same way as before. Returns true when it saved something.
create or replace function public.apply_synced_meter(p_meter public.stamina_meters, p_value integer, p_full_in integer, p_now timestamptz)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secs numeric := p_meter.minutes_per_point * 60;
  v_expected integer;
  v_part numeric := 0;
begin
  if p_meter.current_value is not null and p_meter.value_recorded_at is not null then
    v_expected := case
      when p_meter.current_value >= p_meter.cap then p_meter.current_value
      else least(p_meter.cap, p_meter.current_value + floor(extract(epoch from p_now - p_meter.value_recorded_at) / v_secs)::integer)
    end;
    if abs(v_expected - p_value) <= 1 then
      update public.stamina_meters set confirmed_at = p_now where id = p_meter.id;
      return false;
    end if;
  end if;
  if p_full_in is not null and p_full_in > 0 and p_value < p_meter.cap then
    v_part := greatest(0, least(v_secs - 1, (p_meter.cap - p_value) * v_secs - p_full_in));
  end if;
  update public.stamina_meters
  set current_value = p_value, value_recorded_at = p_now - make_interval(secs => v_part), confirmed_at = p_now
  where id = p_meter.id;
  return true;
end;
$$;
revoke all on function public.apply_synced_meter(public.stamina_meters, integer, integer, timestamptz) from public, anon, authenticated;

-- Saves a timer. A ready time within two minutes of the saved one keeps the saved one, so HoYoLAB's
-- second-by-second countdown doesn't look like a new ready time (one Discord ping per ready time).
create or replace function public.apply_game_timer(p_user uuid, p_game uuid, p_key text, p_ready timestamptz, p_value integer, p_max integer, p_now timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old timestamptz;
begin
  select ready_at into v_old from public.game_timers where game_id = p_game and key = p_key;
  if v_old is not null and p_ready is not null
     and (abs(extract(epoch from p_ready - v_old)) <= 120 or (v_old <= p_now and p_ready <= p_now)) then
    p_ready := v_old;
  end if;
  insert into public.game_timers (user_id, game_id, key, ready_at, value, max, updated_at)
  values (p_user, p_game, p_key, p_ready, p_value, p_max, p_now)
  on conflict (game_id, key) do update
    set ready_at = excluded.ready_at, value = excluded.value, max = excluded.max, updated_at = excluded.updated_at;
end;
$$;
revoke all on function public.apply_game_timer(uuid, uuid, text, timestamptz, integer, integer, timestamptz) from public, anon, authenticated;

-- What the PC helper sends every 15 minutes. Everything after p_commissions is optional (older helpers
-- don't send it):
-- p_bosses_left, p_bosses_limit   weekly boss discounts left, of how many (remain_resin_discount_num / limit)
-- p_realm, p_realm_max, p_realm_full_in   Realm Currency now, its cap, and seconds until it's full
-- p_expeditions_out, p_expeditions_max, p_expeditions_back, p_expeditions_in
--                                 expeditions out, the most you can send, how many are back, seconds until the last is
-- p_transformer_in                seconds until the Transformer is ready (0 = ready; null = not unlocked)
-- Returns what it did: { resin, commissions, bosses, realm, timers } or { skipped: too_soon }.
create or replace function public.sync_genshin(
  p_key text, p_resin integer, p_full_in integer, p_commissions boolean,
  p_bosses_left integer default null, p_bosses_limit integer default null,
  p_realm integer default null, p_realm_max integer default null, p_realm_full_in integer default null,
  p_expeditions_out integer default null, p_expeditions_max integer default null,
  p_expeditions_back integer default null, p_expeditions_in integer default null,
  p_transformer_in integer default null)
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

  v_result := jsonb_build_object('resin', p_resin, 'commissions', v_done, 'bosses', v_bosses, 'realm', v_realm, 'at', v_now);
  update public.sync_keys set last_used_at = v_now, last_result = v_result where id = v_key.id;
  return v_result;
end;
$$;

revoke all on function public.sync_genshin(text, integer, integer, boolean, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.sync_genshin(text, integer, integer, boolean, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer) to anon, authenticated;
