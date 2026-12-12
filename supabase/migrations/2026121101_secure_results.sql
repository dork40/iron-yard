-- Secure result submission + hardening. Idempotent: safe to run more than once.
-- Requires 2026113001_site_upgrades.sql and 2026113003_admin_errors.sql.
--
-- Results (scores, daily, ranked) now need a single-use "run ticket" issued by the authority server
-- (GET /v1/run-ticket). Ticket = "<iat>.<nonce>.<hex hmac-sha256(secret, 'hn1.<iat>.<nonce>')>".
-- The secret lives only in the server env (RUN_TICKET_SECRET) and in hn_private.settings below
-- (no grants to anon/authenticated; only SECURITY DEFINER functions read it).
--
-- >>> AFTER RUNNING, set the secret once (same value as RUN_TICKET_SECRET on every Render service):
-- >>>   insert into hn_private.settings(key, value) values ('run_ticket_secret', '<64+ hex chars>')
-- >>>     on conflict (key) do update set value = excluded.value;
-- Until it is set, submissions return reason 'unconfigured' and the game keeps results locally.
-- Note: single-player modes run in the browser, so a ticket proves "a real, server-issued, aged,
-- unused run token", not the score itself. It stops plain RPC forging and caps farming rate.

create extension if not exists pgcrypto with schema extensions;

create schema if not exists hn_private;
revoke all on schema hn_private from public, anon, authenticated;

create table if not exists hn_private.settings (key text primary key, value text not null);
revoke all on hn_private.settings from public, anon, authenticated;

create table if not exists hn_private.used_tickets (
  nonce text primary key,
  user_id uuid,
  used_at timestamptz not null default now()
);
revoke all on hn_private.used_tickets from public, anon, authenticated;

create table if not exists hn_private.error_rate (
  ident text not null,
  hour timestamptz not null,
  n integer not null default 0,
  primary key (ident, hour)
);
revoke all on hn_private.error_rate from public, anon, authenticated;

-- Returns null when the ticket is valid (and burns it), else a short reason.
create or replace function hn_private.consume_ticket(p_ticket text, p_min_age integer) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  parts text[];
  iat bigint;
  secret text;
  expected text;
  now_s bigint := extract(epoch from now())::bigint;
begin
  if p_ticket is null or p_ticket !~ '^[0-9]{10}\.[0-9a-f]{32}\.[0-9a-f]{64}$' then return 'bad_ticket'; end if;
  select value into secret from hn_private.settings where key = 'run_ticket_secret';
  if secret is null or char_length(secret) < 32 then return 'unconfigured'; end if;
  parts := string_to_array(p_ticket, '.');
  iat := parts[1]::bigint;
  expected := encode(extensions.hmac(convert_to('hn1.' || parts[1] || '.' || parts[2], 'UTF8'), convert_to(secret, 'UTF8'), 'sha256'), 'hex');
  if expected <> parts[3] then return 'bad_ticket'; end if;
  if iat > now_s + 5 or iat < now_s - 3 * 3600 then return 'expired'; end if;
  if now_s - iat < p_min_age then return 'too_soon'; end if;
  insert into hn_private.used_tickets(nonce, user_id) values (parts[2], auth.uid()) on conflict (nonce) do nothing;
  if not found then return 'used'; end if;
  delete from hn_private.used_tickets where used_at < now() - interval '1 day';
  return null;
end $$;
revoke all on function hn_private.consume_ticket(text, integer) from public, anon, authenticated;

-- Old client-trusting signatures go away.
drop function if exists public.submit_score(text, numeric);
drop function if exists public.submit_daily(text, numeric);
drop function if exists public.record_ranked_match(numeric, integer);

