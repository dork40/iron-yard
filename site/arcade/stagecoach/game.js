// Hell for Leather: a one-button stagecoach run. Hold to jump higher, tap for a hop:
// rocks want a hop, cactus wants a full jump, low rope bridges punish the full jump.
import { boot, makeInput, makeCanvas, loop, sfx, rand, clamp, coarse } from '../kit.js';

const app = boot({ music: 'stage' });
const view = makeCanvas(document.getElementById('c'), () => innerHeight > innerWidth ? [520, 400] : [640, 460]);
const input = makeInput(
  { jump: ['Space', 'ArrowUp', 'KeyW', 'Enter'], pause: ['KeyP', 'Escape'] },
  { jump: [0, 1, 'up', 7], pause: [9] },
);
const cv = document.getElementById('c');
cv.addEventListener('pointerdown', e => { e.preventDefault(); input.touch.add('jump'); input.press('jump'); input.last = e.pointerType === 'touch' ? 'touch' : 'key'; });
const lift = () => input.touch.delete('jump');
addEventListener('pointerup', lift); addEventListener('pointercancel', lift);

const BEST = 'gg-stagecoach-best';
const COACH_X = 170;
const G = { state: 'title', t: 0 };
let S; // run state

function reset() {
  S = {
    dist: 0, speed: 380, gold: 0, lives: 3, inv: 0, y: 0, vy: 0, air: false, holdT: 0,
    obs: [], coins: [], parts: [], next: 520, shake: 0, over: 0, gallop: 0, clop: 0, newBest: false, combo: 0,
  };
}
reset();

/* ---------------------------------------------------------------- spawning */
// Every pattern is checked against the coach's jump, and gaps grow with speed so it is always clearable.
function spawn() {
  const x = view.W + 60 + S.dist;
  const lvl = clamp((S.speed - 380) / 380, 0, 1);
  const r = Math.random();
  const add = (o) => S.obs.push(Object.assign({ x, seed: Math.random() }, o));
  let w = 0;
  if (r < .32) { add({ k: 'rock', w: rand(34, 46), h: rand(20, 28) }); w = 50; }
  else if (r < .58) { add({ k: 'cactus', w: 30, h: rand(80, 88) }); w = 30; }
  else if (r < .78) { add({ k: 'bridge', w: rand(170, 230), h: 0 }); w = 220; coinRow(x + 20, 34, 5); }
  else if (r < .9 && lvl > .25) { // hop under a bridge
    const bw = 260; add({ k: 'bridge', w: bw, h: 0 }); S.obs.push({ k: 'rock', x: x + bw / 2 - 20, w: 36, h: 22, seed: Math.random() }); w = bw;
  } else { const g2 = 160 + S.speed * .55; add({ k: 'rock', w: 38, h: 24 }); S.obs.push({ k: 'rock', x: x + g2, w: 38, h: 24, seed: Math.random() }); w = g2 + 40; }
  if (Math.random() < .45 && w < 100) coinArc(x - 40, w);
  const gap = S.speed * rand(1.05, 1.7) * (1 - lvl * .25) + w;
  S.next = S.dist + gap;
}
function coinArc(x, w) { for (let i = 0; i < 5; i++) { const f = i / 4; S.coins.push({ x: x + f * (w + 110), h: 40 + Math.sin(f * Math.PI) * 80, got: 0 }); } }
function coinRow(x, h, n) { for (let i = 0; i < n; i++) S.coins.push({ x: x + i * 34, h, got: 0 }); }

/* ---------------------------------------------------------------- update */
const GY = () => view.H > view.W ? Math.round(view.H * .6) : Math.min(view.H - 100, view.H * .5 + 200);
const hudY = () => 58 / view.s + 26;
const box = () => ({ l: COACH_X - 54, r: COACH_X + 60, b: S.y, t: S.y + 78 }); // y up, relative to ground

