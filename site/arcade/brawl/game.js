// Bottle Brawl: 2-4 players in the Copper Pot saloon, online by room code. Throw bottles, dodge-roll through
// them, shove with a roll, grab the whiskey for a heart. Most knockouts in two minutes (or first to 7) wins.
// The authority server runs the match; this page predicts your own moves and draws everyone else 100 ms behind.
import { boot, makeInput, makeCanvas, loop, sfx, rand, clamp, coarse, onAway } from '../kit.js';
import { B, CIRCLES, BOXES, move, unpackP } from '../mp/brawl-sim.js';
import { lobby, COLORS } from '../mp/net.js';

const app = boot({ music: 'brawl' });
const cv = document.getElementById('c');
const portrait = () => innerHeight > innerWidth * 1.05;
const view = makeCanvas(cv, () => portrait() ? [640, 1040] : [1040, 690]);
const input = makeInput(
  { up: ['ArrowUp', 'KeyW'], down: ['ArrowDown', 'KeyS'], left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], fire: ['Space', 'KeyJ'], dash: ['ShiftLeft', 'ShiftRight', 'KeyK'], ok: ['Enter'], back: ['Escape'] },
  { fire: [7, 0, 5], dash: [1, 6, 4], ok: [0, 9], back: [1], up: ['up'], down: ['down'], left: ['left'], right: ['right'] },
);

/* ---------------------------------------------------------------- state */
const G = { state: 'lobby', you: 0, players: [], me: null, err: { x: 0, y: 0 }, aim: 0, mouseAim: null, mouseT: -9, fx: [], feed: [], shake: 0, flash: 0, count: 0, time: B.TIME, lastSnap: null, banner: null, t: 0, swing: 0 };
window.__brawl = G;
const nameOf = id => G.players.find(p => p.id === id)?.name ?? 'Someone';
const slotOf = id => G.players.find(p => p.id === id)?.slot ?? 0;

const L = lobby({
  game: 'brawl', title: 'Bottle Brawl', sub: 'The Copper Pot · 2–4 players',
  blurb: 'Two minutes, a bar full of empties and your friends. Most knockouts wins. Roll through a bottle and it misses.',
  controls: coarse() ? [['Move', 'left thumb, anywhere'], ['Throw', 'drag right thumb to aim, let go'], ['Roll', 'the ROLL button']]
    : [['Keys', 'WASD move · mouse aim · click / Space throw · Shift roll'], ['Pad', 'left stick move · right stick aim · RT throw · B roll']],
  resultLine: r => `${r.score} KO · ${r.hits} hit${r.hits === 1 ? '' : 's'}`,
  onStart(m, net) {
    G.net = net; G.you = m.you; G.players = m.players; G.state = 'play'; G.me = null; G.fx = []; G.feed = []; G.banner = null; G.count = 3; G.time = B.TIME;
    app.music('brawl');
  },
  onSnap(m) { snap(m); },
  onEnd(m) { G.state = 'over'; const w = m.results[0]; G.banner = { text: w.id === G.you ? 'You run the saloon' : `${w.name} runs the saloon`, t: 0 }; sfx.tone(392, .5, 'triangle', .2); sfx.tone(523, .7, 'triangle', .18, 0, .18); },
  onRoom(m) { G.players = m.players; },
  onLeave() { G.state = 'lobby'; G.net = null; },
});

/* ---------------------------------------------------------------- net: snapshots, prediction, events */
function snap(m) {
  G.lastSnap = m; G.count = m.count; G.time = m.time;
  const mine = m.ps.find(r => r[0] === G.you);
  if (mine) {
    const s = unpackP(mine);
    const before = G.me ? { x: G.me.x + G.err.x, y: G.me.y + G.err.y } : null;
    const me = Object.assign(G.me || {}, s);
    if (m.count <= 0) for (const [, row] of G.net.pending) move(me, decode(row), 1 / 60);
    G.me = me;
    if (before) { const ex = before.x - me.x, ey = before.y - me.y; if (Math.hypot(ex, ey) < 60) { G.err.x = ex; G.err.y = ey; } else G.err.x = G.err.y = 0; }
  }
  for (const e of m.ev) event(e);
}
const decode = k => ({ mx: k[0], my: k[1], a: k[2], fire: k[3] === 1, dash: k[4] === 1 });

