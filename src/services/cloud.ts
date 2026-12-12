// Accounts, cloud sync, leaderboards, daily results, ranked rating and visit stats.
// Every call degrades to a quiet no-op when Supabase is missing or the tables are not migrated yet.
import type { User } from "@supabase/supabase-js";
import { supabase } from "./supabase";

export type BoardMode = "quick-draw" | "ghost" | "word-duel" | "trail-trace" | "bottle-shot" | "rps-streak" | "series-wins" | "ironyard-rating" | "aim-trainer";
export type BoardRow = { rank: number; user_id: string; display_name: string; value: number; is_me: boolean };
export type CloudProfile = { display_name: string; avatar_color: string; created_at: string };
export type RatingRow = { rating: number; peak: number; games: number; wins: number; losses: number };

const syncedKeys = { stats: "high-noon-stats", profile: "high-noon-profile", skins: "iy-skins-v1" } as const;
const settingsKeys = ["high-noon-muted", "iron-yard-options-v2", "high-noon-series-wins", "high-noon-avatar"];
const localRatingKey = "high-noon-rating";
const mergedFlag = "high-noon-merged-";

let user: User | null = null;
let cloudProfile: CloudProfile | null = null;
let rating: RatingRow | null = null;
let missingTables = false;
let googleAvailable = true;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(listener => listener());

export const cloud = {
  configured: () => Boolean(supabase),
  user: () => (user && !user.is_anonymous ? user : null),
  anyUserId: () => user?.id ?? null,
  profile: () => cloudProfile,
  rating: () => rating ?? readLocalRating(),
  tablesMissing: () => missingTables,
  googleAvailable: () => googleAvailable,
  onChange(listener: () => void) { listeners.add(listener); return () => listeners.delete(listener); },
};

function read(key: string) { try { return localStorage.getItem(key); } catch { return null; } }
function write(key: string, value: string) { try { localStorage.setItem(key, value); } catch { /* optional */ } }
function parse<T>(raw: string | null, fallback: T): T { try { return raw ? JSON.parse(raw) as T : fallback; } catch { return fallback; } }
function tableMissing(error: { code?: string; message?: string } | null) {
  if (!error) return false;
  const missing = error.code === "42P01" || error.code === "PGRST202" || error.code === "PGRST205" || /does not exist|could not find/i.test(error.message ?? "");
  if (missing) missingTables = true;
  return missing;
}

export function readLocalRating(): RatingRow { return parse(read(localRatingKey), { rating: 1000, peak: 1000, games: 0, wins: 0, losses: 0 }); }

// ── auth ────────────────────────────────────────────────────────────────────────────────────────
export async function initCloud() {
  if (!supabase) return;
  const { data } = await supabase.auth.getSession();
  user = data.session?.user ?? null;
  supabase.auth.onAuthStateChange((_event, session) => {
    const before = user?.id;
    user = session?.user ?? null;
    if (user && user.id !== before && !user.is_anonymous) void afterSignIn();
    if (!user || user.is_anonymous) { cloudProfile = null; rating = null; }
    notify();
  });
  if (cloud.user()) await afterSignIn();
  notify();
}

