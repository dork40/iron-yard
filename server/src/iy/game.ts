// Headless Iron Yard match: the same rules, movement, combat and bots as the single-player game, run on the server.
// Humans send their predicted position + aim; the server validates movement, resolves every shot, runs the bots,
// the round/economy rules (bomb mode) or respawns (team deathmatch), and broadcasts 20 Hz snapshots with events.
import * as THREE from "three";
import { aimDir, applyDamage, canSee, eyeOf, makeActor, traceShot, type Actor } from "../shared/combat.js";
import { botBuy, makeBrain, planRound, think, type Brain, type BotWorld } from "../shared/bots.js";
import { maps, solidBoxes, type ArenaMapId, type Box, type Rect } from "../shared/map-data.js";
import { Match, RULES, type MatchEvent } from "../shared/match.js";
import { NavGrid } from "../shared/nav.js";
import { MOVE } from "../shared/player.js";
import { gear, inaccuracy, isWeapon, NADES, weapons, type Gear, type NadeKind, type Team, type WeaponId } from "../shared/weapons.js";
import { IY_INPUT_HZ, IY_MAX_REWIND_MS, type BotSkillId, type NetEvent, type NetMode, type PackedActor, type RosterEntry, type Snapshot } from "../shared/net-protocol.js";

const NADE_G = 9;
export type HumanInput = { s: number; p: [number, number, number]; yaw: number; pitch: number; cr: number; slot: "primary" | "secondary" | "melee"; use: boolean; at: number };
type Seat = { actor: Actor; human: boolean; input?: HumanInput; pendingShots: { yaw: number; pitch: number; vt?: number }[]; lastPosAt: number; respawnAt: number; fixes: number; seq: number; accSeq: number; seqT0: number; seq0: number; ping: number };
/** one past world state per tick for lag compensation: id -> x, y, z, crouch, alive */
type HistFrame = { t: number; a: Map<number, [number, number, number, number, boolean]> };
/** QA only: accept any client position (automated multi-client tests teleport). Never set in production. */
const DEV_TELEPORT = process.env.IY_DEV_TELEPORT === "1" && process.env.NODE_ENV !== "production";
const DM_TIME = 10 * 60, DM_KILLS = 40, DM_RESPAWN = 2500;
const NAMES = ["Rook", "Vance", "Mako", "Dune", "Hex", "Kilo", "Brick", "Nova", "Ash", "Juno", "Rhett", "Cole", "Wren", "Sable", "Ike", "Dax"];
const inRect = (p: { x: number; z: number }, r: Rect) => p.x > r[0] && p.x < r[1] && p.z > r[2] && p.z < r[3];
const r2 = (n: number) => Math.round(n * 100) / 100;

export class IyGame {
  readonly boxes: Box[]; readonly nav: NavGrid; readonly match: Match; readonly data;
  seats: Seat[] = []; brains: Brain[] = []; events: NetEvent[] = []; ended = false;
  droppedBomb?: THREE.Vector3; noises: BotWorld["noises"] = [];
  nades: { kind: NadeKind; pos: THREE.Vector3; vel: THREE.Vector3; at: number; owner: Actor }[] = [];
  smokes: { pos: THREE.Vector3; until: number }[] = [];
  fires: { pos: THREE.Vector3; until: number; owner: Actor; nextTick: number }[] = [];
  dmEnds = 0; dmScore: Record<Team, number> = { attack: 0, defend: 0 };
  /** per-human private events (fixes) */
  fixes = new Map<number, { s: number; p: [number, number, number] }>();
  history: HistFrame[] = [];
  /** bot takeover: human id -> the bot actor id they control this round; parked bot brains; round each human last took over */
  ctrl = new Map<number, number>(); parked = new Map<number, Brain>(); tookRound = new Map<number, number>();
  lagComp = { shots: 0, rewound: 0, avgRewindMs: 0 };

