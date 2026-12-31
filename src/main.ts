import { musicOn, setAudio, toggleMusic } from "./audio/mixer";
import "./style.css";
import { mountSocial } from "./social";
import { aiBottleScore, aiRpsChoice, bottleMissPenalty, bottleRoundMs, bottleScore, bottleTargetMs, bottlesPerWave, createBottleSchedule, createRoundTiming, falseStart, ghostStarterTargetMs, randomBetween, randomDuelWord, resolveRps, resolveShot, rpsDecisionMs, settings } from "./game/rules";
import { isMuted, loadMuted, playSound, toggleMuted } from "./game/audio";
import { aiTrailScore, createTrail, isValidTrailScore, scoreTrail, type TrailPoint } from "./game/trail";
import { adminStats, cloud, fetchBoard, initCloud, readLocalRating, recordRanked, saveCloudProfile, schedulePush, sendMagicLink, signInWithGoogle, signOut, submitDaily, submitScore, trackGameStart, trackVisit, type BoardMode, type BoardRow } from "./services/cloud";
import { boardModeFor, dailyMode, dailyNumber, dailySeed, mulberry32, saveDailyRecord, seededBetween, shareOrCopy, shareText, todaysRecord, type DailyMode, type DailyRecord } from "./services/daily";
import { botRatingFor, nextRating, rankBadge, rankFor } from "./services/rating";
import { installState, isIos, onInstallChange, promptInstall, registerServiceWorker } from "./services/pwa";
import * as clips from "./services/clips";
import { accountPanel, avatarColors, dailyBody, esc, installCta, leaderboardBody, rankPanel, statsBody, type BoardState } from "./ui/site";
// Iron Yard (three.js + the FPS) is loaded on demand so the title screen stays small.
type ArenaModule = typeof import("./game/arena");
let arenaModule: ArenaModule | undefined;
let arenaLoading: Promise<void> | undefined;
function musicButton() { const on = musicOn(); return `<button id="music-toggle" class="nav-link sound music-toggle${on ? "" : " off"}" aria-label="${t(on ? "Turn music off" : "Turn music on")}" aria-pressed="${!on}" title="${t(on ? "Music on" : "Music off")}"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M9 18V5l11-2v13" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="6" cy="18" r="3" fill="currentColor"/><circle cx="17" cy="16" r="3" fill="currentColor"/>${on ? "" : '<path d="M3 3l18 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'}</svg></button>`; }
function loadArena() {
  arenaLoading ??= import("./game/arena").then(module => { arenaModule = module; if (page === "game" && mode === "arena-skirmish") render(); }).catch(() => { arenaLoading = undefined; });
  return arenaLoading;
}
import { multiplayer } from "./services/multiplayer";
import { authority } from "./services/authority";
import { westernScene } from "./ui/scene";
import { glyph, hint, logo, modeIcon, rpsIcons, soundIcon, star } from "./ui/hud";
import { flash, gunshotJuice, popText, sfx, shake, shatter } from "./ui/fx";
import { bestScore, bindParallax, bottleArt, bottleColor, glassBurst, holeAt, holesHtml, missMark, muzzle, pickBottle, rangeBackdrop, saveBest, snapshot, type BottleKindName, type Drawn } from "./ui/bottle-art";
import { initSiteSettings } from "./a11y";
import { t } from "./i18n";
import { onPad, onPadConnection, onPadFrame, padState, type PadButton } from "./input/gamepad";
import { initErrorReporting } from "./services/errors";
import { mountSiteExtras } from "./ui/whatsnew";
import type { AiDifficulty, DuelResult, DirectGameMode, GameMode, LocalModeStats, MultiplayerGameMode, MultiplayerRound, PlayerProfile, Room, Round, RpsChoice } from "./types";

type Page = "home" | "mode-select" | "game" | "multiplayer" | "how-to" | "profile" | "leaderboard" | "daily" | "stats";
const appVersion = "6.8.0";
initErrorReporting(appVersion);
registerServiceWorker();
const root = document.querySelector<HTMLDivElement>("#app")!;
const mobileViewport = window.matchMedia("(max-width: 700px)");
let page: Page = "home";
let mode: GameMode = "original-quick-draw";
let aiDifficulty: AiDifficulty = "normal";
let round: Round = { number: 0, mode: "original-quick-draw", phase: "menu" };
let drawTimer: number | undefined;
let opponentTimer: number | undefined;
let stats = readStats();
let profile = readProfile();
updateTitleAndBadges();
const recordedMultiplayerRounds = new Set<string>();
let multiplayerRoom: Room | null = null;
let multiplayerUserId: string | null = null;
let multiplayerNotice = "";
let multiplayerBusy = false;
let stopRoomSubscription: (() => void) | undefined;
let quickMatchMode: MultiplayerGameMode = "original-quick-draw";
let queueKind: "casual" | "ranked" = "casual";
let quickMatchStatus: "idle" | "searching" | "matched" | "error" = "idle";
let quickMatchNotice = "";
let quickMatchStartedAt: number | undefined;
let quickMatchTimer: number | undefined;
let stopQuickMatchSubscription: (() => void) | undefined;
let multiplayerActionBusy = false;
let sharedStartPending = false;
let multiplayerSession = 0;
let multiplayerSignal: { roundId: string; at: number } | undefined;
let tracePoints: TrailPoint[] = [];
let traceDrawing = false;
let traceByPad = false; // the line that is being drawn comes from the gamepad
let bottleScoreTotal = 0;
let bottleHitIds = new Set<number>();
let bottleRoundId = "";
let seriesPlayerWins = 0;
let seriesOpponentWins = 0;
const seriesModes: DirectGameMode[] = ["original-quick-draw", "word-duel", "trail-trace", "bottle-shot", "rock-paper-scissors"];
let seriesPresentation: "intro" | "reveal" | undefined;
let seriesNextMode: DirectGameMode | undefined;
let seriesRevealEndsAt: number | undefined;
loadMuted();
let wordChoices: string[] = [];
let wordLockUntil = 0;
let traceNotice = "";
let padCursor: TrailPoint = { x: .07, y: .5 };
let trailControl: { begin: (point: TrailPoint) => void; move: (point: TrailPoint) => void; complete: () => void; redraw: () => void; disabled: boolean } | undefined;
let crosshair = { x: -1, y: -1 };
let trailArmed = false;
let clicked: HTMLButtonElement | undefined; // the button that has the focus only because of a click with the mouse
let resultShownAt = 0;
let lastBottleCount = 0;
// Bottle Shot round stats (display only: scoring stays identical for AI, daily and online parity).
let bottleShots = 0, bottleGood = 0, bottleStreak = 0, bottleBestStreak = 0, bottleNewBest = false;
let bottleHoles: { x: number; y: number; r: number }[] = [];
// Bottles that were on screen just before the last wave swap: a shot fired at them within the grace window still counts.
let bottlePrevDrawn: Drawn[] = [];
let bottleSwapAt = 0;
const bottleGraceMs = 220;
function resetBottleStats() { bottleShots = 0; bottleGood = 0; bottleStreak = 0; bottleBestStreak = 0; bottleNewBest = false; bottleHoles = []; bottlePrevDrawn = []; }
const bottleAccuracy = () => bottleShots ? Math.round(bottleGood / bottleShots * 100) : 0;

let dailyActive = false;
let dailyNotice = "";
let dailyShare: string | undefined;
let rpsStreak = 0;
let accountNotice = "";
let accountBusy = false;
let iosHintShown = false;
let avatarColor = localStorage.getItem("high-noon-avatar") ?? avatarColors[0]!;
let siteStats: Awaited<ReturnType<typeof adminStats>> | null = null;
let board: { mode: BoardMode | "daily"; period: "all" | "week" | "daily"; rows: BoardRow[]; status: "loading" | "ok" | "offline" | "missing" } = { mode: "quick-draw", period: "week", rows: [], status: "loading" };
let seriesCounted = false;
function seriesWinsTotal() { return Number(localStorage.getItem("high-noon-series-wins") ?? 0) || 0; }
function countSeriesWin() {
  if (mode !== "showdown-series" || multiplayerRoom) return;
  if (seriesPlayerWins < 3) { seriesCounted = false; return; }
  if (seriesCounted) return;
  seriesCounted = true;
  const total = seriesWinsTotal() + 1;
  try { localStorage.setItem("high-noon-series-wins", String(total)); } catch { /* optional */ }
  void submitScore("series-wins", total);
}
function readStats() {
  try { return JSON.parse(localStorage.getItem("high-noon-stats") ?? "{\"wins\":0,\"losses\":0,\"best\":null}") as { wins: number; losses: number; best: number | null }; }
  catch { return { wins: 0, losses: 0, best: null }; }
}
function saveStats() { try { localStorage.setItem("high-noon-stats", JSON.stringify(stats)); } catch { /* Storage is optional. */ } schedulePush(); }
function readProfile(): PlayerProfile {
  const fallback: PlayerProfile = { displayName: "Unnamed Drifter", title: "Dusty Greenhorn", badges: [], winStreak: 0, bestWinStreak: 0, modes: {} };
  try {
    const saved = JSON.parse(localStorage.getItem("high-noon-profile") ?? "null") as Partial<PlayerProfile> | null;
    if (!saved) return fallback;
    return { ...fallback, ...saved, displayName: typeof saved.displayName === "string" ? saved.displayName : fallback.displayName, modes: saved.modes ?? {} };
  } catch { return fallback; }
}
function saveProfile() { try { localStorage.setItem("high-noon-profile", JSON.stringify(profile)); } catch { /* Storage is optional. */ } schedulePush(); }
function escapeHtml(value: string) { return value.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[character]!); }
function updateTitleAndBadges() {
  const wins = stats.wins;
  profile.title = wins >= 50 ? "High Noon Legend" : wins >= 20 ? "Bell Keeper" : wins >= 5 ? "Trail Scout" : "Dusty Greenhorn";
  profile.badges = [
    ...(wins >= 1 ? ["First Bell"] : []),
    ...(profile.bestWinStreak >= 3 ? ["Steady Hand"] : []),
    ...(stats.best !== null ? ["Fastest Draw"] : []),
    ...(wins >= 20 ? ["Town Known"] : []),
  ];
}
function recordResult(gameMode: GameMode, outcome: "win" | "loss", reactionMs?: number) {
  const current: LocalModeStats = profile.modes[gameMode] ?? { played: 0, wins: 0, losses: 0, bestReactionMs: null };
  current.played++;
  if (outcome === "win") { current.wins++; stats.wins++; profile.winStreak++; profile.bestWinStreak = Math.max(profile.bestWinStreak, profile.winStreak); }
  else { current.losses++; stats.losses++; profile.winStreak = 0; }
  if (reactionMs !== undefined && outcome === "win") { current.bestReactionMs = current.bestReactionMs === null ? reactionMs : Math.min(current.bestReactionMs, reactionMs); stats.best = stats.best === null ? reactionMs : Math.min(stats.best, reactionMs); }
  profile.modes[gameMode] = current;
  updateTitleAndBadges(); saveStats(); saveProfile();
}
function clearTimers() { window.clearTimeout(drawTimer); window.clearTimeout(opponentTimer); drawTimer = undefined; opponentTimer = undefined; }
function nav(next: Page) {
  if (page === "game" && mode === "arena-skirmish") arenaModule?.unmountArena();
  if (page === "game" && next !== "game") { dailyActive = false; void stopClip(false); }
  clearTimers();
  if (next === "game") { trackGameStart(mode); if (mode === "arena-skirmish") void loadArena(); }
  const hash = next === "profile" || next === "leaderboard" || next === "daily" || next === "stats" ? `#${next}` : "";
  if (location.hash !== hash) history.replaceState(null, "", hash || location.pathname + location.search);
  if (next !== page) trackVisit(hash ? `/${hash}` : next === "game" ? `/play/${mode}` : `/${next === "home" ? "" : next}`);
  if (next === "leaderboard") void loadBoard();
  if (next === "stats") { siteStats = null; void adminStats().then(result => { siteStats = result; if (page === "stats") render(); }); }
  const keepRoom = next === "multiplayer" || (next === "game" && multiplayerRoom?.status === "playing");
  if (!keepRoom) {
    stopRoomSubscription?.(); stopRoomSubscription = undefined;
    stopQuickMatchSubscription?.(); stopQuickMatchSubscription = undefined;
    // Queue state lives on the server; returning to Multi restores an in-progress search.
  }
  page = next;
  if (next === "game" && mode === "showdown-series" && !multiplayerRoom) {
    seriesPresentation = "intro";
    seriesNextMode = undefined;
    seriesRevealEndsAt = undefined;
  }
  if (!keepRoom || next !== "game") round = mode === "word-duel"
    ? { number: round.number, mode: "word-duel", phase: "menu" }
    : mode === "trail-trace" ? { number: round.number, mode: "trail-trace", phase: "menu", pathSeed: 0 }
    : mode === "bottle-shot" ? { number: round.number, mode: "bottle-shot", phase: "menu", targetSeed: 0 }
    : mode === "rock-paper-scissors" ? { number: round.number, mode: "rock-paper-scissors", phase: "menu" }
    : mode === "ghost-challenge" ? { number: round.number, mode: "ghost-challenge", phase: "menu" }
    : mode === "arena-skirmish" ? { number: round.number, mode: "arena-skirmish", phase: "menu" }
    : { number: round.number, mode: "original-quick-draw", phase: "menu" };
  render();
  if (next === "multiplayer") {
    if (multiplayerRoom) listenToRoom();
    else void restoreQuickMatch();
  }
}

function seriesModeName(gameMode: DirectGameMode) { return gameMode.replaceAll("-", " ").toUpperCase(); }
function seriesControllerLabel(room: Room) {
  const shared = room.roundState.round;
  if (!shared?.winner) return "HOST OPENS THE SERIES";
  if (shared.winner === "tie") return "TIE ROUND: HOST CONTROLS THE REPLAY";
  return canStartMultiplayerRound(room) ? "YOU CONTROL THE NEXT ROUND" : "PRIOR-ROUND WINNER CONTROLS NEXT";
}
function seriesHud(gameMode: DirectGameMode, playerWins: number, rivalWins: number, roundNumber: number, countdown?: number, controller?: string) {
  return `<section class="series-hud" aria-live="polite"><div><span>SHOWDOWN SERIES</span><b>FIRST TO THREE</b></div><div class="series-score"><span>YOU</span><b>${playerWins}</b><i></i><b>${rivalWins}</b><span>RIVAL</span></div><div><span>ROUND ${String(roundNumber).padStart(2, "0")}</span><b>${seriesModeName(gameMode)}</b></div>${countdown !== undefined ? `<strong>ROUND STARTS IN ${countdown}</strong>` : ""}${controller ? `<small>${controller}</small>` : ""}</section>`;
}
function showdownPresentationView() {
  const reveal = seriesPresentation === "reveal" && seriesNextMode;
  const seconds = reveal && seriesRevealEndsAt ? Math.max(0, Math.ceil((seriesRevealEndsAt - Date.now()) / 1000)) : 0;
  return layout(`<section class="series-stage" data-stage="${reveal ? "reveal" : "intro"}"><p class="eyebrow">THE FIVE-ROUND GAUNTLET</p><div class="series-stage-mark">HN</div><h1>${reveal ? seriesModeName(seriesNextMode!) : "SHOWDOWN<br>SERIES"}</h1><p>${reveal ? "The next test has been drawn from the deck. Steel yourself." : "Five frontier tests. One champion. First gunslinger to three round wins owns the street."}</p>${reveal ? `<div class="series-countdown"><b>${seconds}</b><span>ROUND ${String(seriesPlayerWins + seriesOpponentWins + 1).padStart(2, "0")} BEGINS</span></div>` : `<button id="series-begin" class="primary big" data-autofocus>DEAL THE FIRST ROUND</button>`}<div class="series-stage-score"><span>YOU <b>${seriesPlayerWins}</b></span><i>FIRST TO 3</i><span>ASH <b>${seriesOpponentWins}</b></span></div></section>`);
}
function seriesChampionView(won: boolean, multiplayer = false, canRematch = true, playerWins = seriesPlayerWins, rivalWins = seriesOpponentWins) {
  const rival = multiplayer ? "YOUR RIVAL" : "ASH MERCER";
  return layout(`<section class="series-stage series-champion" data-stage="champion"><p class="eyebrow">SHOWDOWN SERIES COMPLETE</p><div class="series-stage-mark">${won ? "III" : "HN"}</div><h1>${won ? "CHAMPION<br>OF THE STREET" : `${rival}<br>TAKES THE STREET`}</h1><p>${won ? "Three round wins. The town will remember your name." : "The dust settles, but another showdown is only one bell away."}</p><div class="series-stage-score"><span>YOU <b>${playerWins}</b></span><i>FINAL</i><span>${multiplayer ? "RIVAL" : "ASH"} <b>${rivalWins}</b></span></div><div class="duel-actions">${canRematch ? `<button id="series-rematch" class="primary big" data-autofocus>REMATCH SERIES</button>` : ""}<button id="series-return" class="outline">${multiplayer ? "RETURN TO LOBBY" : "CHOOSE ANOTHER MODE"}</button></div></section>`);
}


function layout(content: string) {
  const navButton = (target: Page, label: string, extra = "") => `<button class="nav-link${extra}" data-page="${target}"${page === target ? " aria-current=\"page\"" : ""}>${label}</button>`;
  return `<main class="shell site-shell page-${page}">
    <header class="masthead"><button class="brand" data-page="home" aria-label="${t("High Noon Showdown title screen")}">${star(18)}<span class="brand-text"><b>HIGH NOON</b><em>SHOWDOWN</em></span></button><nav aria-label="${t("Primary navigation")}">${navButton("mode-select", t("PLAY"))}${navButton("multiplayer", t("ONLINE"))}${navButton("daily", t("DAILY"))}${navButton("leaderboard", t("BOARDS"), " nav-wide")}${navButton("profile", t("PROFILE"))}${navButton("how-to", t("RULES"), " nav-wide")}${musicButton()}<button id="sound-toggle" class="nav-link sound" aria-label="${t(isMuted() ? "Enable sound" : "Mute sound")}" aria-pressed="${isMuted()}">${soundIcon(isMuted())}</button></nav></header>
    ${content}
    <footer><span>HIGH NOON SHOWDOWN</span><span class="pad-legend">${hint("ESC · BACK", "", `${glyph("b")} BACK · ${glyph("start")} MENU`)}</span><span>v${appVersion}</span></footer>
  </main>`;
}
function fullscreenButton() {
  const isFullscreen = document.fullscreenElement !== null;
  return `<button id="fullscreen-toggle" class="outline fullscreen-toggle" aria-pressed="${isFullscreen}">${isFullscreen ? "EXIT FULL SCREEN" : "FULL SCREEN"}</button>`;
}

function mobileQuickDrawWait() { return mobileViewport.matches; }

function mobileQuickDrawWaiting() {
  if (!mobileViewport.matches) return false;
  const shared = multiplayerRoom?.status === "playing" ? multiplayerRoom.roundState.round : undefined;
  if (shared) return (shared.gameMode ?? multiplayerRoom!.mode) === "original-quick-draw" && Date.now() < Date.parse(shared.startAt);
  return (round.mode === "original-quick-draw" || round.mode === "ghost-challenge") && round.phase === "waiting";
}

function updateFullscreenToggle() {
  const button = root.querySelector<HTMLButtonElement>("#fullscreen-toggle");
  if (!button) return;
  const isFullscreen = document.fullscreenElement !== null;
  button.textContent = isFullscreen ? "EXIT FULL SCREEN" : "FULL SCREEN";
  button.setAttribute("aria-pressed", String(isFullscreen));
}

function toggleFullscreen() {
  if (document.fullscreenElement) {
    const exit = document.exitFullscreen;
    if (exit) void exit.call(document).catch(() => undefined);
  } else {
    const request = document.documentElement.requestFullscreen;
    if (document.fullscreenEnabled && request) void request.call(document.documentElement).catch(() => undefined);
  }
}


