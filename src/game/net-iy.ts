// Iron Yard online client: lobby UI (create / join by code / invite link / start), WebSocket connection with
// wake-up retries for the free Render instance, snapshot application, 100 ms interpolation of remote actors,
// and input/shot/buy/nade messages. ironyard.ts owns rendering and the local player's predicted movement; in an
// online match it calls tick() instead of running the rules and bots, which live on the server (server/src/iy).
import * as THREE from "three";
import type { Actor } from "./combat";
import { arenaMapIds, maps } from "./map-data";
import { RULES, type Match, type MatchEvent, type RoundPhase } from "./match";
import type { FpsPlayer } from "./player";
import { weapons, type Team, type WeaponId } from "./weapons";
import { IY_PROTOCOL, type ClientMsg, type NetEvent, type NetMode, type RosterEntry, type ServerMsg, type Snapshot } from "./net-protocol";

export type OnlineStart = { map: string; mode: NetMode; you: number; roster: RosterEntry[] };
export type NetCtx = {
  root: HTMLElement;
  actors(): Actor[]; me(): Actor | undefined; match(): Match | undefined; player(): FpsPlayer | undefined;
  equip(a: Actor, slot: Actor["slot"], fresh?: boolean): void;
  onKill(killer: Actor, victim: Actor, weapon: WeaponId, head: boolean): void;
  onHurt(from: Actor, amount: number): void; hitMarker(head: boolean, kill: boolean): void;
  onMatchEvent(e: MatchEvent): void; center(text: string, ms?: number): void; flash(secs: number): void;
  throwNade(a: Actor, kind: "he" | "flash" | "smoke"): void; remoteShot(a: Actor, ends: THREE.Vector3[], weapon: WeaponId): void;
  setDroppedBomb(p?: THREE.Vector3): void; using(): boolean;
  startOnline(s: OnlineStart): void; quit(): void;
};
type Sample = { t: number; x: number; y: number; z: number; yaw: number; pitch: number; cr: number };

const PROFILE_KEY = "high-noon-profile", NAME_KEY = "iron-yard-online-name";
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[c]!);
const INTERP_MS = 100;

/** ws(s) URL for the game server from VITE_ARENA_SERVER_URL (http(s) or ws(s), with or without a path). */
export function iySocketUrl(): string | undefined {
  const raw = (import.meta.env.VITE_ARENA_SERVER_URL as string | undefined)?.trim() || (import.meta.env.PROD ? "https://high-noon-authority-us-west.onrender.com" : ""); if (!raw) return undefined;
  try { const u = new URL(raw); u.protocol = u.protocol === "https:" || u.protocol === "wss:" ? "wss:" : "ws:"; u.pathname = "/v1/iy"; u.search = ""; return u.toString(); } catch { return undefined; }
}
function profileName() {
  try { const own = localStorage.getItem(NAME_KEY); if (own) return own; const p = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? "null") as { displayName?: string } | null; if (p?.displayName) return p.displayName; } catch { /* storage optional */ }
  return "Player";
}

export class NetIy {
  active = false; buyAnywhere = false;
  private ws?: WebSocket; private status = "offline"; private room?: Extract<ServerMsg, { t: "room" }>; private error = "";
  private you = 0; private buffers = new Map<number, Sample[]>(); private queue: Snapshot[] = [];
  private lastInput = 0; private lastFlash = 0; private wantJoin?: string; private wakeTimer = 0; private attempts = 0;
  private panel: HTMLElement; private mode: { mode: NetMode; size: 2 | 5 } = { mode: "bomb", size: 2 }; private map = "sandstone";
  stats = { snaps: 0, events: 0, kills: [] as string[], lastPhase: "", fixes: 0 };

