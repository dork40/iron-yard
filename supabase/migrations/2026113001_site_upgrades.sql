-- High Noon Showdown site upgrades: accounts, cloud sync, leaderboards, daily challenge,
-- Iron Yard ranked rating, privacy-friendly visit stats.
-- Idempotent: safe to run more than once in the Supabase SQL editor.
--
-- >>> BEFORE RUNNING: replace ADMIN_USER_ID below (one place, in public.hn_admin_id()) with the
-- >>> auth.users.id (uuid) of the account that may read /#stats. Until then nobody can read stats.

-- ─── admin ─────────────────────────────────────────────────────────────────────────────────────
create or replace function public.hn_admin_id() returns uuid
language sql immutable as $$
  -- ADMIN_USER_ID: paste your auth user uuid here, e.g. select '6c0c...-...'::uuid
  select '00000000-0000-0000-0000-000000000000'::uuid
$$;

-- ─── profiles + synced data ────────────────────────────────────────────────────────────────────
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Unnamed Drifter' check (char_length(display_name) between 1 and 24),
  avatar_color text not null default '#e0662e' check (avatar_color ~ '^#[0-9a-fA-F]{6}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
drop policy if exists "profiles readable" on public.profiles;
create policy "profiles readable" on public.profiles for select using (true);
drop policy if exists "profiles insert own" on public.profiles;
create policy "profiles insert own" on public.profiles for insert with check (auth.uid() = id);
drop policy if exists "profiles update own" on public.profiles;
create policy "profiles update own" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);

create table if not exists public.player_data (
  user_id uuid primary key references auth.users(id) on delete cascade,
  stats jsonb not null default '{}'::jsonb,
  profile jsonb not null default '{}'::jsonb,
  skins jsonb not null default '{}'::jsonb,
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint player_data_size check (pg_column_size(stats) + pg_column_size(profile) + pg_column_size(skins) + pg_column_size(settings) < 65536)
);
alter table public.player_data enable row level security;
drop policy if exists "player_data own select" on public.player_data;
create policy "player_data own select" on public.player_data for select using (auth.uid() = user_id);
drop policy if exists "player_data own insert" on public.player_data;
create policy "player_data own insert" on public.player_data for insert with check (auth.uid() = user_id);
drop policy if exists "player_data own update" on public.player_data;
create policy "player_data own update" on public.player_data for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ─── Iron Yard ranked rating ───────────────────────────────────────────────────────────────────
create table if not exists public.ratings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  rating integer not null default 1000 check (rating between 0 and 4000),
  peak integer not null default 1000,
  games integer not null default 0,
  wins integer not null default 0,
  losses integer not null default 0,
  last_match_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.ratings enable row level security;
drop policy if exists "ratings readable" on public.ratings;
create policy "ratings readable" on public.ratings for select using (true);
-- No insert/update policy: ratings only change through record_ranked_match().

-- ─── leaderboards ──────────────────────────────────────────────────────────────────────────────
-- Raw submissions (audit log). Users may insert only their own rows; values are range-checked.
create table if not exists public.score_submissions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  mode text not null,
  value numeric not null,
  daily_day date,
  created_at timestamptz not null default now(),
  constraint score_mode_known check (mode in ('quick-draw','ghost','word-duel','trail-trace','bottle-shot','rps-streak','series-wins','ironyard-rating','aim-trainer')),
  constraint score_plausible check (
    case mode
      when 'quick-draw' then value between 100 and 5000      -- human reaction floor ~100 ms
      when 'ghost' then value between 100 and 5000
      when 'word-duel' then value between 150 and 10000
      when 'trail-trace' then value between 0 and 100        -- accuracy %
      when 'bottle-shot' then value between -1200 and 1200   -- 120 bottles x 10 max
      when 'rps-streak' then value between 0 and 500
      when 'series-wins' then value between 0 and 100000
      when 'ironyard-rating' then value between 0 and 4000
      when 'aim-trainer' then value between 0 and 200000
      else false end)
);
create index if not exists score_submissions_user_mode on public.score_submissions(user_id, mode, created_at desc);
alter table public.score_submissions enable row level security;
drop policy if exists "submissions own insert" on public.score_submissions;
create policy "submissions own insert" on public.score_submissions for insert with check (auth.uid() = user_id);
drop policy if exists "submissions own select" on public.score_submissions;
create policy "submissions own select" on public.score_submissions for select using (auth.uid() = user_id);

