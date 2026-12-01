// Social data layer: presence, invites, friends, public profiles, tournament saves.
// Every call degrades quietly when Supabase is missing, offline, or the social migration is not applied.
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "../services/supabase";
import { cloud } from "../services/cloud";

export type PresenceInfo = { user: string; name: string; page: string; mode: string; room?: string; iy?: string; at: number };
export type Friend = { friendship_id: number; other_id: string; display_name: string; avatar_color: string; status: "pending" | "accepted"; incoming: boolean };
export type Invite = { kind: "duel" | "iy" | "party"; code: string; from: string; fromName: string; mode?: string };
export type PublicProfile = {
  display_name: string; avatar_color: string; joined?: string; rating: number; peak: number;
  ranked_games: number; ranked_wins: number; ranked_losses: number; wins: number; losses: number;
  best_reaction_ms: number | null; best_win_streak: number; bests: Record<string, number>; tournament_wins?: number;
};

export function localName() {
  try { return ((JSON.parse(localStorage.getItem("high-noon-profile") ?? "{}") as { displayName?: string }).displayName ?? "").trim() || "Unnamed Drifter"; } catch { return "Unnamed Drifter"; }
}
export function myName() { return cloud.profile()?.display_name ?? localName(); }
export function missing(error: { code?: string; message?: string } | null) {
  return Boolean(error && (error.code === "42P01" || error.code === "PGRST202" || error.code === "PGRST205" || /does not exist|could not find/i.test(error.message ?? "")));
}

// ── presence ───────────────────────────────────────────────────────────────────────────────────
let presence: RealtimeChannel | null = null;
let presenceUser: string | null = null;
let lastTracked = "";
const online = new Map<string, PresenceInfo>();
const presenceListeners = new Set<() => void>();
export const onPresence = (fn: () => void) => { presenceListeners.add(fn); return () => presenceListeners.delete(fn); };
export const presenceOf = (id: string) => online.get(id);
export const onlineCount = () => online.size;

export function startPresence(state: () => Omit<PresenceInfo, "user" | "name" | "at">) {
  const tick = () => {
    const me = cloud.user();
    if (!supabase) return;
    if (!me) { if (presence) { void supabase.removeChannel(presence); presence = null; presenceUser = null; online.clear(); presenceListeners.forEach(f => f()); } return; }
    if (presenceUser !== me.id) {
      if (presence) void supabase.removeChannel(presence);
      presenceUser = me.id; lastTracked = "";
      presence = supabase.channel("presence:global", { config: { presence: { key: me.id } } });
      presence.on("presence", { event: "sync" }, () => {
        online.clear();
        const st = presence!.presenceState<PresenceInfo>();
        Object.values(st).forEach(list => { const latest = list.sort((a, b) => b.at - a.at)[0]; if (latest) online.set(latest.user, latest); });
        presenceListeners.forEach(f => f());
      }).subscribe(status => { if (status === "SUBSCRIBED") { lastTracked = ""; tick(); } });
      listenInvites(me.id);
      return;
    }
    const info = { user: me.id, name: myName(), ...state() };
    const key = JSON.stringify(info);
    if (key !== lastTracked && presence) { lastTracked = key; void presence.track({ ...info, at: Date.now() }); }
  };
  tick();
  window.setInterval(tick, 2500);
  cloud.onChange(tick);
}

// ── invites (broadcast on the friend's personal channel) ───────────────────────────────────────
let inbox: RealtimeChannel | null = null;
const inviteListeners = new Set<(invite: Invite) => void>();
export const onInvite = (fn: (invite: Invite) => void) => { inviteListeners.add(fn); return () => inviteListeners.delete(fn); };
function listenInvites(id: string) {
  if (!supabase) return;
  if (inbox) void supabase.removeChannel(inbox);
  inbox = supabase.channel(`user:${id}`).on("broadcast", { event: "invite" }, msg => {
    const invite = msg.payload as Invite;
    if (invite?.code && invite.from) inviteListeners.forEach(fn => fn(invite));
  }).subscribe();
}
export async function sendInvite(to: string, invite: Omit<Invite, "from" | "fromName">) {
  const me = cloud.user();
  if (!supabase || !me) return false;
  const ch = supabase.channel(`user:${to}`);
  const ok = await new Promise<boolean>(resolve => {
    const timer = window.setTimeout(() => resolve(false), 6000);
    ch.subscribe(async status => {
      if (status !== "SUBSCRIBED") return;
      const res = await ch.send({ type: "broadcast", event: "invite", payload: { ...invite, from: me.id, fromName: myName() } });
      window.clearTimeout(timer); resolve(res === "ok");
    });
  });
  void supabase.removeChannel(ch);
  return ok;
}