  constructor(private ctx: NetCtx) {
    const root = ctx.root;
    if (!root.querySelector("#iy-net-style")) { const st = document.createElement("style"); st.id = "iy-net-style"; st.textContent = CSS; root.append(st); }
    this.panel = document.createElement("div"); this.panel.className = "iy-panel iy-online"; this.panel.id = "iy-online"; this.panel.hidden = true; root.append(this.panel);
    const actions = root.querySelector("#iy-menu .iy-actions");
    if (actions && !root.querySelector("#iy-online-open")) {
      const b = document.createElement("button"); b.className = "iy-btn"; b.id = "iy-online-open"; b.textContent = "PLAY ONLINE";
      b.addEventListener("click", () => this.open()); actions.insertBefore(b, actions.children[1] ?? null);
    }
    const code = new URLSearchParams(location.search).get("iy");
    if (code && /^[A-Za-z]{4}$/.test(code)) { this.wantJoin = code.toUpperCase(); setTimeout(() => this.open(), 50); }
    if (import.meta.env.DEV) (window as unknown as { __iyNet: unknown }).__iyNet = this.devHooks();
  }

  // ── lobby ──
  open() { this.panel.hidden = false; document.exitPointerLock?.(); this.connect(); this.render(); }
  close() { this.panel.hidden = true; }
  private render() {
    const p = this.panel, r = this.room, url = iySocketUrl();
    if (!url) { p.innerHTML = `<div class="iy-menu-card"><h2>PLAY ONLINE</h2><p class="iy-net-note">This build has no game server configured (VITE_ARENA_SERVER_URL).</p><div class="iy-actions"><button class="iy-btn ghost" data-net="close">BACK</button></div></div>`; this.wire(); return; }
    const statusLine = this.status === "online" ? "" : `<p class="iy-net-status">${this.status === "waking" ? `Waking the server… (free servers sleep; this can take up to a minute${this.attempts > 1 ? ` · try ${this.attempts}` : ""})` : this.status === "connecting" ? "Connecting…" : "Offline — retrying"}</p>`;
    const err = this.error ? `<p class="iy-net-err">${esc(this.error)}</p>` : "";
    if (!r) {
      const chip = (m: NetMode, s: 2 | 5, label: string) => `<button class="iy-chip${this.mode.mode === m && this.mode.size === s ? " on" : ""}" data-mode="${m}:${s}">${label}</button>`;
      p.innerHTML = `<div class="iy-menu-card"><h2>PLAY ONLINE</h2>${statusLine}${err}
        <label class="iy-label">YOUR NAME</label><input class="iy-net-input" id="iy-net-name" maxlength="16" value="${esc(profileName())}">
        <div class="iy-net-cols"><section><label class="iy-label">CREATE A ROOM</label>
          <div class="iy-opt">${chip("bomb", 2, "Bomb 2v2")}${chip("bomb", 5, "Bomb 5v5")}${chip("dm", 5, "Team Deathmatch")}</div>
          <select class="iy-net-input" id="iy-net-map">${arenaMapIds.map(id => `<option value="${id}"${id === this.map ? " selected" : ""}>${esc(maps[id].name)}</option>`).join("")}</select>
          <button class="iy-btn primary" data-net="create"${this.status !== "online" ? " disabled" : ""}>CREATE ROOM</button></section>
        <section><label class="iy-label">JOIN WITH CODE</label><input class="iy-net-input code" id="iy-net-code" maxlength="4" placeholder="ABCD" value="${esc(this.wantJoin ?? "")}">
          <button class="iy-btn" data-net="join"${this.status !== "online" ? " disabled" : ""}>JOIN</button></section></div>
        <p class="iy-net-note">Bots fill empty slots. Up to 10 players per room.</p>
        <div class="iy-actions"><button class="iy-btn ghost" data-net="close">BACK</button></div></div>`;
    } else {
      const team = (t: Team) => `<section class="t-${t}"><h3>${r.mode === "dm" ? (t === "attack" ? "TEAM TAN" : "TEAM NAVY") : t === "attack" ? "ATTACKERS" : "DEFENDERS"}</h3><ul>${r.players.filter(x => x.team === t).map(x => `<li>${esc(x.name)}${x.id === r.host ? " ★" : ""}${x.id === r.you ? " (you)" : ""}${x.bot ? " · bot" : ""}</li>`).join("")}<li class="bots">+ bots up to ${r.size}</li></ul></section>`;
      const isHost = r.host === r.you;
      p.innerHTML = `<div class="iy-menu-card"><h2>ROOM <b class="iy-net-code" id="iy-net-roomcode">${r.code}</b></h2>${statusLine}${err}
        <p class="iy-net-note">${r.mode === "dm" ? "Team Deathmatch" : `Bomb defusal ${r.size}v${r.size}`} · ${esc(maps[r.map as keyof typeof maps]?.name ?? r.map)} · ${r.state === "playing" ? "match in progress" : isHost ? "you are the host" : "waiting for the host to start"}</p>
        <div class="iy-teams">${team("attack")}${team("defend")}</div>
        <div class="iy-actions">${isHost && r.state === "lobby" ? `<button class="iy-btn primary" data-net="start">START MATCH</button>` : ""}<button class="iy-btn" data-net="copy">COPY INVITE LINK</button><button class="iy-btn ghost" data-net="leave">LEAVE ROOM</button></div></div>`;
    }
    this.wire();
  }
  private wire() {
    const p = this.panel;
    p.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach(b => b.addEventListener("click", () => { const [m, s] = b.dataset.mode!.split(":"); this.mode = { mode: m as NetMode, size: Number(s) as 2 | 5 }; this.render(); }));
    p.querySelector<HTMLSelectElement>("#iy-net-map")?.addEventListener("change", e => { this.map = (e.target as HTMLSelectElement).value; });
    p.querySelectorAll<HTMLButtonElement>("[data-net]").forEach(b => b.addEventListener("click", () => {
      const a = b.dataset.net; this.error = "";
      if (a === "close") { this.close(); return; }
      if (a === "create" || a === "join") this.hello();
      if (a === "create") this.send({ t: "create", mode: this.mode.mode, size: this.mode.size, map: this.map });
      if (a === "join") { const code = (p.querySelector<HTMLInputElement>("#iy-net-code")?.value ?? "").trim().toUpperCase(); if (!/^[A-Z]{4}$/.test(code)) { this.error = "Room codes are 4 letters."; this.render(); return; } this.send({ t: "join", code }); }
      if (a === "start") this.send({ t: "start" });
      if (a === "leave") { this.send({ t: "leave" }); this.room = undefined; this.render(); }
      if (a === "copy" && this.room) { const link = `${location.origin}${location.pathname}?iy=${this.room.code}`; void navigator.clipboard?.writeText(link).then(() => { b.textContent = "LINK COPIED"; }, () => { b.textContent = link; }); }
    }));
  }
  private hello() { const n = this.panel.querySelector<HTMLInputElement>("#iy-net-name")?.value.trim(); if (n) try { localStorage.setItem(NAME_KEY, n.slice(0, 16)); } catch { /* optional */ } this.send({ t: "hello", name: (n || profileName()).slice(0, 16), v: IY_PROTOCOL }); }