  constructor(readonly mode: NetMode, map: ArenaMapId, roster: RosterEntry[], readonly skill: BotSkillId = "standard") {
    this.data = maps[map] ?? maps.sandstone; this.boxes = solidBoxes(this.data);
    const [w, d] = this.data.size; this.nav = new NavGrid(-w / 2 + .6, -d / 2 + .6, w / 2 - .6, d / 2 - .6, this.boxes);
    const getBoxes = () => this.boxes;
    for (const r of roster) {
      const a = makeActor(r.id, r.name, r.team, r.bot, getBoxes);
      this.seats.push({ actor: a, human: !r.bot, pendingShots: [], lastPosAt: 0, respawnAt: 0, fixes: 0, seq: 0, accSeq: 0, seqT0: 0, seq0: 0, ping: 0 });
      if (r.bot) this.brains.push(makeBrain(a, skill, 1000 + r.id * 7919));
    }
    this.match = new Match("short", e => this.onMatchEvent(e));
    const now = performance.now();
    if (mode === "bomb") { this.match.startRound(now, this.actors); }
    else { this.match.phase = "live"; this.match.round = 1; this.dmEnds = now + DM_TIME * 1000; this.match.phaseEnds = this.dmEnds; for (const a of this.actors) { a.money = 16000; this.spawn(a, true); } this.emit({ e: "phase", phase: "live" }); }
  }
  get actors() { return this.seats.map(s => s.actor); }
  get toWin() { return this.mode === "bomb" ? this.match.toWin : DM_KILLS; }
  seat(id: number) { return this.seats.find(s => s.actor.id === id); }
  /** the seat a connection drives: its own, or the bot it took over */
  seatFor(id: number) { return this.seat(this.ctrl.get(id) ?? id); }
  controlledBy(actorId: number) { for (const [h, b] of this.ctrl) if (b === actorId) return this.seat(h)?.actor; return undefined; }
  /** CS2 bot takeover: validated here (dead, same team, bot alive, not planting/defusing, live round, once per round). */
  takeover(id: number, botId: number) {
    const hs = this.seat(id), bs = this.seat(botId), m = this.match;
    if (this.mode !== "bomb" || !hs || !hs.human || hs.actor.alive || this.ctrl.has(id)) return false;
    if (!bs || bs.human || !bs.actor.isBot || !bs.actor.alive || bs.actor.team !== hs.actor.team) return false;
    if (m.phase !== "live" && m.phase !== "planted") return false;
    if (this.tookRound.get(id) === m.round) return false;
    if (m.planting?.by === bs.actor || m.defusing?.by === bs.actor) return false;
    const bi = this.brains.findIndex(b => b.actor === bs.actor); if (bi >= 0) this.parked.set(botId, this.brains.splice(bi, 1)[0]);
    this.ctrl.set(id, botId); this.tookRound.set(id, m.round);
    const now = performance.now();
    Object.assign(bs, { human: true, input: undefined, pendingShots: [], lastPosAt: now, seq: 0, accSeq: 0, seqT0: 0, seq0: 0 });
    this.emit({ e: "takeover", id, bot: botId });
    return true;
  }
  /** round over / player left: bots go back to their AI */
  releaseAll() {
    for (const [h, b] of this.ctrl) {
      const bs = this.seat(b), hs = this.seat(h); if (bs) { bs.human = false; bs.input = undefined; bs.pendingShots = []; }
      const br = this.parked.get(b); if (br) { br.target = undefined; br.path = []; this.brains.push(br); }
      if (hs) Object.assign(hs, { seq: Math.max(hs.seq, bs?.seq ?? 0), accSeq: 0, seqT0: 0, seq0: 0, input: undefined });
    }
    this.ctrl.clear(); this.parked.clear();
  }
  emit(e: NetEvent) { this.events.push(e); }

  /** A human left: a bot takes over their body. */
  botify(id: number) { if (this.ctrl.has(id)) this.releaseAll(); const s = this.seat(id); if (!s || !s.human) return; s.human = false; s.actor.isBot = true; s.actor.name += " (bot)"; const b = makeBrain(s.actor, this.skill, 77 + id); b.aimYaw = s.actor.yaw; this.brains.push(b); }
  humans() { return this.seats.filter(s => s.human).length; }

