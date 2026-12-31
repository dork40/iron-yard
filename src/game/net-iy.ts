// Iron Yard online client: region pick (ping every configured server), lobby UI (create / join by code / invite
// link / host bot controls / start), WebSocket connection with wake-up retries for the free Render instance, and the
// netcode: NTP-style server clock sync, fixed-rate input commands with sequence numbers, client-side prediction with
// server reconciliation (replay unacknowledged movement on top of the server's correction instead of snapping),
// adaptive-delay entity interpolation on the server timeline, and lag-compensated shots (each shot carries the
// server time of the world the shooter saw). ironyard.ts owns rendering and the local player's predicted movement;
// in an online match it calls tick() instead of running the rules and bots, which live on the server (server/src/iy).
import * as THREE from "three";
import type { Actor } from "./combat";
import { ClockSync } from "./clock-sync";
import { arenaMapIds, maps } from "./map-data";
import { RULES, type Match, type MatchEvent, type RoundPhase } from "./match";
import type { FpsPlayer } from "./player";
import { weapons, type NadeKind, type Team, type WeaponId } from "./weapons";
import { IY_INPUT_HZ, IY_MAX_SLOTS, IY_PROTOCOL, IY_SNAP_HZ, type BotSkillId, type ClientMsg, type NetEvent, type NetMode, type NetTeam, type RosterEntry, type ServerMsg, type Snapshot } from "./net-protocol";

export type OnlineStart = { map: string; mode: NetMode; you: number; roster: RosterEntry[] };
export type NetCtx = {
  root: HTMLElement;
  actors(): Actor[]; me(): Actor | undefined; match(): Match | undefined; player(): FpsPlayer | undefined;
  equip(a: Actor, slot: Actor["slot"], fresh?: boolean): void;
  onKill(killer: Actor, victim: Actor, weapon: WeaponId, head: boolean, via?: "he" | "molotov"): void;
  onHurt(from: Actor, amount: number): void; hitMarker(head: boolean, kill: boolean, dmg?: number, victim?: Actor): void;
  onMatchEvent(e: MatchEvent): void; center(text: string, ms?: number): void; flash(secs: number): void;
  throwNade(a: Actor, kind: NadeKind): void; remoteShot(a: Actor, ends: THREE.Vector3[], weapon: WeaponId): void;
  setDroppedBomb(p?: THREE.Vector3): void; using(): boolean;
  /** a dead human took over a bot teammate (server-confirmed) */
  takeover(human: Actor, bot: Actor): void;
  /** every confirmed hit (scoreboard ADR) */
  onDamage?(by: Actor, victim: Actor, dmg: number): void;
  startOnline(s: OnlineStart): void; quit(): void;
};
type Sample = { t: number; x: number; y: number; z: number; yaw: number; pitch: number; cr: number };
type RoomMsg = Extract<ServerMsg, { t: "room" }>;
export type Region = { id: string; name: string; url: string; prefix?: string };

const PROFILE_KEY = "high-noon-profile", NAME_KEY = "iron-yard-online-name", REGION_KEY = "iron-yard-region", BOTS_KEY = "iron-yard-online-bots";
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[c]!);
const SNAP_MS = 1000 / IY_SNAP_HZ, INPUT_MS = 1000 / IY_INPUT_HZ;
/** Without a word from the server for this long, it has given the seat away (after 20 to 40 s). The browser alone may take many minutes to notice. */
const GONE_MS = 42_000;
/** After this long without a word (it sends 20 pictures of the match a second) the player is told that the game is waiting. Shorter hiccups are normal. */
const QUIET_MS = 1500;
/** How much earlier than usual an input may arrive after a gap in the connection without being refused. */
const SPARE_MS = 300;
const SKILLS: [BotSkillId, string][] = [["rookie", "Rookie"], ["standard", "Standard"], ["veteran", "Veteran"], ["elite", "Elite"]];
const RENDER_US_WEST = "https://high-noon-authority-us-west.onrender.com", RENDER_EU = "https://high-noon-authority-eu-central.onrender.com";

/** Game servers this build knows about. VITE_ARENA_REGIONS (JSON [{id, name|label, url, prefix?}]) wins; then a single
 *  VITE_ARENA_SERVER_URL; production falls back to the built-in Render list (a region that doesn't exist yet simply
 *  never answers its ping and is hidden). prefix = first letter of that server's room codes. */
export function iyRegions(): Region[] {
  const env = import.meta.env.VITE_ARENA_REGIONS as string | undefined;
  if (env?.trim()) try {
    const list = (JSON.parse(env) as { id?: string; name?: string; label?: string; url?: string; prefix?: string }[])
      .filter(r => r && typeof r.url === "string" && typeof r.id === "string").map(r => ({ id: r.id!, name: r.name ?? r.label ?? r.id!, url: r.url!, prefix: r.prefix?.toUpperCase().slice(0, 1) }));
    if (list.length) return list;
  } catch { /* fall through */ }
  const single = (import.meta.env.VITE_ARENA_SERVER_URL as string | undefined)?.trim();
  if (single) return [{ id: "default", name: "Main", url: single }];
  if (import.meta.env.PROD) return [{ id: "us-west", name: "US West", url: RENDER_US_WEST, prefix: "W" }, { id: "eu-central", name: "Europe", url: RENDER_EU, prefix: "E" }];
  return [];
}
/** ws(s) URL for a game server (http(s) or ws(s), with or without a path). */
export function iySocketUrl(region: Region | undefined = iyRegions()[0]): string | undefined {
  if (!region) return undefined;
  try { const u = new URL(region.url); u.protocol = u.protocol === "https:" || u.protocol === "wss:" ? "wss:" : "ws:"; u.pathname = "/v1/iy"; u.search = ""; return u.toString(); } catch { return undefined; }
}
function profileName() {
  try { const own = localStorage.getItem(NAME_KEY); if (own) return own; const p = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? "null") as { displayName?: string } | null; if (p?.displayName) return p.displayName; } catch { /* storage optional */ }
  return "Player";
}
const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* optional */ } } };
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : Infinity; };