  // ── connection ──
  private connect() {
    const url = iySocketUrl(); if (!url || (this.ws && this.ws.readyState <= WebSocket.OPEN)) return;
    this.status = this.attempts ? "waking" : "connecting"; this.attempts++;
    // a sleeping Render instance only wakes on HTTP; poke /health while the socket retries
    const http = url.replace(/^ws/, "http").replace(/\/v1\/iy$/, "/health"); void fetch(http, { mode: "no-cors" }).catch(() => undefined);
    const ws = new WebSocket(url); this.ws = ws;
    const giveUp = window.setTimeout(() => { if (ws.readyState !== WebSocket.OPEN) ws.close(); }, 8000);
    ws.onopen = () => { clearTimeout(giveUp); this.status = "online"; this.attempts = 0; this.hello(); if (this.wantJoin) { this.send({ t: "join", code: this.wantJoin }); this.wantJoin = undefined; } this.render(); };
    ws.onmessage = e => { try { this.onMessage(JSON.parse(String(e.data)) as ServerMsg); } catch { /* ignore malformed */ } };
    ws.onclose = ev => {
      clearTimeout(giveUp); if (this.ws !== ws) return; this.ws = undefined;
      if (ev.code === 1008) { this.error = "This copy of the game isn't allowed on the game server. Play at gobbagoosh.com."; this.status = "offline"; this.room = undefined; this.render(); return; }
      const wasPlaying = this.active; this.room = undefined;
      if (wasPlaying) { this.active = false; this.ctx.quit(); this.error = "Connection to the server was lost."; this.panel.hidden = false; }
      this.status = "offline";
      if (!this.panel.hidden) { clearTimeout(this.wakeTimer); this.status = "waking"; this.wakeTimer = window.setTimeout(() => this.connect(), Math.min(5000, 800 + this.attempts * 700)); }
      this.render();
    };
  }
  send(m: ClientMsg) { if (this.ws?.readyState === WebSocket.OPEN) { this.ws.send(JSON.stringify(m)); return; } if (m.t === "create" || m.t === "join") { this.error = "Still connecting to the server, try again in a moment."; this.render(); this.connect(); } }
  leave() { if (this.active) { this.active = false; this.send({ t: "leave" }); this.room = undefined; } }