function homeView() {
  return `<main class="title-screen">
    <div class="title-art">${westernScene("title")}</div>
    <div class="title-shade"></div>
    <header class="title-top"><span>v${appVersion}</span>${musicButton()}<button id="sound-toggle" class="nav-link sound" aria-label="${t(isMuted() ? "Enable sound" : "Mute sound")}" aria-pressed="${isMuted()}">${soundIcon(isMuted())}</button></header>
    <section class="title-center">
      ${logo("big")}
      <p class="title-tag">${t("One bell. One shot. Seven ways to settle it.")}</p>
      <nav class="title-menu" aria-label="${t("Main menu")}">
        <button class="play-button" data-page="mode-select" data-autofocus>${t("PLAY")}</button>
        <div class="title-links">
          <button class="menu-link" data-page="multiplayer">${t("ONLINE DUEL")}</button>
          <button class="menu-link" id="home-iron-yard">IRON YARD</button>
          <button class="menu-link daily-link" data-page="daily">${t("DAILY")} #${dailyNumber()}${todaysRecord() ? " ✓" : ""}</button>
          <button class="menu-link" data-page="leaderboard">${t("LEADERBOARDS")}</button>
          <button class="menu-link" data-page="profile">${t("PROFILE")}</button>
          <button class="menu-link" data-page="how-to">${t("HOW TO PLAY")}</button>
          ${installCta(installState(), iosHintShown)}
        </div>
      </nav>
      <p class="title-hint">${hint(t("PRESS ENTER TO PLAY"), t("TAP PLAY"), t("PRESS {btn} TO PLAY", { btn: glyph("a") }))}</p>
    </section>
    <footer class="title-foot"><span><b>${escapeHtml(profile.displayName)}</b> ${t(profile.title)}</span><span><b>${stats.wins}</b>W <b>${stats.losses}</b>L</span><span>${t("BEST")} <b>${stats.best ? `${stats.best} MS` : "--"}</b></span><span>${t("STREAK")} <b>${profile.winStreak}</b></span></footer>
  </main>`;
}
function profileView() {
  const modeName = (gameMode: string) => modeInfo.find(item => item.id === gameMode)?.name.toUpperCase() ?? gameMode.replaceAll("-", " ").toUpperCase();
  const rows = Object.entries(profile.modes).map(([gameMode, value]) => {
    const modeStats = value!;
    const rate = modeStats.played ? Math.round(modeStats.wins / modeStats.played * 100) : 0;
    return `<tr><th>${modeName(gameMode)}</th><td>${modeStats.played}</td><td>${modeStats.wins} / ${modeStats.losses}</td><td><span class="winbar" style="--w:${rate}%"></span>${rate}%</td><td>${modeStats.bestReactionMs === null ? "--" : `${modeStats.bestReactionMs} MS`}</td></tr>`;
  }).join("") || `<tr><td colspan="5">No rounds recorded yet. Practice against Ash to build your legend.</td></tr>`;
  const signedIn = Boolean(cloud.user());
  const color = cloud.profile()?.avatar_color ?? avatarColor;
  const rating = cloud.rating();
  const account = accountPanel({ configured: cloud.configured(), signedIn, email: cloud.user()?.email, cloud: cloud.profile(), tablesMissing: cloud.tablesMissing(), googleAvailable: cloud.googleAvailable(), notice: accountNotice, busy: accountBusy }, profile.displayName, color);
  return layout(`<section class="page-header profile-header"><p class="eyebrow">${signedIn ? "CLOUD PLAYER PROFILE" : "GUEST PLAYER PROFILE"}</p><div class="profile-title">${rankBadge(rating.rating, 64)}<h1>${profile.title}</h1></div><p>${signedIn ? "Signed in: your record follows you to every device." : "Your profile stays on this device until you sign in. No account is needed to play."}</p></section>
  <div class="profile-grid"><section class="profile-card"><form id="profile-form"><label for="display-name">DISPLAY NAME <input id="display-name" maxlength="24" value="${escapeHtml(profile.displayName)}" autocomplete="nickname" /></label><button class="primary">SAVE NAME</button></form><div class="profile-stats"><div><span>WIN STREAK</span><b>${profile.winStreak}</b></div><div><span>BEST STREAK</span><b>${profile.bestWinStreak}</b></div><div><span>CAREER</span><b>${stats.wins} W / ${stats.losses} L</b></div><div><span>BEST DRAW</span><b>${stats.best ? `${stats.best} MS` : "--"}</b></div><div><span>SERIES WON</span><b>${seriesWinsTotal()}</b></div><div><span>RANK</span><b>${rankFor(rating.rating).name.toUpperCase()}</b></div></div><p class="eyebrow">BADGES</p><p class="badges">${profile.badges.length ? profile.badges.map(badge => `<span>${badge}</span>`).join("") : "Earn your first win to pin a badge here."}</p></section>
  <div class="profile-side">${account}${rankPanel(rating)}</div></div>
  <section class="profile-history"><h2>Mode Record</h2><table><thead><tr><th>MODE</th><th>PLAYED</th><th>W / L</th><th>WIN RATE</th><th>BEST DRAW</th></tr></thead><tbody>${rows}</tbody></table></section>`);
}


