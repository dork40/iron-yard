// Tiny i18n: English source text is the key. Non-English tables are lazy-loaded chunks.
// t("PLAY") -> "JUGAR" in Spanish; t("PLAY {mode}", { mode: "X" }) fills placeholders.
// Debug: add ?i18n=debug to the URL to show ⟦missing⟧ markers for untranslated t() keys.
export type Lang = "en" | "es" | "pt" | "fr" | "de";
export const languages: { id: Lang; name: string }[] = [
  { id: "en", name: "English" }, { id: "es", name: "Español" }, { id: "pt", name: "Português (Brasil)" }, { id: "fr", name: "Français" }, { id: "de", name: "Deutsch" },
];
const KEY = "hn-lang";
const loaders: Record<Exclude<Lang, "en">, () => Promise<{ default: Record<string, string> }>> = {
  es: () => import("./es"), pt: () => import("./pt"), fr: () => import("./fr"), de: () => import("./de"),
};
let lang: Lang = "en";
let dict: Record<string, string> = {};
const debug = /[?&]i18n=debug/.test(location.search);
const listeners = new Set<() => void>();

export function detectLang(): Lang {
  try { const saved = localStorage.getItem(KEY) as Lang | null; if (saved && languages.some(l => l.id === saved)) return saved; } catch { /* optional */ }
  for (const tag of navigator.languages ?? [navigator.language]) {
    const base = tag.toLowerCase().slice(0, 2);
    if (languages.some(l => l.id === base)) return base as Lang;
  }
  return "en";
}
export function currentLang() { return lang; }
export function hasKey(en: string) { return lang === "en" || en in dict; }
export function t(en: string, vars?: Record<string, string | number>) {
  let out = lang === "en" ? en : dict[en] ?? (debug ? `⟦${en}⟧` : en);
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, String(v));
  return out;
}
/** Reverse lookup for the DOM translator (only exact source strings are translated). */
export function lookup(en: string) { return lang === "en" ? undefined : dict[en]; }
export async function setLang(next: Lang, persist = true) {
  dict = next === "en" ? {} : (await loaders[next]()).default;
  lang = next;
  document.documentElement.lang = next === "pt" ? "pt-BR" : next;
  if (persist) try { localStorage.setItem(KEY, next); } catch { /* optional */ }
  listeners.forEach(fn => fn());
}
export function onLangChange(fn: () => void) { listeners.add(fn); return () => listeners.delete(fn); }
