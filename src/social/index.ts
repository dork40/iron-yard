// Social layer for High Noon Showdown: friends + presence + invites, party lobby, tournaments,
// duel spectating and public profile pages. Lives in its own overlay (#social-root) driven by the URL hash,
// so the main page renderer is untouched apart from one mount call.
import "./social.css";
import { cloud } from "../services/cloud";
import { rankBadge, rankFor } from "../services/rating";
import { esc } from "../ui/site";
import { fetchPublicProfile, listFriends, myName, onInvite, onPresence, presenceOf, requestFriend, respondFriend, searchPlayers, sendInvite, startPresence, type Friend, type Invite, type PresenceInfo, type PublicProfile } from "./net";
import { joinParty, party, renderParty } from "./party";
import { prefillEntrants, renderTournament } from "./tournament";
import { spectate, stopSpectating } from "./spectate";

export type SocialApi = {
  state: () => { page: string; mode: string; room?: string | null };
  joinDuel: (code: string) => void;
  hostDuel: () => Promise<string | null>;
};
type Route = { tab: "friends" | "party" | "tournament" | "watch" | "profile"; arg?: string };

let api: SocialApi;
let rootEl: HTMLElement;
let route: Route | null = null;
let friends: Friend[] = [];
let friendsState: "loading" | "ok" | "guest" | "offline" | "missing" | "error" = "loading";
let friendsNote = "";
let searchResults: { id: string; display_name: string; avatar_color: string }[] = [];