  private onMessage(m: ServerMsg) {
    if (m.t === "room") { this.room = m; this.you = m.you; if (!this.active) { this.panel.hidden = false; this.render(); } return; }
    if (m.t === "err") { this.error = m.msg; if (!this.active) this.render(); else this.ctx.center(m.msg, 2000); return; }
    if (m.t === "start") {
      this.you = m.you; this.buffers.clear(); this.queue = []; this.active = true; this.buyAnywhere = m.mode === "dm"; this.panel.hidden = true;
      this.ctx.startOnline({ map: m.map, mode: m.mode, you: m.you, roster: m.roster }); return;
    }
    if (m.t === "snap") { if (this.active) this.queue.push(m); return; }
    if (m.t === "fix") { const me = this.ctx.me(); if (me && this.active) { me.body.pos.set(...m.p); me.body.vel.set(0, 0, 0); this.stats.fixes++; } return; }
    if (m.t === "ended") { if (this.active) { this.active = false; this.ctx.quit(); this.panel.hidden = false; this.render(); } return; }
  }

  // ── per frame (online match) ──
  tick(now: number) {
    for (const s of this.queue.splice(0)) this.apply(s, now);
    const me = this.ctx.me(), rt = now - INTERP_MS;
    for (const a of this.ctx.actors()) {
      if (a === me) continue;
      const buf = this.buffers.get(a.id); if (!buf?.length) continue;
      while (buf.length > 2 && buf[1].t <= rt) buf.shift();
      const s0 = buf[0], s1 = buf[1] ?? s0, k = s1.t > s0.t ? Math.max(0, Math.min(1, (rt - s0.t) / (s1.t - s0.t))) : 1;
      const x = s0.x + (s1.x - s0.x) * k, y = s0.y + (s1.y - s0.y) * k, z = s0.z + (s1.z - s0.z) * k;
      const dt = Math.max(1, s1.t - s0.t) / 1000;
      a.body.vel.set((s1.x - s0.x) / dt, (s1.y - s0.y) / dt, (s1.z - s0.z) / dt); if (s1 === s0) a.body.vel.set(0, 0, 0);
      a.body.pos.set(x, y, z); a.body.grounded = Math.abs(s1.y - s0.y) < .05;
      const dy = Math.atan2(Math.sin(s1.yaw - s0.yaw), Math.cos(s1.yaw - s0.yaw)); a.yaw = s0.yaw + dy * k; a.pitch = s0.pitch + (s1.pitch - s0.pitch) * k; a.body.crouch = s1.cr;
    }
    // send input at ~30 Hz
    const player = this.ctx.player();
    if (me && player && now - this.lastInput > 33) {
      this.lastInput = now; const p = me.body.pos;
      this.send({ t: "in", p: [+p.x.toFixed(3), +p.y.toFixed(3), +p.z.toFixed(3)], yaw: +player.yaw.toFixed(4), pitch: +player.pitch.toFixed(4), cr: +me.body.crouch.toFixed(2), slot: me.slot === "nade" ? "secondary" : me.slot, use: this.ctx.using() });
    }
  }
  shot(yaw: number, pitch: number) { this.send({ t: "shot", yaw, pitch }); }
  buy(item: string) { this.send({ t: "buy", item }); }
  reload() { this.send({ t: "reload" }); }
  nade(k: "he" | "flash" | "smoke", yaw: number, pitch: number) { this.send({ t: "nade", k, yaw, pitch }); }

