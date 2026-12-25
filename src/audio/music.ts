// Western score player + soundscape. Music is an original score composed in LMMS (assets/music, rendered to
// public/audio/*.ogg) played as seamless loops; wind/bell/creak ambience is synthesized live in WebAudio.
// States crossfade: title theme, menu, tense duel loop; victory/defeat stings are one-shots.
import { ambienceGain, audioSettings, musicGain } from "./mixer";

export type MusicState = "title" | "menu" | "duel" | "bottles" | "result" | "silent";
type Layer = { waiting?: () => void; state: MusicState; music: GainNode; amb: GainNode; next: number; step: number; sources: (AudioScheduledSourceNode)[]; tick: (layer: Layer, until: number) => void; dead?: boolean };

let ctx: AudioContext | undefined;
let musicBus: GainNode | undefined, ambBus: GainNode | undefined;
let current: Layer | undefined;
let wanted: MusicState = "silent";
let noise: AudioBuffer | undefined;
let timer: number | undefined;
let rng = 0x9e3779b9;
function rand() { rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5; return ((rng >>> 0) % 100000) / 100000; }

export function musicContext() { return ctx; }
export function musicState() { return current?.state ?? "silent"; }

/** Creates the audio graph. Call only from a user gesture (browsers block autoplay otherwise). */
export function startAudio() {
  if (typeof AudioContext === "undefined") return;
  if (!ctx) {
    ctx = new AudioContext();
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 4; comp.connect(ctx.destination);
    musicBus = ctx.createGain(); ambBus = ctx.createGain(); musicBus.connect(comp); ambBus.connect(comp);
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    applyVolumes();
    timer = window.setInterval(pump, 60);
    window.addEventListener("hn:audio-settings", applyVolumes);
    document.addEventListener("visibilitychange", () => { if (!ctx) return; if (document.hidden) void ctx.suspend().catch(() => undefined); else void ctx.resume().catch(() => undefined); });
  }
  if (ctx.state === "suspended" && !document.hidden) void ctx.resume().catch(() => undefined);
  preloadMusic();
  setMusic(wanted);
}
function applyVolumes() {
  if (!ctx || !musicBus || !ambBus) return;
  const t = ctx.currentTime;
  if (musicGain() > 0) { preloadMusic(); const start = current?.waiting; if (current) current.waiting = undefined; start?.(); } // switched on just now
  musicBus.gain.setTargetAtTime(musicGain() * .9, t, .08); ambBus.gain.setTargetAtTime(ambienceGain() * .9, t, .08);
  void audioSettings;
}

export function setMusic(state: MusicState) {
  wanted = state;
  if (!ctx || current?.state === state) return;
  const old = current; const t = ctx.currentTime; const fade = 1.6;
  if (old) { fadeOut(old, fade); }
  current = state === "silent" ? undefined : makeLayer(state);
  if (current) { for (const g of [current.music, current.amb]) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + fade); } }
  pump();
}
function fadeOut(layer: Layer, seconds: number) {
  if (!ctx) return; layer.dead = true; const t = ctx.currentTime;
  for (const g of [layer.music, layer.amb]) { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + seconds); }
  window.setTimeout(() => { layer.sources.forEach(s => { try { s.stop(); } catch { /* already stopped */ } }); layer.music.disconnect(); layer.amb.disconnect(); }, seconds * 1000 + 200);
}
function pump() {
  if (!ctx || !current || ctx.state !== "running") return;
  const until = ctx.currentTime + .3;
  if (current.next < ctx.currentTime) current.next = ctx.currentTime + .05;
  current.tick(current, until);
}

// ---------- procedural ambience (WebAudio): wind, distant bell, creaking sign ----------
function noiseHit(layer: Layer, dest: AudioNode, t: number, freq: number, dur: number, vol: number, type: BiquadFilterType = "bandpass", q = 1) {
  const c = ctx!; const s = c.createBufferSource(); s.buffer = noise!; const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  s.connect(f).connect(g).connect(dest); s.start(t, rand()); s.stop(t + dur + .02); track(layer, s);
}
function bell(layer: Layer, dest: AudioNode, t: number, base: number, vol: number) {
  const c = ctx!; const lp = c.createBiquadFilter(); lp.frequency.value = 2200; lp.connect(dest);
  [1, 2.02, 2.76, 4.07, 5.4].forEach((r, i) => { const o = c.createOscillator(); o.frequency.value = base * r; const g = c.createGain(); g.gain.setValueAtTime(vol / (i + 1), t); g.gain.exponentialRampToValueAtTime(.0001, t + 4.5 - i * .6); o.connect(g).connect(lp); o.start(t); o.stop(t + 4.6); track(layer, o); });
}
function creak(layer: Layer, dest: AudioNode, t: number) {
  const c = ctx!; const o = c.createOscillator(); o.type = "sawtooth"; const base = 95 + rand() * 60; o.frequency.setValueAtTime(base, t);
  const dur = .5 + rand() * .7; for (let k = 1; k <= 6; k++) o.frequency.linearRampToValueAtTime(base * (1 + (rand() - .5) * .35), t + dur * k / 6);
  const bp = c.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 900 + rand() * 500; bp.Q.value = 7;
  const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.05, t + .08); g.gain.setValueAtTime(.05, t + dur - .1); g.gain.linearRampToValueAtTime(0, t + dur);
  const p = c.createStereoPanner(); p.pan.value = rand() * 1.4 - .7; o.connect(bp).connect(g).connect(p).connect(dest); o.start(t); o.stop(t + dur + .05); track(layer, o);
}
function wind(layer: Layer, dest: AudioNode, vol: number) {
  const c = ctx!; const s = c.createBufferSource(); s.buffer = noise!; s.loop = true;
  const bp = c.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 500; bp.Q.value = .9;
  const g = c.createGain(); g.gain.value = vol; s.connect(bp).connect(g).connect(dest); s.start(); track(layer, s);
  return { bp, g, vol };
}
function track(layer: Layer, s: AudioScheduledSourceNode) { layer.sources.push(s); s.onended = () => { const i = layer.sources.indexOf(s); if (i >= 0) layer.sources.splice(i, 1); }; }

