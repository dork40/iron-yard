// Arcade games (site/arcade/): gamepad following (idle non-standard pad at index 0, like the Steam Deck's raw
// device, plus a driven standard pad), fresh-press-only input, the music/sound toggles persisting, no music
// download while it is switched off, and silence while another tab is in front.
// Serves site/ itself; pass a base URL to test a live deploy instead: node tests/arcade.test.mjs https://gobbagoosh.com
import puppeteer from 'puppeteer-core';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.ogg': 'audio/ogg', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' };
let server, base = process.argv[2];
if (!base) {
  server = createServer(async (req, res) => {
    let p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[\/])+/, '');
    if (p.endsWith('/')) p += 'index.html';
    try { const body = await readFile(join('site', p)); res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' }); res.end(body); }
    catch { res.writeHead(404); res.end(); }
  }).listen(0, '127.0.0.1');
  await new Promise(r => server.on('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome-stable', headless: 'new', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const mock = () => {
  const mk = (index, mapping) => ({ index, id: 'mock', mapping, connected: true, timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) });
  window.__pads = [mk(0, ''), mk(1, 'standard')];
  navigator.getGamepads = () => window.__pads;
  window.__btn = (i, on) => { window.__pads[1].buttons[i] = { pressed: on, value: on ? 1 : 0 }; };
  window.__axis = (i, v) => { window.__pads[1].axes[i] = v; };
};
let fails = 0;
const ok = (c, m) => { console.log(c ? 'PASS' : 'FAIL', m); if (!c) fails++; };
async function open(g) { const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 }); await p.evaluateOnNewDocument(mock); await p.goto(`${base}/arcade/${g}/`, { waitUntil: 'load' }); await sleep(800); return p; }
// pads are read once per picture, and a slow computer without a graphics card can need longer than the wait for one
const drawn = p => p.evaluate(() => new Promise(ok => { let n = 3; const next = () => n-- ? requestAnimationFrame(next) : ok(); next(); }));
const press = async (p, i) => { await p.evaluate(i => __btn(i, true), i); await sleep(700); await drawn(p); await p.evaluate(i => __btn(i, false), i); await sleep(300); await drawn(p); };

let p = await open('stagecoach');
await press(p, 0); ok(await p.evaluate(() => __stage.state) === 'run', 'stagecoach: A starts the run');
await p.evaluate(() => __btn(0, true)); const air = await p.waitForFunction(() => __stage.S.air, { timeout: 5000 }).then(() => true, () => false); await p.evaluate(() => __btn(0, false));
ok(air, 'stagecoach: A jumps');
await p.close();

p = await open('corral');
await press(p, 0); ok(await p.evaluate(() => __corral.state) === 'run', 'corral: A starts the round');
const x0 = await p.evaluate(() => __corral.AIM.x); await p.evaluate(() => __axis(0, 1)); await sleep(800); await p.evaluate(() => __axis(0, 0));
ok(await p.evaluate(() => __corral.AIM.x) > x0 + 50, 'corral: left stick moves the loop');
await press(p, 0); ok(await p.evaluate(() => __corral.S.throws) === 1, 'corral: A throws once (held button does not repeat)');
await p.close();

// audio toggles: music off persists across reloads and pages, sound toggle independent
p = await open('corral');

