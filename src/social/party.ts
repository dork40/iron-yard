// Party lobby: up to 8 players on a Supabase realtime broadcast channel. The host owns the state and
// rebroadcasts it; everyone plays the same seeded round at once and the host keeps the running board.
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "../services/supabase";
import { esc } from "../ui/site";
import { compare, formatScore, newSeed, playRound, soloBlurb, soloModes, soloName, type SoloMode } from "./minigames";
import { myName } from "./net";

export type Member = { id: string; name: string; color: string; joinedAt: number };
export type PartyState = {
  code: string; host: string; members: Member[]; mode: SoloMode; seed: number; round: number;
  phase: "lobby" | "playing" | "results"; results: Record<string, number>; totals: Record<string, number>;
  history: { round: number; mode: SoloMode; results: Record<string, number> }[];
};
export const partyMax = 8;

const meId = (() => { try { const v = sessionStorage.getItem("hn-party-id") ?? crypto.randomUUID(); sessionStorage.setItem("hn-party-id", v); return v; } catch { return crypto.randomUUID(); } })();
const myColor = () => { try { return localStorage.getItem("high-noon-avatar") ?? "#e0662e"; } catch { return "#e0662e"; } };

let channel: RealtimeChannel | null = null;
let state: PartyState | null = null;
let status: "idle" | "connecting" | "joined" | "full" | "error" | "offline" = "idle";
let notice = "";
let playedRound = -1;
let playing = false;
let hostEl: HTMLElement | null = null;
let hostSeen = 0;
let abort: AbortController | null = null;

export const party = { state: () => state, code: () => state?.code ?? null, isHost: () => state?.host === meId, me: meId, status: () => status };

function partyCode() { const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; return Array.from(crypto.getRandomValues(new Uint32Array(5)), v => a[v % a.length]).join(""); }
function rerender() { if (hostEl?.isConnected) renderParty(hostEl); }
function broadcast() { if (channel && state && party.isHost()) void channel.send({ type: "broadcast", event: "state", payload: state }); }

function connect(code: string, asHost: boolean) {
  if (!supabase) { status = "offline"; notice = "Parties need the online service, which isn't configured here."; rerender(); return; }
  leaveParty(false);
  status = "connecting"; notice = ""; playedRound = -1;
  const me: Member = { id: meId, name: myName(), color: myColor(), joinedAt: Date.now() };
  if (asHost) state = { code, host: meId, members: [me], mode: "original-quick-draw", seed: newSeed(), round: 0, phase: "lobby", results: {}, totals: { [meId]: 0 }, history: [] };
  else state = null;
  channel = supabase.channel(`party:${code}`, { config: { broadcast: { self: false }, presence: { key: meId } } });
  channel.on("broadcast", { event: "state" }, msg => {
    const next = msg.payload as PartyState;
    if (party.isHost() && next.host === meId) return;
    hostSeen = Date.now();
    if (!next.members.some(m => m.id === meId)) { if (next.members.length >= partyMax) { status = "full"; notice = "That party already has eight guns."; } state = next; rerender(); return; }
    const roundChanged = state?.round !== next.round || state?.phase !== next.phase;
    state = next; status = "joined";
    if (roundChanged || !playing) rerender();
  }).on("broadcast", { event: "score" }, msg => {
    const { id, round, value } = msg.payload as { id: string; round: number; value: number };
    if (!party.isHost() || !state || state.round !== round || state.phase !== "playing" || !state.members.some(m => m.id === id)) return;
    state.results[id] = value; maybeFinishRound(); broadcast(); if (!playing) rerender();
  }).on("broadcast", { event: "hello" }, () => { broadcast(); })
    .on("presence", { event: "sync" }, () => {
      if (!party.isHost() || !state || !channel) return;
      const present = Object.values(channel.presenceState<Member>()).map(list => list[0]!).filter(Boolean).sort((a, b) => a.joinedAt - b.joinedAt);
      const keep = state.members.filter(m => present.some(p => p.id === m.id));
      present.forEach(p => { if (!keep.some(m => m.id === p.id) && keep.length < partyMax) keep.push({ id: p.id, name: p.name, color: p.color, joinedAt: p.joinedAt }); });
      if (!keep.some(m => m.id === meId)) keep.unshift(me);
      state.members = keep;
      keep.forEach(m => { state!.totals[m.id] ??= 0; });
      maybeFinishRound(); broadcast(); if (!playing) rerender();
    })
    .subscribe(async s => {
      if (s === "SUBSCRIBED") {
        await channel?.track(me);
        if (asHost) { status = "joined"; broadcast(); }
        else { void channel?.send({ type: "broadcast", event: "hello", payload: { id: meId } }); window.setTimeout(() => { if (status === "connecting") { status = "error"; notice = `No host answered for party ${code}. Check the code.`; rerender(); } }, 7000); }
        rerender();
      } else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT") { status = "error"; notice = "Couldn't reach the realtime service."; rerender(); }
    });
  rerender();
}
function maybeFinishRound() {
  if (!state || state.phase !== "playing") return;
  if (state.members.every(m => state!.results[m.id] !== undefined)) finishRound();
}
// Placement points: first place earns one point per rival beaten; ties share the higher place.
function finishRound() {
  if (!state) return;
  const entries = Object.entries(state.results).filter(([id]) => state!.members.some(m => m.id === id));
  entries.forEach(([id, value]) => { const beaten = entries.filter(([, other]) => compare(state!.mode, value, other) < 0).length; state!.totals[id] = (state!.totals[id] ?? 0) + beaten; });
  state.history.push({ round: state.round, mode: state.mode, results: { ...state.results } });
  state.phase = "results";
}

