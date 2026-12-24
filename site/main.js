// gobbagoosh.com — project index. Plain JS, no build step.

const P = [
  {
    id: 'obsidian', cat: 'software', repo: 'dork40/hyprland-rice', year: 2026,
    name: 'Obsidian', sub: 'Hyprland desktop',
    line: 'A complete Hyprland desktop in one command. Black, glassy, minimal, four looks on one key.',
    tags: ['Hyprland', 'Shell', 'Python'],
    shots: ['rice-noir', 'rice-liquid', 'rice-aurora', 'rice-wardrobe', 'rice-mono'],
    body: `<p>Bar, launcher, lock screen, notifications, wallpapers and a styles switcher, all themed together. Pick Noir, Liquid Glass, Aurora or Mono and everything changes at once.</p>
<p>The installer is tested on clean Arch, Fedora, Ubuntu and Bazzite VMs. There's also a <a href="https://github.com/dork40/hyprland-rice-noai" target="_blank" rel="noopener">no-AI edition</a> without the assistant keys.</p>`,
    links: [['GitHub', 'https://github.com/dork40/hyprland-rice']],
  },
  {
    id: 'lectern', cat: 'software', repo: 'dork40/lectern', year: 2026,
    name: 'Lectern', sub: 'audiobook player',
    line: 'A calm audiobook player for Linux, and now Android. Sleep timers, chapters, boost, casting.',
    tags: ['GTK 4', 'libadwaita', 'GStreamer', 'Kotlin'],
    shots: ['lectern-library', 'lectern-now-playing', 'lectern-book', 'lectern-sleep-timer'],
    body: `<p>Built for long books: a sleep timer that pauses with you, shake to reset, real chapter names even when the file lies about them, and voice boost for quiet narrators.</p>
<p>Casts to AirPlay, Chromecast and Roku, and keeps your place in sync with Smart AudioBook Player.</p>`,
    install: 'sudo pacman -S lectern',
    installNote: 'after adding the dork40 pacman repo',
    links: [['GitHub', 'https://github.com/dork40/lectern'], ['pacman repo', 'https://github.com/dork40/arch-repo']],
  },
  {
    id: 'mural', cat: 'software', repo: 'dork40/mural', year: 2026,
    name: 'Mural', sub: 'live wallpapers',
    line: 'Animated wallpapers, videos and pictures behind your windows and on your login screen.',
    tags: ['Python', 'GLSL', 'Wayland & X11'],
    shots: ['mural-app', 'mural-nebula', 'mural-aurora', 'mural-liquid', 'mural-login'],
    body: `<p>Shader wallpapers take their colours from your theme, so they match the rest of the desktop. Seven free 4K loops of Earth at night from the Space Station are one click each.</p>
<p>Works on Hyprland, Sway, KDE, GNOME, XFCE and i3.</p>`,
    install: 'curl -sL dork40.github.io/mural | bash',
    links: [['GitHub', 'https://github.com/dork40/mural']],
  },
  {
    id: 'clickwell', cat: 'software', repo: 'dork40/clickwell', year: 2026,
    name: 'Clickwell', sub: 'mouse settings',
    line: 'Mouse settings for Linux: RGB colour, speed, scrolling, buttons, and a fix for double-clicking switches.',
    tags: ['Python', 'GTK 4', 'Wayland & X11'],
    shots: ['clickwell-rgb', 'clickwell-rgb-violet', 'clickwell-main'],
    body: `<p>Pick any RGB colour and brightness, or match it to your wallpaper. Lighting is built in for the HyperX Pulsefire Haste, and other RGB mice go through OpenRGB or libratbag.</p>
<p>Speed, acceleration, scrolling, buttons and click debounce work with every mouse. Runs on Hyprland, Sway, KDE, GNOME and X11.</p>`,
    install: 'git clone https://github.com/dork40/clickwell && cd clickwell && ./install.sh',
    links: [['GitHub', 'https://github.com/dork40/clickwell']],
  },
  {
    id: 'wirechat', cat: 'software', repo: 'dork40/wire', year: 2026,
    name: 'wire', sub: 'terminal messenger',
    line: 'Encrypted chat in the terminal: usernames, rooms, groups, file transfer and screen sharing.',
    tags: ['Python', 'WebRTC', 'Android'],
    term: ['$ wire', '  signed in as goosh', '› /join night-shift', '  room open · 3 people · end-to-end encrypted', '  bendr: build passed', '  you: nice. sending the apk', '  ▸ wire.apk  42 MB  ████████████ sent'],
    body: `<p>Every line you type is a message. Ask someone to talk, and when they accept, a room opens on its own. Files are encrypted on the way, and you can share your screen over WebRTC.</p>
<p>Runs on Linux and Windows, with an Android build.</p>`,
    install: 'curl -fsSL https://raw.githubusercontent.com/dork40/wire/main/install-wire.sh | sh',
    links: [['GitHub', 'https://github.com/dork40/wire']],
  },
  {
    id: 'harbor', cat: 'software', year: 2026,
    name: 'Harbor', sub: 'Android app',
    line: 'Your NAS at home and away: switches from your home network to Tailscale when you leave.',
    tags: ['Kotlin', 'Android', 'Tailscale'],
    shots: ['harbor-home', 'harbor-apps', 'harbor-files', 'harbor-app-actions', 'harbor-settings'],
    term: ['at home     →  your NAS over the home network', 'you leave   →  same NAS over Tailscale', 'neither     →  waits quietly, no retry storm'],
    body: `<p>Works with TrueNAS, umbrelOS, ZimaOS, CasaOS and more. If neither route answers it waits instead of hammering the connection.</p>
<p>Not public yet. Screenshots use a made-up NAS.</p>`,
    links: [],
  },
  {
    id: 'highnoon', cat: 'game', repo: 'dork40/iron-yard', year: 2026,
    name: 'High Noon Showdown', sub: 'Wild West duels',
    line: 'One bell, one shot. Quick-draw duels, word duels, daily challenges and online brackets.',
    tags: ['TypeScript', 'three.js', 'WebSockets'],
    shots: ['highnoon'],
    play: '/games/',
    body: `<p>Wait for the bell, then draw. False starts lose, fake-outs are real, and online duels time both players on a shared clock so a player in Europe and one in the US get a fair draw.</p>
<p>Music is composed, not generated. Plays on desktop, phone and controller.</p>`,
    links: [['Play', '/games/']],
  },
  {
    id: 'ironyard', cat: 'game', repo: 'dork40/iron-yard', year: 2026,
    name: 'Iron Yard', sub: '5v5 tactical shooter',
    line: 'Bomb defusal in the browser: buy rounds, four maps, bots that play the objective.',
    tags: ['TypeScript', 'three.js', 'Netcode'],
    shots: ['ironyard'],
    play: '/games/',
    body: `<p>Deathmatch, Arms Race and an aim trainer too. Online rooms run on the server with client prediction and lag-compensated hits, so it plays the same from either side of the ocean.</p>`,
    links: [['Play', '/games/']],
  },
  {
    id: 'stagecoach', cat: 'game', repo: 'dork40/iron-yard', year: 2026,
    name: 'Hell for Leather', sub: 'stagecoach run',
    line: 'Drive the night coach to Silver Fork. Tap to hop the rocks, hold to clear the cactus, mind the rope bridges.',
    tags: ['JavaScript', 'Canvas', 'LMMS'],
    shots: ['stagecoach'],
    play: '/arcade/stagecoach/',
    body: `<p>A one-button runner where how long you hold matters: a tap hops a rock, a full hold clears a cactus and smacks you into the next rope bridge. Three horseshoes per run, and the sky turns from dusk to night the farther you get.</p>
<p>Hand-drawn in code, with a gallop tune written in LMMS. Keyboard, touch or controller.</p>`,
    links: [['Play', '/arcade/stagecoach/']],
  },
  {
    id: 'corral', cat: 'game', repo: 'dork40/iron-yard', year: 2026,
    name: 'Rope ’Em', sub: 'corral roping',
    line: 'Sixty seconds in the corral. Throw the loop where the steer is going, chain catches, leave the bull alone.',
    tags: ['JavaScript', 'Canvas', 'LMMS'],
    shots: ['corral'],
    play: '/arcade/corral/',
    body: `<p>The loop takes a moment to land, so you have to lead them. Calves are quick, the gold longhorn is worth five, and the black bull wanders into your throws on purpose. Catch in a row to build up to ×4.</p>
<p>Mouse, touch or a controller stick.</p>`,
    links: [['Play', '/arcade/corral/']],
  },
  {
    id: 'brawl', cat: 'game', repo: 'dork40/iron-yard', year: 2026,
    name: 'Bottle Brawl', sub: 'online saloon brawl, 2–4 players',
    line: 'Open a room, send your friends the code, and empty the bar at each other. Most knockouts in two minutes wins.',
    tags: ['JavaScript', 'Canvas', 'WebSocket', 'LMMS'],
    shots: ['brawl'],
    play: '/arcade/brawl/',
    body: `<p>Two to four players in the Copper Pot, online with a four-letter room code or a share link. Throw bottles, roll through the ones coming at you, shove with a roll, and grab the whiskey for a heart back. First to seven knockouts, or the most when the two minutes run out.</p>
<p>The game server runs the whole fight; your own moves are predicted so it feels instant. Ragtime by LMMS. Keyboard and mouse, touch, or a controller.</p>`,
    links: [['Play', '/arcade/brawl/']],
  },
  {
    id: 'derby', cat: 'game', repo: 'dork40/iron-yard', year: 2026,
    name: 'Dust Devil Derby', sub: 'online horse race, 2–4 riders',
    line: 'Three laps of Dry Wash against your friends. Spur for a burst, stay off the sand, don’t ride into the hay.',
    tags: ['JavaScript', 'Canvas', 'WebSocket', 'LMMS'],
    shots: ['derby'],
    play: '/arcade/derby/',
    body: `<p>Up to four riders on one desert track, joined by room code or link. Spurring costs stamina, the sand off the dirt slows you, mud sits on the bends and the hay bales stop you dead. The server counts laps and checkpoints, so there are no shortcuts.</p>
<p>Gallop score by LMMS. Keyboard, mouse, touch or a controller.</p>`,
    links: [['Play', '/arcade/derby/']],
  },
];

