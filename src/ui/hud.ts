// Shared HUD fragments: input-aware hints, Xbox button glyphs, mode icons, logo.

export type Glyph = "a" | "b" | "x" | "y" | "rt" | "lt" | "ls" | "rs" | "start" | "dpad";
const glyphLabel: Record<Glyph, string> = { a: "A", b: "B", x: "X", y: "Y", rt: "RT", lt: "LT", ls: "L", rs: "R", start: "≡", dpad: "✚" };
export const glyph = (button: Glyph) => `<i class="glyph glyph-${button}" aria-label="${button.toUpperCase()} button">${glyphLabel[button]}</i>`;

/** One hint per input type; CSS shows the one matching body[data-input]. */
export const hint = (keyboard: string, touch: string, pad: string) =>
  `<span class="hint"><span data-for="kb">${keyboard}</span><span data-for="touch">${touch}</span><span data-for="pad">${pad}</span></span>`;

export const soundIcon = (muted: boolean) => muted
  ? `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 9l5 6M21 9l-5 6" stroke="currentColor" stroke-width="2" fill="none"/></svg>`
  : `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 8.5c1.6 2 1.6 5 0 7M18.6 6c3 3.4 3 8.6 0 12" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/></svg>`;

export const star = (size = 22) => `<svg class="star" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.5l2.6 6.6 7 .4-5.4 4.5 1.8 6.9L12 16l-6 3.9 1.8-6.9L2.4 8.5l7-.4z" fill="currentColor"/><circle cx="12" cy="11" r="2.4" fill="var(--bg,#0f0a08)"/></svg>`;

export function logo(size: "big" | "small" = "big") {
  return `<div class="logo logo-${size}" role="img" aria-label="High Noon Showdown">
    <span class="logo-top">HIGH NOON</span>
    <span class="logo-rule"><i></i>${star(size === "big" ? 26 : 14)}<i></i></span>
    <span class="logo-bottom">SHOWDOWN</span>
  </div>`;
}

const icons: Record<string, string> = {
  "original-quick-draw": `<path d="M8 30h34l4-6h8v8l-6 2-2 10h-9l-2-6H16l-8 0z"/><circle cx="31" cy="34" r="4"/><path d="M50 24v-6"/>`,
  "word-duel": `<path d="M8 14h48v26H30l-10 10V40H8z"/><path d="M16 24h10M30 24h18M16 31h24"/>`,
  "trail-trace": `<path d="M6 44c8-18 16 8 24-10s14-16 20-6 6 8 8 4" stroke-dasharray="4 5"/><circle cx="6" cy="44" r="3"/><path d="M58 32V14l-9 4 9 4"/>`,
  "bottle-shot": `<path d="M27 8h10v8c0 3 6 6 6 13v25H21V29c0-7 6-10 6-13z"/><path d="M21 38h22"/><path d="M48 12l8-4M50 20h8M48 28l8 3"/>`,
  "rock-paper-scissors": `<path d="M14 40c-4-8 0-16 6-16h4v-6c0-3 6-3 6 0v4c0-3 6-3 6 0v2c0-3 6-3 6 0v4c0-3 6-3 6 0v8c0 8-6 14-14 14h-8c-6 0-10-4-12-10z"/>`,
  "ghost-challenge": `<path d="M16 54V28a16 16 0 0132 0v26l-6-5-5 5-5-5-5 5-5-5z"/><circle cx="26" cy="28" r="2.5"/><circle cx="38" cy="28" r="2.5"/>`,
  "showdown-series": `<path d="M32 6l6 14 15 1-11 10 4 15-14-8-14 8 4-15-11-10 15-1z"/>`,
  "arcade-stagecoach": `<path d="M10 22h34v18H10z"/><path d="M44 28h8l4 12h-12"/><circle cx="18" cy="46" r="6"/><circle cx="42" cy="46" r="6"/><path d="M14 22l4-8h20l4 8"/>`,
  "arcade-corral": `<ellipse cx="32" cy="22" rx="18" ry="9"/><path d="M46 28c4 8 2 18-6 26"/><path d="M8 48h48M8 56h48M14 44v16M50 44v16"/>`,
  "arcade-brawl": `<path d="M27 10h10v8c0 3 6 6 6 12v22a4 4 0 0 1-4 4H25a4 4 0 0 1-4-4V30c0-6 6-9 6-12z"/><path d="M21 36h22"/><path d="M50 14l6-4M52 22l7 0M8 14l-6-4"/>`,
  "arcade-derby": `<path d="M12 44c4-10 10-14 20-14h8l6-10 6 2-2 8 4 6-4 3-6-3c-2 6-6 8-10 8"/><path d="M18 40l-6 14M26 42l-2 12M38 42l4 12M44 38l8 12"/><path d="M14 36c-4-2-8 0-10 4"/>`,
  "arena-skirmish": `<circle cx="32" cy="32" r="18"/><path d="M32 6v14M32 44v14M6 32h14M44 32h14"/><circle cx="32" cy="32" r="3"/>`,
};
export const modeIcon = (id: string) => `<svg class="mode-icon" viewBox="0 0 64 64" aria-hidden="true">${icons[id] ?? icons["original-quick-draw"]}</svg>`;

export const rpsIcons: Record<string, string> = {
  rock: `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M14 36c-2-8 2-14 8-14h2v-4c0-3 6-3 6 0v2c0-3 6-3 6 0v1c0-3 6-3 6 0v3c0-3 6-3 6 0v10c0 10-7 16-16 16h-6c-6 0-10-6-12-14z"/></svg>`,
  paper: `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M18 54V20c0-3 5-3 5 0v14V12c0-3 5-3 5 0v20V9c0-3 5-3 5 0v23V12c0-3 5-3 5 0v24l5-7c2-3 6-1 5 2l-7 14c-3 6-7 9-13 9h-4c-6 0-10-4-10-10z"/></svg>`,
  scissors: `<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="20" cy="46" r="8"/><circle cx="44" cy="46" r="8"/><path d="M24 40L42 6M40 40L22 6"/></svg>`,
};

export const bottleSvg = (kind: string) => `<svg viewBox="0 0 40 96" aria-hidden="true"><path class="glass" d="M15 2h10v20c0 5 9 9 9 20v50c0 2-2 4-4 4H10c-2 0-4-2-4-4V42c0-11 9-15 9-20z"/><path class="label" d="M6 56h28v18H6z"/><path class="shine" d="M11 44c0-6 3-9 5-11v50h-5z"/><text x="20" y="69" text-anchor="middle">${kind === "red" ? "−10" : "+10"}</text></svg>`;
