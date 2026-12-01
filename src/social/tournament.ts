// Single-elimination brackets (4/8/16). Matches are hot-seat seeded duels on one device,
// or results recorded by hand for matches played online. Saved to localStorage and, signed in, Supabase.
import { esc } from "../ui/site";
import { compare, formatScore, newSeed, playRound, soloModes, soloName, type SoloMode } from "./minigames";
import { saveTournamentCloud } from "./net";

export type Match = { a: string | null; b: string | null; sa?: number; sb?: number; winner?: string | null; seed?: number };
export type Tournament = { id: string; name: string; mode: SoloMode; size: 4 | 8 | 16; entrants: string[]; rounds: Match[][]; winner: string | null; createdAt: number };

const storeKey = "hn-tournaments-v1";
export function loadTournaments(): Tournament[] { try { return JSON.parse(localStorage.getItem(storeKey) ?? "[]") as Tournament[]; } catch { return []; } }
function persist(t: Tournament) {
  const list = loadTournaments().filter(x => x.id !== t.id);
  list.unshift(t);
  try { localStorage.setItem(storeKey, JSON.stringify(list.slice(0, 12))); } catch { /* optional */ }
  void saveTournamentCloud({ id: t.id, name: t.name, mode: t.mode, size: t.size, entrants: t.entrants, bracket: t.rounds, winner: t.winner });
}

export function sizeFor(count: number): 4 | 8 | 16 { return count <= 4 ? 4 : count <= 8 ? 8 : 16; }
// Standard seeding order so top seeds meet last (1v8, 4v5, 2v7, 3v6 ...).
function seedOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) { const n = order.length * 2 + 1; order = order.flatMap(s => [s, n - s]); }
  return order;
}
export function createTournament(name: string, mode: SoloMode, entrants: string[], fieldSize?: 4 | 8 | 16): Tournament {
  const clean = entrants.map(e => e.trim().slice(0, 24)).filter(Boolean).slice(0, 16);
  const size = Math.max(fieldSize ?? 4, sizeFor(clean.length)) as 4 | 8 | 16;
  const slots = seedOrder(size).map(seed => clean[seed - 1] ?? null);
  const rounds: Match[][] = [];
  const first: Match[] = [];
  for (let i = 0; i < size; i += 2) first.push({ a: slots[i]!, b: slots[i + 1]! });
  rounds.push(first);
  for (let n = size / 4; n >= 1; n /= 2) rounds.push(Array.from({ length: n }, () => ({ a: null, b: null })));
  const t: Tournament = { id: crypto.randomUUID(), name: name.trim().slice(0, 40) || "Frontier Cup", mode, size, entrants: clean, rounds, winner: null, createdAt: Date.now() };
  settleByes(t);
  return t;
}
// A bye (empty seat in round one) advances the other entrant without a match.
function settleByes(t: Tournament) {
  t.rounds[0]!.forEach((m, i) => { if (m.winner === undefined && (!m.a || !m.b) && (m.a || m.b)) advance(t, 0, i, (m.a ?? m.b)!); });
}
export function advance(t: Tournament, r: number, i: number, winner: string) {
  const m = t.rounds[r]![i]!;
  m.winner = winner;
  if (r === t.rounds.length - 1) { t.winner = winner; return; }
  const next = t.rounds[r + 1]![Math.floor(i / 2)]!;
  if (i % 2 === 0) next.a = winner; else next.b = winner;
}
export function nextMatch(t: Tournament): [number, number] | null {
  for (let r = 0; r < t.rounds.length; r++) for (let i = 0; i < t.rounds[r]!.length; i++) { const m = t.rounds[r]![i]!; if (m.a && m.b && !m.winner) return [r, i]; }
  return null;
}
const roundName = (t: Tournament, r: number) => { const left = t.rounds.length - r; return left === 1 ? "FINAL" : left === 2 ? "SEMIFINALS" : left === 3 ? "QUARTERFINALS" : "ROUND OF 16"; };

