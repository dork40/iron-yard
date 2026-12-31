// Shared bits for the little arcade games on gobbagoosh.com: canvas sizing, a fixed 60 Hz loop,
// keyboard + touch + gamepad input, composed music loops, synthesized effects and local best scores.
// Plain JS, no build step.

const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } },
};

/* ------------------------------------------------------------------ audio */
const A = { ctx: null, master: null, music: null, sfx: null, buf: {}, src: null, want: null };
const pref = Object.assign({ music: true, sound: true, v: 1 }, store.get('gg-arcade-audio', {}));
const MUSIC_LEVEL = 0.25 * 0.8;
const musicOn = () => pref.sound && pref.music;

function ensureAudio() {
  if (A.ctx) { if (A.ctx.state === 'suspended' && !document.hidden) A.ctx.resume(); return A.ctx; }
  const C = window.AudioContext || window.webkitAudioContext; if (!C) return null;
  A.ctx = new C();
  A.master = A.ctx.createGain(); A.master.connect(A.ctx.destination);
  A.music = A.ctx.createGain(); A.music.connect(A.master);
  A.sfx = A.ctx.createGain(); A.sfx.connect(A.master);
  applyPref();
  // another tab or app in front: silent, and the music goes on where it was when the game is back
  document.addEventListener('visibilitychange', () => { (document.hidden ? A.ctx.suspend() : A.ctx.resume()).catch(() => { }); });
  return A.ctx;
}
function applyPref() {
  if (!A.ctx) return;
  const t = A.ctx.currentTime;
  A.music.gain.setTargetAtTime(musicOn() ? MUSIC_LEVEL : 0, t, .05);
  A.sfx.gain.setTargetAtTime(pref.sound ? .9 : 0, t, .02);
  if (A.want) playMusic(A.want); // if it was switched on just now
}
async function playMusic(name) {
  A.want = name;
  if (!A.ctx || !musicOn()) return; // music that is off isn't downloaded, applyPref() asks again
  try {
    const buffer = await (A.buf[name] ||= loadMusic(name));
    if (A.want !== name || (A.src && A.src._name === name)) return;
    if (A.src) try { A.src.stop(); } catch { }
    const s = A.ctx.createBufferSource(); s.buffer = buffer; s.loop = true; s._name = name;
    s.connect(A.music); s.start(); A.src = s;
  } catch { delete A.buf[name]; /* music is optional, the next round tries again */ }
}
async function loadMusic(name) {
  const r = await fetch(new URL(`audio/${name}.ogg`, import.meta.url));
  return A.ctx.decodeAudioData(await r.arrayBuffer());
}
export function musicGain() { return A.music ? A.music.gain.value : 0; }

// tiny synth for effects: everything is shaped noise or oscillators, nothing sampled.
// Online games go on in a hidden tab: their sounds are dropped there, or they would all play at once on coming back.
export const sfx = {
  tone(f = 440, d = .12, type = 'square', v = .2, slide = 0, delay = 0) {
    const c = A.ctx; if (!c || !pref.sound || document.hidden) return;
    const t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, f + slide), t + d);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + .005); g.gain.exponentialRampToValueAtTime(.0008, t + d);
    o.connect(g); g.connect(A.sfx); o.start(t); o.stop(t + d + .02);
  },
  noise(d = .15, v = .3, f = 1200, q = 1, type = 'bandpass', delay = 0, sweep = 0) {
    const c = A.ctx; if (!c || !pref.sound || document.hidden) return;
    const t = c.currentTime + delay, len = Math.ceil(c.sampleRate * d);
    const b = c.createBuffer(1, len, c.sampleRate), x = b.getChannelData(0);
    for (let i = 0; i < len; i++) x[i] = Math.random() * 2 - 1;
    const s = c.createBufferSource(); s.buffer = b;
    const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, t); fl.Q.value = q;
    if (sweep) fl.frequency.exponentialRampToValueAtTime(Math.max(40, f + sweep), t + d);
    const g = c.createGain(); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.0008, t + d);
    s.connect(fl); fl.connect(g); g.connect(A.sfx); s.start(t);
  },
};