function feed(text, slot) { G.feed.unshift({ text, slot, t: 0 }); G.feed.length = Math.min(G.feed.length, 4); }
function event(e) {
  const me = e.id === G.you;
  switch (e.e) {
    case 'go': sfx.tone(880, .5, 'triangle', .22); sfx.tone(1318, .6, 'sine', .12, 0, .05); G.banner = { text: 'Brawl!', t: 0, short: true }; break;
    case 'throw': if (!me) whoosh(.12); break;
    case 'break': shatter(e.x, e.y, 9); glass(.7); break;
    case 'hit': shatter(e.x, e.y, 14); glass(1); thud(); if (me) { G.shake = 10; G.flash = .35; } if (e.by === G.you) sfx.tone(660, .08, 'square', .08); break;
    case 'dodge': for (let i = 0; i < 6; i++) G.fx.push({ k: 'puff', x: e.x, y: e.y, vx: rand(-60, 60), vy: rand(-60, 60), t: 0, life: .4 }); whoosh(.18); break;
    case 'ko': {
      thud(1.4); sfx.noise(.6, .4, 300, 1, 'lowpass', .05);
      const p = G.players.find(p => p.id === e.id);
      feed(`${nameOf(e.by)} laid out ${e.id === G.you ? 'you' : nameOf(e.id)}`, slotOf(e.by));
      if (me) { G.shake = 16; G.banner = { text: 'Laid out', t: 0, short: true }; }
      if (e.by === G.you) { G.banner = { text: `Flattened ${p?.name ?? ''}`, t: 0, short: true }; sfx.tone(523, .12, 'square', .1); sfx.tone(784, .2, 'square', .1, 0, .1); }
      break;
    }
    case 'whiskey': sfx.tone(1568, .15, 'sine', .1); sfx.tone(2093, .2, 'sine', .08, 0, .08); break;
    case 'drink': sfx.tone(196, .12, 'triangle', .18, 80); sfx.tone(262, .15, 'triangle', .14, 80, .1); if (me) G.banner = { text: '+1 heart', t: 0, short: true }; break;
    case 'shove': thud(.6); break;
    case 'left': feed(`${e.name} left the saloon`, 0); break;
  }
}
const whoosh = v => sfx.noise(.16, v, 1800, 1.2, 'bandpass', 0, -1200);
const glass = v => { sfx.noise(.25, .28 * v, 5200, 3, 'highpass'); sfx.tone(rand(2400, 3400), .09, 'triangle', .05 * v); sfx.tone(rand(3600, 4400), .07, 'sine', .04 * v, 0, .03); };
const thud = (v = 1) => { sfx.tone(90, .18, 'sine', .3 * v, -40); sfx.noise(.12, .25 * v, 400, 1, 'lowpass'); };
function shatter(x, y, n) {
  for (let i = 0; i < n; i++) { const a = rand(0, 7), s = rand(60, 260); G.fx.push({ k: 'shard', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r: rand(0, 7), vr: rand(-12, 12), t: 0, life: rand(.4, .8), c: Math.random() < .7 ? '#7fb36a' : '#c9e3b8' }); }
  G.fx.push({ k: 'splash', x, y, t: 0, life: 2.5, r: rand(10, 18) });
}

/* ---------------------------------------------------------------- camera: world <-> screen (portrait turns the room) */
let M = new DOMMatrix(), Minv = new DOMMatrix();
function camera() {
  const { W, H } = view, rot = portrait();
  const ww = rot ? B.H : B.W, wh = rot ? B.W : B.H, top = 108, bottom = coarse() ? (rot ? 170 : 40) : 52;
  const s = Math.min((W - 16) / ww, (H - top - bottom) / wh);
  const cx = W / 2, cy = top + (H - top - bottom) / 2;
  M = new DOMMatrix().scale(view.s * view.dpr).translate(cx, cy).rotate(rot ? 90 : 0).scale(s).translate(-B.W / 2, -B.H / 2);
  Minv = M.inverse();
  G.rot = rot; G.camS = s;
}
G.screenOf = (x, y) => { const p = M.transformPoint(new DOMPoint(x, y)); return { x: p.x / view.dpr, y: p.y / view.dpr }; };
const toWorld = (clientX, clientY) => { const p = Minv.transformPoint(new DOMPoint(clientX * view.dpr, clientY * view.dpr)); return { x: p.x, y: p.y }; };
// screen-space direction -> world direction
const sdir = (x, y) => G.rot ? [y, -x] : [x, y];

/* ---------------------------------------------------------------- pointer + touch */
const T = { move: null, aim: null, dashBtn: { x: 0, y: 0, r: 46 }, fire: false, dash: false };
cv.addEventListener('pointermove', e => {
  if (e.pointerType === 'mouse') { G.mouseAim = toWorld(e.clientX, e.clientY); G.mouseT = G.t; input.last = 'mouse'; }
  else touchMove(e);
});
cv.addEventListener('pointerdown', e => {
  e.preventDefault();
  if (e.pointerType === 'mouse') { G.mouseAim = toWorld(e.clientX, e.clientY); G.mouseT = G.t; input.last = 'mouse'; if (e.button === 2) T.dash = true; else T.fire = true; return; }
  input.last = 'touch';
  const sx = e.clientX / view.s, sy = e.clientY / view.s, db = T.dashBtn;
  if (Math.hypot(sx - db.x, sy - db.y) < db.r + 10) { T.dash = true; return; }
  try { cv.setPointerCapture(e.pointerId); } catch { }
  if (sx < view.W / 2) T.move = { id: e.pointerId, x0: sx, y0: sy, x: sx, y: sy };
  else T.aim = { id: e.pointerId, x0: sx, y0: sy, x: sx, y: sy, dragged: false };
});
function touchMove(e) {
  const sx = e.clientX / view.s, sy = e.clientY / view.s;
  if (T.move?.id === e.pointerId) { T.move.x = sx; T.move.y = sy; }
  if (T.aim?.id === e.pointerId) { T.aim.x = sx; T.aim.y = sy; if (Math.hypot(sx - T.aim.x0, sy - T.aim.y0) > 16) T.aim.dragged = true; }
}
const lift = e => {
  if (T.move?.id === e.pointerId) T.move = null;
  if (T.aim?.id === e.pointerId) { if (T.aim.dragged) G.touchAim = Math.atan2(...sdir(T.aim.x - T.aim.x0, T.aim.y - T.aim.y0).reverse()); else G.touchAim = null; T.aim = null; T.fire = true; }
};
cv.addEventListener('pointerup', lift); cv.addEventListener('pointercancel', lift);
// no steps are made in a hidden tab, and the server repeats the last one until the next: make that one standing still
onAway(() => { T.move = T.aim = null; if (document.hidden && G.state === 'play' && G.net) { G.net.input([0, 0, G.aim, 0, 0]); G.net.flush(); } });

