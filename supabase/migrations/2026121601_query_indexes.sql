-- Indexes for the hot read paths that had none (apply by hand in the Supabase SQL editor; safe to re-run).
--  * search_players() / public_profile() / the net.ts fallbacks look players up with
--    `display_name ilike 'abc%'`: a plain btree can't serve ILIKE, a trigram GIN index can.
--  * leaderboard('ironyard-rating') ranks ratings by rating desc, updated_at over players with games > 0:
--    a partial index lets it read the top rows in order instead of sorting the whole table.
create extension if not exists pg_trgm with schema extensions;
create index if not exists profiles_display_name_trgm on public.profiles using gin (display_name extensions.gin_trgm_ops);
create index if not exists ratings_rank on public.ratings (rating desc, updated_at) where games > 0;
