// Bottle Shot art + hit testing, shared by the solo/online game (main.ts) and party rounds (social/minigames.ts).
// Everything is hand-built SVG/CSS (no image assets), so it stays crisp at any devicePixelRatio.
//
// Hit testing is geometric on pointerdown: a shot lands on the bottle whose (slightly padded) box contains the
// point, measured from the live layout at the moment of the press. Nothing depends on a later `click` event, so
// a re-render between press and release can no longer eat a shot.

export type BottleKindName = "green" | "blue" | "red";
const labels: Record<BottleKindName, { name: string; sub: string; value: string }> = {
  green: { name: "RYE", sub: "XXX", value: "+10" },
  blue: { name: "TONIC", sub: "DR. BELL", value: "+10" },
  red: { name: "SNAKE", sub: "OIL", value: "−10" },
};

/** One hand-drawn bottle: thick glass rim, cork, two highlights, a torn paper label and a wobbly outline. */
export function bottleArt(kind: BottleKindName, variant = 0) {
  const l = labels[kind];
  const tilt = ((variant * 37) % 7) - 3; // label sits a little crooked, different per bottle
  return `<svg viewBox="0 0 40 96" aria-hidden="true" class="b-art" data-no-i18n>
  <path class="b-cork" d="M15.4 1.2c2.8-.8 6.6-.7 9.3.1l-.2 6.3c-3 .5-6 .5-8.9 0z"/>
  <path class="b-lip" d="M14.2 7.4c3.8-.7 7.8-.6 11.6 0l-.2 3.1c-3.8.5-7.5.5-11.2 0z"/>
  <path class="glass" d="M15.3 10.6h9.5l.3 11.2c.4 5 8.6 8.4 8.9 19.6l.2 49.6c0 2.6-1.9 4-4.3 4.1-6.6.3-13.2.3-19.8 0-2.4-.1-4.3-1.6-4.3-4.1l.2-49.6c.3-11.2 8.5-14.5 8.9-19.6z"/>
  <path class="b-dark" d="M28.6 33.5c2.6 2.3 4 5 4.1 8.6l.2 48.9c0 1.6-1 2.5-2.4 2.7l-.4-50.7c0-3.8-.7-6.8-1.5-9.5z"/>
  <g transform="rotate(${tilt * .6} 20 64)"><path class="label" d="M6.6 52.4c9-.9 18-.8 27 .2l-.3 21.6c-2.1.6-3.4-.4-5.3.3-6.8.5-14 .4-21.3-.4z"/>
  <path class="label-rule" d="M8.4 56.2h23.4M8.4 70.6h23.4"/>
  <text class="b-name" x="20" y="64.3" text-anchor="middle">${l.name}</text>
  <text class="b-sub" x="20" y="69" text-anchor="middle">${l.sub}</text></g>
  <path class="shine" d="M10.2 42.6c.4-5.5 3.1-8.6 5.4-10.9l-.6 18.4c-1.6 4.5-1.8 21-1.8 37.4-1.9-.2-3-.9-3.1-2.6z"/>
  <path class="shine2" d="M17 13.2l.4 7.6M27.4 80.5c.7 2.4.6 5.2-.2 8"/>
  <text class="b-val" x="20" y="88" text-anchor="middle">${l.value}</text>
</svg>`;
}

/** Layered backdrop: sky + sun, far mesas, a false-front town, a weathered fence, and three plank shelves. */
export function rangeBackdrop() {
  const town = `<path d="M0 118h18v-22h4v-6h20v6h4v22h10v-30l12-10 12 10v30h8v-40h34v40h6v-16h22v16h14v-26h3v-6h28v6h3v26h12v-18h18v18h16v-34h30v34h10v-12h24v12h16v-28h4v-8h26v8h4v28h20v-20h28v20h12v-36h40v36h8v-16h20v16h22v14H0z"/>
    <path class="win" d="M86 90h6v8h-6zM100 90h6v8h-6zM190 98h6v6h-6zM204 98h6v6h-6zM404 104h5v6h-5zM470 96h7v8h-7zM484 96h7v8h-7z"/>
    <path class="sign" d="M78 82h44v6H78zM300 92h30v5h-30zM458 86h44v5h-44z"/>`;
  const mesas = `<path d="M0 104c40-4 60-34 104-36 20 0 22 14 52 14 30 0 34-22 70-24 30-1 34 18 62 20 40 4 48-28 96-30 36-1 52 22 88 24 26 2 40-8 88-8v80H0z"/>`;
  const planks = Array.from({ length: 13 }, (_, i) => {
    const x = i * 47 + ((i * 17) % 7);
    return `<path d="M${x} 0h${42 + (i % 3)}l${(i % 2) * 2 - 1} 140H${x + 1}z" class="p${i % 3}"/><path d="M${x + 8} ${20 + (i * 13) % 50}c4 6 4 14 0 20M${x + 28} ${60 + (i * 7) % 40}c-3 5-3 10 0 16" class="grain"/><circle cx="${x + 21}" cy="${18 + (i % 2) * 4}" r="1.6" class="nail"/><circle cx="${x + 21}" cy="${120 - (i % 2) * 3}" r="1.6" class="nail"/>`;
  }).join("");
  return `<div class="br-layer br-sky"><i class="br-sun"></i></div>
  <svg class="br-layer br-mesa" viewBox="0 0 600 150" preserveAspectRatio="none" aria-hidden="true">${mesas}</svg>
  <svg class="br-layer br-town" viewBox="0 0 600 150" preserveAspectRatio="none" aria-hidden="true">${town}</svg>
  <svg class="br-layer br-fence" viewBox="0 0 600 140" preserveAspectRatio="none" aria-hidden="true">${planks}</svg>
  <div class="br-shelves" aria-hidden="true"><i style="--y:34%"></i><i style="--y:62%"></i><i style="--y:90%"></i></div>
  <div class="br-dust" aria-hidden="true">${Array.from({ length: 8 }, (_, i) => `<i style="--d:${i * 1.7}s;--x:${(i * 13) % 100}%;--y:${20 + (i * 29) % 70}%"></i>`).join("")}</div>
  <div class="br-holes" aria-hidden="true"></div>`;
}