let current: Tournament | null = null;
let view: "setup" | "bracket" | "match" | "winner" = "setup";
let abort: AbortController | null = null;
let prefill: string[] = [];
export function prefillEntrants(names: string[]) { prefill = names.slice(0, 16); current = null; view = "setup"; }

export function renderTournament(host: HTMLElement) {
  abort?.abort(); abort = null;
  if (view === "setup" || !current) return setup(host);
  if (view === "winner" && current.winner) return winnerScreen(host, current);
  return bracket(host, current);
}

function setup(host: HTMLElement) {
  const saved = loadTournaments();
  const names = prefill.length ? prefill : ["", "", "", "", "", "", "", ""];
  host.innerHTML = `<section class="sg-panel sg-tourney-setup">
    <p class="eyebrow">TOURNAMENT · SINGLE ELIMINATION</p><h2>DRAW UP A BRACKET</h2>
    <p class="sg-muted">4, 8 or 16 guns. Each match is a seeded duel on this device: both players face the same pattern, one after the other. Played it online instead? Record the winner by hand.</p>
    <div class="sg-form-row"><label>NAME<input id="sg-t-name" maxlength="40" value="Frontier Cup"></label>
    <label>EVENT<select id="sg-t-mode">${soloModes.map(m => `<option value="${m}">${soloName[m]}</option>`).join("")}</select></label>
    <label>FIELD<select id="sg-t-size">${[4, 8, 16].map(n => `<option value="${n}"${n === sizeFor(Math.max(names.length, 4)) ? " selected" : ""}>${n} entrants</option>`).join("")}</select></label></div>
    <ol class="sg-entrants" id="sg-entrants">${names.map((n, i) => `<li><input data-entrant="${i}" maxlength="24" placeholder="Gun ${i + 1}" value="${esc(n)}"></li>`).join("")}</ol>
    <div class="sg-actions"><button class="outline" id="sg-t-fill">FILL WITH OUTLAWS</button><button class="primary" id="sg-t-create">DRAW THE BRACKET</button></div>
    <p class="sg-note" id="sg-t-note" aria-live="polite"></p>
    ${saved.length ? `<p class="eyebrow">PAST BRACKETS</p><ul class="sg-saved">${saved.slice(0, 6).map(t => `<li><button class="sg-link" data-open-t="${t.id}">${esc(t.name)}</button><span>${t.size} · ${soloName[t.mode]}</span><b>${t.winner ? `🏆 ${esc(t.winner)}` : "IN PROGRESS"}</b></li>`).join("")}</ul>` : ""}
  </section>`;
  const sizeSel = host.querySelector<HTMLSelectElement>("#sg-t-size")!;
  const list = host.querySelector<HTMLOListElement>("#sg-entrants")!;
  const resize = () => {
    const n = Number(sizeSel.value);
    const values = [...list.querySelectorAll<HTMLInputElement>("input")].map(i => i.value);
    list.innerHTML = Array.from({ length: n }, (_, i) => `<li><input data-entrant="${i}" maxlength="24" placeholder="Gun ${i + 1}" value="${esc(values[i] ?? "")}"></li>`).join("");
  };
  sizeSel.addEventListener("change", resize);
  if (names.length !== Number(sizeSel.value)) resize();
  const outlaws = ["Ash Mercer", "Dusty Rhodes", "Calamity Kate", "Six-Bit Sam", "Rattler Ruth", "Doc Halloway", "One-Eye Jack", "Belle Starr", "Tumble Tom", "Iron Annie", "Slim Pickens", "Mesa Mae", "Cactus Carl", "Prairie Pearl", "Gunsmoke Gus", "Lone Lou"];
  host.querySelector("#sg-t-fill")!.addEventListener("click", () => list.querySelectorAll<HTMLInputElement>("input").forEach((input, i) => { if (!input.value.trim()) input.value = outlaws[i] ?? `Gun ${i + 1}`; }));
  host.querySelector("#sg-t-create")!.addEventListener("click", () => {
    const entrants = [...list.querySelectorAll<HTMLInputElement>("input")].map(i => i.value.trim()).filter(Boolean);
    const note = host.querySelector<HTMLElement>("#sg-t-note")!;
    if (entrants.length < Number(sizeSel.value) / 2 + 1) { note.textContent = `Need at least ${Number(sizeSel.value) / 2 + 1} names for a ${sizeSel.value}-gun bracket.`; return; }
    if (new Set(entrants.map(e => e.toLowerCase())).size !== entrants.length) { note.textContent = "Every gun needs a different name."; return; }
    current = createTournament(host.querySelector<HTMLInputElement>("#sg-t-name")!.value, host.querySelector<HTMLSelectElement>("#sg-t-mode")!.value as SoloMode, entrants, Number(sizeSel.value) as 4 | 8 | 16);
    prefill = []; persist(current); view = "bracket"; renderTournament(host);
  });
  host.querySelectorAll<HTMLButtonElement>("[data-open-t]").forEach(b => b.addEventListener("click", () => { current = loadTournaments().find(t => t.id === b.dataset.openT) ?? null; view = current?.winner ? "winner" : "bracket"; renderTournament(host); }));
}
function matchCard(t: Tournament, m: Match, r: number, i: number, live: boolean) {
  const seat = (name: string | null, score: number | undefined) => `<div class="sg-seat${m.winner && m.winner === name ? " won" : ""}${m.winner && name && m.winner !== name ? " lost" : ""}"><span>${name ? esc(name) : r === 0 ? "<i>bye</i>" : "<i>—</i>"}</span><b>${score !== undefined ? formatScore(t.mode, score) : ""}</b></div>`;
  return `<div class="sg-match${live ? " live" : ""}" data-r="${r}" data-i="${i}">${seat(m.a, m.sa)}${seat(m.b, m.sb)}${live ? `<div class="sg-match-actions"><button class="primary sm" data-play="${r}:${i}">PLAY</button><button class="sg-link" data-record="${r}:${i}:a">${esc(m.a!)} won</button><button class="sg-link" data-record="${r}:${i}:b">${esc(m.b!)} won</button></div>` : ""}</div>`;
}
function bracket(host: HTMLElement, t: Tournament) {
  const next = nextMatch(t);
  host.innerHTML = `<section class="sg-panel sg-bracket-wrap">
    <div class="sg-row-between"><div><p class="eyebrow">${t.size}-GUN BRACKET · ${soloName[t.mode].toUpperCase()}</p><h2>${esc(t.name)}</h2></div><button class="outline sm" id="sg-t-new">NEW BRACKET</button></div>
    <div class="sg-bracket" style="--cols:${t.rounds.length}">${t.rounds.map((round, r) => `<div class="sg-col"><p class="sg-col-head">${roundName(t, r)}</p><div class="sg-col-body">${round.map((m, i) => matchCard(t, m, r, i, Boolean(next && next[0] === r && next[1] === i))).join("")}</div></div>`).join("")}</div>
    <div id="sg-match-stage" class="sg-match-stage"></div>
  </section>`;
  host.querySelector("#sg-t-new")!.addEventListener("click", () => { current = null; view = "setup"; renderTournament(host); });
  host.querySelectorAll<HTMLButtonElement>("[data-record]").forEach(b => b.addEventListener("click", () => {
    const [r, i, side] = b.dataset.record!.split(":");
    const m = t.rounds[Number(r)]![Number(i)]!;
    advance(t, Number(r), Number(i), (side === "a" ? m.a : m.b)!);
    persist(t); view = t.winner ? "winner" : "bracket"; renderTournament(host);
  }));
  host.querySelectorAll<HTMLButtonElement>("[data-play]").forEach(b => b.addEventListener("click", () => { const [r, i] = b.dataset.play!.split(":").map(Number); void playMatch(host, t, r!, i!); }));
}

