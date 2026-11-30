// Iron Yard ranked: Elo (start 1000, K = 32) against a fixed rating for each bot skill.
export const startRating = 1000;
export const kFactor = 32;
export const botRatings = { rookie: 800, standard: 1000, veteran: 1200, elite: 1400 } as const;
export type BotSkillName = keyof typeof botRatings;

export function expectedScore(rating: number, opponent: number) { return 1 / (1 + 10 ** ((opponent - rating) / 400)); }
export function nextRating(rating: number, opponent: number, result: 0 | 0.5 | 1) {
  return Math.max(0, Math.min(4000, Math.round(rating + kFactor * (result - expectedScore(rating, opponent)))));
}
export function botRatingFor(skill: unknown): number {
  if (typeof skill === "string" && skill in botRatings) return botRatings[skill as BotSkillName];
  try {
    const saved = JSON.parse(localStorage.getItem("iron-yard-options-v2") ?? "{}") as { skill?: string };
    if (saved.skill && saved.skill in botRatings) return botRatings[saved.skill as BotSkillName];
  } catch { /* default */ }
  return botRatings.standard;
}

export const ranks = [
  { name: "Tin", min: 0, color: "#8d8a83" },
  { name: "Copper", min: 900, color: "#b86b3c" },
  { name: "Silver", min: 1050, color: "#c9c4b8" },
  { name: "Gold", min: 1200, color: "#e2b04a" },
  { name: "Sheriff", min: 1350, color: "#e0662e" },
  { name: "Marshal", min: 1500, color: "#d7463a" },
  { name: "Legend", min: 1700, color: "#ffd27a" },
] as const;
export function rankFor(rating: number) { return [...ranks].reverse().find(rank => rating >= rank.min) ?? ranks[0]; }

// A star-on-shield badge drawn in the site's palette; the rank tier controls color and points.
export function rankBadge(rating: number, size = 56) {
  const rank = rankFor(rating);
  const tier = ranks.findIndex(item => item.name === rank.name);
  const points = 5;
  const star = Array.from({ length: points * 2 }, (_, i) => { const r = i % 2 ? 7 : 15; const a = Math.PI / points * i - Math.PI / 2; return `${(32 + r * Math.cos(a)).toFixed(1)},${(34 + r * Math.sin(a)).toFixed(1)}`; }).join(" ");
  const pips = Array.from({ length: tier }, (_, i) => `<circle cx="${32 - (tier - 1) * 4 + i * 8}" cy="56" r="2.2" fill="${rank.color}"/>`).join("");
  return `<svg class="rank-badge" width="${size}" height="${size}" viewBox="0 0 64 64" role="img" aria-label="${rank.name} rank"><path d="M32 3 56 12v20c0 14-10 23-24 29C18 55 8 46 8 32V12Z" fill="#17110d" stroke="${rank.color}" stroke-width="3"/><polygon points="${star}" fill="${rank.color}"/>${pips}</svg>`;
}