/** Measure the WebSocket round trip to one server (a few ping/pongs, median). Resolves Infinity if unreachable. */
function probeRegion(r: Region, samples = 4, timeout = 6000): Promise<number> {
  const url = iySocketUrl(r); if (!url) return Promise.resolve(Infinity);
  return new Promise(resolve => {
    let ws: WebSocket; try { ws = new WebSocket(url); } catch { resolve(Infinity); return; }
    const rtts: number[] = []; let done = false;
    const finish = () => { if (done) return; done = true; clearTimeout(t); try { ws.close(); } catch { /* closed */ } resolve(rtts.length ? median(rtts) : Infinity); };
    const t = window.setTimeout(finish, timeout);
    const ping = () => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: "ping", c: performance.now() } satisfies ClientMsg)); };
    ws.onopen = () => ping();
    ws.onmessage = e => { try { const m = JSON.parse(String(e.data)) as ServerMsg; if (m.t !== "pong") return; rtts.push(performance.now() - m.c); if (rtts.length >= samples) finish(); else setTimeout(ping, 60); } catch { /* ignore */ } };
    ws.onerror = finish; ws.onclose = finish;
  });
}

export class NetIy {
  active = false; buyAnywhere = false;
  private ws?: WebSocket; private status = "offline"; private room?: RoomMsg; private error = "";
  private you = 0; private buffers = new Map<number, Sample[]>(); private queue: { s: Snapshot; at: number }[] = [];
  private lastFlash = 0; private wantJoin?: string; private wantCreate = false; private wakeTimer = 0; private attempts = 0;
  private panel: HTMLElement; private mode: { mode: NetMode; size: 2 | 5 } = { mode: "bomb", size: 2 }; private map = "sandstone";
  // regions
  private regions = iyRegions(); private region?: Region = this.regions[0]; private regionPref = store.get(REGION_KEY) ?? "auto";
  private regionPing = new Map<string, number>(); private probing = false;
  // clock + interpolation
  private clock = new ClockSync(16); private pingTimer = 0; private asked = 0; private heard = 0; private lagMean = 0; private lagJit = 0; private lagN = 0; private interpDelay = 120; private lastSt = 0; private drawnVt = 0;
  // prediction / reconciliation
  private seq = 0; private inputT0 = 0; private hist = new Map<number, [number, number, number]>(); private spawnSeq = 0; private refused = 0; private refusedFrom = 0; private refusedAt = 0; private spareAt = 0;
  private corr = new THREE.Vector3(); private pings = new Map<number, number>(); private sentBotsFor = "";
  private hud?: HTMLElement; private wait: HTMLElement; private quiet = 0; private quietFrom = 0; private ticked = 0;
  stats = { snaps: 0, events: 0, kills: [] as string[], lastPhase: "", fixes: 0, hits: 0, corrSum: 0, corrMax: 0, predN: 0, predSum: 0, predMax: 0 };

  constructor(private ctx: NetCtx) {
    const root = ctx.root;
    if (!root.querySelector("#iy-net-style")) { const st = document.createElement("style"); st.id = "iy-net-style"; st.textContent = CSS; root.append(st); }
    this.wait = root.querySelector<HTMLElement>("#iy-wait")!;
    this.panel = document.createElement("div"); this.panel.className = "iy-panel iy-online"; this.panel.id = "iy-online"; this.panel.hidden = true; root.append(this.panel);
    const actions = root.querySelector("#iy-menu .iy-actions");
    if (actions && !root.querySelector("#iy-online-open")) {
      const b = document.createElement("button"); b.className = "iy-btn"; b.id = "iy-online-open"; b.textContent = "PLAY ONLINE";
      b.addEventListener("click", () => this.open()); actions.insertBefore(b, actions.children[1] ?? null);
    }
    const q = new URLSearchParams(location.search), code = q.get("iy");
    if (code && /^[A-Za-z]{4}$/.test(code)) { this.wantJoin = code.toUpperCase(); this.region = this.regionForCode(this.wantJoin, q.get("r") ?? undefined); setTimeout(() => this.open(), 50); }
    if (import.meta.env.DEV) (window as unknown as { __iyNet: unknown }).__iyNet = this.devHooks();
  }

  // ── regions ──
  private regionForCode(code: string, hint?: string): Region | undefined {
    return this.regions.find(r => r.id === hint) ?? this.regions.find(r => r.prefix && r.prefix === code[0]?.toUpperCase() && this.regionPing.get(r.id) !== Infinity) ?? this.region ?? this.regions[0];
  }
  private bestRegion(): Region | undefined {
    if (this.regionPref !== "auto") { const r = this.regions.find(x => x.id === this.regionPref); if (r && this.regionPing.get(r.id) !== Infinity) return r; }
    const live = this.regions.filter(r => Number.isFinite(this.regionPing.get(r.id) ?? NaN)).sort((a, b) => this.regionPing.get(a.id)! - this.regionPing.get(b.id)!);
    return live[0] ?? this.region ?? this.regions[0];
  }
  private async probeAll() {
    if (this.probing || this.regions.length < 2) return; this.probing = true;
    try { await Promise.all(this.regions.map(async r => { if (r.id === this.region?.id && this.clock.count >= 3) { this.regionPing.set(r.id, this.clock.rtt); return; } this.regionPing.set(r.id, await probeRegion(r)); })); }
    finally { this.probing = false; }
    if (!this.room && !this.active) { const best = this.bestRegion(); if (best && best.id !== this.region?.id) this.switchRegion(best); else this.render(); }
  }
  private switchRegion(r: Region) {
    if (r.id === this.region?.id && this.ws) return;
    this.region = r; const old = this.ws; this.ws = undefined; this.clock.reset(); this.attempts = 0;
    if (old) { old.onclose = null; old.close(); }
    clearTimeout(this.wakeTimer); this.connect(); this.render();
  }

