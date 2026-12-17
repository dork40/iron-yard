// Dust Devil Derby rules: a three-lap horse race round a desert track. Shared by the browser (own-horse
// prediction) and the authority server (laps, order, collisions, finish). Pure JS, no DOM; the server copies
// this file into server/src/arcade/ (scripts/copy-shared.mjs). Fixed 60 Hz.

export const D = {
  HALF: 84, FENCE: 46, LAPS: 3, VMAX: 330, BOOST: 1.42, BOOST_T: 1.15, BOOST_COST: .34, REGEN: .11,
  OFF: .58, MUD: .62, R: 16, COUNT: 3.6, AFTER: 22, CAP: 240, MAX: 4,
};

// centreline control points (closed loop, clockwise on screen), smoothed with Catmull-Rom
const CTRL = [[520, 260], [1150, 210], [1800, 250], [2230, 420], [2300, 820], [2050, 1200], [1620, 1260], [1340, 980],
  [1020, 920], [760, 1220], [360, 1240], [170, 900], [220, 470]];
function build() {
  const pts = [], N = CTRL.length, SEG = 32;
  for (let i = 0; i < N; i++) {
    const p0 = CTRL[(i - 1 + N) % N], p1 = CTRL[i], p2 = CTRL[(i + 1) % N], p3 = CTRL[(i + 2) % N];
    for (let s = 0; s < SEG; s++) {
      const t = s / SEG, t2 = t * t, t3 = t2 * t;
      const f = k => .5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3);
      pts.push({ x: f(0), y: f(1) });
    }
  }
  for (let i = 0; i < pts.length; i++) { // tangent + normal per sample
    const a = pts[(i - 1 + pts.length) % pts.length], b = pts[(i + 1) % pts.length], l = Math.hypot(b.x - a.x, b.y - a.y);
    pts[i].tx = (b.x - a.x) / l; pts[i].ty = (b.y - a.y) / l; pts[i].nx = -pts[i].ty; pts[i].ny = pts[i].tx;
  }
  return pts;
}
export const TRACK = build();
export const N = TRACK.length;
export const FIN = 16; // the finish line sits on the top straight
export const CHECKS = 8;
const at = (i, side) => { const p = TRACK[((i % N) + N) % N]; return { x: p.x + p.nx * side, y: p.y + p.ny * side }; };
// hay bales on the racing line and mud on the bends
export const HAY = [[70, -38], [100, 34], [150, 10], [215, -46], [262, 40], [318, -20], [372, 30], [392, -44]].map(([i, s]) => ({ ...at(FIN + i, s), r: 20 }));
export const MUD = [[112, 18, 70], [238, -10, 64], [300, 30, 58]].map(([i, s, r]) => ({ ...at(FIN + i, s), r }));
export const BOUNDS = (() => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const p of TRACK) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); } const m = D.HALF + D.FENCE + 220; return { x0: x0 - m, y0: y0 - m, x1: x1 + m, y1: y1 + m }; })();

