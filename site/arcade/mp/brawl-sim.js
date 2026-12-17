// Bottle Brawl rules, shared by the browser (own-player prediction) and the authority server (everything).
// Pure JS, no DOM. The server copies this file into server/src/arcade/ (scripts/copy-shared.mjs).
// World units are pixels of a 960x600 saloon floor; the sim runs at a fixed 60 Hz.

export const B = {
  W: 960, H: 600, WALL: 30, R: 15, SPEED: 215, DASH: 600, DASH_T: .16, DASH_CD: 1.0,
  THROW_CD: .42, BOTTLE_V: 640, BOTTLE_R: 6, AMMO: 3, RELOAD: 1.35, HP: 3, RESPAWN: 2.4, INV: 1.4,
  TIME: 120, WIN: 7, STAGGER: .28, MAX: 4,
};
// round tables + barrels + the stove: solid for players and bottles
export const CIRCLES = [
  { x: 262, y: 262, r: 36, k: 'table' }, { x: 698, y: 262, r: 36, k: 'table' }, { x: 480, y: 404, r: 40, k: 'table' },
  { x: 236, y: 474, r: 30, k: 'table' }, { x: 724, y: 474, r: 30, k: 'table' },
  { x: 62, y: 300, r: 19, k: 'barrel' }, { x: 898, y: 300, r: 19, k: 'barrel' }, { x: 480, y: 214, r: 15, k: 'stove' },
];
// the bar along the top and the piano in the bottom-left corner
export const BOXES = [
  { x: 316, y: 30, w: 328, h: 50, k: 'bar' },
  { x: 30, y: 520, w: 104, h: 50, k: 'piano' },
  { x: 846, y: 30, w: 84, h: 34, k: 'crates' },
];
export const SPAWNS = [[110, 120], [850, 560], [850, 120], [110, 430], [480, 560], [480, 120]];

export function newPlayer(id, i) {
  const [x, y] = SPAWNS[i % 4];
  return { id, x, y, vx: 0, vy: 0, a: 0, dx: 1, dy: 0, dt: 0, dcd: 0, st: 0, hp: B.HP, ammo: B.AMMO, cd: 0, rl: 0, ko: 0, inv: B.INV, score: 0, hits: 0 };
}

// push a circle out of the walls and props; returns true if it touched anything
export function collide(o, r) {
  let hit = false;
  const lo = B.WALL + r;
  if (o.x < lo) { o.x = lo; hit = true; } if (o.x > B.W - lo) { o.x = B.W - lo; hit = true; }
  if (o.y < lo) { o.y = lo; hit = true; } if (o.y > B.H - lo) { o.y = B.H - lo; hit = true; }
  for (const c of CIRCLES) {
    const dx = o.x - c.x, dy = o.y - c.y, d = Math.hypot(dx, dy), m = c.r + r;
    if (d < m) { const k = d > .001 ? m / d : 0; o.x = c.x + (k ? dx * k : m); o.y = c.y + (k ? dy * k : 0); hit = true; }
  }
  for (const b of BOXES) {
    const cx = Math.max(b.x, Math.min(o.x, b.x + b.w)), cy = Math.max(b.y, Math.min(o.y, b.y + b.h));
    const dx = o.x - cx, dy = o.y - cy, d = Math.hypot(dx, dy);
    if (d < r) {
      if (d > .001) { o.x = cx + dx / d * r; o.y = cy + dy / d * r; }
      else { o.y = b.y + b.h + r; }
      hit = true;
    }
  }
  return hit;
}

// one 1/60 s step of a player's own movement from its input. Used identically by the client (replaying
// unacknowledged inputs) and the server.  inp = { mx, my, a, dash }  (mx,my in -1..1)
export function move(p, inp, dt) {
  if (p.ko > 0) { p.vx = p.vy = 0; return; }
  p.dcd = Math.max(0, p.dcd - dt); p.st = Math.max(0, p.st - dt);
  let mx = +inp.mx || 0, my = +inp.my || 0; const m = Math.hypot(mx, my);
  if (m > 1) { mx /= m; my /= m; }
  if (Number.isFinite(inp.a)) p.a = inp.a;
  if (inp.dash && p.dcd <= 0 && p.dt <= 0) {
    const mm = Math.hypot(mx, my);
    if (mm > .2) { p.dx = mx / mm; p.dy = my / mm; } else { p.dx = Math.cos(p.a); p.dy = Math.sin(p.a); }
    p.dt = B.DASH_T; p.dcd = B.DASH_CD;
  }
  if (p.dt > 0) {
    p.dt -= dt; p.vx = p.dx * B.DASH; p.vy = p.dy * B.DASH;
    if (p.dt <= 0) { p.vx *= .35; p.vy *= .35; }
  } else {
    const sp = p.st > 0 ? B.SPEED * .35 : B.SPEED, k = Math.min(1, dt * 16);
    p.vx += (mx * sp - p.vx) * k; p.vy += (my * sp - p.vy) * k;
  }
  p.x += p.vx * dt; p.y += p.vy * dt;
  collide(p, B.R);
}