  // ── lobby ──
  open() { this.panel.hidden = false; document.exitPointerLock?.(); this.connect(); this.render(); void this.probeAll(); }
  close() { this.panel.hidden = true; }
  private render() {
    const p = this.panel, r = this.room, url = iySocketUrl(this.region);
    if (!url) { p.innerHTML = `<div class="iy-menu-card"><h2>PLAY ONLINE</h2><p class="iy-net-note">This build has no game server configured (VITE_ARENA_SERVER_URL).</p><div class="iy-actions"><button class="iy-btn ghost" data-net="close">BACK</button></div></div>`; this.wire(); return; }
    const statusLine = this.status === "online" ? "" : `<p class="iy-net-status">${this.status === "waking" ? `Waking the server… (free servers sleep; this can take up to a minute${this.attempts > 1 ? ` · try ${this.attempts}` : ""})` : this.status === "connecting" ? "Connecting…" : "Offline — retrying"}</p>`;
    const err = this.error ? `<p class="iy-net-err">${esc(this.error)}</p>` : "";
    const ms = (id: string) => { const v = this.regionPing.get(id); return v === undefined ? "…" : Number.isFinite(v) ? `${Math.round(v)} ms` : "offline"; };
    const myPing = this.clock.count ? `${Math.round(this.clock.rtt)} ms` : "…";
    if (!r) {
      const chip = (m: NetMode, s: 2 | 5, label: string) => `<button class="iy-chip${this.mode.mode === m && this.mode.size === s ? " on" : ""}" data-mode="${m}:${s}">${label}</button>`;
      const regionRow = this.regions.length > 1 ? `<label class="iy-label">SERVER</label><div class="iy-opt" id="iy-net-regions"><button class="iy-chip${this.regionPref === "auto" ? " on" : ""}" data-region="auto">Auto · best ping</button>${this.regions.map(x => `<button class="iy-chip${this.regionPref === x.id ? " on" : ""}${this.regionPing.get(x.id) === Infinity ? " off" : ""}" data-region="${esc(x.id)}">${esc(x.name)} · ${ms(x.id)}</button>`).join("")}</div>`
        : `<p class="iy-net-note">Server ${esc(this.region?.name ?? "")} · ping ${myPing}</p>`;
      p.innerHTML = `<div class="iy-menu-card"><h2>PLAY ONLINE</h2>${statusLine}${err}
        <label class="iy-label">YOUR NAME</label><input class="iy-net-input" id="iy-net-name" maxlength="16" value="${esc(profileName())}">
        ${regionRow}
        <div class="iy-net-cols"><section><label class="iy-label">CREATE A ROOM</label>
          <div class="iy-opt">${chip("bomb", 2, "Bomb 2v2")}${chip("bomb", 5, "Bomb 5v5")}${chip("dm", 5, "Team Deathmatch")}</div>
          <select class="iy-net-input" id="iy-net-map">${arenaMapIds.filter(id => id !== "aim-range" && id !== "aim-yard" && id !== "hop-yard").map(id => `<option value="${id}"${id === this.map ? " selected" : ""}>${esc(maps[id].name)}</option>`).join("")}</select>
          <button class="iy-btn primary" data-net="create"${this.status !== "online" ? " disabled" : ""}>CREATE ROOM</button></section>
        <section><label class="iy-label">JOIN WITH CODE</label><input class="iy-net-input code" id="iy-net-code" maxlength="4" placeholder="ABCD" value="${esc(this.wantJoin ?? "")}">
          <button class="iy-btn" data-net="join"${this.status !== "online" ? " disabled" : ""}>JOIN</button></section></div>
        <p class="iy-net-note">The host sets up bots in the room. Up to ${IY_MAX_SLOTS} players + bots per room. The room code picks the server, so friends always land together.</p>
        <div class="iy-actions"><button class="iy-btn ghost" data-net="close">BACK</button></div></div>`;
    } else {
      const isHost = r.host === r.you, lobby = r.state === "lobby", ctl = isHost && lobby;
      const count = (t: Team) => r.players.filter(x => x.team === t).length + r.bots.filter(x => x.team === t).length;
      const total = r.players.length + r.bots.length;
      const team = (t: Team) => `<section class="t-${t}"><h3>${r.mode === "dm" ? (t === "attack" ? "TEAM TAN" : "TEAM NAVY") : t === "attack" ? "ATTACKERS" : "DEFENDERS"} <small>${count(t)}/${r.size}</small></h3><ul>${r.players.filter(x => x.team === t).map(x => `<li>${esc(x.name)}${x.id === r.host ? " ★" : ""}${x.id === r.you ? " (you)" : ""}${x.bot ? " · bot" : ""}</li>`).join("")}${(lobby ? r.bots : []).filter(x => x.team === t).map(x => `<li class="bot">${esc(x.name)} <span class="tag">BOT · ${r.cfg.skill.toUpperCase()}</span>${ctl ? `<button class="iy-kick" data-kick="${x.id}" title="Kick ${esc(x.name)}" aria-label="Kick ${esc(x.name)}">✕</button>` : ""}</li>`).join("")}${ctl && count(t) < r.size && total < IY_MAX_SLOTS ? `<li class="add"><button class="iy-chip" data-add="${t}">+ ADD BOT</button></li>` : ""}</ul></section>`;
      const botCtl = lobby ? `<div class="iy-net-bots" id="iy-net-bots"><label class="iy-label">BOTS ${ctl ? "" : "(set by the host)"}</label><div class="iy-opt">${SKILLS.map(([v, l]) => `<button class="iy-chip${r.cfg.skill === v ? " on" : ""}" data-skill="${v}"${ctl ? "" : " disabled"}>${l}</button>`).join("")}
          <button class="iy-chip${r.cfg.fill ? " on" : ""}" data-fill="${r.cfg.fill ? "0" : "1"}"${ctl ? "" : " disabled"}>${r.cfg.fill ? "✓ " : ""}Fill empty slots</button></div></div>` : "";
      const regionName = this.regions.find(x => x.id === this.region?.id)?.name ?? r.region;
      p.innerHTML = `<div class="iy-menu-card"><h2>ROOM <b class="iy-net-code" id="iy-net-roomcode">${r.code}</b></h2>${statusLine}${err}
        <p class="iy-net-note">${r.mode === "dm" ? "Team Deathmatch" : `Bomb defusal ${r.size}v${r.size}`} · ${esc(maps[r.map as keyof typeof maps]?.name ?? r.map)} · server ${esc(regionName)} (ping ${myPing}) · ${r.state === "playing" ? "match in progress" : isHost ? "you are the host" : "waiting for the host to start"}</p>
        ${botCtl}
        <div class="iy-teams">${team("attack")}${team("defend")}</div>
        <div class="iy-actions">${ctl ? `<button class="iy-btn primary" data-net="start">START MATCH</button>` : ""}<button class="iy-btn" data-net="copy">COPY INVITE LINK</button><button class="iy-btn" data-net="friends" title="Send this room to a friend (they get an invite toast)">INVITE FRIENDS</button><button class="iy-btn ghost" data-net="leave">LEAVE ROOM</button></div></div>`;
    }
    this.wire();
  }
  private botCmd(m: Omit<Extract<ClientMsg, { t: "bots" }>, "t">) { this.send({ t: "bots", ...m }); }
  /** the host's last bot setup (skill, fill, bots per team when not filling), restored into every room they create */
  private savedBots(): { skill: BotSkillId; fill: boolean; counts?: Record<NetTeam, number> } { try { return { skill: "standard", fill: true, ...JSON.parse(store.get(BOTS_KEY) ?? "{}") }; } catch { return { skill: "standard", fill: true }; } }
  private wire() {
    const p = this.panel;
    p.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach(b => b.addEventListener("click", () => { const [m, s] = b.dataset.mode!.split(":"); this.mode = { mode: m as NetMode, size: Number(s) as 2 | 5 }; this.render(); }));
    p.querySelectorAll<HTMLButtonElement>("[data-region]").forEach(b => b.addEventListener("click", () => { this.regionPref = b.dataset.region!; store.set(REGION_KEY, this.regionPref); const best = this.bestRegion(); if (best) this.switchRegion(best); this.render(); }));
    p.querySelectorAll<HTMLButtonElement>("[data-skill]").forEach(b => b.addEventListener("click", () => this.botCmd({ skill: b.dataset.skill as BotSkillId })));
    p.querySelectorAll<HTMLButtonElement>("[data-fill]").forEach(b => b.addEventListener("click", () => this.botCmd({ fill: b.dataset.fill === "1" })));
    p.querySelectorAll<HTMLButtonElement>("[data-add]").forEach(b => b.addEventListener("click", () => this.botCmd({ add: b.dataset.add as NetTeam })));
    p.querySelectorAll<HTMLButtonElement>("[data-kick]").forEach(b => b.addEventListener("click", () => this.botCmd({ kick: Number(b.dataset.kick) })));
    p.querySelector<HTMLSelectElement>("#iy-net-map")?.addEventListener("change", e => { this.map = (e.target as HTMLSelectElement).value; });
    p.querySelectorAll<HTMLButtonElement>("[data-net]").forEach(b => b.addEventListener("click", () => {
      const a = b.dataset.net; this.error = "";
      if (a === "close") { this.close(); return; }
      if (a === "create" || a === "join") this.hello();
      if (a === "create") this.create();
      if (a === "join") { const code = (p.querySelector<HTMLInputElement>("#iy-net-code")?.value ?? "").trim().toUpperCase(); if (!/^[A-Z]{4}$/.test(code)) { this.error = "Room codes are 4 letters."; this.render(); return; } this.join(code); }
      if (a === "start") this.send({ t: "start" });
      if (a === "leave") { this.send({ t: "leave" }); this.room = undefined; this.render(); }
      if (a === "friends") { document.exitPointerLock?.(); location.hash = "#friends"; } // social overlay: each online friend gets an IRON YARD invite button for this room
      if (a === "copy" && this.room) { const link = `${location.origin}${location.pathname}?iy=${this.room.code}${this.region && this.regions.length > 1 ? `&r=${encodeURIComponent(this.region.id)}` : ""}`; void navigator.clipboard?.writeText(link).then(() => { b.textContent = "LINK COPIED"; }, () => { b.textContent = link; }); }
    }));
  }
  private create() {
    const best = this.bestRegion();
    if (best && best.id !== this.region?.id) { this.wantCreate = true; this.switchRegion(best); return; } // created on open
    this.send({ t: "create", mode: this.mode.mode, size: this.mode.size, map: this.map }); this.sentBotsFor = "pending";
  }
  private join(code: string) {
    const target = this.regionForCode(code);
    if (target && target.id !== this.region?.id) { this.wantJoin = code; this.switchRegion(target); return; }
    this.send({ t: "join", code });
  }
  private hello() { const n = this.panel.querySelector<HTMLInputElement>("#iy-net-name")?.value.trim(); if (n) store.set(NAME_KEY, n.slice(0, 16)); this.send({ t: "hello", name: (n || profileName()).slice(0, 16), v: IY_PROTOCOL }); }

