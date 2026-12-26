// Dust Devil Derby: a 2-4 rider horse race, three laps round a desert track, online by room code.
// Spur for a burst (it costs stamina), stay off the sand, mind the hay bales and the mud on the bends.
// The authority server owns positions, laps and the finish order; this page predicts your own horse.
import { boot, makeInput, makeCanvas, loop, sfx, rand, coarse, onAway } from '../kit.js';
import { D, TRACK, N, FIN, HAY, MUD, BOUNDS, move, nearest, unpackH, newHorse } from '../mp/derby-sim.js';
import { lobby, COLORS } from '../mp/net.js';

const app = boot({ music: 'derby' });
const cv = document.getElementById('c');
const view = makeCanvas(cv, () => innerHeight > innerWidth * 1.05 ? [520, 900] : [1100, 700]);
const input = makeInput(
  { up: ['ArrowUp', 'KeyW'], down: ['ArrowDown', 'KeyS'], left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], spur: ['Space', 'ShiftLeft', 'ShiftRight', 'KeyJ'], ok: ['Enter'], back: ['Escape'] },
  { spur: [0, 2, 5], gallop: [7], ok: [0, 9], back: [1], up: ['up'], down: ['down'], left: ['left'], right: ['right'] },
);
const PLACE = ['1st', '2nd', '3rd', '4th'];
const COATS = [['#7a4424', '#4a2412'], ['#2c211b', '#120c08'], ['#b98a52', '#7a5430'], ['#8f8a82', '#4f4a44']];

const G = { state: 'lobby', you: 0, players: [], me: null, err: { x: 0, y: 0 }, cam: { x: TRACK[FIN].x, y: TRACK[FIN].y }, fx: [], t: 0, count: 0, lastSnap: null, banner: null, autopilot: false, hoof: 0, myPlace: 0 };
window.__derby = G;
const nameOf = id => G.players.find(p => p.id === id)?.name ?? 'Rider';
const slotOf = id => G.players.find(p => p.id === id)?.slot ?? 0;

const L = lobby({
  game: 'derby', title: 'Dust Devil Derby', sub: 'Three laps · 2–4 riders',
  blurb: 'Saddle up with your friends for three laps of Dry Wash. Spur for a burst, stay off the sand, and don’t ride into the hay.',
  controls: coarse() ? [['Ride', 'hold a thumb on the left, point where to go'], ['Spur', 'the SPUR button (uses stamina)']]
    : [['Keys', '↑ gallop · ← → steer · Space spur'], ['Mouse', 'hold left button to ride at the cursor · right click spur'], ['Pad', 'left stick ride · A spur']],
  resultLine: r => r.time ? fmt(r.time) : `lap ${r.lap}/${D.LAPS}`,
  onStart(m, net) { G.net = net; G.you = m.you; G.players = m.players; G.state = 'play'; G.me = null; G.fx = []; G.banner = null; G.count = D.COUNT; G.myPlace = 0; app.music('derby'); },
  onSnap(m) { snap(m); },
  onEnd(m) { G.state = 'over'; const mine = m.results.find(r => r.id === G.you); G.banner = { text: mine?.place === 1 ? 'You win the derby' : `${m.results[0].name} wins the derby`, t: 0 }; },
  onRoom(m) { G.players = m.players; },
  onLeave() { G.state = 'lobby'; G.net = null; },
});
const fmt = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;

/* ---------------------------------------------------------------- net */
function snap(m) {
  G.lastSnap = m; G.count = m.count;
  const mine = m.hs.find(r => r[0] === G.you);
  if (mine) {
    const s = unpackH(mine), before = G.me ? { x: G.me.x + G.err.x, y: G.me.y + G.err.y } : null;
    const me = Object.assign(G.me || {}, s);
    if (m.count <= 0) for (const [, row] of G.net.pending) move(me, decode(row), 1 / 60, true);
    G.me = me;
    if (before) { const ex = before.x - me.x, ey = before.y - me.y; if (Math.hypot(ex, ey) < 80) { G.err.x = ex; G.err.y = ey; } else G.err.x = G.err.y = 0; }
  }
  for (const e of m.ev) event(e);
}
const decode = k => ({ mx: k[0], my: k[1], boost: k[2] === 1 });
function event(e) {
  const me = e.id === G.you;
  switch (e.e) {
    case 'beep': sfx.tone(660, .18, 'square', .1); break;
    case 'go': sfx.noise(.35, .5, 900, .7, 'lowpass'); sfx.tone(120, .25, 'sine', .3, -60); G.banner = { text: 'Ride!', t: 0, short: true }; break;
    case 'hay': if (me) { G.shake = 12; } sfx.noise(.3, me ? .4 : .15, 2400, .8, 'bandpass', 0, -1600); sfx.tone(80, .2, 'sine', me ? .3 : .1, -30); hayBurst(e.id); break;
    case 'lap': if (me) { sfx.tone(1046, .3, 'triangle', .14); sfx.tone(1318, .4, 'triangle', .12, 0, .12); G.banner = { text: e.lap === D.LAPS ? 'Final lap' : `Lap ${e.lap}`, t: 0, short: true }; } break;
    case 'finish': if (me) { G.myPlace = e.place; G.banner = { text: `${PLACE[e.place - 1]} · ${fmt(e.t)}`, t: 0 }; for (const [i, f] of [523, 659, 784, 1046].entries()) sfx.tone(f, .35, 'triangle', .14, 0, i * .12); } else sfx.tone(784, .2, 'triangle', .08); break;
    case 'bump': if (me) sfx.tone(140, .08, 'sine', .15); break;
    case 'left': G.banner = { text: `${e.name} rode off`, t: 0, short: true }; break;
  }
}
function hayBurst(id) { const h = horseById(id); if (!h) return; for (let i = 0; i < 14; i++) { const a = rand(0, 7), s = rand(40, 200); G.fx.push({ k: 'straw', x: h.x, y: h.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r: rand(0, 7), t: 0, life: rand(.5, 1) }); } }

