// Seeded solo rounds shared by party lobbies and tournaments. Same seed => same pattern for every player.
import { bottleMissPenalty, bottleScore, bottleTargetMs, bottlesPerWave, createBottleSchedule } from "../game/rules";
import { createTrail, scoreTrail, type TrailPoint } from "../game/trail";
import { mulberry32, seededBetween } from "../services/daily";
import { bindParallax, bottleArt, bottleColor, glassBurst, missMark, muzzle, pickBottle, rangeBackdrop, snapshot, type BottleKindName, type Drawn } from "../ui/bottle-art";
import { popText, sfx, shake } from "../ui/fx";
import { t } from "../i18n";

export type SoloMode = "original-quick-draw" | "bottle-shot" | "trail-trace";
export const soloModes: SoloMode[] = ["original-quick-draw", "bottle-shot", "trail-trace"];
export const soloName: Record<SoloMode, string> = { "original-quick-draw": "Quick Draw", "bottle-shot": "Bottle Shot", "trail-trace": "Trail Trace" };
export const soloBlurb: Record<SoloMode, string> = {
  "original-quick-draw": "Wait for DRAW, then fire. Lowest time wins. Jump the bell and you're out.",
  "bottle-shot": "20 seconds of bottles. Green and blue +10, red −10, wild shots −10.",
  "trail-trace": "Trace the trail left to right in one stroke. Progress and accuracy score.",
};
export const NO_SHOT = 9999;
export type RoundScore = { value: number; text: string };

export const lowerIsBetter = (mode: SoloMode) => mode === "original-quick-draw";
export function compare(mode: SoloMode, a: number, b: number) { return lowerIsBetter(mode) ? a - b : b - a; } // <0 when a is better
export function formatScore(mode: SoloMode, value: number) {
  if (mode === "original-quick-draw") return value >= NO_SHOT ? "NO SHOT" : `${value} ms`;
  return mode === "trail-trace" ? `${value} pts` : `${value}`;
}
export function newSeed() { return crypto.getRandomValues(new Uint32Array(1))[0]!; }

// Plays one round inside `host`; resolves with the score. `abort` tears it down early.
export function playRound(host: HTMLElement, mode: SoloMode, seed: number, label: string, signal?: AbortSignal): Promise<RoundScore> {
  if (mode === "original-quick-draw") return quickDraw(host, seed, label, signal);
  if (mode === "bottle-shot") return bottleShot(host, seed, label, signal);
  return trailTrace(host, seed, label, signal);
}

function frame(host: HTMLElement, mode: SoloMode, label: string, inner: string) {
  host.innerHTML = `<section class="sg-stage sg-${mode}" data-phase="ready"><header class="sg-stage-head"><span class="sg-chip">${soloName[mode].toUpperCase()}</span><b>${label}</b><span class="sg-timer"></span></header>${inner}</section>`;
  return host.querySelector<HTMLElement>(".sg-stage")!;
}

function quickDraw(host: HTMLElement, seed: number, label: string, signal?: AbortSignal): Promise<RoundScore> {
  const stage = frame(host, "original-quick-draw", label, `<button class="sg-qd-target" aria-label="Fire"><span class="sg-qd-word">STEADY…</span><small>Click, tap or press Space on DRAW</small></button>`);
  const word = stage.querySelector<HTMLElement>(".sg-qd-word")!;
  const waitMs = seededBetween(mulberry32(seed), 1600, 4200);
  return new Promise(resolve => {
    let drawAt = 0, done = false;
    const finish = (score: RoundScore) => {
      if (done) return; done = true;
      window.clearTimeout(drawTimer); window.clearTimeout(lateTimer);
      window.removeEventListener("keydown", onKey, true);
      stage.dataset.phase = "done"; word.textContent = score.text;
      window.setTimeout(() => resolve(score), 900);
    };
    const fire = () => {
      if (done) return;
      if (!drawAt) { stage.dataset.result = "false"; finish({ value: NO_SHOT, text: "FALSE START" }); return; }
      const ms = Math.max(1, Math.round(performance.now() - drawAt));
      finish({ value: ms, text: `${ms} ms` });
    };
    const onKey = (event: KeyboardEvent) => { if (event.code === "Space" || event.code === "Enter") { event.preventDefault(); event.stopPropagation(); fire(); } };
    const drawTimer = window.setTimeout(() => { stage.dataset.phase = "draw"; word.textContent = "DRAW!"; drawAt = performance.now(); }, waitMs);
    const lateTimer = window.setTimeout(() => finish({ value: NO_SHOT, text: "TOO SLOW" }), waitMs + 3000);
    stage.querySelector("button")!.addEventListener("pointerdown", event => { event.preventDefault(); fire(); });
    window.addEventListener("keydown", onKey, true);
    signal?.addEventListener("abort", () => finish({ value: NO_SHOT, text: "ABANDONED" }));
  });
}

