// Site settings: sound mixer, language, accessibility and key remapping. Lives outside #app so the game's
// full re-renders never touch it. Iron Yard can read (without importing this file):
//   <body data-palette="none|deuteranopia|protanopia|tritanopia" data-contrast="high|normal"
//         data-motion="reduce|full" data-flash="reduce|full" data-text="100|125|150">
//   CSS variables on :root: --cb-team-a, --cb-team-b, --cb-target, --cb-good, --cb-good-2, --cb-bad
//   localStorage["hn-a11y"] (JSON) and window event "hn:a11y-settings".
import "./a11y.css";
import { isMuted, toggleMuted } from "../game/audio";
import { audioSettings, setAudio, syncLegacyMute } from "../audio/mixer";
import { musicContext, setMusic, startAudio, sting, type MusicState } from "../audio/music";
import { currentLang, detectLang, languages, onLangChange, setLang, t, type Lang } from "../i18n";
import { translateTree, watchTranslations } from "../i18n/dom";

export type Palette = "none" | "deuteranopia" | "protanopia" | "tritanopia";
export type Action = "fire" | "back" | "rock" | "paper" | "scissors";
export type A11y = { palette: Palette; text: 100 | 125 | 150; contrast: boolean; motion: "system" | "reduce" | "full"; flashes: boolean; captions: boolean; keys: Record<Action, string> };
const KEY = "hn-a11y";
const defaultKeys: Record<Action, string> = { fire: "Space", back: "Escape", rock: "Digit1", paper: "Digit2", scissors: "Digit3" };
const defaults: A11y = { palette: "none", text: 100, contrast: false, motion: "system", flashes: false, captions: false, keys: { ...defaultKeys } };
let prefs: A11y = readPrefs();
function readPrefs(): A11y {
  try { const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<A11y> | null; return { ...defaults, ...(saved ?? {}), keys: { ...defaultKeys, ...(saved?.keys ?? {}) } }; }
  catch { return { ...defaults, keys: { ...defaultKeys } }; }
}
export function a11ySettings() { return prefs; }
function save(patch: Partial<A11y>) {
  prefs = { ...prefs, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* optional */ }
  apply(); window.dispatchEvent(new CustomEvent("hn:a11y-settings", { detail: prefs }));
}

const palettes: Record<Palette, Record<string, string>> = {
  none: { "team-a": "#6f9fd6", "team-b": "#e0662e", target: "#e0662e", good: "#4f8f3e", "good-2": "#3e6fae", bad: "#b8412f" },
  // red/green confusion: carry meaning on blue vs. orange/yellow
  deuteranopia: { "team-a": "#3d8fe0", "team-b": "#f0a020", target: "#ffd23f", good: "#2f7fd8", "good-2": "#8cc8ff", bad: "#f0a020" },
  protanopia: { "team-a": "#3d8fe0", "team-b": "#ffd23f", target: "#ffd23f", good: "#2f7fd8", "good-2": "#8cc8ff", bad: "#ffd23f" },
  // blue/yellow confusion: carry meaning on teal vs. red/magenta
  tritanopia: { "team-a": "#20b2aa", "team-b": "#ff4d6d", target: "#ff4d6d", good: "#1f9e95", "good-2": "#7fe0d8", bad: "#ff4d6d" },
};
const reduceQuery = matchMedia("(prefers-reduced-motion: reduce)");
export function motionReduced() { return prefs.motion === "reduce" || (prefs.motion === "system" && reduceQuery.matches); }
function apply() {
  const b = document.body;
  b.dataset.palette = prefs.palette; b.dataset.text = String(prefs.text); b.dataset.contrast = prefs.contrast ? "high" : "normal";
  b.dataset.motion = motionReduced() ? "reduce" : "full"; b.dataset.flash = prefs.flashes || motionReduced() ? "reduce" : "full"; b.dataset.captions = prefs.captions ? "on" : "off";
  for (const [k, v] of Object.entries(palettes[prefs.palette])) document.documentElement.style.setProperty(`--cb-${k}`, v);
}
reduceQuery.addEventListener("change", apply);

