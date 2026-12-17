// Rope 'Em: sixty seconds in the corral. Throw the loop where the steer is going to be, chain catches for a
// bigger multiplier, leave the black bull alone.
import { boot, makeInput, makeCanvas, loop, sfx, rand, clamp, coarse } from '../kit.js';

const app = boot({ music: 'corral' });
const view = makeCanvas(document.getElementById('c'), () => innerHeight > innerWidth * 1.1 ? [420, 760] : [960, 600]);
const input = makeInput(
  { throw: ['Space', 'Enter', 'KeyJ'], left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], up: ['ArrowUp', 'KeyW'], down: ['ArrowDown', 'KeyS'], pause: ['KeyP', 'Escape'] },
  { throw: [0, 7, 5], pause: [9] },
);
const BEST = 'gg-corral-best', ROUND = 60;
const G = { state: 'title', t: 0 };
let S;
const AIM = { x: 0, y: 0, mouse: false };

function pen() { // corral rectangle in world units, leaves room for the rider at the bottom
  const { W, H } = view, port = H > W, top = port ? 150 : 96;
  return { l: 22, r: W - 22, t: top, b: H - (port ? 150 : 100), gate: { x: 22 + Math.min(130, (W - 44) * .25), w: 80 } };
}
const rider = () => { const p = pen(); return { x: view.W / 2, y: p.b + (view.H > view.W ? 70 : 52) }; };

function reset() {
  const p = pen();
  S = { time: ROUND, score: 0, combo: 0, best: 0, herd: [], rope: null, pops: [], prints: [], dust: [], spawnT: 0, catches: 0, throws: 0, over: 0, newBest: false, shake: 0, tick: 6 };
  AIM.x = view.W / 2; AIM.y = (p.t + p.b) / 2;
  for (let i = 0; i < 4; i++) S.herd.push(beast(i === 3 ? 'calf' : 'steer', true));
}
const KINDS = {
  steer: { r: 20, speed: 72, dash: 190, pts: 1, color: '#7b4a2a', patch: '#e9dcc4' },
  calf: { r: 13, speed: 95, dash: 240, pts: 2, color: '#a8683a', patch: '#f1e6d0' },
  brass: { r: 21, speed: 120, dash: 270, pts: 5, color: '#c8902f', patch: '#f6d27a' },
  bull: { r: 26, speed: 60, dash: 230, pts: -3, color: '#1c1512', patch: '#2a201b' },
};
function beast(kind, inside) {
  const p = pen(), k = KINDS[kind];
  const b = { kind, ...k, x: inside ? rand(p.l + 60, p.r - 60) : p.gate.x + rand(-30, 30), y: inside ? rand(p.t + 50, p.b - 80) : p.t - 30,
    a: inside ? rand(0, 7) : Math.PI / 2, want: rand(0, 7), v: k.speed, turnT: rand(.5, 2), dashT: 0, gait: rand(0, 7), caught: 0, entering: !inside, seed: Math.random() };
  return b;
}
function spawn() {
  const left = ROUND - S.time, n = S.herd.filter(b => !b.caught).length, cap = left > 30 ? 6 : 5;
  if (n >= cap) return;
  const r = Math.random(), hasBull = S.herd.some(b => b.kind === 'bull');
  const kind = !hasBull && left > 8 && r < .2 ? 'bull' : r < .3 && left > 15 ? 'brass' : r < .55 ? 'calf' : 'steer';
  if (kind === 'brass' && S.herd.some(b => b.kind === 'brass')) return S.herd.push(beast('steer'));
  S.herd.push(beast(kind)); if (kind === 'bull') snort();
}

/* ---------------------------------------------------------------- input: mouse / touch aim + throw */
const cv = document.getElementById('c');
cv.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { const p = view.toWorld(e.clientX, e.clientY); AIM.x = p.x; AIM.y = p.y; AIM.mouse = true; input.last = 'mouse'; } });
cv.addEventListener('pointerdown', e => {
  e.preventDefault(); const p = view.toWorld(e.clientX, e.clientY); AIM.x = p.x; AIM.y = p.y;
  input.last = e.pointerType === 'touch' ? 'touch' : 'mouse'; input.press('throw');
});