const drawControls: [string, string, string] = ["SPACE OR CLICK", "TAP THE STREET", `${glyph("a")} OR ${glyph("rt")}`];
const modeInfo: { id: GameMode; name: string; tag: string; desc: string; controls: [string, string, string]; difficulty: boolean }[] = [
  { id: "original-quick-draw", name: "Quick Draw", tag: "Wait for the bell. Fire once.", desc: "Hands still until DRAW! hits the street, then shoot before Ash does. Fire early and the round is lost.", controls: drawControls, difficulty: true },
  { id: "word-duel", name: "Word Duel", tag: "Call it faster than Ash.", desc: "After a random wait the call appears: SHOOT, DRAW or POW. Type it exactly and send it.", controls: ["TYPE IT + ENTER", "TYPE IT + DONE", `PICK THE CALL ${glyph("x")} ${glyph("y")} ${glyph("b")}`], difficulty: true },
  { id: "trail-trace", name: "Trail Trace", tag: "Ride the trail by hand.", desc: "Hold on the start marker and follow the trail to the flag. How far you get and how close you stay make your score.", controls: ["HOLD MOUSE + DRAG", "DRAG ONE FINGER", `${glyph("ls")} MOVE · HOLD ${glyph("a")} DRAW`], difficulty: true },
  { id: "bottle-shot", name: "Bottle Shot", tag: "Thirty seconds on the fence.", desc: "Six bottles every 1.5 seconds. Green and blue are +10. Red bottles and wild shots cost 10.", controls: ["CLICK BOTTLES", "TAP BOTTLES", `${glyph("rs")} AIM · ${glyph("a")} FIRE`], difficulty: true },
  { id: "rock-paper-scissors", name: "Rock Paper Scissors", tag: "Best of five, hands hidden.", desc: "Both of you throw at once. First to three rounds takes the match. Seven seconds per throw.", controls: ["CLICK, OR KEYS 1 2 3", "TAP A SIGN", `${glyph("x")} ROCK ${glyph("y")} PAPER ${glyph("b")} SCISSORS`], difficulty: true },
  { id: "ghost-challenge", name: "Ghost Challenge", tag: "Race your own best draw.", desc: `Your fastest recorded draw stands in the street. Beat it to set a new record. No record yet? Beat the ${ghostStarterTargetMs} MS starter.`, controls: drawControls, difficulty: false },
  { id: "showdown-series", name: "Showdown Series", tag: "Five random duels. First to three.", desc: "Ash deals a random duel each round. First to three round wins owns the street.", controls: ["MOUSE + KEYBOARD", "TOUCH", "FULL CONTROLLER"], difficulty: true },
  { id: "arena-skirmish", name: "Iron Yard", tag: "5v5 tactical shooter.", desc: "A CS-style 5v5 bomb defusal shooter against bots: buy rounds, plant or defuse, four maps including Sandstone.", controls: ["WASD + MOUSE", "ON-SCREEN STICKS", "CONTROLLER"], difficulty: false },
];
const arcadeGames = [
  { name: "Hell for Leather", tag: "Run the stagecoach till dark.", href: "/arcade/stagecoach/", icon: "arcade-stagecoach" },
  { name: "Rope 'Em", tag: "Sixty seconds in the corral.", href: "/arcade/corral/", icon: "arcade-corral" },
  { name: "Bottle Brawl", tag: "Online saloon brawl, 2-4 players.", href: "/arcade/brawl/", icon: "arcade-brawl" },
  { name: "Dust Devil Derby", tag: "Online horse race, 2-4 riders.", href: "/arcade/derby/", icon: "arcade-derby" },
];
function modeSelectView() {
  const info = modeInfo.find(item => item.id === mode) ?? modeInfo[0]!;
  const record = profile.modes[mode];
  const difficulty = (value: AiDifficulty, label: string) => `<button class="seg" data-ai-difficulty="${value}" aria-pressed="${aiDifficulty === value}"${aiDifficulty === value ? " data-selected=\"true\"" : ""}>${label}</button>`;
  const list = modeInfo.map((item, index) => `<button class="mode-item${item.id === "arena-skirmish" ? " mode-item-yard" : ""}" data-mode="${item.id}" aria-pressed="${mode === item.id}"${mode === item.id ? " data-autofocus" : ""}><span class="mode-num">${String(index + 1).padStart(2, "0")}</span>${modeIcon(item.id)}<span class="mode-text"><span class="mode-name">${item.name}</span><span class="mode-tag">${item.tag}</span></span></button>`).join("") + arcadeGames.map((g, i) => `<a class="mode-item" href="${g.href}"><span class="mode-num">${String(modeInfo.length + i + 1).padStart(2, "0")}</span>${modeIcon(g.icon)}<span class="mode-text"><span class="mode-name">${g.name}</span><span class="mode-tag">${g.tag}</span></span></a>`).join("");
  return layout(`<section class="select-screen"><div class="select-head"><p class="eyebrow">${t("PLAY VS ASH MERCER")}</p><h1>${t("Choose your duel")}</h1></div>
    <div class="select-grid"><div class="mode-list">${list}</div>
    <aside class="mode-detail" aria-live="polite"><div class="detail-top">${modeIcon(info.id)}<div><p class="eyebrow">${mode === "arena-skirmish" ? "SEPARATE FPS MODE" : "SELECTED DUEL"}</p><h2>${info.name}</h2></div></div>
      <p class="detail-desc">${info.desc}</p>
      <div class="detail-controls"><span class="eyebrow">CONTROLS</span>${hint(...info.controls)}</div>
      ${record ? `<p class="detail-record">YOUR RECORD <b>${record.wins}–${record.losses}</b>${record.bestReactionMs ? ` · BEST <b>${record.bestReactionMs} MS</b>` : ""}</p>` : ""}
      ${info.difficulty ? `<div class="difficulty"><span class="eyebrow">ASH'S HAND</span><div class="seg-group" role="group" aria-label="Difficulty">${difficulty("easy", "EASY")}${difficulty("normal", "NORMAL")}${difficulty("hard", "HARD")}</div></div>` : mode === "ghost-challenge" ? `<p class="detail-record">GHOST TARGET <b>${stats.best ?? ghostStarterTargetMs} MS</b>${stats.best ? "" : " · STARTER"}</p>` : ""}
      <button class="primary big start-ai-duel" id="start-ai-duel">${mode === "arena-skirmish" ? "ENTER IRON YARD" : `PLAY ${info.name.toUpperCase()}`}</button>
      <p class="detail-hint">${hint("ENTER TO START", "", `${glyph("start")} START · ${glyph("b")} BACK`)}</p>
    </aside></div></section>`);
}

function traceView(seed: number, title: string, prompt: string, result?: string, disabled = false, start = false) {
  return layout(`<section class="trace-game game-card"><div class="game-head"><p class="eyebrow">${title}</p><h1>${result ?? (disabled ? "TRAIL TRACE" : "TRACE THE TRAIL")}</h1><p class="game-prompt">${prompt}</p>${traceNotice ? `<p class="notice" role="alert">${traceNotice}</p>` : ""}</div><div class="canvas-wrap"><canvas id="trail-canvas" class="trail-canvas" aria-label="Trace the winding trail" data-seed="${seed}" ${disabled ? "data-disabled=true" : ""}></canvas></div><div class="dock">${start ? `<button id="shot-button" class="primary big" data-autofocus>START TRAIL</button>` : ""}<p class="trace-hint">${hint("HOLD THE MOUSE ON THE START MARKER, FOLLOW THE TRAIL, RELEASE AT THE FLAG", "PUT A FINGER ON THE START MARKER, DRAG TO THE FLAG, LIFT", `${glyph("ls")} MOVE · HOLD ${glyph("a")} OR ${glyph("rt")} TO DRAW · RELEASE AT THE FLAG`)}</p>${fullscreenButton()}</div></section>`);
}

function bottleShotView(seed: number, startAt: number | undefined, endAt: number | undefined, title: string, score: number, opponentScore?: number, result?: string, submitted = false) {
  const now = Date.now();
  const waiting = startAt !== undefined && now < startAt;
  const ended = endAt !== undefined && now >= endAt;
  const waveIndex = startAt === undefined ? -1 : Math.floor((now - startAt) / bottleTargetMs);
  const bottles = !waiting && !ended && waveIndex >= 0 ? createBottleSchedule(seed).slice(waveIndex * bottlesPerWave, (waveIndex + 1) * bottlesPerWave) : [];
  const seconds = endAt ? Math.max(0, Math.ceil((endAt - now) / 1000)) : 30;
  const seriesControl = title.startsWith("LIVE") && multiplayerRoom?.mode === "showdown-series" && result ? multiplayerRoom.roundState.round?.winner === "tie" ? " Tie round: the host retains control for the replay." : canStartMultiplayerRound() ? " You won the prior round, so you control the next round." : " The prior-round winner controls the next round." : "";
  const prompt = result ? `You scored ${score}; ${opponentScore === undefined ? "Ash" : "your rival"} scored ${opponentScore ?? 0}. ${t("Accuracy")} ${bottleAccuracy()}% · ${t("best streak")} ${bottleBestStreak}.${bottleNewBest ? ` ${t("New best!")}` : ""}${seriesControl}` : waiting ? "Get set. Bottles go up on the bell." : ended ? (submitted ? "Score sent. Waiting for the host to settle the round." : "Time. Counting bottles.") : startAt === undefined ? "Green and blue +10. Red bottles and wild shots −10. Thirty seconds." : "";
  const bottleButtons = bottles.filter(target => !bottleHitIds.has(target.id)).map(target => `<button class="bottle bottle-${target.kind}" data-bottle-id="${target.id}" style="left:${target.x}%;top:${target.y}%" aria-label="Shoot ${target.kind} bottle">${bottleArt(target.kind as BottleKindName, target.id)}</button>`).join("");
  const live = title.startsWith("LIVE");
  const best = bestScore();
  // The old DOM is still on screen here: remember the bottles the player could see before this wave replaces them.
  const oldRange = root.querySelector<HTMLElement>(".bottle-range[data-wave]");
  if (oldRange && oldRange.dataset.wave !== String(waveIndex)) { bottlePrevDrawn = snapshot(oldRange, "[data-bottle-id]:not(.is-hit)"); bottleSwapAt = performance.now(); }
  const count = waiting && startAt ? Math.ceil((startAt - now) / 1000) : 0;
  const timePct = endAt && startAt ? Math.max(0, Math.min(100, (endAt - Math.max(now, startAt)) / (endAt - startAt) * 100)) : 100;
  return layout(`<section class="bottle-game game-card" data-state="${result ? "result" : waiting ? "waiting" : ended ? "ended" : startAt === undefined ? "menu" : "playing"}"><div class="game-head"><p class="eyebrow">${title}</p><h1>${result ?? (waiting ? "GET READY" : ended ? "TIME" : "BOTTLE SHOT")}</h1>${prompt ? `<p class="game-prompt">${prompt}</p>` : ""}</div><div class="bottle-stats"><span class="stat-time"><b>${seconds}</b>SEC</span><span class="stat-score"><b>${score}</b>SCORE</span><span class="stat-streak${bottleStreak >= 3 ? " hot" : ""}"><b>${bottleStreak}</b>STREAK</span><span class="stat-acc"><b>${bottleAccuracy()}%</b>ACCURACY</span>${live ? "" : `<span class="stat-best${bottleNewBest ? " hot" : ""}"><b>${Math.max(best, 0)}</b>BEST SCORE</span>`}${opponentScore !== undefined ? `<span><b>${opponentScore}</b>${title.startsWith("LIVE") ? "RIVAL" : "ASH"}</span>` : ""}<i class="time-bar" style="--pct:${timePct}%"></i></div><div class="bottle-range" data-wave="${waveIndex}" aria-live="polite">${rangeBackdrop().replace('<div class="br-holes" aria-hidden="true"></div>', `<div class="br-holes" aria-hidden="true">${holesHtml(bottleHoles)}</div>`)}${bottleButtons}${count ? `<div class="countdown" aria-live="assertive">${count}</div>` : ""}</div><div class="dock"><p class="trace-hint">${hint("CLICK A BOTTLE · MISSES COST 10", "TAP A BOTTLE · MISSES COST 10", `${glyph("rs")} OR ${glyph("ls")} AIM · ${glyph("a")} / ${glyph("rt")} FIRE`)}</p>${startAt === undefined ? `<button id="shot-button" class="primary big" data-autofocus>START BOTTLE SHOT</button>` : result ? `<div class="duel-actions">${title.startsWith("LIVE") && canStartMultiplayerRound() ? `<button id="next-round" class="primary">NEXT ROUND</button>` : ""}${title.startsWith("LIVE") ? `<button id="leave-duel" class="outline">LEAVE ROOM</button>` : ""}</div>` : ""}${fullscreenButton()}</div></section>`);
}

function duelStage(options: { phase: string; outcome?: string; ghost?: boolean; eyebrow: string; label: string; prompt: string; extras?: string; action: string }) {
  return `<section class="duel stage${options.ghost ? " ghost-duel" : ""}" data-phase="${options.phase}" data-result="${options.outcome ?? ""}"><div class="stage-art">${westernScene("duel")}</div><div class="stage-hud"><p class="eyebrow">${options.eyebrow}</p><h1 class="signal" data-len="${options.label.length > 8 ? "long" : "short"}">${options.label}</h1><p class="duel-prompt" aria-live="assertive">${options.prompt}</p>${options.extras ?? ""}</div></section><section class="dock duel-dock">${options.action}<div class="dock-row">${fullscreenButton()}</div></section>`;
}
function wordEntry(disabled = false, live = false) {
  return `<form id="word-form" class="word-entry"><label for="word-input">TYPE THE CALL</label><div class="word-row"><input id="word-input" autocomplete="off" autocapitalize="off" autocorrect="off" inputmode="text" spellcheck="false" enterkeyhint="send" placeholder="${round.mode === "word-duel" && round.phase === "waiting" ? "STEADY…" : "TYPE IT"}" ${disabled ? "disabled" : ""} aria-label="Type the ${live ? "shared " : ""}signal word and press Enter" /><button class="primary" type="submit" ${disabled ? "disabled" : ""}>SEND</button></div></form><div class="word-choices" aria-label="Pick the call">${wordChoiceButtons()}</div><p class="key-hint">${hint("TYPE THE WORD, PRESS ENTER", "TAP THE BOX, TYPE THE WORD, PRESS SEND", `PICK THE MATCHING CALL · WRONG PICK LOCKS YOU OUT 0.7 S`)}</p>`;
}
function wordChoiceButtons() {
  const buttons: ("x" | "y" | "b")[] = ["x", "y", "b"];
  return wordChoices.length ? wordChoices.map((word, index) => `<button type="button" class="word-choice" data-word-choice="${word}">${glyph(buttons[index]!)}<b>${word}</b></button>`).join("") : "";
}
function gameView() {
  if (multiplayerRoom?.status === "playing" && multiplayerRoom.roundState.round) return multiplayerGameView();
  if (mode === "arena-skirmish") { if (!arenaModule) { void loadArena(); return layout(`<section class="arena-loading"><div class="series-stage-mark">IY</div><p class="eyebrow">IRON YARD</p><h1>Loading the yard…</h1><p>Hauling in the maps and iron. This happens once; after that it plays offline.</p></section>`); } return layout(arenaModule.arenaView()); }
  if (mode === "showdown-series" && (seriesPlayerWins === 3 || seriesOpponentWins === 3)) return seriesChampionView(seriesPlayerWins === 3);
  if (mode === "showdown-series" && seriesPresentation) return showdownPresentationView();
  if (round.mode === "rock-paper-scissors") return rpsView(round.playerChoice, round.opponentChoice, round.result, `ROCK PAPER SCISSORS · ${aiDifficulty.toUpperCase()}`, [seriesPlayerWins, seriesOpponentWins], round.decisionEndsAt, round.number, seriesPlayerWins === 3 || seriesOpponentWins === 3);
  if (round.mode === "trail-trace") {
    const result = round.result;
    const prompt = result ? `${result.message} You ${round.playerScore} points · Ash ${result.opponentReactionMs} points.` : round.phase === "menu" ? "Start on the left marker, stay close to the trail and reach the flag. Reach the end with 55% accuracy for a valid score." : "Start on the left marker and ride it to the flag.";
    return traceView(round.pathSeed, `TRAIL TRACE · ${aiDifficulty.toUpperCase()} · ROUND ${String(round.number || 1).padStart(2, "0")}`, prompt, result?.outcome === "win" ? "YOU WIN" : result ? "ASH TAKES IT" : undefined, Boolean(result) || round.phase === "menu", round.phase === "menu");
  }
  if (round.mode === "bottle-shot") {
    const result = round.result;
    return bottleShotView(round.targetSeed, round.startAt, round.endAt, `BOTTLE SHOT · ${aiDifficulty.toUpperCase()} · ROUND ${String(round.number || 1).padStart(2, "0")}`, round.playerScore ?? bottleScoreTotal, result?.opponentReactionMs, result?.outcome === "win" ? "YOU WIN" : result ? "ASH TAKES IT" : undefined);
  }
  const result = round.result;
  const phase = round.phase;
  const wordMode = round.mode === "word-duel";
  const ghostMode = round.mode === "ghost-challenge";
  const quickDrawMode = round.mode === "original-quick-draw" || ghostMode;
  const ghostRecord = stats.best;
  const ghostTarget = round.opponentReactionMs ?? ghostRecord ?? ghostStarterTargetMs;
  const word = round.mode === "word-duel" ? round.word : undefined;
  const rival = ghostMode ? "GHOST" : "ASH";
  const label = phase === "waiting" ? "STEADY" : wordMode && phase === "word" ? word! : quickDrawMode && phase === "draw" ? "DRAW!" : result ? (result.outcome === "win" ? "YOU WIN" : result.outcome === "false-start" ? "TOO EARLY" : `${rival} WINS`) : ghostMode ? "BEAT YOUR GHOST" : wordMode ? "WORD DUEL" : "QUICK DRAW";
  const prompt = phase === "waiting" ? (wordMode ? "Watch for the call. Have the box ready." : "Hands off. Any shot before DRAW! loses.") : wordMode && phase === "word" ? "Type it exactly. Send it." : quickDrawMode && phase === "draw" ? "" : result ? ghostMode ? result.outcome === "win" ? `New record: ${result.reactionMs} ms. The Ghost just got faster.` : result.outcome === "false-start" ? "False start. Your Ghost never draws before the bell." : `Your Ghost held at ${ghostTarget} ms.` : result.message : ghostMode ? ghostRecord === null ? `No record yet. Beat the ${ghostStarterTargetMs} ms starter and it becomes your Ghost.` : `Your Ghost draws in ${ghostRecord} ms. Beat it.` : wordMode ? "When the call appears, type it and send it before Ash fires." : "Wait for the bell. Shoot once. Fastest hand wins.";
  const extras = result ? `<p class="chip result-chip">YOU <b>${result.reactionMs ? `${result.reactionMs} MS` : result.outcome === "false-start" ? "EARLY" : "NO SHOT"}</b> · ${rival} <b>${result.opponentNoShot ? "NO SHOT" : `${result.opponentReactionMs} MS`}</b></p>` : ghostMode && phase === "menu" ? `<p class="chip">${ghostRecord === null ? "STARTER TARGET" : "YOUR BEST"} <b>${ghostTarget} MS</b></p>` : "";
  const trigger = (text: string) => `<button id="shot-button" class="primary big trigger" data-autofocus>${text}</button>`;
  const action = phase === "menu" ? `${trigger("START DUEL")}<p class="key-hint">${hint("SPACE OR CLICK TO BEGIN", "TAP TO BEGIN", `${glyph("a")} TO BEGIN`)}</p>`
    : wordMode && (phase === "waiting" || phase === "word") ? wordEntry()
    : phase === "waiting" ? `<p class="waiting-note">HANDS OFF · WAIT FOR DRAW!</p><p class="key-hint">${hint("SPACE / CLICK AFTER DRAW!", "TAP THE STREET AFTER DRAW!", `${glyph("a")} / ${glyph("rt")} AFTER DRAW!`)}</p>`
    : quickDrawMode && phase === "draw" ? `${trigger("FIRE")}<p class="key-hint">${hint("SPACE / CLICK", "TAP ANYWHERE ON THE STREET", `${glyph("a")} / ${glyph("rt")}`)}</p>` : "";
  const eyebrow = `${ghostMode ? "GHOST CHALLENGE" : quickDrawMode ? "QUICK DRAW" : "WORD DUEL"} · ${ghostMode ? `TARGET ${ghostTarget} MS` : aiDifficulty.toUpperCase()} · ROUND ${String(round.number || 1).padStart(2, "0")}`;
  return layout(`${duelStage({ phase, outcome: result?.outcome, ghost: ghostMode, eyebrow, label, prompt, extras, action })}<section class="scoreboard"><div><span>WINS</span><b>${stats.wins}</b></div><div><span>LOSSES</span><b>${stats.losses}</b></div><div><span>${ghostMode ? "GHOST" : "BEST DRAW"}</span><b>${ghostRecord === null ? "--" : `${ghostRecord} MS`}</b></div><div><span>STREAK</span><b>${profile.winStreak}</b></div></section>`);
}

function rpsView(playerChoice?: RpsChoice, opponentChoice?: RpsChoice, result?: DuelResult, title = "ROCK PAPER SCISSORS", seriesScore = [seriesPlayerWins, seriesOpponentWins], decisionEndsAt?: number, roundNumber = round.number, matchWinner?: boolean, hostCanDeal = true, startsAt?: number) {
  const remaining = decisionEndsAt ? Math.max(0, decisionEndsAt - Date.now()) : 0;
  const seconds = Math.ceil(remaining / 1000);
  const notStarted = startsAt !== undefined && Date.now() < startsAt;
  const prompt = result ? (matchWinner ? `${result.message} ${result.outcome === "win" ? "You take the match." : "Your rival takes the match."}` : `${result.message} ${title.startsWith("SHOWDOWN") ? (result.outcome === "tie" ? "Tie round: the host retains control for the replay." : hostCanDeal ? "You won the prior round, so you control the next round." : "The prior-round winner controls the next round.") : title.startsWith("LIVE") ? "The host starts the next round." : ""}`) : notStarted ? "Hold your sign. Both hands reveal on the shared bell." : playerChoice ? "Locked in. Waiting on your rival." : !decisionEndsAt ? "Rock beats scissors, scissors beats paper, paper beats rock. First to three." : "Throw before the clock runs out — no throw means rock.";
  const live = title.startsWith("LIVE") || title.startsWith("SHOWDOWN");
  const keys: Record<RpsChoice, [string, "x" | "y" | "b"]> = { rock: ["1", "x"], paper: ["2", "y"], scissors: ["3", "b"] };
  const actions = result ? (matchWinner && live ? `<button id="leave-duel" class="outline">LEAVE ROOM</button>` : live && !hostCanDeal ? `<p class="waiting-note">${title.startsWith("SHOWDOWN") ? "PRIOR-ROUND WINNER STARTS NEXT" : "HOST STARTS THE NEXT ROUND"}</p>` : `<button id="shot-button" class="primary big" data-autofocus>${matchWinner ? "PLAY NEW MATCH" : "NEXT ROUND"}</button>`) : !decisionEndsAt ? `<button id="shot-button" class="primary big" data-autofocus>START MATCH</button>` : `<div class="rps-actions">${(["rock", "paper", "scissors"] as RpsChoice[]).map((choice, index) => `<button class="rps-button${playerChoice === choice ? " picked" : ""}" data-rps-choice="${choice}" ${index === 0 ? "data-autofocus" : ""} ${playerChoice || seconds === 0 || notStarted ? "disabled" : ""}>${rpsIcons[choice]}<b>${choice.toUpperCase()}</b><span class="hint-mini">${hint(keys[choice][0], "", glyph(keys[choice][1]))}</span></button>`).join("")}</div>`;
  const card = (who: string, choice: RpsChoice | undefined, shown: boolean, win: boolean) => `<div class="rps-card${shown && choice ? " shown" : ""}${win ? " won" : ""}"><span>${who}</span>${shown && choice ? `${rpsIcons[choice]}<b>${choice.toUpperCase()}</b>` : `<i>?</i><b>${choice ? "LOCKED" : "…"}</b>`}</div>`;
  const pips = (wins: number) => Array.from({ length: 3 }, (_, i) => `<i class="${i < wins ? "on" : ""}"></i>`).join("");
  const heading = result ? (result.outcome === "tie" ? "TIE" : matchWinner ? (result.outcome === "win" ? "MATCH WON" : "MATCH LOST") : result.outcome === "win" ? "ROUND WON" : "ROUND LOST") : decisionEndsAt ? "THROW!" : "MAKE YOUR SIGN";
  return layout(`<section class="rps-game game-card" data-result="${result?.outcome ?? ""}"><div class="game-head"><p class="eyebrow">${title} · ROUND ${String(roundNumber).padStart(2, "0")}</p><h1>${heading}</h1></div><div class="rps-score"><span>YOU</span><span class="pips">${pips(seriesScore[0]!)}</span><span class="vs">FIRST TO 3</span><span class="pips">${pips(seriesScore[1]!)}</span><span>${live ? "RIVAL" : "ASH"}</span></div><div class="rps-choices">${card("YOU", playerChoice, true, result?.outcome === "win")}${card(live ? "RIVAL" : "ASH", opponentChoice, Boolean(result), result?.outcome === "loss")}</div>${!result && decisionEndsAt ? `<div class="rps-timer"><i style="--pct:${Math.min(100, remaining / rpsDecisionMs * 100)}%"></i><b>${seconds}</b></div>` : ""}<p class="duel-prompt">${prompt}</p><div class="dock">${actions}${fullscreenButton()}</div></section>`);
}
function multiplayerGameView() {
  const room = multiplayerRoom!;
  const shared = room.roundState.round!;
  const isHost = room.hostId === multiplayerUserId;
  const mine = isHost ? shared.hostAction : shared.guestAction;
  const opponent = isHost ? shared.guestAction : shared.hostAction;
  const wordMode = room.mode === "word-duel";
  const traceMode = room.mode === "trail-trace";
  const bottleMode = room.mode === "bottle-shot";
  const activeMode = shared.gameMode ?? room.mode;
  const ended = Boolean(shared.winner);
  const won = shared.winner === (isHost ? "host" : "guest");
  if (room.mode === "showdown-series" && shared.matchWinner) return seriesChampionView(won, true, isHost, isHost ? shared.seriesHostWins ?? 0 : shared.seriesGuestWins ?? 0, isHost ? shared.seriesGuestWins ?? 0 : shared.seriesHostWins ?? 0);
  if (activeMode === "rock-paper-scissors") {
    const title = `${room.mode === "showdown-series" ? "SHOWDOWN SERIES" : "LIVE ROCK PAPER SCISSORS"} · ROOM ${room.code}`;
    const result = ended ? { outcome: shared.winner === "tie" ? "tie" : won ? "win" : "loss", opponentReactionMs: 0, message: shared.winner === "tie" ? "Matching signs tie; the host controls the replay." : "Rock beats Scissors, Scissors beats Paper, Paper beats Rock." } as DuelResult : undefined;
    return rpsView(mine?.choice, opponent?.choice, result, title, [isHost ? shared.seriesHostWins ?? 0 : shared.seriesGuestWins ?? 0, isHost ? shared.seriesGuestWins ?? 0 : shared.seriesHostWins ?? 0], shared.decisionEndsAt ? Date.parse(shared.decisionEndsAt) : undefined, shared.seriesRound ?? 1, Boolean(shared.matchWinner), canStartMultiplayerRound(room), Date.parse(shared.startAt)).replace("id=\"shot-button\"", `id="next-round"`);
  }
  if (activeMode === "bottle-shot") {
    const mineScore = mine?.score ?? bottleScoreTotal;
    return bottleShotView(shared.targetSeed!, Date.parse(shared.startAt), Date.parse(shared.endAt!), `LIVE BOTTLE SHOT · ROOM ${room.code}`, mineScore, opponent?.score, ended ? (shared.winner === "tie" ? "TIE" : won ? "YOU WIN" : "YOU LOSE") : undefined, Boolean(mine));
  }
  if (activeMode === "trail-trace") {
    // Opened by the signal and not by the clock: the page is drawn up to 8 ms before the bell, and then not again.
    const opened = multiplayerSignal?.roundId === shared.id;
    const mineScore = mine?.score;
    const opponentScore = opponent?.score;
    const canControl = canStartMultiplayerRound(room);
    const prompt = ended ? `You scored ${mineScore ?? 0}; your rival scored ${opponentScore ?? 0}. ${room.mode === "showdown-series" ? (shared.winner === "tie" ? "Tie round: the host retains control for the replay." : canControl ? "You won the prior round, so you control the next round." : "The prior-round winner controls the next round.") : isHost ? "Start the next round when ready." : "Wait for the host to start the next round."}` : !opened ? "Hold at the marker. The shared trail opens on the bell." : mine ? "Score submitted. Waiting for your rival's trace." : "Start at the left marker, hold your pointer on the canvas, and release after reaching the far end.";
    const controls = ended ? `<div class="duel-actions">${canControl ? `<button id="next-round" class="primary">NEXT ROUND</button>` : ""}<button id="leave-duel" class="outline">LEAVE ROOM</button></div>` : "";
    return layout(`<section class="trace-game"><div class="trace-heading"><p class="eyebrow">LIVE TRAIL TRACE · ROOM ${room.code}</p><h1>${ended ? (shared.winner === "tie" ? "TIE" : won ? "YOU WIN" : "YOU LOSE") : mine ? "SCORE LOCKED" : "TRACE THE TRAIL"}</h1><p>${prompt}</p></div><canvas id="trail-canvas" class="trail-canvas" aria-label="Trace the shared winding trail" data-seed="${shared.pathSeed}" ${mine || ended || !opened ? "data-disabled=true" : ""}></canvas><p class="trace-hint">BOTH PLAYERS TRACE THIS SAME SEEDED TRAIL. HIGHEST SCORE WINS.</p>${controls}${fullscreenButton()}</section><section class="scoreboard"><div><span>YOUR SCORE</span><b>${mineScore ?? "--"}</b></div><div><span>RIVAL SCORE</span><b>${opponentScore ?? "--"}</b></div><div><span>YOUR PROGRESS</span><b>${mine?.progress ?? "--"}${mine ? "%" : ""}</b></div><div><span>YOUR ACCURACY</span><b>${mine?.accuracy ?? "--"}${mine ? "%" : ""}</b></div></section>`);
  }
  const waiting = !multiplayerSignal || multiplayerSignal.roundId !== shared.id;
  const label = ended ? (shared.winner === "tie" ? "TIE" : won ? "YOU WIN" : "YOU LOSE") : waiting ? "WAIT" : activeMode === "word-duel" ? shared.word! : "DRAW!";
  const canControl = canStartMultiplayerRound(room);
  const prompt = ended ? `${shared.winner === "tie" ? "Tie round." : mine?.falseStart ? "False start." : won ? "You were first on the signal." : "Your opponent was first on the signal."} ${shared.matchWinner ? "Series complete." : room.mode === "showdown-series" ? (shared.winner === "tie" ? "The host retains control for the replay." : canControl ? "You won the prior round, so you control the next round." : "The prior-round winner controls the next round.") : isHost ? "Start the next round when ready." : "Wait for the host to start the next round."}` : waiting ? "Shared signal incoming. An early action loses." : activeMode === "word-duel" ? "Type the shared word exactly, then press Enter." : "DRAW! Send your one shot.";
  const action = ended
    ? `<div class="duel-actions">${canControl ? `<button id="next-round" class="primary">NEXT ROUND</button>` : `<p class="waiting-note">${room.mode === "showdown-series" ? "PRIOR-ROUND WINNER CHOOSES NEXT" : "HOST CHOOSES THE NEXT ROUND"}</p>`}<button id="leave-duel" class="outline" ${multiplayerBusy ? "disabled" : ""}>LEAVE ROOM</button></div>`
    : waiting ? activeMode === "original-quick-draw" && mobileQuickDrawWait()
      ? `<p class="waiting-note">WAIT FOR DRAW!</p>`
      : `<button id="shot-button" class="outline mobile-wait-control" ${multiplayerActionBusy || mine ? "disabled" : ""}>FALSE START</button><p class="key-hint">EARLY ACTION LOSES</p>`
    : activeMode === "word-duel" ? wordEntry(multiplayerActionBusy || Boolean(mine), true)
    : `<button id="shot-button" class="primary big trigger" data-autofocus ${multiplayerActionBusy || mine ? "disabled" : ""}>FIRE</button><p class="key-hint">${hint("SPACE / CLICK", "TAP FIRE", `${glyph("a")} / ${glyph("rt")}`)}</p>`;
  const resultRows = ended || mine || opponent ? `<div class="readout"><div class="${won ? "won" : ""}"><span>YOU</span><b>${mine?.falseStart ? "EARLY" : mine ? `${mine.reactionMs}<small>MS</small>` : "--"}</b></div><i>VS</i><div class="${ended && !won && shared.winner !== "tie" ? "won" : ""}"><span>RIVAL</span><b>${opponent?.falseStart ? "EARLY" : opponent ? `${opponent.reactionMs}<small>MS</small>` : "--"}</b></div></div>` : "";
  return layout(`${duelStage({ phase: waiting ? "waiting" : activeMode === "word-duel" ? "word" : "draw", outcome: ended ? (shared.winner === "tie" ? "tie" : won ? "win" : mine?.falseStart ? "false-start" : "loss") : undefined, eyebrow: `LIVE ${activeMode === "word-duel" ? "WORD DUEL" : "QUICK DRAW"} · ROOM ${room.code}`, label: label === "WAIT" ? "STEADY" : label, prompt, extras: resultRows, action })}<section class="scoreboard"><div><span>SERIES</span><b>${room.mode === "showdown-series" ? `${shared.seriesHostWins ?? 0} - ${shared.seriesGuestWins ?? 0}` : ended ? (won ? "WIN" : "LOSS") : "LIVE"}</b></div><div><span>YOU</span><b>${mine?.falseStart ? "EARLY" : mine ? `${mine.reactionMs} MS` : "--"}</b></div><div><span>RIVAL</span><b>${opponent?.falseStart ? "EARLY" : opponent ? `${opponent.reactionMs} MS` : "--"}</b></div><div><span>ROOM</span><b>${room.code}</b></div></section>`);
}

function modeOptions(selected: MultiplayerGameMode) {
  return `<option value="original-quick-draw" ${selected === "original-quick-draw" ? "selected" : ""}>QUICK DRAW</option><option value="word-duel" ${selected === "word-duel" ? "selected" : ""}>WORD DUEL</option><option value="trail-trace" ${selected === "trail-trace" ? "selected" : ""}>TRAIL TRACE</option><option value="bottle-shot" ${selected === "bottle-shot" ? "selected" : ""}>BOTTLE SHOT</option><option value="rock-paper-scissors" ${selected === "rock-paper-scissors" ? "selected" : ""}>ROCK PAPER SCISSORS</option><option value="showdown-series" ${selected === "showdown-series" ? "selected" : ""}>SHOWDOWN SERIES</option>`;
}

function multiplayerView() {
  if (!multiplayer.isConfigured()) return layout(`<section class="page-header"><p class="eyebrow">TWO GUNSLINGERS. ONE STREET.</p><h1>Multiplayer</h1><p>Invite a friend to a live lobby, then ready up for the next duel.</p></section><section class="lobby"><div class="lobby-error" role="alert">SUPABASE CONFIGURATION REQUIRED</div><p>Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> to your environment, then redeploy. See <code>.env.example</code> and README.md for setup.</p></section>`);
  const room = multiplayerRoom;
  const isHost = room?.hostId === multiplayerUserId;
  const ownReady = isHost ? room?.roundState.hostReady : room?.roundState.guestReady;
  const disabled = multiplayerBusy ? "disabled" : "";
  const hostLabel = room ? (isHost ? `${escapeHtml(profile.displayName)} (HOST)` : escapeHtml(room.roundState.hostName ?? "HOST CONNECTED")) : "YOUR SEAT";
  const guestLabel = room?.guestId ? (isHost ? escapeHtml(room.roundState.guestName ?? "GUEST CONNECTED") : escapeHtml(profile.displayName)) : "OPEN SEAT";
  const transportLabel = multiplayer.transportStatus() === "connected" ? "RIVAL LINK READY" : multiplayer.transportStatus() === "connecting" ? "CONNECTING TO RIVAL" : multiplayer.transportStatus() === "unavailable" ? "ONLINE ROOM READY" : "ONLINE ROOM READY";
  const turnLabel = ({ "not-configured": "CASUAL CONNECTION", "invalid-url": "CASUAL CONNECTION", "ticket-required": "CASUAL CONNECTION", requesting: "CHECKING CONNECTION", "relay-ready": "CONNECTION READY", "ticket-rejected": "CASUAL CONNECTION", unavailable: "CASUAL CONNECTION", "invalid-response": "CASUAL CONNECTION" } as const)[multiplayer.turnStatus()];
  const message = multiplayerNotice || (room ? (room.status === "ready" ? `Both gunslingers are ready. ${transportLabel}.` : room.guestId ? `Both players must ready up. ${transportLabel}.` : "Share this code with your opponent, then wait for them to join.") : "Create a private room or join your friend's code. Anonymous sign-in happens automatically.");
  const searchSeconds = quickMatchStartedAt ? Math.floor((Date.now() - quickMatchStartedAt) / 1000) : 0;
  const quickMessage = quickMatchNotice || (quickMatchStatus === "searching" ? `Searching for a ${quickMatchMode.replaceAll("-", " ")} rival. Your place is held while this screen is open.` : quickMatchStatus === "matched" ? "Match found. Your duel room is ready." : "Choose a mode, then search the public Quick Game queue.");
  const roomControls = room
    ? `<div class="lobby-controls"><button class="primary" id="ready-room" ${disabled}>${ownReady ? "NOT READY" : "READY UP"}</button><button class="outline" id="leave-room" ${disabled}>LEAVE ROOM</button></div><p class="lobby-message" aria-live="polite">${message}</p>`
    : `<div class="queue-tabs" role="tablist"><button data-queue="casual" aria-selected="${queueKind === "casual"}">CASUAL</button><button data-queue="ranked" aria-selected="${queueKind === "ranked"}">RANKED</button></div>${queueKind === "ranked" ? `<section class="ranked-notice"><p class="eyebrow">AUTHORITATIVE PLAY</p><h2>RANKED IS NOT LIVE</h2><p>Ranked requires a deployed authority service, verified player identity, and server-timed action validation. This client has no configured competitive endpoint, so it will not place or simulate ranked matches.</p><small>Authority URL: ${authority.url ? "configured, but ranked client integration is intentionally disabled" : "not configured"}.</small></section>` : `<section class="quick-match" data-searching="${quickMatchStatus === "searching"}"><div><p class="eyebrow">CASUAL QUICK GAME</p><h2>${quickMatchStatus === "searching" ? "FINDING A RIVAL" : "PICK A STREET"}</h2></div><div class="quick-match-controls"><label>DUEL MODE<select id="quick-match-mode" ${disabled || quickMatchStatus === "searching" ? "disabled" : ""}>${modeOptions(quickMatchMode)}</select></label><button class="primary" id="quick-game" ${quickMatchStatus === "searching" ? "disabled" : disabled}>${quickMatchStatus === "searching" ? "SEARCHING" : "QUICK GAME"}</button><button class="outline" id="cancel-search" ${quickMatchStatus === "idle" ? "disabled" : disabled}>CANCEL SEARCH</button></div><div class="queue-readout"><span>MODE <b>${quickMatchMode.replaceAll("-", " ").toUpperCase()}</b></span><span>SEARCH TIME <b>${String(Math.floor(searchSeconds / 60)).padStart(2, "0")}:${String(searchSeconds % 60).padStart(2, "0")}</b></span><span>LINK <b>${transportLabel.replace("PEER LINK ", "")}</b></span></div><p class="quick-match-status" data-status="${quickMatchStatus}" aria-live="polite">${quickMatchStatus.toUpperCase()} · ${quickMessage}</p></section><section class="private-room"><p class="eyebrow">PRIVATE ROOM</p><p>Keep it practical: create a code for a friend, or join theirs.</p><div class="lobby-controls"><button class="primary" id="create-room" ${disabled}>CREATE ROOM</button><label>DUEL MODE<select id="room-mode" ${disabled}>${modeOptions("original-quick-draw")}</select></label></div><div class="lobby-controls"><label>ROOM CODE<input id="room-code" maxlength="6" autocomplete="off" placeholder="ABC123" ${disabled} /></label><button class="outline" id="join-room" ${disabled}>JOIN ROOM</button></div></section><p class="lobby-message" aria-live="polite">${message}</p>`}`;
  return layout(`<section class="page-header"><p class="eyebrow">TWO GUNSLINGERS. ONE STREET.</p><h1>Multiplayer</h1><p>Invite a friend with a room code or let Casual Quick Game look for your next rival.</p></section><section class="lobby"><div class="lobby-status">${room ? `ROOM ${room.code} · ${room.status.toUpperCase()}` : "CASUAL LOBBY"}</div><div class="connection-badge" data-transport="${multiplayer.transportStatus()}">${transportLabel}</div><div class="authority-badge" data-turn-status="${multiplayer.turnStatus()}">${turnLabel}</div><p class="authority-note">Your duel uses the best available connection. Create a room for a friend or search Casual Quick Game.</p><div class="slots"><div><span>PLAYER ONE</span><b>${hostLabel}</b><small>${room?.roundState.hostReady ? "READY" : "WAITING"}</small></div><div><span>PLAYER TWO</span><b>${guestLabel}</b><small>${room?.roundState.guestReady ? "READY" : "WAITING"}</small></div></div>${roomControls}</section>`);
}

function howToView() {
  return layout(`<section class="page-header"><p class="eyebrow">KNOW THE RULES</p><h1>How to Play</h1><p>Three original versus-AI duels, plus their shared-path multiplayer counterparts.</p></section><section class="rules"><article><b>01</b><h2>Original Quick Draw</h2><p>After <strong>DRAW!</strong>, click, tap, or press Space once to shoot. Your reaction time races Ash's.</p></article><article><b>02</b><h2>Word Duel</h2><p>After a random wait, type the displayed <strong>SHOOT</strong>, <strong>DRAW</strong>, or <strong>POW</strong> exactly and press Enter.</p></article><article><b>03</b><h2>Trail Trace</h2><p>Press and hold on the left marker, follow the glowing path, then release. Score blends how far you travel and how closely you stay on line.</p></article></section>`);
}


function resultPanel() {
  const shared = multiplayerRoom?.status === "playing" ? multiplayerRoom.roundState.round : undefined;
  const isHost = multiplayerRoom?.hostId === multiplayerUserId;
  const winner = shared?.winner;
  const outcome = winner ? winner === "tie" ? "tie" : winner === (isHost ? "host" : "guest") ? "win" : "loss" : round.result?.outcome;
  if (!outcome) return "";
  const activeMode = shared?.gameMode ?? (shared ? multiplayerRoom!.mode : round.mode);
  if (activeMode === "rock-paper-scissors") return "";
  const result = round.result;
  const mine = shared ? (isHost ? shared.hostAction : shared.guestAction) : undefined;
  const rival = shared ? (isHost ? shared.guestAction : shared.hostAction) : undefined;
  const mineScore = mine?.score ?? (shared ? undefined : round.mode === "trail-trace" || round.mode === "bottle-shot" ? round.playerScore : result?.reactionMs);
  const rivalScore = rival?.score ?? result?.opponentReactionMs;
  const timed = round.mode === "original-quick-draw" || round.mode === "word-duel" || round.mode === "ghost-challenge";
  const series = mode === "showdown-series" || multiplayerRoom?.mode === "showdown-series";
  const next = shared ? (canStartMultiplayerRound() && !shared.matchWinner ? `<button id="result-next" class="primary big" data-autofocus>NEXT ROUND</button>` : "") : `<button id="result-rematch" class="primary big" data-autofocus>${series ? "NEXT ROUND" : "REMATCH"}</button>`;
  const returnAction = shared ? `<button id="result-return" class="outline">RETURN TO LOBBY</button>` : `<button id="result-return" class="outline">CHANGE MODE</button>`;
  const announcement = series ? outcome === "tie" ? "ROUND TIED" : outcome === "win" ? "ROUND WON" : "ROUND LOST" : outcome === "win" ? "VICTORY" : outcome === "false-start" ? "FALSE START" : outcome === "loss" ? "DEFEAT" : "DRAW";
  const fmt = (value: number | undefined) => value === undefined ? "--" : `${value}${timed ? " MS" : ""}`;
  const dailyBlock = dailyShare && !shared ? `<div class="daily-share-box"><pre class="share-preview">${escapeHtml(dailyShare)}</pre><button id="daily-share" class="primary">SHARE DAILY</button></div>` : "";
  const scoreShare = !shared && !dailyShare && outcome === "win" ? `<button id="score-share" class="outline">SHARE</button>` : "";
  return `${dailyBlock}<section class="result-panel" data-outcome="${outcome}"><div class="result-head"><p class="eyebrow">${activeMode.replaceAll("-", " ").toUpperCase()}</p><h2>${announcement}</h2></div><div class="result-metrics"><span>YOU <b>${outcome === "false-start" && !shared ? "EARLY" : !shared && timed && mineScore === undefined ? "NO SHOT" : fmt(mineScore)}</b></span><span>RIVAL <b>${!shared && result?.opponentNoShot ? "NO SHOT" : fmt(rivalScore)}</b></span><span>${t("STREAK")} <b>${profile.winStreak}</b></span></div><div class="duel-actions">${next}${returnAction}${scoreShare}</div><p class="key-hint">${hint("ENTER OR SPACE · ESC TO CHANGE MODE", "", `${glyph("a")} ${series ? "NEXT" : "REMATCH"} · ${glyph("b")} CHANGE MODE`)}</p></section>`;
}
let lastRenderedPage: Page | undefined;
// A new canvas begins with an empty line. While a player draws, the page only changes when his trail is gone from it
// or closed. Whatever else is new, such as the score of his rival, waits until he lets go.
const trailTag = (view: string) => view.match(/<canvas id="trail-canvas"[^>]*>/)?.[0];
let drawnTrail: string | undefined;
let trailWaits = false;

function render() {
  countSeriesWin();
  if (traceDrawing && page === "game" && drawnTrail && trailTag(gameView()) === drawnTrail) { trailWaits = true; return; }
  trailWaits = false;
  const focusKey = lastRenderedPage === page && !(page === "game" && document.activeElement === clicked) ? currentFocusKey() : undefined;
  const hadResultPanel = Boolean(root.querySelector(".result-panel"));
  lastRenderedPage = page;
  const wordValue = root.querySelector<HTMLInputElement>("#word-input")?.value;
  const view = page === "home" ? homeView() : page === "mode-select" ? modeSelectView() : page === "game" ? gameView() : page === "multiplayer" ? multiplayerView() : page === "profile" ? profileView() : page === "leaderboard" ? layout(leaderboardBody(boardState())) : page === "daily" ? dailyView() : page === "stats" ? layout(statsBody(siteStats)) : howToView();
  root.innerHTML = view; drawnTrail = trailTag(view);
  if (page === "multiplayer") root.querySelector(".authority-note")?.insertAdjacentHTML("afterend", `<section class="private-room arena-card"><p class="eyebrow">IRON YARD</p><h2>5V5 ROOMS WITH FRIENDS</h2><p>${import.meta.env.VITE_ARENA_SERVER_URL ? "Make a room, share the code or invite link, and play bomb defusal or deathmatch with friends. Bots fill the empty slots." : "Iron Yard needs the separately deployed WebSocket server before private 1v1 rooms can connect."}</p><button id="enter-arena-multiplayer" class="primary">OPEN IRON YARD</button></section>`);
  if (page === "game" && (mode === "showdown-series" || multiplayerRoom?.mode === "showdown-series")) {
    const shared = multiplayerRoom?.roundState.round;
    const hostView = multiplayerRoom?.hostId === multiplayerUserId;
    const mine = shared ? hostView ? shared.seriesHostWins ?? 0 : shared.seriesGuestWins ?? 0 : seriesPlayerWins;
    const rival = shared ? hostView ? shared.seriesGuestWins ?? 0 : shared.seriesHostWins ?? 0 : seriesOpponentWins;
    const fallbackMode: DirectGameMode | undefined = round.mode === "word-duel" || round.mode === "trail-trace" || round.mode === "bottle-shot" || round.mode === "rock-paper-scissors" ? round.mode : undefined;
    const gameMode = shared?.gameMode ?? (round.mode === "original-quick-draw" ? seriesNextMode : fallbackMode);
    if (gameMode && !seriesPresentation && !((mine === 3 || rival === 3))) root.querySelector(".masthead")?.insertAdjacentHTML("afterend", seriesHud(gameMode, mine, rival, shared?.seriesRound ?? round.number, shared?.startAt ? Math.max(0, Math.ceil((Date.parse(shared.startAt) - Date.now()) / 1000)) : undefined, multiplayerRoom ? seriesControllerLabel(multiplayerRoom) : "ASH DEALS THE NEXT TEST"));
    root.querySelector(".scoreboard")?.insertAdjacentHTML("afterbegin", `<div><span>SHOWDOWN SERIES</span><b>${mine} - ${rival} / FIRST TO 3</b></div>`);
  }
  if (page === "game") {
    const panel = resultPanel();
    const dock = root.querySelector(".dock");
    if (panel && !hadResultPanel) resultShownAt = performance.now();
    if (panel && dock) dock.insertAdjacentHTML("afterbegin", panel);
    else if (panel) root.querySelector(".site-shell > section")?.insertAdjacentHTML("afterend", panel);
  }
  if (page === "how-to") {
    const intro = root.querySelector(".page-header > p:last-child");
    if (intro) intro.textContent = "Six original versus-AI duels, including one personal Ghost Challenge, shared multiplayer counterparts, and a live 1v1 arena.";
    root.querySelector(".rules")?.insertAdjacentHTML("beforeend", `<article><b>04</b><h2>Bottle Shot</h2><p>For 30 seconds, six bottles appear every 1.5 seconds. Green and blue are <strong>+10</strong>; red bottles and shots that miss an active bottle are <strong>-10</strong>.</p></article>`);
    root.querySelector(".rules")?.insertAdjacentHTML("beforeend", `<article><b>05</b><h2>Rock Paper Scissors</h2><p>Choose simultaneously. Rock beats Scissors, Scissors beats Paper, and Paper beats Rock. First to three round wins takes the match.</p></article>`);
    root.querySelector(".rules")?.insertAdjacentHTML("beforeend", `<article class="ghost-card"><b>06</b><h2>Beat Your Best / Ghost Challenge</h2><p>Wait for <strong>DRAW!</strong>, then shoot once. Your target is your saved fastest Ghost reaction; beat it to win and set a new record. Before your first win, beat the labeled <strong>${ghostStarterTargetMs} MS STARTER TARGET</strong>, which becomes your record after success. Early shots are false starts.</p></article>`);
    root.querySelector(".rules")?.insertAdjacentHTML("beforeend", `<article class="series-card"><b>07</b><h2>Showdown Series</h2><p>First to three wins takes the street. Each round reveals one random direct duel before the bell; in multiplayer, the prior-round winner deals next, while a tie returns that control to the host.</p></article>`);
    root.querySelector(".rules")?.insertAdjacentHTML("beforeend", `<article class="arena-card"><b>08</b><h2>Iron Yard</h2><p>A live 1v1 arena. Create or join a room, move with <strong>WASD</strong> or arrow keys, aim with the pointer, fire with click or the visible button, and reload with <strong>R</strong>.</p></article>`);
  }
  root.querySelectorAll<HTMLElement>("[data-page]").forEach(button => button.addEventListener("click", () => nav(button.dataset.page as Page)));
  root.querySelectorAll<HTMLElement>("[data-mode]").forEach(button => button.addEventListener("click", () => { mode = button.dataset.mode as GameMode; render(); }));
  root.querySelectorAll("#sound-toggle").forEach(b => b.addEventListener("click", () => { toggleMuted(); setAudio({ muted: isMuted() }); window.dispatchEvent(new Event("hn:mute-changed")); render(); }));
  root.querySelectorAll("#music-toggle").forEach(b => b.addEventListener("click", () => { toggleMusic(); render(); }));
  root.querySelectorAll<HTMLButtonElement>("[data-rps-choice]").forEach(button => button.addEventListener("click", () => chooseRps(button.dataset.rpsChoice as RpsChoice)));
  root.querySelectorAll<HTMLElement>("[data-ai-difficulty]").forEach(button => button.addEventListener("click", () => { aiDifficulty = button.dataset.aiDifficulty as AiDifficulty; render(); }));
  root.querySelector("#start-ai-duel")?.addEventListener("click", () => nav("game"));
  root.querySelector("#shot-button")?.addEventListener("click", () => takeAction(!mobileQuickDrawWaiting()));
  // Mouse/touch shots are handled on pointerdown by the persistent listener below; click only serves keyboard activation.
  root.querySelectorAll<HTMLButtonElement>("[data-bottle-id]").forEach(button => button.addEventListener("click", event => { event.stopPropagation(); if (event.detail !== 0) return; const r = button.getBoundingClientRect(); fireBottleShot(r.left + r.width / 2, r.top + r.height / 2, false); }));
  const bottleRange = root.querySelector<HTMLElement>(".bottle-range"); if (bottleRange) bindParallax(bottleRange);
  root.querySelector<HTMLFormElement>("#word-form")?.addEventListener("submit", event => { event.preventDefault(); submitWord(); });
  root.querySelector("#create-room")?.addEventListener("click", () => void createRoom());
  root.querySelector("#join-room")?.addEventListener("click", () => void joinRoom());
  root.querySelector("#ready-room")?.addEventListener("click", () => void toggleReady());
  root.querySelector("#leave-room")?.addEventListener("click", () => void leaveRoom());
  root.querySelector("#leave-duel")?.addEventListener("click", () => void leaveRoom());
  root.querySelector("#next-round")?.addEventListener("click", () => void startMultiplayerRound());
  root.querySelector("#result-next")?.addEventListener("click", () => void startMultiplayerRound());
  // Guard against the shot that ended the round also firing the freshly focused REMATCH button.
  root.querySelector("#result-rematch")?.addEventListener("click", () => { if (performance.now() - resultShownAt < 450) return; dailyActive = false; dailyShare = undefined; if (mode === "showdown-series") startSeriesRound(); else beginRound(); });
  root.querySelector("#series-begin")?.addEventListener("click", startSeriesRound);
  root.querySelector("#series-rematch")?.addEventListener("click", () => multiplayerRoom?.status === "playing" ? void rematchMultiplayerSeries() : rematchSeries());
  root.querySelector("#series-return")?.addEventListener("click", () => multiplayerRoom?.status === "playing" ? void leaveRoom() : nav("mode-select"));
  root.querySelector("#result-return")?.addEventListener("click", () => multiplayerRoom?.status === "playing" ? void leaveRoom() : nav("mode-select"));
  root.querySelector("#quick-game")?.addEventListener("click", () => void startQuickMatch());
  root.querySelector("#enter-arena-multiplayer")?.addEventListener("click", () => { mode = "arena-skirmish"; nav("game"); });
  root.querySelector("#cancel-search")?.addEventListener("click", () => void cancelQuickMatch());
  root.querySelectorAll<HTMLButtonElement>("[data-queue]").forEach(button => button.addEventListener("click", () => { queueKind = button.dataset.queue as "casual" | "ranked"; render(); }));
  root.querySelector<HTMLFormElement>("#profile-form")?.addEventListener("submit", event => { event.preventDefault(); const input = root.querySelector<HTMLInputElement>("#display-name"); profile.displayName = input?.value.trim().replace(/\s+/g, " ").slice(0, 24) || "Unnamed Drifter"; saveProfile(); void saveCloudProfile(profile.displayName, cloud.profile()?.avatar_color ?? avatarColor); render(); });
  root.querySelector("#fullscreen-toggle")?.addEventListener("click", toggleFullscreen);
  root.querySelector("#home-iron-yard")?.addEventListener("click", () => { mode = "arena-skirmish"; nav("game"); });
  root.querySelector(".stage")?.addEventListener("click", event => {
    if (event.target instanceof Element && event.target.closest("button, input, form, a")) return;
    const live = multiplayerRoom?.status === "playing";
    if (live) { const shared = multiplayerRoom!.roundState.round; if ((shared?.gameMode ?? multiplayerRoom!.mode) === "original-quick-draw" && multiplayerSignal?.roundId === shared?.id) takeAction(); return; }
    if ((round.mode === "original-quick-draw" || round.mode === "ghost-challenge") && (round.phase === "draw" || round.phase === "waiting")) takeAction(true);
  });
  root.querySelector("#arena-return")?.addEventListener("click", () => nav("mode-select"));
  const canvas = root.querySelector<HTMLCanvasElement>("#trail-canvas");
  if (canvas) setupTrailCanvas(canvas);
  bindSiteControls();
  if (page === "game" && mode === "arena-skirmish" && arenaModule) arenaModule.mountArena(result => {
    recordResult("arena-skirmish", result.won ? "win" : "loss");
    const note = root.querySelector<HTMLElement>(".arena-local-note");
    if (note) note.textContent = `${result.won ? "Victory" : "Defeat"}: ${result.accuracy}% accuracy, ${result.eliminations} elimination.`;
  });
  updateClipButton();
  restoreFocus(focusKey, wordValue);
  if ((round.mode === "word-duel" && round.phase === "word") || (multiplayerRoom?.status === "playing" && multiplayerRoom.mode === "word-duel" && multiplayerSignal?.roundId === multiplayerRoom.roundState.round?.id)) window.setTimeout(() => root.querySelector<HTMLInputElement>("#word-input")?.focus(), 0);
}


function setupTrailCanvas(canvas: HTMLCanvasElement) {
  const seed = Number(canvas.dataset.seed ?? 0);
  const trail = createTrail(seed);
  const disabled = canvas.dataset.disabled === "true";
  const context = canvas.getContext("2d");
  if (!context) return;
  // A mounted canvas always represents a fresh round, never the prior trace.
  tracePoints = [];
  traceDrawing = false;
  padCursor = { ...trail[0]! };
  trailArmed = false;
  const redraw = () => drawTrailCanvas(context, canvas.clientWidth, canvas.clientHeight, trail, tracePoints, disabled);
  const resize = () => {
    const bounds = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(bounds.width * ratio));
    canvas.height = Math.max(1, Math.round(bounds.height * ratio));
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    redraw();
  };
  resize();
  const toPoint = (event: PointerEvent): TrailPoint => {
    const bounds = canvas.getBoundingClientRect();
    return { x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)), y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height)) };
  };
  const begin = (point: TrailPoint) => { if (disabled) return; if (Math.hypot((point.x - trail[0]!.x) * canvas.clientWidth, (point.y - trail[0]!.y) * canvas.clientHeight) > 44) { traceNotice = "Start on the START marker at the left, then ride the trail."; multiplayerNotice = traceNotice; const note = root.querySelector<HTMLElement>(".trace-game .game-prompt, .trace-heading p"); if (note) note.textContent = traceNotice; return; } traceStartedAt = performance.now(); traceTeleported = false; traceNotice = ""; tracePoints = [point]; traceDrawing = true; redraw(); };
  const move = (point: TrailPoint) => { if (!traceDrawing || disabled) return; const last = tracePoints[tracePoints.length - 1]; if (last && Math.hypot(point.x - last.x, point.y - last.y) > 0.3) traceTeleported = true; tracePoints.push(point); redraw(); };
  const complete = () => { judge(); if (trailWaits) render(); };
  const judge = () => {
    if (!traceDrawing || disabled) return;
    traceDrawing = false;
    // A tap or a press that never moved is not an attempt; just reset quietly.
    if (tracePoints.length < 3) { tracePoints = []; redraw(); return; }
    const tooFast = traceTooFast(tracePoints, performance.now() - traceStartedAt);
    if (traceTeleported || tooFast) { traceNotice = traceTeleported ? "The trace jumped — keep your finger or mouse on the trail the whole way." : "Too fast to be a hand on the trail. Ride it, don't fling it."; multiplayerNotice = traceNotice; tracePoints = []; render(); return; }
    const result = scoreTrail(tracePoints, trail);
    if (!isValidTrailScore(result)) { traceNotice = result.progress < 100 ? `So close — you stopped at ${result.progress}% of the trail. Ride it all the way onto the flag, then let go.` : `Too wild — ${result.accuracy}% accuracy. Stay within the dusty band (55% or better) and try again.`; multiplayerNotice = traceNotice; tracePoints = []; sfx("thud"); if (page === "game") render(); return; }
    sfx("whoosh");
    if (multiplayerRoom?.status === "playing") void submitTrailScore(result);
    else finishTrail(result);
  };
  trailControl = { begin, move, complete, redraw, disabled };
  canvas.onpointerdown = event => { if (disabled) return; event.preventDefault(); canvas.setPointerCapture(event.pointerId); traceByPad = false; begin(toPoint(event)); };
  canvas.onpointermove = event => { if (traceDrawing) move(toPoint(event)); };
  canvas.onpointerup = complete;
  canvas.onpointercancel = complete;
  window.addEventListener("resize", resize, { once: true });
}