const socialBottleMs = 20_000;
const graceMs = 220;
function bottleShot(host: HTMLElement, seed: number, label: string, signal?: AbortSignal): Promise<RoundScore> {
  const stage = frame(host, "bottle-shot", label, `<div class="sg-range bottle-range" role="application" aria-label="Shooting range">${rangeBackdrop()}</div><p class="sg-score"><b>0</b> <span class="sg-streak"></span> <span class="sg-acc"></span></p>`);
  const range = stage.querySelector<HTMLElement>(".sg-range")!;
  const scoreEl = stage.querySelector<HTMLElement>(".sg-score b")!;
  const streakEl = stage.querySelector<HTMLElement>(".sg-streak")!;
  const accEl = stage.querySelector<HTMLElement>(".sg-acc")!;
  const timer = stage.querySelector<HTMLElement>(".sg-timer")!;
  const schedule = createBottleSchedule(seed);
  stage.dataset.phase = "playing";
  bindParallax(range);
  return new Promise(resolve => {
    let score = 0, wave = -1, done = false, shots = 0, good = 0, streak = 0, bestStreak = 0, swapAt = 0, lastShot = -Infinity;
    let prev: Drawn[] = [];
    const start = performance.now();
    const hud = () => { scoreEl.textContent = String(score); streakEl.textContent = streak >= 2 ? `· ${t("STREAK")} ${streak}` : ""; accEl.textContent = shots ? `· ${Math.round(good / shots * 100)}%` : ""; };
    const showWave = (index: number) => {
      prev = snapshot(range, ".sg-bottle:not(.hit)"); swapAt = performance.now();
      range.querySelectorAll(".sg-bottle").forEach(b => b.remove());
      schedule.slice(index * bottlesPerWave, (index + 1) * bottlesPerWave).forEach(target => {
        const b = document.createElement("button");
        b.className = `sg-bottle bottle bottle-${target.kind}`; b.dataset.kind = target.kind; b.dataset.id = String(target.id);
        b.style.left = `${target.x}%`; b.style.top = `${target.y}%`; b.tabIndex = -1;
        b.setAttribute("aria-label", `${target.kind} bottle`);
        b.innerHTML = bottleArt(target.kind, target.id);
        range.append(b);
      });
    };
    const hit = (d: Drawn) => {
      const kind = (d.el.dataset.kind ?? "green") as BottleKindName;
      if (d.el.classList.contains("hit")) return false;
      d.el.classList.add("hit");
      score += bottleScore(kind); shots++;
      if (kind === "red") streak = 0; else { good++; streak++; bestStreak = Math.max(bestStreak, streak); }
      const cx = (d.left + d.right) / 2, cy = (d.top + d.bottom) / 2;
      sfx("gunshot"); sfx("glass"); glassBurst(cx, cy, bottleColor[kind], false);
      popText(cx, d.top, kind === "red" ? "−10" : "+10", kind === "red" ? "bad" : "good"); shake(range, kind === "red" ? 5 : 2);
      return true;
    };
    // pointerdown + geometric hitbox: no clip-path dead zones, nothing lost to a wave swap mid-press.
    range.addEventListener("pointerdown", event => {
      if (done || (event.pointerType === "mouse" && event.button !== 0)) return;
      event.preventDefault();
      const now = performance.now(); if (now - lastShot < 110) return; lastShot = now;
      const touch = event.pointerType !== "mouse";
      const fresh = pickBottle(snapshot(range, ".sg-bottle:not(.hit)"), event.clientX, event.clientY, touch);
      const old = now - swapAt < graceMs ? pickBottle(prev.filter(p => !p.el.classList.contains("hit")), event.clientX, event.clientY, touch) : undefined;
      const d = now - swapAt < 150 ? old ?? fresh : fresh ?? old; // nobody reacts to a brand-new bottle in <150 ms
      muzzle(event.clientX, event.clientY);
      const landed = Boolean(d && hit(d));
      range.dispatchEvent(new CustomEvent("sg:shot", { bubbles: true, detail: { hit: landed } })); // for tests / spectators
      if (landed) { hud(); return; }
      score += bottleMissPenalty; shots++; streak = 0; hud();
      missMark(range, event.clientX, event.clientY); sfx("gunshot"); if (shots % 2) sfx("ricochet");
      range.classList.remove("miss"); void range.offsetWidth; range.classList.add("miss");
    });
    const loop = () => {
      if (done) return;
      const t = performance.now() - start;
      const left = Math.max(0, socialBottleMs - t);
      timer.textContent = `${(left / 1000).toFixed(1)}s`;
      const w = Math.floor(t / bottleTargetMs);
      if (w !== wave) { wave = w; showWave(w); }
      if (left <= 0) end(); else requestAnimationFrame(loop);
    };
    const end = () => {
      if (done) return; done = true; stage.dataset.phase = "done";
      const acc = shots ? Math.round(good / shots * 100) : 0;
      range.querySelectorAll(".sg-bottle").forEach(b => b.remove());
      range.insertAdjacentHTML("beforeend", `<p class="sg-final">${score} ${t("POINTS")}<small>${t("Accuracy")} ${acc}% · ${t("best streak")} ${bestStreak}</small></p>`);
      window.setTimeout(() => resolve({ value: score, text: `${score} pts` }), 900);
    };
    signal?.addEventListener("abort", end);
    sfx("reload");
    requestAnimationFrame(loop);
  });
}

