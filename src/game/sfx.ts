// Iron Yard sound: everything is synthesized (no audio files). Positional: volume by distance, stereo by angle.
import { isMuted } from "./audio";

let ctx: AudioContext | undefined; let master: GainNode | undefined; let noiseBuf: AudioBuffer | undefined;
function ac() {
  if (typeof AudioContext === "undefined") return undefined;
  if (!ctx) {
    ctx = new AudioContext(); master = ctx.createGain(); master.gain.value = .7;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 6; master.connect(comp).connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate); const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
  return ctx;
}
export function setVolume(v: number) { if (master) master.gain.value = v; }

/** dist/pan from the listener; rx/rz = source position in listener space (metres right / ahead) for HRTF direction;
 *  occluded = no line of sight (a wall between), which muffles it further. */
type Where = { dist: number; pan: number; rx?: number; rz?: number; occluded?: boolean } | undefined;
function out(c: AudioContext, where: Where, gain: number) {
  const g = c.createGain(), d = where?.dist ?? 0;
  g.gain.value = gain * (where ? Math.min(1, 6 / Math.max(6, d)) ** 1.15 : 1) * (where?.occluded ? .7 : 1);
  if (!where) { g.connect(master!); return g; }
  const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = Math.max(where.occluded ? 600 : 900, (where.occluded ? 5200 : 16000) - d * 260); // far = muffled
  if (where.rx !== undefined && where.rz !== undefined && typeof c.createPanner === "function") {
    // binaural direction (front/back/left/right) via HRTF; loudness stays our own distance curve
    const p = c.createPanner(); p.panningModel = "HRTF"; p.distanceModel = "linear"; p.rolloffFactor = 0; p.refDistance = 1; p.maxDistance = 1e4;
    const l = Math.hypot(where.rx, where.rz) || 1; p.positionX.value = where.rx / l; p.positionY.value = 0; p.positionZ.value = -where.rz / l;
    g.connect(lp).connect(p).connect(master!); return g;
  }
  const p = c.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, where.pan));
  g.connect(lp).connect(p).connect(master!); return g;
}
function noise(c: AudioContext, dest: AudioNode, t: number, dur: number, f0: number, f1: number, q = .7, type: BiquadFilterType = "lowpass") {
  const s = c.createBufferSource(); s.buffer = noiseBuf!; const f = c.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
  const e = c.createGain(); e.gain.setValueAtTime(1, t); e.gain.exponentialRampToValueAtTime(.001, t + dur);
  s.connect(f).connect(e).connect(dest); s.start(t, Math.random() * .5); s.stop(t + dur + .02);
}
function tone(c: AudioContext, dest: AudioNode, t: number, dur: number, f0: number, f1: number, type: OscillatorType = "sine", vol = 1) {
  const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  const e = c.createGain(); e.gain.setValueAtTime(vol, t); e.gain.exponentialRampToValueAtTime(.001, t + dur); o.connect(e).connect(dest); o.start(t); o.stop(t + dur + .02);
}

export type GunSound = "pistol" | "frontier" | "modern" | "sniper" | "shotgun" | "knife" | "deagle";
export function gunshot(kind: GunSound, where?: Where) {
  if (isMuted()) return; const c = ac(); if (!c) return; const t = c.currentTime;
  const loud = { pistol: .55, frontier: .9, modern: .75, sniper: 1.2, shotgun: 1.1, knife: .25, deagle: 1 }[kind];
  const g = out(c, where, loud);
  if (kind === "knife") { noise(c, g, t, .12, 6000, 1500, 2, "bandpass"); return; }
  // crack (bright transient) + body (low thump) + tail (room)
  noise(c, g, t, .05, 9000, 2500, .6, "highpass");
  noise(c, g, t, kind === "sniper" ? .5 : kind === "shotgun" ? .35 : .18, kind === "modern" ? 3000 : 2200, 140, .8);
  tone(c, g, t, kind === "sniper" || kind === "shotgun" ? .25 : .11, kind === "pistol" ? 180 : 120, 45, "sine", kind === "sniper" ? 1.4 : .9);
  if (where && where.dist > 25) noise(c, g, t + .04, .4, 900, 200, .5); // distant echo
}
export type Surface = "metal" | "wood" | "dirt" | "concrete";
let stepAlt = 0;
/** Footstep by surface. Each surface has its own recognisable character so you can tell where someone is:
 *  metal = ringing clank (containers, cars), wood = hollow knock (crates, doors, boards), dirt = gritty crunch (sand),
 *  concrete = dry heel tap. Left/right feet alternate slightly in pitch. */