function drawTrailCanvas(context: CanvasRenderingContext2D, width: number, height: number, trail: TrailPoint[], points: TrailPoint[], disabled = false) {
  context.clearRect(0, 0, width, height);
  // Survey-map backdrop: faint contour rings and a grid, all procedural.
  context.save();
  context.strokeStyle = "rgba(233, 205, 160, .05)"; context.lineWidth = 1;
  for (let x = 0; x < width; x += 32) { context.beginPath(); context.moveTo(x, 0); context.lineTo(x, height); context.stroke(); }
  for (let y = 0; y < height; y += 32) { context.beginPath(); context.moveTo(0, y); context.lineTo(width, y); context.stroke(); }
  context.strokeStyle = "rgba(233, 140, 70, .07)";
  [[.22, .25], [.7, .78], [.86, .2]].forEach(([cx, cy]) => { for (let r = 18; r < 120; r += 16) { context.beginPath(); context.ellipse(cx! * width, cy! * height, r * 1.5, r, .3, 0, Math.PI * 2); context.stroke(); } });
  context.restore();
  const line = (path: TrailPoint[], color: string, size: number, dash: number[] = []) => {
    if (!path.length) return;
    context.beginPath(); context.moveTo(path[0]!.x * width, path[0]!.y * height);
    path.slice(1).forEach(point => context.lineTo(point.x * width, point.y * height));
    context.setLineDash(dash); context.strokeStyle = color; context.lineWidth = size; context.lineCap = "round"; context.lineJoin = "round"; context.stroke(); context.setLineDash([]);
  };
  const band = Math.max(18, Math.min(width, height) * .09);
  line(trail, "rgba(214, 120, 52, .16)", band);
  line(trail, "rgba(240, 190, 120, .75)", 3, [2, 9]);
  const start = trail[0]!, end = trail[trail.length - 1]!;
  context.beginPath(); context.arc(start.x * width, start.y * height, 13, 0, Math.PI * 2); context.fillStyle = "#e9dcc4"; context.fill();
  context.beginPath(); context.arc(start.x * width, start.y * height, 20, 0, Math.PI * 2); context.strokeStyle = "rgba(233, 220, 196, .4)"; context.lineWidth = 2; context.stroke();
  context.fillStyle = "#e9dcc4"; context.fillRect(end.x * width - 1.5, end.y * height - 30, 3, 30);
  context.beginPath(); context.moveTo(end.x * width + 1.5, end.y * height - 30); context.lineTo(end.x * width + 20, end.y * height - 23); context.lineTo(end.x * width + 1.5, end.y * height - 16); context.fillStyle = "#e0662e"; context.fill();
  context.font = "600 11px ui-monospace, monospace"; context.fillStyle = "rgba(233, 220, 196, .7)"; context.fillText("START", start.x * width - 16, start.y * height + 34);
  line(points, "rgba(255, 120, 60, .35)", 12);
  line(points, "#ff8a4a", 4);
  if (!disabled && document.body.dataset.input === "pad") {
    const x = padCursor.x * width, y = padCursor.y * height;
    context.beginPath(); context.arc(x, y, traceDrawing ? 9 : 12, 0, Math.PI * 2); context.strokeStyle = "#fff1d6"; context.lineWidth = 2.5; context.stroke();
    context.beginPath(); context.moveTo(x - 18, y); context.lineTo(x - 6, y); context.moveTo(x + 6, y); context.lineTo(x + 18, y); context.moveTo(x, y - 18); context.lineTo(x, y - 6); context.moveTo(x, y + 6); context.lineTo(x, y + 18); context.stroke();
  }
}
function listenToRoom() {
  stopRoomSubscription?.();
  multiplayer.onLiveEvent(({ roundId }) => {
    const current = multiplayerRoom?.roundState.round;
    // Peer delivery prompts the host to resolve from its local hint without waiting for a DB subscription.
    if (current?.id === roundId && multiplayerRoom?.hostId === multiplayerUserId && !current.winner) void resolveMultiplayerRound(roundId);
  });
  const session = multiplayerSession;
  stopRoomSubscription = multiplayer.subscribeToRoom(nextRoom => {
    if (session !== multiplayerSession) return;
    multiplayerRoom = nextRoom;
    if (!nextRoom) multiplayerNotice = "The host left the room.";
    if (nextRoom?.status === "ready" && canStartMultiplayerRound(nextRoom)) void startMultiplayerRound();
    if (nextRoom?.status === "playing" && nextRoom.roundState.round) {
      const finished = nextRoom.roundState.round;
      if (finished.winner && finished.winner !== "tie" && !recordedMultiplayerRounds.has(finished.id)) {
        recordedMultiplayerRounds.add(finished.id);
        recordResult(finished.gameMode ?? nextRoom.mode, finished.winner === (nextRoom.hostId === multiplayerUserId ? "host" : "guest") ? "win" : "loss");
      }
      syncMultiplayerRound(nextRoom.roundState.round);
      if (page !== "game") { mode = nextRoom.mode; page = "game"; }
      if (nextRoom.hostId === multiplayerUserId && (nextRoom.roundState.round.hostAction || nextRoom.roundState.round.guestAction) && !nextRoom.roundState.round.winner) void resolveMultiplayerRound(nextRoom.roundState.round.id);
    }
    if (page === "multiplayer" || page === "game") render();
  }, message => { if (session !== multiplayerSession) return; multiplayerNotice = message; if (page === "multiplayer") render(); });
}
async function roomAction(action: () => Promise<void>) {
  multiplayerBusy = true; multiplayerNotice = ""; render();
  try { await action(); } catch (error) { multiplayerNotice = error instanceof Error ? error.message : "Unable to update the room."; }
  finally { multiplayerBusy = false; if (page === "multiplayer" || page === "game") render(); }
}
function createRoom() {
  const selectedMode = root.querySelector<HTMLSelectElement>("#room-mode")?.value as MultiplayerGameMode | undefined;
  return roomAction(async () => { multiplayerUserId = await multiplayer.authenticate(); multiplayerRoom = await multiplayer.createRoom(selectedMode); multiplayerRoom = await multiplayer.setDisplayName(profile.displayName); multiplayerNotice = `Room ${multiplayerRoom.code} created. Share the code with your opponent.`; listenToRoom(); });
}
function joinRoom() {
  const code = root.querySelector<HTMLInputElement>("#room-code")?.value ?? "";
  return roomAction(async () => { multiplayerUserId = await multiplayer.authenticate(); multiplayerRoom = await multiplayer.joinRoom(code); multiplayerRoom = await multiplayer.setDisplayName(profile.displayName); multiplayerNotice = `Joined room ${multiplayerRoom.code}. Ready up when you are set.`; listenToRoom(); });
}
function toggleReady() { return roomAction(async () => {
  multiplayerRoom = await multiplayer.setReady(!(multiplayerRoom?.hostId === multiplayerUserId ? multiplayerRoom?.roundState.hostReady : multiplayerRoom?.roundState.guestReady));
  if (multiplayerRoom.status === "ready" && canStartMultiplayerRound(multiplayerRoom)) void startMultiplayerRound();
}); }
function resetMultiplayerState() {
  multiplayerSession++;
  clearTimers();
  stopRoomSubscription?.(); stopRoomSubscription = undefined;
  stopQuickMatchSubscription?.(); stopQuickMatchSubscription = undefined;
  multiplayerRoom = null;
  multiplayerUserId = null;
  multiplayerActionBusy = false;
  sharedStartPending = false;
  multiplayerSignal = undefined;
  quickMatchStatus = "idle";
  quickMatchStartedAt = undefined;
  window.clearInterval(quickMatchTimer);
  quickMatchNotice = "";
}
function leaveRoom() {
  if (multiplayerBusy) return;
  return roomAction(async () => {
    try { await multiplayer.leaveRoom(); }
    finally {
      // A failed room mutation must not trap either player on the result screen.
      resetMultiplayerState();
      multiplayerNotice = "You left the room.";
      page = "multiplayer";
    }
  });
}
function acceptQuickMatch(nextRoom: Room) {
  multiplayerRoom = nextRoom;
  quickMatchStatus = "matched";
  quickMatchStartedAt = undefined;
  window.clearInterval(quickMatchTimer);
  quickMatchNotice = `Matched in room ${nextRoom.code}. Ready up when you are set.`;
  stopQuickMatchSubscription?.();
  stopQuickMatchSubscription = undefined;
  listenToRoom();
}
async function restoreQuickMatch() {
  if (!multiplayer.isConfigured() || multiplayerRoom || quickMatchStatus === "matched") return;
  try {
    multiplayerUserId ??= await multiplayer.authenticate();
    const restored = await multiplayer.restoreQuickMatch();
    if (!restored) return;
    quickMatchMode = restored.mode as MultiplayerGameMode;
    if (restored.room) { acceptQuickMatch(restored.room); if (page === "multiplayer") render(); return; }
    quickMatchStatus = "searching";
    quickMatchStartedAt ??= Date.now();
    quickMatchNotice = "Search restored. Looking for a gunslinger in your selected mode...";
    if (!stopQuickMatchSubscription) {
      stopQuickMatchSubscription = multiplayer.subscribeToQuickMatch(acceptQuickMatch, message => {
        quickMatchStatus = "error"; quickMatchNotice = message; if (page === "multiplayer") render();
      });
    }
    if (page === "multiplayer") render();
  } catch (error) {
    quickMatchStatus = "error";
    quickMatchNotice = error instanceof Error ? error.message : "Unable to restore Quick Game search.";
    if (page === "multiplayer") render();
  }
}
function startQuickMatch() {
  quickMatchMode = root.querySelector<HTMLSelectElement>("#quick-match-mode")?.value as MultiplayerGameMode ?? quickMatchMode;
  return roomAction(async () => {
    try {
      multiplayerUserId = await multiplayer.authenticate();
      quickMatchStatus = "searching"; quickMatchStartedAt = Date.now(); quickMatchNotice = "";
      window.clearInterval(quickMatchTimer);
      quickMatchTimer = window.setInterval(() => { if (page === "multiplayer" && quickMatchStatus === "searching") render(); }, 1_000);
      stopQuickMatchSubscription?.();
      stopQuickMatchSubscription = multiplayer.subscribeToQuickMatch(nextRoom => { acceptQuickMatch(nextRoom); if (page === "multiplayer") render(); }, message => { quickMatchStatus = "error"; quickMatchNotice = message; if (page === "multiplayer") render(); });
      const nextRoom = await multiplayer.requestQuickMatch(quickMatchMode);
      if (nextRoom) acceptQuickMatch(nextRoom);
    } catch (error) {
      quickMatchStatus = "error";
      quickMatchNotice = error instanceof Error ? error.message : "Unable to start Quick Game.";
    }
  });
}
function cancelQuickMatch() {
  return roomAction(async () => {
    const nextRoom = await multiplayer.cancelQuickMatch();
    stopQuickMatchSubscription?.(); stopQuickMatchSubscription = undefined;
    if (nextRoom) acceptQuickMatch(nextRoom);
    else { quickMatchStatus = "idle"; quickMatchStartedAt = undefined; window.clearInterval(quickMatchTimer); quickMatchNotice = "Search cancelled."; }
  });
}