function update(dt) {
  G.t += dt;
  if (G.state === 'title' || G.state === 'over') {
    if (G.state === 'over') S.over += dt;
    S.parts.forEach(p => stepPart(p, dt)); S.parts = S.parts.filter(p => p.life > 0);
    if (input.pressed('jump') && (G.state === 'title' || S.over > .7)) { reset(); G.state = 'run'; app.music('stage'); sfx.noise(.25, .25, 2500, .7, 'highpass', 0, 3000); }
    return;
  }
  if (G.state === 'pause') { if (input.pressed('pause') || input.pressed('jump')) G.state = 'run'; return; }
  if (input.pressed('pause')) { G.state = 'pause'; return; }

  S.speed = Math.min(760, S.speed + dt * 7.5);
  S.dist += S.speed * dt;
  S.gallop += dt * S.speed / 48;
  S.inv = Math.max(0, S.inv - dt);
  S.shake = Math.max(0, S.shake - dt * 30);

  // jump: hold for height (lower gravity while rising and held, capped)
  if (!S.air && input.pressed('jump')) { S.vy = 560; S.air = true; S.holdT = 0; whip(); }
  if (S.air) {
    const hold = input.down('jump') && S.vy > 0 && S.holdT < .24;
    if (hold) S.holdT += dt;
    S.vy -= (hold ? 880 : 2100) * dt;
    S.y += S.vy * dt;
    if (S.y <= 0) { S.y = 0; S.vy = 0; S.air = false; land(); }
  }
  // hooves
  S.clop -= dt; if (!S.air && S.clop <= 0) { S.clop = 26 / S.speed + .07; sfx.noise(.05, .07, rand(700, 1000), 3, 'bandpass'); }
  if (!S.air && Math.random() < .5) S.parts.push({ x: COACH_X - 60 + rand(-8, 8), y: rand(0, 6), vx: -S.speed * rand(.2, .45), vy: rand(10, 60), life: rand(.4, .9), m: 1, k: 'dust', r: rand(3, 8) });

  if (S.dist >= S.next) spawn();
  const b = box();
  for (const o of S.obs) {
    const ox = o.x - S.dist;
    if (o.hit || ox + o.w < b.l || ox > b.r) continue;
    let hit = false;
    if (o.k === 'bridge') hit = S.y + 121 > 215; // driver's hat vs the lowest planks, 215 up
    else hit = b.b < o.h - 4 && ox + 6 < b.r - 30 && ox + o.w - 6 > b.l + 20; // forgiving core: coach body + lead horse's chest
    if (hit && S.inv <= 0) crash(o);
  }
  for (const c of S.coins) {
    if (c.got) { c.got += dt; continue; }
    const cx = c.x - S.dist;
    if (cx > b.l - 8 && cx < b.r + 8 && c.h > b.b - 6 && c.h < b.t + 24) { c.got = .001; S.gold++; coin(); }
  }
  S.obs = S.obs.filter(o => o.x - S.dist > -300);
  S.coins = S.coins.filter(c => c.x - S.dist > -60 && c.got < .4);
  S.parts.forEach(p => stepPart(p, dt)); S.parts = S.parts.filter(p => p.life > 0);
}
function stepPart(p, dt) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; if (p.k !== 'dust') p.vy -= 900 * dt; else p.vx *= .98; if (p.k === 'chip' && p.y < 0) { p.y = 0; p.vy *= -.3; p.vx *= .6; } }
const score = () => Math.floor(S.dist / 12) + S.gold * 10;