/* ---------------------------------------------------------------- update */
function update(dt) {
  G.t += dt;
  const p = pen();
  // aim with keys / stick (pad uses either stick)
  const sx = (input.down('right') ? 1 : 0) - (input.down('left') ? 1 : 0) + input.stick.x + input.stick.rx;
  const sy = (input.down('down') ? 1 : 0) - (input.down('up') ? 1 : 0) + input.stick.y + input.stick.ry;
  if (sx || sy) { const m = Math.hypot(sx, sy), sp = 560 * Math.min(1, m); AIM.x += sx / Math.max(1, m) * sp * dt; AIM.y += sy / Math.max(1, m) * sp * dt; }
  AIM.x = clamp(AIM.x, p.l, p.r); AIM.y = clamp(AIM.y, p.t, p.b);

  if (G.state !== 'run') {
    if (G.state === 'over') S.over += dt;
    if (G.state === 'pause') { if (input.pressed('pause') || input.pressed('throw')) G.state = 'run'; return; }
    wander(dt, p);
    if (input.pressed('throw') && (G.state === 'title' || S.over > .9)) { reset(); G.state = 'run'; whoosh(); }
    return;
  }
  if (input.pressed('pause')) { G.state = 'pause'; return; }
  S.time -= dt;
  if (S.time <= 5 && S.time > 0 && Math.ceil(S.time) < S.tick) { S.tick = Math.ceil(S.time); sfx.tone(1200, .05, 'square', .06); }
  if (S.time <= 0) return finish();
  S.spawnT -= dt; if (S.spawnT <= 0) { S.spawnT = rand(1.4, 2.6); spawn(); }
  S.shake = Math.max(0, S.shake - dt * 20);

  if (input.pressed('throw') && !S.rope) {
    const r = rider(), d = Math.hypot(AIM.x - r.x, AIM.y - r.y);
    S.rope = { x0: r.x, y0: r.y, x: AIM.x, y: AIM.y, t: 0, dur: .2 + d / 1300, phase: 'out', target: null }; S.throws++; whoosh();
  }
  rope(dt);
  wander(dt, p);
  S.pops.forEach(o => { o.t += dt; }); S.pops = S.pops.filter(o => o.t < 1.1);
  S.prints.forEach(o => { o.t += dt; }); S.prints = S.prints.filter(o => o.t < 4);
  S.dust.forEach(o => { o.t += dt; o.x += o.vx * dt; o.y += o.vy * dt; }); S.dust = S.dust.filter(o => o.t < .8);
}
function rope(dt) {
  const R = S.rope; if (!R) return;
  R.t += dt;
  if (R.phase === 'out' && R.t >= R.dur) {
    // loop lands: anything whose head/body is inside the loop is caught; nearest wins
    const LOOP = 32;
    let best = null, bd = 1e9;
    for (const b of S.herd) { if (b.caught || b.entering) continue; const d = Math.hypot(b.x - R.x, b.y - R.y); if (d < LOOP + b.r * .45 && d < bd) { bd = d; best = b; } }
    if (best) {
      best.caught = .001; R.phase = 'drag'; R.target = best; R.t = 0;
      if (best.kind === 'bull') { S.combo = 0; S.score = Math.max(0, S.score - 3); S.shake = 8; pop(best.x, best.y, '-3', '#e0715a'); snort(); sfx.noise(.3, .35, 200, 1, 'lowpass'); best.dashT = 1; best.caught = 0; R.phase = 'snap'; R.t = 0; }
      else {
        S.combo = Math.min(S.combo + 1, 8); const mult = Math.min(4, 1 + Math.floor(S.combo / 2)), pts = best.pts * mult;
        S.score += pts; S.catches++; pop(best.x, best.y, `+${pts}${mult > 1 ? ` ×${mult}` : ''}`, best.kind === 'brass' ? '#f6d27a' : '#f3e3c3');
        snap(); moo(best.kind);
      }
    } else {
      R.phase = 'back'; R.t = 0; S.combo = 0; thud();
      for (const b of S.herd) if (Math.hypot(b.x - R.x, b.y - R.y) < 110) { b.dashT = .6; b.want = Math.atan2(b.y - R.y, b.x - R.x); }
      for (let i = 0; i < 8; i++) S.dust.push({ x: R.x, y: R.y, vx: rand(-60, 60), vy: rand(-60, 60), t: 0 });
    }
  } else if (R.phase === 'drag') {
    const b = R.target, r = rider(), f = Math.min(1, R.t / .9);
    b.x += (r.x - b.x) * f * .08; b.y += (r.y - 30 - b.y) * f * .08; R.x = b.x; R.y = b.y;
    if (R.t > .9) { S.herd = S.herd.filter(x => x !== b); S.rope = null; }
  } else if ((R.phase === 'back' || R.phase === 'snap') && R.t > .32) S.rope = null;
}
function wander(dt, p) {
  for (const b of S.herd) {
    if (b.caught) continue;
    if (b.entering) { b.y += 90 * dt; b.gait += dt * 9; if (b.y > p.t + 40) b.entering = false; continue; }
    b.turnT -= dt; b.dashT = Math.max(0, b.dashT - dt);
    if (b.turnT <= 0) { b.turnT = rand(.6, 2.2) / (b.kind === 'calf' ? 1.6 : 1); b.want = b.a + rand(-1.6, 1.6); if (Math.random() < (b.kind === 'calf' ? .25 : .1)) b.dashT = rand(.4, .9); if (Math.random() < .12) b.v = 0; else b.v = b.speed * rand(.7, 1.2); }
    // the bull drifts toward wherever the rope is aimed, to get in the way
    if (b.kind === 'bull' && Math.random() < dt * .8) b.want = Math.atan2(AIM.y - b.y, AIM.x - b.x) + rand(-.5, .5);
    // fences push the heading back inside
    const m = 46;
    if (b.x < p.l + m) b.want = 0; else if (b.x > p.r - m) b.want = Math.PI;
    if (b.y < p.t + m) b.want = Math.PI / 2; else if (b.y > p.b - m) b.want = -Math.PI / 2;
    let da = ((b.want - b.a + Math.PI * 3) % (Math.PI * 2)) - Math.PI; b.a += clamp(da, -3 * dt, 3 * dt);
    const sp = b.dashT ? b.dash : b.v;
    b.x += Math.cos(b.a) * sp * dt; b.y += Math.sin(b.a) * sp * dt;
    b.x = clamp(b.x, p.l + b.r, p.r - b.r); b.y = clamp(b.y, p.t + b.r, p.b - b.r);
    // herd personal space
    for (const o of S.herd) if (o !== b && !o.caught) { const dx = b.x - o.x, dy = b.y - o.y, d = Math.hypot(dx, dy), md = b.r + o.r + 4; if (d < md && d > 0) { b.x += dx / d * (md - d) * .5; b.y += dy / d * (md - d) * .5; } }
    b.gait += dt * (sp / 9);
    if (sp > 20 && Math.random() < dt * sp / 18) S.prints.push({ x: b.x - Math.cos(b.a) * b.r, y: b.y - Math.sin(b.a) * b.r, a: b.a, t: 0, s: b.r / 17 });
    if (b.dashT && Math.random() < .3) S.dust.push({ x: b.x - Math.cos(b.a) * b.r, y: b.y - Math.sin(b.a) * b.r, vx: rand(-20, 20), vy: rand(-20, 20), t: 0 });
  }
}
function finish() {
  G.state = 'over'; S.over = 0; S.time = 0; S.rope = null;
  const prev = app.best(BEST); app.best(BEST, S.score); S.newBest = S.score > prev && S.score > 0;
  sfx.noise(.6, .2, 3000, 1, 'bandpass', 0, -2000); [392, 330, 392, 523].forEach((f, i) => sfx.tone(f, .25, 'triangle', .12, 0, .1 + i * .14));
}
const pop = (x, y, s, c) => S.pops.push({ x, y, s, c, t: 0 });

