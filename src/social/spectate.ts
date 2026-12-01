// Read-only spectator for an online classic duel. Joins its own realtime channel on the duel_rooms row
// (postgres_changes) and renders the shared round state. It never writes, tracks, or broadcasts anything.
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "../services/supabase";
import { esc } from "../ui/site";
import type { MultiplayerRound, RoomRoundState } from "../types";

type Row = { code: string; host_id: string; guest_id: string | null; mode: string; status: string; round_state: RoomRoundState | null; created_at: string };
let channel: RealtimeChannel | null = null;
let row: Row | null = null;
let gone = false;
let error = "";
let log: string[] = [];
let hostEl: HTMLElement | null = null;
let watching = "";

export const spectator = { readOnly: true as const, code: () => watching || null };

export async function spectate(code: string, host: HTMLElement) {
  stopSpectating();
  watching = code.toUpperCase(); hostEl = host; row = null; gone = false; error = ""; log = [];
  draw();
  if (!supabase) { error = "Spectating needs the online service."; draw(); return; }
  // duel rooms are readable by any signed-in session (anonymous counts); reading creates nothing in the room
  const { data: session } = await supabase.auth.getSession();
  if (!session.session) { const { error: authError } = await supabase.auth.signInAnonymously(); if (authError) { error = "Couldn't open a viewer session."; draw(); return; } }
  const { data, error: readError } = await supabase.from("duel_rooms").select("code, host_id, guest_id, mode, status, round_state, created_at").eq("code", watching).maybeSingle<Row>();
  if (readError) { error = "That duel can't be read right now."; draw(); return; }
  if (!data) { gone = true; draw(); return; }
  row = data; note(row); draw();
  const target = watching;
  channel = supabase.channel(`spectate-${target}-${crypto.randomUUID().slice(0, 8)}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "duel_rooms", filter: `code=eq.${target}` }, payload => {
      if (watching !== target) return;
      if (payload.eventType === "DELETE") { gone = true; draw(); return; }
      row = payload.new as Row; note(row); draw();
    }).subscribe();
}
export function stopSpectating() { if (channel && supabase) void supabase.removeChannel(channel); channel = null; watching = ""; }

const name = (s: RoomRoundState | null, side: "host" | "guest") => (side === "host" ? s?.hostName : s?.guestName) ?? (side === "host" ? "HOST" : "CHALLENGER");
function note(r: Row) {
  const round = r.round_state?.round;
  if (!round?.winner) return;
  const line = `${round.gameMode ? round.gameMode.replaceAll("-", " ").toUpperCase() : r.mode.toUpperCase()}: ${round.winner === "tie" ? "DEAD EVEN" : `${name(r.round_state, round.winner)} takes it`}`;
  if (log[0] !== line) log = [line, ...log].slice(0, 6);
}
function actionText(round: MultiplayerRound | undefined, side: "host" | "guest") {
  const action = side === "host" ? round?.hostAction : round?.guestAction;
  if (!action) return round ? "aiming…" : "";
  const a = action as unknown as { reactionMs?: number; falseStart?: boolean; score?: number; choice?: string };
  if (a.falseStart) return "FALSE START";
  if (typeof a.score === "number") return `${a.score} pts`;
  if (a.choice) return a.choice.toUpperCase();
  return typeof a.reactionMs === "number" ? `${Math.round(a.reactionMs)} ms` : "fired";
}
function draw() {
  const host = hostEl;
  if (!host?.isConnected) return;
  if (error || gone || !row) {
    host.innerHTML = `<section class="sg-panel sg-spectate"><p class="eyebrow">SPECTATING · ${esc(watching)}</p><h2>${error ? "NO VIEW OF THE STREET" : gone ? "THE STREET IS EMPTY" : "FINDING A SEAT ON THE PORCH…"}</h2><p class="sg-muted">${esc(error || (gone ? "That duel has ended or the room closed." : "Reading the duel."))}</p><button class="outline" data-social-go="friends">BACK TO FRIENDS</button></section>`;
    return;
  }
  const s = row.round_state;
  const round = s?.round;
  const hostWins = round?.seriesHostWins ?? (round?.winner === "host" ? 1 : 0);
  const guestWins = round?.seriesGuestWins ?? (round?.winner === "guest" ? 1 : 0);
  const phase = row.status === "playing" ? (round?.winner ? "ROUND OVER" : round ? "GUNS DRAWN" : "STARTING") : row.status === "ready" ? "BOTH READY" : row.guest_id ? "IN THE LOBBY" : "WAITING FOR A CHALLENGER";
  host.innerHTML = `<section class="sg-panel sg-spectate" data-status="${esc(row.status)}"><div class="sg-row-between"><div><p class="eyebrow">SPECTATING · ROOM ${esc(row.code)} · READ ONLY</p><h2>${esc((round?.gameMode ?? row.mode).replaceAll("-", " ").toUpperCase())}</h2></div><span class="sg-live"><i></i>LIVE</span></div>
    <div class="sg-versus"><div class="sg-gun${round?.winner === "host" ? " won" : ""}"><b>${esc(name(s, "host"))}</b><span>${esc(actionText(round, "host"))}</span><strong>${hostWins}</strong></div><em>VS</em><div class="sg-gun${round?.winner === "guest" ? " won" : ""}"><b>${esc(row.guest_id ? name(s, "guest") : "—")}</b><span>${esc(actionText(round, "guest"))}</span><strong>${guestWins}</strong></div></div>
    <p class="sg-phase">${phase}${round?.seriesRound ? ` · ROUND ${round.seriesRound}` : ""}${round?.matchWinner ? ` · ${esc(name(s, round.matchWinner))} WINS THE SERIES` : ""}</p>
    ${log.length ? `<ul class="sg-log">${log.map(l => `<li>${esc(l)}</li>`).join("")}</ul>` : ""}
    <button class="outline" data-social-go="friends">STOP WATCHING</button></section>`;
}
