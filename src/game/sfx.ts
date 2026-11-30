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

type Where = { dist: number; pan: number } | undefined;
function out(c: AudioContext, where: Where, gain: number) {
  const g = c.createGain(), d = where?.dist ?? 0;
  g.gain.value = gain * (where ? Math.min(1, 6 / Math.max(6, d)) ** 1.15 : 1);
  if (!where) { g.connect(master!); return g; }
  const p = c.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, where.pan));
  const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = Math.max(900, 16000 - d * 260); // far = muffled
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
export function step(where: Where, run: boolean) {
  if (isMuted()) return; const c = ac(); if (!c) return; const t = c.currentTime;
  const g = out(c, where, run ? .22 : .1); noise(c, g, t, .07, 1800, 300, 1.2, "bandpass"); tone(c, g, t, .05, 90, 50, "sine", .5);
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
