-- ACC-1: guest mode. "Continue as guest" signs in with a Supabase anonymous account: no email or password,
-- the same row-level security as everyone else, and only that browser holds its session.
--
-- What guests can't do:
--   * upload pictures (Storage stays for accounts, so a deleted guest never leaves files behind)
--   * make helper keys (the PC helper syncs one real account)
--   * get Discord reminders: the reminder job only sends for accounts (account_user_ids below)
-- Leaving guest mode deletes the guest and everything it made (every table cascades from auth.users), and
-- guests unused for 7 days are deleted by the reminder job (delete_idle_guests below).

-- ---------- Who is a guest ----------
create or replace function public.is_guest() returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
$$;

comment on function public.is_guest() is 'ACC-1: true when the caller signed in as a guest (Supabase anonymous sign-in).';

-- ---------- Pictures are for accounts ----------
drop policy if exists "Owner uploads own character art" on storage.objects;
create policy "Owner uploads own character art" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'character-art' and (storage.foldername(name))[1] = (select auth.uid())::text
              and not (select public.is_guest()));

drop policy if exists "Owner updates own character art" on storage.objects;
create policy "Owner updates own character art" on storage.objects
  for update to authenticated
  using (bucket_id = 'character-art' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'character-art' and (storage.foldername(name))[1] = (select auth.uid())::text
              and not (select public.is_guest()));

-- ---------- Helper keys are for accounts ----------
create or replace function public.sync_keys_no_guests() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if public.is_guest() then
    raise exception 'Automatic updates need an account. Sign in to make a helper key.' using errcode = '42501';
  end if;
  return new;
end
$$;

drop trigger if exists sync_keys_no_guests on public.sync_keys;
create trigger sync_keys_no_guests before insert on public.sync_keys
  for each row execute function public.sync_keys_no_guests();

-- ---------- Leaving guest mode ----------
create or replace function public.leave_guest() returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Only ever the caller, and only a guest: an account can't delete itself this way
  delete from auth.users where id = auth.uid() and is_anonymous;
end
$$;

revoke all on function public.leave_guest() from public, anon;
grant execute on function public.leave_guest() to authenticated;
comment on function public.leave_guest() is 'ACC-1: deletes the calling guest and everything it made. Does nothing for an account.';

-- ---------- For the reminder job (service role only) ----------
create or replace function public.account_user_ids() returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from auth.users where not coalesce(is_anonymous, false)
$$;

revoke all on function public.account_user_ids() from public, anon, authenticated;
grant execute on function public.account_user_ids() to service_role;
comment on function public.account_user_ids() is 'ACC-1: users who are not guests. The reminder job only sends to these.';

create or replace function public.delete_idle_guests(p_idle interval default interval '7 days') returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cutoff timestamptz := now() - p_idle;
  v_count  integer;
begin
  delete from auth.users u
  where u.is_anonymous
    and u.created_at < v_cutoff
    and coalesce(u.last_sign_in_at, u.created_at) < v_cutoff
    and not exists (
      select 1 from auth.sessions s
      where s.user_id = u.id
        and (s.updated_at > v_cutoff or (s.refreshed_at is not null and (s.refreshed_at at time zone 'UTC') > v_cutoff))
    );
  get diagnostics v_count = row_count;
  return v_count;
end
$$;

revoke all on function public.delete_idle_guests(interval) from public, anon, authenticated;
grant execute on function public.delete_idle_guests(interval) to service_role;
comment on function public.delete_idle_guests(interval) is
  'ACC-1: deletes guests with no sign-in or session activity for p_idle (7 days by default). Run by the reminder job.';

-- ---------- No new accounts, only guests ----------
-- Guests need Supabase's "Allow new users to sign up" turned on, which would also let anyone create an
-- email account through the API. GachaCheck has one account and no sign-up screen, so new users may only be
-- guests. (To add an account later, drop this trigger first.)
create or replace function public.only_guest_signups() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not coalesce(new.is_anonymous, false) then
    raise exception 'GachaCheck is not taking new accounts. Continue as a guest instead.' using errcode = '42501';
  end if;
  return new;
end
$$;

drop trigger if exists only_guest_signups on auth.users;
create trigger only_guest_signups before insert on auth.users
  for each row execute function public.only_guest_signups();
