// Shared volume settings for the whole site. Iron Yard (src/game/sfx.ts) can read these later:
//   localStorage["hn-audio"]  -> {"master":0..1,"music":0..1,"effects":0..1,"ambience":0..1,"muted":bool}
//   window.hnAudio.effectsGain() -> master*effects (0 when muted)
//   window event "hn:audio-settings" (detail = settings) fires on every change.
export type AudioSettings = { v?: number; master: number; music: number; effects: number; ambience: number; muted: boolean; musicOff?: boolean };
const KEY = "hn-audio";
const defaults: AudioSettings = { master: .8, music: .25, effects: .9, ambience: .5, muted: false };
let settings: AudioSettings = read();
function read(): AudioSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<AudioSettings> | null;
    const legacyMuted = localStorage.getItem("high-noon-muted") === "true";
    // v2: everyone starts with music at 40% once (older saved volumes are reset to the new default)
    const fresh = saved && (saved as { v?: number }).v === 3 ? saved : { ...(saved ?? {}), music: defaults.music };
    return { ...defaults, ...fresh, v: 3, muted: legacyMuted || !!saved?.muted } as AudioSettings;
  } catch { return { ...defaults }; }
}
export function audioSettings() { return settings; }
export function setAudio(patch: Partial<AudioSettings>) {
  settings = { ...settings, ...patch };
  for (const k of ["master", "music", "effects", "ambience"] as const) settings[k] = Math.max(0, Math.min(1, Number(settings[k]) || 0));
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* optional */ }
  window.dispatchEvent(new CustomEvent("hn:audio-settings", { detail: settings }));
}
/** Keeps our mute in step with the site's existing mute button (src/game/audio.ts owns "high-noon-muted"). */
export function syncLegacyMute() {
  let legacy = false; try { legacy = localStorage.getItem("high-noon-muted") === "true"; } catch { /* optional */ }
  if (legacy !== settings.muted) setAudio({ muted: legacy });
}
export function effectsGain() { return settings.muted ? 0 : settings.master * settings.effects; }
export function musicGain() { return settings.muted || settings.musicOff ? 0 : settings.master * settings.music; }
/** One-tap music on/off (keeps the volume slider where it was). */
export function musicOn() { return !settings.musicOff && !settings.muted; }
export function toggleMusic() { setAudio({ musicOff: !settings.musicOff, ...(settings.muted && settings.musicOff ? { muted: false } : {}) }); }
export function ambienceGain() { return settings.muted ? 0 : settings.master * settings.ambience; }
declare global { interface Window { hnAudio?: { settings: () => AudioSettings; effectsGain: () => number; musicGain: () => number; ambienceGain: () => number; context?: () => AudioContext | undefined } } }
window.hnAudio = { ...(window.hnAudio ?? {}), settings: audioSettings, effectsGain, musicGain, ambienceGain };