async function playMatch(host: HTMLElement, t: Tournament, r: number, i: number) {
  const m = t.rounds[r]![i]!;
  const stage = host.querySelector<HTMLElement>("#sg-match-stage")!;
  host.querySelector(".sg-bracket")?.classList.add("dim");
  abort = new AbortController();
  const signal = abort.signal;
  const handoff = (name: string, line: string) => new Promise<void>(resolve => {
    stage.innerHTML = `<div class="sg-handoff"><p class="eyebrow">${roundName(t, r)} · ${line}</p><h2>${esc(name)}<br><small>STEPS INTO THE STREET</small></h2><p class="sg-muted">${line === "SECOND GUN" ? "Same pattern as your rival. No peeking." : "Hand the device over. Ready when you are."}</p><button class="primary big" id="sg-ready" data-ready>I'M READY</button></div>`;
    stage.scrollIntoView({ block: "nearest" });
    stage.querySelector("#sg-ready")!.addEventListener("click", () => resolve(), { once: true });
  });
  for (let attempt = 0; attempt < 5 && !signal.aborted; attempt++) {
    const seed = newSeed();
    m.seed = seed;
    await handoff(m.a!, "FIRST GUN");
    if (signal.aborted) return;
    const a = await playRound(stage, t.mode, seed, m.a!, signal);
    await handoff(m.b!, "SECOND GUN");
    if (signal.aborted) return;
    const bScore = await playRound(stage, t.mode, seed, m.b!, signal);
    m.sa = a.value; m.sb = bScore.value;
    const diff = compare(t.mode, a.value, bScore.value);
    if (diff !== 0) { advance(t, r, i, diff < 0 ? m.a! : m.b!); break; }
    stage.innerHTML = `<div class="sg-handoff"><h2>DEAD EVEN</h2><p class="sg-muted">${formatScore(t.mode, a.value)} each. Reload and go again.</p></div>`;
    await new Promise(res => window.setTimeout(res, 1200));
  }
  if (!m.winner) advance(t, r, i, m.a!); // five straight ties: the higher seed advances
  persist(t);
  abort = null;
  view = t.winner ? "winner" : "bracket";
  renderTournament(host);
}