// nearest rival roughly where you're facing (keyboard / pad / touch get a little help, mouse aims raw)
function assist(a, cone = .45) {
  const me = G.me; if (!me) return a;
  let best = null, bd = 1e9;
  for (const o of others()) {
    if (o.ko > 0) continue;
    const oa = Math.atan2(o.y - me.y, o.x - me.x), d = Math.hypot(o.x - me.x, o.y - me.y), da = Math.abs(Math.atan2(Math.sin(oa - a), Math.cos(oa - a)));
    if (da < cone && d < 700 && da * 400 + d < bd) { bd = da * 400 + d; best = oa; }
  }
  return best ?? a;
}

/* ---------------------------------------------------------------- update */
function update(dt, first) {
  G.t += dt;
  if (L.visible) { // lobby: pad / arrows move focus, A presses
    if (first) {
      if (input.pressed('down') || input.pressed('right')) L.nav('down');
      if (input.pressed('up') || input.pressed('left')) L.nav('up');
      if (input.pressed('ok')) L.nav('ok');
      if (input.last === 'pad' && input.pressed('back')) L.nav('back');
    }
    T.fire = T.dash = false; tickFx(dt); return;
  }
  if (G.state !== 'play' || !G.net) { tickFx(dt); return; }
  // movement vector, screen space
  let mx = 0, my = 0;
  if (input.down('left')) mx -= 1; if (input.down('right')) mx += 1; if (input.down('up')) my -= 1; if (input.down('down')) my += 1;
  const st = input.stick; if (Math.hypot(st.x, st.y) > .2) { mx = st.x; my = st.y; }
  if (T.move) { const dx = T.move.x - T.move.x0, dy = T.move.y - T.move.y0, d = Math.hypot(dx, dy); if (d > 6) { const k = Math.min(1, d / 46); mx = dx / d * k; my = dy / d * k; } }
  [mx, my] = sdir(mx, my);
  const ml = Math.hypot(mx, my); if (ml > 1) { mx /= ml; my /= ml; }
  // aim
  const me = G.me;
  if (me) {
    if (G.t - G.mouseT < 3 && G.mouseAim && input.last === 'mouse') G.aim = Math.atan2(G.mouseAim.y - me.y, G.mouseAim.x - me.x);
    else if (Math.hypot(st.rx, st.ry) > .35) { const [ax, ay] = sdir(st.rx, st.ry); G.aim = assist(Math.atan2(ay, ax), .2); }
    else if (T.aim?.dragged) { const [ax, ay] = sdir(T.aim.x - T.aim.x0, T.aim.y - T.aim.y0); G.aim = Math.atan2(ay, ax); }
    else if (ml > .3) G.aim = Math.atan2(my, mx);
  }
  let fire = first && (input.pressed('fire') || T.fire), dash = first && (input.pressed('dash') || T.dash);
  if (fire && me && input.last !== 'mouse' && !(T.aim?.dragged) && G.touchAim == null && Math.hypot(st.rx, st.ry) < .35) G.aim = assist(G.aim);
  if (fire && G.touchAim != null) { G.aim = G.touchAim; G.touchAim = null; }
  if (first) { T.fire = T.dash = false; }
  const playing = G.count <= 0 && me && me.ko <= 0;
  const row = [Math.round(mx * 100) / 100, Math.round(my * 100) / 100, Math.round(G.aim * 1000) / 1000, fire && playing ? 1 : 0, dash && playing ? 1 : 0];
  if (G.net.input(row) && me && G.count <= 0) {
    const rolling = me.dt > 0;
    move(me, decode(row), dt);
    if (!rolling && me.dt > 0) sfx.noise(.22, .2, 700, 1, 'bandpass', 0, -400);
    if (fire && me.ko <= 0 && me.ammo > 0 && me.dt <= 0 && (me.cd ?? 0) <= 0) { G.swing = .22; whoosh(.22); me.cd = B.THROW_CD; }
    me.cd = Math.max(0, (me.cd ?? 0) - dt);
  }
  G.err.x *= .82; G.err.y *= .82;
  G.swing = Math.max(0, G.swing - dt);
  tickFx(dt);
}
function tickFx(dt) {
  for (const f of G.fx) { f.t += dt; if (f.vx !== undefined) { f.x += f.vx * dt; f.y += f.vy * dt; f.vx *= .9; f.vy *= .9; } if (f.vr) f.r += f.vr * dt; }
  G.fx = G.fx.filter(f => f.t < f.life);
  for (const f of G.feed) f.t += dt; G.feed = G.feed.filter(f => f.t < 6);
  if (G.banner) { G.banner.t += dt; if (G.banner.short && G.banner.t > 1.4) G.banner = null; }
  G.shake = Math.max(0, G.shake - dt * 40); G.flash = Math.max(0, G.flash - dt);
}