const CAT = { software: 'Software', website: 'Website', game: 'Game' };
const $ = s => document.querySelector(s);
const list = $('#list');
const peek = $('#peek');
const peekImg = peek.querySelector('img');
const sheet = $('#sheet');
const stars = {};
const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;

function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

const INTRO = {
  all: ['Things I build<br><em>and use every day.</em>', 'A Linux desktop you install with one command, apps for audiobooks and wallpapers, a remote for my AI agent, and more.'],
  software: ['Apps and tools<br><em>I use every day.</em>', 'Linux first, Android when it makes sense. Each one has a one-line install.'],
  website: ['Websites,<br><em>written by hand.</em>', 'Small, fast pages with no framework and no build step.'],
  game: ['Games you can play<br><em>right now.</em>', 'Free in the browser, no install. Desktop, phone or controller, and online with friends.'],
};
let curTab = null;
function setIntro(tab) {
  if (tab === curTab) return;
  const intro = document.querySelector('.intro');
  const [h, p] = INTRO[tab];
  if (curTab === null) { intro.querySelector('h1').innerHTML = h; intro.querySelector('.lede').textContent = p; return; }
  intro.classList.add('swap');
  setTimeout(() => { intro.querySelector('h1').innerHTML = h; intro.querySelector('.lede').textContent = p; intro.classList.remove('swap'); }, 220);
}

