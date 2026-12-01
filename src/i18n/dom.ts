// Translates exact English UI strings already rendered by main.ts/site.ts (text nodes + a few attributes).
// Strings built with t() are translated at render time; this pass covers the rest without touching every template.
import { currentLang, lookup } from "./index";

const ATTRS = ["aria-label", "placeholder", "title"];
// Never translate the words a player has to type or the iconic signal.
const SKIP = new Set(["SHOOT", "DRAW", "POW", "DRAW!"]);
const original = new WeakMap<Node, string>();

function segment(text: string): string | undefined {
  if (SKIP.has(text)) return undefined;
  const hit = lookup(text); if (hit) return hit;
  let m = /^(ROUND|BEST|TARGET|DAILY) (.+)$/.exec(text);
  if (m) { const w = lookup(m[1]!); if (w) return `${w} ${m[2]}`; }
  m = /^PLAY (.+)$/.exec(text);
  if (m) { const mode = lookup(m[1]!) ?? m[1]!; const tpl = lookup("PLAY {mode}"); if (tpl) return tpl.replace("{mode}", mode); }
  return undefined;
}
export function translateText(raw: string): string | undefined {
  const text = raw.trim(); if (!text || !/[A-Za-z]/.test(text)) return undefined;
  let out = segment(text);
  if (out === undefined && text.includes(" · ")) {
    const parts = text.split(" · "); const mapped = parts.map(p => segment(p) ?? p);
    if (mapped.some((p, i) => p !== parts[i])) out = mapped.join(" · ");
  }
  if (out === undefined || out === text) return undefined;
  return raw.replace(text, out);
}
function skipNode(el: Element | null) { return !el || el.closest("script,style,textarea,input,[data-no-i18n],.word-choice,#iy") !== null || (el.closest(".signal") !== null && el.closest(".stage")?.getAttribute("data-phase") === "word"); }
export function translateTree(root: Node) {
  if (currentLang() === "en") return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (skipNode(node.parentElement)) continue;
    const next = translateText(node.nodeValue ?? "");
    if (next !== undefined) { original.set(node, node.nodeValue ?? ""); node.nodeValue = next; }
  }
  const elements = root instanceof Element ? [root, ...root.querySelectorAll("[aria-label],[placeholder],[title]")] : [];
  for (const el of elements) {
    if (el.closest("#iy")) continue;
    for (const a of ATTRS) { const v = el.getAttribute(a); if (!v) continue; const next = translateText(v); if (next !== undefined) el.setAttribute(a, next); }
  }
}
/** Watches a container and translates whatever gets rendered into it. */
export function watchTranslations(target: HTMLElement) {
  let queued = false;
  const run = () => { queued = false; observer.disconnect(); translateTree(target); observer.observe(target, opts); };
  const opts: MutationObserverInit = { childList: true, subtree: true, characterData: true };
  const observer = new MutationObserver(() => { if (!queued) { queued = true; queueMicrotask(run); } });
  observer.observe(target, opts); run();
  return run;
}