/* ---------------------------------------------------------------- input */
const T = { stick: null, spurBtn: { x: 0, y: 0, r: 50 }, spur: false, mouse: null, mouseDown: false };
cv.addEventListener('pointerdown', e => {
  e.preventDefault();
  if (e.pointerType === 'mouse') { input.last = 'mouse'; if (e.button === 2) T.spur = true; else { T.mouseDown = true; T.mouse = { x: e.clientX / view.s, y: e.clientY / view.s }; } return; }
  input.last = 'touch';
  const sx = e.clientX / view.s, sy = e.clientY / view.s, sb = T.spurBtn;
  if (Math.hypot(sx - sb.x, sy - sb.y) < sb.r + 12) { T.spur = true; return; }
  try { cv.setPointerCapture(e.pointerId); } catch { }
  T.stick = { id: e.pointerId, x0: sx, y0: sy, x: sx, y: sy };
});
cv.addEventListener('pointermove', e => {
  if (e.pointerType === 'mouse') { T.mouse = { x: e.clientX / view.s, y: e.clientY / view.s }; return; }
  if (T.stick?.id === e.pointerId) { T.stick.x = e.clientX / view.s; T.stick.y = e.clientY / view.s; }
});
const up = e => { if (e.pointerType === 'mouse') { if (e.button !== 2) T.mouseDown = false; return; } if (T.stick?.id === e.pointerId) T.stick = null; };
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
// no steps are made in a hidden tab, and the server repeats the last one until the next: make that one letting go
onAway(() => { T.stick = null; T.mouseDown = false; if (document.hidden && G.state === 'play' && G.net) { G.net.input([0, 0, 0]); G.net.flush(); } });