  // ── spawning ──
  private spawnPoint(a: Actor, index: number): [number, number, number, number] {
    const d = this.data;
    if (this.mode === "dm") { // farthest from living enemies, a little random
      const all = [...d.playerSpawns, ...d.botSpawns], enemies = this.actors.filter(e => e.alive && e.team !== a.team && e !== a);
      const scored = all.map(s => ({ s, d: enemies.length ? Math.min(...enemies.map(e => Math.hypot(e.body.pos.x - s[0], e.body.pos.z - s[2]))) : Math.random() * 10 })).sort((x, y) => y.d - x.d);
      const s = scored[Math.floor(Math.random() * Math.min(2, scored.length))].s, j = () => (Math.random() - .5) * 2;
      return [s[0] + j(), 0, s[2] + j(), Math.random() * Math.PI * 2];
    }
    const list = a.team === "attack" ? d.playerSpawns : d.botSpawns, s = list[index % list.length];
    const target = a.team === "attack" ? d.botSpawns[0] : d.playerSpawns[0];
    return [s[0] + (index >= list.length ? ((index % 3) - 1) * 1.2 : 0), 0, s[2] + (index >= list.length ? 1 : 0), Math.atan2(-(target[0] - s[0]), -(target[2] - s[2]))];
  }
  private spawn(a: Actor, fresh: boolean, index = 0) {
    const [x, y, z, yaw] = this.spawnPoint(a, index);
    a.body.pos.set(x, y, z); a.body.vel.set(0, 0, 0); a.body.grounded = true; a.body.crouch = 0; a.yaw = yaw; a.pitch = 0;
    if (this.mode === "dm") { a.alive = true; a.health = 100; a.armor = 100; a.helmet = true; a.money = 16000; a.hasBomb = false; if (fresh) { a.primary = a.team === "attack" ? "ak" : "m4"; a.ammo = {}; } }
    a.slot = a.primary ? "primary" : "secondary"; this.equip(a, a.slot, true);
    const s = this.seat(a.id); if (s) { s.lastPosAt = performance.now(); s.pendingShots = []; s.input = undefined; s.accSeq = 0; }
    const b = this.brains.find(x => x.actor === a); if (b) { b.aimYaw = yaw; b.aimPitch = 0; b.target = undefined; b.path = []; }
    this.emit({ e: "spawn", id: a.id, p: [r2(x), r2(y), r2(z)], yaw: r2(yaw) });
  }
  private spawnAll() {
    this.releaseAll();
    let ai = 0, di = 0;
    for (const a of this.actors) this.spawn(a, true, a.team === "attack" ? ai++ : di++);
    planRound(this.brains, this.data, this.nav);
    for (const b of this.brains) { botBuy(b.actor, item => this.buy(b.actor, item), this.match.round); this.equip(b.actor, b.actor.primary ? "primary" : "secondary", true); }
    this.droppedBomb = undefined; this.nades.length = 0; this.smokes.length = 0; this.fires.length = 0;
  }

