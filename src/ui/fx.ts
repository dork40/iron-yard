// Small procedural effects layer: gunshot, ricochet, glass, bell, plus screen juice.
import { isMuted } from "../game/audio";
import { rumble } from "../input/gamepad";
import { effectsGain } from "../audio/mixer";

let ctx: AudioContext | undefined;
function audio() {
  if (isMuted() || typeof AudioContext === "undefined") return undefined;
  try { ctx ??= new AudioContext(); if (ctx.state === "suspended") void ctx.resume().catch(() => undefined); return ctx; } catch { return undefined; }
}
// Everything goes through one bus so the Effects/Master sliders apply.
let bus: GainNode | undefined;
function fxOut(c: AudioContext) { if (!bus) { bus = c.createGain(); bus.connect(c.destination); } bus.gain.value = effectsGain(); return bus; }
const captionFor: Partial<Record<string, string>> = { gunshot: "Gunshot", "far-shot": "Gunshot", glass: "Glass shatters", bell: "Bell rings", ricochet: "Ricochet", reload: "Revolver loads" };
function noise(c: AudioContext, seconds: number) {
  const buffer = c.createBuffer(1, Math.max(1, Math.floor(c.sampleRate * seconds)), c.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 2.2);
  const source = c.createBufferSource(); source.buffer = buffer; return source;
}

export type Sfx = "gunshot" | "far-shot" | "glass" | "bell" | "tick" | "thud" | "whoosh" | "ricochet" | "reload";
export function sfx(name: Sfx) {
  if (captionFor[name]) window.dispatchEvent(new CustomEvent("hn:caption", { detail: captionFor[name] }));
  const c = audio(); if (!c) return;
  try {
    const now = c.currentTime;
    const out = c.createGain(); out.connect(fxOut(c));
    if (name === "gunshot" || name === "far-shot") {
      const far = name === "far-shot";
      const n = noise(c, far ? .5 : .38); const filter = c.createBiquadFilter(); filter.type = "lowpass"; filter.frequency.setValueAtTime(far ? 1800 : 5200, now); filter.frequency.exponentialRampToValueAtTime(300, now + .3);
      out.gain.setValueAtTime(far ? .28 : .55, now); out.gain.exponentialRampToValueAtTime(.001, now + (far ? .5 : .38));
      n.connect(filter).connect(out); n.start(now);
      const thump = c.createOscillator(); const tg = c.createGain(); thump.frequency.setValueAtTime(140, now); thump.frequency.exponentialRampToValueAtTime(40, now + .15);
      tg.gain.setValueAtTime(far ? .2 : .45, now); tg.gain.exponentialRampToValueAtTime(.001, now + .18); thump.connect(tg).connect(fxOut(c)); thump.start(now); thump.stop(now + .2);
    } else if (name === "glass") {
      const n = noise(c, .25); const filter = c.createBiquadFilter(); filter.type = "highpass"; filter.frequency.value = 3200;
      out.gain.setValueAtTime(.3, now); out.gain.exponentialRampToValueAtTime(.001, now + .25); n.connect(filter).connect(out); n.start(now);
      [2600, 3900, 5200].forEach((f, i) => { const o = c.createOscillator(); const g = c.createGain(); o.frequency.value = f + Math.random() * 300; g.gain.setValueAtTime(.05, now + i * .02); g.gain.exponentialRampToValueAtTime(.001, now + .2 + i * .03); o.connect(g).connect(fxOut(c)); o.start(now + i * .02); o.stop(now + .3); });
    } else if (name === "ricochet") {
      // a falling whine off the fence wire, slightly detuned pair
      [1, 1.013].forEach(r => { const o = c.createOscillator(); o.type = "triangle"; const g = c.createGain(); const f0 = (2400 + Math.random() * 900) * r;
        o.frequency.setValueAtTime(f0, now + .03); o.frequency.exponentialRampToValueAtTime(f0 * .42, now + .5);
        g.gain.setValueAtTime(.0001, now); g.gain.linearRampToValueAtTime(.06, now + .05); g.gain.exponentialRampToValueAtTime(.001, now + .52); o.connect(g).connect(out); o.start(now); o.stop(now + .55); });
      out.gain.value = 1;
    } else if (name === "reload") {
      // cylinder: six ratchet clicks, then the gate snaps shut
      for (let i = 0; i < 7; i++) { const t = now + i * .075 + (i === 6 ? .08 : 0); const n = noise(c, .03); const f = c.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = i === 6 ? 1800 : 3200 + i * 120; f.Q.value = 6;
        const g = c.createGain(); g.gain.setValueAtTime(i === 6 ? .5 : .28, t); g.gain.exponentialRampToValueAtTime(.001, t + .04); n.connect(f).connect(g).connect(out); n.start(t); }
      out.gain.value = 1;
    } else if (name === "bell") {
      [880, 1320, 1760].forEach((f, i) => { const o = c.createOscillator(); const g = c.createGain(); o.type = "sine"; o.frequency.value = f; g.gain.setValueAtTime(.16 / (i + 1), now); g.gain.exponentialRampToValueAtTime(.001, now + 1.1); o.connect(g).connect(fxOut(c)); o.start(now); o.stop(now + 1.2); });
    } else if (name === "tick") {
      const o = c.createOscillator(); o.type = "square"; o.frequency.value = 1200; out.gain.setValueAtTime(.05, now); out.gain.exponentialRampToValueAtTime(.001, now + .04); o.connect(out); o.start(now); o.stop(now + .05);
    } else if (name === "thud") {
      const o = c.createOscillator(); o.frequency.setValueAtTime(90, now); o.frequency.exponentialRampToValueAtTime(35, now + .25); out.gain.setValueAtTime(.4, now); out.gain.exponentialRampToValueAtTime(.001, now + .3); o.connect(out); o.start(now); o.stop(now + .32);
    } else {
      const n = noise(c, .4); const filter = c.createBiquadFilter(); filter.type = "bandpass"; filter.frequency.setValueAtTime(400, now); filter.frequency.exponentialRampToValueAtTime(1600, now + .35);
      out.gain.setValueAtTime(.12, now); out.gain.exponentialRampToValueAtTime(.001, now + .4); n.connect(filter).connect(out); n.start(now);
    }
  } catch { /* Audio never interrupts play. */ }
}