function canStartMultiplayerRound(room = multiplayerRoom) {
  if (!room) return false;
  const prior = room.roundState.round;
  const controller = room.mode === "showdown-series" && prior?.winner ? prior.nextRoundHost ?? room.hostId : room.hostId;
  return controller === multiplayerUserId;
}
function sleep(ms: number) { return new Promise<void>(resolve => window.setTimeout(resolve, ms)); }

async function startMultiplayerRound() {
  const room = multiplayerRoom;
  if (!room || !canStartMultiplayerRound(room) || !room.guestId || !room.roundState.hostReady || !room.roundState.guestReady || (room.status !== "ready" && !room.roundState.round?.winner) || sharedStartPending) return;
  const session = multiplayerSession;
  sharedStartPending = true;
  multiplayerActionBusy = false;
  tracePoints = [];
  try {
    if (room.roundState.round?.matchWinner) return;
    // Let an in-flight peer handshake settle briefly; database fallback still gets a padded shared start.
    const settleUntil = Date.now() + 1_200;
    while (multiplayer.transportStatus() === "connecting" && Date.now() < settleUntil) await sleep(100);
    const gameMode: DirectGameMode = room.mode === "showdown-series" ? seriesModes[Math.floor(Math.random() * seriesModes.length)]! : room.mode as DirectGameMode;
    const transportPadMs = multiplayer.transportStatus() === "connected" ? 3_000 : 4_500;
    const startAt = new Date(Date.now() + (gameMode === "trail-trace" || gameMode === "bottle-shot" || gameMode === "rock-paper-scissors" ? transportPadMs : transportPadMs + randomBetween(settings.minWaitMs, settings.maxWaitMs))).toISOString();
    const shared: MultiplayerRound = {
      id: crypto.randomUUID(),
      startAt,
      ...(room.mode === "showdown-series" || gameMode === "rock-paper-scissors" ? { ...(room.mode === "showdown-series" ? { gameMode } : {}), seriesHostWins: room.roundState.round?.seriesHostWins ?? 0, seriesGuestWins: room.roundState.round?.seriesGuestWins ?? 0, seriesRound: (room.roundState.round?.seriesRound ?? 0) + 1 } : {}),
      ...(gameMode === "word-duel" ? { word: randomDuelWord() } : {}),
      ...(gameMode === "trail-trace" ? { pathSeed: crypto.getRandomValues(new Uint32Array(1))[0]! } : {}),
       ...(gameMode === "bottle-shot" ? { targetSeed: crypto.getRandomValues(new Uint32Array(1))[0]!, endAt: new Date(Date.parse(startAt) + bottleRoundMs).toISOString() } : {}),
      ...(gameMode === "rock-paper-scissors" ? { decisionEndsAt: new Date(Date.parse(startAt) + rpsDecisionMs).toISOString() } : {}),
    };
    const nextRoom = await multiplayer.startRound(shared);
    if (session !== multiplayerSession) return;
    multiplayerRoom = nextRoom;
    syncMultiplayerRound(shared);
    mode = room.mode;
    page = "game";
    render();
  } catch (error) {
    if (session !== multiplayerSession) return;
    multiplayerNotice = error instanceof Error ? error.message : "Unable to start the shared round.";
    if (page === "multiplayer" || page === "game") render();
  } finally { if (session === multiplayerSession) sharedStartPending = false; }
}

function syncMultiplayerRound(shared: MultiplayerRound) {
  clearTimers();
  if (multiplayerSignal?.roundId !== shared.id) multiplayerSignal = undefined;
  if ((shared.gameMode ?? multiplayerRoom?.mode) === "rock-paper-scissors" && shared.decisionEndsAt) {
    const decisionEndsAt = Date.parse(shared.decisionEndsAt);
    const refresh = () => {
      const current = multiplayerRoom?.roundState.round;
      if (!current || current.id !== shared.id || current.winner) return;
      if (Date.now() >= decisionEndsAt) {
        const mine = multiplayerRoom?.hostId === multiplayerUserId ? current.hostAction : current.guestAction;
        if (!mine) void sendRpsChoice("rock");
        return;
      }
      if (page === "game") render();
      drawTimer = window.setTimeout(refresh, 250);
    };
    refresh();
    return;
  }
  if ((shared.gameMode ?? multiplayerRoom?.mode) === "bottle-shot" && shared.endAt) {
    if (bottleRoundId !== shared.id) { bottleRoundId = shared.id; bottleScoreTotal = 0; bottleHitIds = new Set(); resetBottleStats(); }
    const refresh = () => {
      if (page === "game" && !shared.winner) bottleSync();
      if (Date.now() >= Date.parse(shared.endAt!)) { void submitBottleScore(); return; }
      drawTimer = window.setTimeout(refresh, bottleNextTick(Date.parse(shared.startAt)));
    };
    drawTimer = window.setTimeout(refresh, Math.max(0, Date.parse(shared.startAt) - Date.now()));
    return;
  }
  // Room action updates must not restart an already rendered reaction clock.
  if (multiplayerSignal?.roundId === shared.id) return;
  const activateSignal = () => {
    const current = multiplayerRoom?.roundState.round;
    if (!current || current.id !== shared.id || current.winner || multiplayerSignal?.roundId === shared.id) return;
    // Render the local signal first; only then start this browser's reaction clock.
    // The clock gets a real start time before anything else runs, so a press can never be measured from 0
    // (that showed page-uptime "reactions" like 95625 ms); it's re-stamped right after the signal is drawn.
    const signal = { roundId: shared.id, at: performance.now() }; multiplayerSignal = signal;
    if ((current.gameMode ?? multiplayerRoom?.mode) === "word-duel") wordChoices = shuffledWords(shared.id); // same order on both screens
    render();
    signal.at = performance.now();
    playSound("signal");
  };
  // Convert the synchronized wall-clock target to this document's monotonic clock once.
  const targetAt = performance.now() + Math.max(0, multiplayer.localStartAt(shared.startAt) - Date.now());
  // Sleep until ~2 frames before the shared instant, then flip the signal inside the animation frame that will be
  // presented closest to it (both screens show DRAW! within half a frame of the synchronized time, not "timer + up
  // to one frame"). A late timer backs up rAF in background/throttled tabs.
  const armSignal = () => {
    const remaining = targetAt - performance.now();
    if (remaining > 40) { drawTimer = window.setTimeout(armSignal, remaining - 34); return; }
    const onFrame = (ts: number) => { if (ts >= targetAt - 8) activateSignal(); else requestAnimationFrame(onFrame); };
    requestAnimationFrame(onFrame);
    drawTimer = window.setTimeout(activateSignal, Math.max(0, remaining) + 60);
  };
  if (!shared.winner) {
    armSignal();
  }
}