  // ── connection ──
  private connect() {
    const url = iySocketUrl(this.region); if (!url || (this.ws && this.ws.readyState <= WebSocket.OPEN)) return;
    this.status = this.attempts ? "waking" : "connecting"; this.attempts++;
    // a sleeping Render instance only wakes on HTTP; poke /health while the socket retries
    const http = url.replace(/^ws/, "http").replace(/\/v1\/iy$/, "/health"); void fetch(http, { mode: "no-cors" }).catch(() => undefined);
    const ws = new WebSocket(url); this.ws = ws;
    const giveUp = window.setTimeout(() => { if (ws.readyState !== WebSocket.OPEN) ws.close(); }, 8000);
    ws.onopen = () => {
      clearTimeout(giveUp); this.status = "online"; this.attempts = 0; this.hello(); this.startPings();
      if (this.wantJoin) { this.send({ t: "join", code: this.wantJoin }); this.wantJoin = undefined; }
      if (this.wantCreate) { this.wantCreate = false; this.send({ t: "create", mode: this.mode.mode, size: this.mode.size, map: this.map }); this.sentBotsFor = "pending"; }
      this.render();
    };
    ws.onmessage = e => { try { this.onMessage(JSON.parse(String(e.data)) as ServerMsg); } catch { /* ignore malformed */ } };
    ws.onclose = ev => this.closed(ws, ev.code, giveUp);
  }
  private closed(ws: WebSocket, code = 0, giveUp = 0) {
    clearTimeout(giveUp); if (this.ws !== ws) return; this.ws = undefined; clearTimeout(this.pingTimer);
    if (code === 1008) { this.error = "This copy of the game isn't allowed on the game server. Play at gobbagoosh.com."; this.status = "offline"; this.room = undefined; this.render(); return; }
    const wasPlaying = this.active; this.room = undefined;
    if (wasPlaying) { this.active = false; this.ctx.quit(); this.error = "Connection to the server was lost."; this.panel.hidden = false; }
    this.status = "offline";
    if (!this.panel.hidden) { clearTimeout(this.wakeTimer); this.status = "waking"; this.wakeTimer = window.setTimeout(() => this.connect(), Math.min(5000, 800 + this.attempts * 700)); }
    this.render();
  }
  /** NTP-style sync: fast burst on connect, then once a second (also feeds the scoreboard ping). */
  private startPings() {
    clearTimeout(this.pingTimer); let n = 0, looked = performance.now(); this.asked = 0;
    const tick = () => {
      const ws = this.ws, now = performance.now(), slept = now - looked > 5000; looked = now; // after a sleep, answers may still be waiting to be read
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      if (this.asked && !slept && now - Math.max(this.asked, this.heard) > GONE_MS) { ws.close(); return this.closed(ws); }
      this.asked ||= now; this.send({ t: "ping", c: performance.now(), ...(this.clock.count ? { r: Math.round(this.clock.rtt) } : {}) }); this.pingTimer = window.setTimeout(tick, ++n < 10 ? 120 : 1000);
    };
    tick();
  }
  send(m: ClientMsg) { if (this.ws?.readyState === WebSocket.OPEN) { this.ws.send(JSON.stringify(m)); return; } if (m.t === "create" || m.t === "join") { this.error = "Still connecting to the server, try again in a moment."; this.render(); this.connect(); } }
  leave() { if (this.active) { this.active = false; this.send({ t: "leave" }); this.room = undefined; } this.hud?.remove(); this.hud = undefined; this.wait.hidden = true; }
  /** server clock now, in ms */
  serverNow(now = performance.now()) { return now + this.clock.offset; }
  /** server time of the world currently drawn for remote actors (what the player is aiming at) */
  viewTime(now = performance.now()) { return this.serverNow(now) - this.interpDelay; }
  pingOf(id: number) { return id === this.you && this.clock.count ? Math.round(this.clock.rtt) : this.pings.get(id); }