/** Mouse parallax for the backdrop layers (bottles and shelves never move, so aim stays honest). */
export function bindParallax(range: HTMLElement) {
  if (range.dataset.parallax) return; range.dataset.parallax = "1";
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || document.body.dataset.motion === "reduce") return;
  let raf = 0, px = 0, py = 0;
  range.addEventListener("pointermove", e => {
    if (e.pointerType !== "mouse") return;
    const r = range.getBoundingClientRect(); px = (e.clientX - r.left) / r.width - .5; py = (e.clientY - r.top) / r.height - .5;
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; range.style.setProperty("--px", px.toFixed(3)); range.style.setProperty("--py", py.toFixed(3)); });
  });
}

export type Drawn = { el: HTMLElement; id: number; left: number; top: number; right: number; bottom: number };
/** Snapshot of the bottles on screen right now (used to honour shots fired at a wave the instant it swaps). */
export function snapshot(range: ParentNode, selector: string): Drawn[] {
  return [...range.querySelectorAll<HTMLElement>(selector)].map(el => { const r = el.getBoundingClientRect(); return { el, id: Number(el.dataset.bottleId ?? el.dataset.id ?? -1), left: r.left, top: r.top, right: r.right, bottom: r.bottom }; });
}
/** Generous-but-fair hitbox: the bottle's box padded by ~12% of its width (min 6 px, more on touch). Nearest centre wins. */
export function pickBottle(list: Drawn[], x: number, y: number, touch = false) {
  let best: Drawn | undefined, bestD = Infinity;
  for (const b of list) {
    const w = b.right - b.left; const pad = Math.max(touch ? 10 : 6, w * (touch ? .22 : .12));
    if (x < b.left - pad || x > b.right + pad || y < b.top - pad * .6 || y > b.bottom + pad * .4) continue;
    const d = Math.hypot((b.left + b.right) / 2 - x, (b.top + b.bottom) / 2 - y);
    if (d < bestD) { bestD = d; best = b; }
  }
  return best;
}

const reduced = () => document.body.dataset.motion ? document.body.dataset.motion === "reduce" : matchMedia("(prefers-reduced-motion: reduce)").matches;
function sprite(cls: string, x: number, y: number, html = "") { const el = document.createElement("div"); el.className = cls; el.style.left = `${x}px`; el.style.top = `${y}px`; el.innerHTML = html; document.body.append(el); return el; }