/* ---------------------------------------------------------------- update */
function update(dt, first) {
  G.t += dt;
  if (L.visible) {
    if (first) {
      if (input.pressed('down') || input.pressed('right')) L.nav('down');
      if (input.pressed('up') || input.pressed('left')) L.nav('up');
      if (input.pressed('ok')) L.nav('ok');
      if (input.last === 'pad' && input.pressed('back')) L.nav('back');
    }
    T.spur = false; tickFx(dt); idleCam(dt); return;
  }
  if (!G.net || G.state === 'lobby') { tickFx(dt); return; }
  const me = G.me;
  let mx = 0, my = 0;
  if (me) {
    const h = me.h, st = input.stick;
    const kTurn = (input.down('right') ? 1 : 0) - (input.down('left') ? 1 : 0), kGo = input.down('up') || input.down('gallop');
    if (Math.hypot(st.x, st.y) > .25) { mx = st.x; my = st.y; }
    else if (T.stick) { const dx = T.stick.x - T.stick.x0, dy = T.stick.y - T.stick.y0, d = Math.hypot(dx, dy); if (d > 8) { const k = Math.min(1, d / 50); mx = dx / d * k; my = dy / d * k; } }
    else if (T.mouseDown && T.mouse) { const p = toScreen(me.x, me.y), dx = T.mouse.x - p.x, dy = T.mouse.y - p.y, d = Math.hypot(dx, dy); if (d > 10) { const k = Math.min(1, d / 120); mx = dx / d * k; my = dy / d * k; } }
    else if (kTurn || kGo) { // keyboard / d-pad steer relative to the horse
      const a = h + kTurn * 1.2, k = kGo && !input.down('down') ? 1 : .3; mx = Math.cos(a) * k; my = Math.sin(a) * k;
    }
    if (G.autopilot) { // test rider: follow the centreline, swing wide of hay ahead
      const t = TRACK[(me.i + 12) % N]; let tx = t.x, ty = t.y;
      for (const b of HAY) if (Math.hypot(b.x - tx, b.y - ty) < 120) { const side = ((b.x - t.x) * t.nx + (b.y - t.y) * t.ny) > 0 ? -1 : 1; tx = b.x + t.nx * side * 60; ty = b.y + t.ny * side * 60; }
      const dx = tx - me.x, dy = ty - me.y, d = Math.hypot(dx, dy); mx = dx / d; my = dy / d;
    }
  }
  const spur = first && (input.pressed('spur') || T.spur) || (G.autopilot && first && me && me.stam > .9);
  if (first) T.spur = false;
  const row = [Math.round(mx * 100) / 100, Math.round(my * 100) / 100, spur ? 1 : 0];
  if (G.net.input(row) && me && G.count <= 0) {
    const was = me.bt;
    move(me, decode(row), dt, true);
    if (me.bt > 0 && was <= 0) { sfx.noise(.07, .45, 3800, 2, 'highpass'); sfx.noise(.05, .3, 2400, 2, 'bandpass', .06); }
    me.ev = null;
    // hoofbeats: three-beat gallop, faster with speed
    G.hoof += dt * me.v / 95;
    if (G.hoof > 1 && me.v > 30) { G.hoof = 0; for (let i = 0; i < 3; i++) sfx.noise(.04, .07 + me.v / 3000, 500 + i * 120, 2, 'bandpass', i * .055); }
    if (me.v > 120 && Math.random() < me.v / 900) G.fx.push({ k: 'dust', x: me.x - Math.cos(me.h) * 18 + rand(-6, 6), y: me.y - Math.sin(me.h) * 18 + rand(-6, 6), t: 0, life: .9, r: rand(5, 9) });
  }
  G.err.x *= .85; G.err.y *= .85;
  // camera: ahead of the horse
  if (me) { const lead = Math.min(140, me.v * .35); const tx = me.x + Math.cos(me.h) * lead, ty = me.y + Math.sin(me.h) * lead; G.cam.x += (tx - G.cam.x) * Math.min(1, dt * 4); G.cam.y += (ty - G.cam.y) * Math.min(1, dt * 4); }
  for (const o of others()) if (o.v > 140 && Math.random() < .12) G.fx.push({ k: 'dust', x: o.x - Math.cos(o.h) * 18, y: o.y - Math.sin(o.h) * 18, t: 0, life: .8, r: rand(5, 8) });
  tickFx(dt);
}
function idleCam(dt) { if (G.state !== 'lobby') return; const i = Math.floor(G.t * 6) % N, p = TRACK[i]; G.cam.x += (p.x - G.cam.x) * dt * .8; G.cam.y += (p.y - G.cam.y) * dt * .8; }
function tickFx(dt) {
  for (const f of G.fx) { f.t += dt; if (f.vx !== undefined) { f.x += f.vx * dt; f.y += f.vy * dt; f.vx *= .92; f.vy *= .92; } }
  G.fx = G.fx.filter(f => f.t < f.life); if (G.fx.length > 300) G.fx.splice(0, G.fx.length - 300);
  if (G.banner) { G.banner.t += dt; if (G.banner.short && G.banner.t > 1.5) G.banner = null; }
  G.shake = Math.max(0, (G.shake || 0) - dt * 40);
}
function others() {
  const s = G.net?.sample(); if (!s) return [];
  const out = [];
  for (const rb of s.b.hs) {
    if (rb[0] === G.you) continue;
    const ra = s.a.hs.find(r => r[0] === rb[0]) || rb, a = unpackH(ra), b = unpackH(rb);
    const k = Math.hypot(b.x - a.x, b.y - a.y) > 150 ? 1 : s.k, dh = Math.atan2(Math.sin(b.h - a.h), Math.cos(b.h - a.h));
    out.push({ ...b, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, h: a.h + dh * k });
  }
  return out;
}
const horseById = id => id === G.you && G.me ? G.me : others().find(o => o.id === id);

/* ---------------------------------------------------------------- camera */
const zoom = () => Math.min(view.W, view.H) / 640;
const toScreen = (x, y) => ({ x: view.W / 2 + (x - G.cam.x) * zoom(), y: view.H / 2 + (y - G.cam.y) * zoom() });