  // ── weapons ──
  equip(a: Actor, slot: Actor["slot"], fresh = false) {
    if (slot === "primary" && !a.primary) return;
    if (!fresh) a.ammo[a.weapon.spec.id] = [a.weapon.ammo, a.weapon.reserve];
    a.slot = slot;
    const id: WeaponId = slot === "primary" ? a.primary! : slot === "melee" ? "knife" : a.secondary, saved = a.ammo[id];
    a.weapon.select(id, !saved); if (saved) { a.weapon.ammo = saved[0]; a.weapon.reserve = saved[1]; }
  }
  buy(a: Actor, item: string): boolean {
    if (!(isWeapon(item) || item in gear)) return false;
    if (this.mode === "dm") { if (!isWeapon(item) || weapons[item].slot === "melee") return false; a.money = 16000; }
    if (isWeapon(item)) {
      const spec = weapons[item];
      if (spec.slot === "melee" || (spec.team && spec.team !== a.team && this.mode === "bomb")) return false;
      if (a.money < spec.price || (spec.slot === "primary" ? a.primary === item : a.secondary === item)) return false;
      if (this.mode === "bomb") a.money -= spec.price; delete a.ammo[item];
      if (spec.slot === "primary") a.primary = item; else a.secondary = item;
      this.equip(a, spec.slot === "primary" ? "primary" : "secondary", true);
      return true;
    }
    const g = gear[item as Gear], k = item as Gear; if (g.team && g.team !== a.team) return false;
    if (k === "kevlar") { if (a.armor >= 100 || a.money < 650) return false; a.money -= 650; a.armor = 100; }
    else if (k === "helmet") { const cost = a.armor >= 100 && !a.helmet ? 350 : 1000; if (a.helmet || a.money < cost) return false; a.money -= cost; a.armor = 100; a.helmet = true; }
    else if (k === "kit") { if (a.kit || a.money < 400) return false; a.money -= 400; a.kit = true; }
    else { const have = a.nades[k as "he"] ?? 0, total = Object.values(a.nades).reduce((x, y) => x + (y ?? 0), 0); if (have >= g.max || total >= 4 || a.money < g.price) return false; a.money -= g.price; a.nades[k as "he"] = have + 1; }
    return true;
  }
  canBuy(a: Actor, now: number) {
    if (!a.alive) return false;
    if (this.mode === "dm") return true;
    if (!this.match.buyOpen(now)) return false;
    const z = this.data.buyZones[a.team], p = a.body.pos;
    return p.x > z[0] - 6 && p.x < z[1] + 6 && p.z > z[2] - 6 && p.z < z[3] + 6;
  }
  /** Lag compensation: move every other actor back to where they were at server time t (what the shooter saw), trace, restore. */
  private tracedAt(a: Actor, origin: THREE.Vector3, dir: THREE.Vector3, spec: Parameters<typeof traceShot>[3], t?: number) {
    if (t === undefined || !this.history.length) return traceShot(a, origin, dir, spec, this.actors, this.boxes, false);
    const h = this.history; let i = h.length - 1; while (i > 0 && h[i - 1].t >= t) i--; // h[i] = first frame at/after t
    const f1 = h[i], f0 = i > 0 ? h[i - 1] : f1, k = f1.t > f0.t ? Math.max(0, Math.min(1, (t - f0.t) / (f1.t - f0.t))) : 1;
    const saved: [Actor, number, number, number, number, boolean][] = [];
    for (const o of this.actors) {
      if (o === a) continue; const p0 = f0.a.get(o.id), p1 = f1.a.get(o.id); if (!p0 || !p1) continue;
      saved.push([o, o.body.pos.x, o.body.pos.y, o.body.pos.z, o.body.crouch, o.alive]);
      o.body.pos.set(p0[0] + (p1[0] - p0[0]) * k, p0[1] + (p1[1] - p0[1]) * k, p0[2] + (p1[2] - p0[2]) * k); o.body.crouch = k < .5 ? p0[3] : p1[3];
      o.alive = o.alive && (k < .5 ? p0[4] : p1[4]); // can't hit someone who wasn't there yet; can't revive the dead
    }
    try { return traceShot(a, origin, dir, spec, this.actors, this.boxes, false); }
    finally { for (const [o, x, y, z, cr, alive] of saved) { o.body.pos.set(x, y, z); o.body.crouch = cr; o.alive = alive; } }
  }
  private record(now: number) {
    const m = new Map<number, [number, number, number, number, boolean]>();
    for (const a of this.actors) m.set(a.id, [a.body.pos.x, a.body.pos.y, a.body.pos.z, a.body.crouch, a.alive]);
    this.history.push({ t: now, a: m }); while (this.history.length && now - this.history[0].t > 1000) this.history.shift();
  }
  private shoot(a: Actor, now: number, yaw: number, pitch: number, vt?: number): boolean {
    const w = a.weapon; if (!w.canFire(now)) return false;
    let rewindTo: number | undefined;
    if (vt !== undefined && Number.isFinite(vt)) { rewindTo = Math.max(now - IY_MAX_REWIND_MS, Math.min(now, vt)); const L = this.lagComp; L.shots++; L.rewound += now - rewindTo; L.avgRewindMs = Math.round(L.rewound / L.shots); }
    if (w.spec.slot !== "melee" && w.ammo <= 0) { if (w.reserve > 0) w.reload(() => undefined); return false; }
    w.fired(now); const spec = w.spec;
    const spread = inaccuracy(spec, a.body.speed2d() / spec.maxSpeed, a.body.crouch > .5, !a.body.grounded, Boolean(spec.scope) && !a.isBot ? true : Boolean(spec.scope));
    const origin = eyeOf(a), ends: [number, number, number][] = [];
    for (let p = 0; p < (spec.pellets ?? 1); p++) {
      const r = Math.sqrt(Math.random()) * spread, th = Math.random() * Math.PI * 2;
      const dir = aimDir(yaw + Math.cos(th) * r, pitch + Math.sin(th) * r);
      const res = this.tracedAt(a, origin, dir, spec, rewindTo);
      if (p < 3) ends.push([r2(res.end.x), r2(res.end.y), r2(res.end.z)]);
      if (res.victim) {
        const v = res.victim, dead = applyDamage(v, a, res.damage, res.armorDamage, now);
        this.emit({ e: "hit", by: a.id, v: v.id, dmg: res.damage, head: res.group === "head", kill: dead });
        if (dead) this.onKill(a, v, spec.id, res.group === "head");
        else if (v.isBot) { const vb = this.brains.find(b => b.actor === v); if (vb && !vb.target) { vb.lastKnown = a.body.pos.clone(); vb.lastKnownAt = now; vb.state = "hunt"; } }
      }
    }
    this.emit({ e: "shot", id: a.id, w: spec.id, ends });
    this.noises.push({ pos: a.body.pos.clone(), at: now, team: a.team });
    if (w.ammo === 0 && w.reserve > 0 && spec.slot !== "melee") setTimeout(() => w.reload(() => undefined), 250);
    return true;
  }
  private onKill(killer: Actor, victim: Actor, weapon: WeaponId | string, head: boolean) {
    (this.controlledBy(killer.id) ?? killer).kills++; // kills made while controlling a bot count for the player
    if (killer.team !== victim.team && this.mode === "bomb") killer.money = Math.min(RULES.maxMoney, killer.money + (weapons[weapon as WeaponId]?.killReward ?? 300));
    for (const [aid, dmg] of victim.damageThisRound) if (aid !== killer.id && dmg >= 40) { const as = this.actors.find(x => x.id === aid); if (as) as.assists++; }
    if (victim.hasBomb) { victim.hasBomb = false; this.droppedBomb = victim.body.pos.clone(); }
    if (this.match.planting?.by === victim) this.match.cancelPlant(victim);
    if (this.match.defusing?.by === victim) this.match.cancelDefuse(victim);
    this.emit({ e: "kill", k: killer.id, v: victim.id, w: weapon, h: head });
    if (this.mode === "dm") {
      if (killer !== victim && killer.team !== victim.team) this.dmScore[killer.team]++;
      const s = this.seat(victim.id); if (s) s.respawnAt = performance.now() + DM_RESPAWN;
      if (this.dmScore[killer.team] >= DM_KILLS) this.finishDm(killer.team);
    }
  }
  private finishDm(winner: Team) { if (this.ended) return; this.ended = true; this.match.phase = "finished"; this.emit({ e: "round-end", winner, reason: "elimination" }); this.emit({ e: "match-over", winner }); }