/* ------------------------------------------------------------------ chrome: back link + toggles */
const ICON = {
  music: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V6l10-2v12" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="6.5" cy="18" r="2.6" fill="currentColor"/><circle cx="16.5" cy="16" r="2.6" fill="currentColor"/></svg>',
  sound: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path class="w" d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
};
function chrome() {
  const bar = document.createElement('div'); bar.className = 'gg-bar';
  bar.innerHTML = `<a class="gg-back" href="/#games" aria-label="Back to gobbagoosh games">← <span>gobbagoosh</span></a>
  <div class="gg-tog"><button class="gg-m" aria-label="Music">${ICON.music}</button><button class="gg-s" aria-label="Sound">${ICON.sound}</button></div>`;
  document.body.append(bar);
  const m = bar.querySelector('.gg-m'), s = bar.querySelector('.gg-s');
  const paint = () => {
    m.classList.toggle('off', !pref.music); m.setAttribute('aria-pressed', String(pref.music)); m.title = pref.music ? 'Music on (M)' : 'Music off (M)';
    s.classList.toggle('off', !pref.sound); s.setAttribute('aria-pressed', String(pref.sound)); s.title = pref.sound ? 'Sound on (N)' : 'Sound off (N)';
  };
  const flip = k => { pref[k] = !pref[k]; store.set('gg-arcade-audio', pref); ensureAudio(); applyPref(); paint(); };
  // pointerdown so a tap never also lands on the game underneath
  for (const [b, k] of [[m, 'music'], [s, 'sound']]) {
    b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); flip(k); b.blur(); });
    b.addEventListener('click', e => { if (e.detail === 0) flip(k); }); // keyboard activation
  }
  bar.addEventListener('pointerdown', e => e.stopPropagation());
  addEventListener('keydown', e => { if (e.repeat || /^(INPUT|TEXTAREA)$/.test(e.target?.tagName)) return; if (e.code === 'KeyM') flip('music'); if (e.code === 'KeyN') flip('sound'); });
  paint();
  return { flip };
}

/* ------------------------------------------------------------------ input */
// Game code asks for actions: input.pressed('jump') is true only on the step a fresh press happened,
// input.down('jump') while held. Gamepad follows whichever pad was touched last, prefers "standard".
export function makeInput(keys, padMap) {
  const held = new Set(), fresh = new Set();
  const byCode = {};
  for (const [act, codes] of Object.entries(keys)) for (const c of codes) (byCode[c] ||= []).push(act);
  addEventListener('keydown', e => {
    const acts = byCode[e.code]; if (!acts || /^(INPUT|TEXTAREA)$/.test(e.target?.tagName)) return;
    // in the room lobby the browser presses buttons with the space bar and follows links with Enter, as on any page
    if ((e.code === 'Space' && e.target?.tagName === 'BUTTON' || e.code === 'Enter' && e.target?.tagName === 'A') && document.querySelector('.mp:not([hidden])')) { ensureAudio(); input.last = 'key'; return; }
    e.preventDefault(); if (e.repeat) return;
    ensureAudio(); input.last = 'key';
    for (const a of acts) { if (!held.has(a)) fresh.add(a); held.add(a); }
  });
  addEventListener('keyup', e => { const acts = byCode[e.code]; if (acts) for (const a of acts) held.delete(a); });
  addEventListener('blur', () => held.clear());

  let pad = null; const padPrev = {}; const padHeld = new Set();
  const stick = { x: 0, y: 0, rx: 0, ry: 0 };
  function pollPad() {
    const pads = [...(navigator.getGamepads ? navigator.getGamepads() : [])].filter(Boolean);
    for (const p of pads) {
      const prev = padPrev[p.index] || [];
      const now = p.buttons.map(b => b.pressed || b.value > .5);
      const moved = now.some((v, i) => v && !prev[i]) || p.axes.some((a, i) => i < 4 && Math.abs(a) > .5 && p.mapping === 'standard');
      if (moved && (!pad || p.mapping === 'standard' || pad.mapping !== 'standard' || now.some((v, i) => v && !prev[i]))) pad = p;
      padPrev[p.index] = now;
    }
    if (pad) pad = pads.find(p => p.index === pad.index) || null;
    padHeld.clear(); stick.x = stick.y = stick.rx = stick.ry = 0;
    if (!pad) return;
    const b = i => !!(pad.buttons[i] && (pad.buttons[i].pressed || pad.buttons[i].value > .5));
    const dz = v => Math.abs(v) < .2 ? 0 : v;
    stick.x = dz(pad.axes[0] || 0); stick.y = dz(pad.axes[1] || 0);
    stick.rx = dz(pad.axes[2] || 0); stick.ry = dz(pad.axes[3] || 0);
    for (const [act, list] of Object.entries(padMap)) for (const it of list) {
      let on = false;
      if (typeof it === 'number') on = b(it);
      else if (it === 'up') on = b(12) || stick.y < -.6; else if (it === 'down') on = b(13) || stick.y > .6;
      else if (it === 'left') on = b(14) || stick.x < -.6; else if (it === 'right') on = b(15) || stick.x > .6;
      if (on) padHeld.add(act);
    }
  }
  const padWas = new Set();
  const input = {
    last: 'key', stick,
    poll() {
      pollPad();
      for (const a of padHeld) if (!padWas.has(a)) { fresh.add(a); input.last = 'pad'; ensureAudio(); }
      padWas.clear(); for (const a of padHeld) padWas.add(a);
    },
    pressed(a) { return fresh.has(a); },
    down(a) { return held.has(a) || padHeld.has(a) || input.touch.has(a); },
    press(a) { fresh.add(a); }, // used by touch / click buttons
    touch: new Set(),
    endStep() { fresh.clear(); },
    get pad() { return pad; },
  };
  return input;
}