  private onMessage(m: ServerMsg) {
    this.heard = performance.now();
    if (m.t === "pong") { const now = this.heard; this.asked = 0; this.clock.add(m.c, m.s, now); if (this.region) this.regionPing.set(this.region.id, this.clock.rtt); return; }
    if (m.t === "room") {
      const fresh = this.room?.code !== m.code; this.room = m; this.you = m.you;
      // the host's last bot setup carries over to every new room they create
      if (m.host === m.you && m.state === "lobby") {
        if (fresh && this.sentBotsFor === "pending") { this.sentBotsFor = m.code; const b = this.savedBots(); if (b.skill !== m.cfg.skill || b.fill !== m.cfg.fill) this.send({ t: "bots", skill: b.skill, fill: b.fill, ...(!b.fill && b.counts ? { counts: b.counts } : {}) }); }
        else if (this.sentBotsFor === m.code) store.set(BOTS_KEY, JSON.stringify({ skill: m.cfg.skill, fill: m.cfg.fill, counts: { attack: m.bots.filter(x => x.team === "attack").length, defend: m.bots.filter(x => x.team === "defend").length } }));
      }
      if (!this.active) { this.panel.hidden = false; this.render(); } return;
    }
    if (m.t === "err") { this.error = m.msg; if (!this.active) this.render(); else this.ctx.center(m.msg, 2000); return; }
    if (m.t === "start") {
      this.you = m.you; this.buffers.clear(); this.queue = []; this.active = true; this.buyAnywhere = m.mode === "dm"; this.panel.hidden = true;
      this.hist.clear(); this.corr.set(0, 0, 0); this.lagN = 0; this.lastSt = 0; this.inputT0 = 0; this.refused = this.refusedAt = this.spareAt = 0;
      this.ctx.startOnline({ map: m.map, mode: m.mode, you: m.you, roster: m.roster });
      if (!this.hud) { this.hud = document.createElement("div"); this.hud.className = "iy-net-ping"; this.hud.id = "iy-net-ping"; this.ctx.root.append(this.hud); }
      return;
    }
    if (m.t === "snap") { if (this.active) this.queue.push({ s: m, at: performance.now() }); return; }
    if (m.t === "fix") { this.reconcile(m.s, m.p); this.fallBack(); return; }
    if (m.t === "ended") { if (this.active) { this.active = false; this.ctx.quit(); this.panel.hidden = false; this.render(); } return; }
  }