// ---------- captions ----------
let captionTimer: number | undefined;
export function caption(text: string) {
  if (!prefs.captions) return;
  const el = document.querySelector<HTMLElement>("#hn-captions"); if (!el) return;
  el.textContent = text; el.classList.add("on");
  window.clearTimeout(captionTimer); captionTimer = window.setTimeout(() => el.classList.remove("on"), 1800);
}
window.addEventListener("hn:caption", event => { const key = (event as CustomEvent<string>).detail; if (key) caption(t(key)); });

// ---------- key remapping for the classic modes ----------
const canonical: Record<Action, { code: string; key: string }> = { fire: { code: "Space", key: " " }, back: { code: "Escape", key: "Escape" }, rock: { code: "Digit1", key: "1" }, paper: { code: "Digit2", key: "2" }, scissors: { code: "Digit3", key: "3" } };
let capturing: Action | undefined;
for (const type of ["keydown", "keyup"] as const) {
  window.addEventListener(type, event => {
    if (event.isTrusted === false || capturing || dialog?.open) return;
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement || document.querySelector("#iy")) return;
    const action = (Object.keys(prefs.keys) as Action[]).find(a => prefs.keys[a] === event.code && prefs.keys[a] !== canonical[a].code);
    if (!action) return;
    event.preventDefault(); event.stopImmediatePropagation();
    const { code, key } = canonical[action];
    (document.activeElement ?? document).dispatchEvent(new KeyboardEvent(type, { code, key, bubbles: true, cancelable: true, repeat: event.repeat }));
  }, { capture: true });
}
function keyName(code: string) { return code.replace(/^Key/, "").replace(/^Digit/, "").replace(/^Numpad/, "Num ").replace(/^Arrow/, "Arrow "); }