// everyone but you, interpolated
function others() {
  const s = G.net?.sample(); if (!s) return [];
  const out = [];
  for (const rb of s.b.ps) {
    if (rb[0] === G.you) continue;
    const ra = s.a.ps.find(r => r[0] === rb[0]) || rb, a = unpackP(ra), b = unpackP(rb);
    const k = Math.hypot(b.x - a.x, b.y - a.y) > 120 ? 1 : s.k, da = Math.atan2(Math.sin(b.a - a.a), Math.cos(b.a - a.a));
    out.push({ ...b, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, a: a.a + da * k });
  }
  return out;
}

/* ---------------------------------------------------------------- art */
const floor = document.createElement('canvas');
(function paintRoom() {
  floor.width = B.W * 2; floor.height = B.H * 2;
  const c = floor.getContext('2d'); c.scale(2, 2);
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  c.fillStyle = '#5b3a22'; c.fillRect(0, 0, B.W, B.H);
  const ph = 22;
  for (let y = 0, row = 0; y < B.H; y += ph, row++) {
    let x = -rnd() * 140;
    while (x < B.W) {
      const w = 110 + rnd() * 160, tone = 70 + rnd() * 22;
      c.fillStyle = `hsl(${24 + rnd() * 6}, ${38 + rnd() * 10}%, ${tone * .36}%)`; c.fillRect(x, y, w, ph - 1);
      c.strokeStyle = 'rgba(0,0,0,.18)'; c.lineWidth = .8;
      for (let g = 0; g < 3; g++) { c.beginPath(); const gy = y + 4 + rnd() * (ph - 8); c.moveTo(x + 4, gy); c.bezierCurveTo(x + w * .3, gy + rnd() * 3 - 1.5, x + w * .6, gy - rnd() * 3, x + w - 4, gy + rnd() * 2 - 1); c.stroke(); }
      if (rnd() < .25) { c.fillStyle = 'rgba(30,15,8,.35)'; c.beginPath(); c.ellipse(x + rnd() * w, y + ph / 2, 4 + rnd() * 3, 2.5, 0, 0, 7); c.fill(); }
      c.fillStyle = '#20120a'; c.fillRect(x + 4, y + 4, 1.6, 1.6); c.fillRect(x + 4, y + ph - 6, 1.6, 1.6);
      c.fillRect(x + w - 1, y, 1, ph);
      x += w;
    }
    c.fillStyle = '#26160d'; c.fillRect(0, y + ph - 1, B.W, 1);
  }
  // worn path from the doors to the bar, sawdust
  const g = c.createRadialGradient(480, 340, 40, 480, 340, 420); g.addColorStop(0, 'rgba(240,200,140,.10)'); g.addColorStop(1, 'rgba(0,0,0,.28)');
  c.fillStyle = g; c.fillRect(0, 0, B.W, B.H);
  for (let i = 0; i < 900; i++) { c.fillStyle = `rgba(230,190,120,${rnd() * .12})`; c.fillRect(rnd() * B.W, rnd() * B.H, 1.2, 1.2); }
  // walls: wainscot with trim
  const W0 = B.WALL;
  c.fillStyle = '#2a1810'; c.fillRect(0, 0, B.W, W0); c.fillRect(0, B.H - W0, B.W, W0); c.fillRect(0, 0, W0, B.H); c.fillRect(B.W - W0, 0, W0, B.H);
  c.fillStyle = '#4a2c19';
  for (let x = 0; x < B.W; x += 48) { c.fillRect(x + 4, 4, 40, W0 - 10); c.fillRect(x + 4, B.H - W0 + 6, 40, W0 - 10); }
  for (let y = 0; y < B.H; y += 48) { c.fillRect(4, y + 4, W0 - 10, 40); c.fillRect(B.W - W0 + 6, y + 4, W0 - 10, 40); }
  c.strokeStyle = '#a8763c'; c.lineWidth = 2; c.strokeRect(W0 - 1, W0 - 1, B.W - 2 * W0 + 2, B.H - 2 * W0 + 2);
  // swinging doors, bottom middle
  c.fillStyle = '#120a06'; c.fillRect(436, B.H - W0, 88, W0);
  c.fillStyle = '#7a5030'; c.fillRect(440, B.H - W0 - 4, 38, 10); c.fillRect(482, B.H - W0 - 4, 38, 10);
  c.fillStyle = '#c99a5a'; c.fillRect(440, B.H - W0 - 4, 38, 2); c.fillRect(482, B.H - W0 - 4, 38, 2);
  // windows left/right walls
  for (const y of [150, 450]) { c.fillStyle = '#d9b27a'; c.globalAlpha = .55; c.fillRect(6, y - 24, 14, 48); c.fillRect(B.W - 20, y - 24, 14, 48); c.globalAlpha = 1; }
  // light pools from the windows
  for (const [x, y] of [[40, 150], [40, 450], [920, 150], [920, 450]]) { const lg = c.createRadialGradient(x, y, 4, x, y, 130); lg.addColorStop(0, 'rgba(255,210,140,.16)'); lg.addColorStop(1, 'rgba(255,210,140,0)'); c.fillStyle = lg; c.fillRect(x - 130, y - 130, 260, 260); }
  // props
  for (const b of BOXES) {
    if (b.k === 'bar') {
      c.fillStyle = '#1a0e08'; c.fillRect(b.x - 4, b.y - 2, b.w + 8, b.h + 8);
      c.fillStyle = '#6b3d1f'; c.fillRect(b.x, b.y, b.w, b.h);
      c.fillStyle = '#8a5229'; c.fillRect(b.x, b.y + b.h - 16, b.w, 12);
      c.fillStyle = '#c98f4a'; c.fillRect(b.x, b.y + b.h - 16, b.w, 2);
      c.strokeStyle = '#d9a64a'; c.lineWidth = 3; c.beginPath(); c.moveTo(b.x - 2, b.y + b.h + 6); c.lineTo(b.x + b.w + 2, b.y + b.h + 6); c.stroke(); // brass foot rail
      for (let x = b.x + 14; x < b.x + b.w - 10; x += 19 + rnd() * 16) { // bottles + glasses on the bar
        const t = rnd(); c.fillStyle = t < .4 ? '#3f6b3a' : t < .7 ? '#7a4a1c' : '#2e4f63'; c.beginPath(); c.arc(x, b.y + 14 + rnd() * 10, 5, 0, 7); c.fill();
        c.fillStyle = 'rgba(255,255,255,.35)'; c.beginPath(); c.arc(x - 1.5, b.y + 12 + rnd() * 8, 1.4, 0, 7); c.fill();
      }
    } else if (b.k === 'piano') {
      c.fillStyle = '#140b06'; c.fillRect(b.x - 2, b.y - 2, b.w + 4, b.h + 6);
      c.fillStyle = '#3b2213'; c.fillRect(b.x, b.y, b.w, b.h);
      c.fillStyle = '#efe4cc'; c.fillRect(b.x + 6, b.y + 4, b.w - 12, 12);
      c.fillStyle = '#140b06'; for (let x = b.x + 9; x < b.x + b.w - 8; x += 6) if (((x - b.x) / 6 | 0) % 7 !== 2) c.fillRect(x, b.y + 4, 3, 7);
      c.fillStyle = '#5a3a22'; c.fillRect(b.x + 30, b.y + b.h + 4, 40, 14); // stool
    } else {
      for (let i = 0; i < 2; i++) { const x = b.x + i * 44; c.fillStyle = '#1a0e08'; c.fillRect(x, b.y, 40, b.h); c.fillStyle = '#8a6a3c'; c.fillRect(x + 2, b.y + 2, 36, b.h - 4); c.strokeStyle = '#4a3218'; c.lineWidth = 2; c.beginPath(); c.moveTo(x + 2, b.y + 2); c.lineTo(x + 38, b.y + b.h - 2); c.moveTo(x + 38, b.y + 2); c.lineTo(x + 2, b.y + b.h - 2); c.stroke(); }
    }
  }
  for (const o of CIRCLES) {
    c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.ellipse(o.x + 4, o.y + 6, o.r + 3, o.r + 2, 0, 0, 7); c.fill();
    if (o.k === 'table') {
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + .6, x = o.x + Math.cos(a) * (o.r + 4), y = o.y + Math.sin(a) * (o.r + 4); c.fillStyle = '#2b190e'; c.fillRect(x - 9, y - 9, 18, 18); c.fillStyle = '#6a4224'; c.fillRect(x - 7, y - 7, 14, 14); }
      c.fillStyle = '#3a2212'; c.beginPath(); c.arc(o.x, o.y, o.r, 0, 7); c.fill();
      c.fillStyle = '#7b4a26'; c.beginPath(); c.arc(o.x, o.y, o.r - 3, 0, 7); c.fill();
      c.strokeStyle = 'rgba(40,20,8,.45)'; c.lineWidth = 1; for (let r = 6; r < o.r - 4; r += 5) { c.beginPath(); c.arc(o.x + 2, o.y - 1, r, 0, 7); c.stroke(); }
      c.fillStyle = '#efe4cc'; c.save(); c.translate(o.x - 8, o.y + 4); c.rotate(rnd()); c.fillRect(-6, -8, 12, 16); c.fillStyle = '#b8402e'; c.fillRect(-3, -3, 6, 6); c.restore();
      c.fillStyle = '#c9a25a'; c.beginPath(); c.arc(o.x + 10, o.y - 8, 4.5, 0, 7); c.fill(); c.fillStyle = '#4a2c10'; c.beginPath(); c.arc(o.x + 10, o.y - 8, 3, 0, 7); c.fill();
    } else if (o.k === 'barrel') {
      c.fillStyle = '#4a2c16'; c.beginPath(); c.arc(o.x, o.y, o.r, 0, 7); c.fill();
      c.strokeStyle = '#1d120a'; c.lineWidth = 3; c.beginPath(); c.arc(o.x, o.y, o.r - 2, 0, 7); c.stroke(); c.beginPath(); c.arc(o.x, o.y, o.r - 8, 0, 7); c.stroke();
      c.fillStyle = '#7a4c26'; c.beginPath(); c.arc(o.x, o.y, o.r - 9, 0, 7); c.fill();
    } else {
      c.fillStyle = '#18120f'; c.beginPath(); c.arc(o.x, o.y, o.r, 0, 7); c.fill(); c.fillStyle = '#3a2f29'; c.beginPath(); c.arc(o.x, o.y, o.r - 5, 0, 7); c.fill();
      c.fillStyle = '#c4533a'; c.globalAlpha = .5; c.beginPath(); c.arc(o.x, o.y, 4, 0, 7); c.fill(); c.globalAlpha = 1;
    }
  }
})();

