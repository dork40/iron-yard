// Daily challenge: one seeded challenge per UTC day; everyone gets the same pattern.
export type DailyMode = "original-quick-draw" | "bottle-shot" | "trail-trace";
const epoch = Date.UTC(2026, 0, 1);
const rotation: DailyMode[] = ["original-quick-draw", "bottle-shot", "trail-trace"]; // must match submit_daily() in SQL
export const boardModeFor: Record<DailyMode, "quick-draw" | "bottle-shot" | "trail-trace"> = { "original-quick-draw": "quick-draw", "bottle-shot": "bottle-shot", "trail-trace": "trail-trace" };
export const dailyName: Record<DailyMode, string> = { "original-quick-draw": "Quick Draw", "bottle-shot": "Bottle Shot", "trail-trace": "Trail Trace" };

export function utcDay(now = Date.now()) { return new Date(now).toISOString().slice(0, 10); }
export function dailyNumber(now = Date.now()) { return Math.floor((Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate()) - epoch) / 86_400_000) + 1; }
export function dailyMode(now = Date.now()): DailyMode { return rotation[(((dailyNumber(now) - 1) % 3) + 3) % 3]!; }
export function dailySeed(now = Date.now()) {
  // FNV-1a of the date string: a stable 32-bit seed shared by every player.
  let hash = 0x811c9dc5;
  for (const char of `high-noon-${utcDay(now)}`) { hash ^= char.charCodeAt(0); hash = Math.imul(hash, 0x01000193); }
  return hash >>> 0;
}
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function seededBetween(rng: () => number, min: number, max: number) { return Math.round(min + rng() * (max - min)); }

export type DailyRecord = { day: string; mode: DailyMode; value: number; number: number };
const key = "high-noon-daily";
export function todaysRecord(): DailyRecord | null {
  try { const saved = JSON.parse(localStorage.getItem(key) ?? "null") as DailyRecord | null; return saved?.day === utcDay() ? saved : null; } catch { return null; }
}
export function saveDailyRecord(record: DailyRecord) { try { localStorage.setItem(key, JSON.stringify(record)); } catch { /* optional */ } }

export function formatDailyValue(mode: DailyMode, value: number) { return mode === "original-quick-draw" ? (value > 0 ? `${value} ms` : "no clean shot") : mode === "trail-trace" ? `${value} pts` : `${value}`; }
export function shareText(record: DailyRecord) {
  const icons = record.mode === "original-quick-draw" ? "🔔🤠" : record.mode === "bottle-shot" ? "🌵🔫" : "🏜️🐎";
  return `High Noon Daily #${record.number} — ${dailyName[record.mode]} ${formatDailyValue(record.mode, record.value)} ${icons} gobbagoosh.com`;
}
export async function shareOrCopy(text: string, url = "https://gobbagoosh.com/") {
  try { if (navigator.share) { await navigator.share({ text, url }); return "shared"; } } catch (error) { if (error instanceof DOMException && error.name === "AbortError") return "cancelled"; }
  try { await navigator.clipboard.writeText(text); return "copied"; } catch { return "failed"; }
}