/** Muzzle flash where the shot went: a hand-cut star of light plus a smoke ring. */
export function muzzle(x: number, y: number) {
  const el = sprite("bx-flash", x, y, `<svg viewBox="-30 -30 60 60"><path d="M0-26 5-8 22-17 9-2 27 4 8 7 14 24 0 11-12 23-8 6-27 3-9-3-20-18-4-8z" fill="#ffe7a8"/><circle r="7" fill="#fff6d6"/></svg>`);
  el.animate([{ transform: "translate(-50%,-50%) scale(.5) rotate(0)", opacity: 1 }, { transform: "translate(-50%,-50%) scale(1.25) rotate(25deg)", opacity: 0 }], { duration: 120, easing: "ease-out" }).onfinish = () => el.remove();
}
/** Glass shatter: angular shards with a highlight edge, a little splash of liquid, the bottle neck spinning off. */
export function glassBurst(x: number, y: number, color: string, big = true) {
  const n = reduced() ? 5 : big ? 16 : 10;
  for (let i = 0; i < n; i++) {
    const w = 5 + Math.random() * 9, h = 7 + Math.random() * 14;
    const el = sprite("bx-shard", x, y); el.style.width = `${w}px`; el.style.height = `${h}px`; el.style.setProperty("--c", color);
    el.style.clipPath = `polygon(${Math.random() * 40}% 0,100% ${20 + Math.random() * 50}%,${50 + Math.random() * 50}% 100%,0 ${40 + Math.random() * 60}%)`;
    const a = -Math.PI / 2 + (Math.random() - .5) * Math.PI * 1.6, d = 50 + Math.random() * 90;
    const dx = Math.cos(a) * d, dy = Math.sin(a) * d;
    el.animate([{ transform: "translate(-50%,-50%) rotate(0)", opacity: 1 },
      { transform: `translate(${dx * .7}px,${dy * .7}px) rotate(${Math.random() * 360}deg)`, opacity: 1, offset: .45 },
      { transform: `translate(${dx}px,${dy + 110}px) rotate(${Math.random() * 720}deg)`, opacity: 0 }], { duration: 650 + Math.random() * 300, easing: "cubic-bezier(.15,.6,.5,1)" }).onfinish = () => el.remove();
  }
  if (reduced()) return;
  const splash = sprite("bx-splash", x, y); splash.style.setProperty("--c", color);
  splash.animate([{ transform: "translate(-50%,-50%) scale(.3)", opacity: .9 }, { transform: "translate(-50%,-50%) scale(1.5)", opacity: 0 }], { duration: 380, easing: "ease-out" }).onfinish = () => splash.remove();
  const neck = sprite("bx-neck", x, y - 18); neck.style.setProperty("--c", color);
  const side = Math.random() < .5 ? -1 : 1;
  neck.animate([{ transform: "translate(-50%,-50%) rotate(0)", opacity: 1 }, { transform: `translate(${side * 60}px,-70px) rotate(${side * 200}deg)`, opacity: 1, offset: .4 }, { transform: `translate(${side * 95}px,90px) rotate(${side * 520}deg)`, opacity: 0 }], { duration: 900, easing: "cubic-bezier(.2,.6,.5,1)" }).onfinish = () => neck.remove();
}
/** Miss: a puff of dust plus a bullet hole that stays in the fence until the round ends. */
export function missMark(range: HTMLElement, x: number, y: number) {
  const r = range.getBoundingClientRect();
  const holes = range.querySelector<HTMLElement>(".br-holes") ?? range;
  const hole = document.createElement("i"); hole.className = "br-hole";
  hole.style.left = `${((x - r.left) / r.width * 100).toFixed(2)}%`; hole.style.top = `${((y - r.top) / r.height * 100).toFixed(2)}%`;
  hole.style.rotate = `${Math.floor(Math.random() * 360)}deg`;
  holes.append(hole);
  while (holes.children.length > 16) holes.firstElementChild?.remove();
  if (reduced()) return;
  for (let i = 0; i < 6; i++) {
    const puff = sprite("bx-dust", x, y); const a = -Math.PI / 2 + (Math.random() - .5) * 2.4, d = 14 + Math.random() * 26;
    puff.animate([{ transform: "translate(-50%,-50%) scale(.4)", opacity: .7 }, { transform: `translate(calc(-50% + ${Math.cos(a) * d}px),calc(-50% + ${Math.sin(a) * d}px)) scale(1.4)`, opacity: 0 }], { duration: 500 + Math.random() * 300, easing: "ease-out" }).onfinish = () => puff.remove();
  }
}
/** Bullet holes stored as % so a full re-render can restore them. */
export function holesHtml(holes: { x: number; y: number; r: number }[]) { return holes.map(h => `<i class="br-hole" style="left:${h.x}%;top:${h.y}%;rotate:${h.r}deg"></i>`).join(""); }
export function holeAt(range: HTMLElement, x: number, y: number) { const r = range.getBoundingClientRect(); return { x: +((x - r.left) / r.width * 100).toFixed(2), y: +((y - r.top) / r.height * 100).toFixed(2), r: Math.floor(Math.random() * 360) }; }
export const bottleColor: Record<BottleKindName, string> = { green: "#6fae4f", blue: "#5d8fd0", red: "#d0503e" };

const BEST_KEY = "hn-bottle-best";
export function bestScore(): number { try { return Number(localStorage.getItem(BEST_KEY) ?? 0) || 0; } catch { return 0; } }
export function saveBest(score: number) { const prev = bestScore(); if (score > prev) { try { localStorage.setItem(BEST_KEY, String(score)); } catch { /* optional */ } return true; } return false; }