export async function sendMagicLink(email: string) {
  if (!supabase) throw new Error("Accounts need Supabase configuration.");
  const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: `${location.origin}/games/#profile` } });
  if (error) throw new Error(error.message);
}
export async function signInWithGoogle() {
  if (!supabase) throw new Error("Accounts need Supabase configuration.");
  const { data, error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${location.origin}/games/#profile`, skipBrowserRedirect: true } });
  if (error || !data.url) { googleAvailable = false; notify(); throw new Error("Google sign-in is not available yet."); }
  // Probe the authorize URL first: Supabase answers 400 when the provider is disabled.
  try {
    const probe = await fetch(data.url, { redirect: "manual" });
    if (probe.status === 400 || probe.status === 404) { googleAvailable = false; notify(); throw new Error("Google sign-in is not enabled."); }
  } catch (err) { if (err instanceof Error && /not enabled/.test(err.message)) throw err; }
  location.assign(data.url);
}
export async function signOut() { if (supabase) await supabase.auth.signOut(); user = null; cloudProfile = null; rating = null; notify(); }

// ── sync ────────────────────────────────────────────────────────────────────────────────────────
type PlayerData = { stats: Record<string, unknown>; profile: Record<string, unknown>; skins: Record<string, unknown>; settings: Record<string, string> };
function localData(): PlayerData {
  const settings: Record<string, string> = {};
  settingsKeys.forEach(key => { const value = read(key); if (value !== null) settings[key] = value; });
  return { stats: parse(read(syncedKeys.stats), {}), profile: parse(read(syncedKeys.profile), {}), skins: parse(read(syncedKeys.skins), {}), settings };
}

type Stats = { wins?: number; losses?: number; best?: number | null };
type ModeStats = { played: number; wins: number; losses: number; bestReactionMs: number | null };
// Merge a guest's local record into the cloud record: counts add up once, bests take the better.
export function mergeData(cloudData: PlayerData, local: PlayerData, firstMerge: boolean): PlayerData {
  const cs = cloudData.stats as Stats, ls = local.stats as Stats;
  const best = [cs.best, ls.best].filter((v): v is number => typeof v === "number");
  const stats = firstMerge
    ? { wins: (cs.wins ?? 0) + (ls.wins ?? 0), losses: (cs.losses ?? 0) + (ls.losses ?? 0), best: best.length ? Math.min(...best) : null }
    : { wins: Math.max(cs.wins ?? 0, ls.wins ?? 0), losses: Math.max(cs.losses ?? 0, ls.losses ?? 0), best: best.length ? Math.min(...best) : null };
  const cp = cloudData.profile as { modes?: Record<string, ModeStats>; bestWinStreak?: number; displayName?: string };
  const lp = local.profile as typeof cp;
  const modes: Record<string, ModeStats> = { ...(cp.modes ?? {}) };
  Object.entries(lp.modes ?? {}).forEach(([key, value]) => {
    const prior = modes[key];
    if (!prior) { modes[key] = value; return; }
    const bests = [prior.bestReactionMs, value.bestReactionMs].filter((v): v is number => typeof v === "number");
    const add = (a: number, b: number) => firstMerge ? a + b : Math.max(a, b);
    modes[key] = { played: add(prior.played, value.played), wins: add(prior.wins, value.wins), losses: add(prior.losses, value.losses), bestReactionMs: bests.length ? Math.min(...bests) : null };
  });
  const profile = { ...lp, ...cp, modes, bestWinStreak: Math.max(cp.bestWinStreak ?? 0, lp.bestWinStreak ?? 0), displayName: cp.displayName ?? lp.displayName };
  return { stats, profile, skins: Object.keys(cloudData.skins).length ? cloudData.skins : local.skins, settings: { ...local.settings, ...cloudData.settings } };
}

async function afterSignIn() {
  if (!supabase || !cloud.user()) return;
  const id = cloud.user()!.id;
  const { data: prof, error: profError } = await supabase.from("profiles").select("display_name, avatar_color, created_at").eq("id", id).maybeSingle<CloudProfile>();
  if (tableMissing(profError)) { notify(); return; }
  if (!prof) {
    const localName = (parse(read(syncedKeys.profile), {}) as { displayName?: string }).displayName ?? "Unnamed Drifter";
    const { data: created } = await supabase.from("profiles").insert({ id, display_name: localName.slice(0, 24) || "Unnamed Drifter" }).select("display_name, avatar_color, created_at").maybeSingle<CloudProfile>();
    cloudProfile = created ?? null;
  } else cloudProfile = prof;
  const { data: remote, error } = await supabase.from("player_data").select("stats, profile, skins, settings").eq("user_id", id).maybeSingle<PlayerData>();
  if (tableMissing(error)) { notify(); return; }
  const firstMerge = read(mergedFlag + id) === null;
  const merged = mergeData(remote ?? { stats: {}, profile: {}, skins: {}, settings: {} }, localData(), firstMerge);
  write(mergedFlag + id, "1");
  applyLocal(merged);
  await pushData();
  await refreshRating();
  notify();
}

function applyLocal(data: PlayerData) {
  write(syncedKeys.stats, JSON.stringify(data.stats));
  write(syncedKeys.profile, JSON.stringify(data.profile));
  if (Object.keys(data.skins).length) { write(syncedKeys.skins, JSON.stringify(data.skins)); window.dispatchEvent(new CustomEvent("iy:skins-restore", { detail: data.skins })); }
  Object.entries(data.settings).forEach(([key, value]) => write(key, value));
  window.dispatchEvent(new CustomEvent("hn:cloud-restored"));
}

let pushTimer: number | undefined;
export function schedulePush() { if (!cloud.user()) return; window.clearTimeout(pushTimer); pushTimer = window.setTimeout(() => void pushData(), 1500); }
export async function pushData() {
  if (!supabase || !cloud.user() || missingTables) return;
  const { error } = await supabase.from("player_data").upsert({ user_id: cloud.user()!.id, ...localData(), updated_at: new Date().toISOString() });
  tableMissing(error);
}
export async function saveCloudProfile(displayName: string, avatarColor: string) {
  if (!supabase || !cloud.user() || missingTables) return;
  const { data, error } = await supabase.from("profiles").upsert({ id: cloud.user()!.id, display_name: displayName, avatar_color: avatarColor, updated_at: new Date().toISOString() }).select("display_name, avatar_color, created_at").maybeSingle<CloudProfile>();
  if (!tableMissing(error) && data) { cloudProfile = data; notify(); }
}

// ── run tickets ────────────────────────────────────────────────────────────────────────────────
// Results need a single-use ticket from the game server (HMAC-signed, checked by the DB). Tickets are fetched at run
// start and must be a few seconds old (ranked: 60 s) when spent. No server / no secret = results stay local only.
const RANKED_MIN_AGE_S = 60;
type Ticket = { ticket: string; issuedAt: number };
const tickets: Ticket[] = [];
let ticketFetch: Promise<void> | undefined;
function ticketServers(): string[] {
  const single = (import.meta.env.VITE_ARENA_SERVER_URL as string | undefined)?.trim();
  const list = single ? [single] : import.meta.env.PROD ? ["https://high-noon-authority-us-west.onrender.com", "https://high-noon-authority-eu-central.onrender.com"] : [];
  return list.map(url => { try { const u = new URL(url); u.protocol = u.protocol === "wss:" ? "https:" : u.protocol === "ws:" ? "http:" : u.protocol; u.pathname = "/v1/run-ticket"; u.search = ""; return u.toString(); } catch { return ""; } }).filter(Boolean);
}
/** Top the ticket pool up to 3 (call at the start of any run that may post a result). */
export function armRunTickets() {
  if (!supabase || !cloud.user() || ticketFetch || tickets.length >= 3) return;
  ticketFetch = (async () => {
    for (const url of ticketServers()) {
      try {
        while (tickets.length < 3) {
          const res = await fetch(url, { cache: "no-store" });
          if (!res.ok) break;
          const body = await res.json() as Partial<Ticket>;
          if (typeof body.ticket !== "string" || typeof body.issuedAt !== "number") break;
          tickets.push({ ticket: body.ticket, issuedAt: body.issuedAt });
        }
        if (tickets.length >= 3) return;
      } catch { /* try the next server */ }
    }
  })().finally(() => { ticketFetch = undefined; });
}
/** Oldest ticket at least minAge seconds old (and under 3 h), removed from the pool. */
function takeTicket(minAge: number) {
  const now = Date.now() / 1000;
  for (let i = tickets.length - 1; i >= 0; i--) if (now - tickets[i].issuedAt > 3 * 3600 - 60) tickets.splice(i, 1);
  const index = tickets.findIndex(t => now - t.issuedAt >= minAge);
  const found = index >= 0 ? tickets.splice(index, 1)[0].ticket : undefined;
  armRunTickets();
  return found;
}

// ── leaderboards ───────────────────────────────────────────────────────────────────────────────
const lastSubmit = new Map<string, number>();
export async function submitScore(mode: BoardMode, value: number) {
  if (!supabase || !cloud.user() || missingTables || !Number.isFinite(value)) return;
  // Client-side plausibility (the DB re-checks): no sub-human reaction times on the boards.
  if ((mode === "quick-draw" || mode === "ghost") && value < 100) return;
  const key = mode, now = Date.now();
  if ((lastSubmit.get(key) ?? 0) > now - 10_000) return; // the server enforces the same 10 s window
  const ticket = takeTicket(3);
  if (!ticket) return;
  lastSubmit.set(key, now);
  const { error } = await supabase.rpc("submit_score", { p_mode: mode, p_value: Math.round(value), p_ticket: ticket });
  tableMissing(error);
}
export async function fetchBoard(mode: BoardMode | "daily", period: "all" | "week" | "daily"): Promise<{ rows: BoardRow[]; status: "ok" | "offline" | "missing" }> {
  if (!supabase) return { rows: [], status: "offline" };
  try {
    const { data, error } = await supabase.rpc("leaderboard", { p_mode: mode === "daily" ? "quick-draw" : mode, p_period: period });
    if (error) return { rows: [], status: tableMissing(error) ? "missing" : "offline" };
    return { rows: (data ?? []) as BoardRow[], status: "ok" };
  } catch { return { rows: [], status: "offline" }; }
}
export async function submitDaily(mode: string, value: number): Promise<"ok" | "already_played" | "guest" | "offline"> {
  if (!supabase || !cloud.user()) return "guest";
  const ticket = takeTicket(3);
  if (!ticket) return "offline";
  const { data, error } = await supabase.rpc("submit_daily", { p_mode: mode, p_value: Math.round(value), p_ticket: ticket });
  if (error) { tableMissing(error); return "offline"; }
  const result = data as { ok: boolean; reason?: string } | null;
  return result?.ok ? "ok" : result?.reason === "already_played" ? "already_played" : "offline";
}

// ── ranked ─────────────────────────────────────────────────────────────────────────────────────
export async function refreshRating() {
  if (!supabase || !cloud.user() || missingTables) return;
  const { data, error } = await supabase.from("ratings").select("rating, peak, games, wins, losses").eq("user_id", cloud.user()!.id).maybeSingle<RatingRow>();
  if (!tableMissing(error)) rating = data ?? { rating: 1000, peak: 1000, games: 0, wins: 0, losses: 0 };
}
export async function recordRanked(result: 0 | 0.5 | 1, botRating: number, localNext: RatingRow) {
  write(localRatingKey, JSON.stringify(localNext));
  if (!supabase || !cloud.user() || missingTables) { notify(); return localNext.rating; }
  const ticket = takeTicket(RANKED_MIN_AGE_S);
  if (!ticket) { notify(); return localNext.rating; }
  const { data, error } = await supabase.rpc("record_ranked_match", { p_result: result, p_bot_rating: botRating, p_ticket: ticket });
  if (tableMissing(error) || error) { notify(); return localNext.rating; }
  const next = (data as { rating?: number } | null)?.rating;
  await refreshRating();
  notify();
  return next ?? localNext.rating;
}

// ── visit stats ────────────────────────────────────────────────────────────────────────────────
export function deviceClass() {
  if (matchMedia("(display-mode: standalone)").matches) return "app";
  const w = Math.min(screen.width, screen.height);
  return matchMedia("(pointer: coarse)").matches ? (w >= 600 ? "tablet" : "phone") : "desktop";
}
export function trackVisit(path: string) {
  if (!supabase) return;
  const day = new Date().toISOString().slice(0, 10);
  const flag = `hn-visit-${path}`;
  if (read(flag) === day) return; // one count per browser per path per UTC day, no cookie, no id
  write(flag, day);
  let referrer = "";
  try { referrer = document.referrer ? new URL(document.referrer).hostname : ""; } catch { /* ignore */ }
  if (referrer === location.hostname) referrer = "";
  void supabase.rpc("track_view", { p_path: path, p_referrer_host: referrer, p_device: deviceClass() }).then(() => undefined, () => undefined);
}
export function trackGameStart(mode: string) {
  if (!supabase) return;
  armRunTickets();
  void supabase.rpc("track_game_start", { p_mode: mode }).then(() => undefined, () => undefined);
}
export async function adminStats(days = 30): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; reason: string }> {
  if (!supabase) return { ok: false, reason: "Supabase is not configured." };
  // the stats page can open straight from a link, before the saved session has loaded
  const { data: sess } = await supabase.auth.getSession();
  if (!sess.session || sess.session.user.is_anonymous) return { ok: false, reason: "Sign in with the admin account first." };
  const { data, error } = await supabase.rpc("admin_site_stats", { p_days: days });
  if (error) return { ok: false, reason: tableMissing(error) ? "Run the site-upgrades migration first." : "This account is not the site admin." };
  return { ok: true, data: data as Record<string, unknown> };
}
