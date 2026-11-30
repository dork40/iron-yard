// Install prompt handling: Chrome/Edge/Android use beforeinstallprompt; iOS needs a manual hint.
type InstallEvent = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();
window.addEventListener("beforeinstallprompt", event => { event.preventDefault(); deferred = event as InstallEvent; listeners.forEach(listener => listener()); });
window.addEventListener("appinstalled", () => { deferred = null; listeners.forEach(listener => listener()); });

export function isStandalone() { return matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true; }
export function isIos() { return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); }
export type InstallState = "installed" | "prompt" | "ios" | "unavailable";
export function installState(): InstallState { return isStandalone() ? "installed" : deferred ? "prompt" : isIos() ? "ios" : "unavailable"; }
export function onInstallChange(listener: () => void) { listeners.add(listener); return () => listeners.delete(listener); }
export async function promptInstall() {
  if (!deferred) return "unavailable";
  const event = deferred; deferred = null;
  await event.prompt();
  const choice = await event.userChoice;
  listeners.forEach(listener => listener());
  return choice.outcome;
}
export function registerServiceWorker() {
  if ("serviceWorker" in navigator && !import.meta.env.DEV) window.addEventListener("load", () => void navigator.serviceWorker.register("/sw.js").catch(() => undefined));
}
