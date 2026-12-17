// Bones at the Copper Pot: poker dice against the house. The dealer throws first, in the open; then you
// get three throws to beat her, holding what you like between throws, with one chance to double.
import { boot, makeInput, makeCanvas, loop, sfx, rand, clamp, coarse } from '../kit.js';

const app = boot({ music: 'saloon' });
const view = makeCanvas(document.getElementById('c'), () => innerHeight > innerWidth * 1.1 ? [420, 760] : [960, 600]);
const input = makeInput(
  { h1: ['Digit1', 'Numpad1'], h2: ['Digit2', 'Numpad2'], h3: ['Digit3', 'Numpad3'], h4: ['Digit4', 'Numpad4'], h5: ['Digit5', 'Numpad5'],
    ok: ['Enter', 'NumpadEnter', 'KeyZ'], roll: ['Space', 'KeyR'], stand: ['KeyS'], dbl: ['KeyD'],
    left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight'], up: ['ArrowUp', 'KeyW'], down: ['ArrowDown'] },
  { ok: [0], roll: [2], stand: [3], dbl: [5], left: ['left'], right: ['right'], up: ['up'], down: ['down'] },
);

const KEY = 'gg-bones-run', BEST = 'gg-bones-best';
const run = Object.assign({ bank: 100, peak: 100, hands: 0, won: 0 }, app.store.get(KEY, {}));
const save = () => app.store.set(KEY, run);
const G = {
  phase: 'bet', t: 0, bet: 10, dealer: dice(), player: dice(), rolls: 0, doubled: false,
  msg: 'Evening. Bones are five dice, best poker hand takes the pot.', result: null, focus: 0, anim: 0, chips: [], flash: 0,
};
if (run.bank <= 0) G.phase = 'broke';
function dice() { return Array.from({ length: 5 }, () => ({ v: 1 + (Math.random() * 6 | 0), held: false, spin: 0, ox: 0, oy: 0, rot: 0, show: 1 + (Math.random() * 6 | 0) })); }

/* ---------------------------------------------------------------- hands */
const NAMES = ['Nothing', 'One pair', 'Two pair', 'Three of a kind', 'Low straight', 'High straight', 'Full house', 'Four of a kind', 'Five of a kind'];
function judge(vs) {
  const c = [0, 0, 0, 0, 0, 0, 0]; vs.forEach(v => c[v]++);
  const groups = [1, 2, 3, 4, 5, 6].filter(v => c[v]).sort((a, b) => c[b] - c[a] || b - a);
  const shape = groups.map(v => c[v]).join('');
  const s = [...vs].sort().join('');
  let r = 0;
  if (shape === '5') r = 8; else if (shape === '41') r = 7; else if (shape === '32') r = 6;
  else if (s === '23456') r = 5; else if (s === '12345') r = 4;
  else if (shape === '311') r = 3; else if (shape === '221') r = 2; else if (shape === '2111') r = 1;
  return { r, key: [r, ...groups], name: NAMES[r], groups, c };
}
const cmp = (a, b) => { for (let i = 0; i < Math.max(a.key.length, b.key.length); i++) { const d = (a.key[i] || 0) - (b.key[i] || 0); if (d) return d; } return 0; };

// house strategy: keep the biggest group; chase a straight from four in a row; reroll the rest
function houseHolds(ds) {
  const vs = ds.map(d => d.v), j = judge(vs);
  if (j.r >= 4 && j.r !== 7) return ds.map(() => true);
  const has = v => vs.includes(v);
  for (const run4 of [[2, 3, 4, 5], [3, 4, 5, 6], [1, 2, 3, 4]]) if (j.r <= 1 && run4.every(has)) {
    const used = new Set(); return ds.map(d => run4.includes(d.v) && !used.has(d.v) && used.add(d.v));
  }
  const keep = new Set(j.groups.filter(v => j.c[v] >= 2));
  if (!keep.size) keep.add(Math.max(...vs) >= 5 ? Math.max(...vs) : 0);
  if (j.r === 2) { keep.clear(); keep.add(j.groups[0]); keep.add(j.groups[1]); }
  return ds.map(d => keep.has(d.v));
}

/* ---------------------------------------------------------------- flow */
const wait = s => new Promise(r => setTimeout(r, s * 1000));
let busy = false;
async function throwDice(ds, who) {
  const moving = ds.filter(d => !d.held);
  if (!moving.length) return;
  for (const d of moving) { d.v = 1 + (Math.random() * 6 | 0); d.spin = rand(.45, .7); d.rot = rand(-1, 1) * 6; d.ox = rand(-60, -20); d.oy = rand(-20, 20); }
  clatter(moving.length, who === 'house' ? .6 : 1);
  await wait(.75);
}
async function deal(bet) {
  if (busy || bet > run.bank) return;
  busy = true; G.bet = bet; G.doubled = false; G.result = null;
  run.bank -= bet; save(); chip();
  G.dealer = dice(); G.player = dice(); G.rolls = 0;
  for (const d of [...G.dealer, ...G.player]) { d.spin = 0; d.hidden = true; }
  G.phase = 'house'; G.msg = pick(['House throws first.', 'Watch close now.', "Let's see what the cup says."]);
  G.dealer.forEach(d => d.hidden = false);
  await throwDice(G.dealer, 'house');
  for (let i = 0; i < 2; i++) {
    const keep = houseHolds(G.dealer); if (keep.every(Boolean)) break;
    G.dealer.forEach((d, k) => d.held = keep[k]);
    await wait(.45);
    await throwDice(G.dealer, 'house');
  }
  G.dealer.forEach(d => d.held = false);
  const h = judge(G.dealer.map(d => d.v));
  G.msg = `House shows ${h.name.toLowerCase()}. ${h.r >= 6 ? pick(['Good luck, sugar.', 'Beat that.', 'Pot looks lonely already.']) : h.r <= 1 ? pick(['Your table to lose.', "Don't laugh.", 'Cup was cold.']) : pick(['Your throw.', 'Go on.', 'Three throws to beat it.'])}`;
  G.player.forEach(d => { d.hidden = false; d.held = false; });
  await throwDice(G.player, 'you'); G.rolls = 1;
  G.phase = 'hold'; G.focus = 0; busy = false;
}
async function reroll() {
  if (busy || G.phase !== 'hold' || G.rolls >= 3) return;
  if (G.player.every(d => d.held)) { G.msg = "All held. Stand, or let one go."; return; }
  busy = true; await throwDice(G.player, 'you'); G.rolls++; busy = false;
  if (G.rolls >= 3) settle();
}
function double() {
  if (busy || G.phase !== 'hold' || G.doubled || G.rolls >= 3 || run.bank < G.bet) return;
  run.bank -= G.bet; G.bet *= 2; G.doubled = true; save(); chip(); chip(.08);
  G.msg = pick(['Doubled. Bold.', 'Big talk. House calls.', 'Pot just got heavy.']);
}
function settle() {
  G.player.forEach(d => d.held = false);
  const p = judge(G.player.map(d => d.v)), h = judge(G.dealer.map(d => d.v)), c = cmp(p, h);
  run.hands++;
  let pay = 0;
  if (c > 0) { const mult = p.r === 8 ? 4 : p.r === 7 ? 3 : 2; pay = G.bet * mult; run.won++; }
  else if (c === 0) pay = G.bet;
  run.bank += pay; run.peak = Math.max(run.peak, run.bank); save(); app.best(BEST, run.peak);
  G.result = { c, pay, p, h, net: pay - G.bet };
  G.flash = 1;
  if (c > 0) { G.msg = p.r >= 7 ? pick(['Well I\'ll be.', 'Lord. Take it.', 'Somebody fetch the sheriff.']) : pick(['Yours.', 'Fair and square.', 'Enjoy it while it lasts.', 'Hm. Again?']); win(p.r >= 7); }
  else if (c === 0) { G.msg = 'Dead even. Stakes go back.'; sfx.tone(440, .2, 'triangle', .1); }
  else { G.msg = pick(['House takes it.', 'Better luck, partner.', 'The pot remembers its way home.', 'Thank you kindly.']); lose(); }
  G.phase = run.bank <= 0 ? 'broke' : 'done';
  if (G.phase === 'broke') G.msg = "That's the last of it. Come back with fresh money.";
}
function newStake() { Object.assign(run, { bank: 100, peak: 100, hands: 0, won: 0 }); save(); G.phase = 'bet'; G.result = null; G.msg = 'Fresh hundred on the table. Pick a stake.'; G.dealer = dice(); G.player = dice(); }
function pick(a) { return a[Math.random() * a.length | 0]; }

/* ---------------------------------------------------------------- sound */
function clatter(n, v = 1) {
  sfx.noise(.08, .12 * v, 900, 1, 'bandpass'); // cup rattle
  for (let i = 0; i < n * 2 + 2; i++) { const d = .12 + i * rand(.04, .09); sfx.noise(.03, rand(.12, .25) * v, rand(1800, 3800), 6, 'bandpass', d); sfx.tone(rand(500, 900), .03, 'triangle', .05 * v, 0, d); }
}
function chip(d = 0) { sfx.tone(2400, .05, 'sine', .12, -300, d); sfx.noise(.04, .1, 5000, 3, 'bandpass', d); }
function win(big) { [523, 659, 784, big ? 1046 : 0].forEach((f, i) => f && sfx.tone(f, .3, 'triangle', .13, 0, i * .09)); for (let i = 0; i < 6; i++) chip(.3 + i * .06); }
function lose() { sfx.tone(220, .35, 'triangle', .12, -40); sfx.tone(165, .5, 'triangle', .12, -20, .2); }
function click() { sfx.noise(.025, .18, 2600, 4, 'bandpass'); }

/* ---------------------------------------------------------------- layout + hit testing */
function layout() {
  const { W, H } = view, port = H > W;
  const L = { port };
  if (port) {
    const o = Math.max(0, (H - 760) / 3);
    L.dealer = { x: W / 2, y: 120 + o * .5 };
    L.msg = { x: W / 2, y: 222 + o * .6 };
    L.hDice = { x: W / 2, y: 322 + o, s: 46 };
    L.pot = { x: W / 2, y: 410 + o };
    L.pDice = { x: W / 2, y: 490 + o, s: 58 };
    L.hint = { x: W / 2, y: 598 + o };
    L.btnY = 646 + o * 1.3; L.bank = { x: W / 2, y: 716 + o * 1.6 };
  } else {
    const o = Math.max(0, (H - 600) / 3);
    L.dealer = { x: W / 2, y: 102 + o * .5 };
    L.msg = { x: W / 2, y: 204 + o * .6 };
    L.hDice = { x: W / 2, y: 268 + o, s: 50 };
    L.pot = { x: W / 2, y: 346 + o };
    L.pDice = { x: W / 2, y: 420 + o, s: 68 };
    L.hint = { x: W / 2, y: 420 + o + 34 + 60, align: 'center' };
    L.btnY = H - 44 - o * .4; L.bank = { x: 24, y: H - 24 };
  }
  return L;
}
const diePos = (row, i) => { const gap = row.s * 1.22; return { x: row.x + (i - 2) * gap, y: row.y }; };
function buttons() {
  const L = layout(), { W } = view, y = L.btnY, b = [];
  const mk = (id, label, sub, on = true) => b.push({ id, label, sub, on });
  if (G.phase === 'bet' || G.phase === 'done') for (const v of [5, 10, 25, 50]) mk('bet' + v, `$${v}`, G.phase === 'done' ? 'again' : 'stake', v <= run.bank);
  else if (G.phase === 'hold') {
    mk('roll', `Throw`, `${3 - G.rolls} left`, G.rolls < 3);
    mk('dbl', 'Double', G.doubled ? 'done' : `+$${G.bet}`, !G.doubled && run.bank >= G.bet);
    mk('stand', 'Stand', 'call it');
  } else if (G.phase === 'broke') mk('stake', 'New stake', '$100');
  const bw = Math.min(L.port ? 92 : 132, (W - 40) / b.length - 10), gap = bw + 12;
  b.forEach((x, i) => Object.assign(x, { x: W / 2 + (i - (b.length - 1) / 2) * gap, y, w: bw, h: 58 }));
  return b;
}
function focusables() {
  const f = [];
  if (G.phase === 'hold') G.player.forEach((d, i) => f.push({ kind: 'die', i }));
  buttons().forEach(b => b.on && f.push({ kind: 'btn', id: b.id }));
  return f;
}
function activate(t) {
  if (!t) return;
  if (t.kind === 'die') { if (G.phase === 'hold' && !busy) { G.player[t.i].held = !G.player[t.i].held; click(); } return; }
  const id = t.id;
  if (id.startsWith('bet')) deal(+id.slice(3));
  else if (id === 'roll') reroll();
  else if (id === 'dbl') double();
  else if (id === 'stand') { if (!busy && G.phase === 'hold') settle(); }
  else if (id === 'stake') newStake();
  click();
}
// pointerdown + geometric hit test (generous on touch)
document.getElementById('c').addEventListener('pointerdown', e => {
  e.preventDefault(); input.last = e.pointerType === 'touch' ? 'touch' : 'mouse';
  const p = view.toWorld(e.clientX, e.clientY), pad = e.pointerType === 'touch' ? 10 : 4;
  const L = layout();
  if (G.phase === 'hold') for (let i = 0; i < 5; i++) {
    const d = diePos(L.pDice, i); if (Math.abs(p.x - d.x) < L.pDice.s / 2 + pad && Math.abs(p.y - d.y) < L.pDice.s / 2 + pad + 14) return activate({ kind: 'die', i });
  }
  for (const b of buttons()) if (b.on && Math.abs(p.x - b.x) < b.w / 2 + pad && Math.abs(p.y - b.y) < b.h / 2 + pad) return activate({ kind: 'btn', id: b.id });
});

/* ---------------------------------------------------------------- update */
function update(dt) {
  G.t += dt; G.flash = Math.max(0, G.flash - dt * .7);
  for (const d of [...G.dealer, ...G.player]) if (d.spin > 0) {
    d.spin -= dt; if (Math.random() < .5) d.show = 1 + (Math.random() * 6 | 0);
    d.ox *= .9; d.oy *= .9; d.rot *= .9;
    if (d.spin <= 0) { d.spin = 0; d.show = d.v; d.ox = d.oy = d.rot = 0; }
  } else d.show = d.v;
  // keys
  for (let i = 1; i <= 5; i++) if (input.pressed('h' + i)) activate({ kind: 'die', i: i - 1 });
  if (input.pressed('roll')) { if (G.phase === 'hold') activate({ kind: 'btn', id: 'roll' }); else if (G.phase === 'bet' || G.phase === 'done') activate({ kind: 'btn', id: 'bet' + (G.bet <= run.bank ? G.bet : 5) }); }
  if (input.pressed('stand')) activate({ kind: 'btn', id: 'stand' });
  if (input.pressed('dbl')) activate({ kind: 'btn', id: 'dbl' });
  const f = focusables();
  if (f.length) {
    G.focus = clamp(G.focus, 0, f.length - 1);
    const dice = f.filter(x => x.kind === 'die').length;
    if (input.pressed('left')) G.focus = (G.focus + f.length - 1) % f.length;
    if (input.pressed('right')) G.focus = (G.focus + 1) % f.length;
    if (input.pressed('down') && G.focus < dice) G.focus = dice;
    if (input.pressed('up') && G.focus >= dice && dice) G.focus = 0;
    if (input.pressed('ok')) activate(f[G.focus]);
  }
}

/* ---------------------------------------------------------------- drawing */
const ctx = view.ctx;
function table() {
  const { W, H } = view;
  ctx.fillStyle = '#140c08'; ctx.fillRect(0, 0, W, H);
  // plank table
  const pw = 46;
  for (let x = -20, i = 0; x < W + pw; x += pw, i++) {
    ctx.fillStyle = ['#3a2316', '#33200f', '#3f2618', '#2f1d12'][i % 4]; ctx.fillRect(x, 0, pw - 2, H);
    ctx.strokeStyle = 'rgba(0,0,0,.22)'; ctx.lineWidth = 1;
    for (let k = 0; k < 4; k++) { ctx.beginPath(); const gx = x + 8 + k * 9 + Math.sin(i * 3 + k) * 3; ctx.moveTo(gx, 0); for (let y = 0; y <= H; y += 40) ctx.lineTo(gx + Math.sin(y * .02 + i + k) * 2.5, y); ctx.stroke(); }
    ctx.fillStyle = '#1a0f09'; for (let y = 60 + i * 37 % 120; y < H; y += 230) { ctx.beginPath(); ctx.arc(x + pw / 2, y, 2, 0, 7); ctx.fill(); }
  }
  // knife scratches + a ring stain, fixed
  ctx.strokeStyle = 'rgba(230,190,140,.07)'; ctx.lineWidth = 1;
  for (let i = 0; i < 14; i++) { const x = (i * 211) % W, y = (i * 137) % H; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 30 + i * 3, y + 6 - i); ctx.stroke(); }
  ctx.strokeStyle = 'rgba(20,10,5,.35)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(W * .82, H * .7, 34, .3, 5.6); ctx.stroke();
  // felt mat for dice
  const L = layout(), mw = Math.min(W - 24, L.port ? 400 : 620), top = L.hDice.y - L.hDice.s * .9, bot = L.pDice.y + L.pDice.s / 2 + 46;
  ctx.fillStyle = '#21321f'; rr(W / 2 - mw / 2, top, mw, bot - top, 14); ctx.fill();
  ctx.strokeStyle = '#8a6a3a'; ctx.lineWidth = 2; rr(W / 2 - mw / 2 + 6, top + 6, mw - 12, bot - top - 12, 10); ctx.stroke();
  ctx.strokeStyle = 'rgba(138,106,58,.35)'; ctx.setLineDash([2, 6]); ctx.beginPath(); ctx.moveTo(W / 2 - mw / 2 + 30, L.pot.y); ctx.lineTo(W / 2 + mw / 2 - 30, L.pot.y); ctx.stroke(); ctx.setLineDash([]);
  // lamp light
  const g = ctx.createRadialGradient(W / 2, L.pot.y - 60, 40, W / 2, L.pot.y, Math.max(W, H) * .75);
  g.addColorStop(0, 'rgba(255,190,110,.16)'); g.addColorStop(.5, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.7)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
}
function rr(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

const PIPS = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };
function die(x, y, s, d, focus, small) {
  if (d.hidden) { ctx.strokeStyle = 'rgba(230,200,150,.15)'; ctx.setLineDash([4, 4]); rr(x - s / 2, y - s / 2, s, s, s * .18); ctx.stroke(); ctx.setLineDash([]); return; }
  const lift = d.held ? -10 : 0;
  ctx.save(); ctx.translate(x + d.ox, y + d.oy + lift); ctx.rotate(d.rot * .2 + (d.spin ? Math.sin(G.t * 30 + x) * .3 : 0));
  ctx.fillStyle = 'rgba(0,0,0,.4)'; rr(-s / 2 + 4, -s / 2 + 6 - lift * .5, s, s, s * .2); ctx.fill();
  const g = ctx.createLinearGradient(-s / 2, -s / 2, s / 2, s / 2); g.addColorStop(0, '#f4ead2'); g.addColorStop(1, '#cdb88f');
  ctx.fillStyle = g; rr(-s / 2, -s / 2, s, s, s * .2); ctx.fill();
  ctx.strokeStyle = 'rgba(80,50,20,.5)'; ctx.lineWidth = 1.2; ctx.stroke();
  // wear speckle
  ctx.fillStyle = 'rgba(120,90,50,.18)'; for (let i = 0; i < 6; i++) ctx.fillRect(((i * 37 + x) % s) - s / 2 + 2, ((i * 53 + y) % s) - s / 2 + 2, 1.5, 1.5);
  const v = d.show, r = s * .085, o = s * .25;
  for (const [px, py] of PIPS[v]) { ctx.fillStyle = v === 1 ? '#8e1f16' : '#2b170e'; ctx.beginPath(); ctx.arc(px * o, py * o, v === 1 ? r * 1.5 : r, 0, 7); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.beginPath(); ctx.arc(px * o + r * .3, py * o + r * .4, r * .45, 0, 7); ctx.fill(); }
  ctx.restore();
  if (d.held) { ctx.fillStyle = '#d8a548'; ctx.font = `500 ${small ? 10 : 12}px "Geist Mono", monospace`; ctx.textAlign = 'center'; ctx.fillText('HELD', x, y + s / 2 + 14); }
  if (focus) { ctx.strokeStyle = '#ffb27a'; ctx.lineWidth = 2; rr(x - s / 2 - 6, y - s / 2 - 6 + lift, s + 12, s + 12, s * .24); ctx.stroke(); }
}