  /** The server allows as many inputs as fit in the time since the first one it counts. After a gap of more than a second
   *  in the connection it counts from one that came late, and refuses all that follow. So when it keeps refusing them,
   *  hold them back for a second at a time until they fit again. (One wrong step is put right after a round trip.)
   *  They may then fit by only a few ms, and the next one that is a little faster than the others would be refused and
   *  throw the player back. So once the server has taken them for a second, hold them back a little longer. */
  private fallBack() {
    const t = performance.now(); if (t - this.refusedAt > 1500) { this.refused = 0; this.refusedFrom = t; }
    this.refused++; this.refusedAt = t;
    if (this.refused >= 4 && t - this.refusedFrom > 1000) { this.inputT0 += 1000; this.refusedAt += 1000; this.spareAt = t + 2000; }
    else if (this.spareAt) this.spareAt = Math.max(this.spareAt, t + 1000);
  }

  /** Server rejected our movement at input `seq` and says we were at p. Re-apply everything we predicted after seq on
   *  top of p (= shift by the error), blending small errors over a few frames so the camera never visibly snaps. */
  private reconcile(seq: number, p: [number, number, number]) {
    const me = this.ctx.me(); if (!me || !this.active || seq < this.spawnSeq) return;
    const pred = this.hist.get(seq);
    const err = pred ? new THREE.Vector3(p[0] - pred[0], p[1] - pred[1], p[2] - pred[2]) : new THREE.Vector3(...p).sub(me.body.pos);
    for (const [k, v] of this.hist) if (k >= seq) { v[0] += err.x; v[1] += err.y; v[2] += err.z; }
    const mag = err.length(); this.stats.fixes++; this.stats.corrSum += mag; this.stats.corrMax = Math.max(this.stats.corrMax, mag);
    if (mag > 1.5) { me.body.pos.add(err); me.body.vel.set(0, 0, 0); this.corr.set(0, 0, 0); } else this.corr.add(err);
  }

  // ── per frame (online match) ──
  tick(now: number) {
    // how long the server has been silent. A slow picture or another tab in front counts for little: its messages may still be waiting to be read
    const t = performance.now(); this.quiet = this.heard === this.quietFrom ? this.quiet + Math.min(250, t - this.ticked) : 0; this.quietFrom = this.heard; this.ticked = t;
    this.wait.hidden = this.quiet < QUIET_MS;
    for (const q of this.queue.splice(0)) this.apply(q.s, q.at);
    const me = this.ctx.me();
    // adaptive interpolation delay: one-way lag + one snapshot interval + 2x jitter; eased so time never jumps
    const target = Math.max(SNAP_MS + 10, Math.min(450, this.lagMean + SNAP_MS + Math.max(12, 2 * this.lagJit) + 5));
    this.interpDelay += Math.max(-1, Math.min(1, target - this.interpDelay)) * (Math.abs(target - this.interpDelay) > 60 ? 8 : 1);
    const rt = this.viewTime(now); this.drawnVt = rt;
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
    // blend pending reconciliation error into the predicted body (~100 ms)
    if (me && this.corr.lengthSq() > 1e-8) { const step = this.corr.clone().multiplyScalar(this.corr.length() < .01 ? 1 : .25); me.body.pos.add(step); this.corr.sub(step); }
    // fixed-rate input commands: seq counts 1/30 s steps since the match started, so the server validates movement
    // per step (not per packet arrival) and can't be sped up
    const player = this.ctx.player();
    if (me && player) {
      if (this.spareAt && t > this.spareAt) { this.spareAt = 0; this.inputT0 += SPARE_MS; }
      if (!this.inputT0) { this.inputT0 = performance.now(); this.seq = 0; } // not `now`: building the map can take seconds, and this picture was due before it
      const due = Math.max(0, Math.floor((now - this.inputT0) / INPUT_MS)) + 1;
      if (due > this.seq) {
        this.seq = due; const p = me.body.pos, pos: [number, number, number] = [+p.x.toFixed(3), +p.y.toFixed(3), +p.z.toFixed(3)];
        this.hist.set(this.seq, [...pos]); if (this.hist.size > 150) this.hist.delete(this.hist.keys().next().value!);
        this.send({ t: "in", s: this.seq, p: pos, yaw: +player.yaw.toFixed(4), pitch: +player.pitch.toFixed(4), cr: +me.body.crouch.toFixed(2), slot: me.slot === "nade" ? "secondary" : me.slot, use: this.ctx.using() });
      }
    }
    if (this.hud) { const r = this.clock.count ? Math.round(this.clock.rtt) : 0; this.hud.textContent = r ? `${r} ms` : ""; this.hud.dataset.bad = String(r > 120); }
  }
  /** vt = the server time of the remote positions drawn this frame (what the player actually aimed at) */
  shot(yaw: number, pitch: number) { this.send({ t: "shot", yaw, pitch, vt: Math.round((this.drawnVt || this.viewTime()) * 10) / 10 }); }
  buy(item: string) { this.send({ t: "buy", item }); }
  reload() { this.send({ t: "reload" }); }
  takeover(bot: number) { this.send({ t: "takeover", id: bot }); }
  nade(k: NadeKind, yaw: number, pitch: number) { this.send({ t: "nade", k, yaw, pitch }); }