function crash(o) {
  o.hit = true; S.lives--; S.inv = 1.4; S.shake = 10;
  sfx.noise(.35, .5, 300, .8, 'lowpass'); sfx.tone(110, .3, 'sawtooth', .18, -60); sfx.noise(.2, .25, 2200, 2, 'bandpass', .03);
  for (let i = 0; i < 18; i++) S.parts.push({ x: COACH_X + rand(-30, 50), y: S.y + rand(10, 60), vx: rand(-260, 120), vy: rand(150, 420), life: rand(.6, 1.2), k: 'chip', r: rand(2, 5) });
  S.speed = Math.max(380, S.speed * .82);
  if (S.lives <= 0) gameOver();
}
function gameOver() {
  G.state = 'over'; S.over = 0;
  const sc = score(), prev = app.best(BEST);
  app.best(BEST, sc); S.newBest = sc > prev && sc > 0;
  sfx.tone(196, .5, 'triangle', .2, 0, .15); sfx.tone(147, .9, 'triangle', .2, 0, .45);
}
function whip() { sfx.noise(.08, .3, 3000, 1, 'highpass', 0, 4000); sfx.noise(.05, .2, 5000, 4, 'bandpass', .05); }
function land() { sfx.noise(.09, .2, 260, 1, 'lowpass'); for (let i = 0; i < 6; i++) S.parts.push({ x: COACH_X + rand(-40, 50), y: 0, vx: rand(-200, 40), vy: rand(20, 90), life: rand(.4, .8), k: 'dust', r: rand(4, 9) }); }
function coin() { sfx.tone(1318, .08, 'triangle', .14); sfx.tone(1760, .16, 'triangle', .12, 0, .06); }