  private apply(s: Snapshot, now: number) {
    const m = this.ctx.match(), me = this.ctx.me(), actors = this.ctx.actors(); if (!m || !me) return;
    this.stats.snaps++;
    const byId = (id: number) => actors.find(a => a.id === id);
    m.phase = s.ph as RoundPhase; m.round = s.rnd; m.score = { ...s.sc }; m.phaseEnds = now + s.left * 1000;
    m.roundStarted = now + Math.min(s.buyLeft, 1e5) * 1000 - RULES.buyWindow * 1000;
    m.bomb = s.bomb ? { x: s.bomb.p[0], y: s.bomb.p[1], z: s.bomb.p[2], site: s.bomb.site, plantedAt: 0, explodesAt: now + s.bomb.left * 1000 } : undefined;
    const job = s.job && byId(s.job.id);
    m.planting = s.job?.kind === "plant" && job ? { by: job, endsAt: now + s.job.left * 1000, site: "A" } : undefined;
    m.defusing = s.job?.kind === "defuse" && job ? { by: job, endsAt: now + s.job.left * 1000 } : undefined;
    for (const pa of s.a) {
      const [id, x, y, z, yaw, pitch, cr, alive, hp, armor, helmet, wid, money, k, d, as, bomb, team] = pa, a = byId(id); if (!a) continue;
      a.team = team ? "defend" : "attack"; a.health = hp; a.armor = armor; a.helmet = !!helmet; a.money = money; a.kills = k; a.deaths = d; a.assists = as; a.hasBomb = !!bomb;
      if (a === me) { if (a.alive && !alive) a.alive = false; else if (!a.alive && alive) a.alive = true; continue; }
      a.alive = !!alive;
      if (weapons[wid as WeaponId] && a.weapon.spec.id !== wid) a.weapon.select(wid as WeaponId);
      const buf = this.buffers.get(id) ?? []; buf.push({ t: now, x, y, z, yaw, pitch, cr }); if (buf.length > 30) buf.shift(); this.buffers.set(id, buf);
    }
    if (s.me) {
      const sm = s.me, prim = sm.primary as WeaponId | undefined;
      if (prim !== me.primary) { me.primary = prim; if (prim) this.ctx.equip(me, "primary", true); else if (me.slot === "primary") this.ctx.equip(me, "secondary", true); }
      if (sm.secondary !== me.secondary && weapons[sm.secondary as WeaponId]) { me.secondary = sm.secondary as WeaponId; if (me.slot === "secondary") this.ctx.equip(me, "secondary", true); }
      me.nades = { ...sm.nades }; me.kit = sm.kit;
      if (sm.flash > .2 && sm.flash > this.lastFlash + .25) this.ctx.flash(sm.flash); this.lastFlash = sm.flash;
    }
    this.ctx.setDroppedBomb(s.dropped ? new THREE.Vector3(...s.dropped) : undefined);
    for (const e of s.ev) this.event(e, now, byId, me);
  }
  private event(e: NetEvent, _now: number, byId: (id: number) => Actor | undefined, me: Actor) {
    this.stats.events++;
    switch (e.e) {
      case "phase": this.stats.lastPhase = e.phase; this.ctx.onMatchEvent({ type: "phase", phase: e.phase as RoundPhase }); break;
      case "round-end": this.ctx.onMatchEvent({ type: "round-end", winner: e.winner, reason: e.reason }); break;
      case "planted": { const by = byId(e.by); if (by) this.ctx.onMatchEvent({ type: "planted", site: e.site, by }); break; }
      case "defused": { const by = byId(e.by); if (by) this.ctx.onMatchEvent({ type: "defused", by }); break; }
      case "exploded": this.ctx.onMatchEvent({ type: "exploded" }); break;
      case "swap": this.ctx.onMatchEvent({ type: "swap" }); break;
      case "match-over": this.ctx.onMatchEvent({ type: "match-over", winner: e.winner }); break;
      case "kill": { const k = byId(e.k), v = byId(e.v); if (k && v) { const w = (weapons[e.w as WeaponId] ? e.w : "knife") as WeaponId; this.ctx.onKill(k, v, w, e.h); this.stats.kills.push(`${k.name}>${v.name}`); } break; }
      case "shot": { const a = byId(e.id); if (a && a !== me) this.ctx.remoteShot(a, e.ends.map(p => new THREE.Vector3(...p)), (weapons[e.w as WeaponId] ? e.w : "k12") as WeaponId); break; }
      case "hit": { const by = byId(e.by); if (e.v === me.id && by && by !== me) this.ctx.onHurt(by, e.dmg); if (e.by === me.id && e.v !== me.id) this.ctx.hitMarker(e.head, e.kill); break; }
      case "throw": { const a = byId(e.id); if (a && a !== me) { a.yaw = e.yaw; a.pitch = e.pitch; a.nades[e.k] = (a.nades[e.k] ?? 0) + 1; this.ctx.throwNade(a, e.k); } break; }
      case "spawn": {
        const a = byId(e.id); if (!a) break;
        a.body.pos.set(...e.p); a.body.vel.set(0, 0, 0); a.yaw = e.yaw; a.pitch = 0; a.alive = true; this.buffers.delete(a.id);
        if (a === me) { const pl = this.ctx.player(); if (pl) { pl.yaw = e.yaw; pl.pitch = 0; } }
        break;
      }
      case "msg": this.ctx.center(e.text, 2500); break;
    }
  }