// ---------- settings dialog ----------
let dialog: HTMLDialogElement | undefined;
const pct = (v: number) => Math.round(v * 100);
function panelHtml() {
  const a = audioSettings();
  const slider = (id: string, label: string, value: number) => `<label class="hn-row" for="hn-${id}"><span>${t(label)}</span><input id="hn-${id}" type="range" min="0" max="100" step="5" value="${pct(value)}" data-audio="${id}" aria-valuetext="${pct(value)}%"><output for="hn-${id}">${pct(value)}%</output></label>`;
  const toggle = (id: keyof A11y, label: string) => `<label class="hn-check"><input type="checkbox" data-pref="${id}" ${prefs[id] ? "checked" : ""}><span>${t(label)}</span></label>`;
  const actions: [Action, string][] = [["fire", "Fire / start"], ["back", "Back"], ["rock", "Rock"], ["paper", "Paper"], ["scissors", "Scissors"]];
  return `<form method="dialog" class="hn-settings-inner">
    <header><h2 id="hn-settings-title">${t("Settings")}</h2><button class="hn-close" value="close" aria-label="${t("Close settings")}">✕</button></header>
    <section aria-labelledby="hn-s-sound"><h3 id="hn-s-sound">${t("SOUND")}</h3>
      ${slider("master", "Master volume", a.master)}${slider("music", "Music", a.music)}${slider("effects", "Effects", a.effects)}${slider("ambience", "Ambience", a.ambience)}
      <label class="hn-check"><input type="checkbox" id="hn-mute" ${a.muted ? "checked" : ""}><span>${t("Mute all")}</span></label>
      <p class="hn-note">${t("Sound starts after your first click or key press.")}</p></section>
    <section aria-labelledby="hn-s-lang"><h3 id="hn-s-lang">${t("LANGUAGE")}</h3>
      <label class="hn-row" for="hn-lang"><span>${t("Language")}</span><select id="hn-lang">${languages.map(l => `<option value="${l.id}" ${l.id === currentLang() ? "selected" : ""} lang="${l.id}">${l.name}</option>`).join("")}</select></label></section>
    <section aria-labelledby="hn-s-a11y"><h3 id="hn-s-a11y">${t("ACCESSIBILITY")}</h3>
      <label class="hn-row" for="hn-palette"><span>${t("Color vision")}</span><select id="hn-palette">${([["none", "Standard"], ["deuteranopia", "Deuteranopia (green-weak)"], ["protanopia", "Protanopia (red-weak)"], ["tritanopia", "Tritanopia (blue-weak)"]] as const).map(([v, l]) => `<option value="${v}" ${prefs.palette === v ? "selected" : ""}>${t(l)}</option>`).join("")}</select></label>
      <fieldset class="hn-row"><legend>${t("Text size")}</legend><div class="hn-seg">${[100, 125, 150].map(v => `<label><input type="radio" name="hn-text" value="${v}" ${prefs.text === v ? "checked" : ""}><span>${v}%</span></label>`).join("")}</div></fieldset>
      <label class="hn-row" for="hn-motion"><span>${t("Reduce motion")}</span><select id="hn-motion">${([["system", "Follow system setting"], ["reduce", "On"], ["full", "Off"]] as const).map(([v, l]) => `<option value="${v}" ${prefs.motion === v ? "selected" : ""}>${t(l)}</option>`).join("")}</select></label>
      ${toggle("contrast", "High contrast")}${toggle("flashes", "Reduce screen flashes")}${toggle("captions", "Captions for sound cues")}</section>
    <section aria-labelledby="hn-s-keys"><h3 id="hn-s-keys">${t("CONTROLS (CLASSIC MODES)")}</h3>
      ${actions.map(([id, label]) => `<div class="hn-row"><span>${t(label)}</span><button type="button" class="hn-key" data-key-action="${id}" aria-label="${t("Change key for {action}", { action: t(label) })}">${capturing === id ? t("Press a key…") : keyName(prefs.keys[id])}</button></div>`).join("")}
      <button type="button" class="hn-reset" id="hn-reset-keys">${t("Reset keys")}</button></section>
  </form>`;
}
function renderPanel() {
  if (!dialog) return;
  const focusId = document.activeElement instanceof HTMLElement && dialog.contains(document.activeElement) ? (document.activeElement.id || document.activeElement.dataset.keyAction) : undefined;
  dialog.innerHTML = panelHtml();
  if (focusId) (dialog.querySelector<HTMLElement>(`#${focusId}`) ?? dialog.querySelector<HTMLElement>(`[data-key-action="${focusId}"]`))?.focus();
}
function bindPanel() {
  const d = dialog!;
  d.addEventListener("input", event => {
    const el = event.target as HTMLInputElement;
    if (el.dataset.audio) { setAudio({ [el.dataset.audio]: Number(el.value) / 100 }); const out = el.nextElementSibling; if (out) out.textContent = `${el.value}%`; el.setAttribute("aria-valuetext", `${el.value}%`); }
  });
  d.addEventListener("change", event => {
    const el = event.target as HTMLInputElement | HTMLSelectElement;
    if (el.id === "hn-mute") { const muted = (el as HTMLInputElement).checked; if (isMuted() !== muted) toggleMuted(); setAudio({ muted }); window.dispatchEvent(new Event("hn:mute-changed")); }
    else if (el.id === "hn-lang") void setLang(el.value as Lang);
    else if (el.id === "hn-palette") save({ palette: el.value as Palette });
    else if (el.id === "hn-motion") save({ motion: el.value as A11y["motion"] });
    else if (el.getAttribute("name") === "hn-text") save({ text: Number(el.value) as A11y["text"] });
    else if (el.dataset.pref) save({ [el.dataset.pref]: (el as HTMLInputElement).checked } as Partial<A11y>);
  });
  d.addEventListener("click", event => {
    const button = (event.target as Element).closest<HTMLButtonElement>("button"); if (!button) return;
    if (button.dataset.keyAction) { capturing = button.dataset.keyAction as Action; renderPanel(); }
    else if (button.id === "hn-reset-keys") save({ keys: { ...defaultKeys } }), renderPanel();
  });
  // Keys pressed inside the dialog never reach the game's global shortcuts.
  d.addEventListener("keydown", event => {
    if (capturing) {
      event.preventDefault();
      if (event.code !== "Escape" && event.code !== "Tab") save({ keys: { ...prefs.keys, [capturing]: event.code } });
      capturing = undefined; renderPanel(); event.stopPropagation(); return;
    }
    event.stopPropagation();
  });
  d.addEventListener("keyup", event => event.stopPropagation());
  d.addEventListener("close", () => { capturing = undefined; opener?.focus(); });
  d.addEventListener("click", event => { if (event.target === d) d.close(); }); // backdrop
}
let opener: HTMLElement | undefined;
export function openSettings() {
  if (!dialog) return;
  opener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
  syncLegacyMute(); renderPanel(); dialog.showModal();
  dialog.querySelector<HTMLElement>("input,select,button:not(.hn-close)")?.focus();
}
function mountChrome() {
  const button = document.createElement("button");
  button.id = "hn-settings-open"; button.className = "hn-settings-open"; button.type = "button";
  button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" width="22" height="22"><path fill="currentColor" d="M19.4 13a7.8 7.8 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.6 7.6 0 0 0-1.7-1L15 3h-4l-.4 2.7a7.6 7.6 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.8 7.8 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.6 7.6 0 0 0 1.7 1L11 21h4l.4-2.7a7.6 7.6 0 0 0 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z"/></svg>`;
  button.addEventListener("click", openSettings);
  dialog = document.createElement("dialog"); dialog.id = "hn-settings"; dialog.className = "hn-settings"; dialog.setAttribute("aria-labelledby", "hn-settings-title"); dialog.dataset.noI18n = "";
  const captions = document.createElement("div"); captions.id = "hn-captions"; captions.className = "hn-captions"; captions.setAttribute("role", "status"); captions.setAttribute("aria-live", "polite");
  document.body.append(button, dialog, captions);
  const label = () => { button.setAttribute("aria-label", t("Open settings")); button.title = t("Settings"); };
  label(); onLangChange(label); onLangChange(renderPanel);
  bindPanel();
}