// ── friends ────────────────────────────────────────────────────────────────────────────────────
export type Result<T> = { ok: true; data: T } | { ok: false; reason: "guest" | "offline" | "missing" | "error"; message?: string };
export async function listFriends(): Promise<Result<Friend[]>> {
  if (!supabase) return { ok: false, reason: "offline" };
  if (!cloud.user()) return { ok: false, reason: "guest" };
  const { data, error } = await supabase.rpc("my_friends");
  if (error) return { ok: false, reason: missing(error) ? "missing" : "error", message: error.message };
  return { ok: true, data: (data ?? []) as Friend[] };
}
export async function searchPlayers(query: string): Promise<Result<{ id: string; display_name: string; avatar_color: string }[]>> {
  if (!supabase) return { ok: false, reason: "offline" };
  const me = cloud.user();
  if (!me) return { ok: false, reason: "guest" };
  let { data, error } = await supabase.rpc("search_players", { p_query: query });
  if (error && missing(error)) ({ data, error } = await supabase.from("profiles").select("id, display_name, avatar_color").ilike("display_name", `${query.replace(/[%_]/g, "")}%`).limit(10));
  if (error) return { ok: false, reason: missing(error) ? "missing" : "error", message: error.message };
  return { ok: true, data: ((data ?? []) as { id: string; display_name: string; avatar_color: string }[]).filter(row => row.id !== me.id) };
}
export async function requestFriend(id: string): Promise<Result<null>> {
  if (!supabase) return { ok: false, reason: "offline" };
  if (!cloud.user()) return { ok: false, reason: "guest" };
  const { error } = await supabase.from("friendships").insert({ requester: cloud.user()!.id, addressee: id });
  if (error) return { ok: false, reason: missing(error) ? "missing" : "error", message: error.code === "23505" ? "Already friends or a request is pending." : error.message };
  return { ok: true, data: null };
}
export async function respondFriend(friendshipId: number, accept: boolean): Promise<Result<null>> {
  if (!supabase || !cloud.user()) return { ok: false, reason: "guest" };
  const { error } = accept
    ? await supabase.from("friendships").update({ status: "accepted", responded_at: new Date().toISOString() }).eq("id", friendshipId)
    : await supabase.from("friendships").delete().eq("id", friendshipId);
  if (error) return { ok: false, reason: missing(error) ? "missing" : "error", message: error.message };
  return { ok: true, data: null };
}

// ── public profiles ────────────────────────────────────────────────────────────────────────────
export async function fetchPublicProfile(name: string): Promise<Result<PublicProfile | null>> {
  if (!supabase) return { ok: false, reason: "offline" };
  try {
    const { data, error } = await supabase.rpc("public_profile", { p_name: name });
    if (!error) return { ok: true, data: (data as PublicProfile | null) ?? null };
    if (!missing(error)) return { ok: false, reason: "error", message: error.message };
    // migration not applied yet: assemble the same public fields from tables that are already readable
    const { data: prof, error: profError } = await supabase.from("profiles").select("id, display_name, avatar_color, created_at").ilike("display_name", name.replace(/[%_]/g, "")).limit(1).maybeSingle<{ id: string; display_name: string; avatar_color: string; created_at: string }>();
    if (profError) return { ok: false, reason: missing(profError) ? "missing" : "error" };
    if (!prof) return { ok: true, data: null };
    const [{ data: rating }, { data: bests }] = await Promise.all([
      supabase.from("ratings").select("rating, peak, games, wins, losses").eq("user_id", prof.id).maybeSingle<{ rating: number; peak: number; games: number; wins: number; losses: number }>(),
      supabase.from("leaderboard_entries").select("mode, value").eq("user_id", prof.id).eq("period", "all"),
    ]);
    return { ok: true, data: {
      display_name: prof.display_name, avatar_color: prof.avatar_color, joined: prof.created_at,
      rating: rating?.rating ?? 1000, peak: rating?.peak ?? 1000, ranked_games: rating?.games ?? 0, ranked_wins: rating?.wins ?? 0, ranked_losses: rating?.losses ?? 0,
      wins: 0, losses: 0, best_reaction_ms: null, best_win_streak: 0,
      bests: Object.fromEntries(((bests ?? []) as { mode: string; value: number }[]).map(row => [row.mode, Number(row.value)])),
    } };
  } catch { return { ok: false, reason: "offline" }; }
}

// ── tournaments ────────────────────────────────────────────────────────────────────────────────
export async function saveTournamentCloud(t: { id: string; name: string; mode: string; size: number; entrants: unknown; bracket: unknown; winner: string | null }) {
  if (!supabase || !cloud.user() || !/^[0-9a-f-]{36}$/.test(t.id)) return false;
  const { error } = await supabase.from("tournaments").upsert({ id: t.id, owner_id: cloud.user()!.id, name: t.name, mode: t.mode, size: t.size, entrants: t.entrants, bracket: t.bracket, winner: t.winner, finished_at: t.winner ? new Date().toISOString() : null });
  return !error;
}