  private apply(s: Snapshot, at: number) {
    const m = this.ctx.match(), me = this.ctx.me(), actors = this.ctx.actors(); if (!m || !me) return;
    this.stats.snaps++;
    if (s.st <= this.lastSt) return; this.lastSt = s.st; // drop reordered/duplicate snapshots
    if (!this.clock.ready && !this.clock.count) this.clock.offset = s.st - at; // until real samples arrive
    // one-way lag of this snapshot on the server timeline (EWMA mean + jitter) drives the interpolation delay
    const lag = this.serverNow(at) - s.st;
    if (!this.lagN++) { this.lagMean = lag; this.lagJit = 5; } else { const d = lag - this.lagMean; this.lagMean += d * .08; this.lagJit += (Math.abs(d) - this.lagJit) * .08; }
    if (this.lagN === 1) this.interpDelay = Math.max(SNAP_MS + 10, this.lagMean + SNAP_MS + 20);
    // server-time timers -> this tab's clock: everyone's round/bomb clocks end at the same real moment
    const local = (left: number) => this.clock.toLocal(s.st + left * 1000);
    const byId = (id: number) => actors.find(a => a.id === id);
    m.phase = s.ph as RoundPhase; m.round = s.rnd; m.score = { ...s.sc }; m.phaseEnds = local(s.left);
    m.roundStarted = local(Math.min(s.buyLeft, 1e5)) - RULES.buyWindow * 1000;
    m.bomb = s.bomb ? { x: s.bomb.p[0], y: s.bomb.p[1], z: s.bomb.p[2], site: s.bomb.site, plantedAt: 0, explodesAt: local(s.bomb.left) } : undefined;
    const job = s.job && byId(s.job.id);
    m.planting = s.job?.kind === "plant" && job ? { by: job, endsAt: local(s.job.left), site: "A" } : undefined;
    m.defusing = s.job?.kind === "defuse" && job ? { by: job, endsAt: local(s.job.left) } : undefined;
    if (s.pg) for (const [id, ms] of s.pg) this.pings.set(id, ms);
    if (s.ev.some(e => e.e === "spawn" && e.id === me.id)) this.spawnSeq = this.seq + 1; // respawn in this snapshot: older inputs no longer apply
    for (const pa of s.a) {
      const [id, x, y, z, yaw, pitch, cr, alive, hp, armor, helmet, wid, money, k, d, as, bomb, team] = pa, a = byId(id); if (!a) continue;
      a.team = team ? "defend" : "attack"; a.health = hp; a.armor = armor; a.helmet = !!helmet; a.money = money; a.kills = k; a.deaths = d; a.assists = as; a.hasBomb = !!bomb;
      if (a === me) {
        if (a.alive && !alive) a.alive = false; else if (!a.alive && alive) a.alive = true;
        // prediction error: where the server has us after our last acked command vs where we predicted we'd be
        const pred = this.hist.get(s.ack); if (pred && alive && s.ack >= this.spawnSeq) { const e = Math.hypot(x - pred[0], z - pred[2]); this.stats.predN++; this.stats.predSum += e; this.stats.predMax = Math.max(this.stats.predMax, e); }
        continue;
      }
      a.alive = !!alive;
      if (weapons[wid as WeaponId] && a.weapon.spec.id !== wid) a.weapon.select(wid as WeaponId);
      const buf = this.buffers.get(id) ?? []; buf.push({ t: s.st, x, y, z, yaw, pitch, cr }); if (buf.length > 40) buf.shift(); this.buffers.set(id, buf);
    }
    if (s.me) {
      const sm = s.me, prim = sm.primary as WeaponId | undefined;
      if (prim !== me.primary) { me.primary = prim; if (prim) this.ctx.equip(me, "primary", true); else if (me.slot === "primary") this.ctx.equip(me, "secondary", true); }
      if (sm.secondary !== me.secondary && weapons[sm.secondary as WeaponId]) { me.secondary = sm.secondary as WeaponId; if (me.slot === "secondary") this.ctx.equip(me, "secondary", true); }
      me.nades = { ...sm.nades }; me.kit = sm.kit;
      if (sm.flash > .2 && sm.flash > this.lastFlash + .25) this.ctx.flash(sm.flash); this.lastFlash = sm.flash;
    }
    this.ctx.setDroppedBomb(s.dropped ? new THREE.Vector3(...s.dropped) : undefined);
    for (const e of s.ev) this.event(e, byId, me);
  }
  private event(e: NetEvent, byId: (id: number) => Actor | undefined, me: Actor) {
    this.stats.events++;
    switch (e.e) {
      case "phase": this.stats.lastPhase = e.phase; this.ctx.onMatchEvent({ type: "phase", phase: e.phase as RoundPhase }); break;
      case "round-end": this.ctx.onMatchEvent({ type: "round-end", winner: e.winner, reason: e.reason }); break;
      case "planted": { const by = byId(e.by); if (by) this.ctx.onMatchEvent({ type: "planted", site: e.site, by }); break; }
      case "defused": { const by = byId(e.by); if (by) this.ctx.onMatchEvent({ type: "defused", by }); break; }
      case "exploded": this.ctx.onMatchEvent({ type: "exploded" }); break;
      case "swap": this.ctx.onMatchEvent({ type: "swap" }); break;
      case "match-over": this.ctx.onMatchEvent({ type: "match-over", winner: e.winner }); break;
      case "kill": { const k = byId(e.k), v = byId(e.v); if (k && v) { const w = (weapons[e.w as WeaponId] ? e.w : "knife") as WeaponId; this.ctx.onKill(k, v, w, e.h, e.w === "he" || e.w === "molotov" ? e.w : undefined); this.stats.kills.push(`${k.name}>${v.name}`); } break; }
      case "shot": { const a = byId(e.id); if (a && a !== me) this.ctx.remoteShot(a, e.ends.map(p => new THREE.Vector3(...p)), (weapons[e.w as WeaponId] ? e.w : "k12") as WeaponId); break; }
      case "hit": { const by = byId(e.by), hv = byId(e.v); if (by && hv) this.ctx.onDamage?.(by, hv, e.dmg); if (e.v === me.id && by && by !== me) this.ctx.onHurt(by, e.dmg); if (e.by === me.id && e.v !== me.id) { this.stats.hits++; this.ctx.hitMarker(e.head, e.kill, e.dmg, byId(e.v)); } break; }
      case "throw": { const a = byId(e.id); if (a && a !== me) { a.yaw = e.yaw; a.pitch = e.pitch; a.nades[e.k] = (a.nades[e.k] ?? 0) + 1; this.ctx.throwNade(a, e.k); } break; }
      case "spawn": {
        const a = byId(e.id); if (!a) break;
        a.body.pos.set(...e.p); a.body.vel.set(0, 0, 0); a.yaw = e.yaw; a.pitch = 0; a.alive = true; this.buffers.delete(a.id);
        if (a === me) { this.spawnSeq = this.seq + 1; this.corr.set(0, 0, 0); const pl = this.ctx.player(); if (pl) { pl.yaw = e.yaw; pl.pitch = 0; } }
        break;
      }
      case "msg": this.ctx.center(e.text, 2500); break;
      case "takeover": { const h = byId(e.id), b = byId(e.bot); if (h && b) this.ctx.takeover(h, b); break; }
    }
  }

