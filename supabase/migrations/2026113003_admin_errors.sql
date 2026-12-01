-- High Noon Showdown: admin dashboard, leaderboard bans, client error reports.
-- Idempotent: safe to run more than once. Requires 2026113001_site_upgrades.sql (hn_admin_id(), leaderboards, stats).

-- ─── admin check ───────────────────────────────────────────────────────────────────────────────
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and auth.uid() = public.hn_admin_id()
$$;

-- ─── leaderboard bans ("banned" flag lives in its own table so players cannot clear it) ────────
create table if not exists public.leaderboard_bans (
  user_id uuid primary key references auth.users(id) on delete cascade,
  reason text not null default '' check (char_length(reason) <= 200),
  created_at timestamptz not null default now()
);
alter table public.leaderboard_bans enable row level security; -- no policies: admin RPCs only

create or replace function public.hn_is_banned(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.leaderboard_bans b where b.user_id = p_user)
$$;

-- leaderboard(): same contract as before, banned users excluded from every board.
create or replace function public.leaderboard(p_mode text, p_period text default 'all')
returns table(rank bigint, user_id uuid, display_name text, value numeric, is_me boolean)
language plpgsql stable security definer set search_path = public as $$
declare
  key text := case p_period when 'week' then 'w' || to_char(now() at time zone 'utc', 'IYYY-IW') else 'all' end;
  lower_better boolean := public.hn_lower_is_better(p_mode);
begin
  if p_period = 'daily' then
    return query with ranked as (
      select row_number() over (order by case when d.mode = 'quick-draw' then d.value else -d.value end, d.created_at) as r, d.user_id, d.display_name, d.value
      from public.daily_results d
      where d.day = (now() at time zone 'utc')::date
        and not exists (select 1 from public.leaderboard_bans b where b.user_id = d.user_id))
    select r, ranked.user_id, ranked.display_name, ranked.value, ranked.user_id = auth.uid() from ranked
    where r <= 50 or ranked.user_id = auth.uid() order by r;
  elsif p_mode = 'ironyard-rating' then
    return query with ranked as (
      select row_number() over (order by g.rating desc, g.updated_at) as r, g.user_id, public.hn_display_name(g.user_id) as display_name, g.rating::numeric as value
      from public.ratings g
      where g.games > 0 and (p_period <> 'week' or g.last_match_at > now() - interval '7 days')
        and not exists (select 1 from public.leaderboard_bans b where b.user_id = g.user_id))
    select r, ranked.user_id, ranked.display_name, ranked.value, ranked.user_id = auth.uid() from ranked
    where r <= 50 or ranked.user_id = auth.uid() order by r;
  else
    return query with ranked as (
      select row_number() over (order by case when lower_better then e.value else -e.value end, e.updated_at) as r, e.user_id, e.display_name, e.value
      from public.leaderboard_entries e
      where e.mode = p_mode and e.period = key
        and not exists (select 1 from public.leaderboard_bans b where b.user_id = e.user_id))
    select r, ranked.user_id, ranked.display_name, ranked.value, ranked.user_id = auth.uid() from ranked
    where r <= 50 or ranked.user_id = auth.uid() order by r;
  end if;
end $$;

