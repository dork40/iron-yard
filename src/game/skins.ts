// Iron Yard weapon finishes: original procedural "skins" (canvas textures + material tweaks, no external assets).
// Earned only by playing: a free crate every 3 matches played, plus one per match won. No purchases.
// State lives in localStorage 'iy-skins-v1'; every change dispatches 'iy:skins-changed' with the full object
// so the accounts layer can sync it to the cloud (and may write back via loadSkinState/saveSkinState).
import * as THREE from "three";
import { weapons, type WeaponId } from "./weapons";

export type Rarity = "common" | "uncommon" | "rare" | "legendary";
export type SkinId = "desert-ochre" | "night-ops" | "copper-wire" | "blue-steel" | "sun-bleached" | "redline" | "carbon" | "patina" | "tiger-stripe" | "gold-leaf";
type SkinDef = { id: SkinId; name: string; rarity: Rarity; metal: number; rough: number; paint: (g: CanvasRenderingContext2D, rnd: () => number) => void };
export type SkinState = { unlocked: string[]; equipped: Partial<Record<WeaponId, SkinId>>; matches: number; crates: number; opened: number };

export const RARITY_COLOR: Record<Rarity, string> = { common: "#b0c3d9", uncommon: "#4b9bff", rare: "#d32ce6", legendary: "#ffcc33" };
const RARITY_WEIGHT: [Rarity, number][] = [["common", 52], ["uncommon", 30], ["rare", 14], ["legendary", 4]];
const KEY = "iy-skins-v1";
const S = 256;

const noise = (g: CanvasRenderingContext2D, rnd: () => number, n: number, color: string, size: [number, number], alpha: [number, number]) => {
  g.fillStyle = color; for (let i = 0; i < n; i++) { g.globalAlpha = alpha[0] + rnd() * (alpha[1] - alpha[0]); const r = size[0] + rnd() * (size[1] - size[0]); g.beginPath(); g.arc(rnd() * S, rnd() * S, r, 0, 7); g.fill(); } g.globalAlpha = 1;
};
const fill = (g: CanvasRenderingContext2D, c: string) => { g.fillStyle = c; g.fillRect(0, 0, S, S); };