  private onMatchEvent(e: MatchEvent) {
    const now = performance.now();
    if (e.type === "phase") { this.emit({ e: "phase", phase: e.phase }); if (e.phase === "freeze") this.spawnAll(); }
    else if (e.type === "planted") this.emit({ e: "planted", site: e.site, by: e.by.id });
    else if (e.type === "defused") this.emit({ e: "defused", by: e.by.id });
    else if (e.type === "exploded" && this.match.bomb) {
      this.emit({ e: "exploded" });
      for (const a of this.actors) { const d = Math.hypot(a.body.pos.x - this.match.bomb.x, a.body.pos.z - this.match.bomb.z); if (a.alive && d < 18) applyDamage(a, a, Math.round(500 * Math.exp(-d / 4.5)), 0, now); }
    } else if (e.type === "round-end") this.emit({ e: "round-end", winner: e.winner, reason: e.reason });
    else if (e.type === "swap") this.emit({ e: "swap" });
    else if (e.type === "match-over") { this.ended = true; this.emit({ e: "match-over", winner: e.winner }); }
  }

  // ── human input ──
  input(id: number, inp: Omit<HumanInput, "at">) {
    const s = this.seatFor(id); if (!s || !s.human) return;
    const a = s.actor, now = performance.now();
    if (inp.s <= s.seq) return; // duplicate / reordered command
    const steps = s.accSeq ? inp.s - s.accSeq : 1; s.seq = inp.s; // steps since the last ACCEPTED position
    // anti speed-hack: sequence numbers can't advance faster than the fixed input rate (+ slack for bursts after a stall)
    // (re-anchor when the client fell far behind, e.g. a backgrounded tab, so it can't bank time for a burst)
    if (!s.seqT0 || inp.s - s.seq0 < (now - s.seqT0) * IY_INPUT_HZ / 1000 - 30) { s.seqT0 = now; s.seq0 = inp.s; }
    const budgetOk = inp.s - s.seq0 <= (now - s.seqT0) * IY_INPUT_HZ / 1000 + 24;
    s.input = { ...inp, at: now };
    a.yaw = inp.yaw; a.pitch = Math.max(-1.53, Math.min(1.53, inp.pitch)); a.body.crouch = Math.max(0, Math.min(1, inp.cr));
    if (inp.slot !== a.slot && a.alive) this.equip(a, inp.slot);
    if (!a.alive) return;
    // movement validation per fixed input step (not arrival time, so network jitter never causes false corrections):
    // plausible distance for the elapsed command count, inside the map, not inside a wall
    const [x, y, z] = inp.p, dt = Math.min(1, steps / IY_INPUT_HZ), frozen = this.match.phase === "freeze";
    const dist = Math.hypot(x - a.body.pos.x, z - a.body.pos.z), allowed = DEV_TELEPORT ? Infinity : frozen ? .4 : 9 * dt + .5;
    const [w, d] = this.data.size, inside = Math.abs(x) < w / 2 && Math.abs(z) < d / 2 && y > -1 && y < 25;
    const r = MOVE.radius * .5, solid = this.boxes.some(b => x + r > b.minX && x - r < b.maxX && z + r > b.minZ && z - r < b.maxZ && y + 1 > b.minY && y + .05 < b.maxY);
    if (dist <= allowed && inside && !solid && budgetOk) {
      const k = 1 / Math.max(dt, 1 / 60);
      a.body.vel.set((x - a.body.pos.x) * k, (y - a.body.pos.y) * k, (z - a.body.pos.z) * k); a.body.vel.clampLength(0, 12);
      a.body.pos.set(x, y, z); a.body.grounded = Math.abs(a.body.vel.y) < .5; s.lastPosAt = now; s.accSeq = inp.s;
    } else if (now - s.lastPosAt > 100) { this.fixes.set(id, { s: inp.s, p: [r2(a.body.pos.x), r2(a.body.pos.y), r2(a.body.pos.z)] }); s.lastPosAt = now; s.fixes++; }
    // use: plant / defuse / pick up the bomb
    if (this.mode === "bomb") {
      const site = this.data.sites.find(st => inRect(a.body.pos, st.rect));
      if (inp.use && a.hasBomb && site) this.match.beginPlant(a, site.name, now); else this.match.cancelPlant(a);
      if (inp.use && this.match.phase === "planted" && this.match.bomb && a.team === "defend" && Math.hypot(a.body.pos.x - this.match.bomb.x, a.body.pos.z - this.match.bomb.z) < 1.5) this.match.beginDefuse(a, now); else this.match.cancelDefuse(a);
    }
  }
  shot(id: number, yaw: number, pitch: number, vt?: number) { const s = this.seatFor(id); if (s?.human && s.actor.alive && s.pendingShots.length < 4) s.pendingShots.push({ yaw, pitch, vt }); }
  reload(id: number) { const a = this.seatFor(id)?.actor; if (a?.alive) a.weapon.reload(() => undefined); }
  buyFor(id: number, item: string) { const a = this.seatFor(id)?.actor; if (a && this.canBuy(a, performance.now())) this.buy(a, item); }
  nade(id: number, kind: NadeKind, yaw: number, pitch: number) {
    const a = this.seatFor(id)?.actor; if (!a?.alive || !(a.nades[kind] ?? 0) || this.match.phase === "freeze") return;
    a.yaw = yaw; a.pitch = pitch; this.throwNade(a, kind, performance.now());
  }
  private throwNade(a: Actor, kind: NadeKind, now: number) {
    if (!(a.nades[kind] ?? 0)) return; a.nades[kind]!--;
    const dir = aimDir(a.yaw, a.pitch + .12), pos = eyeOf(a).addScaledVector(dir, .5);
    this.nades.push({ kind, pos, vel: dir.multiplyScalar(17).add(a.body.vel.clone().multiplyScalar(.8)), at: now + (kind === "smoke" ? 2200 : kind === "molotov" ? 2000 : 1600), owner: a });
    this.emit({ e: "throw", id: a.id, k: kind, yaw: r2(a.yaw), pitch: r2(a.pitch), p: [r2(a.body.pos.x), r2(a.body.pos.y), r2(a.body.pos.z)] });
    this.noises.push({ pos: a.body.pos.clone(), at: now, team: a.team });
  }
  private updateNades(dt: number, now: number) {
    for (let i = this.nades.length - 1; i >= 0; i--) {
      const n = this.nades[i]; n.vel.y -= NADE_G * dt; // CS-like grenade gravity (0.4 x player gravity)
      const next = n.pos.clone().addScaledVector(n.vel, dt);
      if (next.y < .05) { next.y = .05; n.vel.y *= -.35; n.vel.x *= .6; n.vel.z *= .6; }
      for (const b of this.boxes) if (next.x > b.minX && next.x < b.maxX && next.z > b.minZ && next.z < b.maxZ && next.y > b.minY && next.y < b.maxY) {
        if (n.pos.x <= b.minX || n.pos.x >= b.maxX) n.vel.x *= -.45; else if (n.pos.z <= b.minZ || n.pos.z >= b.maxZ) n.vel.z *= -.45; else { n.vel.y *= -.35; next.y = b.maxY + .05; }
        next.copy(n.pos); break;
      }
      const landed = n.kind === "molotov" && (n.pos.y <= .06 || next.y <= .06 || (next.equals(n.pos) && n.vel.y >= 0 && Math.abs(n.vel.y) < 6));
      n.pos.copy(next);
      if (now < n.at && !landed) continue;
      this.nades.splice(i, 1);
      if (n.kind === "he") {
        for (const a of this.actors) { if (!a.alive) continue; const d = a.body.pos.clone().setY(a.body.pos.y + 1).distanceTo(n.pos); if (d < 8 && canSee(n.pos, eyeOf(a), this.boxes)) {
          let dmg = 98 * (1 - d / 8); if (a.armor) { dmg *= .5; a.armor = Math.max(0, a.armor - dmg * .5); }
          const dead = applyDamage(a, n.owner, Math.round(dmg), 0, now); this.emit({ e: "hit", by: n.owner.id, v: a.id, dmg: Math.round(dmg), head: false, kill: dead });
          if (dead) this.onKill(n.owner, a, "he", false);
        } }
      } else if (n.kind === "flash") {
        for (const a of this.actors) {
          if (!a.alive) continue; const eye = eyeOf(a), to = n.pos.clone().sub(eye), d = to.length(); if (d > 30 || !canSee(eye, n.pos, this.boxes)) continue;
          const facing = aimDir(a.yaw, a.pitch).dot(to.normalize()), secs = (facing > .3 ? 3.8 : facing > -.2 ? 1.8 : .6) * Math.max(.3, 1 - d / 30);
          a.flashedUntil = Math.max(a.flashedUntil, now + secs * 1000);
        }
      } else if (n.kind === "molotov") {
        let floorY = 0; for (const b of this.boxes) if (n.pos.x > b.minX && n.pos.x < b.maxX && n.pos.z > b.minZ && n.pos.z < b.maxZ && b.maxY <= n.pos.y + .3) floorY = Math.max(floorY, b.maxY);
        const pos = new THREE.Vector3(n.pos.x, floorY, n.pos.z);
        if (!this.smokes.some(s => s.pos.clone().setY(pos.y).distanceTo(pos) < 3.6)) this.fires.push({ pos, until: now + 7000, owner: n.owner, nextTick: now });
      } else { this.fires = this.fires.filter(f => f.pos.distanceTo(n.pos) >= 4); this.smokes.push({ pos: n.pos.clone().setY(1.6), until: now + 18000 }); }
    }
    this.smokes = this.smokes.filter(s => s.until > now);
    this.fires = this.fires.filter(f => f.until > now);
    for (const f of this.fires) if (now >= f.nextTick) { f.nextTick = now + 250; // 40 dmg/s inside 2.4 m
      for (const a of this.actors) { if (!a.alive || Math.hypot(a.body.pos.x - f.pos.x, a.body.pos.z - f.pos.z) > 2.4 || Math.abs(a.body.pos.y - f.pos.y) > 1.2) continue;
        const dead = applyDamage(a, f.owner, 10, 0, now); this.emit({ e: "hit", by: f.owner.id, v: a.id, dmg: 10, head: false, kill: dead }); if (dead) this.onKill(f.owner, a, "molotov", false); } }
  }
  private seeThroughSmoke(a: THREE.Vector3, b: THREE.Vector3) { const d = b.clone().sub(a), len = d.length(); d.divideScalar(len); return !this.smokes.some(s => { const oc = s.pos.clone().sub(a), t = oc.dot(d); return t > 0 && t < len + 2 && oc.lengthSq() - t * t < 2.8 * 2.8; }); }

