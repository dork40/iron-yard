// Views for the site-wide screens: account/profile, leaderboards, daily challenge, admin stats.
import type { BoardMode, BoardRow, CloudProfile, RatingRow } from "../services/cloud";
import { rankBadge, rankFor, ranks } from "../services/rating";
import { dailyName, formatDailyValue, type DailyMode, type DailyRecord } from "../services/daily";
import type { InstallState } from "../services/pwa";

export const esc = (value: string) => value.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[character]!);

export const boardModes: { id: BoardMode | "daily"; label: string; unit: "ms" | "pct" | "pts" | "count" | "rating" }[] = [
  { id: "daily", label: "Daily", unit: "pts" },
  { id: "quick-draw", label: "Quick Draw", unit: "ms" },
  { id: "ghost", label: "Ghost", unit: "ms" },
  { id: "word-duel", label: "Word Duel", unit: "ms" },
  { id: "trail-trace", label: "Trail Trace", unit: "pct" },
  { id: "bottle-shot", label: "Bottle Shot", unit: "pts" },
  { id: "rps-streak", label: "RPS Streak", unit: "count" },
  { id: "series-wins", label: "Series Wins", unit: "count" },
  { id: "ironyard-rating", label: "Iron Yard", unit: "rating" },
  { id: "aim-trainer", label: "Aim Trainer", unit: "pts" },
];
export function formatBoardValue(mode: BoardMode | "daily", value: number, dailyMode?: DailyMode) {
  if (mode === "daily") return dailyMode ? formatDailyValue(dailyMode, value).toUpperCase() : String(value);
  const unit = boardModes.find(item => item.id === mode)?.unit;
  return unit === "ms" ? `${value} MS` : unit === "pct" ? `${value}%` : String(value);
}

export const avatarColors = ["#e0662e", "#c9a25a", "#b8412f", "#7fb86a", "#6f9fd6", "#a77d6b", "#ecdfc8"];
export function avatar(name: string, color: string, size = 64) {
  const letters = name.split(/\s+/).map(part => part[0] ?? "").join("").slice(0, 2).toUpperCase() || "?";
  return `<span class="hn-avatar" style="--av:${color};width:${size}px;height:${size}px;font-size:${Math.round(size * .38)}px">${esc(letters)}</span>`;
}