const traceMs = 12_000;
function trailTrace(host: HTMLElement, seed: number, label: string, signal?: AbortSignal): Promise<RoundScore> {
  const stage = frame(host, "trail-trace", label, `<canvas class="sg-trail" width="960" height="480" aria-label="Trail to trace"></canvas><p class="sg-score">Press on the left post and drag along the trail.</p>`);
  const canvas = stage.querySelector<HTMLCanvasElement>("canvas")!;
  const ctx = canvas.getContext("2d")!;
  const note = stage.querySelector<HTMLElement>(".sg-score")!;
  const timer = stage.querySelector<HTMLElement>(".sg-timer")!;
  const trail = createTrail(seed);
  const points: TrailPoint[] = [];
  const draw = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(201,162,90,.35)"; ctx.lineWidth = 34;
    ctx.beginPath(); trail.forEach((p, i) => i ? ctx.lineTo(p.x * canvas.width, p.y * canvas.height) : ctx.moveTo(p.x * canvas.width, p.y * canvas.height)); ctx.stroke();
    ctx.setLineDash([10, 12]); ctx.strokeStyle = "#c9a25a"; ctx.lineWidth = 3; ctx.stroke(); ctx.setLineDash([]);
    const a = trail[0]!, z = trail[trail.length - 1]!;
    ctx.fillStyle = "#7fb86a"; ctx.beginPath(); ctx.arc(a.x * canvas.width, a.y * canvas.height, 12, 0, 7); ctx.fill();
    ctx.fillStyle = "#e0662e"; ctx.beginPath(); ctx.arc(z.x * canvas.width, z.y * canvas.height, 12, 0, 7); ctx.fill();
    if (points.length) { ctx.strokeStyle = "#ff8a4a"; ctx.lineWidth = 6; ctx.beginPath(); points.forEach((p, i) => i ? ctx.lineTo(p.x * canvas.width, p.y * canvas.height) : ctx.moveTo(p.x * canvas.width, p.y * canvas.height)); ctx.stroke(); }
  };
  draw();
  stage.dataset.phase = "playing";
  return new Promise(resolve => {
    let tracing = false, done = false;
    const start = performance.now();
    const at = (event: PointerEvent) => { const r = canvas.getBoundingClientRect(); return { x: (event.clientX - r.left) / r.width, y: (event.clientY - r.top) / r.height }; };
    const end = () => {
      if (done) return; done = true; stage.dataset.phase = "done";
      const result = scoreTrail(points, trail);
      note.textContent = `${result.score} PTS · ${result.progress}% ridden · ${result.accuracy}% on the trail`;
      window.setTimeout(() => resolve({ value: result.score, text: `${result.score} pts` }), 1100);
    };
    canvas.addEventListener("pointerdown", event => { if (done) return; tracing = true; canvas.setPointerCapture?.(event.pointerId); points.push(at(event)); draw(); });
    canvas.addEventListener("pointermove", event => { if (!tracing || done) return; points.push(at(event)); draw(); });
    canvas.addEventListener("pointerup", () => { if (tracing) end(); });
    const loop = () => { if (done) return; const left = Math.max(0, traceMs - (performance.now() - start)); timer.textContent = `${(left / 1000).toFixed(1)}s`; if (left <= 0) end(); else requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
    signal?.addEventListener("abort", end);
  });
}
