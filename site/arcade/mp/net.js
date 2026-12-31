// Online rooms for the arcade party games (Bottle Brawl, Dust Devil Derby): server picking, the room lobby
// (create / join by 4-letter code / share link), input batching with sequence numbers for prediction replay,
// snapshot interpolation and the offline / waking-server states. Talks to the authority servers' /v1/arcade.
const SERVERS = [
  { id: 'us-west', prefix: 'W', name: 'US West', url: 'https://high-noon-authority-us-west.onrender.com' },
  { id: 'eu-central', prefix: 'E', name: 'Europe', url: 'https://high-noon-authority-eu-central.onrender.com' },
];
// local testing: ?server=http://127.0.0.1:8795 (only honoured on localhost pages)
const qs = new URLSearchParams(location.search);
const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && qs.get('server');
if (LOCAL) for (const s of SERVERS) s.url = LOCAL;
export const COLORS = ['#c4533a', '#3f86a8', '#d9a23a', '#6f9a52'];
export const COLOR_NAMES = ['Red', 'Blue', 'Gold', 'Sage'];
const NAMES = ['Dusty', 'Calamity', 'Tex', 'Lefty', 'Mags', 'Rattler', 'Doc', 'Belle', 'Hank', 'Ruby', 'Slim', 'Josie', 'Clem', 'Etta'];
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } } };
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

async function status(s, ms) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms), t0 = performance.now();
  try { const r = await fetch(s.url + '/v1/status', { signal: ctl.signal, cache: 'no-store' }); if (!r.ok) throw 0; return { s, ms: performance.now() - t0 }; }
  finally { clearTimeout(t); }
}
// fastest server that answers; free hosting sleeps when idle, so keep trying for up to a minute
async function pickServer(onWait) {
  const deadline = Date.now() + 70_000;
  let n = 0;
  while (Date.now() < deadline) {
    try { return (await Promise.any(SERVERS.map(s => status(s, n ? 20_000 : 6_000)))).s; }
    catch { n++; onWait?.(n); await new Promise(r => setTimeout(r, 1500)); }
  }
  throw new Error('no server');
}

// Steps the server hasn't answered yet, 1.5 s at most. More would arrive all at once after a gap in the connection,
// and the server throws out whoever sends more than 90 messages in a second.
const UNANSWERED = 90;
// ms without a word from the server, after which it has given the seat away (it does that after 20 to 40 s). The
// browser alone may take many minutes to notice that a connection is gone.
const GONE = 42_000;

/* ------------------------------------------------------------------ net session */
export class Net {
  constructor(game, handlers) { this.game = game; this.h = handlers; this.ws = null; this.seq = 0; this.pending = []; this.out = []; this.ping = null; this.snaps = []; this.you = 0; this.asked = this.heard = 0; }
  async open(server) {
    this.server = server;
    return new Promise((res, rej) => {
      const ws = new WebSocket(server.url.replace(/^http/, 'ws') + '/v1/arcade'); this.ws = ws;
      let opened = false;
      const t = setTimeout(() => { if (!opened) { try { ws.close(); } catch { } rej(new Error('timeout')); } }, 25_000);
      ws.onopen = () => { opened = true; clearTimeout(t); res(); this.looked = performance.now(); this.pinger = setInterval(() => this.look(), 2000); };
      ws.onerror = () => { if (!opened) { clearTimeout(t); rej(new Error('socket')); } };
      ws.onclose = e => { clearInterval(this.pinger); if (opened && !this.closing) this.h.lost?.(e.reason || ''); };
      ws.onmessage = ev => { let m; try { m = JSON.parse(ev.data); } catch { return; } this.recv(m); };
    });
  }
  look() {
    const now = performance.now(), slept = now - this.looked > 5000; this.looked = now; // after a sleep, answers may still be waiting to be read
    if (!this.asked) this.send({ t: 'ping', c: this.asked = now });
    else if (!slept && now - Math.max(this.asked, this.heard) > GONE) { this.close(); this.h.lost?.(''); }
  }
  send(m) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  close() { this.closing = true; try { this.send({ t: 'leave' }); this.ws?.close(); } catch { } clearInterval(this.pinger); }
  recv(m) {
    this.heard = performance.now();
    if (m.t === 'pong') { this.asked = 0; this.ping = Math.round(performance.now() - m.c); return; }
    if (m.t === 'snap') {
      while (this.pending.length && this.pending[0][0] <= m.ack) this.pending.shift();
      m.at = performance.now(); this.snaps.push(m); if (this.snaps.length > 30) this.snaps.shift();
      this.h.snap?.(m); return;
    }
    if (m.t === 'start') { this.snaps = []; this.pending = this.pending.filter(p => p[0] > m.ack); this.you = m.you; }
    if (m.t === 'room') this.you = m.you;
    this.h[m.t]?.(m);
  }
  // the connection has a gap: steps don't count until the server answers again
  get waiting() { return this.pending.length >= UNANSWERED; }
  // one input row per 60 Hz step; sent in pairs (30 messages/s). 0 if it can't be sent now
  input(row) {
    if (this.waiting) return 0;
    const s = ++this.seq; this.pending.push([s, row]); this.out.push(row);
    if (this.out.length >= 2) this.flush();
    return s;
  }
  flush() { if (!this.out.length) return; this.send({ t: 'in', s: this.seq - this.out.length + 1, k: this.out }); this.out = []; }
  // two snapshots around render time (100 ms behind the newest) for smooth remote players
  sample(delay = 105) {
    const S = this.snaps; if (!S.length) return null;
    const at = performance.now() - delay;
    for (let i = S.length - 1; i > 0; i--) if (S[i - 1].at <= at) { const a = S[i - 1], b = S[i]; return { a, b, k: Math.max(0, Math.min(1, (at - a.at) / Math.max(1, b.at - a.at))) }; }
    return { a: S[0], b: S[0], k: 0 };
  }
  get latest() { return this.snaps[this.snaps.length - 1]; }
}