/* ---------------------------------------------------------------- drawing */
const ctx = view.ctx;
const PAL = [ // dusk -> blood -> night -> dawn, cycles with distance
  { sky: ['#3b1e2e', '#c4533a', '#f3a65a'], sun: '#ffd9a0', far: '#7a3b35', mid: '#4f2621', near: '#2c1512', ground: '#6a3a25', line: '#a5603a', rim: '#ffb36b' },
  { sky: ['#1d1025', '#6e2531', '#c8573a'], sun: '#ffb27a', far: '#55262b', mid: '#381a1d', near: '#1f0f10', ground: '#4a2a1f', line: '#7d4430', rim: '#ff8a55' },
  { sky: ['#07090f', '#16203a', '#2f3b5a'], sun: '#e8e2cc', far: '#222c43', mid: '#171d2e', near: '#0d1019', ground: '#262330', line: '#3c3a4b', rim: '#9fb3d9' },
  { sky: ['#1e2240', '#8d5a6a', '#f2b27c'], sun: '#fff0c8', far: '#6b4a5a', mid: '#46303d', near: '#251923', ground: '#5e3d33', line: '#946048', rim: '#ffc98a' },
];
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, f) => { const x = hex(a), y = hex(b); return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * f)).join(',')})`; };
function palette(d) {
  const p = (d / 9000) % PAL.length, i = Math.floor(p), f = clamp((p - i - .7) / .3, 0, 1);
  const a = PAL[i], b = PAL[(i + 1) % PAL.length], o = {};
  for (const k in a) o[k] = Array.isArray(a[k]) ? a[k].map((c, j) => mix(c, b[k][j], f)) : mix(a[k], b[k], f);
  o.night = (i === 2 ? 1 - f : 0) + (i === 1 ? f : 0);
  return o;
}
// value noise for the skyline
const nz = (x) => { const i = Math.floor(x), f = x - i, h = n => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }; const u = f * f * (3 - 2 * f); return h(i) * (1 - u) + h(i + 1) * u; };
const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function ridge(off, gy, base, amp, freq, color, mesa) {
  ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(0, gy);
  for (let x = 0; x <= view.W + 8; x += 4) {
    const wx = (x + off) * freq;
    let v = nz(wx) * .65 + nz(wx * 2.3 + 9) * .35;
    if (mesa) v = sstep(.42, .5, v) * .8 + nz(wx * 6.1) * .05 + sstep(.62, .66, v) * .25;
    ctx.lineTo(x, gy - base - v * amp);
  }
  ctx.lineTo(view.W + 8, gy); ctx.closePath(); ctx.fill();
}

function draw() {
  const { W, H } = view, gy = GY(), pal = palette(S.dist);
  view.begin();
  const sh = S.shake ? [rand(-S.shake, S.shake) * .6, rand(-S.shake, S.shake) * .6] : [0, 0];
  ctx.save(); ctx.translate(sh[0], sh[1]);
  // sky in hard bands, like a screenprint
  const bands = 7;
  for (let i = 0; i < bands; i++) {
    const f = i / (bands - 1), c = f < .5 ? mix(hex2(pal.sky[0]), hex2(pal.sky[1]), f * 2) : mix(hex2(pal.sky[1]), hex2(pal.sky[2]), (f - .5) * 2);
    ctx.fillStyle = c; ctx.fillRect(0, (gy - 40) * (i / bands), W, (gy - 40) / bands + 1);
  }
  ctx.fillStyle = pal.sky[2]; ctx.fillRect(0, (gy - 40) * (6 / 7), W, gy);
  if (pal.night > .05) { // stars
    ctx.fillStyle = `rgba(240,232,210,${pal.night * .9})`;
    for (let i = 0; i < 70; i++) { const x = (i * 97.3 + S.dist * .01) % W, y = (i * 53.7) % (gy * .6); ctx.fillRect(x, y, i % 5 ? 1.2 : 2, i % 5 ? 1.2 : 2); }
  }
  // sun / moon with stripes cut across it
  const sx = W * .72, sy = gy - 120 - pal.night * 120, sr = 58;
  ctx.fillStyle = pal.sun; ctx.beginPath(); ctx.arc(sx, sy, sr, 0, 7); ctx.fill();
  ctx.fillStyle = pal.sky[2];
  for (let i = 0; i < 4; i++) ctx.fillRect(sx - sr, sy + 14 + i * 12, sr * 2, 2 + i * 1.6);
  ridge(S.dist * .06, gy, 44, 120, .006, pal.far, true);
  ridge(S.dist * .18 + 300, gy, 16, 80, .009, pal.mid, true);
  // telegraph line
  const poleGap = 260, po = (S.dist * .55) % poleGap;
  ctx.strokeStyle = pal.near; ctx.lineWidth = 1.3; ctx.beginPath();
  for (let x = -po - poleGap; x < W + poleGap; x += poleGap) { ctx.moveTo(x, gy - 92); ctx.quadraticCurveTo(x + poleGap / 2, gy - 76, x + poleGap, gy - 92); }
  ctx.stroke();
  ctx.fillStyle = pal.near;
  for (let x = -po; x < W + poleGap; x += poleGap) { ctx.fillRect(x - 2, gy - 100, 4, 100); ctx.fillRect(x - 12, gy - 96, 24, 3); }
  ridge(S.dist * .4 + 900, gy, 0, 26, .02, pal.near, false);
  // ground
  ctx.fillStyle = pal.ground; ctx.fillRect(0, gy, W, H - gy);
  ctx.fillStyle = pal.line;
  for (let i = 0; i < 26; i++) {
    const depth = 1 + (i % 6) * .5, y = gy + 6 + (i % 6) * 10 * depth;
    if (y > H) continue;
    const x = ((i * 211 - S.dist * (0.9 + depth * .25)) % (W + 140) + W + 140) % (W + 140) - 70;
    ctx.fillRect(x, y, 30 + (i % 4) * 22, 2);
  }
  // road ruts
  ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.fillRect(0, gy + 2, W, 5);
  // foreground stones in the deep ground (phones see a lot of floor)
  for (let i = 0; i < 9; i++) {
    const y = gy + 70 + i * 60; if (y > H - 10) break;
    const x = ((i * 377 - S.dist * (1.4 + i * .1)) % (W + 200) + W + 200) % (W + 200) - 100;
    ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.beginPath(); ctx.ellipse(x, y, 16 + i * 3, 5 + i, 0, 0, 7); ctx.fill();
  }

  // obstacles behind coach: bridge drawn after coach so the coach passes "under" it
  for (const o of S.obs) if (o.k !== 'bridge') drawObstacle(o, gy, pal);
  for (const c of S.coins) drawCoin(c, gy);
  for (const p of S.parts) if (p.k === 'dust') drawPart(p, gy, pal);
  if (!(S.inv > 0 && Math.floor(S.inv * 12) % 2 === 0) || G.state !== 'run') drawCoach(COACH_X, gy - S.y, pal);
  for (const p of S.parts) if (p.k !== 'dust') drawPart(p, gy, pal);
  for (const o of S.obs) if (o.k === 'bridge') drawObstacle(o, gy, pal);
  ctx.restore();
  hud(pal);
}
function hex2(c) { if (c[0] === '#') return c; const m = c.match(/\d+/g).map(Number); return '#' + m.map(v => v.toString(16).padStart(2, '0')).join(''); }

function drawPart(p, gy, pal) {
  if (p.k === 'dust') { ctx.fillStyle = `rgba(214,160,110,${clamp(p.life, 0, .5) * .5})`; ctx.beginPath(); ctx.arc(p.x, gy - p.y, p.r * (1.6 - p.life), 0, 7); ctx.fill(); }
  else { ctx.fillStyle = '#c99a62'; ctx.save(); ctx.translate(p.x, gy - p.y); ctx.rotate(p.life * 9); ctx.fillRect(-p.r, -1.5, p.r * 2, 3); ctx.restore(); }
}

function drawObstacle(o, gy, pal) {
  const x = o.x - S.dist;
  // Obstacles are lit, outlined and shadowed so they never melt into the dark ridge silhouettes.
  const shadow = () => { ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(x + o.w / 2, gy + 3, o.w * .62, 5, 0, 0, 7); ctx.fill(); };
  if (o.k === 'rock') {
    shadow();
    const pts = [[0, 0], [.12, -.7], [.4, -1], [.78, -.86], [1, 0]].map(([fx, fy]) => [x + fx * o.w, gy + fy * o.h]);
    ctx.beginPath(); pts.forEach(([px, py], i) => i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)); ctx.closePath();
    ctx.fillStyle = '#8a6a52'; ctx.fill();
    ctx.lineJoin = 'round'; ctx.lineWidth = 3; ctx.strokeStyle = '#1a0f0c'; ctx.stroke();
    // sunlit top face
    ctx.fillStyle = '#c9a27a'; ctx.beginPath(); ctx.moveTo(pts[1][0], pts[1][1]); ctx.lineTo(pts[2][0], pts[2][1]); ctx.lineTo(pts[3][0], pts[3][1]); ctx.lineTo(x + o.w * .6, gy - o.h * .55); ctx.lineTo(x + o.w * .25, gy - o.h * .5); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(26,15,12,.7)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x + o.w * .55, gy - o.h * .8); ctx.lineTo(x + o.w * .48, gy - o.h * .35); ctx.stroke();
  } else if (o.k === 'cactus') {
    shadow();
    const c = x + o.w / 2, top = gy - o.h, green = '#5f8a4a', dark = '#1a0f0c', lite = '#9cc277';
    const limb = (sy, dir, len, up) => { ctx.beginPath(); ctx.moveTo(c, sy); ctx.lineTo(c + dir * len, sy); ctx.lineTo(c + dir * len, sy - up); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.lineWidth = 15; ctx.strokeStyle = dark; ctx.stroke(); ctx.lineWidth = 10; ctx.strokeStyle = green; ctx.stroke(); };
    limb(top + o.h * .5, -1, 16, 26); limb(top + o.h * .35, 1, 15, 22);
    ctx.fillStyle = dark; ctx.fillRect(c - 9.5, top + 6, 19, o.h - 6); ctx.beginPath(); ctx.arc(c, top + 7, 9.5, 0, 7); ctx.fill();
    ctx.fillStyle = green; ctx.fillRect(c - 7, top + 7, 14, o.h - 8); ctx.beginPath(); ctx.arc(c, top + 7, 7, 0, 7); ctx.fill();
    ctx.strokeStyle = lite; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(c - 3, top + 6); ctx.lineTo(c - 3, gy - 3); ctx.stroke();
    ctx.fillStyle = '#f2e3c0'; for (let yy = top + 14; yy < gy - 6; yy += 11) { ctx.fillRect(c - 10, yy, 3, 1.5); ctx.fillRect(c + 7, yy + 5, 3, 1.5); }
    ctx.fillStyle = '#e0662e'; ctx.beginPath(); ctx.arc(c, top + 1, 3, 0, 7); ctx.fill(); // flower on top
  } else { // rope bridge overhead, posts on cliffs far behind
    const y = gy - 241, w = o.w; // planks sag down to 215 above the road
    ctx.strokeStyle = '#1a0f0c'; ctx.lineWidth = 2.5;
    for (const off of [-30, -4]) { ctx.beginPath(); ctx.moveTo(x - 50, y + off - 40); ctx.quadraticCurveTo(x + w / 2, y + off + 52, x + w + 50, y + off - 40); ctx.stroke(); }
    for (let i = 0; i <= w; i += 13) {
      const f = i / w, sag = 4 * f * (1 - f) * 26;
      ctx.fillStyle = '#1a0f0c'; ctx.fillRect(x + i - 6, y + sag - 10, 13, 11); ctx.fillStyle = i % 26 ? '#9a6a42' : '#b07c4e'; ctx.fillRect(x + i - 5, y + sag - 9, 11, 9);
      ctx.strokeStyle = 'rgba(26,15,12,.8)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x + i, y + sag - 9); ctx.lineTo(x + i, y + sag - 34); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(0,0,0,.32)'; ctx.fillRect(x, gy - 2, w, 5);
  }
}
function drawCoin(c, gy) {
  const x = c.x - S.dist, y = gy - c.h - (c.got ? c.got * 120 : 0);
  ctx.globalAlpha = c.got ? 1 - c.got / .4 : 1;
  const sw = Math.abs(Math.cos(G.t * 4 + c.x * .02));
  ctx.fillStyle = '#7a4d12'; ctx.beginPath(); ctx.ellipse(x + 1.5, y, 8 * sw + 1, 8, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#f0b443'; ctx.beginPath(); ctx.ellipse(x, y, 8 * sw + .5, 8, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#ffe6a3'; ctx.fillRect(x - 1, y - 4, 2 * sw, 8);
  ctx.globalAlpha = 1;
}

function drawCoach(x, gy, pal) {
  const g = S.gallop, dark = '#1a110e', mid = '#2a1a14';
  const bob = S.air ? 0 : Math.abs(Math.sin(g * 2)) * 2;
  // horses (back one first, darker)
  for (const [ox, ph, col] of [[x + 86, .5, '#140c0a'], [x + 74, 0, dark]]) {
    const run = S.air ? .6 : 1, by = gy - 40 - (S.air ? 0 : Math.abs(Math.sin((g + ph) * 2)) * 4);
    ctx.fillStyle = col; ctx.strokeStyle = col; ctx.lineCap = 'round';
    // legs: two pairs, scissor gallop
    ctx.lineWidth = 4;
    for (const [lx, lp] of [[-14, 0], [-8, 1.3], [14, 2.6], [20, 3.9]]) {
      const a = S.air ? (lx < 0 ? .9 : -.9) : Math.sin(g * 2 + lp + ph) * .9 * run;
      const kx = ox + lx + Math.sin(a) * 12, ky = by + 10 + Math.cos(a) * 12;
      ctx.beginPath(); ctx.moveTo(ox + lx, by + 6); ctx.lineTo(kx, ky); ctx.lineTo(kx + Math.sin(a * 1.6) * 11, ky + 11); ctx.stroke();
    }
    ctx.beginPath(); ctx.ellipse(ox, by, 25, 11, -.05, 0, 7); ctx.fill();
    // neck + head
    ctx.beginPath(); ctx.moveTo(ox + 14, by - 4); ctx.lineTo(ox + 26, by - 26); ctx.lineTo(ox + 34, by - 22); ctx.lineTo(ox + 26, by + 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(ox + 24, by - 28); ctx.lineTo(ox + 44, by - 18); ctx.lineTo(ox + 41, by - 13); ctx.lineTo(ox + 26, by - 18); ctx.fill();
    ctx.beginPath(); ctx.moveTo(ox + 26, by - 28); ctx.lineTo(ox + 28, by - 35); ctx.lineTo(ox + 31, by - 27); ctx.fill(); // ear
    // mane + tail flying
    ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(ox + 24, by - 26); ctx.quadraticCurveTo(ox + 16, by - 24 + Math.sin(g * 3) * 3, ox + 12, by - 10); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ox - 24, by - 4); ctx.quadraticCurveTo(ox - 36, by - 8 + Math.sin(g * 3) * 4, ox - 44, by + 6 + Math.sin(g * 2) * 3); ctx.stroke();
    ctx.strokeStyle = pal.rim; ctx.globalAlpha = .55; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(ox, by, 25, 11, -.05, -2.4, -.6); ctx.stroke(); ctx.globalAlpha = 1;
  }
  // traces
  ctx.strokeStyle = '#3a2418'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x + 30, gy - 34 - bob); ctx.lineTo(x + 64, gy - 40); ctx.stroke();
  // coach body
  const cy = gy - 26 - bob;
  ctx.fillStyle = mid; ctx.beginPath();
  ctx.moveTo(x - 50, cy); ctx.lineTo(x + 26, cy); ctx.lineTo(x + 34, cy - 18); ctx.lineTo(x + 30, cy - 54); ctx.lineTo(x - 46, cy - 54); ctx.lineTo(x - 56, cy - 18); ctx.closePath(); ctx.fill();
  ctx.fillStyle = dark; ctx.fillRect(x - 52, cy - 60, 84, 7); // roof rail
  // luggage
  ctx.fillStyle = '#3b2519'; ctx.fillRect(x - 40, cy - 72, 28, 12); ctx.fillStyle = '#2e1c13'; ctx.fillRect(x - 10, cy - 68, 20, 8);
  // lit window
  const lamp = .8 + Math.sin(G.t * 9) * .05 + Math.sin(G.t * 23) * .04;
  ctx.fillStyle = `rgba(255,${180 + palette(S.dist).night * 20},90,${lamp})`; ctx.fillRect(x - 28, cy - 46, 30, 20);
  ctx.fillStyle = mid; ctx.fillRect(x - 14, cy - 46, 2, 20);
  // driver
  ctx.fillStyle = dark; ctx.fillRect(x + 22, cy - 76, 12, 22); ctx.beginPath(); ctx.arc(x + 28, cy - 82, 6, 0, 7); ctx.fill();
  ctx.fillRect(x + 18, cy - 88, 20, 3); ctx.fillRect(x + 23, cy - 95, 10, 8);
  // whip
  ctx.strokeStyle = dark; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x + 32, cy - 70);
  const wv = S.air ? -18 : Math.sin(G.t * 6) * 6; ctx.quadraticCurveTo(x + 52, cy - 104 + wv, x + 78, cy - 88 + wv); ctx.stroke();
  // rim light
  ctx.strokeStyle = pal.rim; ctx.globalAlpha = .6; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x - 46, cy - 54); ctx.lineTo(x + 30, cy - 54); ctx.lineTo(x + 34, cy - 18); ctx.stroke(); ctx.globalAlpha = 1;
  // wheels
  for (const [wx, r] of [[x - 34, 17], [x + 14, 13]]) {
    const wy = gy - r;
    ctx.strokeStyle = dark; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(wx, wy, r, 0, 7); ctx.stroke();
    ctx.lineWidth = 1.6; const rot = -S.dist / r;
    for (let i = 0; i < 6; i++) { const a = rot + i * Math.PI / 6 * 2; ctx.beginPath(); ctx.moveTo(wx - Math.cos(a) * r, wy - Math.sin(a) * r); ctx.lineTo(wx + Math.cos(a) * r, wy + Math.sin(a) * r); ctx.stroke(); }
    ctx.strokeStyle = pal.rim; ctx.globalAlpha = .5; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(wx, wy, r + 1, -2.6, -1.2); ctx.stroke(); ctx.globalAlpha = 1;
  }
}

function text(s, x, y, size, color, align = 'center', font = 'Instrument Serif', style = 'italic') {
  ctx.font = `${style} ${size}px "${font}", Georgia, serif`; ctx.textAlign = align; ctx.fillStyle = color; ctx.fillText(s, x, y);
}
function mono(s, x, y, size, color, align = 'left') { ctx.font = `500 ${size}px "Geist Mono", monospace`; ctx.textAlign = align; ctx.fillStyle = color; ctx.fillText(s, x, y); }
const hint = () => input.last === 'pad' ? 'press Ⓐ' : (input.last === 'touch' || coarse()) ? 'tap' : 'press space';

function hud(pal) {
  const { W } = view, H = view.H, pc = Math.max(hudY() + 50, GY() - 232);
  if (G.state === 'run' && S.dist < 2400 && view.H > view.W) { // phones: a reminder in the empty ground
    ctx.globalAlpha = clamp((2400 - S.dist) / 600, 0, 1) * .7;
    mono('TAP = HOP      HOLD = HIGH JUMP', W / 2, GY() + 150, 14, '#f6e6c8', 'center'); ctx.globalAlpha = 1;
  }
  if (G.state === 'run' || G.state === 'pause') {
    const y = hudY();
    mono(`${String(score()).padStart(5, '0')}`, W / 2, y, 22, '#f6e6c8', 'center');
    mono(`${Math.floor(S.dist / 12)} yd  ·  ${S.gold} gold`, W / 2, y + 20, 12, 'rgba(246,230,200,.65)', 'center');
    for (let i = 0; i < 3; i++) drawShoe(W / 2 - 24 + i * 24, y + 40, i < S.lives);
  }
  if (G.state === 'title') {
    panel(W / 2, pc);
    text('Hell for Leather', W / 2, pc - 6, 58, '#f6e6c8');
    mono('THE NIGHT COACH TO SILVER FORK', W / 2, pc + 22, 12, '#e3a46a', 'center');
    mono(`tap: hop the rocks   hold: clear the cactus`, W / 2, pc + 50, 12, 'rgba(246,230,200,.8)', 'center');
    mono(`don't jump high under the bridges`, W / 2, pc + 68, 12, 'rgba(246,230,200,.8)', 'center');
    const b = app.best(BEST); if (b) mono(`best ${b}`, W / 2, pc + 96, 13, '#f0b443', 'center');
    if (Math.floor(G.t * 2) % 2 === 0) mono(`${hint()} to ride`.toUpperCase(), W / 2, pc + 124, 14, '#f6e6c8', 'center');
  } else if (G.state === 'over') {
    panel(W / 2, pc);
    text(S.newBest ? 'New best, partner' : 'Coach wrecked', W / 2, pc - 4, 50, '#f6e6c8');
    mono(`${score()} points   ·   best ${app.best(BEST)}`, W / 2, pc + 28, 14, '#f0b443', 'center');
    if (S.over > .7 && Math.floor(G.t * 2) % 2 === 0) mono(`${hint()} to ride again`.toUpperCase(), W / 2, pc + 62, 14, '#f6e6c8', 'center');
  } else if (G.state === 'pause') {
    text('Paused', W / 2, pc5, 54, '#f6e6c8');
  }
}
function panel(x, y) { const w = Math.min(480, view.W - 20); ctx.fillStyle = 'rgba(16,9,7,.6)'; ctx.fillRect(x - w / 2, y - 62, w, 206); ctx.strokeStyle = 'rgba(240,180,110,.25)'; ctx.strokeRect(x - w / 2 + 4, y - 58, w - 8, 198); }
function drawShoe(x, y, on) {
  ctx.strokeStyle = on ? '#f0b443' : 'rgba(246,230,200,.2)'; ctx.lineWidth = 4; ctx.lineCap = 'butt';
  ctx.beginPath(); ctx.arc(x, y, 7, Math.PI * .85, Math.PI * 2.15, false); ctx.stroke();
}

loop(input, update, draw);
// test hooks (harmless in production): state for the playtest script
window.__stage = { get state() { return G.state; }, get S() { return S; }, score };