export function parseRoute(hash: string): Route | null {
  const h = decodeURIComponent(hash.replace(/^#\/?/, ""));
  if (h === "social" || h === "friends") return { tab: "friends" };
  if (h === "party") return { tab: "party" };
  if (h.startsWith("party/")) return { tab: "party", arg: h.slice(6) };
  if (h === "tournament" || h === "bracket") return { tab: "tournament" };
  if (h.startsWith("watch/")) return { tab: "watch", arg: h.slice(6) };
  if (h.startsWith("u/") && h.length > 2) return { tab: "profile", arg: h.slice(2) };
  return null;
}
const iyRoom = () => document.querySelector("#iy-net-roomcode")?.textContent?.trim() || undefined;
const initials = (name: string) => name.split(/\s+/).map(w => w[0] ?? "").join("").slice(0, 2).toUpperCase() || "?";
const avatar = (name: string, color: string, size = 36) => `<span class="sg-avatar" style="--c:${esc(color)};--s:${size}px">${esc(initials(name))}</span>`;
export const profileLink = (name: string) => `${location.origin}/games/#u/${encodeURIComponent(name)}`;

// ── toast ──────────────────────────────────────────────────────────────────────────────────────
function toast(html: string, actions: { label: string; run: () => void; primary?: boolean }[] = [], ms = 15000) {
  let dock = document.querySelector<HTMLElement>("#sg-toasts");
  if (!dock) { dock = document.createElement("div"); dock.id = "sg-toasts"; dock.className = "sg-toasts"; dock.setAttribute("aria-live", "polite"); document.body.append(dock); }
  const el = document.createElement("div");
  el.className = "sg-toast";
  el.innerHTML = `<div>${html}</div><div class="sg-toast-actions">${actions.map((a, i) => `<button class="${a.primary ? "primary" : "outline"} sm" data-i="${i}">${esc(a.label)}</button>`).join("")}<button class="sg-x" aria-label="Dismiss">✕</button></div>`;
  const close = () => el.remove();
  el.querySelectorAll<HTMLButtonElement>("[data-i]").forEach(b => b.addEventListener("click", () => { close(); actions[Number(b.dataset.i)]!.run(); }));
  el.querySelector(".sg-x")!.addEventListener("click", close);
  dock.append(el);
  window.setTimeout(close, ms);
}
function acceptInvite(invite: Invite) {
  if (invite.kind === "iy") { location.assign(`${location.pathname}?iy=${encodeURIComponent(invite.code)}`); return; }
  if (invite.kind === "party") { location.hash = `#party/${invite.code}`; return; }
  close(); api.joinDuel(invite.code);
}

// ── overlay shell ──────────────────────────────────────────────────────────────────────────────
function open(next: Route) {
  if (route?.tab === "watch" && next.tab !== "watch") stopSpectating();
  route = next;
  rootEl.hidden = false;
  document.body.classList.add("sg-open");
  draw();
}
function close() {
  stopSpectating();
  route = null;
  rootEl.hidden = true;
  document.body.classList.remove("sg-open");
  if (parseRoute(location.hash)) history.replaceState(null, "", location.pathname + location.search);
}
function draw() {
  if (!route) return;
  const tab = route.tab;
  const tabBtn = (t: Route["tab"], label: string) => `<button class="sg-tab" data-social-go="${t}"${tab === t ? ' aria-current="page"' : ""}>${label}</button>`;
  rootEl.innerHTML = `<div class="sg-shell"><header class="sg-head"><div class="sg-title"><span class="sg-star">★</span><b>THE SALOON</b><em>friends · parties · brackets</em></div>
    <nav class="sg-tabs" aria-label="Social">${tabBtn("friends", "FRIENDS")}${tabBtn("party", "PARTY")}${tabBtn("tournament", "TOURNAMENT")}</nav>
    <button class="sg-close" id="sg-close" aria-label="Close and return to the game">✕</button></header><div class="sg-body" id="sg-body"></div></div>`;
  rootEl.querySelector("#sg-close")!.addEventListener("click", close);
  const body = rootEl.querySelector<HTMLElement>("#sg-body")!;
  if (tab === "friends") drawFriends(body);
  else if (tab === "party") { if (route.arg && party.code() !== route.arg.toUpperCase()) { const code = route.arg; route = { tab: "party" }; history.replaceState(null, "", "#party"); joinParty(code); } renderParty(body); }
  else if (tab === "tournament") renderTournament(body);
  else if (tab === "watch") void spectate(route.arg ?? "", body);
  else if (tab === "profile") void drawProfile(body, route.arg ?? "");
}

// ── friends ────────────────────────────────────────────────────────────────────────────────────
async function refreshFriends() {
  const result = await listFriends();
  if (result.ok) { friends = result.data; friendsState = "ok"; } else { friends = []; friendsState = result.reason; friendsNote = result.message ?? ""; }
  if (route?.tab === "friends") draw();
}
function statusOf(p: PresenceInfo | undefined) {
  if (!p) return { cls: "off", text: "Out on the trail" };
  if (p.room && p.page === "game") return { cls: "duel", text: `In an online duel · ${p.mode.replaceAll("-", " ")}` };
  if (p.iy || p.mode === "arena-skirmish" && p.page === "game") return { cls: "game", text: "In Iron Yard" };
  if (p.page === "game") return { cls: "game", text: `Playing ${p.mode.replaceAll("-", " ")}` };
  return { cls: "on", text: p.page === "multiplayer" ? "In the online lobby" : "In town" };
}
function drawFriends(body: HTMLElement) {
  const me = cloud.user();
  if (!cloud.configured()) { body.innerHTML = `<section class="sg-panel"><h2>THE TELEGRAPH IS DOWN</h2><p class="sg-muted">Friends need the online service, which isn't configured on this build. Parties and brackets still work below.</p></section>`; return; }
  if (!me) {
    body.innerHTML = `<section class="sg-panel sg-guest"><p class="eyebrow">FRIENDS</p><h2>SIGN THE REGISTER FIRST</h2><p class="sg-muted">Guests ride alone. Sign in with a magic link to add friends, see who's online, send duel invites and get a public profile page. You can still host a party or run a bracket without an account.</p><div class="sg-actions"><button class="primary" id="sg-signin">SIGN IN</button><button class="outline" data-social-go="party">START A PARTY</button><button class="outline" data-social-go="tournament">RUN A BRACKET</button></div></section>`;
    body.querySelector("#sg-signin")!.addEventListener("click", () => { close(); location.hash = "#profile"; });
    return;
  }
  if (friendsState === "loading") { body.innerHTML = `<section class="sg-panel"><p class="sg-muted">Checking the register…</p></section>`; void refreshFriends(); return; }
  const accepted = friends.filter(f => f.status === "accepted").sort((a, b) => Number(Boolean(presenceOf(b.other_id))) - Number(Boolean(presenceOf(a.other_id))) || a.display_name.localeCompare(b.display_name));
  const incoming = friends.filter(f => f.status === "pending" && f.incoming);
  const outgoing = friends.filter(f => f.status === "pending" && !f.incoming);
  const myIy = iyRoom();
  const partyCode = party.code();
  const row = (f: Friend) => {
    const p = presenceOf(f.other_id); const st = statusOf(p);
    return `<li class="sg-friend" data-status="${st.cls}">${avatar(f.display_name, f.avatar_color)}<div class="sg-friend-id"><a href="#u/${encodeURIComponent(f.display_name)}">${esc(f.display_name)}</a><span class="sg-status"><i></i>${esc(st.text)}</span></div><div class="sg-friend-actions">
      ${p ? `<button class="outline sm" data-invite="duel" data-to="${f.other_id}">DUEL</button>` : ""}
      ${p && myIy ? `<button class="outline sm" data-invite="iy" data-to="${f.other_id}" data-code="${esc(myIy)}">IRON YARD</button>` : ""}
      ${p && partyCode ? `<button class="outline sm" data-invite="party" data-to="${f.other_id}" data-code="${esc(partyCode)}">PARTY</button>` : ""}
      ${p?.room && p.page === "game" ? `<button class="primary sm" data-watch="${esc(p.room)}">WATCH</button>` : ""}
      ${p?.iy ? `<button class="outline sm" data-join-iy="${esc(p.iy)}">JOIN IY</button>` : ""}
    </div></li>`;
  };
  const missingNote = friendsState === "missing" ? `<p class="sg-note warn">Friend lists switch on once the social database migration is applied. Search and profiles still work.</p>` : friendsState === "error" ? `<p class="sg-note warn">${esc(friendsNote || "Couldn't load friends.")}</p>` : "";
  body.innerHTML = `<div class="sg-friends-grid"><section class="sg-panel"><div class="sg-row-between"><div><p class="eyebrow">YOUR POSSE · ${accepted.filter(f => presenceOf(f.other_id)).length} ONLINE</p><h2>FRIENDS</h2></div><button class="sg-link" id="sg-refresh">REFRESH</button></div>${missingNote}
      ${incoming.length ? `<p class="eyebrow">KNOCKING AT THE DOOR</p><ul class="sg-list">${incoming.map(f => `<li class="sg-friend">${avatar(f.display_name, f.avatar_color)}<div class="sg-friend-id"><b>${esc(f.display_name)}</b><span class="sg-status">wants to ride with you</span></div><div class="sg-friend-actions"><button class="primary sm" data-accept="${f.friendship_id}">ACCEPT</button><button class="outline sm" data-decline="${f.friendship_id}">DECLINE</button></div></li>`).join("")}</ul>` : ""}
      ${accepted.length ? `<ul class="sg-list">${accepted.map(row).join("")}</ul>` : `<p class="sg-empty">No friends on the register yet. Search for a name to send a request.</p>`}
      ${outgoing.length ? `<p class="eyebrow">REQUESTS SENT</p><ul class="sg-list compact">${outgoing.map(f => `<li class="sg-friend">${avatar(f.display_name, f.avatar_color, 28)}<div class="sg-friend-id"><b>${esc(f.display_name)}</b><span class="sg-status">pending</span></div><div class="sg-friend-actions"><button class="sg-link" data-decline="${f.friendship_id}">CANCEL</button></div></li>`).join("")}</ul>` : ""}
    </section><aside class="sg-panel"><p class="eyebrow">ADD A FRIEND</p><div class="sg-form-row"><label>DISPLAY NAME<input id="sg-search" maxlength="24" placeholder="Calamity Kate" autocomplete="off"></label><button class="outline" id="sg-search-go">SEARCH</button></div>
      <ul class="sg-list compact" id="sg-search-results">${searchResults.map(r => `<li class="sg-friend">${avatar(r.display_name, r.avatar_color, 28)}<div class="sg-friend-id"><a href="#u/${encodeURIComponent(r.display_name)}">${esc(r.display_name)}</a></div><div class="sg-friend-actions"><button class="primary sm" data-request="${r.id}">ADD</button></div></li>`).join("")}</ul>
      <p class="sg-note" id="sg-friend-note" aria-live="polite"></p>
      <p class="eyebrow">YOUR WANTED POSTER</p><div class="sg-share"><code>${esc(profileLink(myName()))}</code><button class="outline sm" data-copy="${esc(profileLink(myName()))}">COPY</button></div><a class="sg-link" href="#u/${encodeURIComponent(myName())}">VIEW MY PROFILE</a></aside></div>`;
  const noteEl = body.querySelector<HTMLElement>("#sg-friend-note")!;
  body.querySelector("#sg-refresh")!.addEventListener("click", () => { friendsState = "loading"; draw(); });
  const search = async () => {
    const q = body.querySelector<HTMLInputElement>("#sg-search")!.value.trim();
    if (q.length < 2) { noteEl.textContent = "Type at least two letters."; return; }
    noteEl.textContent = "Searching…";
    const r = await searchPlayers(q);
    if (!r.ok) { noteEl.textContent = r.reason === "missing" ? "Player search needs the profiles table." : "Search failed. Try again."; return; }
    searchResults = r.data; draw();
    const n = rootEl.querySelector<HTMLElement>("#sg-friend-note"); if (n) n.textContent = r.data.length ? "" : `Nobody named "${q}" in town.`;
    const input = rootEl.querySelector<HTMLInputElement>("#sg-search"); if (input) input.value = q;
  };
  body.querySelector("#sg-search-go")!.addEventListener("click", () => void search());
  body.querySelector("#sg-search")!.addEventListener("keydown", e => { if ((e as KeyboardEvent).key === "Enter") void search(); });
  body.querySelectorAll<HTMLButtonElement>("[data-request]").forEach(b => b.addEventListener("click", async () => { b.disabled = true; const r = await requestFriend(b.dataset.request!); noteEl.textContent = r.ok ? "Request sent." : r.reason === "missing" ? "Friend requests switch on once the social migration is applied." : r.message ?? "Couldn't send."; if (r.ok) void refreshFriends(); }));
  body.querySelectorAll<HTMLButtonElement>("[data-accept],[data-decline]").forEach(b => b.addEventListener("click", async () => { b.disabled = true; await respondFriend(Number(b.dataset.accept ?? b.dataset.decline), Boolean(b.dataset.accept)); void refreshFriends(); }));
  body.querySelectorAll<HTMLButtonElement>("[data-watch]").forEach(b => b.addEventListener("click", () => { location.hash = `#watch/${b.dataset.watch}`; }));
  body.querySelectorAll<HTMLButtonElement>("[data-join-iy]").forEach(b => b.addEventListener("click", () => acceptInvite({ kind: "iy", code: b.dataset.joinIy!, from: "", fromName: "" })));
  body.querySelectorAll<HTMLButtonElement>("[data-invite]").forEach(b => b.addEventListener("click", async () => {
    const kind = b.dataset.invite as Invite["kind"];
    b.disabled = true; b.textContent = "SENDING…";
    let code = b.dataset.code ?? null;
    if (kind === "duel") { code = await api.hostDuel(); if (!code) { b.textContent = "NO ROOM"; return; } }
    const ok = await sendInvite(b.dataset.to!, { kind, code: code!, mode: api.state().mode });
    b.textContent = ok ? "SENT" : "FAILED";
    if (kind === "duel" && ok) { close(); toast(`<b>Room ${esc(code!)}</b> is open. Your friend has the invite.`, [], 6000); }
  }));
}

// ── public profile ─────────────────────────────────────────────────────────────────────────────
const bestLabels: Record<string, [string, (v: number) => string]> = {
  "quick-draw": ["Quick Draw", v => `${v} ms`], ghost: ["Ghost", v => `${v} ms`], "word-duel": ["Word Duel", v => `${v} ms`], "trail-trace": ["Trail Trace", v => `${v}%`],
  "bottle-shot": ["Bottle Shot", v => `${v} pts`], "rps-streak": ["RPS Streak", v => `${v}`], "series-wins": ["Series Wins", v => `${v}`], "aim-trainer": ["Aim Trainer", v => `${v}`],
};
async function drawProfile(body: HTMLElement, name: string) {
  body.innerHTML = `<section class="sg-panel sg-poster loading"><p class="sg-muted">Pinning up the poster for ${esc(name)}…</p></section>`;
  const result = await fetchPublicProfile(name);
  if (route?.tab !== "profile" || route.arg !== name) return;
  if (!result.ok || !result.data) {
    body.innerHTML = `<section class="sg-panel sg-poster"><p class="eyebrow">PUBLIC PROFILE</p><h2>${result.ok ? "NO SUCH DRIFTER" : "THE TELEGRAPH IS DOWN"}</h2><p class="sg-muted">${result.ok ? `Nobody in town goes by “${esc(name)}”.` : "Profiles can't be loaded right now. Try again in a moment."}</p><button class="outline" data-social-go="friends">BACK</button></section>`;
    return;
  }
  renderPoster(body, result.data);
}
export function renderPoster(body: HTMLElement, p: PublicProfile) {
  const rank = rankFor(p.rating);
  const link = profileLink(p.display_name);
  const winRate = p.wins + p.losses ? Math.round(p.wins / (p.wins + p.losses) * 100) : null;
  const bests = Object.entries(p.bests ?? {}).filter(([k]) => bestLabels[k]);
  body.innerHTML = `<article class="sg-panel sg-poster" style="--c:${esc(p.avatar_color)}"><p class="sg-wanted">WANTED</p><p class="eyebrow">PUBLIC PROFILE${p.joined ? ` · RIDING SINCE ${new Date(p.joined).toLocaleDateString(undefined, { month: "short", year: "numeric" }).toUpperCase()}` : ""}</p>
    <div class="sg-poster-head">${avatar(p.display_name, p.avatar_color, 92)}<div><h1>${esc(p.display_name)}</h1><p class="sg-rank">${rankBadge(p.rating, 40)}<span><b style="color:${rank.color}">${rank.name.toUpperCase()}</b> · ${p.rating} rating · peak ${p.peak}</span></p></div></div>
    <dl class="sg-stats"><div><dt>DUELS WON</dt><dd>${p.wins}</dd></div><div><dt>DUELS LOST</dt><dd>${p.losses}</dd></div><div><dt>WIN RATE</dt><dd>${winRate === null ? "—" : `${winRate}%`}</dd></div><div><dt>BEST DRAW</dt><dd>${p.best_reaction_ms ? `${p.best_reaction_ms} ms` : "—"}</dd></div><div><dt>BEST STREAK</dt><dd>${p.best_win_streak}</dd></div><div><dt>IRON YARD</dt><dd>${p.ranked_wins}–${p.ranked_losses}</dd></div>${p.tournament_wins ? `<div><dt>BRACKETS WON</dt><dd>${p.tournament_wins}</dd></div>` : ""}</dl>
    <p class="eyebrow">BEST MARKS</p>${bests.length ? `<ul class="sg-bests">${bests.map(([k, v]) => `<li><span>${bestLabels[k]![0]}</span><b>${bestLabels[k]![1](Number(v))}</b></li>`).join("")}</ul>` : `<p class="sg-empty">No leaderboard marks yet.</p>`}
    <div class="sg-share"><code>${esc(link)}</code><button class="primary sm" data-copy="${esc(link)}">COPY LINK</button></div></article>`;
}

// ── nav entries (injected after each main render so main.ts render code stays untouched) ───────
function injectNav(app: HTMLElement) {
  const nav = app.querySelector(".masthead nav");
  if (nav && !nav.querySelector("[data-social-nav]")) {
    const b = document.createElement("button"); b.className = "nav-link"; b.dataset.socialNav = ""; b.textContent = "SOCIAL";
    b.addEventListener("click", () => { location.hash = "#social"; });
    nav.insertBefore(b, nav.querySelector("#music-toggle") ?? nav.querySelector("#sound-toggle"));
  }
  const menu = app.querySelector(".title-menu");
  const anchor = menu?.querySelector('[data-page="leaderboard"]');
  if (menu && anchor && !menu.querySelector("[data-social-nav]")) {
    const b = document.createElement("button"); b.className = "menu-link"; b.dataset.socialNav = ""; b.textContent = "FRIENDS · PARTY · BRACKETS";
    b.addEventListener("click", () => { location.hash = "#social"; });
    anchor.parentElement!.insertBefore(b, anchor);
  }
}

export function mountSocial(options: SocialApi) {
  api = options;
  rootEl = document.createElement("div");
  rootEl.id = "social-root"; rootEl.className = "sg-root"; rootEl.hidden = true;
  rootEl.setAttribute("role", "dialog"); rootEl.setAttribute("aria-label", "Social");
  document.body.append(rootEl);
  const app = document.querySelector<HTMLElement>("#app");
  if (app) { injectNav(app); new MutationObserver(() => injectNav(app)).observe(app, { childList: true, subtree: true }); }
  rootEl.addEventListener("click", event => {
    const go = (event.target as HTMLElement).closest<HTMLElement>("[data-social-go]");
    if (go) { location.hash = `#${go.dataset.socialGo === "friends" ? "social" : go.dataset.socialGo}`; return; }
    const copy = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-copy]");
    if (copy) void navigator.clipboard?.writeText(copy.dataset.copy!).then(() => { copy.textContent = "COPIED"; }, () => { copy.textContent = "COPY FAILED"; });
  });
  document.addEventListener("keydown", event => {
    if (route && event.key === "Escape" && !(document.activeElement instanceof HTMLInputElement)) { event.stopImmediatePropagation(); event.preventDefault(); close(); }
    else if (route) event.stopImmediatePropagation(); // keep the game's hotkeys quiet behind the overlay
  }, true);
  const sync = () => { const r = parseRoute(location.hash); if (r) open(r); else if (route) close(); };
  window.addEventListener("hashchange", sync);
  window.addEventListener("hn:party-bracket", event => { prefillEntrants((event as CustomEvent<string[]>).detail); location.hash = "#tournament"; if (route?.tab === "tournament") draw(); });
  cloud.onChange(() => { friendsState = "loading"; if (route?.tab === "friends") draw(); });
  onPresence(() => { if (route?.tab === "friends" && friendsState === "ok") draw(); });
  onInvite(invite => {
    const what = invite.kind === "iy" ? `an Iron Yard match (room ${esc(invite.code)})` : invite.kind === "party" ? `party ${esc(invite.code)}` : `a duel${invite.mode ? ` · ${esc(invite.mode.replaceAll("-", " "))}` : ""}`;
    toast(`<p class="eyebrow">INVITE</p><b>${esc(invite.fromName)}</b> calls you out to ${what}.`, [{ label: "JOIN", primary: true, run: () => acceptInvite(invite) }]);
  });
  startPresence(() => { const s = api.state(); return { page: s.page, mode: s.mode, room: s.room ?? undefined, iy: iyRoom() }; });
  sync();
  if (import.meta.env.DEV) (window as unknown as { __social: unknown }).__social = { open: (h: string) => { location.hash = h; }, renderPoster, party };
}
