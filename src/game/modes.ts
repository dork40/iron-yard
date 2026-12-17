// Iron Yard game modes on top of the bomb-defusal core in ironyard.ts:
//   bomb (existing rules, optional Ranked), deathmatch (FFA, respawns, free guns), arms race (gun game), aim trainer.
// Also owns: killcam/round replay wiring, skins inventory menu, gamepad menu navigation, and the
// 'iy:match-end' stats event. ironyard.ts calls into this through small hooks marked "[modes]".
import * as THREE from "three";
import { eyeOf, makeActor, modeRules, isEnemy, canSee, type Actor, type ShotResult } from "./combat";
import { makeBrain, type BotSkill, type Brain } from "./bots";
import type { Box } from "./map-data";
import type { Match } from "./match";
import type { NavGrid } from "./nav";
import type { Pad, PadState } from "./pad";
import type { FpsPlayer } from "./player";
import type { Characters, ViewModel } from "./render3d";
import { KillCam } from "./killcam";
import * as clips from "../services/clips";
import { earnFromMatch, renderInventory, skinState } from "./skins";
import { DRILLS, Trainer, type Drill, type TrainerResult } from "./trainer";
import { weapons, type Team, type WeaponId } from "./weapons";
import type { World } from "./world";
import { HOP_PADS } from "./map-data";

export type GameMode = "bomb" | "wingman" | "duel" | "deathmatch" | "armsrace" | "trainer" | "bhop";
type ModeOpts = { mode: GameMode; ranked: boolean; drill: Drill };
const MODE_KEY = "iy-mode-v1";
export const loadModeOpts = (): ModeOpts => { try { return { mode: "bomb", ranked: false, drill: "flick", ...JSON.parse(localStorage.getItem(MODE_KEY) ?? "{}") }; } catch { return { mode: "bomb", ranked: false, drill: "flick" }; } };
const saveModeOpts = (o: ModeOpts) => localStorage.setItem(MODE_KEY, JSON.stringify(o));

export const MODES: { id: GameMode; name: string; desc: string }[] = [
  { id: "bomb", name: "Bomb Defusal", desc: "5v5 rounds, economy, plant or defuse" },
  { id: "wingman", name: "Wingman", desc: "2v2 on Cistern · one bombsite · first to 9" },
  { id: "duel", name: "Aim Duel", desc: "1v1 on Aim Yard · rotating guns · first to 10" },
  { id: "deathmatch", name: "Deathmatch", desc: "Free-for-all · 10 min or 50 kills · free guns" },
  { id: "armsrace", name: "Arms Race", desc: "Gun game: every kill upgrades your weapon" },
  { id: "bhop", name: "Bhop Course", desc: "Hop Yard · hold jump to bunny-hop · beat your best time" },
  { id: "trainer", name: "Aim Trainer", desc: "Flick, reaction, tracking, spray drills" },
];
export const ARMS_LADDER: WeaponId[] = ["mp9", "mx10", "nova", "m4", "ak", "ssg", "awp", "ranger50", "k12", "p18", "knife"];
const DM = { kills: 50, ms: 10 * 60_000, bots: 9, respawn: 3000, protect: 2000 };
const AR_MS = 15 * 60_000;
// 1v1 aim duels: both players get the same guns, which rotate every 3 rounds; instant rounds, first to 10
export const DUEL_LOADOUTS: { name: string; primary?: WeaponId; secondary: WeaponId }[] = [
  { name: "Rifles", primary: "ak", secondary: "ranger50" }, { name: "Ranger .50 only", secondary: "ranger50" }, { name: "Lonestar .338", primary: "awp", secondary: "p18" },
  { name: "Yardline-4", primary: "m4", secondary: "k12" }, { name: "SMGs", primary: "mp9", secondary: "p18" }, { name: "Kestrel", primary: "ssg", secondary: "ranger50" },
];
const DUEL = { toWin: 10, perLoadout: 3, nextRoundMs: 1400 };
const BHOP_BEST = "iy-bhop-best-v1";
const BOT_NAMES = ["Rook", "Vance", "Mako", "Dune", "Hex", "Kilo", "Brick", "Nova", "Ash", "Juno", "Rhett", "Cole", "Wren", "Sable"];
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[c]!);

/** Menu markup inserted into the Iron Yard menu card. */
export function modesMenuMarkup() {
  const o = loadModeOpts();
  return `<label class="iy-label">MODE</label>
  <div class="iy-modes" id="iy-modes">${MODES.map(m => `<button class="iy-mode${m.id === o.mode ? " on" : ""}" data-mode-pick="${m.id}"><b>${m.name}</b><span>${m.desc}</span></button>`).join("")}</div>
  <div class="iy-mode-extra" data-for="bomb"><button class="iy-chip${o.ranked ? " on" : ""}" id="iy-ranked">RANKED ${o.ranked ? "ON" : "OFF"}</button><small>Ranked: 5v5 vs veteran bots, full match (first to 13). Counts toward your rating.</small></div>
  <div class="iy-mode-extra" data-for="trainer"><label class="iy-label">DRILL</label><div class="iy-opt">${DRILLS.map(d => `<button class="iy-chip${d.id === o.drill ? " on" : ""}" data-drill="${d.id}" title="${d.desc}">${d.name}</button>`).join("")}</div><small id="iy-drill-desc">${DRILLS.find(d => d.id === o.drill)!.desc}</small></div>`;
}