  // ── the fixed-step tick ──
  step(dt: number, now: number) {
    if (this.ended && this.match.phase === "finished") return;
    if (this.mode === "bomb") this.match.tick(now, this.actors);
    else {
      this.match.phaseEnds = this.dmEnds;
      if (now >= this.dmEnds && !this.ended) this.finishDm(this.dmScore.attack >= this.dmScore.defend ? "attack" : "defend");
      for (const s of this.seats) if (!s.actor.alive && s.respawnAt && now >= s.respawnAt) { s.respawnAt = 0; this.spawn(s.actor, false); }
    }
    const phase = this.match.phase, frozen = phase === "freeze";
    for (const s of this.seats) {
      if (!s.human || !s.actor.alive) continue;
      const a = s.actor;
      if (s.input && now - s.input.at > 400) a.body.vel.set(0, 0, 0); // stale input: stand still
      while (s.pendingShots.length && !frozen && a.weapon.canFire(now)) { const sh = s.pendingShots.shift()!; this.shoot(a, now, sh.yaw, sh.pitch, sh.vt); }
      if (s.pendingShots.length && (frozen || a.weapon.reloading || (a.weapon.spec.slot !== "melee" && a.weapon.ammo <= 0))) s.pendingShots.length = 0;
      if (this.droppedBomb && a.team === "attack" && a.body.pos.distanceTo(this.droppedBomb.clone().setY(a.body.pos.y)) < 1.1) { a.hasBomb = true; this.droppedBomb = undefined; }
      this.footsteps(a, now);
    }
    this.noises = this.noises.filter(n => now - n.at < 600);
    const world: BotWorld = { map: this.data, nav: this.nav, actors: this.actors, match: this.match, now, boxes: this.boxes, noises: this.noises,
      bombPos: this.match.bomb ? new THREE.Vector3(this.match.bomb.x, 0, this.match.bomb.z) : undefined, droppedBomb: this.droppedBomb };
    for (const b of this.brains) {
      const a = b.actor; if (!a.alive) continue;
      if (b.target && !this.seeThroughSmoke(eyeOf(a), eyeOf(b.target))) { b.target = undefined; b.state = "hunt"; }
      const input = think(b, world, dt);
      if (frozen) input.moveX = input.moveZ = 0;
      const v = new THREE.Vector3(input.moveX, 0, -input.moveZ); if (v.lengthSq() > 1) v.normalize(); v.applyAxisAngle(new THREE.Vector3(0, 1, 0), a.yaw);
      a.body.update(dt, v, input, a.weapon.spec.maxSpeed, now);
      if (b.trigger && !frozen && (a.weapon.spec.automatic || a.weapon.sinceShot(now) > a.weapon.spec.fireMs + 40)) this.shoot(a, now, a.yaw, a.pitch);
      if (b.wantsReload && !b.target) { a.weapon.reload(() => undefined); b.wantsReload = false; }
      if (a.team === "attack" && this.droppedBomb && a.body.pos.distanceTo(this.droppedBomb.clone().setY(a.body.pos.y)) < 1.1) { a.hasBomb = true; this.droppedBomb = undefined; world.droppedBomb = undefined; }
      if (!b.target && b.lastKnown && Math.random() < dt * .08) { const k = NADES.find(n => a.nades[n]); if (k) { a.pitch = .25; this.throwNade(a, k, now); } }
      this.footsteps(a, now);
    }
    this.updateNades(dt, now);
    this.record(now);
  }
  private stepAt = new Map<number, number>();
  private footsteps(a: Actor, now: number) {
    if (!a.body.grounded || a.body.speed2d() < 3.2 || a.body.crouch > .5) return;
    if (now - (this.stepAt.get(a.id) ?? 0) < 330) return; this.stepAt.set(a.id, now);
    this.noises.push({ pos: a.body.pos.clone(), at: now, team: a.team });
  }