function drawBottle(c, x, y, rot, s = 1) {
  c.save(); c.translate(x, y); c.rotate(rot); c.scale(s, s);
  c.fillStyle = '#2f5a2b'; c.beginPath(); c.ellipse(0, 0, 9, 4.2, 0, 0, 7); c.fill();
  c.fillRect(7, -1.8, 7, 3.6); c.fillStyle = '#c9a25a'; c.fillRect(13, -2, 2, 4);
  c.fillStyle = 'rgba(220,255,200,.5)'; c.fillRect(-5, -2.6, 8, 1.2);
  c.restore();
}
function drawPlayer(c, p, slot, isMe, name) {
  const col = COLORS[slot];
  if (p.ko > 0) { // flat on the boards
    c.save(); c.translate(p.x, p.y); c.globalAlpha = .9;
    c.fillStyle = 'rgba(0,0,0,.3)'; c.beginPath(); c.ellipse(2, 3, 20, 12, 0, 0, 7); c.fill();
    c.fillStyle = col; c.beginPath(); c.ellipse(0, 0, 17, 10, .5, 0, 7); c.fill();
    c.fillStyle = '#8a6a44'; c.beginPath(); c.ellipse(20, -12, 11, 8, .8, 0, 7); c.fill(); // hat knocked off
    c.strokeStyle = '#ffd27a'; c.lineWidth = 2; for (let i = 0; i < 3; i++) { const a = G.t * 4 + i * 2.1; c.beginPath(); c.arc(Math.cos(a) * 14, Math.sin(a) * 6 - 14, 2.5, 0, 7); c.stroke(); }
    c.restore(); return;
  }
  const blink = p.inv > 0 && Math.floor(G.t * 14) % 2 === 0;
  c.save(); c.translate(p.x, p.y);
  if (p.dt > 0) { c.globalAlpha = .25; c.fillStyle = col; for (let i = 1; i <= 3; i++) { c.beginPath(); c.arc(-p.dx * i * 9, -p.dy * i * 9, B.R - i, 0, 7); c.fill(); } c.globalAlpha = 1; }
  if (blink) c.globalAlpha = .45;
  c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.ellipse(3, 5, B.R + 2, B.R, 0, 0, 7); c.fill();
  c.rotate(p.a);
  // shoulders + arms
  c.fillStyle = '#1d120b'; c.beginPath(); c.ellipse(0, 0, B.R - 3, B.R + 2, 0, 0, 7); c.fill();
  c.fillStyle = col; c.beginPath(); c.ellipse(0, 0, B.R - 4, B.R + 1, 0, 0, 7); c.fill();
  c.fillStyle = 'rgba(0,0,0,.18)'; c.beginPath(); c.ellipse(-3, 0, B.R - 8, B.R - 2, 0, 0, 7); c.fill();
  const reach = isMe && G.swing > 0 ? 6 + (G.swing / .22) * 8 : 6;
  c.fillStyle = '#e0b48a'; c.beginPath(); c.arc(reach + 6, B.R - 3, 4, 0, 7); c.fill(); c.beginPath(); c.arc(6, -B.R + 4, 3.6, 0, 7); c.fill();
  if (p.ammo > 0) drawBottle(c, reach + 10, B.R - 3, -.2, .8);
  // hat: brim + crown + band in your colour
  c.fillStyle = '#2a1a10'; c.beginPath(); c.ellipse(1, 0, 13, 12, 0, 0, 7); c.fill();
  c.fillStyle = '#9c7646'; c.beginPath(); c.ellipse(1, 0, 12, 11, 0, 0, 7); c.fill();
  c.fillStyle = '#6e5130'; c.beginPath(); c.ellipse(0, 0, 7, 6.2, 0, 0, 7); c.fill();
  c.strokeStyle = col; c.lineWidth = 2; c.beginPath(); c.ellipse(0, 0, 7.5, 6.6, 0, 0, 7); c.stroke();
  c.fillStyle = 'rgba(255,230,180,.25)'; c.beginPath(); c.ellipse(-3, -3, 3, 2, 0, 0, 7); c.fill();
  c.restore();
  // name + hearts (rotated back upright in portrait)
  c.save(); c.translate(p.x, p.y); if (G.rot) c.rotate(-Math.PI / 2);
  c.textAlign = 'center'; c.font = `500 ${isMe ? 12 : 11}px "Geist Mono", monospace`;
  c.fillStyle = 'rgba(15,9,5,.7)'; const tw = c.measureText(name).width + 10; c.fillRect(-tw / 2, -B.R - 30, tw, 15);
  c.fillStyle = isMe ? '#ffe0a8' : '#ecdcc0'; c.fillText(name, 0, -B.R - 19);
  for (let i = 0; i < B.HP; i++) heart(c, -12 + i * 12, -B.R - 7, i < p.hp, 4.5);
  c.restore();
}
function heart(c, x, y, full, s) {
  c.save(); c.translate(x, y); c.beginPath(); c.moveTo(0, s * .9); c.bezierCurveTo(-s * 1.6, -s * .2, -s * .7, -s * 1.4, 0, -s * .45); c.bezierCurveTo(s * .7, -s * 1.4, s * 1.6, -s * .2, 0, s * .9); c.closePath();
  c.fillStyle = full ? '#d8452f' : 'rgba(30,18,12,.75)'; c.fill(); c.strokeStyle = '#1a0d07'; c.lineWidth = 1; c.stroke(); c.restore();
}