export const SKINS: SkinDef[] = [
  { id: "desert-ochre", name: "Desert Ochre", rarity: "common", metal: .1, rough: .8, paint: (g, r) => { fill(g, "#b88a4a"); noise(g, r, 260, "#8c6330", [6, 22], [.15, .45]); noise(g, r, 160, "#d8b27a", [4, 14], [.15, .4]); } },
  { id: "night-ops", name: "Night Ops", rarity: "common", metal: .2, rough: .7, paint: (g, r) => { fill(g, "#1d2126"); noise(g, r, 220, "#2e353d", [8, 26], [.4, .8]); noise(g, r, 120, "#0c0e10", [6, 18], [.4, .8]); } },
  { id: "sun-bleached", name: "Sun-Bleached", rarity: "common", metal: .05, rough: .9, paint: (g, r) => { fill(g, "#d9d0bd"); noise(g, r, 400, "#bfb39a", [1, 4], [.2, .6]); for (let i = 0; i < 40; i++) { g.strokeStyle = "rgba(150,135,110,.35)"; g.beginPath(); const y = r() * S; g.moveTo(0, y); g.lineTo(S, y + (r() - .5) * 20); g.stroke(); } } },
  { id: "patina", name: "Patina", rarity: "common", metal: .6, rough: .55, paint: (g, r) => { fill(g, "#6f5a3c"); noise(g, r, 300, "#4f9a86", [4, 20], [.3, .75]); noise(g, r, 150, "#86c7b2", [2, 8], [.2, .6]); } },
  { id: "copper-wire", name: "Copper Wire", rarity: "uncommon", metal: .85, rough: .35, paint: (g, r) => { fill(g, "#3a2418"); for (let i = 0; i < 70; i++) { g.strokeStyle = `hsl(${20 + r() * 14},70%,${40 + r() * 25}%)`; g.lineWidth = 1 + r() * 2.5; g.beginPath(); let x = r() * S, y = r() * S; g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (r() - .5) * 80; y += (r() - .5) * 80; g.lineTo(x, y); } g.stroke(); } } },
  { id: "blue-steel", name: "Blue Steel", rarity: "uncommon", metal: .95, rough: .25, paint: g => { const gr = g.createLinearGradient(0, 0, S, S); gr.addColorStop(0, "#1b2f55"); gr.addColorStop(.5, "#3d64a8"); gr.addColorStop(1, "#16243f"); g.fillStyle = gr; g.fillRect(0, 0, S, S); for (let y = 0; y < S; y += 3) { g.fillStyle = `rgba(255,255,255,${.03 + (y % 9 === 0 ? .04 : 0)})`; g.fillRect(0, y, S, 1); } } },
  { id: "carbon", name: "Carbon", rarity: "uncommon", metal: .3, rough: .3, paint: g => { fill(g, "#111214"); for (let y = 0; y < S; y += 8) for (let x = 0; x < S; x += 8) { const odd = ((x + y) / 8) % 2; const gr = g.createLinearGradient(x, y, x + (odd ? 8 : 0), y + (odd ? 0 : 8)); gr.addColorStop(0, "#1d1f23"); gr.addColorStop(.5, "#3a3e45"); gr.addColorStop(1, "#16171a"); g.fillStyle = gr; g.fillRect(x + .5, y + .5, 7, 7); } } },
  { id: "redline", name: "Redline", rarity: "rare", metal: .35, rough: .35, paint: g => { fill(g, "#141414"); g.fillStyle = "#c41e1e"; for (let i = -S; i < S * 2; i += 46) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 12, 0); g.lineTo(i + 12 - S * .4, S); g.lineTo(i - S * .4, S); g.fill(); } g.fillStyle = "#f2f2f2"; for (let i = -S; i < S * 2; i += 92) g.fillRect(i, 0, 2, S); } },
  { id: "tiger-stripe", name: "Tiger Stripe", rarity: "rare", metal: .2, rough: .6, paint: (g, r) => { fill(g, "#e08a1e"); g.fillStyle = "#1a120a"; for (let i = 0; i < 22; i++) { const x = r() * S, w = 4 + r() * 9; g.beginPath(); g.moveTo(x, -10); for (let y = 0; y <= S + 10; y += 16) g.lineTo(x + Math.sin(y / 30 + i) * 14 + (r() - .5) * 6, y); for (let y = S + 10; y >= -10; y -= 16) g.lineTo(x + w + Math.sin(y / 30 + i) * 14, y); g.fill(); } } },
  { id: "gold-leaf", name: "Gold Leaf", rarity: "legendary", metal: 1, rough: .18, paint: (g, r) => { const gr = g.createLinearGradient(0, 0, S, S); gr.addColorStop(0, "#a8781e"); gr.addColorStop(.45, "#ffd86b"); gr.addColorStop(.7, "#c9962e"); gr.addColorStop(1, "#7d5612"); g.fillStyle = gr; g.fillRect(0, 0, S, S); for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(255,240,190,${.1 + r() * .25})`; g.save(); g.translate(r() * S, r() * S); g.rotate(r() * 3); g.fillRect(-10, -6, 14 + r() * 16, 8 + r() * 10); g.restore(); } } },
];
export const skinById = (id: string) => SKINS.find(s => s.id === id);
export const SKIN_WEAPONS = (Object.keys(weapons) as WeaponId[]);

// ── state ──
const fresh = (): SkinState => ({ unlocked: [], equipped: {}, matches: 0, crates: 1, opened: 0 }); // one starter crate
export function loadSkinState(): SkinState { try { return { ...fresh(), ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return fresh(); } }
let state = loadSkinState();
export const skinState = () => state;
export function saveSkinState(next: SkinState = state) {
  state = next; localStorage.setItem(KEY, JSON.stringify(state));
  window.dispatchEvent(new CustomEvent("iy:skins-changed", { detail: JSON.parse(JSON.stringify(state)) }));
}
// another tab / the accounts agent may write the key: pick it up
window.addEventListener("storage", e => { if (e.key === KEY) state = loadSkinState(); });

/** Call when any non-trainer match finishes. Returns how many crates were earned. */
export function earnFromMatch(won: boolean) {
  state.matches++; let got = 0; if (won) got++; if (state.matches % 3 === 0) got++;
  state.crates += got; saveSkinState(); return got;
}
export type Drop = { weapon: WeaponId; skin: SkinDef; duplicate: boolean };
/** Open one crate (free, earned). Weighted rarity; avoids duplicates when it can. */
export function openCrate(rand = Math.random): Drop | undefined {
  if (state.crates <= 0) return undefined;
  let drop: Drop | undefined;
  for (let tries = 0; tries < 6 && (!drop || drop.duplicate); tries++) {
    let roll = rand() * 100, rarity: Rarity = "common"; for (const [r, w] of RARITY_WEIGHT) { if (roll < w) { rarity = r; break; } roll -= w; }
    const pool = SKINS.filter(s => s.rarity === rarity), skin = pool[Math.floor(rand() * pool.length)];
    const weapon = SKIN_WEAPONS[Math.floor(rand() * SKIN_WEAPONS.length)];
    drop = { weapon, skin, duplicate: state.unlocked.includes(`${weapon}/${skin.id}`) };
  }
  state.crates--; state.opened++;
  if (!drop!.duplicate) state.unlocked.push(`${drop!.weapon}/${drop!.skin.id}`);
  saveSkinState(); return drop;
}
export function equipSkin(weapon: WeaponId, skin: SkinId | undefined) {
  if (skin && !state.unlocked.includes(`${weapon}/${skin}`)) return false;
  if (skin) state.equipped[weapon] = skin; else delete state.equipped[weapon];
  saveSkinState(); return true;
}
export const ownedSkins = (w: WeaponId) => state.unlocked.filter(u => u.startsWith(w + "/")).map(u => skinById(u.split("/")[1])!).filter(Boolean);

// ── textures + application ──
const texCache = new Map<SkinId, THREE.CanvasTexture>(); const swatchCache = new Map<SkinId, string>();
function canvasFor(def: SkinDef) {
  const c = document.createElement("canvas"); c.width = c.height = S; const g = c.getContext("2d")!;
  let seed = def.id.split("").reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) >>> 0; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  def.paint(g, rnd); return c;
}
export function skinTexture(id: SkinId) {
  let t = texCache.get(id); if (t) return t;
  const def = skinById(id)!; t = new THREE.CanvasTexture(canvasFor(def)); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; texCache.set(id, t); return t;
}
/** data: URL preview for menus */
export function skinSwatch(id: SkinId) { let u = swatchCache.get(id); if (!u) { u = canvasFor(skinById(id)!).toDataURL(); swatchCache.set(id, u); } return u; }

const SKIP = /glove|sleeve|lens|arm|hand|skin/i; // hands/arms/optics keep their own look
/** Box-projected UVs for meshes exported without them, so the pattern still wraps the gun. */
function ensureUv(geo: THREE.BufferGeometry) {
  if (geo.userData.iyUv) return geo.userData.iyUv as THREE.BufferGeometry;
  const g = geo.clone(), pos = g.attributes.position, nrm = g.attributes.normal, uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), nx = Math.abs(nrm?.getX(i) ?? 0), ny = Math.abs(nrm?.getY(i) ?? 1), nz = Math.abs(nrm?.getZ(i) ?? 0);
    const [u, v] = nx >= ny && nx >= nz ? [z, y] : ny >= nz ? [x, z] : [x, y];
    uv[i * 2] = u * 4; uv[i * 2 + 1] = v * 4;
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); geo.userData.iyUv = g; return g;
}
/** Apply the equipped (or given) finish to a gun model; restores the stock look when none. */
export function applySkin(obj: THREE.Object3D, weapon: WeaponId, skin: SkinId | undefined = state.equipped[weapon]) {
  const def = skin ? skinById(skin) : undefined;
  obj.traverse(o => {
    const m = o as THREE.Mesh; if (!m.isMesh || /glove|sleeve|hand|^arms$/i.test(m.name)) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    const orig: THREE.Material[] = m.userData.iyOrigMats ?? (m.userData.iyOrigMats = mats);
    const origGeo: THREE.BufferGeometry = m.userData.iyOrigGeo ?? (m.userData.iyOrigGeo = m.geometry);
    if (!def) { m.material = Array.isArray(m.material) ? orig : orig[0]; m.geometry = origGeo; return; }
    const next = orig.map(base => {
      const std = base as THREE.MeshStandardMaterial;
      if (SKIP.test(base.name) || !std.isMeshStandardMaterial) return base;
      const c = std.clone(); c.map = skinTexture(def.id); c.color.set("#ffffff"); c.metalness = def.metal; c.roughness = def.rough;
      c.name = `${base.name}+${def.id}`; c.needsUpdate = true; return c;
    });
    if (!origGeo.attributes.uv) m.geometry = ensureUv(origGeo); else m.geometry = origGeo;
    m.material = Array.isArray(m.material) ? next : next[0];
  });
}

// ── menus: inventory + crate reveal (plain DOM; works with mouse, touch, and the pad's focus navigation) ──
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[c]!);
export function renderInventory(panel: HTMLElement, onChange: () => void, onClose: () => void) {
  const st = state;
  const weaponRows = SKIN_WEAPONS.map(w => {
    const owned = ownedSkins(w), eq = st.equipped[w];
    return `<div class="iy-inv-row"><b>${esc(weapons[w].name)}</b><div class="iy-inv-skins">
      <button class="iy-skin${!eq ? " on" : ""}" data-w="${w}" data-s=""><i style="background:#555"></i><span>Factory</span></button>
      ${owned.map(s => `<button class="iy-skin${eq === s.id ? " on" : ""}" data-w="${w}" data-s="${s.id}" style="--rar:${RARITY_COLOR[s.rarity]}"><i style="background-image:url(${skinSwatch(s.id)})"></i><span>${esc(s.name)}</span></button>`).join("")}
    </div></div>`;
  }).join("");
  panel.innerHTML = `<div class="iy-menu-card iy-inv"><h2>INVENTORY</h2>
    <p class="iy-inv-sub">${st.crates} crate${st.crates === 1 ? "" : "s"} · ${st.unlocked.length}/${SKINS.length * SKIN_WEAPONS.length} finishes · earn a crate every 3 matches and for every win</p>
    <div class="iy-actions"><button class="iy-btn primary" id="iy-crate-open"${st.crates ? "" : " disabled"}>OPEN CRATE (${st.crates})</button><button class="iy-btn ghost" id="iy-inv-close" data-back>BACK</button></div>
    <div class="iy-inv-list">${weaponRows}</div></div>`;
  panel.hidden = false;
  panel.querySelectorAll<HTMLButtonElement>(".iy-skin").forEach(b => b.addEventListener("click", () => { equipSkin(b.dataset.w as WeaponId, (b.dataset.s || undefined) as SkinId | undefined); onChange(); renderInventory(panel, onChange, onClose); }));
  panel.querySelector("#iy-inv-close")!.addEventListener("click", onClose);
  panel.querySelector("#iy-crate-open")!.addEventListener("click", () => { const d = openCrate(); if (d) revealCrate(panel, d, onChange, onClose); });
}
/** Short reveal: a strip of finishes slides past and stops on the drop. Purely cosmetic (the drop is already decided). */
export function revealCrate(panel: HTMLElement, drop: Drop, onChange: () => void, onClose: () => void) {
  const cards: { s: SkinDef; w: WeaponId }[] = Array.from({ length: 28 }, () => ({ s: SKINS[Math.floor(Math.random() * SKINS.length)], w: SKIN_WEAPONS[Math.floor(Math.random() * SKIN_WEAPONS.length)] }));
  const LAND = 24; cards[LAND] = { s: drop.skin, w: drop.weapon };
  panel.innerHTML = `<div class="iy-menu-card iy-crate"><h2>CRATE</h2><div class="iy-reel"><div class="iy-reel-strip">${cards.map(c => `<div class="iy-reel-card" style="--rar:${RARITY_COLOR[c.s.rarity]}"><i style="background-image:url(${skinSwatch(c.s.id)})"></i><b>${esc(c.s.name)}</b><span>${esc(weapons[c.w].name)}</span></div>`).join("")}</div><div class="iy-reel-mark"></div></div>
    <div class="iy-crate-result" hidden style="--rar:${RARITY_COLOR[drop.skin.rarity]}"><small>${drop.skin.rarity.toUpperCase()}${drop.duplicate ? " · DUPLICATE" : " · NEW"}</small><b>${esc(weapons[drop.weapon].name)} | ${esc(drop.skin.name)}</b></div>
    <div class="iy-actions"><button class="iy-btn primary" id="iy-crate-equip" hidden>EQUIP</button><button class="iy-btn" id="iy-crate-back" data-back hidden>INVENTORY</button></div></div>`;
  panel.hidden = false;
  const strip = panel.querySelector<HTMLElement>(".iy-reel-strip")!, reel = panel.querySelector<HTMLElement>(".iy-reel")!;
  const W = 132; // card width incl. gap (css)
  requestAnimationFrame(() => requestAnimationFrame(() => { strip.style.transform = `translateX(${-(LAND * W + W / 2) + reel.clientWidth / 2 + (Math.random() - .5) * 60}px)`; }));
  const done = () => {
    panel.querySelector<HTMLElement>(".iy-crate-result")!.hidden = false; panel.querySelectorAll<HTMLElement>("#iy-crate-equip, #iy-crate-back").forEach(b => (b.hidden = false));
    strip.children[LAND]?.classList.add("win");
  };
  setTimeout(done, 2300);
  panel.querySelector("#iy-crate-equip")!.addEventListener("click", () => { equipSkin(drop.weapon, drop.skin.id); onChange(); renderInventory(panel, onChange, onClose); });
  panel.querySelector("#iy-crate-back")!.addEventListener("click", () => renderInventory(panel, onChange, onClose));
}