  // ── snapshots ──
  snapshot(forId: number, now: number, events: NetEvent[]): Snapshot {
    const m = this.match, me = this.seatFor(forId)?.actor;
    const a: PackedActor[] = this.actors.map(x => [x.id, r2(x.body.pos.x), r2(x.body.pos.y), r2(x.body.pos.z), r2(x.yaw), r2(x.pitch), r2(x.body.crouch), x.alive ? 1 : 0, Math.ceil(x.health), Math.ceil(x.armor), x.helmet ? 1 : 0, x.weapon.spec.id, x.money, x.kills, x.deaths, x.assists, x.hasBomb ? 1 : 0, x.team === "attack" ? 0 : 1]);
    const job = m.planting ? { id: m.planting.by.id, kind: "plant" as const, left: Math.max(0, (m.planting.endsAt - now) / 1000), total: RULES.plantTime } : m.defusing ? { id: m.defusing.by.id, kind: "defuse" as const, left: Math.max(0, (m.defusing.endsAt - now) / 1000), total: m.defusing.by.kit ? RULES.defuseKit : RULES.defuse } : undefined;
    return {
      t: "snap", st: Math.round(now * 10) / 10, ack: this.seatFor(forId)?.seq ?? 0, pg: this.seats.filter(s => s.human).map(s => [s.actor.id, Math.round(s.ping)] as [number, number]), ph: m.phase, left: r2(m.timeLeft(now)), buyLeft: this.mode === "dm" ? 999 : r2(Math.max(0, (m.roundStarted + RULES.buyWindow * 1000 - now) / 1000)), rnd: m.round,
      sc: this.mode === "dm" ? { ...this.dmScore } : { ...m.score },
      ...(m.bomb ? { bomb: { p: [r2(m.bomb.x), r2(m.bomb.y), r2(m.bomb.z)] as [number, number, number], site: m.bomb.site, left: r2((m.bomb.explodesAt - now) / 1000) } } : {}),
      ...(this.droppedBomb ? { dropped: [r2(this.droppedBomb.x), r2(this.droppedBomb.y), r2(this.droppedBomb.z)] as [number, number, number] } : {}),
      ...(job ? { job } : {}), a,
      ...(me ? { me: { primary: me.primary, secondary: me.secondary, nades: { ...me.nades } as Record<string, number>, kit: me.kit, ammo: me.weapon.ammo, reserve: me.weapon.reserve, flash: Math.max(0, r2((me.flashedUntil - now) / 1000)) } } : {}),
      ev: events,
    };
  }
}