export function createParty() { connect(partyCode(), true); }
export function joinParty(raw: string) { const code = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, ""); if (code.length !== 5) { notice = "Party codes are five characters."; rerender(); return; } connect(code, false); }
export function leaveParty(render = true) {
  abort?.abort(); abort = null; playing = false;
  if (channel && supabase) void supabase.removeChannel(channel);
  channel = null; state = null; status = "idle";
  if (render) rerender();
}
function hostStart(mode: SoloMode) {
  if (!state || !party.isHost()) return;
  state.mode = mode; state.seed = newSeed(); state.round += 1; state.phase = "playing"; state.results = {};
  broadcast(); rerender();
}
function hostEndRound() { if (!state || !party.isHost() || state.phase !== "playing") return; finishRound(); broadcast(); rerender(); }

async function playMine(stage: HTMLElement) {
  if (!state || playing || playedRound === state.round) return;
  playing = true; playedRound = state.round;
  const round = state.round;
  abort = new AbortController();
  const result = await playRound(stage, state.mode, state.seed, `ROUND ${round}`, abort.signal);
  playing = false; abort = null;
  if (!state || state.round !== round) { rerender(); return; }
  if (party.isHost()) { state.results[meId] = result.value; maybeFinishRound(); broadcast(); }
  else { state.results[meId] = result.value; void channel?.send({ type: "broadcast", event: "score", payload: { id: meId, round, value: result.value } }); }
  rerender();
}

function scoreboard(s: PartyState) {
  const rows = [...s.members].sort((a, b) => (s.totals[b.id] ?? 0) - (s.totals[a.id] ?? 0));
  return `<table class="sg-board"><thead><tr><th>#</th><th>GUN</th>${s.history.slice(-4).map(h => `<th title="${soloName[h.mode]}">R${h.round}</th>`).join("")}<th>PTS</th></tr></thead><tbody>${rows.map((m, i) => `<tr${m.id === meId ? ' class="me"' : ""}><td>${i + 1}</td><td><i class="sg-dot" style="background:${esc(m.color)}"></i>${esc(m.name)}${m.id === s.host ? ' <span class="sg-tag">HOST</span>' : ""}</td>${s.history.slice(-4).map(h => `<td>${h.results[m.id] !== undefined ? formatScore(h.mode, h.results[m.id]!) : "—"}</td>`).join("")}<td><b>${s.totals[m.id] ?? 0}</b></td></tr>`).join("")}</tbody></table>`;
}