async function resolveMultiplayerRound(roundId: string) {
  const session = multiplayerSession;
  try {
    const nextRoom = await multiplayer.resolveRound(roundId);
    if (session === multiplayerSession) {
      multiplayerRoom = nextRoom;
      const shared = nextRoom.roundState.round;
      const reactionRace = (shared?.gameMode ?? nextRoom.mode) === "original-quick-draw" || (shared?.gameMode ?? nextRoom.mode) === "word-duel";
      if (reactionRace && shared && !shared.winner && Boolean(shared.hostAction) !== Boolean(shared.guestAction)) scheduleReactionFallback(roundId);
    }
  } catch (error) {
    if (session === multiplayerSession) multiplayerNotice = error instanceof Error ? error.message : "Unable to resolve the round.";
  }
}
function scheduleReactionFallback(roundId: string) {
  window.setTimeout(() => {
    const current = multiplayerRoom?.roundState.round;
    if (multiplayerRoom?.hostId === multiplayerUserId && current?.id === roundId && !current.winner) {
      void multiplayer.resolveRound(roundId, true).then(next => { multiplayerRoom = next; if (page === "game") render(); }).catch(() => undefined);
    }
  }, 1200);
}

async function sendMultiplayerAction(falseStartAction = false) {
  const room = multiplayerRoom;
  const shared = room?.roundState.round;
  if (!room || !shared || multiplayerActionBusy || shared.winner) return;
  const session = multiplayerSession;
  const isHost = room.hostId === multiplayerUserId;
  if (isHost ? shared.hostAction : shared.guestAction) return;
  multiplayerActionBusy = true;
  render();
  try {
    const signal = multiplayerSignal?.roundId === shared.id ? multiplayerSignal : undefined;
    const rawMs = signal && signal.at > 0 ? Math.max(0, Math.round(performance.now() - signal.at)) : 0;
    // Same anticipation floor as offline: a reaction under 100 ms is a guess, scored as a false start.
    const falseStart = falseStartAction || !signal || ((shared.gameMode ?? room.mode) !== "word-duel" && rawMs < anticipationFloorMs);
    const reactionMs = falseStart ? 0 : rawMs;
    if (!falseStart) gunshotJuice(root);
    multiplayer.sendLiveAction({ roundId: shared.id, reactionMs, falseStart });
    const nextRoom = await multiplayer.submitRoundAction(shared.id, reactionMs, falseStart);
    if (session !== multiplayerSession) return;
    multiplayerRoom = nextRoom;
    if (isHost) await resolveMultiplayerRound(shared.id);
  } catch (error) {
    if (session === multiplayerSession) multiplayerNotice = error instanceof Error ? error.message : "Unable to send your action.";
  } finally {
    if (session === multiplayerSession) {
      multiplayerActionBusy = false;
      if (page === "game") render();
    }
  }
}

async function submitTrailScore(result: { score: number; progress: number; accuracy: number; reachedEnd?: boolean }) {
  const room = multiplayerRoom;
  const shared = room?.roundState.round;
  if (!room || !shared || multiplayerActionBusy || shared.winner) return;
  const isHost = room.hostId === multiplayerUserId;
  multiplayerActionBusy = true;
  render();
  try {
    if (!isValidTrailScore(result)) throw new Error("Finish the trail with a steady line before submitting.");
    multiplayer.sendLiveAction({ roundId: shared.id, reactionMs: 0, falseStart: false, payload: result });
    const nextRoom = await multiplayer.submitRoundAction(shared.id, 0, false, result);
    multiplayerRoom = nextRoom;
    // Trail Trace is resolved only after both score payloads are present.
    if (isHost) await resolveMultiplayerRound(shared.id);
  } catch (error) {
    multiplayerNotice = error instanceof Error ? error.message : "Unable to submit your trail score.";
  } finally {
    multiplayerActionBusy = false;
    if (page === "game") render();
  }
}

function shootBottle(id: number) {
  const live = multiplayerRoom?.status === "playing";
  const seed = live ? multiplayerRoom!.roundState.round!.targetSeed! : round.mode === "bottle-shot" ? round.targetSeed : 0;
  const startAt = live ? Date.parse(multiplayerRoom!.roundState.round!.startAt) : round.mode === "bottle-shot" ? round.startAt! : 0;
  const endAt = live ? Date.parse(multiplayerRoom!.roundState.round!.endAt!) : round.mode === "bottle-shot" ? round.endAt! : 0;
  const now = Date.now();
  const activeWave = Math.floor((now - startAt) / bottleTargetMs);
  const firstActiveId = activeWave * bottlesPerWave;
  // Bottles from the wave that just left the screen still count for a moment: the player saw and shot them.
  // Measured from when the swap was drawn (timers can fire late on a busy phone), not from the scheduled wave edge.
  const inGrace = (performance.now() - bottleSwapAt < bottleGraceMs || now - (startAt + activeWave * bottleTargetMs) < bottleGraceMs) && id >= firstActiveId - bottlesPerWave && id < firstActiveId;
  if (now < startAt || now >= endAt + bottleGraceMs || (!inGrace && (id < firstActiveId || id >= firstActiveId + bottlesPerWave)) || bottleHitIds.has(id)) return false;
  const target = createBottleSchedule(seed)[id];
  if (!target) return false;
  if (!bottleShotReady()) return false;
  bottleHitIds.add(id);
  bottleShots++;
  if (target.kind === "red") bottleStreak = 0; else { bottleGood++; bottleStreak++; bottleBestStreak = Math.max(bottleBestStreak, bottleStreak); }
  bottleScoreTotal += target.kind === "red" ? redBottlePenalty : bottleScore(target.kind);
  if (live) multiplayer.sendLiveAction({ roundId: multiplayerRoom!.roundState.round!.id, reactionMs: 0, falseStart: false, payload: { score: bottleScoreTotal } });
  playSound(target.kind === "red" ? "negative" : "bottle");
  if (!live && round.mode === "bottle-shot") round = { ...round, playerScore: bottleScoreTotal };
  bottleSync();
  return true;
}

function shootBottleMiss() {
  const live = multiplayerRoom?.status === "playing";
  const startAt = live ? Date.parse(multiplayerRoom!.roundState.round!.startAt) : round.mode === "bottle-shot" ? round.startAt! : 0;
  const endAt = live ? Date.parse(multiplayerRoom!.roundState.round!.endAt!) : round.mode === "bottle-shot" ? round.endAt! : 0;
  if (Date.now() < startAt || Date.now() >= endAt) return false;
  if (!bottleShotReady()) return false;
  bottleShots++; bottleStreak = 0;
  bottleScoreTotal += bottleMissPenalty;
  if (live) multiplayer.sendLiveAction({ roundId: multiplayerRoom!.roundState.round!.id, reactionMs: 0, falseStart: false, payload: { score: bottleScoreTotal } });
  playSound("negative");
  if (!live && round.mode === "bottle-shot") round = { ...round, playerScore: bottleScoreTotal };
  bottleSync();
  return true;
}

async function submitBottleScore() {
  const room = multiplayerRoom;
  const shared = room?.roundState.round;
  if (!room || !shared || multiplayerActionBusy || shared.winner || !shared.endAt || Date.now() < Date.parse(shared.endAt)) return;
  const isHost = room.hostId === multiplayerUserId;
  if (isHost ? shared.hostAction : shared.guestAction) return;
  multiplayerActionBusy = true;
  try {
    multiplayer.sendLiveAction({ roundId: shared.id, reactionMs: 0, falseStart: false, payload: { score: bottleScoreTotal } });
    const nextRoom = await multiplayer.submitRoundAction(shared.id, 0, false, { score: bottleScoreTotal });
    multiplayerRoom = nextRoom;
    if (isHost) await resolveMultiplayerRound(shared.id);
  } catch (error) { multiplayerNotice = error instanceof Error ? error.message : "Unable to submit your Bottle Shot score."; }
  finally { multiplayerActionBusy = false; if (page === "game") render(); }
}

function beginRound() {
  tracePoints = [];
  traceNotice = "";
  wordChoices = [];
  if ((mode === "showdown-series" || mode === "rock-paper-scissors") && (seriesPlayerWins === 3 || seriesOpponentWins === 3)) {
    seriesPlayerWins = 0; seriesOpponentWins = 0;
    if (mode === "rock-paper-scissors") round = { number: 0, mode: "rock-paper-scissors", phase: "menu" };
  }
  const selectedMode: DirectGameMode | "ghost-challenge" = mode === "showdown-series" ? seriesNextMode ?? seriesModes[Math.floor(Math.random() * seriesModes.length)]! : mode as DirectGameMode | "ghost-challenge";
  seriesNextMode = undefined;
  if (selectedMode === "rock-paper-scissors") {
    const decisionEndsAt = Date.now() + rpsDecisionMs;
    round = { number: round.number + 1, mode: "rock-paper-scissors", phase: "choosing", decisionEndsAt };
    const refresh = () => {
      if (round.mode !== "rock-paper-scissors" || round.phase !== "choosing") return;
      if (Date.now() >= decisionEndsAt) { chooseRps("rock", true); return; }
      render(); drawTimer = window.setTimeout(refresh, 250);
    };
    render(); drawTimer = window.setTimeout(refresh, 250); return;
  }
  if (selectedMode === "bottle-shot") {
    // A three-second on-screen countdown before the first wave.
    const startAt = Date.now() + 3_000;
    bottleScoreTotal = 0; bottleHitIds = new Set(); lastBottleCount = 0; crosshair = { x: -1, y: -1 }; resetBottleStats(); sfx("reload");
    round = { number: round.number + 1, mode: "bottle-shot", phase: "playing", targetSeed: dailyActive ? dailySeed() : crypto.getRandomValues(new Uint32Array(1))[0]!, startAt, endAt: startAt + bottleRoundMs, playerScore: 0 };
    const refresh = () => {
      if (round.mode !== "bottle-shot" || round.phase !== "playing") return;
      if (Date.now() >= round.endAt!) { finishBottleRound(); return; }
      bottleTick(round.startAt!);
      bottleSync(); drawTimer = window.setTimeout(refresh, bottleNextTick(round.startAt!));
    };
    bottleTick(startAt);
    render(); drawTimer = window.setTimeout(refresh, 250);
    return;
  }
  if (selectedMode === "trail-trace") {
    round = { number: round.number + 1, mode: "trail-trace", phase: "tracing", pathSeed: dailyActive ? dailySeed() : crypto.getRandomValues(new Uint32Array(1))[0]! };
    render();
    return;
  }
  const dailyRng = dailyActive && selectedMode === "original-quick-draw" ? mulberry32(dailySeed()) : undefined;
  const timing = dailyRng ? { waitMs: seededBetween(dailyRng, settings.minWaitMs, settings.maxWaitMs), opponentReactionMs: seededBetween(dailyRng, 240, 330) } : selectedMode === "ghost-challenge" ? { waitMs: randomBetween(settings.minWaitMs, settings.maxWaitMs), opponentReactionMs: stats.best ?? ghostStarterTargetMs } : createRoundTiming(aiDifficulty);
  round = selectedMode === "word-duel"
    ? { number: round.number + 1, mode: "word-duel", phase: "waiting", opponentReactionMs: timing.opponentReactionMs }
    : selectedMode === "ghost-challenge"
      ? { number: round.number + 1, mode: "ghost-challenge", phase: "waiting", opponentReactionMs: timing.opponentReactionMs }
    : { number: round.number + 1, mode: "original-quick-draw", phase: "waiting", opponentReactionMs: timing.opponentReactionMs };
  render();
  scheduleFakeOuts(round.number, timing.waitMs);
  drawTimer = window.setTimeout(() => {
    if (round.mode === "word-duel") { const word = randomDuelWord(); round = { ...round, phase: "word", word, opponentReactionMs: wordDuelAshMs(aiDifficulty, word) }; wordChoices = shuffledWords(); }
    else if (round.mode === "original-quick-draw" || round.mode === "ghost-challenge") round = { ...round, phase: "draw" };
    // Keep the already-focused word box (and phone keyboard) alive instead of re-rendering it.
    if (round.mode === "word-duel" && root.querySelector("#word-input")) patchWordSignal(round.word!);
    else render();
    // The signal is now visible and its control is interactive on this browser.
    const signalAt = performance.now();
    if (round.mode === "word-duel") round = { ...round, wordAt: signalAt };
    else if (round.mode === "original-quick-draw" || round.mode === "ghost-challenge") round = { ...round, drawAt: signalAt };
    sfx("bell");
    duelShotMs = undefined; rivalShotFired = false; wordTainted = false; wordPrevLength = 0;
    opponentTimer = window.setTimeout(rivalFires, round.opponentReactionMs);
  }, timing.waitMs);
}
function startSeriesRound() {
  if (mode !== "showdown-series") return;
  playSound("click");
  seriesNextMode = seriesModes[Math.floor(Math.random() * seriesModes.length)]!;
  seriesPresentation = "reveal";
  seriesRevealEndsAt = Date.now() + 3_000;
  const reveal = () => {
    if (seriesPresentation !== "reveal" || !seriesRevealEndsAt) return;
    if (Date.now() < seriesRevealEndsAt) { render(); drawTimer = window.setTimeout(reveal, 250); return; }
    seriesPresentation = undefined;
    seriesRevealEndsAt = undefined;
    beginRound();
  };
  render();
  drawTimer = window.setTimeout(reveal, 250);
}
function rematchSeries() {
  clearTimers();
  seriesPlayerWins = 0;
  seriesOpponentWins = 0;
  round = { number: 0, mode: "original-quick-draw", phase: "menu" };
  seriesPresentation = "intro";
  seriesNextMode = undefined;
  render();
}
async function rematchMultiplayerSeries() {
  try {
    multiplayerRoom = await multiplayer.restartSeries();
    multiplayerNotice = "New series ready. The host deals round one.";
    await startMultiplayerRound();
  } catch (error) { multiplayerNotice = error instanceof Error ? error.message : "Unable to reset the series."; render(); }
}
function chooseRps(choice: RpsChoice, timedOut = false) {
  // Choices lock when the clock runs out; only the automatic timeout pick lands after that.
  if (!timedOut && multiplayerRoom?.status !== "playing" && round.mode === "rock-paper-scissors" && round.decisionEndsAt && Date.now() >= round.decisionEndsAt) return;
  playSound("click");
  if (multiplayerRoom?.status === "playing") { void sendRpsChoice(choice); return; }
  if (round.mode !== "rock-paper-scissors" || round.phase !== "choosing") return;
  const opponentChoice = aiRpsChoice(aiDifficulty);
  round = { ...round, playerChoice: choice, opponentChoice, phase: "result" };
  finishRps(resolveRps(choice, opponentChoice));
}
function finishRps(result: DuelResult) {
  clearTimers();
  if (result.outcome === "win") { recordResult("rock-paper-scissors", "win"); seriesPlayerWins++; rpsStreak++; void submitScore("rps-streak", rpsStreak); } else if (result.outcome === "loss") { recordResult("rock-paper-scissors", "loss"); seriesOpponentWins++; rpsStreak = 0; }
  round = { ...round, phase: "result", result } as Round;
  playSound(result.outcome === "win" ? "win" : result.outcome === "loss" ? "loss" : "click"); render();
}
async function sendRpsChoice(choice: RpsChoice) {
  const room = multiplayerRoom; const shared = room?.roundState.round;
  if (!room || !shared || multiplayerActionBusy || shared.winner) return;
  multiplayerActionBusy = true;
  try { multiplayer.sendLiveAction({ roundId: shared.id, reactionMs: 0, falseStart: false, payload: { choice } }); multiplayerRoom = await multiplayer.submitRoundAction(shared.id, 0, false, { choice }); if (room.hostId === multiplayerUserId) await resolveMultiplayerRound(shared.id); }
  catch (error) { multiplayerNotice = error instanceof Error ? error.message : "Unable to lock your choice."; }
  finally { multiplayerActionBusy = false; render(); }
}
function finishTrail(result: { score: number; progress: number; accuracy: number }) {
  const opponentScore = aiTrailScore(aiDifficulty);
  const won = result.score >= opponentScore;
  recordResult(round.mode, won ? "win" : "loss");
  void submitScore("trail-trace", result.accuracy);
  if (dailyActive) completeDaily("trail-trace", result.score);
  if (mode === "showdown-series") { if (won) seriesPlayerWins++; else seriesOpponentWins++; }
  saveStats();
  round = { ...round, phase: "result", playerScore: result.score, playerProgress: result.progress, playerAccuracy: result.accuracy, result: { outcome: won ? "win" : "loss", opponentReactionMs: opponentScore, message: won ? "Your line held closer through the badlands." : "Ash held the steadier line." } } as Round;
  playSound(won ? "win" : "loss");
  render();
}
function finishBottleRound() {
  if (round.mode !== "bottle-shot") return;
  const opponentScore = aiBottleScore(aiDifficulty);
  const won = bottleScoreTotal >= opponentScore;
  recordResult("bottle-shot", won ? "win" : "loss");
  void submitScore("bottle-shot", bottleScoreTotal);
  if (dailyActive) completeDaily("bottle-shot", bottleScoreTotal);
  bottleNewBest = saveBest(bottleScoreTotal);
  if (mode === "showdown-series") { if (won) seriesPlayerWins++; else seriesOpponentWins++; }
  saveStats();
  round = { ...round, phase: "result", playerScore: bottleScoreTotal, result: { outcome: won ? "win" : "loss", opponentReactionMs: opponentScore, message: won ? "You cleared the range." : "Ash cleared more bottles." } };
  playSound(won ? "win" : "loss");
  render();
}
function takeAction(allowFalseStart = false) {
  playSound("click");
  if (multiplayerRoom?.status === "playing") {
    const shared = multiplayerRoom.roundState.round;
    const early = shared && multiplayerSignal?.roundId !== shared.id;
    // The other games are played with a word, a line, a bottle or a sign.
    if (shared && (early ? allowFalseStart : (shared.gameMode ?? multiplayerRoom.mode) === "original-quick-draw")) void sendMultiplayerAction(early);
    return;
  }
  if (round.phase === "menu" || round.phase === "result") mode === "showdown-series" ? startSeriesRound() : beginRound();
  else if (round.phase === "waiting" && allowFalseStart) { sfx("gunshot"); shake(root, 5); finish(falseStart(round.opponentReactionMs!)); }
  else if ((round.mode === "original-quick-draw" || round.mode === "ghost-challenge") && round.phase === "draw" && duelShotMs === undefined) { if (lastFreshPressAt < round.drawAt!) return; /* held through DRAW! or synthetic: needs a fresh press */ gunshotJuice(root); playerShot(Math.round(performance.now() - round.drawAt!)); }
}
function submitWord() {
  if (wordTainted) { rejectTaintedWord(); return; }
  if (multiplayerRoom?.status === "playing") {
    const input = root.querySelector<HTMLInputElement>("#word-input");
    if (input?.value.trim().toUpperCase() === multiplayerRoom.roundState.round?.word) void sendMultiplayerAction();
    else input?.focus();
    return;
  }
  if (round.mode !== "word-duel" || round.phase !== "word" || duelShotMs !== undefined) return;
  const input = root.querySelector<HTMLInputElement>("#word-input");
  if (!input || input.value.trim().toUpperCase() !== round.word) { input?.classList.remove("wrong"); void input?.offsetWidth; input?.classList.add("wrong"); input?.focus(); return; }
  gunshotJuice(root);
  playerShot(Math.round(performance.now() - round.wordAt!));
}
// --- Grace window: the round does not stop the instant one side fires; the other side gets a short
// window to fire too so both times are recorded and shown. First shot still wins; false starts still lose.
const shotGraceMs = 500;
const wordGraceMs = 900;
let duelShotMs: number | undefined;
let rivalShotFired = false;
const graceMs = () => round.mode === "word-duel" ? wordGraceMs : shotGraceMs;
const rivalName = () => round.mode === "ghost-challenge" ? "Your Ghost" : "Ash";
function gracePrompt(text: string) { const prompt = root.querySelector<HTMLElement>(".stage .duel-prompt"); if (prompt) prompt.textContent = text; }
function rivalFires() {
  if (!(round.phase === "draw" || round.phase === "word")) return;
  sfx("far-shot"); shake(root, 7); flash("#ff6a3a");
  rivalShotFired = true;
  if (duelShotMs !== undefined) { finish(resolveShot(duelShotMs, round.opponentReactionMs!)); return; }
  gracePrompt(`${rivalName()} fired at ${round.opponentReactionMs} ms! ${round.mode === "word-duel" ? "Finish the word" : "Shoot back"} — your time still counts.`);
  window.clearTimeout(opponentTimer);
  opponentTimer = window.setTimeout(() => finish({ outcome: "loss", opponentReactionMs: round.opponentReactionMs!, message: round.mode === "word-duel" ? `${rivalName()} called it first. You never got the word out.` : `${rivalName()} fired first. You never cleared leather.` }), graceMs());
}
function playerShot(ms: number) {
  if (duelShotMs !== undefined) return;
  duelShotMs = ms;
  const rivalMs = round.opponentReactionMs!;
  if (ms < anticipationFloorMs && round.mode !== "word-duel") { window.clearTimeout(opponentTimer); finish({ ...falseStart(rivalMs), message: `Anticipated — ${ms} ms is faster than a human can react. Counts as a false start.` }); return; }
  if (rivalShotFired || ms >= rivalMs) { window.clearTimeout(opponentTimer); finish(resolveShot(ms, rivalMs)); return; }
  gracePrompt(`You fired at ${ms} ms. Watching ${rivalName() === "Ash" ? "Ash" : "your Ghost"}…`);
  if (rivalMs - ms <= graceMs()) return; // rivalFires() lands inside the window and settles the round.
  window.clearTimeout(opponentTimer);
  opponentTimer = window.setTimeout(() => finish({ ...resolveShot(ms, rivalMs), opponentNoShot: round.mode !== "ghost-challenge" }), graceMs());
}
/** Ash's Word Duel time: read/react, then type the word plus Enter at a per-key pace. */
function wordDuelAshMs(difficulty: AiDifficulty, word: string) {
  const keys = word.length + 1;
  const pace = { easy: [700, 950, 300, 380], normal: [450, 650, 210, 260], hard: [300, 420, 150, 185] }[difficulty];
  return randomBetween(pace[0]!, pace[1]!) + keys * randomBetween(pace[2]!, pace[3]!);
}
// --- Anti-cheese (fair to honest play): fresh presses only, an anticipation floor, fake-out cues,
// typed-not-pasted words, a bottle trigger cooldown and human-speed trail traces.
const anticipationFloorMs = 100;
const bottleCooldownMs = 120;
const redBottlePenalty = -15;
let lastFreshPressAt = -Infinity;
let lastBottleShotAt = -Infinity;
let wordTainted = false;
let wordPrevLength = 0;
let traceStartedAt = 0;
let traceTeleported = false;
// Key auto-repeat and a key/button held through the signal never count as a new press.
window.addEventListener("keydown", event => { if (!event.repeat) lastFreshPressAt = performance.now(); }, { capture: true });
window.addEventListener("pointerdown", event => { if (event.isPrimary) lastFreshPressAt = performance.now(); }, { capture: true });
function bottleShotReady() { const now = performance.now(); if (now - lastBottleShotAt < bottleCooldownMs) return false; lastBottleShotAt = now; return true; }
function traceTooFast(points: TrailPoint[], durationMs: number) {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
  return durationMs < 250 || length / (durationMs / 1000) > 8; // trail widths per second
}
function scheduleFakeOuts(roundNumber: number, waitMs: number) {
  if (round.mode !== "original-quick-draw" && round.mode !== "ghost-challenge") return;
  const cues = [["crow", "CAW!", "A crow caws. Not the bell."], ["tumbleweed", "…", "A tumbleweed rolls by. Hold."], ["door", "CREAK", "A saloon door creaks. Steady."]] as const;
  const count = Math.min(2, Math.floor(Math.random() * 3)); // 0–2 per round, so there is no rhythm to learn
  for (let i = 0; i < count; i++) {
    const at = randomBetween(600, Math.max(700, waitMs - 500));
    const [kind, label, text] = cues[Math.min(cues.length - 1, Math.floor(Math.random() * cues.length))]!;
    window.setTimeout(() => {
      if (round.number !== roundNumber || round.phase !== "waiting") return;
      const hud = root.querySelector<HTMLElement>(".stage .stage-hud"); if (!hud) return;
      hud.querySelector(".fakeout")?.remove();
      hud.insertAdjacentHTML("beforeend", `<p class="fakeout" data-cue="${kind}" aria-hidden="true">${label}</p>`);
      gracePrompt(text); sfx("tick");
      window.setTimeout(() => hud.querySelector(".fakeout")?.remove(), 900);
    }, at);
  }
}
const wordSignalLive = () => multiplayerRoom?.status === "playing" ? multiplayerSignal?.roundId === multiplayerRoom.roundState.round?.id : round.mode === "word-duel" && round.phase === "word";
const isWordInput = (target: EventTarget | null): target is HTMLInputElement => target instanceof HTMLInputElement && target.id === "word-input";
function rejectTaintedWord() {
  const input = root.querySelector<HTMLInputElement>("#word-input");
  wordTainted = false; wordPrevLength = 0;
  if (input) { input.value = ""; input.classList.remove("wrong"); void input.offsetWidth; input.classList.add("wrong"); input.focus(); }
  gracePrompt("Type it letter by letter — pasted or auto-filled text doesn't count.");
}
// Paste, drop and autocorrect replacements are blocked; typing before the word shows is ignored.
document.addEventListener("beforeinput", event => {
  if (!isWordInput(event.target)) return;
  if (!wordSignalLive()) { event.preventDefault(); return; }
  if (/^insertFrom(Paste|Drop|Yank)|^insertReplacementText/.test(event.inputType)) { event.preventDefault(); wordTainted = true; }
}, { capture: true });
for (const type of ["paste", "drop"]) document.addEventListener(type, event => { if (isWordInput(event.target)) { event.preventDefault(); wordTainted = true; } }, { capture: true });
// More than one new character in a single input event is a paste/autofill/IME commit, not typing.
document.addEventListener("input", event => {
  if (!isWordInput(event.target)) return;
  const input = event.target;
  if (!wordSignalLive()) { input.value = ""; wordPrevLength = 0; return; }
  if (input.value.length - wordPrevLength > 1) wordTainted = true;
  if (!input.value) wordTainted = false; // clearing the box gives an honest retry
  wordPrevLength = input.value.length;
}, { capture: true });
function finish(result: DuelResult) {
  clearTimers();
  recordResult(round.mode, result.outcome === "win" ? "win" : "loss", result.outcome === "win" ? result.reactionMs : undefined);
  if (mode === "showdown-series") { if (result.outcome === "win") seriesPlayerWins++; else seriesOpponentWins++; }
  if (result.outcome === "win" && result.reactionMs) void submitScore(round.mode === "ghost-challenge" ? "ghost" : round.mode === "word-duel" ? "word-duel" : "quick-draw", result.reactionMs);
  if (dailyActive && round.mode === "original-quick-draw") completeDaily("original-quick-draw", result.outcome === "false-start" ? 0 : result.reactionMs ?? 0);
  saveStats();
  round = { ...round, phase: "result", result } as Round;
  playSound(result.outcome === "win" ? "win" : result.outcome === "false-start" ? "negative" : "loss");
  render();
}