// is a point inside a prop (bottles break there)?
export function solidAt(x, y, r) {
  if (x < B.WALL + r || x > B.W - B.WALL - r || y < B.WALL + r || y > B.H - B.WALL - r) return true;
  for (const c of CIRCLES) if (Math.hypot(x - c.x, y - c.y) < c.r + r) return true;
  for (const b of BOXES) if (x > b.x - r && x < b.x + b.w + r && y > b.y - r && y < b.y + b.h + r) return true;
  return false;
}

/* ------------------------------------------------------------------ authoritative match (server only) */
export class BrawlGame {
  constructor(roster) {
    this.players = roster.map((r, i) => Object.assign(newPlayer(r.id, i), { name: r.name, slot: r.slot }));
    this.bottles = []; this.events = []; this.time = B.TIME; this.ended = false; this.count = 3; this.nextB = 1;
    this.whiskey = null; this.whiskeyT = 9; this.tick = 0;
  }
  p(id) { return this.players.find(p => p.id === id); }
  drop(id) { this.players = this.players.filter(p => p.id !== id); if (this.players.length < 1) this.end(); }
  spawnSpot(self) {
    let best = SPAWNS[0], bd = -1;
    for (const s of SPAWNS) {
      const d = Math.min(...this.players.filter(o => o !== self && o.ko <= 0).map(o => Math.hypot(o.x - s[0], o.y - s[1])), 9999);
      if (d > bd) { bd = d; best = s; }
    }
    return best;
  }
  // inp: the next queued input for this player (or a repeat of the last one with one-shot flags cleared)
  step(dt, inputs) {
    this.tick++;
    if (this.ended) return;
    if (this.count > 0) { this.count -= dt; if (this.count <= 0) this.events.push({ e: 'go' }); return; }
    this.time -= dt;
    for (const p of this.players) {
      const inp = inputs.get(p.id) || { mx: 0, my: 0, a: p.a };
      if (p.ko > 0) {
        p.ko -= dt;
        if (p.ko <= 0) { const [x, y] = this.spawnSpot(p); Object.assign(p, { x, y, vx: 0, vy: 0, hp: B.HP, ammo: B.AMMO, inv: B.INV, dt: 0, st: 0 }); this.events.push({ e: 'spawn', id: p.id }); }
        continue;
      }
      move(p, inp, dt);
      p.inv = Math.max(0, p.inv - dt); p.cd = Math.max(0, p.cd - dt);
      if (p.ammo < B.AMMO) { p.rl += dt; if (p.rl >= B.RELOAD) { p.ammo++; p.rl = 0; } } else p.rl = 0;
      if (inp.fire && p.cd <= 0 && p.ammo > 0 && p.dt <= 0) {
        const ca = Math.cos(p.a), sa = Math.sin(p.a), sx = p.x + ca * (B.R + 6), sy = p.y + sa * (B.R + 6);
        p.cd = B.THROW_CD; p.ammo--; p.inv = 0;
        if (!solidAt(sx, sy, B.BOTTLE_R)) this.bottles.push({ id: this.nextB++, o: p.id, x: sx, y: sy, vx: ca * B.BOTTLE_V, vy: sa * B.BOTTLE_V, life: 1.6 });
        else this.events.push({ e: 'break', x: sx, y: sy });
        this.events.push({ e: 'throw', id: p.id });
      }
    }
    // players shove each other apart
    for (let i = 0; i < this.players.length; i++) for (let j = i + 1; j < this.players.length; j++) {
      const a = this.players[i], b = this.players[j]; if (a.ko > 0 || b.ko > 0) continue;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), m = B.R * 2;
      if (d < m && d > .01) {
        const push = (m - d) / 2, nx = dx / d, ny = dy / d;
        a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
        // a dash into someone staggers them
        for (const [s, t, sg] of [[a, b, 1], [b, a, -1]]) if (s.dt > 0 && t.dt <= 0 && t.st <= 0) { t.st = B.STAGGER; t.vx = nx * sg * 260; t.vy = ny * sg * 260; this.events.push({ e: 'shove', id: t.id }); }
        collide(a, B.R); collide(b, B.R);
      }
    }
    // bottles fly in two half-steps so they can't tunnel through a player
    for (const bt of this.bottles) {
      for (let s = 0; s < 2 && bt.life > 0; s++) {
        bt.x += bt.vx * dt / 2; bt.y += bt.vy * dt / 2;
        if (solidAt(bt.x, bt.y, B.BOTTLE_R)) { bt.life = 0; this.events.push({ e: 'break', x: bt.x, y: bt.y }); break; }
        for (const p of this.players) {
          if (p.id === bt.o || p.ko > 0) continue;
          if (Math.hypot(p.x - bt.x, p.y - bt.y) < B.R + B.BOTTLE_R + 1) {
            bt.life = 0;
            if (p.inv > 0 || p.dt > 0) { this.events.push({ e: 'dodge', id: p.id, x: bt.x, y: bt.y }); break; }
            p.hp--; p.st = B.STAGGER; p.vx += bt.vx * .45; p.vy += bt.vy * .45;
            const o = this.p(bt.o); if (o) o.hits++;
            this.events.push({ e: 'hit', id: p.id, by: bt.o, x: bt.x, y: bt.y });
            if (p.hp <= 0) {
              p.ko = B.RESPAWN; if (o) o.score++;
              this.events.push({ e: 'ko', id: p.id, by: bt.o });
              if (o && o.score >= B.WIN) this.end();
            }
            break;
          }
        }
      }
      bt.life -= dt;
    }
    this.bottles = this.bottles.filter(b => b.life > 0);
    // a shot of whiskey turns up now and then: +1 heart
    if (!this.whiskey) {
      this.whiskeyT -= dt;
      if (this.whiskeyT <= 0) {
        const spots = [[480, 300], [150, 210], [810, 210], [360, 520], [600, 520], [480, 120]];
        const s = spots[Math.floor(Math.random() * spots.length)]; this.whiskey = { x: s[0], y: s[1] };
        this.events.push({ e: 'whiskey' });
      }
    } else {
      for (const p of this.players) if (p.ko <= 0 && Math.hypot(p.x - this.whiskey.x, p.y - this.whiskey.y) < B.R + 12) {
        if (p.hp < B.HP) p.hp++; p.ammo = B.AMMO;
        this.events.push({ e: 'drink', id: p.id }); this.whiskey = null; this.whiskeyT = 12 + Math.random() * 6; break;
      }
    }
    if (this.time <= 0) { this.time = 0; this.end(); }
  }
  end() { if (this.ended) return; this.ended = true; this.events.push({ e: 'end' }); }
  results() {
    return [...this.players].sort((a, b) => b.score - a.score || b.hits - a.hits).map((p, i) => ({ id: p.id, name: p.name, slot: p.slot, place: i + 1, score: p.score, hits: p.hits }));
  }
  snapshot() {
    const r = v => Math.round(v * 10) / 10;
    return {
      time: r(this.time), count: r(this.count),
      ps: this.players.map(p => [p.id, r(p.x), r(p.y), Math.round(p.a * 100) / 100, p.hp, p.ammo, r(p.ko), r(p.dt), r(p.inv), p.score, r(p.vx), r(p.vy), r(p.dcd), r(p.st), Math.round(p.dx * 100) / 100, Math.round(p.dy * 100) / 100, r(p.cd)]),
      bs: this.bottles.map(b => [b.id, r(b.x), r(b.y), r(b.vx), r(b.vy), b.o]),
      wh: this.whiskey ? [this.whiskey.x, this.whiskey.y] : null,
    };
  }
}
// unpack a snapshot player row
export const unpackP = a => ({ id: a[0], x: a[1], y: a[2], a: a[3], hp: a[4], ammo: a[5], ko: a[6], dt: a[7], inv: a[8], score: a[9], vx: a[10], vy: a[11], dcd: a[12], st: a[13], dx: a[14], dy: a[15], cd: a[16] });