export function renderParty(host: HTMLElement) {
  hostEl = host;
  if (playing) return; // never wipe a round in progress
  const s = state;
  if (!s || status === "idle" || status === "offline" || status === "full" || (status === "error" && !s)) {
    host.innerHTML = `<section class="sg-panel sg-party-start"><p class="eyebrow">PARTY LOBBY · UP TO ${partyMax}</p><h2>ROUND UP THE POSSE</h2>
      <p class="sg-muted">Everyone plays the same seeded round at the same time: Quick Draw, Bottle Shot or Trail Trace. The host calls the next event; placement points pile up across games. No account needed.</p>
      <div class="sg-split"><div><p class="eyebrow">HOST</p><button class="primary" id="sg-p-create">START A PARTY</button></div>
      <div><p class="eyebrow">JOIN</p><div class="sg-form-row"><label>PARTY CODE<input id="sg-p-code" maxlength="5" placeholder="ABCDE" autocomplete="off"></label><button class="outline" id="sg-p-join">JOIN</button></div></div></div>
      <p class="sg-note" aria-live="polite">${esc(notice)}</p></section>`;
    host.querySelector("#sg-p-create")!.addEventListener("click", createParty);
    const join = () => joinParty(host.querySelector<HTMLInputElement>("#sg-p-code")!.value);
    host.querySelector("#sg-p-join")!.addEventListener("click", join);
    host.querySelector("#sg-p-code")!.addEventListener("keydown", e => { if ((e as KeyboardEvent).key === "Enter") join(); });
    return;
  }
  if (status === "connecting" && !s.members.some(m => m.id === meId)) { host.innerHTML = `<section class="sg-panel"><p class="eyebrow">PARTY ${esc(s.code)}</p><h2>KNOCKING ON THE SALOON DOOR…</h2><button class="outline" id="sg-p-leave">CANCEL</button></section>`; host.querySelector("#sg-p-leave")!.addEventListener("click", () => leaveParty()); return; }
  const isHost = party.isHost();
  const link = `${location.origin}${location.pathname}#party/${s.code}`;
  const waiting = s.members.filter(m => s.results[m.id] === undefined).map(m => m.name);
  const latest = s.history[s.history.length - 1];
  const ranking = latest ? Object.entries(latest.results).sort((a, b) => compare(latest.mode, a[1], b[1])) : [];
  const picker = `<div class="sg-mode-pick">${soloModes.map(m => `<button class="sg-mode-card" data-party-mode="${m}"><b>${soloName[m].toUpperCase()}</b><span>${soloBlurb[m]}</span></button>`).join("")}</div>`;
  host.innerHTML = `<section class="sg-panel sg-party" data-phase="${s.phase}">
    <div class="sg-row-between"><div><p class="eyebrow">PARTY · ${s.members.length}/${partyMax} GUNS${s.round ? ` · ROUND ${s.round}` : ""}</p><h2 class="sg-code-h">${esc(s.code)}</h2></div>
    <div class="sg-actions"><button class="outline sm" id="sg-p-copy" data-link="${esc(link)}">COPY INVITE</button><button class="outline sm" id="sg-p-bracket">BRACKET FROM PARTY</button><button class="sg-link" id="sg-p-leave">LEAVE</button></div></div>
    <div class="sg-party-grid"><div class="sg-party-main">
    ${s.phase === "lobby" ? (isHost ? `<p class="eyebrow">YOU'RE THE HOST · PICK THE FIRST EVENT</p>${picker}` : `<div class="sg-wait"><h3>WAITING ON THE HOST</h3><p class="sg-muted">The host picks the first event. Stretch your trigger finger.</p></div>`) : ""}
    ${s.phase === "playing" ? (playedRound === s.round || s.results[meId] !== undefined ? `<div class="sg-wait"><h3>${soloName[s.mode].toUpperCase()} · ROUND ${s.round}</h3><p class="sg-muted">Your shot is in. Waiting on ${waiting.map(esc).join(", ") || "the board"}.</p>${isHost ? `<button class="outline sm" id="sg-p-end">CALL THE ROUND</button>` : ""}</div>` : `<div id="sg-p-stage" class="sg-match-stage"></div>`) : ""}
    ${s.phase === "results" && latest ? `<div class="sg-results"><p class="eyebrow">ROUND ${latest.round} · ${soloName[latest.mode].toUpperCase()}</p><ol>${ranking.map(([id, v]) => { const m = s.members.find(x => x.id === id); return `<li><span>${esc(m?.name ?? "Gone west")}</span><b>${formatScore(latest.mode, v)}</b></li>`; }).join("")}</ol>
      ${isHost ? `<p class="eyebrow">CALL THE NEXT EVENT</p>${picker}` : `<p class="sg-muted">The host is picking the next event…</p>`}</div>` : ""}
    </div><aside class="sg-party-side"><p class="eyebrow">RUNNING SCORE</p>${scoreboard(s)}</aside></div>
    <p class="sg-note" aria-live="polite">${esc(notice)}</p></section>`;
  host.querySelector("#sg-p-leave")!.addEventListener("click", () => leaveParty());
  host.querySelector("#sg-p-copy")!.addEventListener("click", e => { const b = e.currentTarget as HTMLButtonElement; void navigator.clipboard?.writeText(b.dataset.link!).then(() => { b.textContent = "LINK COPIED"; }, () => { b.textContent = s.code; }); });
  host.querySelector("#sg-p-bracket")!.addEventListener("click", () => window.dispatchEvent(new CustomEvent("hn:party-bracket", { detail: s.members.map(m => m.name) })));
  host.querySelector("#sg-p-end")?.addEventListener("click", hostEndRound);
  host.querySelectorAll<HTMLButtonElement>("[data-party-mode]").forEach(b => b.addEventListener("click", () => hostStart(b.dataset.partyMode as SoloMode)));
  const stage = host.querySelector<HTMLElement>("#sg-p-stage");
  if (stage) void playMine(stage);
  // a guest whose host went quiet for a long time gets told
  if (!isHost && hostSeen && Date.now() - hostSeen > 60_000) notice = "The host has gone quiet.";
}
