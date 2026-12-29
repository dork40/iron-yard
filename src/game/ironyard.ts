// Iron Yard: CS-style 5v5 bomb defusal against bots, in the browser.
// Exports the three hooks main.ts uses: arenaView() (markup), mountArena(), unmountArena().
import * as THREE from "three";
import "./arena.css";
import { aimDir, applyDamage, canSee, eyeOf, makeActor, modeRules, traceShot, type Actor } from "./combat";
import { botBuy, makeBrain, orderBot, planRound, think, type BotOrder, type BotSkill, type Brain, type BotWorld } from "./bots";
import { arenaMapIds, footprints, maps, type ArenaMapId, type Box, type PropId, type Rect } from "./map-data";
import { Match, RULES, type MatchEvent, type MatchLength } from "./match";
import { clock } from "./clock";
import { NavGrid, rayBoxes } from "./nav";
import { Pad } from "./pad";
import { FpsPlayer, type MovementInput } from "./player";
import { Characters, Effects, ViewModel } from "./render3d";
import { loadSettings, saveSettings, graphicsPresets, type FpsSettings } from "./settings";
import * as sfx from "./sfx";
import { buyMenu, gear, inaccuracy, isWeapon, NADES, weapons, WeaponState, type Gear, type NadeKind, type Team, type WeaponId } from "./weapons";
import { buildWorld, preload, type World } from "./world";
import { NetIy, type OnlineStart } from "./net-iy";
import { createModes, modesMenuMarkup } from "./modes";
import { lineupsFor, type Lineup } from "./lineups";
import { rankBadge, rankFor } from "../services/rating"; // [modes] deathmatch / arms race / trainer / killcam / skins

type ArenaResult = { won: boolean; accuracy: number; eliminations: number };
type Options = { map: ArenaMapId; side: Team; skill: BotSkill; teamSize: 1 | 2 | 3 | 5; length: MatchLength; allies: "bots" | "none" };
const OPT_KEY = "iron-yard-options-v2";
const NADE_G = 9; // grenade gravity, m/s² (CS uses 0.4 x player gravity) — keep in sync with lineups.ts + server
const loadOptions = (): Options => { try { return { map: "sandstone", side: "attack", skill: "standard", teamSize: 5, length: "short", allies: "bots", ...JSON.parse(localStorage.getItem(OPT_KEY) ?? "{}") }; } catch { return { map: "sandstone", side: "attack", skill: "standard", teamSize: 5, length: "short", allies: "bots" }; } };
const NAMES = ["Rook", "Vance", "Mako", "Dune", "Hex", "Kilo", "Brick", "Nova", "Ash", "Juno", "Rhett", "Cole", "Wren", "Sable", "Ike", "Dax"];
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[c]!);
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const icon = (id: string) => ({ attack: "◆", defend: "■" } as Record<string, string>)[id] ?? "";

// ── markup ───────────────────────────────────────────────────────────────────────────────────
export function arenaView() {
  const o = loadOptions();
  const opt = (name: string, values: [string, string][], cur: string) => `<div class="iy-opt" data-opt="${name}">${values.map(([v, l]) => `<button class="iy-chip${v === cur ? " on" : ""}" data-v="${v}">${l}</button>`).join("")}</div>`;
  return `<section class="iy" id="iy" data-screen="menu">
  <div class="iy-canvas" id="iy-canvas"></div>
  <div class="iy-menu" id="iy-menu">
    <div class="iy-menu-card">
      <div class="iy-brand"><span class="iy-mark">IY</span><div><h1>IRON YARD</h1><p>5v5 bomb defusal · tactical FPS</p></div></div>
      ${modesMenuMarkup()}
      <label class="iy-label iy-map-label">MAP</label>
      <div class="iy-maps">${arenaMapIds.filter(id => id !== "aim-range" && id !== "aim-yard" && id !== "hop-yard").map(id => `<button class="iy-map${id === o.map ? " on" : ""}" data-map="${id}"><b>${maps[id].name}</b><span>${maps[id].description}</span></button>`).join("")}</div>
      <div class="iy-grid">
        <div><label class="iy-label">YOUR SIDE</label>${opt("side", [["attack", "Attackers"], ["defend", "Defenders"]], o.side)}</div>
        <div><label class="iy-label">TEAM SIZE</label>${opt("teamSize", [["1", "1v1"], ["2", "2v2"], ["3", "3v3"], ["5", "5v5"]], String(o.teamSize))}</div>
        <div><label class="iy-label">BOTS</label>${opt("skill", [["rookie", "Rookie"], ["standard", "Standard"], ["veteran", "Veteran"], ["elite", "Elite"]], o.skill)}</div>
        <div><label class="iy-label">TEAMMATES</label>${opt("allies", [["bots", "Fill with bots"], ["none", "Solo vs team"]], o.allies)}</div>
        <div><label class="iy-label">MATCH</label>${opt("length", [["short", "Short · first to 7"], ["full", "Full · first to 13"]], o.length)}</div>
      </div>
      <div class="iy-actions"><button class="iy-btn primary" id="iy-play">PLAY</button><button class="iy-btn" id="iy-settings-open">SETTINGS</button><button class="iy-btn ghost" id="arena-return">BACK TO SITE</button></div>
      <p class="iy-controls" id="iy-controls-hint"></p>
    </div>
  </div>
  <div class="iy-hud" id="iy-hud" hidden>
    <div class="iy-top"><div class="iy-score"><span class="t-attack" id="iy-s-a">0</span><div class="iy-clock"><b id="iy-time">1:55</b><small id="iy-phase">FREEZE</small></div><span class="t-defend" id="iy-s-d">0</span></div>
      <div class="iy-alive" id="iy-alive"></div></div>
    <canvas class="iy-radar" id="iy-radar" width="220" height="220"></canvas>
    <div class="iy-feed" id="iy-feed"></div>
    <div class="iy-cross" id="iy-cross"><i></i><i></i><i></i><i></i><b></b></div>
    <div class="iy-hit" id="iy-hit"><i></i><i></i><i></i><i></i></div>
    <div class="iy-dmg" id="iy-dmg"></div>
    <div class="iy-nums" id="iy-nums"></div>
    <div class="iy-center" id="iy-center"></div>
    <div class="iy-radio" id="iy-radio" hidden><b>TEAM ORDERS</b><ol id="iy-radio-list"></ol><small id="iy-radio-hint"></small></div>
    <div class="iy-order" id="iy-order" hidden></div>
    <div class="iy-progress" id="iy-progress" hidden><span id="iy-progress-label">PLANTING</span><div><i id="iy-progress-bar"></i></div></div>
    <div class="iy-bottom-l"><div class="iy-hp"><small>HEALTH</small><b id="iy-hp">100</b></div><div class="iy-ar"><small>ARMOR</small><b id="iy-ar">0</b><span id="iy-helm"></span></div><div class="iy-money" id="iy-money">$800</div></div>
    <div class="iy-bottom-r"><div class="iy-gun" id="iy-gun">K-12 WARDEN</div><div class="iy-ammo"><b id="iy-ammo">12</b><span id="iy-reserve">/ 24</span></div><div class="iy-slots" id="iy-slots"></div></div>
    <div class="iy-bomb" id="iy-bomb" hidden>◉ BOMB</div>
    <div class="iy-scope" id="iy-scope" hidden></div>
    <div class="iy-wait" id="iy-wait" hidden>WAITING FOR THE CONNECTION</div>
    <div class="iy-flash" id="iy-flash"></div>
    <div class="iy-spec" id="iy-spec" hidden></div>
    <div class="iy-takeover" id="iy-takeover" hidden></div>
    <div class="iy-lineup" id="iy-lineup" hidden></div>
    <button class="iy-touch-pause" id="iy-touch-pause" aria-label="Menu">❚❚</button>
    <button class="iy-touch-buy" id="iy-touch-buy">BUY</button>
    <button class="iy-touch-takeover" id="iy-touch-takeover" hidden>TAKE CONTROL</button>
    <button class="iy-touch-orders" id="iy-touch-orders">ORDERS</button>
  </div>
  <div class="iy-touch" id="iy-touch" hidden>
    <div class="iy-stick-area" id="iy-stick-area"><div class="iy-stick-base" id="iy-stick-base"><div class="iy-stick" id="iy-stick"></div></div></div>
    <div class="iy-look-area" id="iy-look-area"></div>
    <div class="iy-tbtns">
      <button data-t="fire" class="big">FIRE</button><button data-t="ads">AIM</button><button data-t="jump">JUMP</button>
      <button data-t="crouch">CROUCH</button><button data-t="reload">RELOAD</button><button data-t="use">USE</button><button data-t="swap">SWAP</button><button data-t="nade">NADE</button>
    </div>
  </div>
  <div class="iy-panel iy-buy" id="iy-buy" hidden></div>
  <div class="iy-panel iy-board" id="iy-board" hidden></div>
  <div class="iy-panel iy-pause" id="iy-pause" hidden>
    <div class="iy-menu-card small"><h2>PAUSED</h2>
      <div class="iy-actions col"><button class="iy-btn primary" id="iy-resume">RESUME</button><button class="iy-btn" id="iy-settings-open2">SETTINGS</button><button class="iy-btn" id="iy-lineups-toggle">LINEUPS: OFF</button><button class="iy-btn ghost" id="iy-quit">LEAVE MATCH</button></div></div>
  </div>
  <div class="iy-panel iy-settings" id="iy-settings" hidden></div>
  <div class="iy-banner" id="iy-banner" hidden></div>
</section>`;
}

let stop: (() => void) | undefined;
export function unmountArena() { stop?.(); stop = undefined; }

