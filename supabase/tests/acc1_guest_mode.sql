-- ACC-1 guest mode. Run in the Supabase SQL Editor: everything happens in one transaction and is rolled
-- back. Each check raises an exception when it fails; "ACC-1 guest mode: all checks passed" means it worked.
begin;

-- Two guests that are long idle, one with a recent session, and one that is new
insert into auth.users (id, aud, role, is_anonymous, created_at, last_sign_in_at) values
  ('a0000000-0000-4000-8000-00000000000b', 'authenticated', 'authenticated', true, now() - interval '30 days', now() - interval '30 days'),
  ('a0000000-0000-4000-8000-00000000000c', 'authenticated', 'authenticated', true, now() - interval '30 days', now() - interval '30 days'),
  ('a0000000-0000-4000-8000-00000000000d', 'authenticated', 'authenticated', true, now() - interval '1 day', now() - interval '1 day');
insert into auth.sessions (id, user_id, created_at, updated_at)
  values (gen_random_uuid(), 'a0000000-0000-4000-8000-00000000000c', now() - interval '30 days', now() - interval '2 days');

do $$
declare
  v_count int;
begin
  -- Guests are never in the reminder job's list
  if exists (select 1 from public.account_user_ids() id where id::text like 'a0000000-%') then
    raise exception 'account_user_ids lists a guest';
  end if;

  -- Only the idle guest goes; one with a recent session and a new one stay
  v_count := public.delete_idle_guests();
  if exists (select 1 from auth.users where id = 'a0000000-0000-4000-8000-00000000000b') then
    raise exception 'the idle guest was not deleted';
  end if;
  if (select count(*) from auth.users where id in ('a0000000-0000-4000-8000-00000000000c', 'a0000000-0000-4000-8000-00000000000d')) <> 2 then
    raise exception 'an active or new guest was deleted';
  end if;

  -- New users may only be guests
  begin
    insert into auth.users (id, aud, role, email, is_anonymous) values (gen_random_uuid(), 'authenticated', 'authenticated', 'someone@example.com', false);
    raise exception 'an email account was created';
  exception when insufficient_privilege then null;
  end;

  raise notice 'ACC-1 guest mode: all checks passed';
end
$$;

rollback;