export type AccountState = { configured: boolean; signedIn: boolean; email?: string; cloud: CloudProfile | null; tablesMissing: boolean; googleAvailable: boolean; notice: string; busy: boolean };
export function accountPanel(account: AccountState, displayName: string, color: string) {
  if (!account.configured) return `<section class="hn-panel account-panel"><p class="eyebrow">ACCOUNT</p><h2>Riding as a guest</h2><p class="muted">Online accounts are not configured on this build. Your record stays on this device.</p></section>`;
  if (account.signedIn) {
    const since = account.cloud?.created_at ? new Date(account.cloud.created_at).toLocaleDateString(undefined, { year: "numeric", month: "short" }) : "";
    return `<section class="hn-panel account-panel" data-signed-in="true"><p class="eyebrow">ACCOUNT · CLOUD SAVE ON</p><div class="account-id">${avatar(displayName, color, 56)}<div><h2>${esc(displayName)}</h2><p class="muted">${esc(account.email ?? "")}${since ? ` · riding since ${since}` : ""}</p></div></div>
      <div class="swatches" role="group" aria-label="Avatar color">${avatarColors.map(swatch => `<button class="swatch" data-avatar-color="${swatch}" style="--sw:${swatch}" aria-pressed="${swatch === color}" aria-label="Avatar color ${swatch}"></button>`).join("")}</div>
      ${account.tablesMissing ? `<p class="notice">Cloud tables are not set up yet; your progress is saved locally until they are.</p>` : `<p class="muted">Stats, skins, rank and settings sync across your devices.</p>`}
      <button id="sign-out" class="outline" ${account.busy ? "disabled" : ""}>SIGN OUT</button>${account.notice ? `<p class="notice" role="status">${esc(account.notice)}</p>` : ""}</section>`;
  }
  return `<section class="hn-panel account-panel" data-signed-in="false"><p class="eyebrow">ACCOUNT · OPTIONAL</p><h2>Put your name on the wanted poster</h2><p class="muted">Sign in to save your record to the cloud, climb the leaderboards and keep your Iron Yard rank on every device. Your guest record comes with you.</p>
    <form id="magic-form" class="magic-form"><label for="magic-email">EMAIL</label><div class="word-row"><input id="magic-email" type="email" required autocomplete="email" placeholder="you@frontier.town" ${account.busy ? "disabled" : ""} /><button class="primary" ${account.busy ? "disabled" : ""}>SEND MAGIC LINK</button></div></form>
    ${account.googleAvailable ? `<button id="google-sign-in" class="outline google" ${account.busy ? "disabled" : ""}><svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true"><path fill="#ecdfc8" d="M44.5 20H24v8.5h11.8C34.7 33.9 30.1 37 24 37c-7.2 0-13-5.8-13-13s5.8-13 13-13c3.1 0 5.9 1.1 8.1 2.9l6.4-6.4C34.6 4.1 29.6 2 24 2 11.8 2 2 11.8 2 24s9.8 22 22 22c11 0 21-8 21-22 0-1.3-.2-2.7-.5-4z"/></svg>CONTINUE WITH GOOGLE</button>` : ""}
    <p class="muted small">Or keep playing as a guest. Nothing is required to play.</p>${account.notice ? `<p class="notice" role="status">${esc(account.notice)}</p>` : ""}</section>`;
}

export function rankPanel(rating: RatingRow) {
  const rank = rankFor(rating.rating);
  const next = ranks.find(item => item.min > rating.rating);
  return `<section class="hn-panel rank-panel" style="--rank:${rank.color}"><p class="eyebrow">IRON YARD RANKED</p><div class="rank-row">${rankBadge(rating.rating, 72)}<div><h2 class="rank-name">${rank.name.toUpperCase()}</h2><p class="rank-rating"><b>${rating.rating}</b> RATING · PEAK ${rating.peak}</p><p class="muted small">${rating.games} ranked · ${rating.wins}W ${rating.losses}L${next ? ` · ${next.min - rating.rating} to ${next.name}` : " · top of the territory"}</p></div></div><div class="rank-ladder">${ranks.map(item => `<span class="${item.name === rank.name ? "on" : ""}" style="--c:${item.color}">${item.name}</span>`).join("")}</div></section>`;
}

export type BoardState = { mode: BoardMode | "daily"; period: "all" | "week" | "daily"; rows: BoardRow[]; status: "loading" | "ok" | "offline" | "missing"; signedIn: boolean; dailyMode: DailyMode };
export function leaderboardBody(state: BoardState) {
  const modeTabs = boardModes.map(item => `<button class="lb-tab" data-board-mode="${item.id}" aria-pressed="${state.mode === item.id}">${item.label}</button>`).join("");
  const periods = state.mode === "daily" ? `<span class="lb-period-label">TODAY · ${dailyName[state.dailyMode].toUpperCase()}</span>` : `<button class="seg" data-board-period="week" aria-pressed="${state.period === "week"}"${state.period === "week" ? " data-selected=\"true\"" : ""}>THIS WEEK</button><button class="seg" data-board-period="all" aria-pressed="${state.period === "all"}"${state.period === "all" ? " data-selected=\"true\"" : ""}>ALL-TIME</button>`;
  const me = state.rows.find(row => row.is_me);
  const top = state.rows.filter(row => row.rank <= 50);
  const empty = state.status === "loading" ? "Counting the bounty…" : state.status === "offline" ? "The telegraph line is down. Leaderboards return when you are back online." : state.status === "missing" ? "The leaderboard hall is still being built. Records you set now are kept on this device." : "No names on this board yet. Be the first gunslinger posted here.";
  const row = (item: BoardRow) => `<tr class="${item.is_me ? "me" : ""}${item.rank <= 3 ? ` podium p${item.rank}` : ""}"><td class="lb-rank">${item.rank <= 3 ? ["", "I", "II", "III"][item.rank] : item.rank}</td><td>${esc(item.display_name)}${item.is_me ? " <i>YOU</i>" : ""}</td><td class="lb-value">${state.mode === "ironyard-rating" ? `${rankBadge(item.value, 22)} ` : ""}${formatBoardValue(state.mode, item.value, state.dailyMode)}</td></tr>`;
  return `<section class="page-header"><p class="eyebrow">WANTED · FASTEST GUNS IN THE TERRITORY</p><h1>Leaderboards</h1><p>Top 50 per mode. Reaction times count wins only; the server rejects anything faster than a human hand.</p></section>
  <section class="hn-panel leaderboard"><nav class="lb-tabs" aria-label="Leaderboard mode">${modeTabs}</nav><div class="lb-head"><div class="seg-group" role="group" aria-label="Period">${periods}</div>${me ? `<span class="lb-me">YOUR RANK <b>#${me.rank}</b></span>` : state.signedIn ? "" : `<button class="outline small-btn" data-page="profile">SIGN IN TO RANK</button>`}</div>
  ${top.length ? `<table class="lb-table"><thead><tr><th>#</th><th>GUNSLINGER</th><th>MARK</th></tr></thead><tbody>${top.map(row).join("")}${me && me.rank > 50 ? `<tr class="lb-gap"><td colspan="3">· · ·</td></tr>${row(me)}` : ""}</tbody></table>` : `<div class="lb-empty" data-status="${state.status}"><div class="lb-empty-poster"><span>WANTED</span><b>?</b><span>NO OUTLAWS YET</span></div><p>${empty}</p></div>`}</section>`;
}

export function dailyBody(options: { number: number; mode: DailyMode; record: DailyRecord | null; signedIn: boolean; notice: string; shareText?: string; countdown: string }) {
  const { record } = options;
  return `<section class="daily-hero"><div class="daily-ticket"><p class="eyebrow">HIGH NOON DAILY</p><div class="daily-num">#${options.number}</div><h1>${dailyName[options.mode]}</h1><p>One trail, one fence, one bell, the same for every gunslinger today. Your first attempt is the one that counts.</p>
    ${record ? `<div class="daily-result"><span>TODAY'S MARK</span><b>${formatDailyValue(record.mode, record.value).toUpperCase()}</b></div><pre class="share-preview" id="daily-share-text">${esc(options.shareText ?? "")}</pre><div class="duel-actions"><button id="daily-share" class="primary big" data-autofocus>SHARE RESULT</button><button class="outline" data-page="leaderboard" data-board-jump="daily">DAILY BOARD</button></div><p class="muted small">Next challenge in ${options.countdown}. Practice runs do not count.</p><button id="daily-practice" class="outline">PRACTICE TODAY'S PATTERN</button>`
      : `<button id="daily-play" class="primary big" data-autofocus>RIDE OUT · ${dailyName[options.mode].toUpperCase()}</button><p class="muted small">${options.signedIn ? "Your result posts to today's board." : "Playing as a guest: your result is shareable, but only signed-in riders post to the board."}</p>`}
    ${options.notice ? `<p class="notice" role="status">${esc(options.notice)}</p>` : ""}</div>
    <div class="daily-rotation"><p class="eyebrow">THE ROTATION</p>${(["original-quick-draw", "bottle-shot", "trail-trace"] as DailyMode[]).map(item => `<div class="${item === options.mode ? "on" : ""}"><b>${dailyName[item]}</b><span>${item === "original-quick-draw" ? "Same bell timing for all" : item === "bottle-shot" ? "Same bottle pattern for all" : "Same trail for all"}</span></div>`).join("")}</div></section>`;
}

export function installCta(state: InstallState, iosHint: boolean) {
  if (state === "installed" || state === "unavailable") return "";
  return `<button id="install-app" class="menu-link install-link" data-install="${state}">INSTALL APP</button>${iosHint ? `<p class="ios-hint" role="status">On iPhone or iPad: tap <b>Share</b> <svg width="12" height="14" viewBox="0 0 12 14" aria-hidden="true"><path d="M6 1v8M3 4l3-3 3 3M1 7v6h10V7" fill="none" stroke="currentColor" stroke-width="1.4"/></svg> then <b>Add to Home Screen</b>.</p>` : ""}`;
}

export function statsBody(result: { ok: true; data: Record<string, unknown> } | { ok: false; reason: string } | null) {
  if (!result) return `<section class="page-header"><p class="eyebrow">TOWN LEDGER</p><h1>Site stats</h1><p>Loading…</p></section>`;
  if (!result.ok) return `<section class="page-header"><p class="eyebrow">TOWN LEDGER</p><h1>Site stats</h1><p>${esc(result.reason)}</p></section>`;
  const table = (title: string, rows: unknown, key: string, valueKey: string) => {
    const list = (rows as Record<string, unknown>[] | null) ?? [];
    const max = Math.max(1, ...list.map(item => Number(item[valueKey]) || 0));
    return `<section class="hn-panel stats-table"><h2>${title}</h2>${list.length ? list.map(item => `<div class="bar-row"><span>${esc(String(item[key] || "(direct)"))}</span><i style="--w:${(Number(item[valueKey]) / max * 100).toFixed(1)}%"></i><b>${item[valueKey]}</b></div>`).join("") : `<p class="muted">Nothing yet.</p>`}</section>`;
  };
  const data = result.data;
  return `<section class="page-header"><p class="eyebrow">TOWN LEDGER · LAST 30 DAYS · NO COOKIES</p><h1>Site stats</h1><p>${data.players} accounts · ${data.ranked} ranked riders</p></section><div class="stats-grid">${table("Visits by day", data.days, "day", "views")}${table("Pages", data.paths, "path", "views")}${table("Referrers", data.referrers, "referrer_host", "views")}${table("Devices", data.devices, "device_class", "views")}${table("Game starts", data.games, "mode", "starts")}</div>`;
}