-- Best value per user, mode and period ('all', 'w2026-48' ISO week, or 'd2026-11-30' daily).
create table if not exists public.leaderboard_entries (
  user_id uuid not null references auth.users(id) on delete cascade,
  mode text not null,
  period text not null check (period ~ '^(all|w[0-9]{4}-[0-9]{2}|d[0-9]{4}-[0-9]{2}-[0-9]{2})$'),
  value numeric not null,
  display_name text not null default 'Unnamed Drifter',
  updated_at timestamptz not null default now(),
  primary key (user_id, mode, period)
);
create index if not exists leaderboard_entries_rank on public.leaderboard_entries(mode, period, value);
alter table public.leaderboard_entries enable row level security;
drop policy if exists "leaderboard readable" on public.leaderboard_entries;
create policy "leaderboard readable" on public.leaderboard_entries for select using (true);
-- Writes only through submit_score() (security definer).

create table if not exists public.submit_rate (
  user_id uuid not null references auth.users(id) on delete cascade,
  mode text not null,
  last_at timestamptz not null default now(),
  primary key (user_id, mode)
);
alter table public.submit_rate enable row level security;

-- Daily challenge: exactly one counted attempt per user per UTC day (primary key).
create table if not exists public.daily_results (
  day date not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  mode text not null check (mode in ('quick-draw','bottle-shot','trail-trace')),
  value numeric not null,
  display_name text not null default 'Unnamed Drifter',
  created_at timestamptz not null default now(),
  primary key (day, user_id),
  constraint daily_plausible check (case mode when 'quick-draw' then value between 100 and 5000 when 'bottle-shot' then value between -1200 and 1200 else value between 0 and 1000 end)
);
create index if not exists daily_results_day on public.daily_results(day, mode, value);
alter table public.daily_results enable row level security;
drop policy if exists "daily readable" on public.daily_results;
create policy "daily readable" on public.daily_results for select using (true);

create or replace function public.hn_lower_is_better(p_mode text) returns boolean
language sql immutable as $$ select p_mode in ('quick-draw','ghost','word-duel') $$;

create or replace function public.hn_display_name(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select display_name from public.profiles where id = p_user), 'Unnamed Drifter')
$$;