/* ---------------------------------------------------------------- sound */
function whoosh() { sfx.noise(.28, .22, 500, 2, 'bandpass', 0, 1800); }
function snap() { sfx.noise(.06, .35, 1500, 2, 'bandpass'); sfx.tone(180, .1, 'triangle', .15, -60); }
function thud() { sfx.noise(.16, .3, 180, 1, 'lowpass'); }
function moo(kind) { const f = kind === 'calf' ? 260 : 150; sfx.tone(f, .45, 'sawtooth', .05, -f * .3, .05); sfx.tone(f * 1.01, .45, 'triangle', .07, -f * .3, .05); }
function snort() { sfx.noise(.25, .3, 400, 1.5, 'bandpass', 0, -200); sfx.noise(.2, .25, 350, 1.5, 'bandpass', .28, -150); }

/* ---------------------------------------------------------------- drawing */
const ctx = view.ctx;
function ground() {
  const { W, H } = view, p = pen();
  ctx.fillStyle = '#3a2a1c'; ctx.fillRect(0, 0, W, H); // outside: darker scrub
  for (let i = 0; i < 60; i++) { ctx.fillStyle = i % 3 ? 'rgba(90,110,60,.25)' : 'rgba(30,20,12,.3)'; const x = (i * 173) % W, y = (i * 97) % H; ctx.beginPath(); ctx.ellipse(x, y, 6 + i % 5, 3 + i % 3, i, 0, 7); ctx.fill(); }
  // sand inside the pen, raked in arcs, with a long warm light
  const g = ctx.createLinearGradient(p.l, p.t, p.r, p.b); g.addColorStop(0, '#c99a62'); g.addColorStop(1, '#a87947');
  ctx.fillStyle = g; ctx.fillRect(p.l, p.t, p.r - p.l, p.b - p.t);
  ctx.strokeStyle = 'rgba(120,80,40,.13)'; ctx.lineWidth = 1.2;
  for (let i = 0; i < 26; i++) { ctx.beginPath(); ctx.arc(p.l + (i * 131) % (p.r - p.l), p.t + (i * 89) % (p.b - p.t), 30 + i % 4 * 18, i, i + 1.2); ctx.stroke(); }
  ctx.fillStyle = 'rgba(255,240,210,.06)'; for (let i = 0; i < 120; i++) ctx.fillRect(p.l + (i * 37.7) % (p.r - p.l), p.t + (i * 61.3) % (p.b - p.t), 2, 2);
  ctx.fillStyle = 'rgba(70,40,20,.18)'; for (let i = 0; i < 90; i++) ctx.fillRect(p.l + (i * 53.1) % (p.r - p.l), p.t + (i * 29.9) % (p.b - p.t), 1.5, 1.5);
  // water trough in a corner
  ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(p.r - 92, p.t + 16, 64, 24);
  ctx.fillStyle = '#5a3a22'; ctx.fillRect(p.r - 96, p.t + 10, 64, 24); ctx.fillStyle = '#4c6f73'; ctx.fillRect(p.r - 92, p.t + 14, 56, 16);
  ctx.fillStyle = 'rgba(255,255,255,.2)'; ctx.fillRect(p.r - 86, p.t + 18, 18, 2);
}
function fence() {
  const p = pen(), post = (x, y) => { ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(x - 3, y - 1, 10, 10); ctx.fillStyle = '#4a3020'; ctx.fillRect(x - 5, y - 5, 10, 10); ctx.fillStyle = '#6b4a30'; ctx.fillRect(x - 5, y - 5, 10, 3); };
  const rail = (x1, y1, x2, y2) => { ctx.strokeStyle = 'rgba(0,0,0,.3)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(x1 + 3, y1 + 4); ctx.lineTo(x2 + 3, y2 + 4); ctx.stroke(); ctx.strokeStyle = '#7a5434'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.strokeStyle = 'rgba(255,220,170,.2)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x1, y1 - 1.5); ctx.lineTo(x2, y2 - 1.5); ctx.stroke(); };
  const gl = p.gate.x - p.gate.w / 2, gr = p.gate.x + p.gate.w / 2;
  rail(p.l, p.t, gl, p.t); rail(gr, p.t, p.r, p.t); rail(p.l, p.b, p.r, p.b); rail(p.l, p.t, p.l, p.b); rail(p.r, p.t, p.r, p.b);
  // open gate swung outward
  rail(gr, p.t, gr + p.gate.w * .55, p.t - p.gate.w * .7);
  const step = 64;
  for (let x = p.l; x <= p.r + 1; x += (p.r - p.l) / Math.round((p.r - p.l) / step)) { if (x < gl - 2 || x > gr + 2 || Math.abs(x - gl) < 3 || Math.abs(x - gr) < 3) post(x, p.t); post(x, p.b); }
  for (let y = p.t; y <= p.b + 1; y += (p.b - p.t) / Math.round((p.b - p.t) / step)) { post(p.l, y); post(p.r, y); }
  post(gl, p.t); post(gr, p.t);
}
function drawBeast(b) {
  ctx.save(); ctx.translate(b.x, b.y);
  if (b.entering) ctx.globalAlpha = clamp((b.y - (pen().t - 30)) / 30, 0, 1);
  // shadow (sun low in the west: shadow falls east)
  ctx.fillStyle = 'rgba(40,20,8,.3)'; ctx.beginPath(); ctx.ellipse(6, 5, b.r * 1.25, b.r * .8, b.a, 0, 7); ctx.fill();
  ctx.rotate(b.a);
  const r = b.r, sw = Math.sin(b.gait * 2), legs = b.caught ? 0 : sw;
  ctx.fillStyle = shade(b.color, -.3);
  for (const [lx, ly, ph] of [[.55, -.55, 1], [.55, .55, -1], [-.6, -.55, -1], [-.6, .55, 1]]) { ctx.beginPath(); ctx.ellipse(r * lx + legs * ph * r * .22, r * ly * 1.05, r * .22, r * .14, 0, 0, 7); ctx.fill(); }
  // tail
  ctx.strokeStyle = shade(b.color, -.35); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-r * 1.1, 0); ctx.quadraticCurveTo(-r * 1.5, Math.sin(G.t * 5 + b.seed * 9) * r * .4, -r * 1.7, Math.sin(G.t * 5 + b.seed * 9 + 1) * r * .5); ctx.stroke();
  // body
  ctx.fillStyle = b.color; ctx.beginPath(); ctx.ellipse(0, 0, r * 1.15, r * .72, 0, 0, 7); ctx.fill();
  if (b.kind !== 'bull') { ctx.fillStyle = b.patch; ctx.beginPath(); ctx.ellipse(-r * .3, -r * .15 + b.seed * r * .3, r * .38, r * .28, b.seed * 3, 0, 7); ctx.fill(); ctx.beginPath(); ctx.ellipse(r * .35, r * .25, r * .2, r * .16, 1, 0, 7); ctx.fill(); }
  ctx.fillStyle = 'rgba(255,230,190,.16)'; ctx.beginPath(); ctx.ellipse(-r * .1, -r * .3, r * .8, r * .25, 0, 0, 7); ctx.fill();
  // head + horns
  const hb = b.caught ? 0 : Math.sin(b.gait * 2) * r * .05;
  ctx.fillStyle = shade(b.color, -.12); ctx.beginPath(); ctx.ellipse(r * 1.2 + hb, 0, r * .42, r * .34, 0, 0, 7); ctx.fill();
  ctx.fillStyle = b.kind === 'calf' ? '#00000000' : b.kind === 'bull' ? '#d9cfbf' : b.kind === 'brass' ? '#fff2c0' : '#efe4cc';
  if (b.kind !== 'calf') {
    const span = b.kind === 'bull' ? .9 : b.kind === 'brass' ? 1.5 : 1.25;
    ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = b.kind === 'bull' ? 4 : 2.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(r * 1.15, -r * .2); ctx.quadraticCurveTo(r * 1.05, -r * span, r * 1.45, -r * span * 1.05); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(r * 1.15, r * .2); ctx.quadraticCurveTo(r * 1.05, r * span, r * 1.45, r * span * 1.05); ctx.stroke();
  }
  if (b.kind === 'bull') { ctx.fillStyle = '#c4433a'; ctx.beginPath(); ctx.arc(r * 1.45, -r * .14, 1.8, 0, 7); ctx.arc(r * 1.45, r * .14, 1.8, 0, 7); ctx.fill(); }
  ctx.restore(); ctx.globalAlpha = 1;
}
function shade(hex, f) { const n = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)); return `rgb(${n.map(v => Math.round(clamp(v * (1 + f), 0, 255))).join(',')})`; }
function drawRider() {
  const r = rider(), a = S.rope ? Math.atan2(S.rope.y - r.y, S.rope.x - r.x) : -Math.PI / 2;
  ctx.save(); ctx.translate(r.x, r.y);
  ctx.fillStyle = 'rgba(30,15,5,.35)'; ctx.beginPath(); ctx.ellipse(8, 6, 30, 14, 0, 0, 7); ctx.fill();
  // horse from above, facing up
  ctx.fillStyle = '#5b3824'; ctx.beginPath(); ctx.ellipse(0, 4, 13, 26, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(0, -28, 7, 12, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#2a1a10'; ctx.fillRect(-2, -20, 4, 24); // mane
  ctx.strokeStyle = '#2a1a10'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, 30); ctx.quadraticCurveTo(Math.sin(G.t * 3) * 6, 40, Math.sin(G.t * 3 + 1) * 4, 48); ctx.stroke();
  // rider: hat brim + crown, arm toward the rope
  ctx.fillStyle = '#6a4a2e'; ctx.beginPath(); ctx.ellipse(-12, 0, 6, 8, 0, 0, 7); ctx.ellipse(12, 0, 6, 8, 0, 0, 7); ctx.fill(); // chaps
  ctx.fillStyle = '#c9b48a'; ctx.beginPath(); ctx.ellipse(0, 2, 10, 8, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = '#c9b48a'; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(6 + Math.cos(a) * 16, Math.sin(a) * 16); ctx.stroke();
  ctx.fillStyle = '#2e1f15'; ctx.beginPath(); ctx.ellipse(0, 0, 14, 12, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#45301f'; ctx.beginPath(); ctx.ellipse(0, -1, 7, 6, 0, 0, 7); ctx.fill();
  ctx.restore();
  // idle loop spinning overhead when ready
  if (!S.rope && G.state === 'run') {
    const sp = G.t * 9; ctx.strokeStyle = '#d8c08a'; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.ellipse(r.x + 6 + Math.cos(sp) * 6, r.y - 18 + Math.sin(sp) * 3, 20, 9, 0, 0, 7); ctx.stroke();
  }
}
function drawRope() {
  const R = S.rope; if (!R) return;
  const r = rider(), hx = r.x + 8, hy = r.y - 6;
  let x, y, lift = 0, rad = 30;
  if (R.phase === 'out') { const f = R.t / R.dur; x = R.x0 + (R.x - R.x0) * f; y = R.y0 + (R.y - R.y0) * f; lift = Math.sin(f * Math.PI) * 40; rad = 22 + f * 8; }
  else if (R.phase === 'drag') { x = R.x; y = R.y; rad = R.target.r * .6; }
  else { const f = Math.min(1, R.t / .32); x = R.x + (hx - R.x) * f; y = R.y + (hy - R.y) * f; rad = 30 * (1 - f) + 6; }
  ctx.strokeStyle = 'rgba(30,15,5,.3)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(x + 5, y + 5, rad, rad * .8, 0, 0, 7); ctx.stroke(); // loop shadow on the sand
  ctx.strokeStyle = '#e2cc95'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(hx, hy); ctx.quadraticCurveTo((hx + x) / 2, (hy + y) / 2 - lift + (R.phase === 'back' ? 20 : 0), x, y - lift - rad * .7); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(x, y - lift, rad, rad * .8, Math.sin(G.t * 8) * .2, 0, 7); ctx.stroke();
}
function reticle() {
  if (G.state !== 'run' || (input.last === 'touch' && !S.rope)) return;
  const pulse = 1 + Math.sin(G.t * 6) * .05, c = S.rope ? 'rgba(255,240,210,.25)' : 'rgba(255,240,210,.85)';
  ctx.strokeStyle = c; ctx.lineWidth = 1.6; ctx.setLineDash([5, 5]); ctx.beginPath(); ctx.arc(AIM.x, AIM.y, 30 * pulse, 0, 7); ctx.stroke(); ctx.setLineDash([]);
  ctx.beginPath(); ctx.moveTo(AIM.x - 5, AIM.y); ctx.lineTo(AIM.x + 5, AIM.y); ctx.moveTo(AIM.x, AIM.y - 5); ctx.lineTo(AIM.x, AIM.y + 5); ctx.stroke();
}
function text(s, x, y, size, color, align = 'center') { ctx.font = `italic ${size}px "Instrument Serif", Georgia, serif`; ctx.textAlign = align; ctx.fillStyle = color; ctx.fillText(s, x, y); }
function mono(s, x, y, size, color, align = 'center') { ctx.font = `500 ${size}px "Geist Mono", monospace`; ctx.textAlign = align; ctx.fillStyle = color; ctx.fillText(s, x, y); }
const hint = () => input.last === 'pad' ? 'press Ⓐ' : (input.last === 'touch' || coarse()) ? 'tap' : 'click or press space';

function draw() {
  view.begin(); const { W, H } = view, p = pen();
  ctx.save(); if (S.shake) ctx.translate(rand(-S.shake, S.shake), rand(-S.shake, S.shake));
  ground();
  for (const o of S.prints) { ctx.fillStyle = `rgba(80,50,25,${.22 * (1 - o.t / 4)})`; ctx.save(); ctx.translate(o.x, o.y); ctx.rotate(o.a); ctx.beginPath(); ctx.ellipse(0, -3 * o.s, 2.2 * o.s, 1.6 * o.s, 0, 0, 7); ctx.ellipse(0, 3 * o.s, 2.2 * o.s, 1.6 * o.s, 0, 0, 7); ctx.fill(); ctx.restore(); }
  for (const o of S.dust) { ctx.fillStyle = `rgba(220,180,130,${.35 * (1 - o.t / .8)})`; ctx.beginPath(); ctx.arc(o.x, o.y, 4 + o.t * 14, 0, 7); ctx.fill(); }
  for (const b of S.herd) drawBeast(b);
  fence();
  drawRider(); drawRope(); reticle();
  for (const o of S.pops) { ctx.globalAlpha = 1 - o.t / 1.1; text(o.s, o.x, o.y - 20 - o.t * 40, 30, o.c); ctx.globalAlpha = 1; }
  ctx.restore();
  // HUD above the pen
  const hy = p.t - (H > W ? 52 : 40);
  if (G.state !== 'title') {
    mono(`${S.score}`, W / 2, hy, 26, '#f6e6c8');
    const mult = Math.min(4, 1 + Math.floor(S.combo / 2));
    mono(`${Math.ceil(S.time)}s  ·  ${S.catches} roped${mult > 1 ? `  ·  ×${mult}` : ''}`, W / 2, hy + 20, 12, S.time < 6 ? '#f08a6a' : 'rgba(246,230,200,.65)');
    ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.fillRect(p.l, p.t - 10, p.r - p.l, 3); ctx.fillStyle = '#e8b25a'; ctx.fillRect(p.l, p.t - 10, (p.r - p.l) * clamp(S.time / ROUND, 0, 1), 3);
  }
  if (G.state === 'title' || G.state === 'over' || G.state === 'pause') {
    const cy = (p.t + p.b) / 2 - 40, w = Math.min(460, W - 30);
    ctx.fillStyle = 'rgba(28,16,9,.78)'; ctx.fillRect(W / 2 - w / 2, cy - 70, w, 200); ctx.strokeStyle = 'rgba(240,180,110,.3)'; ctx.strokeRect(W / 2 - w / 2 + 4, cy - 66, w - 8, 192);
    if (G.state === 'title') {
      text('Rope ’Em', W / 2, cy, 60, '#f6e6c8');
      mono('SIXTY SECONDS IN THE CORRAL', W / 2, cy + 26, 12, '#e3a46a');
      mono(W < 500 ? 'lead the steers · chain catches' : 'throw where the steer is going · chain catches', W / 2, cy + 52, 12, 'rgba(246,230,200,.8)');
      mono('calf 2 · gold longhorn 5 · bull −3', W / 2, cy + 70, 12, 'rgba(246,230,200,.8)');
      const b = app.best(BEST); if (b) mono(`best ${b}`, W / 2, cy + 96, 13, '#f0b443');
      if (Math.floor(G.t * 2) % 2 === 0) mono(`${hint()} to start`.toUpperCase(), W / 2, cy + 118, 13, '#f6e6c8');
    } else if (G.state === 'over') {
      text(S.newBest ? 'New best, partner' : 'Time', W / 2, cy, 52, '#f6e6c8');
      mono(`${S.score} points · ${S.catches}/${S.throws} throws · best ${app.best(BEST)}`, W / 2, cy + 30, W < 500 ? 11 : 13, '#f0b443');
      if (S.over > .9 && Math.floor(G.t * 2) % 2 === 0) mono(`${hint()} to go again`.toUpperCase(), W / 2, cy + 70, 13, '#f6e6c8');
    } else text('Paused', W / 2, cy + 20, 54, '#f6e6c8');
  }
}

reset();
loop(input, update, draw);
window.__corral = { get state() { return G.state; }, get S() { return S; }, AIM, pen, rider };