export function nearest(h) {
  let best = h.i ?? 0, bd = 1e18;
  const full = h.i === undefined;
  const from = full ? 0 : h.i - 18, to = full ? N - 1 : h.i + 18;
  for (let k = from; k <= to; k++) {
    const i = ((k % N) + N) % N, p = TRACK[i], d = (p.x - h.x) ** 2 + (p.y - h.y) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}
export function lateral(h) { const p = TRACK[h.i]; return (h.x - p.x) * p.nx + (h.y - p.y) * p.ny; }

export function gridSpot(slot) {
  const row = Math.floor(slot / 2), side = slot % 2 ? 34 : -34, p = at(FIN - 7 - row * 5, side), t = TRACK[((FIN - 7 - row * 5) % N + N) % N];
  return { x: p.x, y: p.y, h: Math.atan2(t.ty, t.tx) };
}
export function newHorse(id, slot) {
  const g = gridSpot(slot);
  const h = { id, x: g.x, y: g.y, h: g.h, v: 0, stam: 1, bt: 0, stun: 0, lap: 0, cp: CHECKS, fin: 0, place: 0, i: undefined };
  h.i = nearest(h); return h;
}

const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
// one 1/60 s step of a horse from its input { mx, my, boost } (absolute screen direction). Shared by client + server.
export function move(h, inp, dt, racing) {
  h.stun = Math.max(0, h.stun - dt); h.bt = Math.max(0, h.bt - dt);
  h.stam = Math.min(1, h.stam + D.REGEN * dt);
  let mx = racing && !h.fin ? +inp.mx || 0 : 0, my = racing && !h.fin ? +inp.my || 0 : 0;
  const m = Math.min(1, Math.hypot(mx, my));
  if (racing && !h.fin && inp.boost && h.bt <= 0 && h.stam >= D.BOOST_COST && h.stun <= 0) { h.bt = D.BOOST_T; h.stam -= D.BOOST_COST; }
  if (m > .25 && h.stun <= 0) {
    const want = Math.atan2(my, mx), turn = (3.6 - h.v / 260) * dt, d = wrap(want - h.h);
    h.h = wrap(h.h + Math.max(-turn, Math.min(turn, d)));
  }
  const lat = Math.abs(lateral(h));
  let cap = D.VMAX * (h.bt > 0 ? D.BOOST : 1);
  if (lat > D.HALF) cap *= D.OFF;
  for (const md of MUD) if (Math.hypot(h.x - md.x, h.y - md.y) < md.r) { cap *= D.MUD; break; }
  const throttle = h.stun > 0 ? 0 : h.fin ? .25 : m > .25 ? m : 0;
  const target = cap * throttle;
  h.v += (target - h.v) * Math.min(1, dt * (target > h.v ? (h.bt > 0 ? 2.6 : 1.25) : 2.2));
  h.x += Math.cos(h.h) * h.v * dt; h.y += Math.sin(h.h) * h.v * dt;
  h.i = nearest(h);
  // outer and inner rails
  const p = TRACK[h.i], l = lateral(h), lim = D.HALF + D.FENCE - D.R;
  if (Math.abs(l) > lim) {
    const k = Math.sign(l) * lim; h.x = p.x + p.nx * k + (h.x - p.x - p.nx * l); h.y = p.y + p.ny * k + (h.y - p.y - p.ny * l);
    // turn along the rail and scrub speed
    const along = Math.cos(h.h) * p.tx + Math.sin(h.h) * p.ty;
    h.h = Math.atan2(p.ty * Math.sign(along || 1), p.tx * Math.sign(along || 1)); h.v *= .985 - .2 * (1 - Math.abs(along));
  }
  for (const b of HAY) {
    const dx = h.x - b.x, dy = h.y - b.y, d = Math.hypot(dx, dy), mm = b.r + D.R;
    if (d < mm && d > .01) { h.x = b.x + dx / d * mm; h.y = b.y + dy / d * mm; if (h.v > 140) { h.stun = .55; h.ev = 'hay'; } h.v *= .35; }
  }
}
export const progress = h => h.lap * N + ((h.i - FIN + N) % N);

/* ------------------------------------------------------------------ authoritative race (server only) */
export class DerbyGame {
  constructor(roster) {
    this.horses = roster.map((r, i) => Object.assign(newHorse(r.id, i), { name: r.name, slot: r.slot }));
    this.events = []; this.count = D.COUNT; this.t = 0; this.ended = false; this.after = -1; this.finished = 0; this.tick = 0;
  }
  drop(id) { this.horses = this.horses.filter(h => h.id !== id); if (!this.horses.length || this.horses.every(h => h.fin)) this.end(); }
  step(dt, inputs) {
    this.tick++;
    if (this.ended) return;
    if (this.count > 0) { const before = Math.ceil(this.count); this.count -= dt; if (Math.ceil(this.count) !== before) this.events.push({ e: this.count <= 0 ? 'go' : 'beep' }); if (this.count > 0) return; }
    this.t += dt;
    for (const h of this.horses) {
      const prevRel = (h.i - FIN + N) % N;
      move(h, inputs.get(h.id) || {}, dt, true);
      if (h.ev) { this.events.push({ e: h.ev, id: h.id }); h.ev = null; }
      const rel = (h.i - FIN + N) % N;
      // checkpoints in order: you can't skip a bend or ride the wrong way
      const chunk = Math.floor(rel / (N / CHECKS));
      if (h.cp < CHECKS && chunk === h.cp) h.cp++;
      if (h.cp === CHECKS && prevRel > N * .75 && rel < N * .25) {
        h.lap++; h.cp = 1;
        if (h.lap > D.LAPS && !h.fin) { h.fin = this.t; h.place = ++this.finished; this.events.push({ e: 'finish', id: h.id, place: h.place, t: Math.round(h.fin * 100) / 100 }); if (this.after < 0) this.after = D.AFTER; }
        else if (h.lap > 1) this.events.push({ e: 'lap', id: h.id, lap: h.lap });
      }
    }
    // horses bump
    for (let i = 0; i < this.horses.length; i++) for (let j = i + 1; j < this.horses.length; j++) {
      const a = this.horses[i], b = this.horses[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), m = D.R * 2.2;
      if (d < m && d > .01) { const push = (m - d) / 2, nx = dx / d, ny = dy / d; a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push; a.v *= .985; b.v *= .985; if (this.tick % 20 === 0) this.events.push({ e: 'bump', id: a.id }); }
    }
    if (this.after >= 0) { this.after -= dt; if (this.after <= 0) this.end(); }
    if (this.horses.length && this.horses.every(h => h.fin)) this.end();
    if (this.t > D.CAP) this.end();
  }
  end() { if (this.ended) return; this.ended = true; this.events.push({ e: 'end' }); }
  order() { return [...this.horses].sort((a, b) => (a.fin && b.fin) ? a.place - b.place : a.fin ? -1 : b.fin ? 1 : progress(b) - progress(a)); }
  results() { return this.order().map((h, i) => ({ id: h.id, name: h.name, slot: h.slot, place: i + 1, time: h.fin ? Math.round(h.fin * 100) / 100 : null, lap: Math.min(h.lap, D.LAPS) })); }
  snapshot() {
    const r = v => Math.round(v * 10) / 10, ord = this.order().map(h => h.id);
    return {
      count: r(this.count), rt: r(this.t), after: r(this.after), ord,
      hs: this.horses.map(h => [h.id, r(h.x), r(h.y), Math.round(h.h * 1000) / 1000, r(h.v), Math.round(h.stam * 100) / 100, r(h.bt), r(h.stun), h.lap, h.cp, h.fin ? Math.round(h.fin * 100) / 100 : 0, h.place, h.i]),
    };
  }
}
export const unpackH = a => ({ id: a[0], x: a[1], y: a[2], h: a[3], v: a[4], stam: a[5], bt: a[6], stun: a[7], lap: a[8], cp: a[9], fin: a[10], place: a[11], i: a[12] });