function draw() {
  const c = view.ctx; camera();
  c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#140c08'; c.fillRect(0, 0, cv.width, cv.height);
  const sh = G.shake ? new DOMMatrix().translate(rand(-G.shake, G.shake) * view.dpr * .4, rand(-G.shake, G.shake) * view.dpr * .4) : new DOMMatrix();
  c.setTransform(sh.multiply(M));
  c.drawImage(floor, 0, 0, B.W, B.H);
  // spilled drinks stay a while
  for (const f of G.fx) if (f.k === 'splash') { c.fillStyle = `rgba(60,90,40,${.22 * (1 - f.t / f.life)})`; c.beginPath(); c.ellipse(f.x, f.y, f.r, f.r * .7, 0, 0, 7); c.fill(); }
  const s = G.net?.sample();
  const wh = G.lastSnap?.wh;
  if (wh) { const bob = Math.sin(G.t * 4) * 2; c.fillStyle = 'rgba(0,0,0,.3)'; c.beginPath(); c.ellipse(wh[0] + 2, wh[1] + 4, 9, 6, 0, 0, 7); c.fill(); c.fillStyle = '#e8dcc0'; c.beginPath(); c.arc(wh[0], wh[1] + bob, 8, 0, 7); c.fill(); c.fillStyle = '#c47a1e'; c.beginPath(); c.arc(wh[0], wh[1] + bob, 6, 0, 7); c.fill(); c.strokeStyle = `rgba(255,220,150,${.4 + .3 * Math.sin(G.t * 6)})`; c.lineWidth = 2; c.beginPath(); c.arc(wh[0], wh[1] + bob, 13 + Math.sin(G.t * 3) * 2, 0, 7); c.stroke(); }
  if (s && G.state !== 'lobby') {
    for (const o of others()) drawPlayer(c, o, slotOf(o.id), false, nameOf(o.id));
    if (G.me) drawPlayer(c, { ...G.me, x: G.me.x + G.err.x, y: G.me.y + G.err.y, a: G.me.ko > 0 ? G.me.a : G.aim }, slotOf(G.you), true, nameOf(G.you));
    // bottles in flight, interpolated with the others
    for (const rb of s.b.bs) {
      const ra = s.a.bs.find(r => r[0] === rb[0]); const x = ra ? ra[1] + (rb[1] - ra[1]) * s.k : rb[1], y = ra ? ra[2] + (rb[2] - ra[2]) * s.k : rb[2];
      c.fillStyle = 'rgba(0,0,0,.3)'; c.beginPath(); c.ellipse(x + 6, y + 9, 8, 3, 0, 0, 7); c.fill();
      drawBottle(c, x, y, G.t * 18 + rb[0]);
    }
    // aim guide for you
    if (G.me && G.me.ko <= 0 && G.state === 'play') {
      c.strokeStyle = `rgba(255,214,150,${G.me.ammo ? .35 : .12})`; c.lineWidth = 2; c.setLineDash([6, 8]);
      const x = G.me.x + G.err.x, y = G.me.y + G.err.y; c.beginPath(); c.moveTo(x + Math.cos(G.aim) * 24, y + Math.sin(G.aim) * 24); c.lineTo(x + Math.cos(G.aim) * 120, y + Math.sin(G.aim) * 120); c.stroke(); c.setLineDash([]);
    }
  }
  for (const f of G.fx) {
    const k = 1 - f.t / f.life;
    if (f.k === 'shard') { c.save(); c.translate(f.x, f.y); c.rotate(f.r); c.globalAlpha = k; c.fillStyle = f.c; c.beginPath(); c.moveTo(-3, -1); c.lineTo(3, 0); c.lineTo(-1, 2); c.fill(); c.restore(); }
    if (f.k === 'puff') { c.fillStyle = `rgba(230,210,180,${.4 * k})`; c.beginPath(); c.arc(f.x, f.y, 6 + (1 - k) * 8, 0, 7); c.fill(); }
  }
  c.globalAlpha = 1;
  hud(c);
}