// Leaderboard: most GitHub stars first; ties keep their written order.
function ranked(tab) {
  return P.filter(p => tab === 'game' ? p.cat === 'game' : p.cat !== 'game')
    .map((p, i) => ({ p, i, s: (p.repo && stars[p.repo]) || 0 }))
    .sort((a, b) => b.s - a.s || a.i - b.i).map(x => x.p);
}

function render(tab) {
  setIntro(tab); curTab = tab;
  const items = ranked(tab);
  list.innerHTML = items.map((p, i) => `
    <li>
      <button class="row" data-id="${p.id}" style="--d:${i * 35}ms">
        <span class="n${i < 3 && p.repo && stars[p.repo] ? ' top' : ''}">${String(i + 1).padStart(2, '0')}</span>
        <span class="name">${esc(p.name)}<em>${esc(p.sub)}</em></span>
        <span class="line">${esc(p.line)}</span>
        <span class="meta">
          <span class="cat">${CAT[p.cat]}</span>
          <span class="star" data-repo="${p.repo || ''}">${p.repo && stars[p.repo] ? '★ ' + stars[p.repo] : ''}</span>
        </span>
        ${p.shots ? `<img class="thumb" src="img/${p.shots[0]}.webp" srcset="img/t/${p.shots[0]}.webp 640w, img/${p.shots[0]}.webp 1600w" sizes="(max-width: 900px) calc(100vw - 90px), 1px" alt="" loading="lazy" decoding="async">` : ''}
      </button>
    </li>`).join('');
  $('#count').textContent = `${items.length} ${items.length === 1 ? 'thing' : 'things'} · ranked by GitHub stars`;
  $('#feature').hidden = tab !== 'game';
  const idx = document.querySelector('.index'), feat = $('#feature');
  if (tab === 'game') idx.before(feat); else idx.after(feat);
}

