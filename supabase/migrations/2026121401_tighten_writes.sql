-- Tighten direct table writes and RPC grants. Idempotent: safe to run more than once.
-- Requires 2026121101_secure_results.sql.
--
-- 1. score_submissions is an audit log written by submit_score() (security definer, runs as owner).
--    The old "own insert" policy let any signed-in user add rows directly, bypassing run tickets.
drop policy if exists "submissions own insert" on public.score_submissions;
revoke insert, update, delete on public.score_submissions from anon, authenticated;

-- 2. Supabase grants EXECUTE on new public functions to anon by default. These need a signed-in user.
revoke all on function public.my_friends() from public, anon;
revoke all on function public.search_players(text) from public, anon;
revoke all on function public.admin_site_stats(integer) from public, anon;
grant execute on function public.my_friends() to authenticated;
grant execute on function public.search_players(text) to authenticated;
grant execute on function public.admin_site_stats(integer) to authenticated;

-- 3. Anonymous visit counters: only accept plausible values so random paths can't grow the table forever.
create or replace function public.track_view(p_path text, p_referrer_host text, p_device text) returns void
language sql security definer set search_path = public as $$
  insert into public.page_views(day, path, referrer_host, device_class, views)
  select (now() at time zone 'utc')::date, left(coalesce(p_path, '/'), 64),
         left(lower(coalesce(p_referrer_host, '')), 80),
         case when p_device in ('desktop','phone','tablet','app') then p_device else 'desktop' end, 1
  where coalesce(p_path, '/') ~ '^/[^[:cntrl:]]{0,63}$'
    and coalesce(p_referrer_host, '') ~ '^[A-Za-z0-9.-]{0,80}$'
    and (select count(*) from public.page_views where day = (now() at time zone 'utc')::date) < 5000
  on conflict (day, path, referrer_host, device_class) do update set views = page_views.views + 1
$$;

create or replace function public.track_game_start(p_mode text) returns void
language sql security definer set search_path = public as $$
  insert into public.game_starts(day, mode, starts)
  select (now() at time zone 'utc')::date, left(coalesce(p_mode, 'unknown'), 40), 1
  where coalesce(p_mode, 'unknown') ~ '^[a-z0-9-]{1,40}$'
    and (select count(*) from public.game_starts where day = (now() at time zone 'utc')::date) < 200
  on conflict (day, mode) do update set starts = game_starts.starts + 1
$$;