const mb = await p.$('.gg-m'); const bb = await mb.boundingBox(); await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); await sleep(400);
ok(await p.evaluate(() => JSON.parse(localStorage.getItem('gg-arcade-audio')).music === false), 'toggles: music off saved');
ok(await p.evaluate(() => __corral.state) === 'title', 'toggles: tapping the music button does not start the game underneath');
await p.goto(`${base}/arcade/stagecoach/`, { waitUntil: 'load' }); await sleep(600);
ok(await p.evaluate(() => document.querySelector('.gg-m').classList.contains('off') && !document.querySelector('.gg-s').classList.contains('off')), 'toggles: music still off on another game, sound still on');
await p.close();
// music is 150-300 kB per game: not downloaded while music or sound is off, once and playing after switching it on
for (const g of ['stagecoach', 'corral', 'brawl', 'derby']) for (const [off, code] of [['music', 'KeyM'], ['sound', 'KeyN'], ['', '']]) {
  const c = await b.createBrowserContext(); p = await c.newPage(); // nothing in the browser's cache
  const asked = []; p.on('request', r => { if (r.url().includes('.ogg')) asked.push(r.url()); });
  await p.evaluateOnNewDocument(off => {
    if (off) localStorage.setItem('gg-arcade-audio', JSON.stringify({ [off]: false }));
    window.__loops = 0; const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a) { if (this.loop) window.__loops++; return start.apply(this, a); };
  }, off);
  await p.goto(`${base}/arcade/${g}/`, { waitUntil: 'load' }); await sleep(300);
  await p.mouse.click(640, 590); await p.keyboard.press('Space'); await sleep(700);
  if (off) {
    ok(asked.length === 0, `${g}: ${off} off, no music downloaded (${asked.length} requests)`);
    await p.keyboard.press(code);
  }
  const plays = await p.waitForFunction(() => window.__loops > 0, { timeout: 8000 }).then(() => true, () => false);
  if (off) { await p.keyboard.press(code); await p.keyboard.press(code); }
  await sleep(300);
  ok(plays && await p.evaluate(() => window.__loops) === 1 && asked.length === 1, `${g}: ${off ? `${off} on again` : 'music on'}, it plays, downloaded once (${asked.length} requests)`);
  await c.close();
}
// another tab in front: silent, and back again the music goes on where it was, unless it was switched off
for (const g of ['stagecoach', 'corral', 'brawl', 'derby']) {
  p = await b.newPage();
  await p.evaluateOnNewDocument(() => {
    localStorage.removeItem('gg-arcade-audio'); window.__loops = 0; window.__sounds = 0;
    const connect = AudioNode.prototype.connect, start = AudioBufferSourceNode.prototype.start, tone = OscillatorNode.prototype.start;
    AudioNode.prototype.connect = function (to, ...a) { if (to instanceof AudioDestinationNode) window.__audio = this.context; return connect.call(this, to, ...a); };
    AudioBufferSourceNode.prototype.start = function (...a) { if (this.loop) window.__loops++; else window.__sounds++; return start.apply(this, a); };
    OscillatorNode.prototype.start = function (...a) { window.__sounds++; return tone.apply(this, a); };
  });
  await p.goto(`${base}/arcade/${g}/`, { waitUntil: 'load' }); await sleep(300);
  await p.mouse.click(640, 590); await p.keyboard.press('Space');
  await p.waitForFunction(() => window.__loops > 0 && window.__audio.state === 'running', { timeout: 8000 }).catch(() => { });
  await p.evaluate(() => { window.__kit = performance.getEntriesByType('resource').find(r => r.name.includes('/kit.js')).name; }); // the game's own copy, the built site adds ?v=
  const audio = () => p.evaluate(async () => ({ hidden: document.hidden, state: __audio.state, at: __audio.currentTime, gain: (await import(__kit)).musicGain() }));
  const away = await b.newPage(); await away.bringToFront(); await sleep(500);
  const gone = await audio(); await sleep(700); const later = await audio();
  ok(gone.hidden && gone.state === 'suspended' && later.at === gone.at, `${g}: silent while another tab is in front (${later.state}, ${(later.at - gone.at).toFixed(1)} s played)`);
  ok(await p.evaluate(async () => { const { sfx } = await import(__kit), n = __sounds; sfx.tone(); sfx.noise(); return __sounds === n; }), `${g}: no sounds saved up for later`);
  await p.bringToFront(); await sleep(700); const back = await audio();
  ok(back.state === 'running' && back.at > later.at && back.gain > .1 && await p.evaluate(() => __loops) === 1, `${g}: back again, the same music goes on`);
  await p.keyboard.press('KeyM'); await sleep(600); await away.bringToFront(); await sleep(300); await p.bringToFront(); await sleep(500);
  ok((await audio()).gain < .001, `${g}: music that was switched off stays off`);
  await away.close(); await p.close();
}
// online party games: lobby up, toggles visible, typing a name doesn't trip the M/N toggles, pad moves focus
for (const g of ['brawl', 'derby']) {
  p = await open(g);
  ok(await p.evaluate(() => !!document.querySelector('#mp-create') && !!document.querySelector('.gg-m') && !!document.querySelector('.gg-s')), `${g}: room lobby + music/sound toggles shown`);
  const pref0 = await p.evaluate(() => localStorage.getItem('gg-arcade-audio'));
  await p.$eval('#mp-name', e => { e.value = ''; }); await p.type('#mp-name', 'Mn');
  ok(await p.evaluate(pref0 => document.querySelector('#mp-name').value === 'Mn' && localStorage.getItem('gg-arcade-audio') === pref0, pref0), `${g}: typing m/n in the name box types, toggles untouched`);
  await p.evaluate(() => document.activeElement.blur()); await press(p, 13);
  ok(await p.evaluate(() => !!document.activeElement && document.activeElement.closest('.mp') !== null), `${g}: d-pad moves focus in the lobby`);
  await p.close();
}
await b.close();
server?.close();
console.log(fails ? `${fails} failed` : 'all pad checks passed');
process.exit(fails ? 1 : 0);
