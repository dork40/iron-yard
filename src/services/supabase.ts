import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// One shared client for the whole site: multiplayer rooms, accounts, leaderboards and stats.
// Two GoTrue clients on the same storage key fight over the session, so never create another.
const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const supabase: SupabaseClient | null = url && key ? createClient(url, key, { auth: { persistSession: true, detectSessionInUrl: true, flowType: "pkce" } }) : null;