export function shake(target: Element, strength = 10) {
  if (document.body.dataset.motion ? document.body.dataset.motion === "reduce" : matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const s = strength;
  target.animate([
    { transform: "translate(0,0)" }, { transform: `translate(${-s}px,${s * .6}px)` }, { transform: `translate(${s * .8}px,${-s * .4}px)` },
    { transform: `translate(${-s * .5}px,${-s * .3}px)` }, { transform: `translate(${s * .3}px,${s * .2}px)` }, { transform: "translate(0,0)" },
  ], { duration: 320, easing: "ease-out" });
}

export function flash(color = "#fff3d6") {
  if (document.body.dataset.flash === "reduce") return;
  const el = document.createElement("div"); el.className = "fx-flash"; el.style.background = color;
  document.body.append(el); el.animate([{ opacity: .75 }, { opacity: 0 }], { duration: 260, easing: "ease-out" }).onfinish = () => el.remove();
}

export function popText(x: number, y: number, text: string, kind: "good" | "bad") {
  const el = document.createElement("div"); el.className = `fx-pop fx-${kind}`; el.textContent = text; el.style.left = `${x}px`; el.style.top = `${y}px`;
  document.body.append(el); el.animate([{ transform: "translate(-50%,-50%) scale(.8)", opacity: 1 }, { transform: "translate(-50%,-160%) scale(1.1)", opacity: 0 }], { duration: 700, easing: "ease-out" }).onfinish = () => el.remove();
}

export function shatter(x: number, y: number, color: string) {
  for (let i = 0; i < 9; i++) {
    const el = document.createElement("i"); el.className = "fx-shard"; el.style.left = `${x}px`; el.style.top = `${y}px`; el.style.background = color;
    document.body.append(el);
    const angle = Math.random() * Math.PI * 2, dist = 40 + Math.random() * 60;
    el.animate([{ transform: "translate(-50%,-50%) rotate(0)", opacity: 1 }, { transform: `translate(${Math.cos(angle) * dist}px,${Math.sin(angle) * dist + 40}px) rotate(${Math.random() * 540}deg)`, opacity: 0 }], { duration: 520 + Math.random() * 200, easing: "cubic-bezier(.2,.7,.4,1)" }).onfinish = () => el.remove();
  }
}

export function gunshotJuice(target: Element, strong = true) {
  sfx("gunshot"); flash(); shake(target, strong ? 12 : 6); rumble(strong ? .9 : .5, .6, 140);
  try { navigator.vibrate?.(strong ? 40 : 20); } catch { /* optional */ }
}
