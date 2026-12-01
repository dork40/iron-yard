-- High Noon Showdown social: friends, friend requests, tournaments, public profile pages.
-- Idempotent: safe to run more than once. Requires 2026113001_site_upgrades.sql (profiles, ratings, player_data).

-- ─── friendships (a pending row is a request; accepted rows are friends) ─────────────────────────
create table if not exists public.friendships (
  id bigint generated always as identity primary key,
  requester uuid not null references auth.users(id) on delete cascade default auth.uid(),
  addressee uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  constraint friendships_not_self check (requester <> addressee)
);
-- one row per unordered pair
create unique index if not exists friendships_pair on public.friendships (least(requester, addressee), greatest(requester, addressee));
create index if not exists friendships_addressee on public.friendships (addressee, status);
alter table public.friendships enable row level security;

drop policy if exists "friendships own select" on public.friendships;
create policy "friendships own select" on public.friendships for select to authenticated
  using (auth.uid() = requester or auth.uid() = addressee);
drop policy if exists "friendships request" on public.friendships;
-- anonymous (guest) accounts cannot send requests
create policy "friendships request" on public.friendships for insert to authenticated
  with check (auth.uid() = requester and status = 'pending' and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);
drop policy if exists "friendships accept" on public.friendships;
create policy "friendships accept" on public.friendships for update to authenticated
  using (auth.uid() = addressee) with check (auth.uid() = addressee and status = 'accepted');
drop policy if exists "friendships remove" on public.friendships;
create policy "friendships remove" on public.friendships for delete to authenticated
  using (auth.uid() = requester or auth.uid() = addressee);

-- friend list with names and colors in one call
create or replace function public.my_friends()
returns table(friendship_id bigint, other_id uuid, display_name text, avatar_color text, status text, incoming boolean, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select f.id, o.id, coalesce(p.display_name, 'Unnamed Drifter'), coalesce(p.avatar_color, '#e0662e'), f.status,
         f.addressee = auth.uid(), f.created_at
  from public.friendships f
  cross join lateral (select case when f.requester = auth.uid() then f.addressee else f.requester end as id) o
  left join public.profiles p on p.id = o.id
  where auth.uid() in (f.requester, f.addressee)
  order by f.status, p.display_name
$$;

-- ─── tournaments ─────────────────────────────────────────────────────────────────────────────────
create table if not exists public.tournaments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name text not null default 'Frontier Cup' check (char_length(name) between 1 and 40),
  mode text not null check (mode in ('original-quick-draw','bottle-shot','trail-trace')),
  size integer not null check (size in (4, 8, 16)),
  entrants jsonb not null default '[]'::jsonb,
  bracket jsonb not null default '[]'::jsonb,
  winner text check (winner is null or char_length(winner) <= 24),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  constraint tournaments_size check (pg_column_size(entrants) + pg_column_size(bracket) < 32768)
);
create index if not exists tournaments_owner on public.tournaments (owner_id, created_at desc);
alter table public.tournaments enable row level security;
drop policy if exists "tournaments own select" on public.tournaments;
create policy "tournaments own select" on public.tournaments for select to authenticated using (auth.uid() = owner_id);
drop policy if exists "tournaments own insert" on public.tournaments;
create policy "tournaments own insert" on public.tournaments for insert to authenticated with check (auth.uid() = owner_id);
drop policy if exists "tournaments own update" on public.tournaments;
create policy "tournaments own update" on public.tournaments for update to authenticated using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
drop policy if exists "tournaments own delete" on public.tournaments;
create policy "tournaments own delete" on public.tournaments for delete to authenticated using (auth.uid() = owner_id);

-- ─── public profile pages (#u/<name>) ───────────────────────────────────────────────────────────
-- Exposes only display name, color, join date, rating and public counters / bests. Never ids or settings.
create or replace function public.public_profile(p_name text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  p public.profiles;
  r public.ratings;
  d public.player_data;
begin
  select * into p from public.profiles where lower(display_name) = lower(trim(p_name)) order by created_at limit 1;
  if p.id is null then return null; end if;
  select * into r from public.ratings where user_id = p.id;
  select * into d from public.player_data where user_id = p.id;
  return jsonb_build_object(
    'display_name', p.display_name,
    'avatar_color', p.avatar_color,
    'joined', p.created_at,
    'rating', coalesce(r.rating, 1000), 'peak', coalesce(r.peak, 1000),
    'ranked_games', coalesce(r.games, 0), 'ranked_wins', coalesce(r.wins, 0), 'ranked_losses', coalesce(r.losses, 0),
    'wins', coalesce((d.stats ->> 'wins')::int, 0),
    'losses', coalesce((d.stats ->> 'losses')::int, 0),
    'best_reaction_ms', (d.stats ->> 'best')::numeric,
    'best_win_streak', coalesce((d.profile ->> 'bestWinStreak')::int, 0),
    'bests', (select coalesce(jsonb_object_agg(e.mode, e.value), '{}'::jsonb) from public.leaderboard_entries e where e.user_id = p.id and e.period = 'all'),
    'tournament_wins', (select count(*) from public.tournaments t where t.owner_id = p.id and lower(t.winner) = lower(p.display_name))
  );
end $$;

-- name search for adding friends (prefix, max 10, no ids beyond what the request needs)
create or replace function public.search_players(p_query text)
returns table(id uuid, display_name text, avatar_color text)
language sql stable security definer set search_path = public as $$
  select id, display_name, avatar_color from public.profiles
  where char_length(trim(p_query)) >= 2 and display_name ilike replace(replace(trim(p_query), '%', ''), '_', '\_') || '%'
  order by display_name limit 10
$$;

grant select, insert, update, delete on public.friendships to authenticated;
grant select, insert, update, delete on public.tournaments to authenticated;
grant execute on function public.my_friends() to authenticated;
grant execute on function public.public_profile(text) to anon, authenticated;
grant execute on function public.search_players(text) to authenticated;