function shuffledWords(seedKey?: string) {
  const words = ["SHOOT", "DRAW", "POW"];
  // online rounds seed the order from the shared round id so both players see the same layout
  const rnd = seedKey ? mulberry32([...seedKey].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261)) : Math.random;
  for (let i = words.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [words[i], words[j]] = [words[j]!, words[i]!]; }
  return words;
}
function patchWordSignal(word: string) {
  const stage = root.querySelector<HTMLElement>(".stage");
  stage?.setAttribute("data-phase", "word");
  const heading = root.querySelector<HTMLElement>(".stage .signal");
  if (heading) { heading.textContent = word; heading.dataset.len = "short"; }
  const prompt = root.querySelector<HTMLElement>(".stage .duel-prompt");
  if (prompt) prompt.textContent = "Type it exactly. Send it.";
  const input = root.querySelector<HTMLInputElement>("#word-input");
  if (input) { input.value = ""; input.placeholder = "TYPE IT"; if (document.activeElement !== input && document.body.dataset.input !== "pad") input.focus({ preventScroll: true }); }
  const choices = root.querySelector<HTMLElement>(".word-choices");
  if (choices) choices.innerHTML = wordChoiceButtons();
}
function pickWord(word: string) {
  if (Date.now() < wordLockUntil) return;
  const live = multiplayerRoom?.status === "playing";
  const target = live ? multiplayerRoom!.roundState.round?.word : round.mode === "word-duel" && round.phase === "word" ? round.word : undefined;
  if (!target) return;
  const input = root.querySelector<HTMLInputElement>("#word-input");
  if (word !== target) {
    // A wrong pick costs a short lockout so guessing is never faster than reading.
    wordLockUntil = Date.now() + 700; sfx("thud"); shake(root, 4);
    root.querySelector(".word-choices")?.classList.add("locked");
    window.setTimeout(() => root.querySelector(".word-choices")?.classList.remove("locked"), 700);
    return;
  }
  if (input) input.value = word;
  submitWord();
}
function bottleTick(startAt: number) {
  const count = Math.ceil((startAt - Date.now()) / 1000);
  if (count > 0 && count !== lastBottleCount) sfx("tick");
  if (count <= 0 && lastBottleCount > 0) sfx("bell");
  lastBottleCount = Math.max(0, count);
}
// ---------- Bottle Shot input ----------
// Shots resolve on pointerdown against the bottles' live layout (see ui/bottle-art.ts). The old version waited for
// `click`, which never fires when the 250 ms re-render replaces the button between press and release.
function fireBottleShot(x: number, y: number, touch: boolean) {
  const range = root.querySelector<HTMLElement>(".bottle-range");
  if (!range || !root.querySelector('.bottle-game[data-state="playing"]')) return;
  const current = snapshot(range, "[data-bottle-id]:not(.is-hit)");
  // Right after a wave swap the player is still shooting what they saw: nobody reacts to a new bottle in <150 ms.
  const sinceSwap = performance.now() - bottleSwapAt;
  const old = sinceSwap < bottleGraceMs ? pickBottle(bottlePrevDrawn.filter(b => !bottleHitIds.has(b.id)), x, y, touch) : undefined;
  const fresh = pickBottle(current, x, y, touch);
  const target = sinceSwap < 150 ? old ?? fresh : fresh ?? old;
  muzzle(x, y);
  if (target) {
    const before = bottleScoreTotal;
    const kind = (target.el.className.match(/bottle-(green|blue|red)/)?.[1] ?? "green") as BottleKindName;
    const cx = (target.left + target.right) / 2, cy = (target.top + target.bottom) / 2;
    if (!shootBottle(target.id)) return;
    target.el.classList.add("is-hit");
    const good = bottleScoreTotal > before;
    sfx("gunshot"); sfx("glass"); glassBurst(cx, cy, bottleColor[kind]);
    popText(cx, target.top, good ? (bottleStreak >= 3 ? `+10 · ${bottleStreak}×` : "+10") : `${redBottlePenalty}`, good ? "good" : "bad");
    shake(root, good ? 3 : 7);
    try { navigator.vibrate?.(good ? 15 : 35); } catch { /* optional */ }
    return;
  }
  const rr = range.getBoundingClientRect(); if (x < rr.left || x > rr.right || y < rr.top || y > rr.bottom) return;
  if (!shootBottleMiss()) return;
  missFx(range, x, y);
}
function missFx(range: HTMLElement, x: number, y: number) {
  bottleHoles.push(holeAt(range, x, y)); if (bottleHoles.length > 16) bottleHoles.shift();
  missMark(range, x, y);
  sfx("gunshot"); if (bottleShots % 2) sfx("ricochet"); popText(x, y, "MISS −10", "bad"); shake(root, 4);
}
/** Next refresh: every 250 ms, but always right on a wave change so new bottles appear on time. */
function bottleNextTick(startAt: number) {
  const now = Date.now(); if (now < startAt) return Math.min(250, startAt - now + 5);
  const toWave = bottleTargetMs - ((now - startAt) % bottleTargetMs);
  return Math.max(16, Math.min(250, toWave + 5));
}
/** Updates the running Bottle Shot screen in place; only a new wave/state does a full render. Keeps bottle DOM stable
 *  (no restarted animations, no lost presses) and keeps phones at 60 fps. */
function bottleSync() {
  const game = root.querySelector<HTMLElement>(".bottle-game");
  const range = game?.querySelector<HTMLElement>(".bottle-range");
  if (page !== "game" || !game || !range) { render(); return; }
  const live = multiplayerRoom?.status === "playing";
  const startAt = live ? Date.parse(multiplayerRoom!.roundState.round!.startAt) : round.mode === "bottle-shot" ? round.startAt : undefined;
  const endAt = live ? Date.parse(multiplayerRoom!.roundState.round!.endAt ?? "0") : round.mode === "bottle-shot" ? round.endAt : undefined;
  if (startAt === undefined || endAt === undefined) { render(); return; }
  const now = Date.now();
  const state = now < startAt ? "waiting" : now >= endAt ? "ended" : "playing";
  const wave = now < startAt ? -1 : Math.floor((now - startAt) / bottleTargetMs);
  if (game.dataset.state !== state || (state === "playing" && range.dataset.wave !== String(wave)) || (state === "waiting" && range.querySelector(".countdown")?.textContent !== String(Math.ceil((startAt - now) / 1000)))) {
    render(); return;
  }
  const set = (sel: string, text: string) => { const el = game.querySelector(sel); if (el && el.textContent !== text) el.textContent = text; };
  set(".stat-time b", String(Math.max(0, Math.ceil((endAt - now) / 1000))));
  set(".stat-score b", String(bottleScoreTotal));
  set(".stat-streak b", String(bottleStreak)); game.querySelector(".stat-streak")?.classList.toggle("hot", bottleStreak >= 3);
  set(".stat-acc b", `${bottleAccuracy()}%`);
  game.querySelector<HTMLElement>(".time-bar")?.style.setProperty("--pct", `${Math.max(0, Math.min(100, (endAt - Math.max(now, startAt)) / (endAt - startAt) * 100))}%`);
  game.querySelectorAll<HTMLElement>("[data-bottle-id].is-hit").forEach(el => { if (!el.dataset.gone) { el.dataset.gone = "1"; window.setTimeout(() => el.remove(), 60); } });
}
// One persistent listener (the #app root survives re-renders), so a press is never lost to a DOM swap.
root.addEventListener("pointerdown", event => {
  if (!(event.target instanceof Element) || !event.target.closest(".bottle-range")) return;
  if (event.button !== 0 && event.pointerType === "mouse") return;
  event.preventDefault(); // no focus ring, no synthetic click, no double-tap zoom
  fireBottleShot(event.clientX, event.clientY, event.pointerType !== "mouse");
});

// ---------- Focus handling (survives the frequent full re-renders) ----------
const focusAttributes = ["data-mode", "data-page", "data-rps-choice", "data-ai-difficulty", "data-word-choice", "data-queue"];
function currentFocusKey() {
  const element = document.activeElement;
  if (!(element instanceof HTMLElement) || !root.contains(element)) return undefined;
  if (element.id) return `#${element.id}`;
  for (const attribute of focusAttributes) { const value = element.getAttribute(attribute); if (value !== null) return `[${attribute}="${value}"]`; }
  return undefined;
}
function focusables() {
  return [...root.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]), select:not([disabled])")].filter(element => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== "hidden");
}
function restoreFocus(key?: string, wordValue?: string) {
  // The letters typed so far stay, also when the focus is on another button such as MUTE.
  const word = wordValue ? root.querySelector<HTMLInputElement>("#word-input:not([disabled])") : null;
  if (word) word.value = wordValue!;
  const target = key ? root.querySelector<HTMLElement>(key) : null;
  if (target && !(target as HTMLButtonElement).disabled) {
    target.focus({ preventScroll: true });
    return;
  }
  if (document.body.dataset.input === "touch") return;
  const preferred = [...root.querySelectorAll<HTMLElement>("[data-autofocus]")].find(element => !(element as HTMLButtonElement).disabled && element.getClientRects().length > 0);
  // Keyboard/pad players land on the most useful control after each screen change.
  if (preferred && (document.activeElement === document.body || !root.contains(document.activeElement))) preferred.focus({ preventScroll: document.body.dataset.input !== "pad" });
}
function moveFocus(direction: "up" | "down" | "left" | "right") {
  const items = focusables();
  if (!items.length) return;
  const current = document.activeElement instanceof HTMLElement && items.includes(document.activeElement) ? document.activeElement : undefined;
  if (!current) { (root.querySelector<HTMLElement>("[data-autofocus]") ?? items[0]!).focus(); return; }
  const from = current.getBoundingClientRect();
  const fx = from.left + from.width / 2, fy = from.top + from.height / 2;
  let best: HTMLElement | undefined; let bestScore = Infinity;
  for (const item of items) {
    if (item === current) continue;
    const rect = item.getBoundingClientRect();
    const dx = rect.left + rect.width / 2 - fx, dy = rect.top + rect.height / 2 - fy;
    const main = direction === "left" ? -dx : direction === "right" ? dx : direction === "up" ? -dy : dy;
    const cross = direction === "left" || direction === "right" ? Math.abs(dy) : Math.abs(dx);
    if (main <= 4) continue;
    const score = main + cross * 2.2;
    if (score < bestScore) { bestScore = score; best = item; }
  }
  if (best) { best.focus(); best.scrollIntoView({ block: "nearest", inline: "nearest" }); sfx("tick"); }
}

// ---------- Input mode: drives which hints are visible ----------
function setInput(kind: "kb" | "touch" | "pad") {
  if (document.body.dataset.input === kind) return;
  document.body.dataset.input = kind;
  if (kind !== "pad") hideCrosshair();
  trailControl?.redraw();
}
document.body.dataset.input = matchMedia("(pointer: coarse)").matches ? "touch" : "kb";
window.addEventListener("pointerdown", event => setInput(event.pointerType === "touch" || event.pointerType === "pen" ? "touch" : "kb"), { capture: true });
window.addEventListener("keydown", () => setInput("kb"), { capture: true });
onPadConnection(connected => { if (!connected && traceDrawing && traceByPad) trailControl?.complete(); if (connected) setInput("pad"); else setInput(matchMedia("(pointer: coarse)").matches ? "touch" : "kb"); });