function dealer(x, y) {
  // Ma Calloway: lamp-lit silhouette, hat with a crow feather, a cigarillo that glows when she talks
  ctx.save(); ctx.translate(x, y);
  const glow = ctx.createRadialGradient(0, -10, 10, 0, 0, 120); glow.addColorStop(0, 'rgba(255,170,90,.18)'); glow.addColorStop(1, 'rgba(255,170,90,0)');
  ctx.fillStyle = glow; ctx.fillRect(-140, -120, 280, 220);
  ctx.fillStyle = '#0d0806';
  ctx.beginPath(); ctx.moveTo(-74, 52); ctx.quadraticCurveTo(-64, 2, -24, -4); ctx.lineTo(24, -4); ctx.quadraticCurveTo(64, 2, 74, 52); ctx.closePath(); ctx.fill(); // shoulders
  ctx.fillRect(-10, -18, 20, 18); // neck
  ctx.beginPath(); ctx.ellipse(0, -40, 21, 26, 0, 0, 7); ctx.fill(); // head
  ctx.beginPath(); ctx.ellipse(0, -58, 66, 11, -.06, 0, 7); ctx.fill(); // brim
  ctx.beginPath(); ctx.moveTo(-30, -60); ctx.quadraticCurveTo(-28, -96, 0, -92); ctx.quadraticCurveTo(28, -96, 30, -60); ctx.fill(); // crown
  ctx.strokeStyle = '#0d0806'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(22, -70); ctx.quadraticCurveTo(48, -98, 40, -116); ctx.stroke(); // feather
  ctx.strokeStyle = '#a0662f'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-31, -64); ctx.lineTo(31, -64); ctx.stroke(); // hatband
  // rim light from the lamp
  ctx.strokeStyle = 'rgba(255,178,110,.55)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(0, -40, 21, 26, 0, -.6, .9); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(24, -4); ctx.quadraticCurveTo(64, 2, 74, 52); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(0, -58, 66, 11, -.06, -.4, .5); ctx.stroke();
  // cigarillo
  const talk = busy ? .6 + Math.sin(G.t * 8) * .4 : .35 + Math.sin(G.t * 1.7) * .15;
  ctx.strokeStyle = '#3d2a1c'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(10, -30); ctx.lineTo(30, -26); ctx.stroke();
  ctx.fillStyle = `rgba(255,${120 + talk * 80},60,${.6 + talk * .4})`; ctx.beginPath(); ctx.arc(31, -26, 2.4, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(220,210,200,.12)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(32, -30);
  for (let i = 1; i < 8; i++) ctx.lineTo(32 + Math.sin(G.t * 1.3 + i) * 5 + i * 2, -30 - i * 9); ctx.stroke();
  ctx.restore();
}
function text(s, x, y, size, color, align = 'center') { ctx.font = `italic ${size}px "Instrument Serif", Georgia, serif`; ctx.textAlign = align; ctx.fillStyle = color; ctx.fillText(s, x, y); }
function mono(s, x, y, size, color, align = 'center') { ctx.font = `500 ${size}px "Geist Mono", monospace`; ctx.textAlign = align; ctx.fillStyle = color; ctx.fillText(s, x, y); }
function wrap(s, x, y, w, size, color) {
  ctx.font = `italic ${size}px "Instrument Serif", Georgia, serif`; const words = s.split(' '); let line = '', ly = y;
  for (const wd of words) { const t = line ? line + ' ' + wd : wd; if (ctx.measureText(t).width > w && line) { text(line, x, ly, size, color); line = wd; ly += size * 1.1; } else line = t; }
  text(line, x, ly, size, color);
}
function stack(x, y, amount) {
  const n = Math.min(12, Math.ceil(amount / 5));
  for (let i = 0; i < n; i++) {
    const cx = x + (i % 3) * 22 - 22, cy = y - Math.floor(i / 3) * 5;
    ctx.fillStyle = '#5a1a14'; ctx.beginPath(); ctx.ellipse(cx, cy + 3, 11, 5, 0, 0, 7); ctx.fill();
    ctx.fillStyle = i % 2 ? '#b8322a' : '#e7d6b0'; ctx.beginPath(); ctx.ellipse(cx, cy, 11, 5, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.ellipse(cx, cy, 8, 3.4, 0, 0, 7); ctx.stroke(); ctx.setLineDash([]);
  }
}

function draw() {
  view.begin(); const { W, H } = view, L = layout();
  table();
  dealer(L.dealer.x, L.dealer.y);
  mono('MA CALLOWAY · HOUSE', L.dealer.x, L.dealer.y + 68, 11, 'rgba(240,215,170,.55)');
  wrap(G.msg, L.msg.x, L.msg.y, Math.min(W - 40, 560), L.port ? 19 : 22, '#f3e3c3');
  const f = focusables(), fo = (input.last === 'key' || input.last === 'pad') ? f[G.focus] : null;
  G.dealer.forEach((d, i) => { const p = diePos(L.hDice, i); die(p.x, p.y, L.hDice.s, d, false, true); });
  G.player.forEach((d, i) => { const p = diePos(L.pDice, i); die(p.x, p.y, L.pDice.s, d, fo && fo.kind === 'die' && fo.i === i); });
  const showHand = (ds, y, who) => { if (ds.some(d => d.hidden || d.spin)) return; const j = judge(ds.map(d => d.v)); mono(`${who} · ${j.name.toUpperCase()}`, W / 2, y, 12, '#e9c98a'); };
  if (G.phase !== 'bet' && G.phase !== 'broke' || G.result) { showHand(G.dealer, L.hDice.y + L.hDice.s / 2 + 22, 'HOUSE'); }
  if (G.phase === 'hold' || G.phase === 'done' || G.result) showHand(G.player, L.pDice.y + L.pDice.s / 2 + 34, 'YOU');
  // pot
  if (G.phase === 'house' || G.phase === 'hold') { stack(L.pot.x - 100, L.pot.y + 4, G.bet); stack(L.pot.x + 100, L.pot.y + 4, G.bet); mono(`POT $${G.bet * 2}${G.doubled ? '  DOUBLED' : ''}`, L.pot.x, L.pot.y + 6, 13, '#f3e3c3'); }
  else if (G.result) {
    const r = G.result, col = r.c > 0 ? '#9fd38a' : r.c < 0 ? '#e0715a' : '#e9c98a';
    ctx.globalAlpha = .6 + G.flash * .4; text(r.c > 0 ? `You win $${r.pay}` : r.c < 0 ? `House wins $${G.bet}` : 'Push', L.pot.x, L.pot.y + 10, 30 + G.flash * 6, col); ctx.globalAlpha = 1;
  } else if (G.phase === 'bet') mono('PICK YOUR STAKE', L.pot.x, L.pot.y + 5, 13, 'rgba(243,227,195,.7)');
  if (G.phase === 'hold') mono(coarse() || input.last === 'touch' ? 'tap dice to hold' : input.last === 'pad' ? 'Ⓐ hold · Ⓧ throw · Ⓨ stand · RB double' : '1-5 hold · space throw · S stand · D double', L.hint.x, L.hint.y, 11, 'rgba(243,227,195,.5)', L.hint.align);
  // buttons
  for (const b of buttons()) {
    const foc = fo && fo.kind === 'btn' && fo.id === b.id;
    ctx.globalAlpha = b.on ? 1 : .35;
    ctx.fillStyle = '#2a1a10'; rr(b.x - b.w / 2, b.y - b.h / 2 + 3, b.w, b.h, 6); ctx.fill();
    const g = ctx.createLinearGradient(0, b.y - b.h / 2, 0, b.y + b.h / 2); g.addColorStop(0, '#6b4226'); g.addColorStop(1, '#4a2c19');
    ctx.fillStyle = g; rr(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, 6); ctx.fill();
    ctx.strokeStyle = foc ? '#ffb27a' : '#a77b45'; ctx.lineWidth = foc ? 2.5 : 1.2; ctx.stroke();
    ctx.fillStyle = '#c9a063'; for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { ctx.beginPath(); ctx.arc(b.x + sx * (b.w / 2 - 6), b.y + sy * (b.h / 2 - 6), 1.6, 0, 7); ctx.fill(); }
    text(b.label, b.x, b.y + 4, 24, '#f6e6c8'); mono(b.sub.toUpperCase(), b.x, b.y + 20, 9, 'rgba(246,230,200,.6)');
    ctx.globalAlpha = 1;
  }
  // bankroll
  const best = Math.max(app.best(BEST), run.peak);
  if (L.port) { mono(`BANK $${run.bank}   ·   PEAK $${run.peak}   ·   BEST $${best}`, W / 2, L.bank.y, 12, '#e9c98a'); mono(`${run.won}/${run.hands} hands won`, W / 2, L.bank.y + 18, 11, 'rgba(233,201,138,.55)'); }
  else { mono(`BANK $${run.bank}`, 24, H - 44, 16, '#f3e3c3', 'left'); mono(`peak $${run.peak} · best $${best} · ${run.won}/${run.hands} won`, 24, H - 24, 11, 'rgba(233,201,138,.6)', 'left'); }
  if (G.phase === 'broke') text('Busted', W / 2, L.pot.y + 12, 40, '#e0715a');
}

loop(input, update, draw);
window.__bones = { G, run, layout, diePos, buttons, view, judge, cmp, deal, reroll, settle, double, get busy() { return busy; } };