/* ------------------------------------------------------------------ lobby overlay */
// opts: { game, title, sub, blurb, controls: [[label, text], ...], onStart(msg), onSnap(msg), onEnd(msg), onRoom(msg), resultLine(r) }
export function lobby(opts) {
  const root = document.createElement('div'); root.className = 'mp'; root.innerHTML = `<div class="mp-card" role="dialog" aria-label="${esc(opts.title)}"></div>`;
  document.body.append(root);
  const card = root.firstElementChild;
  const L = { root, net: null, room: null, state: 'menu', visible: true, error: '', wait: '' };
  let name = store.get('gg-mp-name', '') || NAMES[Math.floor(Math.random() * NAMES.length)];
  const want = (qs.get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  let typed = want;
  const shareURL = code => `${location.origin}${location.pathname}?room=${code}`;

  function show(on) { L.visible = on; root.hidden = !on; if (on) setTimeout(() => { if (document.activeElement === document.body) (card.querySelector('[data-auto]') || card.querySelector('button'))?.focus({ preventScroll: true }); }, 30); }
  // The browser drops a click whose button is replaced before it is let go. So while one is held down, what is new in
  // the same room waits until just after the click.
  let held = false, waits = false, drawn = '';
  const place = () => `${L.state} ${L.room?.code}`;
  const refresh = () => { if (held && place() === drawn) waits = true; else render(); };
  const letGo = () => { held = false; if (waits) setTimeout(() => { if (waits && !held && place() === drawn) render(); }, 50); };
  card.addEventListener('pointerdown', () => { held = true; });
  card.addEventListener('keydown', e => { if (e.code === 'Space' && e.target.tagName === 'BUTTON') held = true; });
  for (const type of ['pointerup', 'pointercancel', 'blur']) addEventListener(type, letGo);
  addEventListener('keyup', e => { if (e.code === 'Space') letGo(); });
  function render() {
    waits = false; drawn = place();
    const focus = card.contains(document.activeElement) ? document.activeElement : null, caret = focus?.selectionStart;
    const r = L.room, me = L.net?.you, host = r && r.host === me;
    const head = `<header class="mp-head"><p class="mp-eyebrow">${esc(opts.sub)}</p><h1>${esc(opts.title)}</h1></header>`;
    let body = '';
    if (L.state === 'menu') {
      body = `<p class="mp-blurb">${opts.blurb}</p>
      <label class="mp-field"><span>Your name</span><input id="mp-name" maxlength="14" autocomplete="off" spellcheck="false" value="${esc(name)}"></label>
      <div class="mp-actions"><button class="mp-btn mp-primary" id="mp-create" data-auto>Open a room</button></div>
      <div class="mp-join"><input id="mp-code" placeholder="ABCD" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Room code" value="${esc(typed)}"><button class="mp-btn" id="mp-join">Join</button></div>
      <dl class="mp-controls">${opts.controls.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
    } else if (L.state === 'busy') {
      body = `<div class="mp-wait"><span class="mp-spin" aria-hidden="true"></span><p>${esc(L.wait)}</p></div><div class="mp-actions"><button class="mp-btn" id="mp-back" data-auto>Back</button></div>`;
    } else if (L.state === 'lobby' || L.state === 'results') {
      const res = L.state === 'results' && r.results ? `<ol class="mp-results">${r.results.map(x => `<li style="--c:${COLORS[x.slot]}"><b>${['1st', '2nd', '3rd', '4th'][x.place - 1]}</b><span>${esc(x.name)}${x.id === me ? ' <i>(you)</i>' : ''}</span><em>${opts.resultLine(x)}</em></li>`).join('')}</ol>` : '';
      const slots = [0, 1, 2, 3].map(s => { const p = r.players.find(p => p.slot === s); return `<li class="${p ? '' : 'empty'}" style="--c:${COLORS[s]}"><i></i><span>${p ? esc(p.name) + (p.id === me ? ' (you)' : '') + (p.id === r.host ? ' <small>host</small>' : '') : 'open seat'}</span></li>`; }).join('');
      body = `${res}<div class="mp-code"><span>Room</span><b id="mp-roomcode">${esc(r.code)}</b><button class="mp-btn mp-small" id="mp-share">${navigator.share && matchMedia('(pointer: coarse)').matches ? 'Share link' : 'Copy link'}</button></div>
      <p class="mp-note">Friends open <b>${esc(location.host + location.pathname)}</b> and type the code, or use the link.</p>
      <ul class="mp-seats">${slots}</ul>
      <div class="mp-actions">${host ? `<button class="mp-btn mp-primary" id="mp-start" data-auto>${L.state === 'results' ? 'Go again' : r.players.length < 2 ? 'Start (alone, for practice)' : `Start — ${r.players.length} players`}</button>` : `<p class="mp-note">Waiting for ${esc(r.players.find(p => p.id === r.host)?.name || 'the host')} to start…</p>`}<button class="mp-btn" id="mp-leave"${host ? '' : ' data-auto'}>Leave</button></div>
      <p class="mp-fine">${esc(L.net.server.name)} server · ${L.net.ping != null ? L.net.ping + ' ms' : '…'}</p>`;
    }
    card.innerHTML = head + (L.error ? `<p class="mp-error" role="alert">${esc(L.error)}</p>` : '') + body;
    bind();
    const same = focus?.id && card.querySelector(`#${focus.id}`);
    if (same) { same.focus({ preventScroll: true }); if (caret != null) same.setSelectionRange(caret, caret); }
  }
  function bind() {
    const $ = id => card.querySelector('#' + id);
    $('mp-name')?.addEventListener('input', e => { name = e.target.value; store.set('gg-mp-name', name.trim()); });
    const code = $('mp-code');
    code?.addEventListener('input', () => { typed = code.value = code.value.toUpperCase().replace(/[^A-Z]/g, ''); });
    code?.addEventListener('keydown', e => { if (e.key === 'Enter') join(code.value); });
    $('mp-create')?.addEventListener('click', create);
    $('mp-join')?.addEventListener('click', () => join(code.value));
    $('mp-back')?.addEventListener('click', toMenu);
    $('mp-leave')?.addEventListener('click', toMenu);
    $('mp-start')?.addEventListener('click', () => L.net.send({ t: 'start' }));
    $('mp-share')?.addEventListener('click', async e => {
      const url = shareURL(L.room.code), b = e.currentTarget;
      try { if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: opts.title, text: `Room ${L.room.code} — ${opts.title}`, url }); else { await navigator.clipboard.writeText(url); b.textContent = 'Copied'; } }
      catch { b.textContent = L.room.code; }
    });
  }
  function toMenu() { L.net?.close(); L.net = null; L.room = null; L.state = 'menu'; L.error = ''; history.replaceState(null, '', location.pathname + (LOCAL ? `?server=${encodeURIComponent(LOCAL)}` : '')); render(); show(true); opts.onLeave?.(); }
  function busy(text) { L.state = 'busy'; L.wait = text; L.error = ''; render(); }
  function fail(text) { L.net?.close(); L.net = null; L.state = 'menu'; L.error = text; render(); }
  function offline() { return !navigator.onLine ? 'You are offline. Online rooms need an internet connection — reconnect and try again.' : ''; }
  async function connect(server) {
    const net = new Net(opts.game, {
      welcome() { net.send({ t: 'hello', name: name.trim() || 'Stranger' }); },
      room(m) { L.room = m; if (m.state !== 'playing') { const was = L.state; L.state = m.state; const go = () => { if (L.room === m) { refresh(); show(true); } }; if (m.state === 'results' && was !== 'results' && !L.visible) setTimeout(go, 2200); else go(); history.replaceState(null, '', `${location.pathname}?room=${m.code}${LOCAL ? `&server=${encodeURIComponent(LOCAL)}` : ''}`); } opts.onRoom?.(m); },
      err(m) { if (L.state === 'busy') fail(m.msg); else { L.error = m.msg; refresh(); } },
      start(m) { L.error = ''; L.state = 'playing'; show(false); opts.onStart(m, net); },
      snap(m) { opts.onSnap?.(m, net); },
      end(m) { opts.onEnd?.(m, net); },
      lost(reason) { L.net = null; L.state = 'menu'; L.room = null; L.error = (offline() || 'Lost the connection to the game server.') + (reason ? ` (${reason})` : ''); render(); show(true); opts.onLeave?.(); },
    });
    L.net = net; await net.open(server); return net;
  }
  async function create() {
    const o = offline(); if (o) { L.error = o; return render(); }
    busy('Finding the nearest server…');
    try {
      const s = await pickServer(n => { if (L.state === 'busy') { L.wait = n === 1 ? 'Waking the server up — free hosting naps when nobody is playing. This can take up to a minute…' : 'Still waking the server…'; refresh(); } });
      if (L.state !== 'busy') return;
      busy(`Opening a room on the ${s.name} server…`);
      const net = await connect(s); net.send({ t: 'create', game: opts.game });
    } catch { if (L.state === 'busy') fail(offline() || 'Could not reach a game server. Try again in a moment.'); }
  }
  async function join(code) {
    code = (code || '').toUpperCase().replace(/[^A-Z]/g, '');
    if (code.length !== 4) { L.error = 'Room codes are 4 letters.'; return render(); }
    const o = offline(); if (o) { L.error = o; return render(); }
    const s = SERVERS.find(s => s.prefix === code[0]) || SERVERS[0];
    busy(`Riding over to room ${code}…`);
    let tries = 0;
    for (;;) {
      try { await status(s, 20_000); break; } catch { if (++tries > 3 || L.state !== 'busy') return L.state === 'busy' && fail(offline() || 'Could not reach that room’s server. Try again in a moment.'); L.wait = 'Waking the server up — this can take up to a minute…'; refresh(); }
    }
    if (L.state !== 'busy') return;
    try { const net = await connect(s); net.send({ t: 'join', code, game: opts.game }); } catch { fail('Could not reach that room’s server.'); }
  }
  // gamepad / arrow-key focus movement while the panel is up
  L.nav = (dir) => {
    const items = [...card.querySelectorAll('button, input')].filter(e => !e.disabled);
    if (!items.length) return;
    const i = items.indexOf(document.activeElement);
    if (dir === 'ok') { (document.activeElement?.tagName === 'BUTTON' ? document.activeElement : items.find(e => e.tagName === 'BUTTON'))?.click(); return; }
    if (dir === 'back') { if (L.state !== 'menu') toMenu(); return; }
    items[(i + (dir === 'down' ? 1 : -1) + items.length) % items.length].focus();
  };
  L.leave = toMenu;
  L.refresh = () => { if (L.visible && L.state !== 'menu') { const f = card.querySelector('.mp-fine'); if (f && L.net) f.textContent = `${L.net.server.name} server · ${L.net.ping != null ? L.net.ping + ' ms' : '…'}`; } };
  setInterval(L.refresh, 2000);
  addEventListener('online', () => { if (L.state === 'menu' && L.error) { L.error = ''; render(); } });
  addEventListener('offline', () => { if (L.state === 'menu') { L.error = offline(); render(); } });
  render(); show(true);
  if (want.length === 4) join(want);
  return L;
}
