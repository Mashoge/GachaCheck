-- G2-6: everything you save must point at things you own. The row-level rules already make every row
-- yours (user_id = you), but they didn't check that the game, task or meter a row points at was yours
-- too. Someone who somehow knew one of your task ids could, for example, save a tick against it and block
-- your own tick for that day. The end-to-end tests found this. Now the database itself refuses any row
-- whose owner differs from the owner of what it points at, whoever writes it.

-- Rows that point at someone else's game, task or meter can only have come from misuse: remove them first
delete from public.tasks c using public.games p where c.game_id = p.id and c.user_id <> p.user_id;
delete from public.completions c using public.tasks p where c.task_id = p.id and c.user_id <> p.user_id;
delete from public.stamina_meters c using public.games p where c.game_id = p.id and c.user_id <> p.user_id;
update public.stamina_meters c set fills_when_full_of = null
  from public.stamina_meters p where c.fills_when_full_of = p.id and c.user_id <> p.user_id;
delete from public.stamina_log c using public.stamina_meters p where c.meter_id = p.id and c.user_id <> p.user_id;
delete from public.events c using public.games p where c.game_id = p.id and c.user_id <> p.user_id;
delete from public.character_images c using public.games p where c.game_id = p.id and c.user_id <> p.user_id;
delete from public.game_story c using public.games p where c.game_id = p.id and c.user_id <> p.user_id;

-- Each parent can be pointed at together with its owner
alter table public.games          add constraint games_id_user_key          unique (id, user_id);
alter table public.tasks          add constraint tasks_id_user_key          unique (id, user_id);
alter table public.stamina_meters add constraint stamina_meters_id_user_key unique (id, user_id);

-- Children must share their parent's owner. Each old one-column link is swapped for a two-column one under
-- the same name, so the API still sees exactly one link between each pair of tables (two would make it
-- refuse to load games with their tasks). Deletes still cascade as before.
alter table public.tasks drop constraint tasks_game_id_fkey,
  add constraint tasks_game_id_fkey foreign key (game_id, user_id) references public.games (id, user_id) on delete cascade;
alter table public.completions drop constraint completions_task_id_fkey,
  add constraint completions_task_id_fkey foreign key (task_id, user_id) references public.tasks (id, user_id) on delete cascade;
alter table public.stamina_meters drop constraint stamina_meters_game_id_fkey,
  add constraint stamina_meters_game_id_fkey foreign key (game_id, user_id) references public.games (id, user_id) on delete cascade;
alter table public.stamina_meters drop constraint stamina_meters_fills_when_full_of_fkey,
  add constraint stamina_meters_fills_when_full_of_fkey foreign key (fills_when_full_of, user_id) references public.stamina_meters (id, user_id) on delete cascade;
alter table public.stamina_log drop constraint stamina_log_meter_id_fkey,
  add constraint stamina_log_meter_id_fkey foreign key (meter_id, user_id) references public.stamina_meters (id, user_id) on delete cascade;
alter table public.events drop constraint events_game_id_fkey,
  add constraint events_game_id_fkey foreign key (game_id, user_id) references public.games (id, user_id) on delete cascade;
alter table public.character_images drop constraint character_images_game_id_fkey,
  add constraint character_images_game_id_fkey foreign key (game_id, user_id) references public.games (id, user_id) on delete cascade;
alter table public.game_story drop constraint game_story_game_id_fkey,
  add constraint game_story_game_id_fkey foreign key (game_id, user_id) references public.games (id, user_id) on delete cascade;