// tabs
const tabs = [...document.querySelectorAll('[data-tab]')];
function setTab(tab, push = true) {
  if (!['all', 'game'].includes(tab)) tab = 'all';
  tabs.forEach(t => t.getAttribute('role') === 'tab' && t.setAttribute('aria-selected', String(t.dataset.tab === tab)));
  render(tab);
  if (push) history.replaceState(null, '', tab === 'all' ? location.pathname : `#${tab}s`);
}
tabs.forEach(t => t.addEventListener('click', e => { e.preventDefault(); setTab(t.dataset.tab); window.scrollTo({ top: 0, behavior: 'smooth' }); }));

// cursor-follow preview (desktop only)
let px = 0, py = 0, tx = 0, ty = 0, raf = 0;
function loop() {
  px += (tx - px) * 0.18; py += (ty - py) * 0.18;
  peek.style.transform = `translate3d(${px}px, ${py}px, 0)`;
  raf = Math.abs(tx - px) + Math.abs(ty - py) > 0.3 ? requestAnimationFrame(loop) : 0;
}
if (fine) {
  list.addEventListener('pointermove', e => {
    tx = e.clientX + 28; ty = e.clientY - 120;
    tx = Math.min(tx, innerWidth - 380);
    if (!raf) raf = requestAnimationFrame(loop);
  });
  list.addEventListener('pointerover', e => {
    const row = e.target.closest('.row'); if (!row) return;
    const p = P.find(x => x.id === row.dataset.id);
    if (p.shots) { peekImg.src = `img/${p.shots[0]}.webp`; peek.classList.toggle('tall', p.id === 'harbor'); peek.classList.add('on'); }
    else peek.classList.remove('on');
  });
  list.addEventListener('pointerleave', () => peek.classList.remove('on'));
}

// detail sheet
function open(id) {
  const p = P.find(x => x.id === id); if (!p) return;
  $('#sheet-meta').innerHTML = `<span>${CAT[p.cat]}</span><span>${p.tags.map(esc).join(' · ')}</span>${p.repo ? `<span id="sheet-star" data-repo="${p.repo}">${stars[p.repo] ? `★ ${stars[p.repo]}` : ''}</span>` : ''}`;
  $('#sheet-title').innerHTML = `${esc(p.name)} <em>${esc(p.sub)}</em>`;
  $('#sheet-lede').textContent = p.line;
  const shots = $('#sheet-shots');
  if (p.shots) shots.innerHTML = p.shots.map(s => `<img src="img/${s}.webp" alt="${esc(p.name)} screenshot" loading="lazy">`).join('');
  else if (p.term) shots.innerHTML = `<pre class="term" aria-label="Example"><span class="term-tag">example</span><code>${p.term.map(esc).join('\n')}</code></pre>`;
  else shots.innerHTML = '';
  shots.classList.toggle('one', !p.shots || p.shots.length === 1);
  shots.classList.toggle('tall', p.id === 'harbor');
  let body = p.badge ? `<p class="badge">${esc(p.badge)}</p>` : '';
  body += p.body;
  if (p.install) body += `<div class="install"><span class="lbl">Install${p.installNote ? ` <em>${esc(p.installNote)}</em>` : ''}</span><button class="copy" data-copy="${esc(p.install)}"><code>${esc(p.install)}</code><span class="ok">Copy</span></button></div>`;
  const links = [...(p.links || [])];
  links.push(['Share', `https://gobbagoosh.com/p/${p.id}/`]);
  if (links.length) body += `<p class="links">${links.map(([t, u]) => t === 'Share' ? `<button class="share" data-copy="${u}">Copy link</button>` : `<a class="${t === 'Play' ? 'play' : ''}" href="${u}"${/^https?:/.test(u) && !u.includes('gobbagoosh.com') ? ' target="_blank" rel="noopener"' : ''}>${t} <span aria-hidden="true">${t === 'Play' ? '→' : '↗'}</span></a>`).join('')}</p>`;
  $('#sheet-body').innerHTML = body;
  sheet.showModal();
  sheet.querySelector('.sheet-inner').scrollTop = 0;
  history.replaceState(null, '', `#${p.id}`);
}
list.addEventListener('click', e => { const row = e.target.closest('.row'); if (row) open(row.dataset.id); });
$('#close').addEventListener('click', () => sheet.close());
sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });
sheet.addEventListener('close', () => {
  // the browser puts focus back on the row you clicked; drop it so no ring is left behind
  requestAnimationFrame(() => document.activeElement?.blur?.());
  const t = tabs.find(t => t.getAttribute('aria-selected') === 'true')?.dataset.tab || 'all';
  history.replaceState(null, '', t === 'all' ? location.pathname : `#${t}s`);
});
sheet.addEventListener('click', async e => {
  const s = e.target.closest('.share');
  if (s) {
    if (navigator.share && matchMedia('(hover: none)').matches) { try { await navigator.share({ url: s.dataset.copy }); } catch { } return; }
    try { await navigator.clipboard.writeText(s.dataset.copy); s.textContent = 'Link copied'; setTimeout(() => { s.textContent = 'Copy link'; }, 1600); } catch { }
    return;
  }
  const b = e.target.closest('.copy'); if (!b) return;
  try { await navigator.clipboard.writeText(b.dataset.copy); b.classList.add('done'); b.querySelector('.ok').textContent = 'Copied'; setTimeout(() => { b.classList.remove('done'); b.querySelector('.ok').textContent = 'Copy'; }, 1600); } catch { }
});