  private devHooks() {
    const self = this;
    return {
      get state() { return { status: self.status, active: self.active, room: self.room && { code: self.room.code, mode: self.room.mode, players: self.room.players, host: self.room.host, you: self.room.you, state: self.room.state }, error: self.error, stats: { ...self.stats, kills: self.stats.kills.slice(-10) } }; },
      open: () => self.open(),
      create: (mode: NetMode, size: 2 | 5, map: string) => { self.hello(); self.send({ t: "create", mode, size, map }); },
      join: (code: string) => { self.hello(); self.send({ t: "join", code }); },
      start: () => self.send({ t: "start" }),
      actors: () => self.ctx.actors().map(a => ({ id: a.id, name: a.name, team: a.team, bot: a.isBot, alive: a.alive, hp: a.health, pos: a.body.pos.toArray().map(n => +n.toFixed(2)) })),
    };
  }
}

const CSS = `
.iy-online { background: rgba(6,7,9,.82); z-index: 5; }
.iy-online .iy-menu-card { background: rgba(14,16,19,.97); }
.iy-online .iy-net-input { width: 100%; padding: 10px 12px; margin: 4px 0 12px; background: rgba(0,0,0,.35); border: 1px solid var(--iy-line); color: inherit; border-radius: 3px; font: inherit; }
.iy-online .iy-net-input.code { text-transform: uppercase; letter-spacing: .4em; font-size: 20px; font-weight: 700; text-align: center; }
.iy-online .iy-net-cols { display: grid; grid-template-columns: 1.4fr 1fr; gap: 22px; margin: 8px 0; }
.iy-online .iy-net-cols section { display: flex; flex-direction: column; gap: 6px; }
.iy-online .iy-opt { display: flex; flex-wrap: wrap; gap: 6px; }
.iy-online .iy-net-status { color: #ffcf6a; margin: 0 0 12px; }
.iy-online .iy-net-err { color: #ff7a66; margin: 0 0 12px; }
.iy-online .iy-net-note { color: var(--iy-dim); font-size: 13px; }
.iy-online .iy-net-code { letter-spacing: .3em; color: var(--iy-attack); }
.iy-online .iy-teams { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin: 12px 0 18px; }
.iy-online .iy-teams h3 { font-size: 13px; letter-spacing: .14em; margin: 0 0 6px; }
.iy-online .iy-teams ul { list-style: none; margin: 0; padding: 0; }
.iy-online .iy-teams li { padding: 7px 10px; background: rgba(255,255,255,.05); margin-bottom: 4px; border-radius: 3px; }
.iy-online .iy-teams li.bots { color: var(--iy-dim); background: none; font-size: 12px; }
.iy-online .t-attack h3 { color: var(--iy-attack); } .iy-online .t-defend h3 { color: var(--iy-defend, #5b8cff); }
.iy-online button[disabled] { opacity: .45; pointer-events: none; }
@media (max-width: 640px) { .iy-online .iy-net-cols, .iy-online .iy-teams { grid-template-columns: 1fr; } }
`;