// ---------- music follows the screen ----------
let lastResult = ""; let lastPhase = "";
function watchScreens(app: HTMLElement) {
  const decide = () => {
    syncLegacyMute();
    const stage = app.querySelector<HTMLElement>(".stage[data-phase]");
    const phase = stage?.dataset.phase ?? "";
    if (phase === "draw" && lastPhase !== "draw") caption(t("Bell rings: DRAW!"));
    lastPhase = phase;
    const outcome = app.querySelector<HTMLElement>(".result-panel")?.dataset.outcome || app.querySelector<HTMLElement>(".rps-game[data-result]")?.dataset.result || stage?.dataset.result || (app.querySelector(".series-champion") ? "champion" : "");
    if (outcome && outcome !== lastResult) {
      const won = outcome === "win" || (outcome === "champion" && /CHAMPION|CAMPE|CHAMPI/.test(app.querySelector(".series-champion h1")?.textContent ?? ""));
      if (outcome !== "tie") { sting(won ? "victory" : "defeat"); caption(t(won ? "Victory music" : "Defeat music")); }
    }
    lastResult = outcome;
    if (outcome) return;
    let next: MusicState = "menu";
    if (app.querySelector(".title-screen")) next = "title";
    else if (app.querySelector("#iy, .arena-loading")) next = "silent";
    else if (app.querySelector(".bottle-game[data-state=waiting], .bottle-game[data-state=playing]")) next = "bottles";
    else if (["waiting", "draw", "word"].includes(phase) || app.querySelector(".rps-game, .trace-game") ) next = "duel";
    setMusic(next);
  };
  new MutationObserver(decide).observe(app, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-phase", "data-result", "data-outcome", "data-state"] });
  decide();
}

let started = false;
/** Called once from main.ts after the first render. */
export function initSiteSettings(app: HTMLElement, rerender: () => void) {
  if (started) return; started = true;
  apply(); mountChrome();
  const retranslate = watchTranslations(app);
  onLangChange(() => { rerender(); retranslate(); translateTree(app); });
  const lang = detectLang();
  if (lang !== "en") void setLang(lang, false); else document.documentElement.lang = "en";
  const gesture = () => { startAudio(); window.hnAudio = { ...window.hnAudio!, context: musicContext }; };
  for (const type of ["pointerdown", "keydown", "touchend"]) window.addEventListener(type, gesture, { capture: true, passive: true });
  window.addEventListener("hn:mute-changed", rerender);
  window.addEventListener("click", event => { if ((event.target as Element).closest?.("#sound-toggle")) window.setTimeout(syncLegacyMute, 0); }, true);
  watchScreens(app);
}
