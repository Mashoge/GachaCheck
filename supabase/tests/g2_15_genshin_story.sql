-- G2-15: the Archon Quest progress and exploration that public.sync_genshin keeps from HoYoLAB.
--
-- Run in the Supabase SQL Editor (paste the whole file, click Run). Needs an account with a Genshin Impact
-- game. Everything happens in one transaction that is rolled back at the end, so nothing of yours changes.
-- It finishes with a results table: every row should show pass = true.
begin;

create temp table g215 (n int, scenario text, expected text, got text, pass boolean) on commit drop;
create function pg_temp.check(n int, scenario text, expected text, got text) returns void language sql as $$
  insert into g215 values (n, scenario, expected, coalesce(got, '(nothing)'), coalesce(got, '(nothing)') = expected)
$$;

do $$
declare
  v_user  uuid;
  v_game  public.games;
  v_key   text := 'gcs_' || repeat('cd', 32);
  v_kid   uuid;
  v_res   jsonb;
  v_row   public.game_story;
  v_story jsonb := '{"quests":[{"num":"Chapter VII: Act VII","title":"To a Dawn Unstained","status":"StatusOngoing"}],"all_main_done":false}';
begin
  select * into v_game from public.games g
  where g.preset_id = 'genshin' and exists (select 1 from auth.users u where u.id = g.user_id and not coalesce(u.is_anonymous, false))
  order by g.created_at limit 1;
  if v_game.id is null then raise exception 'Use an account with a Genshin Impact game to run this test.'; end if;
  v_user := v_game.user_id;

  delete from public.game_story where game_id = v_game.id;
  insert into public.sync_keys (user_id, label, key_hash, key_hint) values (v_user, 'ZZ G2-15', encode(sha256(convert_to(v_key, 'UTF8')), 'hex'), 'cdcd') returning id into v_kid;

  -- 1. A helper that sends no story leaves the Story panel alone
  v_res := public.sync_genshin(v_key, 110, 720, false);
  perform pg_temp.check(1, 'no story sent: nothing saved', 'not_sent false', (v_res ->> 'story') || ' ' || exists (select 1 from public.game_story where game_id = v_game.id)::text);

  -- 2. The story starts the panel (on, no step of yours yet) and keeps what HoYoLAB showed
  update public.sync_keys set last_used_at = null where id = v_kid;
  v_res := public.sync_genshin(v_key, 110, 720, false, p_story => v_story);
  select * into v_row from public.game_story where game_id = v_game.id;
  perform pg_temp.check(2, 'story saved, panel on', 'saved on', (v_res ->> 'story') || ' ' || v_row.status);
  perform pg_temp.check(3, 'quest title kept', 'To a Dawn Unstained', v_row.hoyolab -> 'quests' -> 0 ->> 'title');
  perform pg_temp.check(4, 'your own step untouched', '(nothing)', coalesce(v_row.step_key, '(nothing)'));

  -- 3. Exploration (as percents) is kept beside the story, rounded to one decimal; your numbers stay yours
  update public.game_story set step_key = 'g7-6', exploration = '{"Mondstadt":{"v":90}}', status = 'off' where game_id = v_game.id;
  update public.sync_keys set last_used_at = null where id = v_kid;
  perform public.sync_genshin(v_key, 110, 720, false, p_exploration => '{"Mondstadt":100,"Nod Krai":72.44}');
  select * into v_row from public.game_story where game_id = v_game.id;
  perform pg_temp.check(5, 'exploration kept, story too', '72.4 To a Dawn Unstained',
    (v_row.hoyolab -> 'exploration' -> 'Nod Krai' ->> 'v') || ' ' || (v_row.hoyolab -> 'quests' -> 0 ->> 'title'));
  perform pg_temp.check(6, 'your step, numbers and "hidden" stay as they were', 'g7-6 90 off',
    v_row.step_key || ' ' || (v_row.exploration -> 'Mondstadt' ->> 'v') || ' ' || v_row.status);

  -- 4. Anything out of shape is refused, and nothing else is saved with it
  update public.sync_keys set last_used_at = null where id = v_kid;
  begin
    perform public.sync_genshin(v_key, 110, 720, false, p_exploration => '{"Mondstadt":140}');
    perform pg_temp.check(7, 'exploration over 100 refused', 'refused', 'accepted');
  exception when others then
    perform pg_temp.check(7, 'exploration over 100 refused', 'refused', 'refused');
  end;
  begin
    perform public.sync_genshin(v_key, 110, 720, false, p_exploration => '{"Mondstadt":"lots"}');
    perform pg_temp.check(8, 'exploration that is not a number refused', 'refused', 'accepted');
  exception when others then
    perform pg_temp.check(8, 'exploration that is not a number refused', 'refused', 'refused');
  end;
  begin
    perform public.sync_genshin(v_key, 110, 720, false, p_story => '{"quests":"Act VII"}');
    perform pg_temp.check(9, 'story without a quest list refused', 'refused', 'accepted');
  exception when others then
    perform pg_temp.check(9, 'story without a quest list refused', 'refused', 'refused');
  end;
end
$$;

select * from g215 order by n;
rollback;
