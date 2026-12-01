// "What's new" card (once per version, on the title screen) and the #news patch-notes page.
import { changelog, latestVersion } from "../content/changelog";
import { star } from "./hud";
import { esc } from "./site";
import "./whatsnew.css";

const SEEN_KEY = "hn-whatsnew-seen";

/** Show the card if this version has not been announced on this device yet. Non-modal: never blocks play. */
export function maybeShowWhatsNew(version = latestVersion) {
  let seen: string | null = null;
  try { seen = localStorage.getItem(SEEN_KEY); } catch { /* private mode */ }
  if (seen === version || document.querySelector(".xp-whatsnew")) return false;
  const entry = changelog.find(e => e.version === version) ?? changelog[0]!;
  try { localStorage.setItem(SEEN_KEY, version); } catch { /* ignore */ }
  const card = document.createElement("aside");
  card.className = "xp-whatsnew"; card.setAttribute("role", "dialog"); card.setAttribute("aria-label", `What's new in v${entry.version}`);
  const highlights = entry.sections.flatMap(s => s.items).slice(0, 3);
  card.innerHTML = `<p class="eyebrow">WHAT'S NEW · v${esc(entry.version)}</p><h2>${esc(entry.title)}</h2><ul>${highlights.map(i => `<li>${esc(i)}</li>`).join("")}</ul>
    <div class="xp-row"><a class="outline xp-small" href="#news">PATCH NOTES</a><button class="primary xp-small" data-xp-close>GOT IT</button></div>`;
  card.querySelector("[data-xp-close]")!.addEventListener("click", () => card.remove());
  card.querySelector("a")!.addEventListener("click", () => card.remove());
  document.body.appendChild(card);
  return true;
}

export function newsPage() {
  const notes = changelog.map(entry => `<article class="xp-note" id="v${esc(entry.version)}"><header><h2>v${esc(entry.version)} <small>${esc(entry.title)}</small></h2><time datetime="${entry.date}">${esc(entry.date)}</time></header>
    ${entry.sections.map(s => `<h3>${esc(s.heading)}</h3><ul>${s.items.map(i => `<li>${esc(i)}</li>`).join("")}</ul>`).join("")}</article>`).join("");
  return `<section class="xp-head"><p class="eyebrow">THE TOWN CRIER</p><h1>News &amp; patch notes</h1></section>
    ${notes}`;
}

// ── #news / #admin overlay pages and the title-screen NEWS link (mounted once from main.ts) ──
const OVERLAY_PAGES = ["news", "admin"] as const;
type OverlayPage = typeof OVERLAY_PAGES[number];
let overlay: HTMLElement | null = null;

function decorateHome(root: HTMLElement) {
  const title = root.querySelector(".title-screen");
  if (!title) document.querySelector(".xp-whatsnew")?.remove(); // home-screen only: never sits over a duel
  if (title && !title.hasAttribute("data-xp-done")) {
    title.setAttribute("data-xp-done", "");
    const links = title.querySelector(".title-links");
    if (links && !links.querySelector("[data-xp-news]")) { links.insertAdjacentHTML("beforeend", `<button class="menu-link" data-xp-news>NEWS</button>`); links.querySelector("[data-xp-news]")!.addEventListener("click", () => { location.hash = "news"; }); }
    maybeShowWhatsNew();
  }
  const nav = root.querySelector(".masthead nav");
  if (nav && !nav.querySelector("[data-xp-news]")) (nav.querySelector("#music-toggle") ?? nav.querySelector("#sound-toggle"))?.insertAdjacentHTML("beforebegin", `<a class="nav-link nav-wide" href="#news" data-xp-news>NEWS</a>`);
}

function closeOverlay() { overlay?.remove(); overlay = null; document.body.classList.remove("xp-open"); }
async function openOverlay(page: OverlayPage) {
  document.querySelector(".xp-whatsnew")?.remove();
  if (!overlay) {
    overlay = document.createElement("div"); overlay.className = "xp-overlay"; overlay.setAttribute("role", "dialog"); overlay.setAttribute("aria-modal", "true");
    document.body.appendChild(overlay); document.body.classList.add("xp-open");
  }
  overlay.dataset.page = page;
  overlay.innerHTML = `<header class="masthead xp-masthead"><a class="brand" href="#" data-xp-back aria-label="Back to High Noon Showdown">${star(18)}<span class="brand-text"><b>HIGH NOON</b><em>SHOWDOWN</em></span></a><nav><a class="nav-link" href="#news"${page === "news" ? ' aria-current="page"' : ""}>NEWS</a><a class="nav-link" href="#" data-xp-back>BACK</a></nav></header><main class="xp-main"></main>`;
  const main = overlay.querySelector<HTMLElement>(".xp-main")!;
  overlay.querySelectorAll("[data-xp-back]").forEach(a => a.addEventListener("click", e => { e.preventDefault(); history.replaceState(null, "", location.pathname + location.search); closeOverlay(); }));
  if (page === "news") main.innerHTML = newsPage();
  else { const { renderAdmin } = await import("../admin/admin"); await renderAdmin(main); }
  overlay.querySelector<HTMLElement>(".xp-main h1")?.focus?.();
}

function route() {
  const target = location.hash.replace("#", "") as OverlayPage;
  if (OVERLAY_PAGES.includes(target)) void openOverlay(target); else closeOverlay();
}

export function mountSiteExtras(root: HTMLElement) {
  new MutationObserver(() => decorateHome(root)).observe(root, { childList: true });
  decorateHome(root);
  window.addEventListener("hashchange", route);
  window.addEventListener("keydown", e => { if (e.key === "Escape" && overlay) { history.replaceState(null, "", location.pathname + location.search); closeOverlay(); e.stopImmediatePropagation(); } }, true);
  route();
}