type ActiveKind = "draw" | "word" | "trail" | "bottle" | "rps" | undefined;
function activeKind(): ActiveKind {
  if (page !== "game" || mode === "arena-skirmish") return undefined;
  const room = multiplayerRoom;
  const shared = room?.status === "playing" ? room.roundState.round : undefined;
  if (shared) {
    if (shared.winner) return undefined;
    const active = shared.gameMode ?? room!.mode;
    const mine = room!.hostId === multiplayerUserId ? shared.hostAction : shared.guestAction;
    if (mine) return undefined;
    return active === "original-quick-draw" ? "draw" : active === "word-duel" ? "word" : active === "trail-trace" ? (multiplayerSignal?.roundId === shared.id ? "trail" : undefined) : active === "bottle-shot" ? "bottle" : active === "rock-paper-scissors" ? "rps" : undefined;
  }
  if (seriesPresentation) return undefined;
  if ((round.mode === "original-quick-draw" || round.mode === "ghost-challenge") && (round.phase === "waiting" || round.phase === "draw")) return "draw";
  if (round.mode === "word-duel" && (round.phase === "waiting" || round.phase === "word")) return "word";
  if (round.mode === "trail-trace" && round.phase === "tracing") return "trail";
  if (round.mode === "bottle-shot" && round.phase === "playing") return "bottle";
  if (round.mode === "rock-paper-scissors" && round.phase === "choosing") return "rps";
  return undefined;
}
function goBack() {
  if (multiplayerRoom?.status === "playing") return;
  sfx("tick");
  if (page === "game") nav("mode-select");
  else if (page !== "home") nav("home");
}
function startButtonAction() {
  if (page === "home") { nav("mode-select"); return; }
  if (page === "mode-select") { root.querySelector<HTMLButtonElement>("#start-ai-duel")?.click(); return; }
  if (page === "game" && multiplayerRoom?.status !== "playing") { nav("mode-select"); return; }
  if (page !== "game") nav("home");
}
function activateFocused() {
  const element = document.activeElement;
  if (element instanceof HTMLButtonElement && root.contains(element) && !element.disabled) { element.click(); return; }
  if (element instanceof HTMLInputElement && element.form) { element.form.requestSubmit(); return; }
  const wanted = root.querySelector<HTMLElement>("[data-autofocus]");
  // Without one nothing is pressed: the first button of the page is the title, and that leaves a live game.
  if (!wanted) { if (page !== "game") focusables()[0]?.focus(); return; }
  wanted.focus();
  if (wanted instanceof HTMLButtonElement) wanted.click();
}
function shootAtCrosshair() {
  const range = root.querySelector<HTMLElement>(".bottle-range");
  if (!range) return;
  ensureCrosshair(range);
  fireBottleShot(crosshair.x, crosshair.y, false);
}
function crosshairElement() {
  let element = document.querySelector<HTMLElement>("#pad-crosshair");
  if (!element) { element = document.createElement("div"); element.id = "pad-crosshair"; element.setAttribute("aria-hidden", "true"); document.body.append(element); }
  return element;
}
function hideCrosshair() { document.querySelector<HTMLElement>("#pad-crosshair")?.classList.remove("on"); }
function ensureCrosshair(range: HTMLElement) {
  const r = range.getBoundingClientRect();
  if (crosshair.x < 0 || crosshair.x < r.left || crosshair.x > r.right || crosshair.y < r.top || crosshair.y > r.bottom) crosshair = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  return r;
}

onPad((button: PadButton) => {
  setInput("pad"); lastFreshPressAt = performance.now();
  const kind = activeKind();
  const fire = button === "a" || button === "rt";
  if (kind === "draw" && fire) { takeAction(true); return; }
  if (kind === "bottle" && fire) { shootAtCrosshair(); return; }
  if (kind === "trail" && (fire || button === "up" || button === "down" || button === "left" || button === "right")) return;
  if (kind === "bottle" && (button === "up" || button === "down" || button === "left" || button === "right")) return;
  if (kind === "word" && (button === "x" || button === "y" || button === "b")) { const word = wordChoices[button === "x" ? 0 : button === "y" ? 1 : 2]; if (word) pickWord(word); return; }
  if (kind === "rps" && (button === "x" || button === "y" || button === "b")) { const choice = root.querySelector<HTMLButtonElement>(`[data-rps-choice="${button === "x" ? "rock" : button === "y" ? "paper" : "scissors"}"]`); if (choice && !choice.disabled) choice.click(); return; }
  if (button === "up" || button === "down" || button === "left" || button === "right") { moveFocus(button); return; }
  if (button === "a") { activateFocused(); return; }
  if (button === "b") { goBack(); return; }
  if (button === "start") { startButtonAction(); return; }
  if ((button === "lb" || button === "rb") && page === "mode-select") {
    const levels: AiDifficulty[] = ["easy", "normal", "hard"];
    aiDifficulty = levels[Math.max(0, Math.min(2, levels.indexOf(aiDifficulty) + (button === "rb" ? 1 : -1)))]!; render();
  }
});
onPadFrame((state, dt) => {
  const kind = activeKind();
  if (kind === "bottle") {
    const range = root.querySelector<HTMLElement>(".bottle-range");
    if (!range) return;
    const r = ensureCrosshair(range);
    const ax = state.rx || state.lx, ay = state.ry || state.ly;
    const speed = Math.max(520, r.width * 1.4);
    crosshair.x = Math.max(r.left, Math.min(r.right, crosshair.x + ax * speed * dt));
    crosshair.y = Math.max(r.top, Math.min(r.bottom, crosshair.y + ay * speed * dt));
    // Gentle aim assist when the stick is near rest, so controller aim is fair against a mouse.
    if (Math.hypot(ax, ay) < .35) {
      let nearest: DOMRect | undefined; let distance = 46;
      root.querySelectorAll<HTMLElement>(".bottle").forEach(bottle => { const b = bottle.getBoundingClientRect(); const d = Math.hypot(b.left + b.width / 2 - crosshair.x, b.top + b.height / 2 - crosshair.y); if (d < distance) { distance = d; nearest = b; } });
      if (nearest) { crosshair.x += (nearest.left + nearest.width / 2 - crosshair.x) * Math.min(1, dt * 8); crosshair.y += (nearest.top + nearest.height / 2 - crosshair.y) * Math.min(1, dt * 8); }
    }
    const element = crosshairElement(); element.classList.add("on"); element.style.transform = `translate(${crosshair.x}px, ${crosshair.y}px)`;
    return;
  }
  hideCrosshair();
  if (kind === "trail" && trailControl && !trailControl.disabled) {
    padCursor = { x: Math.max(0, Math.min(1, padCursor.x + state.lx * .42 * dt)), y: Math.max(0, Math.min(1, padCursor.y + state.ly * .55 * dt)) };
    const holding = state.held.has("a") || state.rt > .4;
    // The press that started the round must be released before a trace can begin.
    if (!trailArmed) { if (!holding) trailArmed = true; else return; }
    if (traceDrawing && !traceByPad) return; // the mouse or a finger draws
    if (holding && !traceDrawing) { trailControl.begin({ ...padCursor }); traceByPad = traceDrawing; }
    else if (holding) trailControl.move({ ...padCursor });
    else if (traceDrawing) trailControl.complete();
    else if (state.lx || state.ly) trailControl.redraw();
    root.querySelector<HTMLCanvasElement>("#trail-canvas")?.setAttribute("data-cursor", `${padCursor.x.toFixed(4)},${padCursor.y.toFixed(4)}`);
  }
});
void padState;

// A click with the mouse leaves the focus on its button. Nobody has chosen that one for the space bar.
document.addEventListener("click", event => {
  const button = document.activeElement;
  if (event.detail && button instanceof HTMLButtonElement && root.contains(button) && button.contains(event.target as Node)) clicked = button;
}, true);
document.addEventListener("focusin", event => { if (event.target !== clicked) clicked = undefined; });
document.addEventListener("keydown", event => {
  if (page === "game" && mode === "arena-skirmish") return;
  // The focus stays on buttons like MUTE, and a held Enter would press them again and again.
  if (event.repeat && event.key === "Enter" && document.activeElement instanceof HTMLButtonElement && root.contains(document.activeElement)) event.preventDefault();
  if (event.code === "Space") { if (!event.repeat) swallowSpaceUp = false; else if (swallowSpaceUp) event.preventDefault(); }
  if (page !== "game" || event.repeat) return;
  const typing = document.activeElement?.tagName === "INPUT";
  if (event.code === "Escape") { if (typing) (document.activeElement as HTMLElement).blur(); else goBack(); return; }
  if (typing) return;
  const kind = activeKind();
  if (kind === "rps" && /^(Digit|Numpad)[123]$/.test(event.code)) { const choice = (["rock", "paper", "scissors"] as RpsChoice[])[Number(event.code.slice(-1)) - 1]!; root.querySelector<HTMLButtonElement>(`[data-rps-choice="${choice}"]`)?.click(); return; }
  if (event.code !== "Space") return;
  const focused = document.activeElement;
  // Beside the game, such as the settings and SAVE CLIP: they react to Space themselves.
  if (kind !== "draw" && focused?.matches("button, select, textarea") && !root.contains(focused)) return;
  event.preventDefault();
  swallowSpaceUp = true;
  // Space presses the focused button now, not on release: a redraw may come in between. In a draw it is the trigger.
  if (kind !== "draw" && focused instanceof HTMLButtonElement && focused !== clicked && focused.id !== "shot-button") { focused.click(); return; }
  takeAction(kind === "draw" && multiplayerRoom?.status !== "playing");
});
let swallowSpaceUp = false;
// The re-render moves focus to a fresh button; its native Space-on-keyup must not trigger a second action.
document.addEventListener("keyup", event => { if (event.code === "Space" && swallowSpaceUp) { swallowSpaceUp = false; event.preventDefault(); } }, { capture: true });
root.addEventListener("click", event => {
  const choice = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-word-choice]") : null;
  if (choice) pickWord(choice.dataset.wordChoice!);
});
document.addEventListener("keydown", event => { if (event.code === "Escape" && page !== "game" && page !== "home" && document.activeElement?.tagName !== "INPUT") goBack(); });
mobileViewport.addEventListener("change", () => { if (page === "game" && mode !== "arena-skirmish") render(); }); // Iron Yard fits itself to the window; built anew, its match would be gone
document.addEventListener("fullscreenchange", updateFullscreenToggle);

// ---------- Site features: daily, leaderboards, accounts, install, clips, Iron Yard events ----------
function dailyCountdown() {
  const now = new Date(); const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  const minutes = Math.max(0, Math.floor((next - now.getTime()) / 60_000));
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}
function dailyView() {
  const record = todaysRecord();
  return layout(dailyBody({ number: dailyNumber(), mode: dailyMode(), record, signedIn: Boolean(cloud.user()), notice: dailyNotice, shareText: record ? shareText(record) : undefined, countdown: dailyCountdown() }));
}
function startDaily(counted: boolean) {
  // Practice replays the same seeded pattern but never records or posts.
  dailyShare = undefined; dailyNotice = "";
  mode = dailyMode(); aiDifficulty = "normal";
  nav("game");
  dailyActive = true; dailyPractice = !counted;
  beginRound();
}
let dailyPractice = false;
function completeDaily(gameMode: DailyMode, value: number) {
  dailyActive = false;
  if (dailyPractice) { dailyPractice = false; return; }
  if (todaysRecord()) return;
  const record: DailyRecord = { day: new Date().toISOString().slice(0, 10), mode: gameMode, value, number: dailyNumber() };
  saveDailyRecord(record);
  dailyShare = shareText(record);
  if (value > 0 || gameMode !== "original-quick-draw") void submitDaily(boardModeFor[gameMode], value).then(status => { dailyNotice = status === "ok" ? "Posted to today's board." : status === "already_played" ? "Your first run today was already posted." : status === "guest" ? "Sign in to post daily results to the board." : ""; });
}
function boardState(): BoardState { return { ...board, signedIn: Boolean(cloud.user()), dailyMode: dailyMode() }; }
async function loadBoard() {
  board = { ...board, status: "loading", rows: [] };
  const wanted = { ...board };
  const result = await fetchBoard(wanted.mode, wanted.mode === "daily" ? "daily" : wanted.period);
  if (!cloud.configured()) result.status = "missing";
  if (board.mode !== wanted.mode || board.period !== wanted.period) return;
  board = { ...board, rows: result.rows, status: result.status };
  if (page === "leaderboard") render();
}
async function shareScore() {
  const name = modeInfo.find(item => item.id === round.mode)?.name ?? "High Noon";
  const value = round.mode === "trail-trace" || round.mode === "bottle-shot" ? `${round.playerScore ?? 0} pts` : round.result?.reactionMs ? `${round.result.reactionMs} ms` : "a win";
  const status = await shareOrCopy(`I just won ${name} in ${value} on High Noon Showdown 🤠 Can you beat it?`, "https://gobbagoosh.com/");
  const button = root.querySelector<HTMLButtonElement>("#score-share"); if (button && status === "copied") button.textContent = "COPIED";
}
function bindSiteControls() {
  root.querySelectorAll<HTMLElement>("[data-board-mode]").forEach(button => button.addEventListener("click", () => { board.mode = button.dataset.boardMode as BoardMode | "daily"; render(); void loadBoard(); }));
  root.querySelectorAll<HTMLElement>("[data-board-period]").forEach(button => button.addEventListener("click", () => { board.period = button.dataset.boardPeriod as "all" | "week"; render(); void loadBoard(); }));
  root.querySelectorAll<HTMLElement>("[data-board-jump]").forEach(button => button.addEventListener("click", () => { board.mode = "daily"; void loadBoard(); }, { capture: true }));
  root.querySelector("#daily-play")?.addEventListener("click", () => startDaily(true));
  root.querySelector("#daily-practice")?.addEventListener("click", () => startDaily(false));
  root.querySelector("#daily-share")?.addEventListener("click", async () => {
    const text = dailyShare ?? (todaysRecord() ? shareText(todaysRecord()!) : "");
    const status = await shareOrCopy(text);
    const button = root.querySelector<HTMLButtonElement>("#daily-share"); if (button && status === "copied") button.textContent = "COPIED TO CLIPBOARD";
  });
  root.querySelector("#score-share")?.addEventListener("click", () => void shareScore());
  root.querySelector("#install-app")?.addEventListener("click", async () => {
    if (installState() === "ios") { iosHintShown = !iosHintShown; render(); return; }
    await promptInstall(); render();
  });
  root.querySelector<HTMLFormElement>("#magic-form")?.addEventListener("submit", event => {
    event.preventDefault();
    const email = root.querySelector<HTMLInputElement>("#magic-email")?.value.trim() ?? "";
    void accountAction(async () => { await sendMagicLink(email); accountNotice = `Magic link sent to ${email}. Open it on this device to sign in.`; });
  });
  root.querySelector("#google-sign-in")?.addEventListener("click", () => void accountAction(signInWithGoogle));
  root.querySelector("#sign-out")?.addEventListener("click", () => void accountAction(async () => { await signOut(); accountNotice = "Signed out. Your record stays on this device."; }));
  root.querySelectorAll<HTMLElement>("[data-avatar-color]").forEach(button => button.addEventListener("click", () => {
    avatarColor = button.dataset.avatarColor!; try { localStorage.setItem("high-noon-avatar", avatarColor); } catch { /* optional */ }
    void saveCloudProfile(profile.displayName, avatarColor); render();
  }));
}
async function accountAction(action: () => Promise<void>) {
  accountBusy = true; accountNotice = ""; render();
  try { await action(); } catch (error) { accountNotice = error instanceof Error ? error.message : "Something went wrong."; }
  finally { accountBusy = false; if (page === "profile") render(); }
}

// Clips: Iron Yard and Trail Trace record their canvas; DOM duels record the tab (browser asks first).
let clipBlob: Blob | null = null;
let clipTicker: number | undefined;
function clipCanvas() { return document.querySelector<HTMLCanvasElement>("#iy .iy-canvas canvas") ?? document.querySelector<HTMLCanvasElement>("#trail-canvas"); }
function clipDock() {
  let dock = document.querySelector<HTMLElement>("#clip-dock");
  if (!dock) { dock = document.createElement("div"); dock.id = "clip-dock"; dock.className = "clip-dock"; document.body.append(dock); }
  return dock;
}
function updateClipButton() {
  const dock = clipDock();
  const canvas = clipCanvas();
  const available = page === "game" && (canvas ? clips.clipsSupported() : clips.tabCaptureSupported());
  if (!available && !clipBlob && !clips.isRecording()) { dock.hidden = true; dock.innerHTML = ""; return; }
  dock.hidden = false;
  if (clipBlob) {
    dock.innerHTML = `<span class="clip-label">CLIP READY · ${(clipBlob.size / 1_048_576).toFixed(1)} MB</span><button class="clip-btn" data-clip="download">DOWNLOAD</button><button class="clip-btn" data-clip="share">SHARE</button><button class="clip-btn ghost" data-clip="discard" aria-label="Discard clip">✕</button>`;
  } else if (clips.isRecording()) {
    dock.innerHTML = `<button class="clip-btn rec" data-clip="stop"><i></i>STOP · ${Math.floor(clips.recordingMs() / 1000)}s / 30s</button>`;
  } else dock.innerHTML = `<button class="clip-btn" data-clip="start" title="Record up to 30 seconds (hotkey C)"><i></i>SAVE CLIP</button>`;
  dock.querySelectorAll<HTMLButtonElement>("[data-clip]").forEach(button => button.onclick = event => { event.stopPropagation(); void clipAction(button.dataset.clip!); });
}
async function clipAction(action: string) {
  if (action === "start") {
    const canvas = clipCanvas();
    const ok = canvas ? clips.start(canvas) : await clips.startTab();
    if (ok) { window.clearInterval(clipTicker); clipTicker = window.setInterval(() => { if (!clips.isRecording()) window.clearInterval(clipTicker); updateClipButton(); }, 1000); }
  } else if (action === "stop") await stopClip(true);
  else if (action === "download" && clipBlob) clips.download(clipBlob);
  else if (action === "share" && clipBlob) await clips.share(clipBlob);
  else if (action === "discard") clipBlob = null;
  updateClipButton();
}
async function stopClip(keep: boolean) {
  if (!clips.isRecording()) return;
  const blob = await clips.stop();
  window.clearInterval(clipTicker);
  if (keep) clipBlob = blob;
  updateClipButton();
}
window.addEventListener("hn:clip-ready", event => { const blob = (event as CustomEvent<Blob | null>).detail; if (blob && !clipBlob) { clipBlob = blob; updateClipButton(); } });
document.addEventListener("keydown", event => {
  if (event.code !== "KeyC" || event.repeat || page !== "game" || document.activeElement?.tagName === "INPUT" || !event.altKey) return;
  void clipAction(clips.isRecording() ? "stop" : "start");
});

type MatchEnd = { mode: "bomb" | "deathmatch" | "armsrace" | "trainer"; map: string; won: boolean | null; kills: number; deaths: number; score: number; ranked: boolean; botSkill?: string; trainer?: { hits: number; shots: number; avgReactionMs: number; bestReactionMs: number } };
window.addEventListener("iy:match-end", event => {
  const detail = (event as CustomEvent<MatchEnd>).detail;
  if (!detail) return;
  trackGameStart(`ironyard-${detail.mode}`);
  if (detail.mode === "trainer") { if (Number.isFinite(detail.score)) void submitScore("aim-trainer", detail.score); return; }
  if (!detail.ranked) return;
  const result: 0 | 0.5 | 1 = detail.won === null ? .5 : detail.won ? 1 : 0;
  const local = readLocalRating();
  const bot = botRatingFor(detail.botSkill);
  const rating = cloud.user() ? cloud.rating().rating : local.rating;
  const next = nextRating(rating, bot, result);
  window.dispatchEvent(new CustomEvent("iy:ranked-result", { detail: { from: rating, to: next } }));
  void recordRanked(result, bot, { rating: next, peak: Math.max(local.peak, next), games: local.games + 1, wins: local.wins + (result === 1 ? 1 : 0), losses: local.losses + (result === 0 ? 1 : 0) });
});
window.addEventListener("iy:skins-changed", () => schedulePush());
window.addEventListener("hn:cloud-restored", () => { stats = readStats(); profile = readProfile(); updateTitleAndBadges(); if (page !== "game") render(); });
cloud.onChange(() => { if (page === "profile" || page === "leaderboard" || page === "daily" || page === "home") render(); });
onInstallChange(() => { if (page === "home") render(); });
void isIos;
void initCloud().catch(() => undefined);
const initialHash = location.hash.replace("#", "");
if (initialHash === "profile" || initialHash === "leaderboard" || initialHash === "daily" || initialHash === "stats") nav(initialHash);
else trackVisit("/");
window.addEventListener("hashchange", () => {
  const target = location.hash.replace("#", "");
  if ((target === "profile" || target === "leaderboard" || target === "daily" || target === "stats") && page !== target && multiplayerRoom?.status !== "playing") nav(target);
});
render();
mountSiteExtras(root);
initSiteSettings(root, () => { if (!(page === "game" && mode === "arena-skirmish")) render(); });
// invite links (?iy=ABCD) go straight into Iron Yard, where the lobby picks the code up
if (/^[A-Za-z]{4}$/.test(new URLSearchParams(location.search).get("iy") ?? "")) { mode = "arena-skirmish"; nav("game"); }
// friends, parties, brackets, spectating and public profiles (src/social)
mountSocial({ state: () => ({ page, mode, room: multiplayerRoom?.status === "playing" ? multiplayerRoom.code : null }), joinDuel: code => { nav("multiplayer"); const input = root.querySelector<HTMLInputElement>("#room-code"); if (input) { input.value = code; void joinRoom(); } }, hostDuel: async () => { if (multiplayerRoom) return multiplayerRoom.code; nav("multiplayer"); await createRoom(); return multiplayerRoom ? (multiplayerRoom as Room).code : null; } });