export function step(where: Where, run: boolean, surface: Surface = "concrete") {
  if (isMuted()) return; const c = ac(); if (!c) return; const t = c.currentTime;
  const foot = (stepAlt ^= 1) ? 1 : .93, v = .9 + Math.random() * .2;
  const g = out(c, where, (run ? .24 : .1) * v);
  if (surface === "metal") {
    noise(c, g, t, .05, 4200 * foot, 1500, 3, "bandpass");
    tone(c, g, t, .32, 486 * foot, 470 * foot, "triangle", .38); tone(c, g, t, .22, 1290 * foot, 1240 * foot, "sine", .22); tone(c, g, t + .004, .4, 213 * foot, 205 * foot, "sine", .3);
  } else if (surface === "wood") {
    noise(c, g, t, .09, 900 * foot, 260, 2.4, "bandpass"); tone(c, g, t, .11, 190 * foot, 120, "sine", .9); tone(c, g, t + .01, .06, 420 * foot, 300, "triangle", .25);
  } else if (surface === "dirt") {
    for (let k = 0; k < 4; k++) noise(c, g, t + k * .014 + Math.random() * .006, .05, 3200 + Math.random() * 1600, 900, .9, "bandpass");
    noise(c, g, t, .12, 700, 160, .7); tone(c, g, t, .05, 80, 45, "sine", .35);
  } else {
    noise(c, g, t, .045, 2600 * foot, 700, 1.6, "bandpass"); noise(c, g, t + .045, .05, 1900 * foot, 500, 1.4, "bandpass"); tone(c, g, t, .04, 110, 60, "sine", .45);
  }
}
export function hitmarker(head: boolean, kill: boolean) {
  if (isMuted()) return; const c = ac(); if (!c) return; const t = c.currentTime, g = out(c, undefined, .35);
  if (head) { tone(c, g, t, .14, 2400, 1900, "triangle", .9); tone(c, g, t + .02, .2, 3600, 3000, "sine", .5); }
  else noise(c, g, t, .04, 3500, 1800, 3, "bandpass");
  if (kill) tone(c, g, t + .05, .25, 520, 380, "triangle", .6);
}
export function hurt() { if (isMuted()) return; const c = ac(); if (!c) return; const t = c.currentTime, g = out(c, undefined, .4); noise(c, g, t, .12, 700, 120, 1); tone(c, g, t, .1, 120, 60, "sine", .8); }
export function reloadSound(phase: "out" | "in" | "rack") {
  if (isMuted()) return; const c = ac(); if (!c) return; const t = c.currentTime, g = out(c, undefined, .25);
  const f = { out: 1400, in: 2200, rack: 3000 }[phase]; noise(c, g, t, .05, f, f * .6, 4, "bandpass"); tone(c, g, t, .03, f * .8, f * .5, "square", .2);
}
export function beep(where: Where, urgent: boolean) { if (isMuted()) return; const c = ac(); if (!c) return; const t = c.currentTime; tone(c, out(c, where, .35), t, .09, urgent ? 2300 : 1900, urgent ? 2300 : 1900, "square", .4); }
export function explosion(where: Where) { if (isMuted()) return; const c = ac(); if (!c) return; const t = c.currentTime, g = out(c, where, 1.6); noise(c, g, t, 1.6, 1200, 60, .6); tone(c, g, t, .9, 70, 25, "sine", 1.5); }
export function ui(kind: "buy" | "deny" | "round" | "click") {
  if (isMuted()) return; const c = ac(); if (!c) return; const t = c.currentTime, g = out(c, undefined, .3);
  if (kind === "buy") { tone(c, g, t, .06, 900, 900, "triangle"); tone(c, g, t + .06, .08, 1350, 1350, "triangle"); }
  if (kind === "deny") tone(c, g, t, .15, 220, 180, "square", .3);
  if (kind === "round") { tone(c, g, t, .3, 440, 440, "triangle"); tone(c, g, t + .15, .4, 660, 660, "triangle"); }
  if (kind === "click") tone(c, g, t, .03, 1200, 900, "triangle", .5);
}

/** firebomb: glass break + whoosh as it catches; fizzle when a smoke puts it out */
export function ignite(where: Where) { if (isMuted()) return; const c = ac(); if (!c) return; const t = c.currentTime, g = out(c, where, .9);
  noise(c, g, t, .08, 7000, 3000, 2, "highpass"); noise(c, g, t + .01, .06, 5200, 2600, 6, "bandpass"); noise(c, g, t + .05, 1.1, 300, 1400, .6, "lowpass"); tone(c, g, t + .05, .5, 70, 40, "sine", .6); }
export function fizzle(where: Where) { if (isMuted()) return; const c = ac(); if (!c) return; const t = c.currentTime, g = out(c, where, .5); noise(c, g, t, .9, 6000, 2500, .8, "highpass"); }
