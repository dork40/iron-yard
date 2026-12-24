# High Noon Showdown

A Wild West browser game of quick-draw duels, plus Iron Yard, a small first-person arena shooter that runs right in the browser.

## What it does

- **Quick Draw:** wait for `DRAW!`, then click, tap or press Space before Ash Mercer does
- **More duels:** Word Duel, Trail Trace, Bottle Shot, Rock Paper Scissors, and a best-of-five
  **Showdown Series** that mixes them
- **Beat Your Best:** race your own personal-best reaction time
- **Iron Yard:** a desktop and touch FPS with bot matches on three maps (Iron Yard, Freight
  Terminal, Foundry), a buy phase, five weapons, rebindable keys and graphics settings
- **Play with friends:** private six-character room codes or a quick casual match
- Three AI difficulty levels, a local profile with badges and streaks, and synthesized sound
  effects
- Works on phones, tablets and desktops

## Play

Run it locally with one command (needs [Node.js](https://nodejs.org/) and git):

```sh
git clone https://github.com/dork40/iron-yard.git && cd iron-yard && npm install && npm run dev
```

Then open the address it prints (usually http://localhost:5173).

`npm run build` type-checks and makes a production build. Everything single-player, including
Iron Yard bot matches, works with no server or account.

## Multiplayer (optional)

Duel multiplayer uses [Supabase](https://supabase.com/) with anonymous sign-in. Copy
`.env.example` to `.env.local` and fill in:

```text
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your-anon-or-publishable-key
VITE_ARENA_SERVER_URL=https://your-arena-server.example   # only for Iron Yard online rooms
```

Use the publishable/anon key here, never a service-role key. Vite builds these values into the
page, so rebuild after changing them.

Then enable anonymous sign-ins in Supabase Authentication and run the setup SQL below once in
the SQL Editor. Later schema changes are in [`supabase/migrations`](supabase/migrations).

<details>
<summary><b>Supabase setup SQL</b></summary>

```sql
create table if not exists public.duel_rooms (
  code text primary key check (code ~ '^[A-Z0-9]{6}$'),
  host_id uuid not null references auth.users(id) on delete cascade,
  guest_id uuid references auth.users(id) on delete set null,
  mode text not null default 'original-quick-draw' check (mode in ('original-quick-draw', 'word-duel', 'trail-trace', 'bottle-shot', 'rock-paper-scissors', 'showdown-series')),
  status text not null default 'lobby' check (status in ('lobby', 'ready', 'playing')),
  round_state jsonb not null default '{"hostReady": false, "guestReady": false}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.duel_rooms enable row level security;

-- Remove stale rooms before enforcing the reduced mode allowlist; queue references become null.
delete from public.duel_rooms where mode not in ('original-quick-draw', 'word-duel', 'trail-trace', 'bottle-shot', 'rock-paper-scissors', 'showdown-series');
alter table public.duel_rooms drop constraint if exists duel_rooms_mode_check;
alter table public.duel_rooms add constraint duel_rooms_mode_check check (mode in ('original-quick-draw', 'word-duel', 'trail-trace', 'bottle-shot', 'rock-paper-scissors', 'showdown-series'));

drop policy if exists "duel rooms are readable by signed-in players" on public.duel_rooms;
drop policy if exists "signed-in players can create rooms" on public.duel_rooms;
drop policy if exists "host or vacant-seat guest can update a room" on public.duel_rooms;
drop policy if exists "hosts can delete their rooms" on public.duel_rooms;

create policy "duel rooms are readable by signed-in players"
on public.duel_rooms for select to authenticated using (true);

create policy "signed-in players can create rooms"
on public.duel_rooms for insert to authenticated
with check (auth.uid() = host_id);

create policy "host or vacant-seat guest can update a room"
on public.duel_rooms for update to authenticated
using (auth.uid() = host_id or auth.uid() = guest_id or guest_id is null)
with check (auth.uid() = host_id or auth.uid() = guest_id);

create policy "hosts can delete their rooms"
on public.duel_rooms for delete to authenticated using (auth.uid() = host_id);

create table if not exists public.quick_match_queue (
  user_id uuid primary key references auth.users(id) on delete cascade,
  mode text not null constraint quick_match_queue_mode_check check (mode in ('original-quick-draw', 'word-duel', 'trail-trace', 'bottle-shot', 'rock-paper-scissors', 'showdown-series')),
  room_code text references public.duel_rooms(code) on delete set null,
  created_at timestamptz not null default now(),
  matched_at timestamptz
);

alter table public.quick_match_queue enable row level security;

-- Remove stale unmatched or orphaned searches before enforcing the reduced allowlist.
delete from public.quick_match_queue where mode not in ('original-quick-draw', 'word-duel', 'trail-trace', 'bottle-shot', 'rock-paper-scissors', 'showdown-series');
alter table public.quick_match_queue drop constraint if exists quick_match_queue_mode_check;
alter table public.quick_match_queue add constraint quick_match_queue_mode_check check (mode in ('original-quick-draw', 'word-duel', 'trail-trace', 'bottle-shot', 'rock-paper-scissors', 'showdown-series'));

drop policy if exists "players can read their quick match entry" on public.quick_match_queue;
drop policy if exists "players can add their quick match entry" on public.quick_match_queue;
drop policy if exists "players can remove their unmatched quick match entry" on public.quick_match_queue;

create policy "players can read their quick match entry"
on public.quick_match_queue for select to authenticated using (auth.uid() = user_id);

create policy "players can add their quick match entry"
on public.quick_match_queue for insert to authenticated with check (auth.uid() = user_id);

create policy "players can remove their unmatched quick match entry"
on public.quick_match_queue for delete to authenticated
using (auth.uid() = user_id and room_code is null);

create or replace function public.request_quick_match(p_mode text)
returns setof public.duel_rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_existing_mode text;
  v_existing_room text;
  v_opponent_id uuid;
  v_code text;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_mode not in ('original-quick-draw', 'word-duel', 'trail-trace', 'bottle-shot', 'rock-paper-scissors', 'showdown-series') then raise exception 'Invalid duel mode'; end if;

  -- One lock per mode makes selecting a waiting player and assigning both seats atomic.
  perform pg_advisory_xact_lock(hashtextextended('high-noon-quick-match:' || p_mode, 0));
  select mode, room_code into v_existing_mode, v_existing_room
  from public.quick_match_queue where user_id = v_user_id for update;

  if found and v_existing_room is not null then
    return query select * from public.duel_rooms where code = v_existing_room;
    return;
  end if;
  if found and v_existing_mode = p_mode then return; end if;
  if found then delete from public.quick_match_queue where user_id = v_user_id; end if;

  select user_id into v_opponent_id
  from public.quick_match_queue
  where mode = p_mode and room_code is null and user_id <> v_user_id
  order by created_at
  for update skip locked
  limit 1;

  if v_opponent_id is null then
    insert into public.quick_match_queue (user_id, mode)
    values (v_user_id, p_mode)
    on conflict (user_id) do update set mode = excluded.mode, room_code = null, created_at = now(), matched_at = null;
    return;
  end if;

  loop
    v_code := upper(substr(md5(random()::text || clock_timestamp()::text || v_user_id::text), 1, 6));
    begin
      insert into public.duel_rooms (code, host_id, guest_id, mode, status, round_state)
      values (v_code, v_opponent_id, v_user_id, p_mode, 'lobby', '{"hostReady": false, "guestReady": false}'::jsonb);
      exit;
    exception when unique_violation then
      -- A code collision is exceptionally unlikely; retry without exposing it to clients.
    end;
  end loop;

  update public.quick_match_queue
  set room_code = v_code, matched_at = now()
  where user_id in (v_user_id, v_opponent_id);
  return query select * from public.duel_rooms where code = v_code;
end;
$$;

create or replace function public.cancel_quick_match()
returns setof public.duel_rooms
language plpgsql
security definer
set search_path = public
as $$
declare v_user_id uuid := auth.uid(); v_room_code text;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  select room_code into v_room_code from public.quick_match_queue where user_id = v_user_id for update;
  if v_room_code is not null then
    return query select * from public.duel_rooms where code = v_room_code;
    return;
  end if;
  delete from public.quick_match_queue where user_id = v_user_id;
end;
$$;

revoke all on function public.request_quick_match(text) from public;
revoke all on function public.cancel_quick_match() from public;
grant execute on function public.request_quick_match(text) to authenticated;
grant execute on function public.cancel_quick_match() to authenticated;

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'duel_rooms') then
    alter publication supabase_realtime add table public.duel_rooms;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'quick_match_queue') then
    alter publication supabase_realtime add table public.quick_match_queue;
  end if;
end;
$$;
```

</details>

Iron Yard online rooms use the small WebSocket server in [`server/`](server/), which you deploy
to any host that keeps a Node process running (a `render.yaml` is included). Set its
`ALLOWED_ORIGINS` to your site's address. See [`server/README.md`](server/README.md).

## Controls

| Mode | How |
|---|---|
| Quick Draw, Beat Your Best | Click, tap or Space after `DRAW!`. Going early is a false start |
| Word Duel | Type the word shown, then Enter |
| Trail Trace | Hold and follow the gold path, then let go |
| Bottle Shot | Hit green and blue bottles, skip the red ones (30 seconds) |
| Iron Yard | Click to capture the mouse. `WASD` move, `Shift` sprint, `Ctrl` crouch, `Space` jump, click fire, right-click aim, `R` reload, `B` buy, `Esc` pause |

On touch screens Iron Yard shows on-screen sticks and buttons; play it in landscape.

## Privacy & security

- **No account needed.** Your profile, records and settings are stored in your own browser.
- **Multiplayer sign-in is anonymous.** Supabase gives each browser an anonymous ID, and rooms
  and the match queue are protected by row-level security policies.
- In a room, the display name you enter is shared with the other player.
- Duels connect the two browsers directly over WebRTC when possible; Supabase is used for
  matchmaking and as a fallback.
- Iron Yard online rooms are run by the authority server, which checks movement, shots and
  purchases.

## Good to know

Multiplayer is for casual play with friends: reaction times are measured in each player's own
browser, so it isn't built for ranked competition.

## Credits

Characters in Iron Yard are Kenney's CC0 Blocky Characters; see [`ASSETS.md`](ASSETS.md). All
other art, maps, sounds and music are original.

## License

The code is under the [MIT license](LICENSE). Bundled fonts, models and textures keep their own licenses: see
[ASSETS.md](ASSETS.md) and the files next to them. The bundled Kenney assets are CC0. In short: free to use, change and fork, without any warranty, and at your own risk.
See the [disclaimer](DISCLAIMER.md).