export type ModeCtx = {
  root: HTMLElement; scene: THREE.Scene; camera: THREE.PerspectiveCamera; chars: Characters; vm: ViewModel; pad: Pad; touch: boolean;
  actors(): Actor[]; brains(): Brain[]; me(): Actor; player(): FpsPlayer; world(): World; nav(): NavGrid; match(): Match; getBoxes(): Box[];
  playing(): boolean; skill(): BotSkill;
  equip(a: Actor, slot: Actor["slot"], fresh?: boolean): void; center(text: string, ms?: number): void;
  kill(killer: Actor, victim: Actor, weapon: WeaponId, head: boolean): void;
  /** stop the simulation (match over) without leaving the HUD */
  end(): void; quit(): void; restart(): void; lockPointer(): void;
};
export type Modes = ReturnType<typeof createModes>;

export function createModes(ctx: ModeCtx) {
  const root = ctx.root, $ = (id: string) => root.querySelector<HTMLElement>("#" + id)!;
  let mo = loadModeOpts(), active: GameMode = "bomb", ranked = false, startedAt = 0, headshots = 0, finished = false, wingman = false;
  const duel = { score: new Map<number, number>(), round: 0, nextAt: 0 };
  const hop = { check: 0, startAt: 0, falls: 0, done: false, best: Number(localStorage.getItem(BHOP_BEST)) || 0 };
  const padUnder = (a: Actor) => HOP_PADS.findIndex(p => Math.abs(a.body.pos.x - p.x) <= p.w / 2 + .2 && Math.abs(a.body.pos.z - p.z) <= p.d / 2 + .2 && Math.abs(a.body.pos.y - p.y) < .12);
  function hopTo(i: number) { const p = HOP_PADS[i], a = ctx.me(); a.body.pos.set(p.x, p.y, p.z); a.body.vel.set(0, 0, 0); a.body.grounded = true; const pl = ctx.player(); pl.yaw = 0; pl.pitch = 0; a.yaw = 0; }
  const deadAt = new Map<number, number>(), protectedUntil = new Map<number, number>(), level = new Map<number, number>(), roam = new Map<number, number>();
  const kc = new KillCam(ctx.scene);
  let afterKillcam: (() => void) | undefined;

  // ── DOM: overlays + a generic panel for inventory/results ──
  const mpanel = document.createElement("div"); mpanel.className = "iy-panel iy-mpanel"; mpanel.id = "iy-mpanel"; mpanel.hidden = true; root.append(mpanel);
  const kcEl = document.createElement("div"); kcEl.className = "iy-killcam"; kcEl.hidden = true;
  kcEl.innerHTML = `<div class="iy-kc-bar"><b>KILLCAM</b><span id="iy-kc-name"></span><button class="iy-btn" id="iy-kc-clip" title="Replay this from the start and save it as a clip (C)">● CLIP IT</button><button class="iy-btn" id="iy-kc-skip">SKIP ▸</button></div><div class="iy-kc-prog"><i id="iy-kc-prog"></i></div>`;
  root.append(kcEl);
  const top3 = document.createElement("div"); top3.className = "iy-top3"; top3.hidden = true; $("iy-hud").append(top3);
  const trainer = new Trainer(ctx, r => trainerDone(r));
  kcEl.querySelector("#iy-kc-skip")!.addEventListener("click", () => kc.stop());
  // clip the killcam / round replay: restart it from the top while recording the game canvas with the site's local
  // clips service (MediaRecorder, max 30 s); when it ends the site's clip dock offers Download / Share
  let clipping = false;
  function clipReplay() {
    const a = kc.active, canvas = root.querySelector<HTMLCanvasElement>(".iy-canvas canvas");
    if (!a || clipping || !canvas || !clips.clipsSupported() || clips.isRecording()) { if (!clips.clipsSupported()) ctx.center("CLIPS AREN'T SUPPORTED IN THIS BROWSER", 1600); return; }
    a.started = performance.now(); // replay from the beginning
    if (!clips.start(canvas, 30)) return;
    clipping = true; kcEl.dataset.rec = "1"; const btn = kcEl.querySelector<HTMLElement>("#iy-kc-clip")!; btn.textContent = "● RECORDING";
    const prev = a.onEnd; a.onEnd = () => { prev?.(); clipping = false; delete kcEl.dataset.rec; btn.textContent = "● CLIP IT"; void clips.stop(); ctx.center("CLIP SAVED · DOWNLOAD OR SHARE IT FROM THE CLIP DOCK", 2600); };
  }
  kcEl.querySelector("#iy-kc-clip")!.addEventListener("click", e => { e.stopPropagation(); clipReplay(); });

  // ── menu wiring ──
  const syncMenu = () => {
    root.dataset.pick = mo.mode;
    root.querySelectorAll<HTMLElement>("[data-mode-pick]").forEach(b => b.classList.toggle("on", b.dataset.modePick === mo.mode));
    root.querySelectorAll<HTMLElement>(".iy-mode-extra").forEach(e => (e.hidden = e.dataset.for !== mo.mode));
    const rk = root.querySelector<HTMLElement>("#iy-ranked"); if (rk) { rk.classList.toggle("on", mo.ranked); rk.textContent = `RANKED ${mo.ranked ? "ON" : "OFF"}`; }
    root.querySelectorAll<HTMLElement>("[data-drill]").forEach(b => b.classList.toggle("on", b.dataset.drill === mo.drill));
    const dd = root.querySelector<HTMLElement>("#iy-drill-desc"); if (dd) dd.textContent = DRILLS.find(d => d.id === mo.drill)!.desc;
    const inv = root.querySelector<HTMLElement>("#iy-inventory"); if (inv) inv.innerHTML = `INVENTORY${skinState().crates ? ` <em>${skinState().crates}</em>` : ""}`;
  };
  root.querySelectorAll<HTMLButtonElement>("[data-mode-pick]").forEach(b => b.addEventListener("click", () => { mo.mode = b.dataset.modePick as GameMode; saveModeOpts(mo); syncMenu(); }));
  root.querySelector("#iy-ranked")?.addEventListener("click", () => { mo.ranked = !mo.ranked; saveModeOpts(mo); syncMenu(); });
  root.querySelectorAll<HTMLButtonElement>("[data-drill]").forEach(b => b.addEventListener("click", () => { mo.drill = b.dataset.drill as Drill; saveModeOpts(mo); syncMenu(); }));
  const invBtn = document.createElement("button"); invBtn.className = "iy-btn"; invBtn.id = "iy-inventory"; root.querySelector("#iy-settings-open")?.before(invBtn);
  const openInventory = () => renderInventory(mpanel, () => { ctx.vm.refreshSkin(); syncMenu(); }, () => { mpanel.hidden = true; syncMenu(); });
  invBtn.addEventListener("click", openInventory);
  window.addEventListener("iy:skins-changed", syncMenu);
  syncMenu();

  // ── helpers ──
  const ffa = () => active === "deathmatch" || active === "armsrace";
  const prot = (a: Actor, now: number) => (protectedUntil.get(a.id) ?? 0) > now;
  const bySkill = () => ctx.skill();
  function safeSpawn(a: Actor) {
    const w = ctx.world(), nav = ctx.nav(), b = w.bounds, boxes = ctx.getBoxes(); let best: THREE.Vector3 | undefined, bestScore = -Infinity;
    const others = ctx.actors().filter(o => o !== a && o.alive);
    for (let i = 0; i < 40; i++) {
      const p = { x: b.minX + 3 + Math.random() * (b.maxX - b.minX - 6), z: b.minZ + 3 + Math.random() * (b.maxZ - b.minZ - 6) };
      if (!nav.walkable(p)) continue;
      const pos = new THREE.Vector3(p.x, nav.floorAt(p), p.z), eye = pos.clone().setY(pos.y + 1.6);
      let minD = 99, seen = false;
      for (const o of others) { const d = o.body.pos.distanceTo(pos); minD = Math.min(minD, d); if (d < 40 && canSee(eyeOf(o), eye, boxes)) seen = true; }
      const score = Math.min(minD, 30) - (seen ? 25 : 0);
      if (score > bestScore) { bestScore = score; best = pos; }
    }
    return best ?? new THREE.Vector3(...w.data.playerSpawns[0]);
  }
  function loadout(a: Actor) {
    a.ammo = {}; a.nades = {}; a.hasBomb = false; a.kit = false;
    if (active === "armsrace") {
      const id = ARMS_LADDER[level.get(a.id) ?? 0], spec = weapons[id];
      if (spec.slot === "primary") { a.primary = id; a.secondary = "p18"; ctx.equip(a, "primary", true); }
      else if (spec.slot === "secondary") { a.primary = undefined; a.secondary = id; ctx.equip(a, "secondary", true); }
      else { a.primary = undefined; a.secondary = "p18"; ctx.equip(a, "melee", true); }
      return;
    }
    if (a.isBot) { const pool: WeaponId[] = ["ak", "m4", "ak", "m4", "mx10", "mp9", "nova", "ssg", "awp"]; a.primary = pool[Math.floor(Math.random() * pool.length)]; a.secondary = Math.random() < .5 ? "ranger50" : "p18"; }
    else { a.primary ??= "ak"; }
    ctx.equip(a, a.primary ? "primary" : "secondary", true);
  }
  function respawn(a: Actor, now: number) {
    const pos = safeSpawn(a); a.body.pos.copy(pos); a.body.vel.set(0, 0, 0); a.body.grounded = true; a.body.crouch = 0;
    a.alive = true; a.health = 100; a.armor = 100; a.helmet = true; a.flashedUntil = 0; a.damageThisRound.clear();
    a.yaw = Math.atan2(pos.x, pos.z); a.pitch = 0; // face the map centre
    loadout(a); protectedUntil.set(a.id, now + DM.protect); deadAt.delete(a.id);
    if (a === ctx.me()) { const p = ctx.player(); p.yaw = a.yaw; p.pitch = 0; ctx.center(active === "armsrace" ? `LEVEL ${(level.get(a.id) ?? 0) + 1} · ${weapons[ARMS_LADDER[level.get(a.id) ?? 0]].name.toUpperCase()}` : `RESPAWNED · ${ctx.touch ? "TAP BUY" : "B"} FOR GUNS`, 1600); }
    const br = ctx.brains().find(b => b.actor === a); if (br) { br.target = undefined; br.path = []; br.lastKnown = undefined; br.state = "hunt"; br.aimYaw = a.yaw; br.aimPitch = 0; roam.set(a.id, 0); }
  }
  function duelRound(now: number) {
    duel.nextAt = 0; duel.round++;
    const lo = DUEL_LOADOUTS[Math.floor((duel.round - 1) / DUEL.perLoadout) % DUEL_LOADOUTS.length], d = ctx.world().data;
    const flip = duel.round % 2 === 0; // swap ends every round
    for (const a of ctx.actors()) {
      const s = (a === ctx.me()) !== flip ? d.playerSpawns[0] : d.botSpawns[0];
      a.body.pos.set(s[0], 0, s[2]); a.body.vel.set(0, 0, 0); a.body.grounded = true; a.body.crouch = 0; a.alive = true; a.health = 100; a.armor = 100; a.helmet = true; a.flashedUntil = 0; a.damageThisRound.clear();
      a.yaw = Math.atan2(s[0], s[2]); a.pitch = 0; a.ammo = {}; a.nades = {}; a.primary = lo.primary; a.secondary = lo.secondary; ctx.equip(a, lo.primary ? "primary" : "secondary", true);
      if (a === ctx.me()) { const p = ctx.player(); p.yaw = a.yaw; p.pitch = 0; }
      const br = ctx.brains().find(b => b.actor === a); if (br) { br.target = undefined; br.path = []; br.lastKnown = ctx.me().body.pos.clone(); br.lastKnownAt = now; br.state = "hunt"; br.aimYaw = a.yaw; br.aimPitch = 0; }
    }
    if ((duel.round - 1) % DUEL.perLoadout === 0) ctx.center(`ROUND ${duel.round} · ${lo.name.toUpperCase()}`, 1400);
  }
  const ranking = () => [...ctx.actors()].sort((x, y) => active === "duel" ? (duel.score.get(y.id) ?? 0) - (duel.score.get(x.id) ?? 0) : active === "armsrace" ? ((level.get(y.id) ?? 0) - (level.get(x.id) ?? 0)) || y.kills - x.kills : y.kills - x.kills || x.deaths - y.deaths);

  // ── stats event ──
  function emit(won: boolean | null, extra: Record<string, unknown> = {}) {
    const me = ctx.me(), m = ctx.match();
    const roundsWon = active === "bomb" ? m.score[me.team] : 0, roundsLost = active === "bomb" ? m.score[me.team === "attack" ? "defend" : "attack"] : 0;
    const score = active === "bomb" ? me.kills * 2 + me.assists + roundsWon * 3 : active === "armsrace" ? (level.get(me.id) ?? 0) + 1 : me.kills;
    const detail = { mode: active, map: ctx.world().data.id, won, kills: me.kills, deaths: me.deaths, assists: me.assists, headshots, score, roundsWon, roundsLost, durationMs: Math.round(performance.now() - startedAt), ranked: active === "bomb" && ranked, ...extra };
    (window as unknown as { __iyLastMatch?: unknown }).__iyLastMatch = detail;
    window.dispatchEvent(new CustomEvent("iy:match-end", { detail }));
    return detail;
  }
  function crateNote(won: boolean) { const got = earnFromMatch(won); syncMenu(); return got ? `<p class="iy-crate-note">+${got} CRATE${got > 1 ? "S" : ""} EARNED · open it from INVENTORY</p>` : `<p class="iy-crate-note dim">${3 - (skinState().matches % 3)} more match${3 - (skinState().matches % 3) === 1 ? "" : "es"} to the next free crate</p>`; }

  // FFA final board / Tab board
  function ffaBoard(final: boolean, title = "") {
    const me = ctx.me(), rows = ranking().map((a, i) => `<tr class="${a === me ? "me" : ""}${a.alive ? "" : " dead"}"><td>${i + 1}</td><td>${esc(a.name)}</td><td>${active === "armsrace" ? `${(level.get(a.id) ?? 0) + 1} · ${esc(weapons[ARMS_LADDER[level.get(a.id) ?? 0]].name)}` : active === "duel" ? duel.score.get(a.id) ?? 0 : a.kills}</td><td>${a.kills}</td><td>${a.deaths}</td></tr>`).join("");
    const p = $("iy-board");
    p.innerHTML = `<div class="iy-board-card">${final ? title : `<h2>${active === "armsrace" ? "ARMS RACE" : active === "duel" ? "AIM DUEL" : "DEATHMATCH"} · ${esc(ctx.world().data.name)}</h2>`}
      <table class="iy-ffa"><tr><th>#</th><th>PLAYER</th><th>${active === "armsrace" ? "LEVEL" : active === "duel" ? "ROUNDS" : "SCORE"}</th><th>K</th><th>D</th></tr>${rows}</table>
      ${final ? `<div class="iy-actions"><button class="iy-btn primary" id="iy-again">PLAY AGAIN</button><button class="iy-btn ghost" id="iy-leave" data-back>MAIN MENU</button></div>` : ""}</div>`;
    p.hidden = false;
    if (final) { p.querySelector("#iy-again")!.addEventListener("click", () => { p.hidden = true; ctx.restart(); }); p.querySelector("#iy-leave")!.addEventListener("click", () => { p.hidden = true; ctx.quit(); }); }
  }
  function finishFfa(winner: Actor) {
    if (finished) return; finished = true;
    const me = ctx.me(), won = winner === me, place = ranking().indexOf(me) + 1;
    const detail = emit(won);
    ctx.end(); kc.stop();
    const note = crateNote(won);
    ffaBoard(true, `<h2 class="${won ? "good" : "bad"}">${won ? "VICTORY" : `${place}${["st", "nd", "rd"][place - 1] ?? "th"} PLACE`}</h2><p>${esc(winner.name)} wins · you: ${detail.kills} kills, ${detail.deaths} deaths, ${headshots} headshots</p>${note}`);
  }
  function trainerDone(r: TrainerResult) {
    if (finished) return; finished = true;
    emit(null, { kills: r.hits, score: r.score, trainer: { hits: r.hits, shots: r.shots, avgReactionMs: r.avgReactionMs, bestReactionMs: r.bestReactionMs } });
    ctx.end();
    const name = DRILLS.find(d => d.id === r.drill)!.name;
    mpanel.innerHTML = `<div class="iy-menu-card iy-results"><h2>${esc(name.toUpperCase())} · RESULTS</h2>
      <div class="iy-res-grid"><div><small>SCORE</small><b>${r.score}</b></div><div><small>ACCURACY</small><b>${Math.round(r.accuracy * 100)}%</b></div>
      <div><small>HITS / SHOTS</small><b>${r.hits}/${r.shots}</b></div>${r.onTargetPct !== undefined ? `<div><small>ON TARGET</small><b>${r.onTargetPct}%</b></div>` : ""}
      <div><small>AVG REACTION</small><b>${r.avgReactionMs ? r.avgReactionMs + " ms" : "—"}</b></div><div><small>BEST REACTION</small><b>${r.bestReactionMs ? r.bestReactionMs + " ms" : "—"}</b></div></div>
      <div class="iy-actions"><button class="iy-btn primary" id="iy-tr-again">AGAIN</button>${DRILLS.filter(d => d.id !== r.drill).map(d => `<button class="iy-btn" data-next-drill="${d.id}">${d.name}</button>`).join("")}<button class="iy-btn ghost" id="iy-tr-menu" data-back>MAIN MENU</button></div></div>`;
    mpanel.hidden = false; document.exitPointerLock?.();
    mpanel.querySelector("#iy-tr-again")!.addEventListener("click", () => { mpanel.hidden = true; ctx.restart(); });
    mpanel.querySelectorAll<HTMLElement>("[data-next-drill]").forEach(b => b.addEventListener("click", () => { mo.drill = b.dataset.nextDrill as Drill; saveModeOpts(mo); syncMenu(); mpanel.hidden = true; ctx.restart(); }));
    mpanel.querySelector("#iy-tr-menu")!.addEventListener("click", () => { mpanel.hidden = true; ctx.quit(); });
  }

  // ── replay controls (keyboard V = round replay, Space/Esc skip) ──
  const onKey = (e: KeyboardEvent) => {
    if (!ctx.playing()) return;
    if (kc.active && e.code === "KeyC" && !e.repeat) { clipReplay(); e.stopImmediatePropagation(); return; }
    if (kc.active && (e.code === "Space" || e.code === "Escape" || e.code === "Enter")) { kc.stop(); e.stopImmediatePropagation(); return; }
    if (e.code === "KeyV" && !kc.active && root.querySelector(".iy-replay-btn") && !$("iy-banner").hidden) startReplay();
  };
  document.addEventListener("keydown", onKey, true);
  function startReplay() { if (kc.startReplay(performance.now(), 8000)) { $("iy-banner").hidden = true; ctx.chars.hidden = true; } }

  // ── gamepad menu navigation (any visible panel / the main menu) ──
  const focusIdx = new WeakMap<HTMLElement, number>();
  function padMenu(ps: PadState) {
    if (!ps.connected) return;
    const panels = ["iy-mpanel", "iy-settings", "iy-board", "iy-pause", "iy-buy"].map(id => $(id)).filter(p => p && !p.hidden);
    const host = kc.active ? kcEl : panels[0] ?? (!$("iy-menu").hidden ? $("iy-menu") : undefined); if (!host) return;
    if (host.id === "iy-buy") return; // the buy menu has its own pad handling
    const items = [...host.querySelectorAll<HTMLElement>("button:not([disabled]), select, input")].filter(el => el.offsetParent !== null && !el.closest("[hidden]"));
    if (!items.length) return;
    let i = focusIdx.get(host) ?? Math.max(0, items.findIndex(el => el.id === "iy-play"));
    const d = ctx.pad.pressed;
    if (d.has("up") || d.has("left")) i--; if (d.has("down") || d.has("right")) i++;
    i = (i + items.length) % items.length; focusIdx.set(host, i);
    items.forEach((el, k) => el.classList.toggle("pad-focus", k === i));
    if (d.has("up") || d.has("down") || d.has("left") || d.has("right")) items[i].focus({ preventScroll: false });
    if (ps.a) items[i].click();
    if (ps.b) host.querySelector<HTMLElement>("[data-back]")?.click();
    if (d.has("menu") && host.id === "iy-menu") $("iy-play").click();
  }

  return {
    kc,
    get mode() { return active; }, get ffa() { return ffa(); }, get freeBuy() { return active === "deathmatch"; },
    get cinematic() { return Boolean(kc.active); }, get trainer() { return trainer; },
    /** [modes] before the match is built: lock in the picked mode and override options */
    adjustOptions<O extends { map: string; skill: BotSkill; teamSize: number; length: string }>(o: O, online = false): O {
      mo = loadModeOpts(); active = online ? "bomb" : mo.mode; wingman = active === "wingman"; if (wingman) active = "bomb"; // wingman = bomb rules, 2v2, one site
      ranked = !online && active === "bomb" && !wingman && mo.ranked; duel.score.clear(); duel.round = 0; duel.nextAt = 0;
      root.dataset.mode = active; finished = false; headshots = 0;
      modeRules.ffa = ffa(); modeRules.invulnerable = (a, now) => ffa() && prot(a, now);
      deadAt.clear(); protectedUntil.clear(); level.clear(); roam.clear(); kc.reset(); trainer.stop(); mpanel.hidden = true; top3.hidden = !ffa();
      if (ranked) return { ...o, skill: "veteran", teamSize: 5, length: "full", allies: "bots" }; // ranked always 5v5 with bot teammates
      if (active === "trainer") return { ...o, map: "aim-range", teamSize: 1 };
      if (wingman) return { ...o, map: "cistern", teamSize: 2, length: "wingman", allies: "bots" };
      if (active === "duel") return { ...o, map: "aim-yard", teamSize: 1, allies: "none" };
      if (active === "bhop") return { ...o, map: "hop-yard", teamSize: 1, allies: "none" };
      if (o.map === "hop-yard") return { ...o, map: "sandstone" };
      if (o.map === "aim-yard") return { ...o, map: "sandstone" };
      if (o.map === "aim-range") return { ...o, map: "iron-yard" };
      return o;
    },
    /** [modes] build a custom roster; return true when the default teams should be skipped */
    populate(): boolean {
      if (active === "bomb") return false;
      if (active === "trainer" || active === "bhop") return true;
      if (active === "duel") { const me = ctx.me(), a = makeActor(100, BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)], me.team === "attack" ? "defend" : "attack", true, ctx.getBoxes); ctx.actors().push(a); ctx.brains().push(makeBrain(a, bySkill(), 4242)); return true; }
      const names = [...BOT_NAMES].sort(() => Math.random() - .5);
      for (let i = 0; i < DM.bots; i++) {
        const team: Team = i % 2 ? "attack" : "defend";
        const a = makeActor(100 + i, names[i % names.length], team, true, ctx.getBoxes); ctx.actors().push(a); ctx.brains().push(makeBrain(a, bySkill(), 4000 + i * 7919));
      }
      return true;
    },
    /** [modes] after the first round/spawn was set up by the core */
    afterStart(now: number) {
      startedAt = now;
      if (active === "bomb") return;
      const m = ctx.match(); m.phase = "live"; m.roundStarted = now; m.phaseEnds = now + (active === "deathmatch" ? DM.ms : active === "armsrace" ? AR_MS : 3_600_000); m.bomb = undefined;
      for (const a of ctx.actors()) { a.hasBomb = false; a.money = 16000; a.kills = a.deaths = a.assists = 0; }
      if (active === "trainer") { trainer.start(mo.drill, now); m.phaseEnds = trainer.endsAt === Infinity ? now + 3_600_000 : trainer.endsAt; ctx.center(DRILLS.find(d => d.id === mo.drill)!.desc.toUpperCase(), 2200); return; }
      if (active === "duel") { m.phaseEnds = now + 3_600_000; duelRound(now); return; }
      if (active === "bhop") { m.phaseEnds = now + 3_600_000; Object.assign(hop, { check: 0, startAt: 0, falls: 0, done: false }); const me = ctx.me(); me.body.noLandSlow = true; me.primary = undefined; ctx.equip(me, "melee", true); hopTo(0);
        ctx.center(hop.best ? `BHOP · BEST ${(hop.best / 1000).toFixed(2)} s · HOLD JUMP TO HOP` : "BHOP · HOLD JUMP TO HOP · DON'T TOUCH THE SAND", 2600); return; }
      for (const a of ctx.actors()) { level.set(a.id, 0); respawn(a, now); }
      ctx.center(active === "deathmatch" ? `DEATHMATCH · FIRST TO ${DM.kills} · ${ctx.touch ? "TAP BUY" : "PRESS B"} FOR ANY GUN` : "ARMS RACE · EVERY KILL UPGRADES YOUR GUN · KNIFE KILL WINS", 3200);
    },
    /** [modes] once per frame while playing (before the sim) */
    frame(now: number, ps: PadState) {
      kc.record(now, ctx.actors());
      if (kc.active && ps.connected && ctx.pad.pressed.has("x")) clipReplay();
      else if (kc.active && ps.connected && (ps.a || ps.b)) kc.stop();
      if (!kc.active && ps.connected && ctx.pad.pressed.has("y") && root.querySelector(".iy-replay-btn") && !$("iy-banner").hidden) startReplay();
    },
    /** [modes] replaces match.tick for non-bomb modes; returns true when handled */
    tick(now: number, dt: number): boolean {
      if (active === "bomb") return false;
      if (finished) return true;
      if (active === "trainer") { trainer.tick(now, dt); return true; }
      if (active === "duel") { if (duel.nextAt && now >= duel.nextAt) duelRound(now); return true; }
      if (active === "bhop") { const me = ctx.me(); if (hop.done) return true;
        me.body.jumpHeld = false; me.body.stamina = 0; // holding jump re-jumps on landing (auto-hop) on this map
        const i = padUnder(me);
        if (i === 0 && hop.startAt) { hop.startAt = 0; } // back on the start pad: reset the run
        if (i !== 0 && !hop.startAt && me.body.pos.z < HOP_PADS[0].z - HOP_PADS[0].d / 2) hop.startAt = now;
        if (i > 0 && HOP_PADS[i].check && i > hop.check) { hop.check = i; ctx.center(`CHECKPOINT ${HOP_PADS.slice(0, i + 1).filter(p => p.check).length - 1}`, 900); }
        if (i > 0 && HOP_PADS[i].finish && hop.startAt) { hop.done = true; const ms = now - hop.startAt, pb = !hop.best || ms < hop.best; if (pb) { hop.best = ms; localStorage.setItem(BHOP_BEST, String(Math.round(ms))); }
          emit(true, { score: Math.round(ms), bhop: { ms: Math.round(ms), falls: hop.falls, pb } }); ctx.end();
          mpanel.innerHTML = `<div class="iy-menu-card iy-results"><h2>HOP YARD · ${pb ? "NEW BEST" : "FINISHED"}</h2><div class="iy-res-grid"><div><small>TIME</small><b>${(ms / 1000).toFixed(2)} s</b></div><div><small>BEST</small><b>${(hop.best / 1000).toFixed(2)} s</b></div><div><small>FALLS</small><b>${hop.falls}</b></div></div>
            <div class="iy-actions"><button class="iy-btn primary" id="iy-hop-again">AGAIN</button><button class="iy-btn ghost" id="iy-hop-menu" data-back>MAIN MENU</button></div></div>`;
          mpanel.hidden = false; document.exitPointerLock?.(); mpanel.querySelector("#iy-hop-again")!.addEventListener("click", () => { mpanel.hidden = true; ctx.restart(); }); mpanel.querySelector("#iy-hop-menu")!.addEventListener("click", () => { mpanel.hidden = true; ctx.quit(); });
          return true; }
        if (me.body.grounded && me.body.pos.y < .3) { hop.falls++; hopTo(hop.check); ctx.center(hop.check ? "BACK TO THE CHECKPOINT" : "BACK TO THE START", 700); }
        return true; }
      const me = ctx.me();
      for (const a of ctx.actors()) {
        if (active === "deathmatch") a.money = 16000;
        if (!a.alive) { const at = deadAt.get(a.id) ?? (deadAt.set(a.id, now), now); if (now - at >= DM.respawn && !(a === me && kc.active)) respawn(a, now); continue; }
      }
      // bots roam toward the nearest enemy when they have nothing better to do
      for (const b of ctx.brains()) {
        const a = b.actor; if (!a.alive || b.target || now < (roam.get(a.id) ?? 0)) continue; roam.set(a.id, now + 2500 + Math.random() * 1500);
        let best: Actor | undefined, bd = Infinity; for (const o of ctx.actors()) if (o.alive && isEnemy(a, o)) { const d = o.body.pos.distanceTo(a.body.pos); if (d < bd) { bd = d; best = o; } }
        if (best) { b.lastKnown = best.body.pos.clone().add(new THREE.Vector3((Math.random() - .5) * 6, 0, (Math.random() - .5) * 6)); b.lastKnownAt = now; b.state = "hunt"; b.path = []; }
      }
      const m = ctx.match();
      if (now >= m.phaseEnds) finishFfa(ranking()[0]);
      else if (active === "deathmatch") { const lead = ranking()[0]; if (lead.kills >= DM.kills) finishFfa(lead); }
      return true;
    },
    /** [modes] every shot ray (players and bots). Returns true if a trainer target was hit. */
    onShot(a: Actor, origin: THREE.Vector3, dir: THREE.Vector3, res: ShotResult, now: number) {
      kc.shot(now, a, origin, res.end);
      return active === "trainer" && a === ctx.me() ? trainer.onShot(origin, dir, res, now) : false;
    },
    /** [modes] after the core handled a kill */
    onKill(killer: Actor, victim: Actor, weapon: WeaponId, head: boolean, now: number) {
      const me = ctx.me();
      kc.kill(now, killer, victim);
      if (killer === me && victim !== me && head) headshots++;
      if (ffa()) deadAt.set(victim.id, now);
      if (active === "duel" && !finished && !duel.nextAt) {
        const winner = killer !== victim ? killer : ctx.actors().find(a => a !== victim)!; duel.score.set(winner.id, (duel.score.get(winner.id) ?? 0) + 1);
        if ((duel.score.get(winner.id) ?? 0) >= DUEL.toWin) { finishFfa(winner); return; }
        duel.nextAt = now + DUEL.nextRoundMs; ctx.center(`${winner === me ? "ROUND WON" : "ROUND LOST"} · ${duel.score.get(me.id) ?? 0} – ${duel.score.get(ctx.actors().find(a => a !== me)!.id) ?? 0}`, 1200);
        return;
      }
      if (active === "armsrace" && killer !== victim && !finished) {
        const lv = level.get(killer.id) ?? 0;
        if (weapon === "knife") { const vl = level.get(victim.id) ?? 0; if (vl > 0) { level.set(victim.id, vl - 1); if (victim === me) ctx.center("KNIFED · DEMOTED A LEVEL", 1800); } }
        if (lv === ARMS_LADDER.length - 1) { if (weapon === "knife") return finishFfa(killer); }
        else { level.set(killer.id, lv + 1); if (killer.alive) loadout(killer); if (killer === me) ctx.center(`LEVEL ${lv + 2}/${ARMS_LADDER.length} · ${weapons[ARMS_LADDER[lv + 1]].name.toUpperCase()}`, 1400); }
      }
      // killcam when you die to someone else
      if (victim === me && killer !== me && !finished && active !== "duel") {
        const len = ffa() ? DM.respawn - 250 : 4000;
        setTimeout(() => { if (!me.alive && ctx.playing() && kc.startKillcam(performance.now(), killer, victim, len)) { ctx.chars.hidden = true; kcEl.querySelector("#iy-kc-name")!.textContent = `${killer.name} · ${weapons[weapon].name}${head ? " · HEADSHOT" : ""}`; } }, 350);
      }
    },
    /** [modes] round-end banner: add the replay button */
    onRoundEnd() {
      if (!kc.lastKill || kc.buffered < 1500) return;
      const b = $("iy-banner"); const btn = document.createElement("button"); btn.className = "iy-replay-btn"; btn.textContent = ctx.touch ? "▶ ROUND REPLAY" : ctx.pad.state.connected ? "▶ ROUND REPLAY (Y)" : "▶ ROUND REPLAY (V)";
      btn.addEventListener("click", e => { e.stopPropagation(); startReplay(); }); b.append(btn);
    },
    /** [modes] bomb mode match over */
    onMatchOver(won: boolean) {
      if (active !== "bomb" || finished) return ""; finished = true; emit(won); return crateNote(won);
    },
    /** [modes] camera override (killcam / replay). Returns true when it drove the camera. */
    camera(camera: THREE.PerspectiveCamera, now: number) {
      const on = kc.apply(camera, now);
      kcEl.hidden = !on; if (on) root.dataset.cine = "1"; else delete root.dataset.cine;
      if (!on) { if (ctx.chars.hidden) ctx.chars.hidden = false; if (afterKillcam) { const f = afterKillcam; afterKillcam = undefined; f(); } return false; }
      kcEl.dataset.kind = kc.active!.kind; kcEl.querySelector("b")!.textContent = kc.active!.kind === "killcam" ? "KILLCAM" : "ROUND REPLAY";
      if (kc.active!.kind === "replay") kcEl.querySelector("#iy-kc-name")!.textContent = "final kill";
      (kcEl.querySelector("#iy-kc-prog") as HTMLElement).style.width = `${kc.progress(now) * 100}%`;
      return true;
    },
    /** [modes] after the core HUD update */
    hud(now: number) {
      if (active === "bomb") return;
      const me = ctx.me(), els = (id: string) => $(id);
      if (active === "trainer") { trainer.hud(now); els("iy-phase").textContent = "AIM TRAINER"; return; }
      if (active === "bhop") { els("iy-s-a").textContent = String(hop.falls); els("iy-s-d").textContent = hop.best ? (hop.best / 1000).toFixed(1) : "–";
        els("iy-phase").textContent = `BHOP · CHECKPOINT ${HOP_PADS.slice(0, hop.check + 1).filter(p => p.check).length - 1}/${HOP_PADS.filter(p => p.check).length - 1}`; els("iy-time").textContent = hop.startAt ? ((performance.now() - hop.startAt) / 1000).toFixed(1) : "0.0"; return; }
      if (active === "duel") { const op = ctx.actors().find(a => a !== me); els("iy-s-a").textContent = String(duel.score.get(me.id) ?? 0); els("iy-s-d").textContent = String(op ? duel.score.get(op.id) ?? 0 : 0);
        els("iy-phase").textContent = `AIM DUEL · TO ${DUEL.toWin} · ${DUEL_LOADOUTS[Math.floor(Math.max(0, duel.round - 1) / DUEL.perLoadout) % DUEL_LOADOUTS.length].name.toUpperCase()}`; els("iy-time").textContent = `R${duel.round}`; return; }
      const rk = ranking(), lead = rk[0];
      els("iy-s-a").textContent = active === "armsrace" ? String((level.get(me.id) ?? 0) + 1) : String(me.kills);
      els("iy-s-d").textContent = active === "armsrace" ? String((level.get(lead.id) ?? 0) + 1) : String(lead.kills);
      els("iy-phase").textContent = active === "deathmatch" ? `DEATHMATCH · TO ${DM.kills}` : `ARMS RACE · ${ARMS_LADDER.length} LEVELS`;
      top3.innerHTML = rk.slice(0, 3).map((a, i) => `<div class="${a === me ? "me" : ""}"><em>${i + 1}</em><span>${esc(a.name)}</span><b>${active === "armsrace" ? `L${(level.get(a.id) ?? 0) + 1}` : a.kills}</b></div>`).join("")
        + (rk.indexOf(me) > 2 ? `<div class="me"><em>${rk.indexOf(me) + 1}</em><span>You</span><b>${active === "armsrace" ? `L${(level.get(me.id) ?? 0) + 1}` : me.kills}</b></div>` : "")
        + (active === "armsrace" ? `<small>NEXT: ${esc(weapons[ARMS_LADDER[Math.min(ARMS_LADDER.length - 1, (level.get(me.id) ?? 0) + 1)]].name)}</small>` : "");
      if (!me.alive && !kc.active) { const at = deadAt.get(me.id) ?? now; els("iy-spec").innerHTML = `RESPAWNING IN <b>${Math.max(0, (DM.respawn - (now - at)) / 1000).toFixed(1)}</b>`; }
      if (prot(me, now)) els("iy-spec").hidden = false, els("iy-spec").innerHTML = "SPAWN PROTECTION";
    },
    /** [modes] Tab / final board for FFA modes; returns true when handled */
    board(final: boolean) { if (active === "bhop") return true; if (active === "duel") { if (!final) ffaBoard(false); return true; } if (!ffa() && active !== "trainer") return false; if (active === "trainer") return true; if (!final) ffaBoard(false); return true; },
    padMenu,
    onQuit() { kc.stop(); kc.reset(); delete root.dataset.cine; trainer.stop(); ctx.chars.hidden = false; kcEl.hidden = true; top3.hidden = true; mpanel.hidden = true; modeRules.ffa = false; finished = true; syncMenu(); },
    testHooks() {
      return {
        setMode: (m: GameMode, o: Partial<ModeOpts> = {}) => { mo = { ...loadModeOpts(), ...o, mode: m }; saveModeOpts(mo); syncMenu(); },
        get modeState() { return { mode: active, finished, killcam: kc.active?.kind ?? null, buffered: kc.buffered, levels: [...level.entries()], trainer: trainer.state, last: (window as unknown as { __iyLastMatch?: unknown }).__iyLastMatch ?? null }; },
        aimAtTarget: () => trainer.aimAtTarget(),
        finishNow: () => { if (active === "trainer") trainer.finish(performance.now()); else if (ffa()) finishFfa(ranking()[0]); },
        setLevel: (n: number) => { level.set(ctx.me().id, n); loadout(ctx.me()); },
        killMe: () => { const me = ctx.me(), k = ctx.actors().find(a => a !== me && a.alive && isEnemy(a, me)); if (!k) return false; me.health = 0; me.alive = false; me.deaths++; ctx.kill(k, me, k.weapon.spec.id, true); return true; },
        hop: () => ({ ...hop, pads: HOP_PADS.length }), hopTo: (i: number) => hopTo(i),
        replay: () => startReplay(), clipReplay: () => clipReplay(), get clipping() { return clipping; },
        /** bomb: kill every enemy (optionally after setting the score to match point) so the real round/match flow runs */
        winRound: (matchPoint = false) => { const m = ctx.match(), me = ctx.me(); if (matchPoint) m.score[me.team] = m.toWin - 1; for (const a of ctx.actors()) if (a.team !== me.team && a.alive) { a.health = 0; a.alive = false; a.deaths++; ctx.kill(me, a, me.weapon.spec.id, false); } },
        inventory: openInventory,
        skins: () => skinState(),
      };
    },
    dispose() { document.removeEventListener("keydown", onKey, true); window.removeEventListener("iy:skins-changed", syncMenu); kc.dispose(); trainer.dispose(); modeRules.ffa = false; },
  };
}