create or replace function public.admin_set_ban(p_user uuid, p_banned boolean, p_reason text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_banned then
    insert into public.leaderboard_bans(user_id, reason) values (p_user, left(coalesce(p_reason, ''), 200))
    on conflict (user_id) do update set reason = excluded.reason;
  else
    delete from public.leaderboard_bans where user_id = p_user;
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_delete_entry(p_user uuid, p_mode text, p_period text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_mode = 'daily' then
    delete from public.daily_results where user_id = p_user and day = (now() at time zone 'utc')::date;
  elsif p_mode = 'ironyard-rating' then
    update public.ratings set rating = 1000, peak = 1000, games = 0, wins = 0, losses = 0 where user_id = p_user;
  else
    delete from public.leaderboard_entries where user_id = p_user and mode = p_mode and period = p_period;
  end if;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'deleted', n);
end $$;

-- ─── client error reports (no user id, no IP; URL is origin + path only) ───────────────────────
create table if not exists public.error_reports (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  message text not null check (char_length(message) <= 300),
  stack text not null default '' check (char_length(stack) <= 2000),
  url text not null default '' check (char_length(url) <= 200),
  ua text not null default '' check (char_length(ua) <= 200),
  version text not null default '' check (char_length(version) <= 20),
  mode text not null default '' check (char_length(mode) <= 40),
  count integer not null default 1
);
create unique index if not exists error_reports_dedupe on public.error_reports(message, version, mode);
create index if not exists error_reports_recent on public.error_reports(last_seen desc);
alter table public.error_reports enable row level security; -- no policies: RPCs only

-- Global rate limit (no per-IP tracking): at most 200 reports per hour across the whole site.
create table if not exists public.error_report_rate (
  hour timestamptz primary key,
  n integer not null default 0
);
alter table public.error_report_rate enable row level security;

create or replace function public.report_error(p_message text, p_stack text, p_url text, p_ua text, p_version text, p_mode text) returns void
language plpgsql security definer set search_path = public as $$
declare h timestamptz := date_trunc('hour', now()); used integer;
begin
  if char_length(coalesce(p_message, '')) > 2000 or char_length(coalesce(p_stack, '')) > 8000 then return; end if;
  insert into public.error_report_rate(hour, n) values (h, 1)
    on conflict (hour) do update set n = error_report_rate.n + 1 returning n into used;
  if used > 200 then return; end if;
  delete from public.error_report_rate where hour < now() - interval '1 day';
  insert into public.error_reports(message, stack, url, ua, version, mode)
  values (left(coalesce(nullif(p_message, ''), 'Unknown error'), 300), left(coalesce(p_stack, ''), 2000), left(coalesce(p_url, ''), 200),
          left(coalesce(p_ua, ''), 200), left(coalesce(p_version, ''), 20), left(coalesce(p_mode, ''), 40))
  on conflict (message, version, mode) do update set count = error_reports.count + 1, last_seen = now(),
    stack = excluded.stack, url = excluded.url, ua = excluded.ua;
  -- keep the table small
  delete from public.error_reports where last_seen < now() - interval '90 days';
end $$;

-- ─── admin dashboard ───────────────────────────────────────────────────────────────────────────
create or replace function public.admin_dashboard(p_days integer default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare since date := (now() at time zone 'utc')::date - greatest(1, least(p_days, 365));
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'views_by_day', (select coalesce(jsonb_agg(x order by x.day), '[]') from (select day, sum(views) as views from public.page_views where day >= since group by day) x),
    'starts_by_day', (select coalesce(jsonb_agg(x order by x.day), '[]') from (select day, sum(starts) as starts from public.game_starts where day >= since group by day) x),
    'starts_by_mode', (select coalesce(jsonb_agg(x order by x.starts desc), '[]') from (select mode, sum(starts) as starts from public.game_starts where day >= since group by mode) x),
    'top_scores', (select coalesce(jsonb_agg(x order by x.mode, x.r), '[]') from (
        select e.mode, e.period, e.user_id, e.display_name, e.value, public.hn_is_banned(e.user_id) as banned,
               row_number() over (partition by e.mode order by case when public.hn_lower_is_better(e.mode) then e.value else -e.value end, e.updated_at) as r
        from public.leaderboard_entries e where e.period = 'all') x where x.r <= 5),
    'errors', (select coalesce(jsonb_agg(x order by x.last_seen desc), '[]') from (
        select id, created_at, last_seen, message, stack, url, ua, version, mode, count from public.error_reports order by last_seen desc limit 50) x),
    'bans', (select coalesce(jsonb_agg(x order by x.created_at desc), '[]') from (
        select b.user_id, public.hn_display_name(b.user_id) as display_name, b.reason, b.created_at from public.leaderboard_bans b) x),
    'players', (select count(*) from public.profiles));
end $$;

-- ─── grants ────────────────────────────────────────────────────────────────────────────────────
revoke all on function public.report_error(text, text, text, text, text, text) from public;
grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.report_error(text, text, text, text, text, text) to anon, authenticated;
grant execute on function public.leaderboard(text, text) to anon, authenticated;
revoke all on function public.admin_dashboard(integer) from public, anon;
revoke all on function public.admin_set_ban(uuid, boolean, text) from public, anon;
revoke all on function public.admin_delete_entry(uuid, text, text) from public, anon;
grant execute on function public.admin_dashboard(integer) to authenticated;
grant execute on function public.admin_set_ban(uuid, boolean, text) to authenticated;
grant execute on function public.admin_delete_entry(uuid, text, text) to authenticated;
revoke all on function public.hn_is_banned(uuid) from public, anon, authenticated;