function winnerScreen(host: HTMLElement, t: Tournament) {
  const final = t.rounds[t.rounds.length - 1]![0]!;
  const runner = final.a === t.winner ? final.b : final.a;
  host.innerHTML = `<section class="sg-panel sg-winner"><p class="eyebrow">${esc(t.name)} · ${t.size}-GUN ${soloName[t.mode].toUpperCase()}</p>
    <div class="sg-trophy" aria-hidden="true"><svg viewBox="0 0 64 64" width="88" height="88"><path d="M18 8h28v10c0 12-6 20-14 22-8-2-14-10-14-22Z" fill="#e2b04a" stroke="#7a4b14" stroke-width="2"/><path d="M18 12H8c0 9 5 14 11 15M46 12h10c0 9-5 14-11 15" fill="none" stroke="#e2b04a" stroke-width="3"/><rect x="28" y="40" width="8" height="8" fill="#c9a25a"/><rect x="20" y="48" width="24" height="7" rx="1" fill="#7a4b14"/></svg></div>
    <h1 class="sg-champ">${esc(t.winner!)}</h1><p class="sg-sub">CHAMPION OF THE BRACKET</p>
    ${runner ? `<p class="sg-muted">Took the final over ${esc(runner)}${final.sa !== undefined ? ` · ${formatScore(t.mode, final.a === t.winner ? final.sa : final.sb!)} to ${formatScore(t.mode, final.a === t.winner ? final.sb! : final.sa)}` : ""}.</p>` : ""}
    <div class="sg-actions"><button class="outline" id="sg-t-view">VIEW BRACKET</button><button class="primary" id="sg-t-again">NEW BRACKET</button></div></section>`;
  host.querySelector("#sg-t-view")!.addEventListener("click", () => { view = "bracket"; renderTournament(host); });
  host.querySelector("#sg-t-again")!.addEventListener("click", () => { prefill = t.entrants; current = null; view = "setup"; renderTournament(host); });
}