function hud(c) {
  c.setTransform(view.s * view.dpr, 0, 0, view.s * view.dpr, 0, 0);
  const { W, H } = view;
  if (G.flash) { c.fillStyle = `rgba(200,40,20,${G.flash * .5})`; c.fillRect(0, 0, W, H); }
  if (G.state === 'lobby' || !G.lastSnap) return;
  // scoreboard chips under the top bar
  const ps = [...G.lastSnap.ps].map(unpackP).sort((a, b) => b.score - a.score);
  const cw = Math.min(150, (W - 40) / Math.max(2, ps.length) - 6), x0 = W / 2 - (ps.length * (cw + 6) - 6) / 2;
  c.textBaseline = 'middle';
  ps.forEach((p, i) => {
    const x = x0 + i * (cw + 6), y = 54;
    c.fillStyle = 'rgba(20,12,8,.78)'; c.fillRect(x, y, cw, 26); c.fillStyle = COLORS[slotOf(p.id)]; c.fillRect(x, y, 4, 26);
    c.font = '500 12px "Geist Mono", monospace'; c.textAlign = 'left'; c.fillStyle = p.id === G.you ? '#ffe0a8' : '#ecdcc0';
    let n = nameOf(p.id); while (c.measureText(n).width > cw - 40 && n.length > 2) n = n.slice(0, -1);
    c.fillText(n, x + 10, y + 13); c.textAlign = 'right'; c.font = 'italic 20px "Instrument Serif", serif'; c.fillStyle = '#ffcf8a'; c.fillText(p.score, x + cw - 8, y + 14);
  });
  // clock
  c.textAlign = 'center'; const tl = Math.max(0, Math.ceil(G.time));
  c.font = '500 15px "Geist Mono", monospace'; c.fillStyle = tl <= 10 ? '#ff9a7a' : '#e9dcc4';
  c.fillText(`${Math.floor(tl / 60)}:${String(tl % 60).padStart(2, '0')}  ·  first to ${B.WIN}`, W / 2, 96);
  // your bottles + roll
  const me = G.me;
  if (me) {
    const bx = 22, by = H - (coarse() && G.rot ? 200 : 26);
    c.fillStyle = 'rgba(20,12,8,.7)'; c.fillRect(bx - 8, by - 18, 150, 36);
    for (let i = 0; i < B.AMMO; i++) { c.globalAlpha = i < me.ammo ? 1 : .22; drawBottle(c, bx + 10 + i * 26, by, -Math.PI / 2 + .2, 1.1); }
    c.globalAlpha = 1;
    const rd = me.dcd <= 0; c.font = '500 11px "Geist Mono", monospace'; c.textAlign = 'left'; c.fillStyle = rd ? '#ffcf8a' : '#7d6a55'; c.fillText(rd ? 'ROLL' : 'roll', bx + 88, by + 1);
  }
  // touch controls
  if (coarse()) {
    const db = T.dashBtn; db.x = W - 70; db.y = H - (G.rot ? 120 : 70);
    c.fillStyle = 'rgba(20,12,8,.55)'; c.beginPath(); c.arc(db.x, db.y, db.r, 0, 7); c.fill();
    c.strokeStyle = me && me.dcd <= 0 ? '#e7a35c' : '#5a4634'; c.lineWidth = 3; c.stroke();
    c.fillStyle = '#ecdcc0'; c.font = '600 13px Geist, sans-serif'; c.textAlign = 'center'; c.fillText('ROLL', db.x, db.y + 1);
    if (T.move) { c.strokeStyle = 'rgba(236,220,192,.35)'; c.lineWidth = 2; c.beginPath(); c.arc(T.move.x0, T.move.y0, 46, 0, 7); c.stroke(); c.fillStyle = 'rgba(236,220,192,.35)'; const dx = T.move.x - T.move.x0, dy = T.move.y - T.move.y0, d = Math.min(46, Math.hypot(dx, dy)), a = Math.atan2(dy, dx); c.beginPath(); c.arc(T.move.x0 + Math.cos(a) * d, T.move.y0 + Math.sin(a) * d, 18, 0, 7); c.fill(); }
    if (T.aim?.dragged) { c.strokeStyle = 'rgba(231,163,92,.6)'; c.lineWidth = 3; c.beginPath(); c.moveTo(T.aim.x0, T.aim.y0); c.lineTo(T.aim.x, T.aim.y); c.stroke(); }
    if (G.state === 'play' && G.count > 0) { c.fillStyle = 'rgba(236,220,192,.5)'; c.font = '500 12px "Geist Mono", monospace'; c.fillText('LEFT THUMB MOVES · RIGHT THUMB AIMS, LIFT TO THROW', W / 2, H - 22); }
  }
  // kill feed
  c.textAlign = 'right'; c.font = '500 12px "Geist Mono", monospace';
  G.feed.forEach((f, i) => { c.globalAlpha = Math.min(1, 6 - f.t); c.fillStyle = 'rgba(20,12,8,.7)'; const w = c.measureText(f.text).width + 16; c.fillRect(W - 14 - w, 112 + i * 22, w, 19); c.fillStyle = COLORS[f.slot] ?? '#ecdcc0'; c.fillRect(W - 14 - w, 112 + i * 22, 3, 19); c.fillStyle = '#ecdcc0'; c.fillText(f.text, W - 22, 122 + i * 22); });
  c.globalAlpha = 1;
  // countdown + banners
  c.textAlign = 'center';
  if (G.state === 'play' && G.count > 0) bigText(c, String(Math.ceil(G.count)), W / 2, H / 2, 120);
  if (G.state === 'play' && G.net?.waiting) bigText(c, 'Waiting for the connection', W / 2, H / 2 - 60, 46);
  else if (G.banner) bigText(c, G.banner.text, W / 2, H / 2 - (G.state === 'over' ? 0 : 60), G.state === 'over' ? 64 : 46, G.banner.short ? Math.min(1, (1.4 - G.banner.t) * 3) : 1);
  if (G.net) { c.textAlign = 'left'; c.font = '500 10px "Geist Mono", monospace'; c.fillStyle = '#8d7357'; c.fillText(G.net.ping == null ? '' : `${G.net.ping} ms`, W - 60, H - 10); }
}
function bigText(c, t, x, y, size, alpha = 1) {
  c.globalAlpha = Math.max(0, alpha); c.font = `italic 400 ${size}px "Instrument Serif", Georgia, serif`;
  c.lineWidth = 6; c.strokeStyle = '#1a0d07'; c.strokeText(t, x, y); c.fillStyle = '#ffcf8a'; c.fillText(t, x, y); c.globalAlpha = 1;
}

loop(input, update, draw);