create or replace function public.hn_upsert_best(p_user uuid, p_mode text, p_period text, p_value numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.leaderboard_entries(user_id, mode, period, value, display_name)
  values (p_user, p_mode, p_period, p_value, public.hn_display_name(p_user))
  on conflict (user_id, mode, period) do update
    set value = case when public.hn_lower_is_better(p_mode) then least(leaderboard_entries.value, excluded.value) else greatest(leaderboard_entries.value, excluded.value) end,
        display_name = excluded.display_name,
        updated_at = case when (public.hn_lower_is_better(p_mode) and excluded.value < leaderboard_entries.value) or (not public.hn_lower_is_better(p_mode) and excluded.value > leaderboard_entries.value) then now() else leaderboard_entries.updated_at end;
end $$;

-- submit_score: validates, rate-limits (one submission per mode per 10 s), logs, and keeps bests.
create or replace function public.submit_score(p_mode text, p_value numeric) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  last timestamptz;
  wk text := 'w' || to_char(now() at time zone 'utc', 'IYYY-IW');
begin
  if uid is null then raise exception 'sign in required' using errcode = '42501'; end if;
  if p_mode = 'ironyard-rating' then raise exception 'rating is recorded by record_ranked_match' using errcode = '22023'; end if;
  select last_at into last from public.submit_rate where user_id = uid and mode = p_mode;
  if last is not null and last > now() - interval '10 seconds' then
    return jsonb_build_object('ok', false, 'reason', 'rate_limited');
  end if;
  insert into public.submit_rate(user_id, mode, last_at) values (uid, p_mode, now())
    on conflict (user_id, mode) do update set last_at = now();
  insert into public.score_submissions(user_id, mode, value) values (uid, p_mode, p_value); -- check constraints reject implausible values
  perform public.hn_upsert_best(uid, p_mode, 'all', p_value);
  perform public.hn_upsert_best(uid, p_mode, wk, p_value);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.submit_daily(p_mode text, p_value numeric) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  today date := (now() at time zone 'utc')::date;
  expected text := (array['quick-draw','bottle-shot','trail-trace'])[((today - date '2026-01-01') % 3 + 3) % 3 + 1];
begin
  if uid is null then raise exception 'sign in required' using errcode = '42501'; end if;
  if p_mode <> expected then return jsonb_build_object('ok', false, 'reason', 'wrong_mode'); end if;
  insert into public.daily_results(day, user_id, mode, value, display_name)
    values (today, uid, p_mode, p_value, public.hn_display_name(uid))
    on conflict (day, user_id) do nothing;
  if not found then return jsonb_build_object('ok', false, 'reason', 'already_played'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- leaderboard(): top 50 plus the caller's own rank. p_period: 'all' | 'week' | 'daily'.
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
      from public.daily_results d where d.day = (now() at time zone 'utc')::date)
    select r, ranked.user_id, ranked.display_name, ranked.value, ranked.user_id = auth.uid() from ranked
    where r <= 50 or ranked.user_id = auth.uid() order by r;
  elsif p_mode = 'ironyard-rating' then
    return query with ranked as (
      select row_number() over (order by g.rating desc, g.updated_at) as r, g.user_id, public.hn_display_name(g.user_id) as display_name, g.rating::numeric as value
      from public.ratings g where g.games > 0 and (p_period <> 'week' or g.last_match_at > now() - interval '7 days'))
    select r, ranked.user_id, ranked.display_name, ranked.value, ranked.user_id = auth.uid() from ranked
    where r <= 50 or ranked.user_id = auth.uid() order by r;
  else
    return query with ranked as (
      select row_number() over (order by case when lower_better then e.value else -e.value end, e.updated_at) as r, e.user_id, e.display_name, e.value
      from public.leaderboard_entries e where e.mode = p_mode and e.period = key)
    select r, ranked.user_id, ranked.display_name, ranked.value, ranked.user_id = auth.uid() from ranked
    where r <= 50 or ranked.user_id = auth.uid() order by r;
  end if;
end $$;

-- record_ranked_match(): Elo, K=32, against a fixed bot rating per bot skill. At most one per 20 s.
create or replace function public.record_ranked_match(p_result numeric, p_bot_rating integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  cur public.ratings;
  expected numeric;
  next_rating integer;
begin
  if uid is null then raise exception 'sign in required' using errcode = '42501'; end if;
  if p_result not in (0, 0.5, 1) then raise exception 'result must be 0, 0.5 or 1' using errcode = '22023'; end if;
  if p_bot_rating not in (800, 1000, 1200, 1400) then raise exception 'unknown bot rating' using errcode = '22023'; end if;
  insert into public.ratings(user_id) values (uid) on conflict (user_id) do nothing;
  select * into cur from public.ratings where user_id = uid for update;
  if cur.last_match_at is not null and cur.last_match_at > now() - interval '20 seconds' then
    return jsonb_build_object('ok', false, 'reason', 'rate_limited', 'rating', cur.rating);
  end if;
  expected := 1 / (1 + power(10::numeric, (p_bot_rating - cur.rating) / 400.0));
  next_rating := greatest(0, least(4000, round(cur.rating + 32 * (p_result - expected))));
  update public.ratings set rating = next_rating, peak = greatest(peak, next_rating), games = games + 1,
    wins = wins + (p_result = 1)::int, losses = losses + (p_result = 0)::int, last_match_at = now(), updated_at = now()
  where user_id = uid;
  return jsonb_build_object('ok', true, 'rating', next_rating, 'delta', next_rating - cur.rating);
end $$;

-- ─── privacy-friendly visit stats (no cookies, no IPs, no user ids) ────────────────────────────
create table if not exists public.page_views (
  day date not null default (now() at time zone 'utc')::date,
  path text not null check (char_length(path) <= 64),
  referrer_host text not null default '' check (char_length(referrer_host) <= 80),
  device_class text not null default 'desktop' check (device_class in ('desktop','phone','tablet','app')),
  views integer not null default 0,
  primary key (day, path, referrer_host, device_class)
);
alter table public.page_views enable row level security; -- no policies: only the RPCs below touch it

create table if not exists public.game_starts (
  day date not null default (now() at time zone 'utc')::date,
  mode text not null check (char_length(mode) <= 40),
  starts integer not null default 0,
  primary key (day, mode)
);
alter table public.game_starts enable row level security;

create or replace function public.track_view(p_path text, p_referrer_host text, p_device text) returns void
language sql security definer set search_path = public as $$
  insert into public.page_views(day, path, referrer_host, device_class, views)
  values ((now() at time zone 'utc')::date, left(coalesce(p_path, '/'), 64), left(lower(coalesce(p_referrer_host, '')), 80),
          case when p_device in ('desktop','phone','tablet','app') then p_device else 'desktop' end, 1)
  on conflict (day, path, referrer_host, device_class) do update set views = page_views.views + 1
$$;

create or replace function public.track_game_start(p_mode text) returns void
language sql security definer set search_path = public as $$
  insert into public.game_starts(day, mode, starts) values ((now() at time zone 'utc')::date, left(coalesce(p_mode, 'unknown'), 40), 1)
  on conflict (day, mode) do update set starts = game_starts.starts + 1
$$;

create or replace function public.admin_site_stats(p_days integer default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare since date := (now() at time zone 'utc')::date - greatest(1, least(p_days, 365));
begin
  if auth.uid() is distinct from public.hn_admin_id() then raise exception 'not allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'days', (select coalesce(jsonb_agg(x order by x.day desc), '[]') from (select day, sum(views) as views from public.page_views where day >= since group by day) x),
    'paths', (select coalesce(jsonb_agg(x order by x.views desc), '[]') from (select path, sum(views) as views from public.page_views where day >= since group by path order by 2 desc limit 20) x),
    'referrers', (select coalesce(jsonb_agg(x order by x.views desc), '[]') from (select referrer_host, sum(views) as views from public.page_views where day >= since and referrer_host <> '' group by referrer_host order by 2 desc limit 20) x),
    'devices', (select coalesce(jsonb_agg(x order by x.views desc), '[]') from (select device_class, sum(views) as views from public.page_views where day >= since group by device_class) x),
    'games', (select coalesce(jsonb_agg(x order by x.starts desc), '[]') from (select mode, sum(starts) as starts from public.game_starts where day >= since group by mode) x),
    'players', (select count(*) from public.profiles),
    'ranked', (select count(*) from public.ratings where games > 0));
end $$;

-- ─── grants ────────────────────────────────────────────────────────────────────────────────────
revoke all on function public.hn_upsert_best(uuid, text, text, numeric) from public, anon, authenticated;
grant execute on function public.submit_score(text, numeric) to authenticated;
grant execute on function public.submit_daily(text, numeric) to authenticated;
grant execute on function public.record_ranked_match(numeric, integer) to authenticated;
grant execute on function public.leaderboard(text, text) to anon, authenticated;
grant execute on function public.track_view(text, text, text) to anon, authenticated;
grant execute on function public.track_game_start(text) to anon, authenticated;
grant execute on function public.admin_site_stats(integer) to authenticated;

-- keep-alive ping used by .github/workflows/keepalive.yml (touches the database, returns nothing sensitive)
create or replace function public.hn_ping() returns text language sql stable as $$ select 'ok'::text $$;
grant execute on function public.hn_ping() to anon, authenticated;