// ---------- music files (composed in LMMS: assets/music/*.mmp, rendered to public/audio/*.ogg) ----------
type Track = "title" | "menu" | "duel" | "bottles" | "victory" | "defeat";
const buffers = new Map<Track, Promise<AudioBuffer | undefined>>();
function loadTrack(name: Track) {
  let p = buffers.get(name);
  if (!p) {
    p = fetch(`${import.meta.env.BASE_URL}audio/${name}.ogg`).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); })
      .then(data => ctx!.decodeAudioData(data)).catch(() => { buffers.delete(name); return undefined; });
    buffers.set(name, p);
  }
  return p;
}
function playBuffer(layer: Layer, name: Track, loop: boolean, vol = 1) {
  // Music that is off isn't downloaded. A loop starts when it is switched on, a jingle is over by then.
  if (musicGain() <= 0) { if (loop) layer.waiting = () => playBuffer(layer, name, loop, vol); return; }
  void loadTrack(name).then(buffer => {
    if (!buffer || layer.dead || !ctx) return;
    const s = ctx.createBufferSource(); s.buffer = buffer; s.loop = loop;
    const g = ctx.createGain(); g.gain.value = vol; s.connect(g).connect(layer.music); s.start(); track(layer, s);
  });
}
function makeLayer(state: MusicState): Layer {
  const c = ctx!; const music = c.createGain(); const amb = c.createGain(); music.connect(musicBus!); amb.connect(ambBus!);
  const layer: Layer = { state, music, amb, next: c.currentTime + .1, step: 0, sources: [], tick: () => undefined };
  if (state === "title") { playBuffer(layer, "title", true); ambience(layer, .035, false); }
  else if (state === "menu") { playBuffer(layer, "menu", true); ambience(layer, .09, true); }
  else if (state === "duel") { playBuffer(layer, "duel", true); ambience(layer, .04, false); }
  // Bottle Shot loop ("Tin Cups on the Rail", 177 KB) is fetched lazily the first time the range opens.
  else if (state === "bottles") { playBuffer(layer, "bottles", true); ambience(layer, .03, false); }
  else if (state === "result") ambience(layer, .05, false);
  return layer;
}
/** Wind always; the menu also gets a far-off bell and a creaking sign at random intervals (one tick = 1 s). */
function ambience(layer: Layer, windVol: number, props: boolean) {
  const w = wind(layer, layer.amb, windVol);
  let nextBell = 4, nextCreak = 3;
  layer.tick = (l, until) => {
    while (l.next < until) {
      const t = l.next, s = l.step;
      if (s % 2 === 0) { w.bp.frequency.setTargetAtTime(280 + rand() * 700, t, 2); w.g.gain.setTargetAtTime(w.vol * (.4 + rand()), t, 2); }
      if (props && s >= nextBell) { bell(l, l.amb, t, 300 + rand() * 40, .03); nextBell = s + 14 + Math.floor(rand() * 12); }
      if (props && s >= nextCreak) { creak(l, l.amb, t); if (rand() < .5) creak(l, l.amb, t + .7); nextCreak = s + 6 + Math.floor(rand() * 9); }
      l.step++; l.next += 1;
    }
  };
}

/** Victory/defeat stings: the loop fades out, the sting plays once, then a quiet wind bed remains. */
export function sting(kind: "victory" | "defeat") {
  if (!ctx || ctx.state !== "running") return;
  setMusic("result");
  if (current) playBuffer(current, kind, false, 1.4);
}
/** Warm the cache so the first crossfade is instant. */
export function preloadMusic() { if (ctx && musicGain() > 0) (["title", "menu", "duel", "victory", "defeat"] as Track[]).forEach(t => void loadTrack(t)); }
export function stopMusicTimer() { window.clearInterval(timer); }