  private devHooks() {
    const self = this;
    return {
      get state() { return { status: self.status, active: self.active, region: self.region?.id, room: self.room && { code: self.room.code, mode: self.room.mode, players: self.room.players, bots: self.room.bots, cfg: self.room.cfg, host: self.room.host, you: self.room.you, state: self.room.state }, error: self.error, stats: { ...self.stats, kills: self.stats.kills.slice(-10) } }; },
      get net() { const m = self.ctx.match(); return { offset: self.clock.offset, rtt: self.clock.rtt, jitter: self.clock.jitter, samples: self.clock.count, interpDelay: self.interpDelay, lagMean: self.lagMean, lagJit: self.lagJit, seq: self.seq, serverNow: self.serverNow(), viewTime: self.viewTime(), phaseEndsServer: m ? self.clock.toRemote(m.phaseEnds) : 0, bombEndsServer: m?.bomb ? self.clock.toRemote(m.bomb.explodesAt) : 0, pings: [...self.pings] }; },
      open: () => self.open(),
      create: (mode: NetMode, size: 2 | 5, map: string) => { self.hello(); self.mode = { mode, size }; self.map = map; self.send({ t: "create", mode, size, map }); self.sentBotsFor = "pending"; },
      join: (code: string) => { self.hello(); self.join(code); },
      start: () => self.send({ t: "start" }),
      /** QA: from now on every input is this much earlier */
      early: (ms: number) => { self.inputT0 -= ms; },
      /** QA: fire one shot at actor `id` exactly where it is drawn right now (chest height) */
      shootAt: (id: number, h = 1.25) => { const me = self.ctx.me(), t = self.ctx.actors().find(a => a.id === id); if (!me || !t) return false; const dx = t.body.pos.x - me.body.pos.x, dz = t.body.pos.z - me.body.pos.z, dy = t.body.pos.y + h - (me.body.pos.y + 1.63); self.shot(Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz))); return true; },
      bots: (m: Omit<Extract<ClientMsg, { t: "bots" }>, "t">) => self.botCmd(m),
      actors: () => self.ctx.actors().map(a => ({ id: a.id, name: a.name, team: a.team, bot: a.isBot, alive: a.alive, hp: a.health, pos: a.body.pos.toArray().map(n => +n.toFixed(3)) })),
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
.iy-online .iy-teams h3 small { color: var(--iy-dim); font-weight: 400; margin-left: 6px; }
.iy-online .iy-teams li.bot { display: flex; align-items: center; gap: 8px; color: #cfd3d8; }
.iy-online .iy-teams li.bot .tag { font-size: 10px; letter-spacing: .12em; color: var(--iy-dim); margin-right: auto; }
.iy-online .iy-teams li.add { background: none; padding: 2px 0; }
.iy-online .iy-kick { background: rgba(255,90,70,.14); border: 1px solid rgba(255,90,70,.4); color: #ff9b8a; border-radius: 3px; width: 26px; height: 24px; cursor: pointer; font: inherit; line-height: 1; }
.iy-online .iy-kick:hover { background: rgba(255,90,70,.3); }
.iy-online .iy-net-bots { margin: 6px 0 4px; }
.iy-online .iy-chip.off { opacity: .45; }
.iy-net-ping { position: absolute; top: 64px; right: 18px; z-index: 4; font: 600 12px/1 ui-monospace, monospace; color: #9fe39b; text-shadow: 0 1px 2px #000; pointer-events: none; }
.iy-net-ping[data-bad="true"] { color: #ffcf6a; }
@media (max-width: 640px) { .iy-online .iy-net-cols, .iy-online .iy-teams { grid-template-columns: 1fr; } }
`;