// Another tab, window or app in front: whoever lets go of a mouse button or finger there, the game never hears of it.
export function onAway(fn) {
  addEventListener('blur', fn);
  document.addEventListener('visibilitychange', () => { if (document.hidden) fn(); });
}

/* ------------------------------------------------------------------ canvas + loop */
// fit(): logical size where the shorter side stays readable; returns {W,H,scale}
// size may be [w, h] or a function returning it (to pick a different framing in portrait)
export function makeCanvas(canvas, size, h0) {
  const ctx = canvas.getContext('2d');
  const view = { W: 0, H: 0, s: 1, dpr: 1 };
  function fit() {
    const [minW, minH] = typeof size === 'function' ? size() : Array.isArray(size) ? size : [size, h0];
    const w = innerWidth, h = innerHeight, dpr = Math.min(devicePixelRatio || 1, 2);
    const s = Math.min(w / minW, h / minH);
    view.s = s; view.W = w / s; view.H = h / s; view.dpr = dpr;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
  }
  addEventListener('resize', fit); fit();
  view.ctx = ctx;
  view.begin = () => ctx.setTransform(view.s * view.dpr, 0, 0, view.s * view.dpr, 0, 0);
  view.toWorld = (cx, cy) => ({ x: cx / view.s, y: cy / view.s });
  return view;
}

export function loop(input, update, draw) {
  const STEP = 1 / 60; let acc = 0, last = performance.now();
  function frame(now) {
    acc += Math.min(.25, (now - last) / 1000); last = now;
    input.poll();
    let first = true;
    while (acc >= STEP) { update(STEP, first); if (first) input.endStep(); first = false; acc -= STEP; }
    draw(acc / STEP);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

/* ------------------------------------------------------------------ boot */
export function boot({ music }) {
  const ui = chrome();
  A.want = music;
  const wake = () => { ensureAudio(); };
  addEventListener('pointerdown', wake, { capture: true });
  addEventListener('touchend', wake, { capture: true });
  addEventListener('contextmenu', e => e.preventDefault());
  return { ...ui, music: playMusic, audio: ensureAudio, best: (k, v) => { if (v !== undefined) { const b = store.get(k, 0); if (v > b) store.set(k, v); return Math.max(b, v); } return store.get(k, 0); }, store };
}

export const rand = (a, b) => a + Math.random() * (b - a);
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const coarse = () => matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches;