// ── the game ─────────────────────────────────────────────────────────────────────────────────
export function mountArena(onComplete: (result: ArenaResult) => void) {
  stop?.();
  const found = document.querySelector<HTMLElement>("#iy"); if (!found) return;
  const root: HTMLElement = found;
  const $ = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>("#" + id)!;
  const settings: FpsSettings = loadSettings();
  let renderer: THREE.WebGLRenderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: settings.graphics.quality !== "low", powerPreference: "high-performance" }); }
  catch { // blocked graphics driver, hardware acceleration switched off: nothing in this menu would work
    root.querySelectorAll(".iy-menu-card > :not(.iy-brand, .iy-actions), .iy-actions > :not(#arena-return)").forEach(el => el.remove());
    root.querySelector(".iy-brand")!.insertAdjacentHTML("afterend", `<p class="iy-no-3d" role="alert">Iron Yard needs 3D graphics (WebGL), and your browser could not start them. Check that hardware acceleration is switched on in the browser's settings and restart it, or try another browser.</p>`);
    return;
  }
  document.body.dataset.iyActive = "true";
  // touch UI only for real touch-first devices: a Steam Deck (touchscreen + trackpads) or a touch laptop reports
  // "ontouchstart" but its primary pointer is fine, and showing thumbsticks there broke pointer lock and covered the HUD
  const touchDevice = matchMedia("(pointer: coarse)").matches || ("ontouchstart" in window && !matchMedia("(any-pointer: fine)").matches);
  let opts = loadOptions();
  const pad = new Pad();
  void preload(["pistol", "rifle_ak", "rifle_m4", "smg", "sniper", "soldier", "crate", "barrier", "container_blue"]);

  // renderer + scenes
  const host = $("iy-canvas");
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.autoClear = false;
  renderer.shadowMap.enabled = settings.graphics.shadows; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, settings.graphics.pixelRatio));
  host.replaceChildren(renderer.domElement);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(settings.fov, 16 / 9, .03, 600);
  camera.rotation.order = "YXZ"; scene.add(camera);
  const vm = new ViewModel(16 / 9), fx = new Effects(scene), chars = new Characters(scene);
  let world: World | undefined, nav: NavGrid | undefined, boxes: Box[] = [];
  const resize = () => { const w = root.clientWidth || innerWidth, h = root.clientHeight || innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); vm.camera.aspect = w / h; vm.camera.updateProjectionMatrix(); };
  const ro = new ResizeObserver(resize); ro.observe(root); resize();

  // match state
  let actors: Actor[] = [], brains: Brain[] = [], me!: Actor, player!: FpsPlayer, match!: Match;
  let playing = false, paused = false, ended = false, lost = false, specTarget = 0, lastFrame = performance.now(), raf = 0;
  let shots = 0, hits = 0, kills = 0, punch = new THREE.Vector2(), adsHeld = false, scopeLevel = 0, fireHeld = false, firedThisPress = false;
  let bombObj: THREE.Group | undefined, droppedBomb: THREE.Vector3 | undefined, lastBeep = 0, roundNoises: BotWorld["noises"] = [];
  const nades: { kind: NadeKind; pos: THREE.Vector3; vel: THREE.Vector3; at: number; owner: Actor; mesh: THREE.Mesh }[] = [];
  const smokes: { pos: THREE.Vector3; until: number; group: THREE.Group }[] = [];
  const fires: { pos: THREE.Vector3; until: number; owner: Actor; group: THREE.Group; light: THREE.PointLight; nextTick: number }[] = [];
  const stepAt = new Map<number, number>();
  // scoreboard extras: headshot kills, damage dealt (ADR), round MVPs
  type PStat = { hs: number; dmg: number; mvp: number; k0: number };
  const pstats = new Map<number, PStat>(); const pstat = (a: Actor) => { let s = pstats.get(a.id); if (!s) pstats.set(a.id, s = { hs: 0, dmg: 0, mvp: 0, k0: a.kills }); return s; };
  let planter: Actor | undefined, defuser: Actor | undefined, rankedResult: { from: number; to: number } | undefined;
  const dealtDmg = (by: Actor, victim: Actor, hpBefore: number) => { if (by.team !== victim.team || modeRules.ffa) pstat(creditFor(by)).dmg += Math.max(0, hpBefore - Math.max(0, victim.health)); };
  const keys = new Set<string>();
  // [modes] game modes, killcam, skins inventory, pad menu navigation (modes.ts)
  const modes = createModes({ root, scene, camera, chars, vm, pad, touch: touchDevice,
    actors: () => actors, brains: () => brains, me: () => me, player: () => player, world: () => world!, nav: () => nav!, match: () => match, getBoxes: () => boxes,
    playing: () => playing && !ended, skill: () => opts.skill, equip, center, kill: (k, v, w, h) => onKill(k, v, w, h),
    end: () => { ended = true; playing = false; document.exitPointerLock?.(); }, quit: () => quit(), restart: () => startMatch(), lockPointer: () => lockPointer() });

  // ── setup a match ──
  const startMatch = (online?: OnlineStart) => {
    clearHud();
    opts = online ? { ...loadOptions(), map: online.map as ArenaMapId } : loadOptions();
    opts = modes.adjustOptions(opts, Boolean(online)); // [modes]
    world?.dispose(); fx.clear();
    actors.forEach(a => chars.remove(a.id));
    world = buildWorld(scene, opts.map, settings.graphics.quality); boxes = world.boxes;
    vm.setLighting(world.data.atmosphere.ambient, world.data.atmosphere.night ? 1.1 : 1.6);
    renderer.toneMappingExposure = world.data.atmosphere.exposure;
    const b = world.bounds; nav = new NavGrid(b.minX, b.minZ, b.maxX, b.maxZ, boxes); buildLineups();
    actors = []; brains = [];
    const getBoxes = () => boxes;
    if (online) { for (const r of online.roster) actors.push(makeActor(r.id, r.name, r.team, r.bot, getBoxes)); me = actors.find(a => a.id === online.you) ?? actors[0]; } else { // online: the server runs bots + rules
    me = makeActor(0, "You", opts.side, false, getBoxes); actors.push(me); }
    player = new FpsPlayer(camera, getBoxes); player.body = me.body;
    let id = 1; const names = [...NAMES].sort(() => Math.random() - .5);
    for (const team of (online || modes.populate() ? [] : ["attack", "defend"]) as Team[]) { // [modes] custom rosters
      const n = team === opts.side ? (opts.allies === "none" ? 0 : opts.teamSize - 1) : opts.teamSize; // allies "none" = no bot teammates
      for (let i = 0; i < n; i++) { const a = makeActor(id++, names[id % names.length], team, true, getBoxes); actors.push(a); brains.push(makeBrain(a, opts.skill, 1000 + id * 7919)); }
    }
    origMe = undefined; parkedBrain = undefined; takenRound = -1; pstats.clear(); planter = defuser = undefined; rankedResult = undefined;
    match = new Match(opts.length, onMatchEvent);
    shots = hits = kills = 0; ended = false;
    match.startRound(clock.now(), actors); spawnAll(); if (!online) modes.afterStart(clock.now()); // [modes]
    show("hud"); playing = true; paused = false; if (lost) setPaused(true); else lockPointer();
  };
  const spawnAll = () => {
    const d = world!.data; let ai = 0, di = 0;
    for (const a of actors) {
      const list = a.team === "attack" ? d.playerSpawns : d.botSpawns, s = list[(a.team === "attack" ? ai++ : di++) % list.length];
      const jitter = a.team === "attack" ? ai : di;
      a.body.pos.set(s[0] + (jitter > list.length ? (jitter % 3 - 1) * 1.2 : 0), 0, s[2]); a.body.vel.set(0, 0, 0); a.body.grounded = true; a.body.crouch = 0;
      const target = a.team === "attack" ? d.botSpawns[0] : d.playerSpawns[0];
      a.yaw = Math.atan2(-(target[0] - s[0]), -(target[2] - s[2])); a.pitch = 0;
      a.slot = a.primary ? "primary" : "secondary"; equip(a, a.slot, true);
    }
    player.yaw = me.yaw; player.pitch = 0; punch.set(0, 0);
    brains.forEach(b => { b.aimYaw = b.actor.yaw; b.aimPitch = 0; });
    planRound(brains, world!.data, nav!); clearOrders();
    for (const b of brains) botBuy(b.actor, item => buy(b.actor, item, true), match.round);
    brains.forEach(b => equip(b.actor, b.actor.primary ? "primary" : "secondary", true));
    droppedBomb = undefined; bombObj?.removeFromParent(); bombObj = undefined; chars.reset();
    for (const s of smokes) scene.remove(s.group); smokes.length = 0;
    for (const f of fires) scene.remove(f.group); fires.length = 0;
    for (const n of nades) scene.remove(n.mesh); nades.length = 0;
    specTarget = 0;
  };

  // ── weapons & buying ──
  const saveAmmo = (a: Actor) => { a.ammo[a.weapon.spec.id] = [a.weapon.ammo, a.weapon.reserve]; };
  function equip(a: Actor, slot: Actor["slot"], fresh = false) {
    if (slot === "primary" && !a.primary) return;
    if (!fresh) saveAmmo(a);
    a.slot = slot;
    const id: WeaponId = slot === "primary" ? a.primary! : slot === "melee" ? "knife" : a.secondary;
    const saved = a.ammo[id];
    a.weapon.select(id, !saved, clock.now());
    if (saved) { a.weapon.ammo = saved[0]; a.weapon.reserve = saved[1]; }
    if (a === me) { void vm.equip(id, clock.now()); scopeLevel = 0; sfx.reloadSound("rack"); }
  }
  function buy(a: Actor, item: WeaponId | Gear, quiet = false): boolean {
    const deny = () => { if (!quiet) sfx.ui("deny"); return false; };
    if (net.active && a === me) net.buy(item);
    if (isWeapon(item)) {
      const spec = weapons[item];
      if (spec.team && spec.team !== a.team && !modes.freeBuy) return deny(); // [modes] deathmatch: every gun
      if (a.money < spec.price || (spec.slot === "primary" ? a.primary === item : a.secondary === item)) return deny();
      a.money -= spec.price; delete a.ammo[item];
      if (spec.slot === "primary") a.primary = item; else a.secondary = item;
      equip(a, spec.slot === "primary" ? "primary" : "secondary", true);
    } else {
      const g = gear[item]; if (g.team && g.team !== a.team) return deny();
      if (item === "kevlar") { if (a.armor >= 100 || a.money < 650) return deny(); a.money -= 650; a.armor = 100; }
      else if (item === "helmet") { const cost = a.armor >= 100 && !a.helmet ? 350 : 1000; if (a.helmet || a.money < cost) return deny(); a.money -= cost; a.armor = 100; a.helmet = true; }
      else if (item === "kit") { if (a.kit || a.money < 400) return deny(); a.money -= 400; a.kit = true; }
      else { const have = a.nades[item] ?? 0, total = Object.values(a.nades).reduce((x, y) => x + (y ?? 0), 0); if (have >= g.max || total >= 4 || a.money < g.price) return deny(); a.money -= g.price; a.nades[item] = have + 1; }
    }
    if (!quiet) sfx.ui("buy");
    return true;
  }

  // ── shooting ──
  const tmpO = new THREE.Vector3(), tmpD = new THREE.Vector3();
  function shoot(a: Actor, now: number, scoped: boolean): boolean {
    const w = a.weapon; if (!w.canFire(now)) return false;
    if (w.spec.slot !== "melee" && w.ammo <= 0) { if (w.reserve > 0) reload(a); return false; }
    const off = w.fired(now), spec = w.spec; // fixed spray pattern offset for this bullet [up, right]
    const speed01 = a.body.speed2d() / spec.maxSpeed, spread = inaccuracy(spec, speed01, a.body.crouch > .5, !a.body.grounded, scoped);
    const yaw = a === me ? player.yaw - off[1] + punch.y : a.yaw, pitch = a === me ? player.pitch + off[0] + punch.x : a.pitch;
    const origin = eyeOf(a, tmpO.clone());
    let anyHit = false, killed = false, head = false; const dealt = new Map<Actor, { dmg: number; head: boolean; at: THREE.Vector3 }>();
    for (let p = 0; p < (spec.pellets ?? 1); p++) {
      const r = Math.sqrt(Math.random()) * spread, th = Math.random() * Math.PI * 2;
      const dir = aimDir(yaw + Math.cos(th) * r, pitch + Math.sin(th) * r, tmpD.clone());
      if (smokes.some(s => smokeBlocks(origin, dir, s.pos))) { /* bullets go through smoke, vision doesn't */ }
      const res = traceShot(a, origin, dir, spec, actors, boxes, false);
      if (modes.onShot(a, origin, dir, res, now)) anyHit = true; // [modes] trainer targets + killcam tracers
      const muzzle = a === me ? origin.clone().add(new THREE.Vector3(.12, -.1, 0).applyEuler(new THREE.Euler(pitch, yaw, 0, "YXZ"))) : origin;
      if (spec.slot !== "melee" && (p === 0 || Math.random() < .3)) fx.tracer(muzzle, res.end, now);
      if (res.victim && net.active) fx.impact(res.end, undefined, now, true); // online: the server resolves damage
      else if (res.victim) {
        const hp0 = res.victim.health, dead = applyDamage(res.victim, a, res.damage, res.armorDamage, now); dealtDmg(a, res.victim, hp0);
        fx.impact(res.end, undefined, now, true); anyHit = true; head ||= res.group === "head";
        if (a === me) { const d = dealt.get(res.victim) ?? { dmg: 0, head: false, at: res.end.clone() }; d.dmg += res.damage; d.head ||= res.group === "head"; dealt.set(res.victim, d); }
        if (res.victim === me) onHurt(a, res.damage);
        if (dead) { killed = true; onKill(a, res.victim, spec.id, res.group === "head"); }
        else if (res.victim.isBot) { const vb = brains.find(b => b.actor === res.victim); if (vb && !vb.target) { vb.lastKnown = a.body.pos.clone(); vb.lastKnownAt = now; vb.state = "hunt"; } }
      } else if (spec.slot !== "melee") {
        const n = surfaceNormal(res.end, dir); fx.impact(res.end, n, now);
      }
    }
    if (net.active && a === me) net.shot(yaw, pitch);
    // sound + noise for bots to hear
    const where = a === me ? undefined : soundAt(a.body.pos);
    sfx.gunshot(spec.slot === "melee" ? "knife" : spec.id === "awp" || spec.id === "ssg" ? "sniper" : spec.id === "nova" ? "shotgun" : spec.id === "ranger50" ? "deagle" : spec.sound, where);
    roundNoises.push({ pos: a.body.pos.clone(), at: now, team: a.team });
    if (a === me) {
      shots++; if (anyHit) { hits++; hitMarker(head, killed); for (const [v, d] of dealt) damageNumber(v, d.dmg, d.head, !v.alive, d.at); }
      vm.fire(now, Math.min(1, spec.damage / 60)); pad.rumble(.25, .5, 60);
      if (spec.scope && !spec.automatic) { scopeLevel = 0; } // unscope after a bolt shot
    }
    if (w.ammo === 0 && w.reserve > 0 && spec.slot !== "melee") clock.after(250, () => reload(a));
    return true;
  }
  function reload(a: Actor) {
    if (net.active && a === me) net.reload();
    const r = a.weapon.reload(() => { if (a === me) sfx.reloadSound("in"); });
    if (r === "started" && a === me) { sfx.reloadSound("out"); scopeLevel = 0; }
  }
  const surfaceNormal = (p: THREE.Vector3, d: THREE.Vector3) => {
    if (p.y < .02) return new THREE.Vector3(0, 1, 0);
    for (const b of boxes) {
      if (p.x < b.minX - .02 || p.x > b.maxX + .02 || p.z < b.minZ - .02 || p.z > b.maxZ + .02 || p.y < b.minY - .02 || p.y > b.maxY + .02) continue;
      const ds = [[Math.abs(p.x - b.minX), -1, 0, 0], [Math.abs(p.x - b.maxX), 1, 0, 0], [Math.abs(p.z - b.minZ), 0, 0, -1], [Math.abs(p.z - b.maxZ), 0, 0, 1], [Math.abs(p.y - b.maxY), 0, 1, 0]] as const;
      const m = [...ds].sort((x, y) => x[0] - y[0])[0]; return new THREE.Vector3(m[1], m[2], m[3]);
    }
    return d.clone().negate();
  };
  const soundAt = (p: THREE.Vector3, occlusion = false) => {
    const eye = camera.position, dx = p.x - eye.x, dz = p.z - eye.z, dist = Math.hypot(dx, dz);
    const yaw = camera.rotation.y, rx = dx * Math.cos(yaw) - dz * Math.sin(yaw), rz = -dx * Math.sin(yaw) - dz * Math.cos(yaw); // listener space: right, ahead
    const occluded = occlusion && dist > 2 && !canSee(eye, new THREE.Vector3(p.x, p.y + 1.2, p.z), boxes);
    return { dist, pan: dist > .1 ? rx / dist : 0, rx, rz, occluded };
  };
  // what each actor is standing on, for footstep sounds
  const PROP_SURFACE: Partial<Record<PropId, sfx.Surface>> = { container_blue: "metal", container_red: "metal", container_green: "metal", container_orange: "metal", car_sedan: "metal", car_wreck: "metal", forklift: "metal", barrel_red: "metal", barrel_blue: "metal", barrier: "concrete",
    crate: "wood", crate_small: "wood", crate_stack: "wood", pallets: "wood", barrel_wood: "wood", wood_door_open: "wood", sandbags: "dirt" };
  function surfaceUnder(a: Actor): sfx.Surface {
    const d = world!.data, p = a.body.pos, y = p.y;
    if (y > .05) {
      for (const b of d.blocks ?? []) if (Math.abs((b.y ?? 0) + b.h - y) < .08 && p.x >= b.x0 && p.x <= b.x1 && p.z >= b.z0 && p.z <= b.z1) return b.m === "wood" ? "wood" : b.m === "metal" ? "metal" : b.m === "sand" ? "dirt" : "concrete";
      for (const o of d.props) { const [hx, hy, hz] = footprints[o.p], sw = (o.r ?? 0) % 2 === 1, ex = sw ? hz : hx, ez = sw ? hx : hz; if (Math.abs((o.y ?? 0) + hy * 2 - y) < .1 && Math.abs(p.x - o.x) <= ex + .2 && Math.abs(p.z - o.z) <= ez + .2) return PROP_SURFACE[o.p] ?? "concrete"; }
    }
    return d.ground === "sand" ? "dirt" : "concrete";
  }

  // ── kills, feed, hit feedback ──
  const feed = $("iy-feed");
  function onKill(killer: Actor, victim: Actor, weapon: WeaponId, head: boolean, via?: "he" | "molotov") {
    if (killer !== victim) { creditFor(killer).kills++; if (head) pstat(creditFor(killer)).hs++; } if (killer.team !== victim.team) killer.money = Math.min(RULES.maxMoney, killer.money + (via ? 300 : weapons[weapon].killReward));
    for (const [aid, dmg] of victim.damageThisRound) if (aid !== killer.id && dmg >= 40) { const as = actors.find(x => x.id === aid); if (as) as.assists++; }
    if (killer === me) kills++;
    if (victim.hasBomb) { victim.hasBomb = false; droppedBomb = victim.body.pos.clone(); placeBombModel(droppedBomb, false); }
    if (match.planting?.by === victim) match.cancelPlant(victim);
    if (match.defusing?.by === victim) match.cancelDefuse(victim);
    let assister: Actor | undefined, top = 39; for (const [aid, dmg] of victim.damageThisRound) if (aid !== killer.id && dmg > top) { const as = actors.find(x => x.id === aid); if (as && as.team !== victim.team) { assister = as; top = dmg; } }
    feedRow(killer, victim, via ?? weapon, head, assister);
    if (victim === me) { specTarget = 0; scopeLevel = 0; center(`KILLED BY ${killer.name.toUpperCase()} · ${weapons[weapon].name}${head ? " · HEADSHOT" : ""}`, 3000); }
    modes.onKill(killer, victim, weapon, head, clock.now()); // [modes]
  }
  // CS-style feed row: killer [+ assister]  weapon glyph  [headshot]  victim. Rows you're in get the red edge.
  const WEAPON_TAG: Partial<Record<WeaponId, string>> = { knife: "KNIFE", p18: "P-18", k12: "K-12", ranger50: ".50", mx10: "MX-10", mp9: "MP-9", nova: "NOVA", ak: "B-47", m4: "Y-4", ssg: "SSG", awp: ".338" };
  const HS_SVG = `<svg class="iy-hs" viewBox="0 0 16 16" aria-label="headshot"><path d="M8 1.5c-3 0-5 2.1-5 4.9 0 1.6.7 2.8 1.6 3.6v2.3c0 .5.4.9.9.9h1v-1.6h1v1.6h1v-1.6h1v1.6h1c.5 0 .9-.4.9-.9V10c.9-.8 1.6-2 1.6-3.6 0-2.8-2-4.9-5-4.9zM5.9 8.9a1.3 1.3 0 1 1 0-2.6 1.3 1.3 0 0 1 0 2.6zm4.2 0a1.3 1.3 0 1 1 0-2.6 1.3 1.3 0 0 1 0 2.6z"/></svg>`;
  function feedRow(killer: Actor, victim: Actor, weapon: WeaponId | "he" | "molotov" | "bomb", head: boolean, assister?: Actor) {
    const row = document.createElement("div"); row.className = `iy-kill${killer === me || victim === me || assister === me ? " me" : ""}${killer === me ? " mine" : ""}`;
    const tag = weapon === "he" ? "FRAG" : weapon === "molotov" ? "FIRE" : weapon === "bomb" ? "C4" : WEAPON_TAG[weapon] ?? weapons[weapon].name;
    const self = killer === victim;
    row.innerHTML = `${self ? "" : `<span class="t-${killer.team}">${esc(killer.name)}</span>${assister ? `<small>+</small><span class="t-${assister.team} as">${esc(assister.name)}</span>` : ""}`}<em class="iy-wtag">${esc(tag)}</em>${head ? HS_SVG : ""}<span class="t-${victim.team}">${esc(victim.name)}</span>`;
    feed.prepend(row); clock.after(7000, () => row.remove()); while (feed.children.length > 6) feed.lastChild?.remove();
  }
  const hitEl = $("iy-hit");
  function hitMarker(head: boolean, kill: boolean, dmg?: number, victim?: Actor) {
    hitEl.dataset.kind = kill ? "kill" : head ? "head" : "body"; hitEl.classList.remove("on"); void hitEl.offsetWidth; hitEl.classList.add("on");
    sfx.hitmarker(head, kill);
    if (dmg !== undefined && victim) damageNumber(victim, dmg, head, kill); // online: the server's confirmed damage
  }
  // floating damage numbers above whoever you hit; hits on the same target within 0.5 s stack into one number
  const numsEl = $("iy-nums"), nums: { el: HTMLElement; pos: THREE.Vector3; born: number; victim: Actor; dmg: number; x: number }[] = [], projV = new THREE.Vector3();
  function damageNumber(victim: Actor, dmg: number, head: boolean, kill: boolean, at?: THREE.Vector3) {
    if (dmg <= 0) return; const now = clock.now();
    const last = nums.find(n => n.victim === victim && now - n.born < 500);
    const n = last ?? { el: document.createElement("b"), pos: (at ?? eyeOf(victim)).clone().setY(victim.body.pos.y + victim.body.eye + .35), born: now, victim, dmg: 0, x: (Math.random() - .5) * 26 };
    n.dmg += Math.round(dmg); n.born = now; n.el.textContent = String(n.dmg); n.el.className = `${head ? "head" : ""}${kill ? " kill" : ""}`;
    if (!last) { numsEl.append(n.el); nums.push(n); }
    if (import.meta.env.DEV) numLog.push({ v: victim.id, total: n.dmg, head, kill });
  }
  function updateNums(now: number) {
    for (let i = nums.length - 1; i >= 0; i--) {
      const n = nums[i], t = (now - n.born) / numMs;
      if (t >= 1) { n.el.remove(); nums.splice(i, 1); continue; }
      projV.copy(n.pos); projV.y += t * .5; projV.project(camera);
      if (projV.z > 1) { n.el.style.opacity = "0"; continue; }
      const x = (projV.x * .5 + .5) * root.clientWidth + n.x, y = (-projV.y * .5 + .5) * root.clientHeight;
      n.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%) scale(${(t < .12 ? 1.35 - t * 3 : 1).toFixed(2)})`;
      n.el.style.opacity = String(t < .6 ? 1 : 1 - (t - .6) / .4);
    }
  }
  const dmgEl = $("iy-dmg");
  function onHurt(from: Actor, amount: number) {
    sfx.hurt(); pad.rumble(.6, .3, 120);
    const ang = Math.atan2(from.body.pos.x - me.body.pos.x, from.body.pos.z - me.body.pos.z) + player.yaw;
    const arrow = document.createElement("i"); arrow.style.transform = `rotate(${-ang * 180 / Math.PI + 180}deg)`; arrow.style.opacity = String(Math.min(1, .4 + amount / 60));
    dmgEl.append(arrow); clock.after(900, () => arrow.remove());
    punch.x += .02; // aim punch when you get shot (tagging)
  }
  let centerUntil = 0;
  function center(text: string, ms = 2200) { const c = $("iy-center"); c.textContent = text; c.classList.add("on"); const until = centerUntil = clock.now() + ms; clock.after(ms, () => { if (until === centerUntil) c.classList.remove("on"); }); }
  /** nothing of the last match stays on the screen */
  function clearHud() { clock.reset(); feed.replaceChildren(); dmgEl.replaceChildren(); $("iy-center").classList.remove("on"); $("iy-banner").hidden = true; flashEl.style.transition = "none"; flashEl.style.opacity = "0"; }

  // ── round events ──
  function onMatchEvent(e: MatchEvent) {
    const now = clock.now();
    if (e.type === "phase" && e.phase === "freeze") { releaseTakeover(); planter = defuser = undefined; for (const a of actors) pstat(a).k0 = a.kills; spawnAll(); center(`ROUND ${match.round} · ${touchDevice ? "TAP BUY" : ps0()} TO BUY`, 2600); sfx.ui("round"); }
    if (e.type === "phase" && e.phase === "live") { closePanel("iy-buy"); center(me.team === "attack" ? (me.hasBomb ? "YOU HAVE THE BOMB — PLANT IT ON A OR B" : "GO! TAKE A SITE") : "GO! DEFEND THE SITES", 2400); }
    if (e.type === "planted") { placeBombModel(new THREE.Vector3(match.bomb!.x, match.bomb!.y, match.bomb!.z), true); center(`BOMB PLANTED AT ${e.site}`, 3000); sfx.beep(undefined, true); }
    if (e.type === "defused") { center("BOMB DEFUSED", 3000); defuser = origMe && e.by === me ? origMe : e.by; }
    if (e.type === "planted") planter = origMe && e.by === me ? origMe : e.by;
    if (e.type === "exploded" && match.bomb) {
      sfx.explosion(soundAt(new THREE.Vector3(match.bomb.x, 0, match.bomb.z)));
      for (const a of actors) { const d = a.body.pos.distanceTo(new THREE.Vector3(match.bomb.x, a.body.pos.y, match.bomb.z)); if (a.alive && d < 18) { const dmg = Math.round(500 * Math.exp(-d / 4.5)); if (applyDamage(a, a, dmg, 0, now) && a === me) center("CAUGHT IN THE BLAST", 3000); } }
      flash(1.4, now);
    }
    if (e.type === "round-end") {
      { // round MVP (CS rules, simplified): the defuser / the planter on a bomb win, else the winner with the most kills this round
        const mates = actors.filter(a => a.team === e.winner || (origMe && a === origMe && me.team === e.winner));
        const mvp = e.reason === "defuse" && defuser ? defuser : e.reason === "bomb" && planter ? planter : [...mates].sort((x, y) => (y.kills - pstat(y).k0) - (x.kills - pstat(x).k0))[0];
        if (mvp && (e.reason === "defuse" || e.reason === "bomb" || mvp.kills - pstat(mvp).k0 > 0)) { pstat(mvp).mvp++; if (mvp === me || mvp === origMe) clock.after(1200, () => center("★ ROUND MVP", 1800)); }
      }
      const youWon = e.winner === me.team, why = { elimination: "ENEMIES ELIMINATED", bomb: "THE BOMB EXPLODED", defuse: "THE BOMB WAS DEFUSED", time: "TIME RAN OUT" }[e.reason];
      banner(`${e.winner === "attack" ? "ATTACKERS" : "DEFENDERS"} WIN`, why, youWon); sfx.ui("round"); modes.onRoundEnd(); // [modes] replay button
    }
    if (e.type === "swap") center("HALF TIME — SWITCHING SIDES", 4000);
    if (e.type === "match-over") {
      releaseTakeover(); ended = true; const won = e.winner === me.team;
      const note = modes.onMatchOver(won); // [modes] stats event + crates
      onComplete({ won, accuracy: shots ? hits / shots : 0, eliminations: kills }); // counts even if the player leaves before the board
      clock.after(2500, () => { showBoard(true, won); if (note) $("iy-board").querySelector(".iy-board-card > p")?.insertAdjacentHTML("afterend", note); });
    }
  }
  function ps0() { return pad.state.connected ? "PRESS VIEW" : "PRESS B"; }
  function banner(title: string, sub: string, good: boolean) {
    const b = $("iy-banner"); b.innerHTML = `<b>${title}</b><span>${sub}</span>`; b.dataset.good = String(good); b.hidden = false;
    clock.after(RULES.roundEnd * 1000 - 600, () => { b.hidden = true; });
  }

  // ── bomb ──
  function placeBombModel(p: THREE.Vector3, planted: boolean) {
    bombObj?.removeFromParent();
    const g = new THREE.Group(); g.position.copy(p);
    const body = new THREE.Mesh(new THREE.BoxGeometry(.36, .12, .22), new THREE.MeshStandardMaterial({ color: "#5a5040", roughness: .8 }));
    body.position.y = .06; body.castShadow = true;
    const led = new THREE.Mesh(new THREE.SphereGeometry(.018), new THREE.MeshBasicMaterial({ color: planted ? "#ff2a1a" : "#552222" }));
    led.position.set(.1, .13, 0); led.name = "led"; g.add(body, led);
    void import("./world").then(({ instance }) => instance("bomb").then(({ scene: m }) => { g.remove(body); m.traverse(o => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true; }); g.add(m); }).catch(() => undefined));
    scene.add(g); bombObj = g;
  }

  // ── grenades ──
  function throwNade(a: Actor, kind: NadeKind, now: number) {
    if (!(a.nades[kind] ?? 0)) return; a.nades[kind]!--;
    if (net.active && a === me) net.nade(kind, a.yaw, a.pitch);
    const dir = aimDir(a.yaw, a.pitch + .12), pos = eyeOf(a).addScaledVector(dir, .5);
    const color = kind === "he" ? "#4b5a33" : kind === "flash" ? "#9aa3a8" : kind === "molotov" ? "#7a5a2a" : "#566b4a";
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(.04, .04, .1, 10), new THREE.MeshStandardMaterial({ color, roughness: .5, metalness: .4 }));
    mesh.position.copy(pos); scene.add(mesh);
    if (kind !== "molotov") void import("./world").then(({ instance }) => instance(`grenade_${kind}_world`).then(({ scene: m }) => { (mesh.material as THREE.Material).visible = false; m.position.y = -.04; mesh.add(m); }).catch(() => undefined));
    nades.push({ kind, pos, vel: dir.multiplyScalar(17).add(a.body.vel.clone().multiplyScalar(.8)), at: now + (kind === "smoke" ? 2200 : kind === "molotov" ? 2000 : 1600), owner: a, mesh });
    roundNoises.push({ pos: a.body.pos.clone(), at: now, team: a.team });
  }
  function updateNades(dt: number, now: number) {
    for (let i = nades.length - 1; i >= 0; i--) {
      const n = nades[i]; n.vel.y -= NADE_G * dt; // CS-like grenade gravity (0.4 x player gravity)
      const next = n.pos.clone().addScaledVector(n.vel, dt);
      if (next.y < .05) { next.y = .05; n.vel.y *= -.35; n.vel.x *= .6; n.vel.z *= .6; }
      for (const b of boxes) if (next.x > b.minX && next.x < b.maxX && next.z > b.minZ && next.z < b.maxZ && next.y > b.minY && next.y < b.maxY) {
        if (n.pos.x <= b.minX || n.pos.x >= b.maxX) n.vel.x *= -.45; else if (n.pos.z <= b.minZ || n.pos.z >= b.maxZ) n.vel.z *= -.45; else { n.vel.y *= -.35; next.y = b.maxY + .05; }
        next.copy(n.pos); break;
      }
      const landed = n.kind === "molotov" && (n.pos.y <= .06 || next.y <= .06 || (next.equals(n.pos) && n.vel.y >= 0 && Math.abs(n.vel.y) < 6)); // bottle breaks on the floor (bounces off walls)
      n.pos.copy(next); n.mesh.position.copy(n.pos); n.mesh.rotation.x += dt * 10;
      if (now < n.at && !landed) continue;
      scene.remove(n.mesh); nades.splice(i, 1);
      if (import.meta.env.DEV) nadeLog.push({ kind: n.kind, p: n.pos.toArray() as [number, number, number] });
      if (n.kind === "he") {
        sfx.explosion(soundAt(n.pos)); fx.impact(n.pos.clone(), undefined, now);
        for (const a of net.active ? [] : actors) { if (!a.alive) continue; const d = a.body.pos.clone().setY(a.body.pos.y + 1).distanceTo(n.pos); if (d < 8 && canSee(n.pos, eyeOf(a), boxes)) {
          let dmg = 98 * (1 - d / 8); if (a.armor) { dmg *= .5; a.armor = Math.max(0, a.armor - dmg * .5); }
          const hp0 = a.health, died = applyDamage(a, n.owner, Math.round(dmg), 0, now); dealtDmg(n.owner, a, hp0);
          if (died) onKill(n.owner, a, n.owner.weapon.spec.id, false, "he"); else if (a === me) onHurt(n.owner, dmg);
        } }
      } else if (n.kind === "flash") {
        for (const a of net.active ? [] : actors) {
          if (!a.alive) continue; const eye = eyeOf(a), to = n.pos.clone().sub(eye), d = to.length(); if (d > 30 || !canSee(eye, n.pos, boxes)) continue;
          const facing = aimDir(a === me ? player.yaw : a.yaw, a === me ? player.pitch : a.pitch).dot(to.normalize());
          const secs = (facing > .3 ? 3.8 : facing > -.2 ? 1.8 : .6) * Math.max(.3, 1 - d / 30);
          a.flashedUntil = Math.max(a.flashedUntil, now + secs * 1000); if (a === me) flash(secs, now);
        }
        sfx.gunshot("pistol", soundAt(n.pos));
      } else if (n.kind === "molotov") {
        ignite(n.pos.clone(), n.owner, now);
      } else {
        // a smoke puts out any fire it lands in
        for (let k = fires.length - 1; k >= 0; k--) if (fires[k].pos.distanceTo(n.pos) < 4) { scene.remove(fires[k].group); fires.splice(k, 1); sfx.fizzle(soundAt(n.pos)); }
        const g = new THREE.Group();
        for (let k = 0; k < 26; k++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ color: "#c7c9c6", transparent: true, opacity: .92, depthWrite: false }));
          s.material.map = puffTex; s.position.set((Math.random() - .5) * 5, Math.random() * 3.2, (Math.random() - .5) * 5); s.scale.setScalar(3 + Math.random() * 2); g.add(s); }
        g.position.copy(n.pos).setY(0); scene.add(g); smokes.push({ pos: n.pos.clone().setY(1.6), until: now + 18000, group: g });
      }
    }
    updateFires(now);
    for (let i = smokes.length - 1; i >= 0; i--) {
      const s = smokes[i], left = (s.until - now) / 1000;
      s.group.children.forEach((c, k) => { const sp = c as THREE.Sprite; sp.material.opacity = Math.min(.92, left / 3); sp.position.y += Math.sin(now / 900 + k) * .002; });
      if (left <= 0) { scene.remove(s.group); smokes.splice(i, 1); }
    }
  }
  // ── fire (firebomb): a burning patch ~2.4 m across for 7 s; 40 dmg/s to anyone standing in it; smoke puts it out ──
  const FIRE_R = 2.4, FIRE_MS = 7000;
  const flameTex = (() => { const c = document.createElement("canvas"); c.width = 64; c.height = 128; const g = c.getContext("2d")!;
    const gr = g.createRadialGradient(32, 92, 2, 32, 80, 46); gr.addColorStop(0, "rgba(255,246,200,1)"); gr.addColorStop(.25, "rgba(255,190,70,.95)"); gr.addColorStop(.6, "rgba(230,90,20,.55)"); gr.addColorStop(1, "rgba(120,30,0,0)");
    g.fillStyle = gr; g.beginPath(); g.moveTo(32, 4); g.bezierCurveTo(52, 40, 60, 80, 32, 124); g.bezierCurveTo(4, 80, 12, 40, 32, 4); g.fill(); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const scorchTex = (() => { const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d")!; const gr = g.createRadialGradient(64, 64, 6, 64, 64, 64); gr.addColorStop(0, "rgba(10,8,6,.85)"); gr.addColorStop(.7, "rgba(20,14,10,.5)"); gr.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
  function ignite(at: THREE.Vector3, owner: Actor, now: number) {
    // find the floor under the burst (fire spreads on the ground, not in the air)
    let floorY = 0; for (const b of boxes) if (at.x > b.minX && at.x < b.maxX && at.z > b.minZ && at.z < b.maxZ && b.maxY <= at.y + .3) floorY = Math.max(floorY, b.maxY);
    const pos = new THREE.Vector3(at.x, floorY, at.z);
    if (smokes.some(s => s.pos.clone().setY(pos.y).distanceTo(pos) < 3.6)) { sfx.fizzle(soundAt(pos)); return; } // into a smoke: fizzles out
    const g = new THREE.Group(); g.position.copy(pos);
    const scorch = new THREE.Mesh(new THREE.CircleGeometry(FIRE_R * 1.15, 24), new THREE.MeshBasicMaterial({ map: scorchTex, transparent: true, depthWrite: false })); scorch.rotation.x = -Math.PI / 2; scorch.position.y = .02; g.add(scorch);
    for (let k = 0; k < 30; k++) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: "#ffd9a0" }));
      const r = Math.sqrt(Math.random()) * FIRE_R * .9, th = Math.random() * Math.PI * 2; sp.position.set(Math.cos(th) * r, .35, Math.sin(th) * r); sp.scale.set(.55, 1, 1); sp.userData.phase = Math.random() * 7; g.add(sp); }
    const light = new THREE.PointLight("#ff8a3a", 6, 9, 1.6); light.position.y = .8; g.add(light);
    scene.add(g); fires.push({ pos, until: now + FIRE_MS, owner, group: g, light, nextTick: now });
    sfx.ignite(soundAt(pos)); roundNoises.push({ pos: pos.clone(), at: now, team: owner.team });
  }
  function updateFires(now: number) {
    for (let i = fires.length - 1; i >= 0; i--) {
      const f = fires[i], left = (f.until - now) / FIRE_MS;
      if (left <= 0) { scene.remove(f.group); fires.splice(i, 1); continue; }
      const fade = Math.min(1, left * 4);
      f.group.children.forEach(c => { if (!(c as THREE.Sprite).isSprite) return; const sp = c as THREE.Sprite, ph = sp.userData.phase as number, fl = .75 + Math.sin(now / 70 + ph * 3) * .15 + Math.sin(now / 33 + ph) * .1;
        sp.scale.set(.85 * fade, (1.15 + fl * .8) * fade, 1); sp.position.y = .55 * fade + fl * .15; sp.material.opacity = .9 * fade; });
      f.light.intensity = (5 + Math.sin(now / 45) * 1.2 + Math.sin(now / 17) * .6) * fade;
      if (now >= f.nextTick && !net.active) { f.nextTick = now + 250; // damage is the server's job online
        for (const a of actors) { if (!a.alive) continue; const d = Math.hypot(a.body.pos.x - f.pos.x, a.body.pos.z - f.pos.z); if (d > FIRE_R || Math.abs(a.body.pos.y - f.pos.y) > 1.2) continue;
          const hp0 = a.health, died = applyDamage(a, f.owner, 10, 0, now); dealtDmg(f.owner, a, hp0);
          if (died) onKill(f.owner, a, f.owner.weapon.spec.id, false, "molotov"); else if (a === me) onHurt(f.owner, 10); }
      }
    }
  }
  const puffTex = (() => { const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d")!; const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(.6, "rgba(255,255,255,.6)"); r.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  function smokeBlocks(o: THREE.Vector3, d: THREE.Vector3, c: THREE.Vector3) { const oc = c.clone().sub(o), t = oc.dot(d); if (t < 0) return false; return oc.lengthSq() - t * t < 2.8 * 2.8; }
  const seeThroughSmoke = (a: THREE.Vector3, b: THREE.Vector3) => { const d = b.clone().sub(a), len = d.length(); d.divideScalar(len); return !smokes.some(s => { const oc = s.pos.clone().sub(a), t = oc.dot(d); return t > 0 && t < len + 2 && oc.lengthSq() - t * t < 2.8 * 2.8; }); };
  const flashEl = $("iy-flash");
  function flash(secs: number, now: number) { flashEl.style.transition = "none"; flashEl.style.opacity = "1"; void flashEl.offsetWidth; flashEl.style.transition = `opacity ${secs}s cubic-bezier(.6,0,.9,.4)`; flashEl.style.opacity = "0"; void now; }

  // ── input ──
  const look = (dx: number, dy: number, sens = settings.sensitivity) => { if (!playing || paused || !me.alive) return; const zoom = scopeLevel ? (weapons[me.weapon.spec.id].scope?.zoom[scopeLevel - 1] ?? 1) : 1; player.look(dx, dy, sens / zoom); vm.look(dx, dy); };
  const onMouseMove = (e: MouseEvent) => { if (document.pointerLockElement === renderer.domElement) look(e.movementX, e.movementY); };
  // The browser captures and releases the mouse a moment after it was asked to, so its answer can belong to what was on the
  // screen before. asking: the latest request it hasn't answered yet, 0 = none. refused: it said no, because the
  // player hadn't pressed anything for a while (Firefox ESR; Esc doesn't count there); the next key asks again.
  let asking = 0, requests = 0, refused = false;
  const inPlay = () => playing && !paused && root.querySelector(".iy-panel:not([hidden], #iy-board)") === null; // no menu open
  const needsMouse = () => !touchDevice && inPlay();
  const lockPointer = () => {
    if (!needsMouse() || !$("iy-board").hidden) return;
    const el = renderer.domElement as HTMLCanvasElement & { requestPointerLock(o?: { unadjustedMovement?: boolean }): Promise<void> | void };
    const mine = ++requests, answered = () => { if (asking === mine) asking = 0; };
    asking = document.pointerLockElement === el ? 0 : mine; refused = false;
    const r = el.requestPointerLock?.({ unadjustedMovement: true });
    if (r && "catch" in r) r.then(answered, () => { if (!needsMouse()) return answered(); const plain = el.requestPointerLock() as Promise<void> | void; if (plain) plain.then(answered, () => { if (asking === mine) { asking = 0; refused = true; } }); });
  };
  const onMouseDown = (e: MouseEvent) => {
    if (document.pointerLockElement !== renderer.domElement) { if (playing && !paused && e.target === renderer.domElement) lockPointer(); return; }
    if (e.button === 0) { fireHeld = true; firedThisPress = false; }
    if (e.button === 2) toggleScope();
  };
  const onMouseUp = (e: MouseEvent) => { if (e.button === 0) fireHeld = false; if (e.button === 2 && !weapons[me?.weapon.spec.id ?? "k12"].scope) adsHeld = false; };
  const toggleScope = () => { const spec = me.weapon.spec; if (spec.scope) { scopeLevel = (scopeLevel + 1) % (spec.scope.zoom.length + 1); sfx.ui("click"); } else adsHeld = !adsHeld; };
  const onWheel = (e: WheelEvent) => { if (playing && document.pointerLockElement === renderer.domElement) cycle(e.deltaY > 0 ? 1 : -1); };
  const cycle = (dir: number) => { const order: Actor["slot"][] = ["primary", "secondary", "melee"].filter(s => s !== "primary" || me.primary) as Actor["slot"][]; const i = order.indexOf(me.slot); equip(me, order[(i + dir + order.length) % order.length]); };
  const onKeyDown = (e: KeyboardEvent) => {
    if (!playing) return;
    if (["Tab", "Space", "KeyB"].includes(e.code)) e.preventDefault();
    if (refused && e.code !== "Escape") lockPointer();
    if (e.repeat) { keys.add(e.code); return; }
    keys.add(e.code);
    if (e.code === "Escape") { // only comes here while the mouse isn't captured; otherwise the browser releases it, see onLockChange
      if (!$("iy-radio").hidden) radioClose(); else if (!$("iy-buy").hidden) closePanel("iy-buy"); else if (inPlay() && !ended) setPaused(true);
      return;
    }
    if (e.code === "KeyP") { setPaused(!paused); return; }
    if (paused) return;
    if (!$("iy-radio").hidden) { // radio menu open: number keys pick an order (CS-style), anything else closes it
      const n = /^(?:Digit|Numpad)([1-6])$/.exec(e.code); if (n) radioPick(Number(n[1]) - 1); else if (e.code === "KeyZ" || e.code === "Escape") radioClose();
      return;
    }
    if (e.code === "KeyZ") { radioOpen(); return; }
    if (e.code === "KeyL") { setLineups(!showLineups); return; }
    if (e.code === "KeyB") { if ($("iy-buy").hidden) openBuy(); else closePanel("iy-buy"); }
    if (e.code === "Tab") showBoard(false);
    if (!me.alive) { if (e.code === "Space" || e.code === "Mouse0") nextSpec(); if (e.code === "KeyE") tryTakeover(); return; }
    if (e.code === settings.bindings.reload) reload(me);
    if (e.code === "Digit1") equip(me, "primary"); if (e.code === "Digit2") equip(me, "secondary"); if (e.code === "Digit3") equip(me, "melee");
    if (e.code === "Digit4" || e.code === "KeyG") { const k = NADES.find(n => me.nades[n]); if (k) throwNade(me, k, clock.now()); }
    if (e.code === "KeyQ") equip(me, me.slot === "primary" ? "secondary" : me.primary ? "primary" : "melee");
    if (/^Digit[5-8]$/.test(e.code)) { const n = NADES[Number(e.code.slice(5)) - 5]; if (n) throwNade(me, n, clock.now()); }
    if (e.code === "Enter" && ended) quit();
  };
  const onKeyUp = (e: KeyboardEvent) => { keys.delete(e.code); if (e.code === "Tab") closePanel("iy-board"); };
  const onLockChange = () => {
    if (document.pointerLockElement === renderer.domElement) { asking = 0; refused = false; if (!needsMouse()) document.exitPointerLock(); } // too late: a menu is open by now and needs the cursor
    else if (needsMouse() && !ended && !asking) setPaused(true); // while asking it is the old release that is reported, not the player's Esc
  };
  // another tab or window is in front: a key or mouse button let go over there is never reported here
  const onBlur = () => { keys.clear(); fireHeld = false; if (!touchDevice) adsHeld = false; if (playing) closePanel("iy-board"); };
  const onContext = (e: Event) => e.preventDefault();
  document.addEventListener("mousemove", onMouseMove); document.addEventListener("mousedown", onMouseDown); document.addEventListener("mouseup", onMouseUp);
  document.addEventListener("keydown", onKeyDown); document.addEventListener("keyup", onKeyUp); document.addEventListener("pointerlockchange", onLockChange); window.addEventListener("blur", onBlur);
  renderer.domElement.addEventListener("wheel", onWheel, { passive: true }); root.addEventListener("contextmenu", onContext);

  // touch: left half = floating stick, right half = look, buttons on the right
  const touch = { x: 0, y: 0, fire: false, ads: false, jump: false, crouch: false, use: false, stickId: -1, lookId: -1, lx: 0, ly: 0, cx: 0, cy: 0 };
  const stickArea = $("iy-stick-area"), lookArea = $("iy-look-area"), stickBase = $("iy-stick-base"), stick = $("iy-stick");
  const R = 56;
  stickArea.addEventListener("pointerdown", e => { touch.stickId = e.pointerId; touch.cx = e.clientX; touch.cy = e.clientY; stickBase.style.left = `${e.clientX}px`; stickBase.style.top = `${e.clientY}px`; stickBase.classList.add("on"); stickArea.setPointerCapture(e.pointerId); });
  stickArea.addEventListener("pointermove", e => { if (e.pointerId !== touch.stickId) return; let dx = e.clientX - touch.cx, dy = e.clientY - touch.cy; const l = Math.hypot(dx, dy); if (l > R) { dx *= R / l; dy *= R / l; } touch.x = dx / R; touch.y = dy / R; stick.style.transform = `translate(${dx}px,${dy}px)`; });
  const endStick = (e: PointerEvent) => { if (e.pointerId !== touch.stickId) return; touch.stickId = -1; touch.x = touch.y = 0; stick.style.transform = ""; stickBase.classList.remove("on"); };
  stickArea.addEventListener("pointerup", endStick); stickArea.addEventListener("pointercancel", endStick);
  lookArea.addEventListener("pointerdown", e => { touch.lookId = e.pointerId; touch.lx = e.clientX; touch.ly = e.clientY; lookArea.setPointerCapture(e.pointerId); });
  // Touch look has its own speed, independent of mouse sensitivity: about a half turn per screen-width swipe,
  // plus acceleration so a quick flick turns much further than a slow drag (fine aim stays precise).
  let lookT = 0;
  lookArea.addEventListener("pointermove", e => {
    if (e.pointerId !== touch.lookId) return;
    const dx = e.clientX - touch.lx, dy = e.clientY - touch.ly, now = e.timeStamp, dt = Math.max(4, now - (lookT || now - 16)); lookT = now;
    const speed = Math.hypot(dx, dy) / dt; // px per ms
    const accel = 1 + Math.min(1.6, Math.max(0, speed - .35) * 1.4);
    const base = Math.PI / Math.max(320, innerWidth) * 1.1; // radians per px
    look(dx * accel * settings.touch.horizontalSensitivity, dy * accel * settings.touch.verticalSensitivity * .85, base);
    touch.lx = e.clientX; touch.ly = e.clientY;
  });
  const endLook = (e: PointerEvent) => { if (e.pointerId === touch.lookId) touch.lookId = -1; };
  lookArea.addEventListener("pointerup", endLook); lookArea.addEventListener("pointercancel", endLook);
  root.querySelectorAll<HTMLButtonElement>("[data-t]").forEach(btn => {
    const t = btn.dataset.t!;
    btn.addEventListener("pointerdown", e => { e.preventDefault(); btn.setPointerCapture(e.pointerId); btn.classList.add("on");
      if (t === "fire") { touch.fire = true; firedThisPress = false; } if (t === "ads") toggleScope(); if (t === "jump") touch.jump = true; if (t === "crouch") touch.crouch = !touch.crouch;
      if (t === "reload") reload(me); if (t === "use") touch.use = true; if (t === "swap") { if (me.alive) cycle(1); else nextSpec(); }
      if (t === "nade") { const k = NADES.find(n => me.nades[n]); if (k) throwNade(me, k, clock.now()); }
      if (navigator.vibrate && settings.touch.haptics) navigator.vibrate(8); });
    const up = () => { btn.classList.remove("on"); if (t === "fire") touch.fire = false; if (t === "jump") touch.jump = false; if (t === "use") touch.use = false; if (t === "crouch") btn.classList.toggle("on", touch.crouch); };
    btn.addEventListener("pointerup", up); btn.addEventListener("pointercancel", up);
  });
  $("iy-touch-pause").addEventListener("click", () => setPaused(true));
  // touch: ORDERS button toggles the radio, tap a row to pick (pointerdown: the HUD re-renders under taps)
  $("iy-touch-orders").addEventListener("pointerdown", e => { e.preventDefault(); if ($("iy-radio").hidden) radioOpen(); else radioClose(); });
  $("iy-radio-list").addEventListener("pointerdown", e => { const li = (e.target as HTMLElement).closest("li"); if (!li) return; e.preventDefault(); radioPick([...li.parentElement!.children].indexOf(li)); });
  $("iy-touch-takeover").addEventListener("pointerdown", e => { e.preventDefault(); tryTakeover(); });
  $("iy-touch-buy").addEventListener("click", () => ($("iy-buy").hidden ? openBuy() : closePanel("iy-buy")));

  // ── panels ──
  function show(screen: "menu" | "hud") {
    root.dataset.screen = screen; $("iy-menu").hidden = screen !== "menu"; $("iy-hud").hidden = screen !== "hud";
    $("iy-touch").hidden = !(screen === "hud" && touchDevice && !pad.state.connected);
  }
  function closePanel(id: string) { const p = $(id); if (p.hidden) return; p.hidden = true; if (id !== "iy-board") lockPointer(); }
  function setPaused(v: boolean) {
    if (!playing || (lost && !v)) return; paused = v; $("iy-pause").hidden = !v;
    if (!v) clock.go(); else if (!net.active) clock.stop();
    for (const a of $("iy-hud").getAnimations({ subtree: true })) if (!v) { if (a.playState === "paused") a.play(); } else if (!net.active) a.pause(); // the white of a flash grenade waits too
    if (v) { closePanel("iy-buy"); keys.clear(); fireHeld = false; document.exitPointerLock?.(); } else lockPointer();
  }
  // away without the mouse being released first (phone, controller, buy menu open): wait there too
  const onHide = () => { if (document.hidden && !paused && !ended && !net.active) setPaused(true); };
  document.addEventListener("visibilitychange", onHide);
  // The graphics driver restarted: there is no picture until the browser gives it back, then three.js draws everything again.
  function onPicture(e: Event) {
    lost = e.type === "webglcontextlost"; root.querySelectorAll(".iy-lost").forEach(p => p.remove());
    if (lost) root.querySelectorAll(".iy-brand, #iy-pause h2").forEach(el => el.insertAdjacentHTML("afterend", `<p class="iy-no-3d iy-lost" role="alert">The 3D picture is gone, most likely because the graphics driver restarted. It should be back in a few seconds. If not, reload the page.</p>`));
    $<HTMLButtonElement>("iy-resume").disabled = lost;
    if (lost && !paused && !ended) setPaused(true);
  }
  renderer.domElement.addEventListener("webglcontextlost", onPicture); renderer.domElement.addEventListener("webglcontextrestored", onPicture);
  function openBuy(auto = false) {
    if ((!match.buyOpen(clock.now()) && !modes.freeBuy) || !me.alive) { if (!auto) center("BUY TIME IS OVER", 1200); return; } // [modes] free buy in deathmatch
    const zone = world!.data.buyZones[me.team];
    if (!net.buyAnywhere && !modes.freeBuy && !(me.body.pos.x > zone[0] - 6 && me.body.pos.x < zone[1] + 6 && me.body.pos.z > zone[2] - 6 && me.body.pos.z < zone[3] + 6)) { if (!auto) center("YOU'RE OUTSIDE THE BUY ZONE", 1200); return; }
    renderBuy(); $("iy-buy").hidden = false; document.exitPointerLock?.(); buyFocus = 0; focusBuy();
  }
  let buyFocus = 0;
  function renderBuy() {
    const panel = $("iy-buy"), owned = (id: string) => id === me.primary || id === me.secondary || (id === "kevlar" && me.armor >= 100) || (id === "helmet" && me.helmet) || (id === "kit" && me.kit);
    panel.innerHTML = `<div class="iy-buy-card"><header><h2>BUY</h2><span class="iy-cash">$${me.money}</span><small>${fmt(Math.max(0, (match.roundStarted + RULES.buyWindow * 1000 - clock.now()) / 1000))} left · B / Esc to close</small></header>
      <div class="iy-buy-cols">${buyMenu.map(col => `<section><h3>${col.title}</h3>${col.items.map(id => {
        const w = isWeapon(id) ? weapons[id] : undefined, g = !w ? gear[id as Gear] : undefined, team = w?.team ?? g?.team;
        if (team && team !== me.team && !modes.freeBuy) return "";
        const price = w ? w.price : id === "helmet" && me.armor >= 100 && !me.helmet ? 350 : g!.price, name = w ? w.name : g!.name;
        const stat = w ? (w.slot === "melee" ? "" : `${w.damage} dmg · ${Math.round(60000 / w.fireMs)} rpm · ${w.magazine}/${w.reserve}`) : id === "helmet" ? "Head protection" : id === "kit" ? "Defuse in 5 s" : id === "kevlar" ? "Body armor" : `Max ${g!.max}`;
        return `<button class="iy-item${owned(id) ? " owned" : ""}${me.money < price ? " poor" : ""}" data-buy="${id}"><b>${name}</b><span>${stat}</span><em>$${price}</em></button>`;
      }).join("")}</section>`).join("")}</div></div>`;
    panel.querySelectorAll<HTMLButtonElement>("[data-buy]").forEach(b => b.addEventListener("click", () => { buy(me, b.dataset.buy as WeaponId | Gear); renderBuy(); focusBuy(); }));
  }
  const buyItems = () => [...$("iy-buy").querySelectorAll<HTMLButtonElement>("[data-buy]")];
  const focusBuy = () => { const it = buyItems(); it.forEach((b, i) => b.classList.toggle("focus", i === buyFocus)); };
  function showBoard(final: boolean, won?: boolean) {
    if (modes.board(final)) return; // [modes] free-for-all board
    const p = $("iy-board"), rounds = Math.max(1, match.round - (match.phase === "freeze" ? 1 : 0));
    const hsPct = (a: Actor) => a.kills ? `${Math.round(pstat(a).hs / a.kills * 100)}%` : "–", adr = (a: Actor) => Math.round(pstat(a).dmg / rounds);
    const matchMvp = final ? [...actors].sort((x, y) => pstat(y).mvp - pstat(x).mvp || y.kills - x.kills || adr(y) - adr(x))[0] : undefined;
    const row = (a: Actor) => `<tr class="${a === me || a === origMe ? "me" : ""}${a.alive ? "" : " dead"}${a === matchMvp ? " mvp" : ""}"><td>${esc(a.name)}${a.hasBomb ? " ◉" : ""}</td><td>$${a.money}</td><td>${a.kills}</td><td>${a.assists}</td><td>${a.deaths}</td><td>${hsPct(a)}</td><td>${adr(a)}</td><td class="stars">${pstat(a).mvp ? `★${pstat(a).mvp > 1 ? pstat(a).mvp : ""}` : ""}</td>${net.active ? `<td class="ping">${a.isBot ? "BOT" : net.pingOf(a.id) ?? "–"}</td>` : ""}</tr>`;
    const team = (t: Team) => `<section class="t-${t}"><h3>${t === "attack" ? "ATTACKERS" : "DEFENDERS"} <b>${match.score[t]}</b></h3><table><tr><th>PLAYER</th><th>MONEY</th><th title="Kills">K</th><th title="Assists">A</th><th title="Deaths">D</th><th title="Headshot kills">HS%</th><th title="Average damage per round">ADR</th><th title="Round MVPs">MVP</th>${net.active ? "<th>PING</th>" : ""}</tr>${actors.filter(a => a.team === t).sort((x, y) => y.kills - x.kills || adr(y) - adr(x)).map(row).join("")}</table></section>`;
    const rk = final && rankedResult ? (() => { const r = rankedResult!, up = r.to - r.from, rank = rankFor(r.to); return `<div class="iy-ranked-res">${rankBadge(r.to, 44)}<div><b style="color:${rank.color}">${rank.name.toUpperCase()}</b><span>Rating ${r.to} <em class="${up >= 0 ? "up" : "down"}">${up >= 0 ? "+" : ""}${up}</em></span></div><a href="#leaderboard" class="iy-btn ghost" id="iy-ladder">RANKED LADDER</a></div>`; })() : "";
    p.innerHTML = `<div class="iy-board-card">${final ? `<h2 class="${won ? "good" : "bad"}">${won ? "VICTORY" : "DEFEAT"}</h2><p>Accuracy ${shots ? Math.round(hits / shots * 100) : 0}% · ${kills} kills</p>${matchMvp ? `<p class="iy-mvp">★ MATCH MVP · <b class="t-${matchMvp.team}">${esc(matchMvp.name)}</b> · ${matchMvp.kills} kills · ${pstat(matchMvp).mvp} round MVPs · ${adr(matchMvp)} ADR</p>` : ""}${rk}` : `<h2>ROUND ${match.round} · ${maps[world!.data.id].name}</h2>`}
      <div class="iy-teams">${team(me.team)}${team(me.team === "attack" ? "defend" : "attack")}</div>
      ${final ? `<div class="iy-actions"><button class="iy-btn primary" id="iy-again">PLAY AGAIN</button><button class="iy-btn ghost" id="iy-leave">MAIN MENU</button></div>` : ""}</div>`;
    p.hidden = false;
    if (final) { playing = false; document.exitPointerLock?.(); p.querySelector("#iy-again")?.addEventListener("click", () => { p.hidden = true; startMatch(); }); p.querySelector("#iy-leave")?.addEventListener("click", () => { p.hidden = true; quit(); }); }
  }
  function nextSpec() { const mates = actors.filter(a => a.team === me.team && a.alive && a !== me); if (mates.length) specTarget = (specTarget + 1) % mates.length; }
  // ── team orders (radio): offline matches only, online bots are run by the server ──
  const RADIO: { label: string; pad: string; say: string; order: () => BotOrder | undefined | "site-a" | "site-b" }[] = [
    { label: "Follow me", pad: "▲", say: "Roger, following.", order: () => ({ kind: "follow", leader: me }) },
    { label: "Hold this position", pad: "▶", say: "Holding here.", order: () => ({ kind: "hold", at: { x: me.body.pos.x, z: me.body.pos.z }, look: player.yaw }) },
    { label: "Take A site", pad: "Y", say: "Moving to A.", order: () => "site-a" },
    { label: "Take B site", pad: "X", say: "Moving to B.", order: () => "site-b" },
    { label: "Go go go — push them", pad: "▼", say: "Going in!", order: () => ({ kind: "push" }) },
    { label: "Play your own game", pad: "◀", say: "Copy, on my own.", order: () => undefined },
  ];
  let padWas = false, orderLabel = "";
  const myBots = () => brains.filter(b => b.actor.team === me.team && b.actor.alive && b.actor !== me);
  function radioOpen(fromPad = false) {
    if (!playing || paused || net.active || modes.ffa) return; // works while dead/spectating too
    if (!myBots().length) { center("NO BOT TEAMMATES ALIVE", 1400); return; }
    const pd = fromPad;
    $("iy-radio-list").innerHTML = RADIO.map((r, i) => `<li><kbd>${pd ? r.pad : i + 1}</kbd>${r.label}</li>`).join("");
    $("iy-radio-hint").textContent = pd ? "B to close" : "Z / Esc to close"; $("iy-radio").hidden = false; sfx.ui("click");
  }
  function radioClose() { $("iy-radio").hidden = true; }
  function radioPick(i: number) {
    const r = RADIO[i]; if (!r) return; radioClose();
    const bots = myBots(); if (!bots.length) return;
    const o = r.order();
    for (const b of bots) orderBot(b, o === "site-a" ? { kind: "site", site: "A" } : o === "site-b" ? { kind: "site", site: "B" } : o, world!.data, nav!);
    orderLabel = o === undefined ? "" : r.label.toUpperCase();
    const el = $("iy-order"); el.textContent = orderLabel ? `BOTS: ${orderLabel}` : ""; el.hidden = !orderLabel;
    // one of them answers in the feed, like a radio reply
    const who = bots[Math.floor(Math.random() * bots.length)].actor;
    const row = document.createElement("div"); row.className = "iy-kill iy-say"; row.innerHTML = `<span class="t-${who.team}">${esc(who.name)}</span><em>(RADIO) ${esc(r.say)}</em>`;
    feed.prepend(row); clock.after(4000, () => row.remove()); while (feed.children.length > 6) feed.lastChild?.remove();
    sfx.ui("click");
  }
  function clearOrders() { orderLabel = ""; $("iy-order").hidden = true; radioClose(); }

  // ── grenade lineups helper (L, or LINEUPS in the pause menu): stand spots on the floor, an aim marker in the sky ──
  let showLineups = localStorage.getItem("iy-lineups") === "1", lineups: Lineup[] = [], lineupGroup: THREE.Group | undefined;
  const NADE_KEY: Record<NadeKind, string> = { he: "5", flash: "6", smoke: "7", molotov: "8" };
  const NADE_COLOR: Record<NadeKind, string> = { he: "#d0503c", flash: "#f2f2f2", smoke: "#a9c1cf", molotov: "#ff9a3a" };
  const aimMark = new THREE.Sprite(new THREE.SpriteMaterial({ map: (() => { const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d")!;
    g.strokeStyle = "#fff"; g.lineWidth = 4; g.beginPath(); g.arc(32, 32, 20, 0, 7); g.stroke(); g.lineWidth = 3; for (const [x0, y0, x1, y1] of [[32, 2, 32, 14], [32, 50, 32, 62], [2, 32, 14, 32], [50, 32, 62, 32]]) { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }
    return new THREE.CanvasTexture(c); })(), depthTest: false, transparent: true }));
  aimMark.renderOrder = 999; aimMark.scale.setScalar(.5); aimMark.visible = false; scene.add(aimMark);
  function labelSprite(text: string, color: string) {
    const c = document.createElement("canvas"); c.width = 512; c.height = 96; const g = c.getContext("2d")!;
    g.font = "700 40px Inter, system-ui, sans-serif"; const w = Math.min(500, g.measureText(text).width + 36);
    g.fillStyle = "rgba(12,14,16,.78)"; g.fillRect((512 - w) / 2, 14, w, 64); g.fillStyle = color; g.fillRect((512 - w) / 2, 14, 6, 64);
    g.fillStyle = "#f1ede4"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, 259, 47);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false })); sp.scale.set(2.4, .45, 1); return sp;
  }
  function buildLineups() {
    lineupGroup?.removeFromParent(); lineupGroup = new THREE.Group(); lineupGroup.visible = showLineups; scene.add(lineupGroup);
    lineups = world ? lineupsFor(world.data.id, boxes) : [];
    for (const l of lineups) {
      let fy = 0; for (const b of boxes) if (b.walk && l.stand[0] > b.minX && l.stand[0] < b.maxX && l.stand[1] > b.minZ && l.stand[1] < b.maxZ) fy = Math.max(fy, b.maxY);
      const ring = new THREE.Mesh(new THREE.RingGeometry(.28, .36, 32), new THREE.MeshBasicMaterial({ color: NADE_COLOR[l.kind], transparent: true, opacity: .85, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(l.stand[0], fy + .03, l.stand[1]); lineupGroup.add(ring);
      const lab = labelSprite(`${l.kind === "molotov" ? "FIRE" : l.kind.toUpperCase()} · ${l.name}`, NADE_COLOR[l.kind]); lab.position.set(l.stand[0], fy + 1.3, l.stand[1]); lab.userData.stand = l.stand; lineupGroup.add(lab);
      const tgt = new THREE.Mesh(new THREE.RingGeometry(.9, 1.05, 40), new THREE.MeshBasicMaterial({ color: NADE_COLOR[l.kind], transparent: true, opacity: .45, depthWrite: false }));
      tgt.rotation.x = -Math.PI / 2; tgt.position.set(l.lands[0], Math.max(.03, l.lands[1] - .02), l.lands[2]); lineupGroup.add(tgt);
    }
  }
  function setLineups(v: boolean) { showLineups = v; localStorage.setItem("iy-lineups", v ? "1" : "0"); if (lineupGroup) lineupGroup.visible = v; $("iy-lineups-toggle").textContent = `LINEUPS: ${v ? "ON" : "OFF"}`; if (playing) center(v ? "LINEUPS ON · STAND IN A RING, MATCH THE MARKER, THROW" : "LINEUPS OFF", 1600); }
  $("iy-lineups-toggle").textContent = `LINEUPS: ${showLineups ? "ON" : "OFF"}`;
  $("iy-lineups-toggle").addEventListener("click", () => setLineups(!showLineups));
  function lineupHud() {
    const el = $("iy-lineup"); aimMark.visible = false;
    lineupGroup?.children.forEach(c => { const st = c.userData.stand as [number, number] | undefined; if (st) { const d = Math.hypot(camera.position.x - st[0], camera.position.z - st[1]); c.visible = d > 2.5 && d < 30; } });
    if (!showLineups || !me.alive || modes.cinematic) { el.hidden = true; return; }
    let best: Lineup | undefined, bd = .5;
    for (const l of lineups) { const d = Math.hypot(me.body.pos.x - l.stand[0], me.body.pos.z - l.stand[1]); if (d < bd) { bd = d; best = l; } }
    if (!best) { el.hidden = true; return; }
    const dir = aimDir(best.yaw, best.pitch); aimMark.position.copy(camera.position).addScaledVector(dir, 10); aimMark.visible = true;
    const dy = Math.atan2(Math.sin(player.yaw - best.yaw), Math.cos(player.yaw - best.yaw)), dp = player.pitch - best.pitch, on = Math.abs(dy) < .006 && Math.abs(dp) < .006, still = me.body.speed2d() < .2;
    aimMark.material.color.set(on ? "#59f07a" : "#ffffff");
    const have = (me.nades[best.kind] ?? 0) > 0;
    el.hidden = false; el.dataset.on = String(on && still);
    el.innerHTML = `<b style="--c:${NADE_COLOR[best.kind]}">${best.kind === "molotov" ? "FIREBOMB" : best.kind.toUpperCase()} · ${esc(best.name)}</b><span>${!have ? `buy a ${best.kind === "molotov" ? "firebomb" : best.kind === "he" ? "frag" : best.kind} first` : on && still ? `LINED UP · press ${NADE_KEY[best.kind]}` : !still ? "stand still" : "put the crosshair on the marker"}</span>`;
  }

  // ── bot takeover (CS2): while dead, take over the living bot teammate you're spectating, once per round ──
  let origMe: Actor | undefined, parkedBrain: Brain | undefined, botRealName = "", takenRound = -1;
  const spectated = () => actors.filter(a => a.team === me.team && a.alive && a !== me)[specTarget];
  function takeoverTarget(): Actor | undefined {
    if (!playing || paused || ended || me.alive || modes.mode !== "bomb" || modes.cinematic) return undefined;
    if (match.phase !== "live" && match.phase !== "planted") return undefined; // not in freeze time or after the round is decided
    if (takenRound === match.round || origMe) return undefined; // once per round
    const t = spectated(); if (!t || !t.isBot || !t.alive) return undefined;
    if (match.planting?.by === t || match.defusing?.by === t) return undefined; // not mid plant/defuse
    return t;
  }
  function tryTakeover() {
    const t = takeoverTarget(); if (!t) return false;
    if (net.active) { net.takeover(t.id); return true; } // the server validates and answers with a takeover event
    applyTakeover(me, t); return true;
  }
  /** Swap the player into bot `t` (body, health, armor, guns, ammo, money stay the bot's). */
  function applyTakeover(human: Actor, t: Actor) {
    if (human !== me) { // another player online took over a bot: just tag it
      t.name = `${human.name} (BOT ${t.name})`; return;
    }
    origMe = me; botRealName = t.name; takenRound = match.round;
    const bi = brains.findIndex(b => b.actor === t); if (bi >= 0) parkedBrain = brains.splice(bi, 1)[0];
    t.name = `${origMe.name} (BOT ${botRealName})`; t.isBot = false;
    me = t; player.body = t.body; player.yaw = t.yaw; player.pitch = t.pitch; camFootY = t.body.pos.y; punch.set(0, 0); viewKick.set(0, 0);
    scopeLevel = 0; adsHeld = false; fireHeld = false; firedThisPress = true; specTarget = 0;
    void vm.equip(t.weapon.spec.id, clock.now()); sfx.reloadSound("rack"); modes.kc.stop();
    center(`YOU TOOK CONTROL OF ${botRealName.toUpperCase()}`, 2200); lockPointer();
  }
  /** Hand the bot back to the AI and put the player back in their own body (round end / leaving). */
  function releaseTakeover() {
    if (!origMe) return; const t = me;
    t.name = botRealName; t.isBot = true; if (parkedBrain) { brains.push(parkedBrain); parkedBrain.target = undefined; parkedBrain.path = []; }
    me = origMe; origMe = undefined; parkedBrain = undefined; player.body = me.body;
  }
  /** kills made while controlling a bot count for the player (CS2) */
  const creditFor = (killer: Actor) => (origMe && killer === me ? origMe : killer);

  function quit() { clearHud(); releaseTakeover(); takenRound = -1; clearOrders(); modes.onQuit(); net.leave(); playing = false; paused = false; ended = false; root.querySelectorAll<HTMLElement>(".iy-panel").forEach(p => (p.hidden = true)); document.exitPointerLock?.(); show("menu"); }

  // settings panel
  function renderSettings() {
    const p = $("iy-settings"), s = settings;
    p.innerHTML = `<div class="iy-menu-card"><h2>SETTINGS</h2><div class="iy-form">
      <label>Mouse sensitivity (CS2 scale) <input type="range" id="st-sens" min="0.0001" max="0.004" step="0.00002" value="${s.sensitivity}"><output>${(s.sensitivity / 0.000384).toFixed(2)}</output></label>
      <label>Field of view <input type="range" id="st-fov" min="65" max="110" step="1" value="${s.fov}"><output>${s.fov}°</output></label>
      <label>Controller look speed <input type="range" id="st-pad" min="1" max="8" step=".1" value="${(s as FpsSettings & { padSpeed?: number }).padSpeed ?? 3.6}"><output>${((s as FpsSettings & { padSpeed?: number }).padSpeed ?? 3.6).toFixed(1)}</output></label>
      <label>Touch look speed <input type="range" id="st-touch" min=".3" max="4" step=".05" value="${s.touch.horizontalSensitivity}"><output>${s.touch.horizontalSensitivity.toFixed(2)}</output></label>
      <label>Graphics <select id="st-gfx"><option value="low"${s.graphics.quality === "low" ? " selected" : ""}>Low (fast)</option><option value="medium"${s.graphics.quality === "medium" ? " selected" : ""}>Medium</option><option value="high"${s.graphics.quality === "high" ? " selected" : ""}>High</option></select></label>
      <label>Crosshair color <input type="color" id="st-cross" value="${s.crosshair.color}"></label>
    </div><div class="iy-actions"><button class="iy-btn primary" id="st-done">DONE</button></div></div>`;
    p.querySelectorAll("input[type=range]").forEach(i => i.addEventListener("input", () => { (i.nextElementSibling as HTMLOutputElement).textContent = (i as HTMLInputElement).id === "st-sens" ? (Number((i as HTMLInputElement).value) / 0.000384).toFixed(2) : (i as HTMLInputElement).value; }));
    p.querySelector("#st-done")!.addEventListener("click", () => {
      const v = (id: string) => (p.querySelector(`#${id}`) as HTMLInputElement).value;
      s.sensitivity = Number(v("st-sens")); s.fov = Number(v("st-fov")); (s as FpsSettings & { padSpeed?: number }).padSpeed = Number(v("st-pad"));
      s.touch.horizontalSensitivity = s.touch.verticalSensitivity = Number(v("st-touch")); s.graphics = { ...graphicsPresets[v("st-gfx") as "low" | "medium" | "high"] }; s.crosshair.color = v("st-cross");
      saveSettings(s); renderer.shadowMap.enabled = s.graphics.shadows; renderer.setPixelRatio(Math.min(devicePixelRatio || 1, s.graphics.pixelRatio)); resize();
      root.style.setProperty("--iy-cross", s.crosshair.color); p.hidden = true; if (paused) $("iy-pause").hidden = false; else lockPointer();
    });
    p.hidden = false;
  }
  root.style.setProperty("--iy-cross", settings.crosshair.color);

  // menu wiring
  root.querySelectorAll<HTMLButtonElement>("[data-map]").forEach(b => b.addEventListener("click", () => { root.querySelectorAll("[data-map]").forEach(x => x.classList.toggle("on", x === b)); saveOpt("map", b.dataset.map!); }));
  root.querySelectorAll<HTMLElement>("[data-opt]").forEach(group => group.querySelectorAll<HTMLButtonElement>(".iy-chip").forEach(b => b.addEventListener("click", () => { group.querySelectorAll(".iy-chip").forEach(x => x.classList.toggle("on", x === b)); saveOpt(group.dataset.opt!, b.dataset.v!); })));
  function saveOpt(k: string, v: string) { const o = loadOptions() as Record<string, unknown>; o[k] = k === "teamSize" ? Number(v) : v; localStorage.setItem(OPT_KEY, JSON.stringify(o)); }
  $("iy-play").addEventListener("click", () => { sfx.ui("click"); startMatch(); });
  $("iy-settings-open").addEventListener("click", renderSettings);
  $("iy-settings-open2").addEventListener("click", () => { $("iy-pause").hidden = true; renderSettings(); });
  $("iy-resume").addEventListener("click", () => setPaused(false));
  $("iy-quit").addEventListener("click", quit);
  $("iy-controls-hint").textContent = touchDevice ? "Left thumb moves · drag right side to look · buttons on the right" : "WASD move · Shift walk · Ctrl crouch · Mouse fire / scope · R reload · E plant/defuse · B buy · Tab scores · 1-3 weapons · G grenade · Z bot orders";
  // a menu backdrop: build the selected map and slowly orbit it
  world = buildWorld(scene, opts.map, settings.graphics.quality); boxes = world.boxes; renderer.toneMappingExposure = world.data.atmosphere.exposure;

  // ── per-frame ──
  const radar = $<HTMLCanvasElement>("iy-radar"), rctx = radar.getContext("2d")!;
  const els = { time: $("iy-time"), phase: $("iy-phase"), sa: $("iy-s-a"), sd: $("iy-s-d"), hp: $("iy-hp"), ar: $("iy-ar"), helm: $("iy-helm"), money: $("iy-money"), gun: $("iy-gun"), ammo: $("iy-ammo"), reserve: $("iy-reserve"), slots: $("iy-slots"), bomb: $("iy-bomb"), scope: $("iy-scope"), cross: $("iy-cross"), progress: $("iy-progress"), pbar: $("iy-progress-bar"), plabel: $("iy-progress-label"), spec: $("iy-spec"), alive: $("iy-alive") };
  let hudTick = 0;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame); clock.run();
    const realDt = Math.min(.25, (now - lastFrame) / 1000); lastFrame = now; const dt = Math.min(.05, realDt); realDtRef = realDt;
    let ps = pad.poll();
    if (ps.connected !== padWas) { padWas = ps.connected; $("iy-touch").hidden = !(playing && touchDevice && !ps.connected); }
    if (!playing) { // menu: orbit camera around the map
      const t = now / 1000 * .06, d = world ? Math.max(...world.data.size) * .55 : 40;
      camera.position.set(Math.cos(t) * d, d * .42, Math.sin(t) * d); camera.lookAt(0, 0, 0); camera.fov = 55; camera.updateProjectionMatrix();
      renderer.clear(); renderer.render(scene, camera);
      modes.padMenu(ps); // [modes] pad navigation for the menu and panels
      return;
    }
    if (ps.pause) setPaused(!paused);
    if (paused) modes.padMenu(ps); // [modes]
    if (paused) { if (net.active) net.tick(now); renderer.clear(); renderer.render(scene, camera); return; }
    now = clock.at(now);

    // gamepad: team orders (d-pad up opens; d-pad / Y / X pick; B closes)
    if (!$("iy-radio").hidden && ps.connected) {
      const d = pad.pressed;
      if (d.has("up")) radioPick(0); else if (d.has("right")) radioPick(1); else if (d.has("y")) radioPick(2); else if (d.has("x")) radioPick(3);
      else if (d.has("down")) radioPick(4); else if (d.has("left")) radioPick(5); else if (ps.b) radioClose();
      for (const k of ["up", "right", "down", "left", "x", "y", "b"]) d.delete(k);
      ps = { ...ps, reload: false, next: false, knife: false, use: false, crouch: false, dpad: { up: false, down: false, left: false, right: false }, b: false };
    } else if (ps.dpad.up && $("iy-buy").hidden && me) radioOpen(true);
    if (me && !me.alive && ps.connected && pad.pressed.has("x") && $("iy-radio").hidden) tryTakeover(); // X / Square while spectating
    if (me && !me.alive && ps.connected && pad.pressed.has("y") && $("iy-radio").hidden && !modes.cinematic) nextSpec();
    // gamepad: buy menu navigation
    if (!$("iy-buy").hidden && ps.connected) {
      const items = buyItems(), cols = 6;
      if (ps.dpad.down) buyFocus = Math.min(items.length - 1, buyFocus + 1); if (ps.dpad.up) buyFocus = Math.max(0, buyFocus - 1);
      if (ps.dpad.right) buyFocus = Math.min(items.length - 1, buyFocus + 3); if (ps.dpad.left) buyFocus = Math.max(0, buyFocus - 3);
      if (ps.a) items[buyFocus]?.click(); if (ps.b || ps.buy) closePanel("iy-buy"); focusBuy(); void cols;
    } else if (ps.buy) openBuy();
    if (ps.scores) { if ($("iy-board").hidden) showBoard(false); } else if (ps.connected && !ended && !$("iy-board").hidden && !keys.has("Tab")) closePanel("iy-board");

    modes.frame(now, ps); // [modes] killcam recorder
    if (net.active) net.tick(now); else if (!modes.tick(now, dt)) match.tick(now, actors); // [modes] non-bomb modes run their own rules
    const phase = match.phase, frozen = phase === "freeze";

    // fixed 60 Hz simulation: the game runs at the same speed whatever the frame rate
    const sub = Math.max(1, Math.min(15, Math.ceil(realDt / (1 / 60) - .01))), h = realDt / sub;
    for (let k = 0; k < sub; k++) simulate(h, now - (sub - 1 - k) * h * 1000, k === 0, ps, frozen, phase);


    // bomb beeps + blinking
    if (phase === "planted" && match.bomb) {
      const left = (match.bomb.explodesAt - now) / 1000, interval = Math.max(.12, Math.min(1, left / 40)) * 1000;
      if (now - lastBeep > interval) { lastBeep = now; sfx.beep(soundAt(new THREE.Vector3(match.bomb.x, 0, match.bomb.z)), left < 10); const led = bombObj?.getObjectByName("led") as THREE.Mesh | undefined; if (led) { led.visible = true; setTimeout(() => (led.visible = false), 90); } }
    }

    // ── camera ──
    const watch = me.alive ? me : actors.filter(a => a.team === me.team && a.alive && a !== me)[specTarget] ?? actors.find(a => a.alive && a !== me) ?? me;
    if (modes.camera(camera, now)) { /* [modes] killcam / round replay drives the camera */ } else if (watch === me) {
      const footY = me.body.pos.y; if (Math.abs(footY - camFootY) > .6 || !me.body.grounded) camFootY = footY; else camFootY += (footY - camFootY) * Math.min(1, dt * 14);
      const dip = Math.max(0, 1 - (now - me.body.landedAt) / 220) * landDip;
      camera.position.set(me.body.pos.x, camFootY + me.body.eye - dip, me.body.pos.z);
      const so = me.weapon.sprayNow(now); viewKick.x += (so[0] * .5 - viewKick.x) * Math.min(1, dt * 30); viewKick.y += (-so[1] * .5 - viewKick.y) * Math.min(1, dt * 30);
      camera.rotation.set(player.pitch + punch.x + viewKick.x, player.yaw + punch.y + viewKick.y, 0);
    } else { // spectate: follow their eyes
      const e = eyeOf(watch); camera.position.lerp(e, Math.min(1, dt * 12)); camera.rotation.set(watch.pitch, watch.yaw, 0);
    }
    const zoom = scopeLevel && me.weapon.spec.scope ? me.weapon.spec.scope.zoom[scopeLevel - 1] : adsHeld ? me.weapon.spec.adsZoom : 1;
    const targetFov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(settings.fov) / 2) / zoom));
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 18); camera.updateProjectionMatrix();

    chars.sync(actors, dt, now, watch, modes.ffa ? undefined : me.team); // [modes] no teammates in FFA
    vm.hidden = !me.alive || scopeLevel > 0 || watch !== me || modes.cinematic;
    vm.update(dt, now, me.body.speed2d() / Math.max(.1, me.weapon.spec.maxSpeed), me.body.grounded, me.weapon.reloadProgress(performance.now()), adsHeld && !scopeLevel ? 1 : 0);
    fx.update(now); updateNums(now);
    renderer.clear(); renderer.render(scene, camera); vm.render(renderer);

    // ── HUD ──
    if (now - hudTick > 66) { hudTick = now; updateHud(now, watch); }
    const spread = inaccuracy(me.weapon.spec, me.body.speed2d() / me.weapon.spec.maxSpeed, me.body.crouch > .5, !me.body.grounded, scopeLevel > 0);
    els.cross.style.setProperty("--gap", `${4 + Math.min(40, spread * 900) + me.weapon.sprayHeat(now) * 1.4}px`);
    els.cross.hidden = scopeLevel > 0 || !me.alive || me.weapon.spec.slot === "melee" && false;
    els.scope.hidden = !(scopeLevel > 0 && me.alive);
    if (match.planting?.by === me || match.defusing?.by === me) {
      const job = match.planting ?? match.defusing!, total = match.planting ? RULES.plantTime : me.kit ? RULES.defuseKit : RULES.defuse;
      els.progress.hidden = false; els.plabel.textContent = match.planting ? "PLANTING" : "DEFUSING"; els.pbar.style.width = `${(1 - (job.endsAt - now) / (total * 1000)) * 100}%`;
    } else els.progress.hidden = true;
  };
  function simulate(dt: number, now: number, first: boolean, ps: ReturnType<Pad["poll"]>, frozen: boolean, phase: Match["phase"]) {
    // ── local player ──
    if (me.alive) {
      const padSpeed = (settings as FpsSettings & { padSpeed?: number }).padSpeed ?? 3.6;
      if (ps.connected && (ps.lookX || ps.lookY)) {
        // light aim assist: slow the stick when the crosshair is near an enemy
        let assist = 1; const fwd = aimDir(player.yaw, player.pitch);
        for (const a of actors) if (a.alive && a.team !== me.team) { const to = eyeOf(a).sub(camera.position).normalize(); if (fwd.dot(to) > .995 && canSee(camera.position, eyeOf(a), boxes)) assist = .55; }
        if (first) look(ps.lookX * padSpeed * 260 * realDtRef * assist, ps.lookY * padSpeed * 200 * realDtRef * assist, .0022); // controller speed is its own setting, not tied to mouse sensitivity
      }
      if (ps.ads && !me.weapon.spec.scope) adsHeld = true; else if (ps.connected && !ps.ads && !me.weapon.spec.scope && !keys.size) adsHeld = adsHeld && !ps.connected;
      if (first && pad.pressed.has("lt") && me.weapon.spec.scope) toggleScope();
      if (first) { if (ps.reload) reload(me); if (ps.next) cycle(1); if (ps.knife) equip(me, "melee"); }
      if (first && ps.nade) { const k = NADES.find(n => me.nades[n]); if (k) throwNade(me, k, now); }
      const kb = (c: string) => keys.has(c);
      const input: MovementInput = {
        moveX: frozen ? 0 : THREE.MathUtils.clamp((kb(settings.bindings.right) ? 1 : 0) - (kb(settings.bindings.left) ? 1 : 0) + ps.moveX + touch.x, -1, 1),
        moveZ: frozen ? 0 : THREE.MathUtils.clamp((kb(settings.bindings.forward) ? 1 : 0) - (kb(settings.bindings.back) ? 1 : 0) - ps.moveY - touch.y, -1, 1),
        walk: kb("ShiftLeft") || kb("ShiftRight") || ps.walk, crouch: kb("ControlLeft") || kb("KeyC") || ps.crouch || touch.crouch,
        jump: !frozen && (kb(settings.bindings.jump) || ps.jump || touch.jump),
      };
      const scoped = scopeLevel > 0;
      const maxSpeed = me.weapon.spec.maxSpeed * (scoped ? .6 : 1);
      me.body.update(dt, player.wish(input), input, maxSpeed, now);
      // recoil recovery
      const recover = Math.min(1, dt * (fireHeld || touch.fire || ps.fire ? 3 : 9)); punch.multiplyScalar(1 - recover);
      me.yaw = player.yaw; me.pitch = player.pitch;
      // fire
      const wantFire = (fireHeld || touch.fire || ps.fire) && !frozen && $("iy-buy").hidden;
      if (wantFire && (me.weapon.spec.automatic || !firedThisPress)) { if (shoot(me, now, scoped)) firedThisPress = true; }
      if (!(fireHeld || touch.fire || ps.fire)) firedThisPress = false;
      // use: plant / defuse / pick up bomb
      const using = kb("KeyE") || touch.use || ps.use;
      const site = world!.data.sites.find(s => inRect(me.body.pos, s.rect));
      if (using && me.hasBomb && site && me.body.grounded && me.body.speed2d() < .5) match.beginPlant(me, site.name, now); else match.cancelPlant(me);
      if (using && phase === "planted" && match.bomb && me.team === "defend" && Math.hypot(me.body.pos.x - match.bomb.x, me.body.pos.z - match.bomb.z) < 1.5) match.beginDefuse(me, now); else match.cancelDefuse(me);
      if (droppedBomb && me.team === "attack" && me.body.pos.distanceTo(droppedBomb.clone().setY(me.body.pos.y)) < 1.1) { me.hasBomb = true; droppedBomb = undefined; bombObj?.removeFromParent(); bombObj = undefined; center("YOU PICKED UP THE BOMB", 1500); }
      // footsteps (yours are quieter)
      footsteps(me, now);
    }

    // ── bots ──
    roundNoises = roundNoises.filter(n => now - n.at < 600);
    const botWorld: BotWorld = { map: world!.data, nav: nav!, actors, match, now, boxes, noises: roundNoises,
      bombPos: match.bomb ? new THREE.Vector3(match.bomb.x, 0, match.bomb.z) : undefined, droppedBomb };
    for (const b of brains) {
      const a = b.actor;
      if (!a.alive) continue;
      // smoke blocks bot vision: if their target is behind smoke, forget it
      if (b.target && !seeThroughSmoke(eyeOf(a), eyeOf(b.target))) { b.target = undefined; b.state = "hunt"; }
      const input = think(b, botWorld, dt);
      if (frozen) { input.moveX = input.moveZ = 0; }
      const v = new THREE.Vector3(input.moveX, 0, -input.moveZ); if (v.lengthSq() > 1) v.normalize(); v.applyAxisAngle(new THREE.Vector3(0, 1, 0), a.yaw);
      a.body.update(dt, v, input, a.weapon.spec.maxSpeed, now);
      if (b.trigger && !frozen && (a.weapon.spec.automatic || a.weapon.sinceShot(now) > a.weapon.spec.fireMs + 40)) shoot(a, now, Boolean(a.weapon.spec.scope));
      if (b.wantsReload && !b.target) { reload(a); b.wantsReload = false; }
      if (a.team === "attack" && droppedBomb && a.body.pos.distanceTo(droppedBomb.clone().setY(a.body.pos.y)) < 1.1) { a.hasBomb = true; droppedBomb = undefined; bombObj?.removeFromParent(); bombObj = undefined; }
      // bots throw a nade now and then when they hear but can't see an enemy
      if (!b.target && b.lastKnown && Math.random() < dt * .08) { const k = NADES.find(n => a.nades[n]); if (k) { a.pitch = .25; throwNade(a, k, now); } }
      footsteps(a, now);
    }
    updateNades(dt, now);
  }
  const nadeLog: { kind: NadeKind; p: [number, number, number] }[] = [];
  let numMs = 900; const numLog: { v: number; total: number; head: boolean; kill: boolean }[] = [];
  const stepLog: { id: number; surf: sfx.Surface; rx?: number; rz?: number; occluded?: boolean }[] = [];
  let realDtRef = 1 / 60; let camFootY = 0; const landDip = .045; const viewKick = new THREE.Vector2();
  function footsteps(a: Actor, now: number) {
    const sp = a.body.speed2d(); if (!a.body.grounded || sp < 3.2 || a.body.crouch > .5) return; // walking/crouching is silent, like CS
    const last = stepAt.get(a.id) ?? 0; if (now - last < 330) return; stepAt.set(a.id, now);
    const surf = surfaceUnder(a), where = a === me ? undefined : soundAt(a.body.pos, true);
    if (a !== me) sfx.step(where, true, surf); else sfx.step(undefined, false, surf);
    if (import.meta.env.DEV) { stepLog.push({ id: a.id, surf, rx: where?.rx, rz: where?.rz, occluded: where?.occluded }); if (stepLog.length > 200) stepLog.shift(); }
    roundNoises.push({ pos: a.body.pos.clone(), at: now, team: a.team });
  }
  function updateHud(now: number, watch: Actor) {
    const phase = match.phase, t = phase === "freeze" ? match.timeLeft(now) : phase === "live" ? match.timeLeft(now) : phase === "planted" ? match.timeLeft(now) : 0;
    els.time.textContent = phase === "planted" ? "◉ " + fmt(t) : fmt(t); els.time.classList.toggle("hot", phase === "planted" || (phase === "live" && t < 15));
    els.phase.textContent = phase === "freeze" ? "BUY PHASE" : phase === "live" ? `ROUND ${match.round}` : phase === "planted" ? "BOMB PLANTED" : phase === "over" ? "ROUND OVER" : "MATCH OVER";
    els.sa.textContent = String(match.score[me.team]); els.sd.textContent = String(match.score[me.team === "attack" ? "defend" : "attack"]);
    els.sa.className = `t-${me.team}`; els.sd.className = `t-${me.team === "attack" ? "defend" : "attack"}`;
    const dots = (team: Team) => actors.filter(a => a.team === team).map(a => `<i class="${a.alive ? "" : "x"}"></i>`).join("");
    els.alive.innerHTML = `<div class="t-${me.team}">${dots(me.team)}</div><div class="t-${me.team === "attack" ? "defend" : "attack"}">${dots(me.team === "attack" ? "defend" : "attack")}</div>`;
    const w = watch.weapon;
    els.hp.textContent = String(Math.ceil(watch.health)); els.hp.classList.toggle("low", watch.health <= 25);
    els.ar.textContent = String(Math.ceil(watch.armor)); els.helm.textContent = watch.helmet ? "⛑" : "";
    els.money.textContent = `$${watch.money}`;
    els.gun.textContent = w.spec.name.toUpperCase();
    els.ammo.textContent = w.spec.slot === "melee" ? "—" : w.reloading ? "···" : String(w.ammo); els.ammo.classList.toggle("low", w.ammo <= Math.ceil(w.spec.magazine * .2) && w.spec.slot !== "melee");
    els.reserve.textContent = w.spec.slot === "melee" ? "" : `/ ${w.reserve}`;
    els.slots.innerHTML = [watch.primary && `<span class="${watch.slot === "primary" ? "on" : ""}">1 ${weapons[watch.primary].name}</span>`, `<span class="${watch.slot === "secondary" ? "on" : ""}">2 ${weapons[watch.secondary].name}</span>`, `<span class="${watch.slot === "melee" ? "on" : ""}">3 Knife</span>`,
      ...NADES.filter(n => watch.nades[n]).map(n => `<span>${{ he: "HE", flash: "FLASH", smoke: "SMOKE", molotov: "FIRE" }[n]} ×${watch.nades[n]}</span>`)].filter(Boolean).join("");
    els.bomb.hidden = !watch.hasBomb;
    els.spec.hidden = me.alive; if (!me.alive) els.spec.innerHTML = `SPECTATING <b>${esc(watch.name)}</b> · ${touchDevice ? "tap SWAP" : pad.state.connected ? "Y" : "Space"} for next`;
    const tk = takeoverTarget(), tkEl = $("iy-takeover"), tkBtn = $("iy-touch-takeover");
    tkEl.hidden = !tk || (touchDevice && !pad.state.connected); tkBtn.hidden = !tk || !touchDevice;
    if (tk) { const key = pad.state.connected ? "<kbd>X</kbd>" : "<kbd>E</kbd>"; tkEl.innerHTML = `Press ${key} to take control of <b>${esc(tk.name)}</b>`; tkBtn.textContent = `TAKE CONTROL · ${tk.name.toUpperCase()}`; }
    drawRadar(watch); modes.hud(now); lineupHud(); // [modes]
  }
  function drawRadar(watch: Actor) {
    const d = world!.data, [w, h] = d.size, S = 220, scale = S / Math.max(w, h) * 1.0, c = rctx;
    c.clearRect(0, 0, S, S); c.save(); c.translate(S / 2, S / 2); c.rotate(watch.yaw); c.scale(scale, scale); c.translate(-watch.body.pos.x, -watch.body.pos.z);
    c.fillStyle = "rgba(20,22,24,.55)"; c.fillRect(-w / 2, -h / 2, w, h);
    c.fillStyle = "rgba(190,170,130,.75)"; for (const b of boxes) if (b.maxY - b.minY > 1.2 && b.minY < .5) c.fillRect(b.minX, b.minZ, b.maxX - b.minX, b.maxZ - b.minZ);
    c.font = "bold 7px sans-serif"; c.textAlign = "center"; c.fillStyle = "rgba(230,80,60,.9)";
    for (const s of d.sites) { const [x0, x1, z0, z1] = s.rect as Rect; c.strokeStyle = "rgba(230,80,60,.6)"; c.lineWidth = .4; c.strokeRect(x0, z0, x1 - x0, z1 - z0); c.save(); c.translate((x0 + x1) / 2, (z0 + z1) / 2); c.rotate(-watch.yaw); c.fillText(s.name, 0, 2.5); c.restore(); }
    for (const a of actors) {
      if (!a.alive) continue;
      const spotted = a.team !== me.team && actors.some(m => m.team === me.team && m.alive && canSee(eyeOf(m), eyeOf(a), boxes) && seeThroughSmoke(eyeOf(m), eyeOf(a)));
      if (a.team !== me.team && !spotted) continue;
      c.fillStyle = a === watch ? "#fff" : a.team === me.team ? "#6fc3ff" : "#ff5a4a"; c.beginPath(); c.arc(a.body.pos.x, a.body.pos.z, a === watch ? 1.3 : 1.1, 0, 7); c.fill();
      if (a.hasBomb) { c.strokeStyle = "#ffcc33"; c.lineWidth = .5; c.stroke(); }
    }
    if (match.bomb || droppedBomb) { const p = match.bomb ?? droppedBomb!; c.fillStyle = "#ffcc33"; c.fillRect(p.x - 1, p.z - 1, 2, 2); }
    c.restore();
    c.strokeStyle = "rgba(255,255,255,.18)"; c.strokeRect(.5, .5, S - 1, S - 1);
  }
  const inRect = (p: { x: number; z: number }, r: Rect) => p.x > r[0] && p.x < r[1] && p.z > r[2] && p.z < r[3];
  void rayBoxes;

  // online play (net-iy.ts): the server simulates; these hooks let it drive the HUD, feed and effects
  const net = new NetIy({ root, actors: () => actors, me: () => me, match: () => match, player: () => player, equip, onKill, onHurt, hitMarker, onMatchEvent, center,
    flash: secs => flash(secs, clock.now()), throwNade: (a, k) => throwNade(a, k, clock.now()), using: () => keys.has("KeyE") || touch.use,
    remoteShot: (a, ends, w) => { const now = clock.now(), spec = weapons[w]; for (const e of ends) if (spec.slot !== "melee") { fx.tracer(eyeOf(a), e, now); fx.impact(e, undefined, now); } sfx.gunshot(spec.slot === "melee" ? "knife" : w === "awp" || w === "ssg" ? "sniper" : w === "nova" ? "shotgun" : w === "ranger50" ? "deagle" : spec.sound, soundAt(a.body.pos)); },
    setDroppedBomb: p => { if (match?.bomb) return; if (p && !droppedBomb?.equals(p)) { droppedBomb = p; placeBombModel(p, false); } else if (!p && droppedBomb) { droppedBomb = undefined; bombObj?.removeFromParent(); bombObj = undefined; } },
    takeover: (h, b) => applyTakeover(h, b), onDamage: (by, v, dmg) => { if (by.team !== v.team) pstat(creditFor(by)).dmg += dmg; },
    startOnline: s => { root.querySelectorAll<HTMLElement>(".iy-panel").forEach(p => (p.hidden = true)); startMatch(s); }, quit });
  const onRanked = (e: Event) => { rankedResult = (e as CustomEvent<{ from: number; to: number }>).detail; };
  window.addEventListener("iy:ranked-result", onRanked);
  show("menu");
  raf = requestAnimationFrame(frame);
  // test hook for the automated QA (dev builds only)
  if (import.meta.env.DEV) (window as unknown as { __iy: unknown }).__iy = {
    radio: (i: number) => { radioOpen(); radioPick(i); },
    get orders() { return brains.map(b => b.order?.kind ?? null); },
    get state() { return { playing, phase: match?.phase, round: match?.round, score: match?.score, me: me && { alive: me.alive, hp: me.health, money: me.money, pos: me.body.pos.toArray(), team: me.team, gun: me.weapon.spec.id }, alive: actors.filter(a => a.alive).length, bots: brains.map(b => ({ team: b.actor.team, state: b.state, alive: b.actor.alive, pos: b.actor.body.pos.toArray().map(n => +n.toFixed(1)) })) }; },
    look: (yaw: number, pitch: number) => { player.yaw = yaw; player.pitch = pitch; },
    buy: (id: WeaponId | Gear) => buy(me, id), start: startMatch, skipFreeze: () => { if (match) match.phaseEnds = clock.now(); }, resetBuyTime: () => { if (match) match.roundStarted = clock.now(); },
    fire: (v: boolean) => { fireHeld = v; firedThisPress = false; }, key: (code: string, down: boolean) => (down ? keys.add(code) : keys.delete(code)),
    teleport: (x: number, z: number, y = 0) => me.body.pos.set(x, y, z), god: () => { me.health = 99999; },
    surface: () => surfaceUnder(me), stepLog,
    takeover: () => tryTakeover(), get tk() { return { target: takeoverTarget()?.name ?? null, controlling: origMe ? me.name : null, meId: me.id, origKills: origMe?.kills ?? null, round: match.round, phase: match.phase }; },
    radioOpen: () => radioOpen(), radioVisible: () => !$("iy-radio").hidden,
    lineups: () => lineups.map(l => ({ name: l.name, kind: l.kind, stand: l.stand, target: l.target, lands: l.lands, yaw: l.yaw, pitch: l.pitch })), setLineups, nadeLog,
    give: (k: NadeKind, n = 1) => { me.nades[k] = n; }, throwNade: (k: NadeKind) => throwNade(me, k, clock.now()), fires: () => fires.map(f => f.pos.toArray()), actorAt: (id: number, x: number, z: number, y = 0) => { const a = actors.find(q => q.id === id); a?.body.pos.set(x, y, z); return Boolean(a); },
    get actors() { return actors.map(a => ({ id: a.id, name: a.name, team: a.team, alive: a.alive, hp: a.health, kills: a.kills, deaths: a.deaths, pos: a.body.pos.toArray() })); },
    feed: () => [...feed.children].map(r => (r as HTMLElement).innerText), nums: () => nums.map(n => n.el.textContent), numLog, slowNums: (ms: number) => { numMs = ms; },
    spray: () => me.weapon.sprayNow(clock.now()),
  };
  if (import.meta.env.DEV) { const t = modes.testHooks(), w = window as unknown as { __iy: object }; Object.defineProperties(w.__iy, Object.getOwnPropertyDescriptors(t)); } // [modes]
  stop = () => {
    window.removeEventListener("iy:ranked-result", onRanked); cancelAnimationFrame(raf); ro.disconnect(); modes.dispose(); delete document.body.dataset.iyActive;
    document.removeEventListener("mousemove", onMouseMove); document.removeEventListener("mousedown", onMouseDown); document.removeEventListener("mouseup", onMouseUp);
    document.removeEventListener("keydown", onKeyDown); document.removeEventListener("keyup", onKeyUp); document.removeEventListener("pointerlockchange", onLockChange); window.removeEventListener("blur", onBlur);
    document.removeEventListener("visibilitychange", onHide); renderer.domElement.removeEventListener("webglcontextlost", onPicture); renderer.domElement.removeEventListener("webglcontextrestored", onPicture);
    document.exitPointerLock?.(); world?.dispose(); renderer.dispose();
  };
}

// keep the old export name used by the classic UI's settings import
export { WeaponState };
