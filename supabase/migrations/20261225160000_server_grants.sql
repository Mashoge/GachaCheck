-- G2-7 and G2-12: say who may use the new tables and functions, like every other migration does, instead of
-- relying on the project granting it by default. Without this, a project that doesn't would refuse the
-- collector's run reports, and the failure alerts would quietly never fire.

revoke all on public.collector_runs from public, anon, authenticated;
grant select, insert, delete on public.collector_runs to service_role;

-- Used by a check on play_sessions, so whoever saves a session needs it
revoke all on function public.short_labels(text[]) from public, anon;
grant execute on function public.short_labels(text[]) to authenticated, service_role;