// Live stars from GitHub. A visible page asks again every 75 s, and at once when you come back to it.
// GitHub allows 60 requests an hour without a login; that is 48, and open tabs share one answer.
const STARS_KEY = 'gg-stars-v2', STARS_EVERY = 75e3;
let starTimer = 0, starsBusy = false;
function savedStars() { try { return JSON.parse(localStorage.getItem(STARS_KEY)) || {}; } catch { return {}; } }
function saveStars(x) { try { localStorage.setItem(STARS_KEY, JSON.stringify(x)); } catch { } }
async function loadStars() {
  if (starsBusy) return;
  starsBusy = true;
  clearTimeout(starTimer);
  let c = savedStars();
  if (c.s) useStars(c.s);
  if (!(Date.now() < c.next)) {
    c = { s: c.s, next: Date.now() + STARS_EVERY };
    try {
      const r = await fetch('https://api.github.com/users/dork40/repos?per_page=100');
      if (r.ok) {
        c.s = Object.fromEntries((await r.json()).map(x => [x.full_name, x.stargazers_count]));
        useStars(c.s);
      } else if (r.status === 403 || r.status === 429) { // used up: the last numbers stay until GitHub answers again
        c.next = Math.max(c.next, 1000 * (Number(r.headers.get('x-ratelimit-reset')) || 0));
      }
    } catch { }
    saveStars(c);
  }
  starsBusy = false;
  if (!document.hidden) starTimer = setTimeout(loadStars, Math.max(1000, c.next - Date.now()));
}
document.addEventListener('visibilitychange', () => document.hidden ? clearTimeout(starTimer) : loadStars());

function useStars(now) {
  if (P.every(p => !p.repo || (stars[p.repo] || 0) === (now[p.repo] || 0))) return;
  for (const p of P) if (p.repo) stars[p.repo] = now[p.repo] || 0;
  const rows = [...list.querySelectorAll('.row')];
  if (rows.map(r => r.dataset.id).join() !== ranked(curTab).map(p => p.id).join()) {
    const had = document.activeElement?.closest?.('.row')?.dataset.id;
    render(curTab);
    if (had) list.querySelector(`[data-id="${had}"]`)?.focus({ preventScroll: true });
  } else rows.forEach((r, i) => { // same order: only the numbers, so nothing moves
    const n = stars[P.find(p => p.id === r.dataset.id).repo];
    r.querySelector('.star').textContent = n ? `★ ${n}` : '';
    r.querySelector('.n').classList.toggle('top', i < 3 && n > 0);
  });
  const mark = $('#sheet-star');
  if (mark) mark.textContent = stars[mark.dataset.repo] ? `★ ${stars[mark.dataset.repo]}` : '';
}

// Old game links (gobbagoosh.com/#party/X, ?iy=ROOM, #profile...) go to the game, now at /games/.
(() => {
  const h = location.hash.slice(1), q = new URLSearchParams(location.search);
  const ours = ['', 'games'].includes(h) || P.some(p => p.id === h);
  if (q.has('iy') || q.has('source') || (h && !ours)) location.replace('/games/' + location.search + location.hash);
})();

// boot
const h = location.hash.slice(1);
const fromHash = { games: 'game' }[h];
setTab(fromHash || 'all', false);
if (h && P.some(p => p.id === h)) open(h);
loadStars();