create or replace function public.submit_score(p_mode text, p_value numeric, p_ticket text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  last timestamptz;
  bad text;
  wk text := 'w' || to_char(now() at time zone 'utc', 'IYYY-IW');
begin
  if uid is null then raise exception 'sign in required' using errcode = '42501'; end if;
  if p_mode is null or p_mode not in ('quick-draw','ghost','word-duel','trail-trace','bottle-shot','rps-streak','series-wins','aim-trainer') then
    return jsonb_build_object('ok', false, 'reason', 'bad_mode');
  end if;
  if p_value is null or p_value <> round(p_value) or not (case p_mode
      when 'quick-draw' then p_value between 100 and 5000
      when 'ghost' then p_value between 100 and 5000
      when 'word-duel' then p_value between 150 and 10000
      when 'trail-trace' then p_value between 0 and 100
      when 'bottle-shot' then p_value between -1200 and 1200
      when 'rps-streak' then p_value between 0 and 200
      when 'series-wins' then p_value between 0 and 100000
      when 'aim-trainer' then p_value between 0 and 200000
      else false end) then
    return jsonb_build_object('ok', false, 'reason', 'implausible');
  end if;
  if public.hn_is_banned(uid) then return jsonb_build_object('ok', false, 'reason', 'banned'); end if;
  select last_at into last from public.submit_rate where user_id = uid and mode = p_mode;
  if last is not null and last > now() - interval '10 seconds' then
    return jsonb_build_object('ok', false, 'reason', 'rate_limited');
  end if;
  bad := hn_private.consume_ticket(p_ticket, 2);
  if bad is not null then return jsonb_build_object('ok', false, 'reason', bad); end if;
  insert into public.submit_rate(user_id, mode, last_at) values (uid, p_mode, now())
    on conflict (user_id, mode) do update set last_at = now();
  insert into public.score_submissions(user_id, mode, value) values (uid, p_mode, p_value);
  perform public.hn_upsert_best(uid, p_mode, 'all', p_value);
  perform public.hn_upsert_best(uid, p_mode, wk, p_value);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.submit_daily(p_mode text, p_value numeric, p_ticket text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  bad text;
  today date := (now() at time zone 'utc')::date;
  expected text := (array['quick-draw','bottle-shot','trail-trace'])[((today - date '2026-01-01') % 3 + 3) % 3 + 1];
begin
  if uid is null then raise exception 'sign in required' using errcode = '42501'; end if;
  if p_mode is distinct from expected then return jsonb_build_object('ok', false, 'reason', 'wrong_mode'); end if;
  if p_value is null or p_value <> round(p_value) or not (case p_mode
      when 'quick-draw' then p_value between 100 and 5000
      when 'bottle-shot' then p_value between -1200 and 1200
      else p_value between 0 and 1000 end) then
    return jsonb_build_object('ok', false, 'reason', 'implausible');
  end if;
  if exists (select 1 from public.daily_results where day = today and user_id = uid) then
    return jsonb_build_object('ok', false, 'reason', 'already_played');
  end if;
  bad := hn_private.consume_ticket(p_ticket, 2);
  if bad is not null then return jsonb_build_object('ok', false, 'reason', bad); end if;
  insert into public.daily_results(day, user_id, mode, value, display_name)
    values (today, uid, p_mode, p_value, public.hn_display_name(uid))
    on conflict (day, user_id) do nothing;
  if not found then return jsonb_build_object('ok', false, 'reason', 'already_played'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- Elo vs fixed bot ratings. Needs a ticket at least 60 s old (a real match), one match per 60 s, 40 per day.
create or replace function public.record_ranked_match(p_result numeric, p_bot_rating integer, p_ticket text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  cur public.ratings;
  bad text;
  expected numeric;
  next_rating integer;
  today_count integer;
begin
  if uid is null then raise exception 'sign in required' using errcode = '42501'; end if;
  if p_result is null or p_result not in (0, 0.5, 1) then return jsonb_build_object('ok', false, 'reason', 'bad_result'); end if;
  if p_bot_rating is null or p_bot_rating not in (800, 1000, 1200, 1400) then return jsonb_build_object('ok', false, 'reason', 'bad_bot'); end if;
  insert into public.ratings(user_id) values (uid) on conflict (user_id) do nothing;
  select * into cur from public.ratings where user_id = uid for update;
  if cur.last_match_at is not null and cur.last_match_at > now() - interval '60 seconds' then
    return jsonb_build_object('ok', false, 'reason', 'rate_limited', 'rating', cur.rating);
  end if;
  select count(*) into today_count from hn_private.used_tickets t
    where t.user_id = uid and t.used_at > now() - interval '1 day';
  if today_count >= 200 then return jsonb_build_object('ok', false, 'reason', 'rate_limited', 'rating', cur.rating); end if;
  bad := hn_private.consume_ticket(p_ticket, 60);
  if bad is not null then return jsonb_build_object('ok', false, 'reason', bad, 'rating', cur.rating); end if;
  expected := 1 / (1 + power(10::numeric, (p_bot_rating - cur.rating) / 400.0));
  next_rating := greatest(0, least(4000, round(cur.rating + 32 * (p_result - expected))));
  update public.ratings set rating = next_rating, peak = greatest(peak, next_rating), games = games + 1,
    wins = wins + (p_result = 1)::int, losses = losses + (p_result = 0)::int, last_match_at = now(), updated_at = now()
  where user_id = uid;
  return jsonb_build_object('ok', true, 'rating', next_rating, 'delta', next_rating - cur.rating);
end $$;

revoke all on function public.submit_score(text, numeric, text) from public, anon;
revoke all on function public.submit_daily(text, numeric, text) from public, anon;
revoke all on function public.record_ranked_match(numeric, integer, text) from public, anon;
grant execute on function public.submit_score(text, numeric, text) to authenticated;
grant execute on function public.submit_daily(text, numeric, text) to authenticated;
grant execute on function public.record_ranked_match(numeric, integer, text) to authenticated;

-- report_error: per-identity limit (user id, else a hash of the client IP header) of 30/hour,
-- on top of the existing site-wide 200/hour cap.
create or replace function public.report_error(p_message text, p_stack text, p_url text, p_ua text, p_version text, p_mode text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  h timestamptz := date_trunc('hour', now());
  used integer;
  hdrs json;
  ip text;
  v_ident text;
begin
  if char_length(coalesce(p_message, '')) > 2000 or char_length(coalesce(p_stack, '')) > 8000 then return; end if;
  begin hdrs := nullif(current_setting('request.headers', true), '')::json; exception when others then hdrs := null; end;
  ip := coalesce(hdrs->>'cf-connecting-ip', split_part(coalesce(hdrs->>'x-forwarded-for', ''), ',', 1), '');
  v_ident := coalesce(auth.uid()::text, 'ip:' || encode(extensions.digest(convert_to(trim(ip), 'UTF8'), 'sha256'), 'hex'));
  insert into hn_private.error_rate(ident, hour, n) values (v_ident, h, 1)
    on conflict (ident, hour) do update set n = hn_private.error_rate.n + 1 returning hn_private.error_rate.n into used;
  if used > 30 then return; end if;
  delete from hn_private.error_rate where hour < now() - interval '2 hours';
  insert into public.error_report_rate(hour, n) values (h, 1)
    on conflict (hour) do update set n = error_report_rate.n + 1 returning n into used;
  if used > 200 then return; end if;
  delete from public.error_report_rate where hour < now() - interval '1 day';
  insert into public.error_reports(message, stack, url, ua, version, mode)
  values (left(coalesce(nullif(p_message, ''), 'Unknown error'), 300), left(coalesce(p_stack, ''), 2000), left(coalesce(p_url, ''), 200),
          left(coalesce(p_ua, ''), 200), left(coalesce(p_version, ''), 20), left(coalesce(p_mode, ''), 40))
  on conflict (message, version, mode) do update set count = error_reports.count + 1, last_seen = now(),
    stack = excluded.stack, url = excluded.url, ua = excluded.ua;
  delete from public.error_reports where last_seen < now() - interval '90 days';
end $$;
revoke all on function public.report_error(text, text, text, text, text, text) from public;
grant execute on function public.report_error(text, text, text, text, text, text) to anon, authenticated;

-- Internal helpers: not callable through the API.
revoke all on function public.hn_display_name(uuid) from public, anon, authenticated;
revoke all on function public.hn_upsert_best(uuid, text, text, numeric) from public, anon, authenticated;
revoke all on function public.hn_is_banned(uuid) from public, anon, authenticated;
revoke all on function public.hn_lower_is_better(text) from public, anon, authenticated;
revoke all on function public.hn_admin_id() from public, anon, authenticated;