/* ---------------------------------------------------------------- the course, painted once */
const WX = BOUNDS.x0, WY = BOUNDS.y0, WW = BOUNDS.x1 - BOUNDS.x0, WH = BOUNDS.y1 - BOUNDS.y0;
const ground = document.createElement('canvas');
(function paint() {
  ground.width = Math.ceil(WW); ground.height = Math.ceil(WH);
  const c = ground.getContext('2d'); c.translate(-WX, -WY);
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  c.fillStyle = '#c99a62'; c.fillRect(WX, WY, WW, WH);
  // wind-blown sand bands + speckle
  for (let i = 0; i < 60; i++) { c.fillStyle = `rgba(${rnd() < .5 ? '235,190,130' : '150,100,60'},${.06 + rnd() * .06})`; c.beginPath(); c.ellipse(WX + rnd() * WW, WY + rnd() * WH, 120 + rnd() * 260, 30 + rnd() * 50, rnd() * .4 - .2, 0, 7); c.fill(); }
  for (let i = 0; i < 9000; i++) { c.fillStyle = rnd() < .5 ? 'rgba(120,80,45,.25)' : 'rgba(245,215,165,.25)'; c.fillRect(WX + rnd() * WW, WY + rnd() * WH, 1.5, 1.5); }
  const path = (off) => { c.beginPath(); TRACK.forEach((p, i) => { const x = p.x + p.nx * off, y = p.y + p.ny * off; i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.closePath(); };
  // track bed: soft shoulder, then packed dirt
  c.lineJoin = 'round';
  c.strokeStyle = '#b5824f'; c.lineWidth = (D.HALF + D.FENCE) * 2; path(0); c.stroke();
  c.strokeStyle = '#9c6a40'; c.lineWidth = D.HALF * 2 + 6; path(0); c.stroke();
  c.strokeStyle = '#a8744a'; c.lineWidth = D.HALF * 2 - 8; path(0); c.stroke();
  // ruts from a thousand races
  for (const off of [-52, -30, -8, 14, 36, 58]) { c.strokeStyle = `rgba(90,55,30,${.12 + rnd() * .1})`; c.lineWidth = 2 + rnd() * 3; path(off + rnd() * 6); c.stroke(); }
  for (let i = 0; i < 2600; i++) { const p = TRACK[Math.floor(rnd() * N)], o = (rnd() * 2 - 1) * D.HALF; c.fillStyle = rnd() < .5 ? 'rgba(70,40,20,.28)' : 'rgba(220,170,110,.25)'; c.beginPath(); c.arc(p.x + p.nx * o, p.y + p.ny * o, 1 + rnd() * 2, 0, 7); c.fill(); }
  // mud
  for (const m of MUD) { const g = c.createRadialGradient(m.x, m.y, 4, m.x, m.y, m.r); g.addColorStop(0, '#4a2e1a'); g.addColorStop(.75, '#5d3b22'); g.addColorStop(1, 'rgba(93,59,34,0)'); c.fillStyle = g; c.beginPath(); c.ellipse(m.x, m.y, m.r, m.r * .8, 0, 0, 7); c.fill(); c.fillStyle = 'rgba(150,170,180,.25)'; c.beginPath(); c.ellipse(m.x - m.r * .2, m.y - m.r * .15, m.r * .35, m.r * .18, .3, 0, 7); c.fill(); }
  // finish line, chequered
  const f = TRACK[FIN];
  for (let k = -D.HALF; k < D.HALF; k += 12) for (let j = 0; j < 2; j++) { c.fillStyle = ((k / 12 | 0) + j) % 2 ? '#f1e6cf' : '#241710'; const x = f.x + f.nx * k + f.tx * (j * 10 - 10), y = f.y + f.ny * k + f.ty * (j * 10 - 10); c.save(); c.translate(x, y); c.rotate(Math.atan2(f.ty, f.tx)); c.fillRect(0, 0, 10, 12); c.restore(); }
  // rails: whitewashed posts + two rails each side
  for (const side of [-1, 1]) {
    const off = side * (D.HALF + D.FENCE);
    c.strokeStyle = 'rgba(0,0,0,.25)'; c.lineWidth = 4; c.save(); c.translate(3, 4); path(off); c.stroke(); c.restore();
    c.strokeStyle = '#e8dcc2'; c.lineWidth = 3; path(off); c.stroke();
    c.strokeStyle = '#8a7a62'; c.lineWidth = 1; path(off + side * 3); c.stroke();
    for (let i = 0; i < N; i += 4) { const p = TRACK[i]; c.fillStyle = '#3a2a1c'; c.fillRect(p.x + p.nx * off - 3.5, p.y + p.ny * off - 3.5, 7, 7); c.fillStyle = '#f1e6cf'; c.fillRect(p.x + p.nx * off - 2.5, p.y + p.ny * off - 2.5, 5, 5); }
  }
  // desert dressing well clear of the course
  const clear = (x, y, m) => { let d = 1e9; for (let i = 0; i < N; i += 2) d = Math.min(d, Math.hypot(TRACK[i].x - x, TRACK[i].y - y)); return d > D.HALF + D.FENCE + m; };
  for (let i = 0; i < 520; i++) {
    const x = WX + rnd() * WW, y = WY + rnd() * WH, t = rnd();
    if (!clear(x, y, 30)) continue;
    if (t < .18) { // saguaro, seen from above: ribbed disc with arms
      c.fillStyle = 'rgba(0,0,0,.22)'; c.beginPath(); c.ellipse(x + 10, y + 12, 16, 9, .6, 0, 7); c.fill();
      c.fillStyle = '#4f6b38'; c.beginPath(); c.arc(x, y, 11, 0, 7); c.fill();
      for (const a of [rnd() * 3, 3 + rnd() * 3]) { c.beginPath(); c.arc(x + Math.cos(a) * 14, y + Math.sin(a) * 14, 6, 0, 7); c.fill(); }
      c.strokeStyle = '#6f8f4e'; c.lineWidth = 1.2; for (let k = 0; k < 6; k++) { c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(k) * 10, y + Math.sin(k) * 10); c.stroke(); }
    } else if (t < .55) { c.fillStyle = 'rgba(0,0,0,.18)'; c.beginPath(); c.arc(x + 3, y + 4, 9, 0, 7); c.fill(); c.fillStyle = rnd() < .5 ? '#7d7a4a' : '#8c8452'; for (let k = 0; k < 5; k++) { c.beginPath(); c.arc(x + rnd() * 12 - 6, y + rnd() * 12 - 6, 4 + rnd() * 3, 0, 7); c.fill(); } }
    else if (t < .75) { c.fillStyle = 'rgba(0,0,0,.2)'; c.beginPath(); c.ellipse(x + 4, y + 5, 14, 9, 0, 0, 7); c.fill(); c.fillStyle = rnd() < .5 ? '#9a7a5a' : '#8a6a4e'; c.beginPath(); c.ellipse(x, y, 13, 9, rnd() * 3, 0, 7); c.fill(); c.fillStyle = 'rgba(255,230,190,.2)'; c.beginPath(); c.ellipse(x - 3, y - 3, 5, 3, 0, 0, 7); c.fill(); }
    else { c.fillStyle = 'rgba(110,70,40,.35)'; c.fillRect(x, y, 2, 2); c.fillRect(x + 4, y + 2, 2, 2); }
  }
  // grandstand + flag poles at the finish
  const gx = f.x + f.nx * -(D.HALF + D.FENCE + 60), gy = f.y + f.ny * -(D.HALF + D.FENCE + 60);
  c.save(); c.translate(gx, gy); c.rotate(Math.atan2(f.ty, f.tx));
  c.fillStyle = 'rgba(0,0,0,.3)'; c.fillRect(-150, -26, 310, 60);
  c.fillStyle = '#5a3a22'; c.fillRect(-156, -34, 312, 58); for (let k = 0; k < 4; k++) { c.fillStyle = k % 2 ? '#6e4a2c' : '#7c5432'; c.fillRect(-152, -30 + k * 13, 304, 12); }
  c.fillStyle = '#9a2f22'; for (let k = -150; k < 150; k += 24) { c.fillStyle = (k / 24 | 0) % 2 ? '#9a2f22' : '#e8dcc2'; c.fillRect(k, 22, 24, 8); }
  c.restore();
  for (const side of [-1, 1]) { const x = f.x + f.nx * side * (D.HALF + D.FENCE + 8), y = f.y + f.ny * side * (D.HALF + D.FENCE + 8); c.fillStyle = '#2a1a10'; c.beginPath(); c.arc(x, y, 6, 0, 7); c.fill(); c.fillStyle = '#c4533a'; c.beginPath(); c.moveTo(x, y); c.lineTo(x + 26, y - 8); c.lineTo(x + 26, y + 6); c.fill(); }
  // hay bales
  for (const b of HAY) {
    c.fillStyle = 'rgba(0,0,0,.28)'; c.beginPath(); c.ellipse(b.x + 5, b.y + 6, b.r + 3, b.r, 0, 0, 7); c.fill();
    c.save(); c.translate(b.x, b.y); c.rotate(rnd());
    c.fillStyle = '#c9a04a'; c.fillRect(-b.r, -b.r * .75, b.r * 2, b.r * 1.5);
    c.strokeStyle = '#9a7432'; c.lineWidth = 1; for (let k = -b.r + 3; k < b.r; k += 4) { c.beginPath(); c.moveTo(k, -b.r * .75); c.lineTo(k + rnd() * 3 - 1.5, b.r * .75); c.stroke(); }
    c.strokeStyle = '#5a3a22'; c.lineWidth = 2; c.beginPath(); c.moveTo(-b.r * .45, -b.r * .75); c.lineTo(-b.r * .45, b.r * .75); c.moveTo(b.r * .45, -b.r * .75); c.lineTo(b.r * .45, b.r * .75); c.stroke();
    c.restore();
  }
})();

/* ---------------------------------------------------------------- horses */
function drawHorse(c, h, slot, isMe, name) {
  const [coat, dark] = COATS[slot], col = COLORS[slot], stride = Math.sin((G.t * (4 + h.v / 22)) + slot * 1.7), run = Math.min(1, h.v / 200);
  c.save(); c.translate(h.x, h.y); c.rotate(h.h);
  c.fillStyle = 'rgba(0,0,0,.28)'; c.beginPath(); c.ellipse(4, 6, 30, 12, 0, 0, 7); c.fill();
  // legs (reach forward/back with the stride)
  c.fillStyle = dark;
  for (const [lx, ly, ph] of [[14, -8, 0], [14, 8, 1.4], [-14, -8, 2.6], [-14, 8, 4]]) { const s = Math.sin(G.t * (4 + h.v / 22) + ph + slot) * 9 * run; c.beginPath(); c.ellipse(lx + s, ly * 1.05, 5, 2.6, 0, 0, 7); c.fill(); }
  // tail
  c.strokeStyle = dark; c.lineWidth = 4; c.lineCap = 'round'; c.beginPath(); c.moveTo(-22, 0); c.quadraticCurveTo(-32, stride * 4, -40 - run * 4, stride * 7); c.stroke();
  // body, neck, head
  c.fillStyle = coat; c.beginPath(); c.ellipse(0, 0, 24, 10.5, 0, 0, 7); c.fill();
  c.beginPath(); c.ellipse(24, 0, 11, 6.5, 0, 0, 7); c.fill();
  c.beginPath(); c.ellipse(36 + run * 2, 0, 8, 5, 0, 0, 7); c.fill();
  c.fillStyle = dark; c.beginPath(); c.ellipse(41 + run * 2, 0, 3.5, 3.8, 0, 0, 7); c.fill(); // muzzle
  c.beginPath(); c.moveTo(31, -4); c.lineTo(28, -8); c.lineTo(33, -5); c.fill(); c.beginPath(); c.moveTo(31, 4); c.lineTo(28, 8); c.lineTo(33, 5); c.fill(); // ears
  c.strokeStyle = dark; c.lineWidth = 3; c.beginPath(); c.moveTo(14, 0); c.lineTo(31, 0); c.stroke(); // mane
  c.fillStyle = 'rgba(255,235,200,.12)'; c.beginPath(); c.ellipse(-2, -4, 16, 4, 0, 0, 7); c.fill();
  // saddle blanket in your colour, rider on top
  c.fillStyle = col; c.fillRect(-10, -11, 16, 22); c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(-10, 8, 16, 3);
  c.fillStyle = '#e0b48a'; c.beginPath(); c.arc(8, -9, 3, 0, 7); c.fill(); c.beginPath(); c.arc(8, 9, 3, 0, 7); c.fill();
  c.fillStyle = '#2a1a10'; c.beginPath(); c.ellipse(-1, 0, 11, 10, 0, 0, 7); c.fill();
  c.fillStyle = '#9c7646'; c.beginPath(); c.ellipse(-1, 0, 10, 9, 0, 0, 7); c.fill();
  c.fillStyle = '#6e5130'; c.beginPath(); c.ellipse(-2, 0, 5.5, 5, 0, 0, 7); c.fill();
  c.strokeStyle = col; c.lineWidth = 2; c.beginPath(); c.ellipse(-2, 0, 6, 5.5, 0, 0, 7); c.stroke();
  if (h.bt > 0) { c.strokeStyle = 'rgba(255,214,150,.6)'; c.lineWidth = 2; for (const s of [-1, 1]) { c.beginPath(); c.moveTo(-30, s * 12); c.lineTo(-52, s * 15); c.stroke(); } }
  if (h.stun > 0) { c.strokeStyle = '#ffd27a'; c.lineWidth = 2; for (let i = 0; i < 3; i++) { const a = G.t * 5 + i * 2.1; c.beginPath(); c.arc(30 + Math.cos(a) * 9, Math.sin(a) * 9, 2.5, 0, 7); c.stroke(); } }
  c.restore();
  c.textAlign = 'center'; c.font = `500 ${isMe ? 13 : 12}px "Geist Mono", monospace`;
  const tw = c.measureText(name).width + 10; c.fillStyle = 'rgba(20,12,8,.7)'; c.fillRect(h.x - tw / 2, h.y - 46, tw, 16);
  c.fillStyle = col; c.fillRect(h.x - tw / 2, h.y - 46, 3, 16); c.fillStyle = isMe ? '#ffe0a8' : '#ecdcc0'; c.fillText(name, h.x, h.y - 34);
}

function draw() {
  const c = view.ctx, { W, H } = view, z = zoom();
  c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#c99a62'; c.fillRect(0, 0, cv.width, cv.height);
  view.begin();
  const sx = G.shake ? rand(-G.shake, G.shake) * .4 : 0, sy = G.shake ? rand(-G.shake, G.shake) * .4 : 0;
  c.save(); c.translate(W / 2 + sx, H / 2 + sy); c.scale(z, z); c.translate(-G.cam.x, -G.cam.y);
  // only the visible part of the baked course
  const vw = W / z, vh = H / z, x0 = Math.max(WX, G.cam.x - vw / 2 - 4), y0 = Math.max(WY, G.cam.y - vh / 2 - 4), x1 = Math.min(WX + WW, G.cam.x + vw / 2 + 4), y1 = Math.min(WY + WH, G.cam.y + vh / 2 + 4);
  if (x1 > x0 && y1 > y0) c.drawImage(ground, x0 - WX, y0 - WY, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
  for (const f of G.fx) if (f.k === 'dust') { const k = 1 - f.t / f.life; c.fillStyle = `rgba(222,190,140,${.35 * k})`; c.beginPath(); c.arc(f.x, f.y, f.r + (1 - k) * 14, 0, 7); c.fill(); }
  if (G.state !== 'lobby' && G.net) {
    for (const o of others()) drawHorse(c, o, slotOf(o.id), false, nameOf(o.id));
    if (G.me) drawHorse(c, { ...G.me, x: G.me.x + G.err.x, y: G.me.y + G.err.y }, slotOf(G.you), true, nameOf(G.you));
  }
  for (const f of G.fx) if (f.k === 'straw') { c.save(); c.translate(f.x, f.y); c.rotate(f.r + f.t * 6); c.globalAlpha = 1 - f.t / f.life; c.fillStyle = '#e0bd5e'; c.fillRect(-5, -1, 10, 2); c.restore(); }
  c.globalAlpha = 1; c.restore();
  hud(c);
}

function hud(c) {
  const { W, H } = view;
  if (G.state === 'lobby' || !G.lastSnap) return;
  const m = G.lastSnap, me = G.me && m.hs.find(r => r[0] === G.you);
  const place = m.ord.indexOf(G.you) + 1;
  c.textBaseline = 'alphabetic';
  // place + lap, top left under the back link
  if (me) {
    const h = unpackH(me);
    c.fillStyle = 'rgba(20,12,8,.72)'; c.fillRect(12, 58, 150, 66);
    c.textAlign = 'left'; c.font = 'italic 44px "Instrument Serif", Georgia, serif'; c.fillStyle = '#ffcf8a'; c.fillText(PLACE[(h.place || place) - 1] || '', 22, 100);
    c.font = '500 12px "Geist Mono", monospace'; c.fillStyle = '#ecdcc0';
    c.fillText(h.fin ? 'FINISHED' : `LAP ${Math.max(1, Math.min(h.lap, D.LAPS))}/${D.LAPS}`, 92, 80); c.fillStyle = '#b8946a'; c.fillText(h.fin ? fmt(h.fin) : m.rt > 0 ? fmt(m.rt) : '0:00.00', 92, 98);
    c.fillText(`of ${m.hs.length}`, 92, 116);
    // stamina: a horseshoe that empties
    const bx = 22, by = H - (coarse() ? 40 : 30);
    c.fillStyle = 'rgba(20,12,8,.72)'; c.fillRect(bx - 10, by - 26, 190, 38);
    c.font = '500 11px "Geist Mono", monospace'; c.fillStyle = G.me.stam >= D.BOOST_COST ? '#ffcf8a' : '#7d6a55'; c.fillText('SPUR', bx, by - 1);
    for (let i = 0; i < 3; i++) { const full = G.me.stam >= D.BOOST_COST * (i + 1) - .001, part = Math.max(0, Math.min(1, (G.me.stam - D.BOOST_COST * i) / D.BOOST_COST)); shoe(c, bx + 58 + i * 38, by - 6, full ? 1 : part, full); }
  }
  // standings, right side under the toggles
  c.textAlign = 'right'; c.font = '500 12px "Geist Mono", monospace';
  m.ord.forEach((id, i) => { const y = 64 + i * 22, n = nameOf(id); const w = Math.max(110, c.measureText(n).width + 44); c.fillStyle = 'rgba(20,12,8,.7)'; c.fillRect(W - 12 - w, y, w, 19); c.fillStyle = COLORS[slotOf(id)]; c.fillRect(W - 12 - w, y, 4, 19); c.fillStyle = id === G.you ? '#ffe0a8' : '#ecdcc0'; c.fillText(`${i + 1}  ${n}`, W - 20, y + 14); });
  minimap(c, W - 12 - 150, 64 + m.ord.length * 22 + 8, 150);
  // touch controls
  if (coarse()) {
    const sb = T.spurBtn; sb.x = W - 72; sb.y = H - 90;
    c.fillStyle = 'rgba(20,12,8,.55)'; c.beginPath(); c.arc(sb.x, sb.y, sb.r, 0, 7); c.fill(); c.strokeStyle = G.me && G.me.stam >= D.BOOST_COST ? '#e7a35c' : '#5a4634'; c.lineWidth = 3; c.stroke();
    c.fillStyle = '#ecdcc0'; c.font = '600 14px Geist, sans-serif'; c.textAlign = 'center'; c.fillText('SPUR', sb.x, sb.y + 5);
    if (T.stick) { c.strokeStyle = 'rgba(236,220,192,.4)'; c.lineWidth = 2; c.beginPath(); c.arc(T.stick.x0, T.stick.y0, 50, 0, 7); c.stroke(); const dx = T.stick.x - T.stick.x0, dy = T.stick.y - T.stick.y0, d = Math.min(50, Math.hypot(dx, dy)), a = Math.atan2(dy, dx); c.fillStyle = 'rgba(236,220,192,.45)'; c.beginPath(); c.arc(T.stick.x0 + Math.cos(a) * d, T.stick.y0 + Math.sin(a) * d, 20, 0, 7); c.fill(); }
    else if (G.count > 0) { c.fillStyle = 'rgba(30,18,10,.7)'; c.font = '500 12px "Geist Mono", monospace'; c.textAlign = 'center'; c.fillText('HOLD A THUMB DOWN AND POINT WHERE TO RIDE', W / 2, H - 150); }
  }
  c.textAlign = 'center';
  if (G.state === 'play' && G.count > 0) big(c, G.count > 3 ? 'Ready' : String(Math.ceil(G.count)), W / 2, H / 2 - 40, 110);
  if (G.state === 'play' && G.net?.waiting) big(c, 'Waiting for the connection', W / 2, H / 2 - 90, 44);
  else if (G.banner) big(c, G.banner.text, W / 2, H / 2 - 90, G.state === 'over' ? 60 : 48, G.banner.short ? Math.min(1, (1.5 - G.banner.t) * 3) : 1);
  if (m.after > 0 && G.me && !G.me.fin) { c.font = '500 14px "Geist Mono", monospace'; c.fillStyle = '#2a160b'; c.fillText(`Race closes in ${Math.ceil(m.after)}`, W / 2, 130); }
  if (G.net?.ping != null) { c.textAlign = 'right'; c.font = '500 10px "Geist Mono", monospace'; c.fillStyle = 'rgba(40,24,14,.7)'; c.fillText(`${G.net.ping} ms`, W - 12, H - 8); }
}
function shoe(c, x, y, k, full) {
  c.save(); c.translate(x, y); c.lineCap = 'round';
  c.strokeStyle = 'rgba(0,0,0,.5)'; c.lineWidth = 6; c.beginPath(); c.arc(0, 0, 11, Math.PI * .8, Math.PI * 2.2); c.stroke();
  c.strokeStyle = full ? '#e7b26a' : '#8a6a44'; c.lineWidth = 5; c.beginPath(); c.arc(0, 0, 11, Math.PI * .8, Math.PI * .8 + Math.PI * 1.4 * k); c.stroke();
  c.restore();
}
function minimap(c, x, y, w) {
  const s = w / (BOUNDS.x1 - BOUNDS.x0), h = (BOUNDS.y1 - BOUNDS.y0) * s;
  c.fillStyle = 'rgba(20,12,8,.6)'; c.fillRect(x, y, w, h);
  c.strokeStyle = '#c99a62'; c.lineWidth = 4; c.beginPath(); TRACK.forEach((p, i) => { const px = x + (p.x - BOUNDS.x0) * s, py = y + (p.y - BOUNDS.y0) * s; i ? c.lineTo(px, py) : c.moveTo(px, py); }); c.closePath(); c.stroke();
  const f = TRACK[FIN]; c.fillStyle = '#f1e6cf'; c.fillRect(x + (f.x - BOUNDS.x0) * s - 1, y + (f.y - BOUNDS.y0) * s - 4, 2, 8);
  const all = [...others()]; if (G.me) all.push(G.me);
  for (const o of all) { c.fillStyle = COLORS[slotOf(o.id)]; c.beginPath(); c.arc(x + (o.x - BOUNDS.x0) * s, y + (o.y - BOUNDS.y0) * s, o.id === G.you ? 4.5 : 3.5, 0, 7); c.fill(); if (o.id === G.you) { c.strokeStyle = '#fff3d6'; c.lineWidth = 1.5; c.stroke(); } }
}
function big(c, t, x, y, size, alpha = 1) {
  c.globalAlpha = Math.max(0, alpha); c.font = `italic 400 ${size}px "Instrument Serif", Georgia, serif`;
  c.lineWidth = 6; c.strokeStyle = '#1a0d07'; c.strokeText(t, x, y); c.fillStyle = '#ffcf8a'; c.fillText(t, x, y); c.globalAlpha = 1;
}

loop(input, update, draw);
