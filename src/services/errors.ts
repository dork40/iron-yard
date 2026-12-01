// Client error reporting: window errors + unhandled rejections -> Supabase RPC report_error.
// No personal data: URL is origin + path only (no query/hash), stack trimmed, max 5 reports per page load, deduped by message.
import { supabase } from "./supabase";

export const MAX_REPORTS = 5;
const seen = new Set<string>();
let sent = 0;
let version = "dev";

export function currentMode() {
  const hash = location.hash.replace("#", "").split(/[?&/]/)[0];
  if (hash) return hash.slice(0, 40);
  const stage = document.querySelector<HTMLElement>("[data-phase]")?.closest("main, section")?.className ?? "";
  return document.querySelector(".title-screen") ? "home" : stage ? "game" : "page";
}

function clean(text: string, max: number) {
  // strip anything that looks like an email or a token from messages/stacks
  return text.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "<email>").replace(/(access_token|token|key)=[^&\s]+/gi, "$1=<redacted>").slice(0, max);
}

export function reportError(message: string, stack = "") {
  const msg = clean(message || "Unknown error", 300);
  if (seen.has(msg) || sent >= MAX_REPORTS || !supabase) return false;
  seen.add(msg); sent++;
  const payload = { p_message: msg, p_stack: clean(stack.split("\n").slice(0, 12).join("\n"), 2000), p_url: (location.origin + location.pathname).slice(0, 200), p_ua: navigator.userAgent.slice(0, 200), p_version: version, p_mode: currentMode() };
  void supabase.rpc("report_error", payload).then(() => undefined, () => undefined);
  return true;
}

export function initErrorReporting(appVersion: string) {
  version = appVersion;
  window.addEventListener("error", event => {
    if (!event.message && !(event.error instanceof Error)) return; // resource load errors carry no message
    reportError(event.message || String(event.error), event.error instanceof Error ? event.error.stack ?? "" : `${event.filename}:${event.lineno}:${event.colno}`);
  });
  window.addEventListener("unhandledrejection", event => {
    const reason = event.reason as unknown;
    reportError(reason instanceof Error ? reason.message : `Unhandled rejection: ${String(reason)}`, reason instanceof Error ? reason.stack ?? "" : "");
  });
}
