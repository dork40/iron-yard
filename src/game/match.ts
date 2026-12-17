// Round flow + economy for 5v5 bomb defusal (CS-style rules, numbers in seconds/dollars).
import type { Actor } from "./combat";
import type { Team } from "./weapons";

export const RULES = {
  freeze: 8, buyWindow: 25, round: 115, bombTimer: 40, plantTime: 3.2, defuse: 10, defuseKit: 5, roundEnd: 6,
  startMoney: 800, maxMoney: 16000, winElim: 3250, winObjective: 3500, lossBase: 1400, lossStep: 500, lossMax: 3400, plantBonus: 800,
};
export type MatchLength = "short" | "full" | "wingman";
export type RoundPhase = "warmup" | "freeze" | "live" | "planted" | "over" | "halftime" | "finished";
export type RoundEnd = "elimination" | "bomb" | "defuse" | "time";
export type MatchEvent =
  | { type: "phase"; phase: RoundPhase }
  | { type: "round-end"; winner: Team; reason: RoundEnd }
  | { type: "planted"; site: "A" | "B"; by: Actor }
  | { type: "defused"; by: Actor }
  | { type: "exploded" }
  | { type: "swap" }
  | { type: "match-over"; winner: Team };

export class Match {
  phase: RoundPhase = "warmup"; round = 0; score: Record<Team, number> = { attack: 0, defend: 0 };
  /** score by the team that STARTED on attack ("us" when the player started attacking) — survives side swaps */
  lossStreak: Record<Team, number> = { attack: 1, defend: 1 };
  phaseEnds = 0; roundStarted = 0; bomb?: { x: number; y: number; z: number; site: "A" | "B"; plantedAt: number; explodesAt: number };
  defusing?: { by: Actor; endsAt: number }; planting?: { by: Actor; endsAt: number; site: "A" | "B" };
  lastWinner?: Team; lastReason?: RoundEnd;
  constructor(readonly length: MatchLength, readonly emit: (e: MatchEvent) => void) {}
  get toWin() { return this.length === "short" ? 7 : this.length === "wingman" ? 9 : 13; }
  get half() { return this.length === "short" ? 6 : this.length === "wingman" ? 8 : 12; }
  timeLeft(now: number) { return Math.max(0, (this.phaseEnds - now) / 1000); }
  buyOpen(now: number) { return this.phase === "freeze" || ((this.phase === "live") && now - this.roundStarted < RULES.buyWindow * 1000); }

  startRound(now: number, actors: Actor[]) {
    this.round++; this.phase = "freeze"; this.phaseEnds = now + RULES.freeze * 1000; this.roundStarted = this.phaseEnds;
    this.bomb = undefined; this.defusing = undefined; this.planting = undefined;
    const pistolRound = this.round === 1 || this.round === this.half + 1;
    for (const a of actors) {
      if (pistolRound) { a.money = RULES.startMoney; a.primary = undefined; a.armor = 0; a.helmet = false; a.nades = {}; a.kit = false; a.ammo = {}; }
      if (!a.alive) { a.primary = undefined; a.armor = 0; a.helmet = false; a.nades = {}; a.kit = false; a.ammo = {}; a.secondary = a.team === "attack" ? "p18" : "k12"; }
      a.alive = true; a.health = 100; a.hasBomb = false; a.flashedUntil = 0; a.damageThisRound.clear();
    }
    const attackers = actors.filter(a => a.team === "attack");
    if (attackers.length) attackers[Math.floor(Math.random() * attackers.length)].hasBomb = true;
    this.emit({ type: "phase", phase: "freeze" });
  }

  tick(now: number, actors: Actor[]) {
    if ((this.phase === "freeze") && now >= this.phaseEnds) { this.phase = "live"; this.phaseEnds = now + RULES.round * 1000; this.emit({ type: "phase", phase: "live" }); }
    if (this.phase === "live" || this.phase === "planted") {
      const alive = (t: Team) => actors.some(a => a.team === t && a.alive);
      if (this.phase === "live") {
        if (!alive("attack")) return this.end("defend", "elimination", now, actors);
        if (!alive("defend")) return this.end("attack", "elimination", now, actors);
        if (now >= this.phaseEnds) return this.end("defend", "time", now, actors);
        if (this.planting && now >= this.planting.endsAt) {
          const by = this.planting.by, site = this.planting.site;
          this.bomb = { x: by.body.pos.x, y: by.body.pos.y, z: by.body.pos.z, site, plantedAt: now, explodesAt: now + RULES.bombTimer * 1000 };
          by.hasBomb = false; this.planting = undefined; this.phase = "planted"; this.phaseEnds = this.bomb.explodesAt;
          this.emit({ type: "planted", site, by });
        }
      } else if (this.bomb) {
        if (!alive("defend")) return this.end("attack", "elimination", now, actors);
        if (this.defusing && now >= this.defusing.endsAt) { this.emit({ type: "defused", by: this.defusing.by }); return this.end("defend", "defuse", now, actors); }
        if (now >= this.bomb.explodesAt) { this.emit({ type: "exploded" }); return this.end("attack", "bomb", now, actors); }
      }
    }
    if (this.phase === "over" && now >= this.phaseEnds) {
      if (this.score.attack >= this.toWin || this.score.defend >= this.toWin) return;
      if (this.round === this.half) { this.swapSides(actors); this.emit({ type: "swap" }); }
      this.startRound(now, actors);
    }
  }

  private end(winner: Team, reason: RoundEnd, now: number, actors: Actor[]) {
    this.phase = "over"; this.phaseEnds = now + RULES.roundEnd * 1000; this.score[winner]++; this.lastWinner = winner; this.lastReason = reason;
    this.planting = undefined; this.defusing = undefined;
    const loser: Team = winner === "attack" ? "defend" : "attack";
    const winCash = reason === "elimination" || reason === "time" ? RULES.winElim : RULES.winObjective;
    const lossCash = Math.min(RULES.lossMax, RULES.lossBase + RULES.lossStep * (this.lossStreak[loser] - 1));
    for (const a of actors) {
      let cash = a.team === winner ? winCash : lossCash;
      if (a.team === "attack" && loser === "attack" && this.bomb) cash += RULES.plantBonus;
      if (a.team === loser && reason === "time" && a.alive && a.team === "attack") cash = 0; // survived a lost timeout: no loss bonus
      a.money = Math.min(RULES.maxMoney, a.money + cash);
    }
    this.lossStreak[loser] = Math.min(5, this.lossStreak[loser] + 1); this.lossStreak[winner] = Math.max(1, this.lossStreak[winner] - 1);
    this.emit({ type: "round-end", winner, reason });
    if (this.score[winner] >= this.toWin) { this.phase = "finished"; this.emit({ type: "match-over", winner }); }
  }

  private swapSides(actors: Actor[]) {
    for (const a of actors) {
      a.team = a.team === "attack" ? "defend" : "attack";
      a.primary = undefined; a.secondary = a.team === "attack" ? "p18" : "k12"; a.armor = 0; a.helmet = false; a.nades = {}; a.kit = false; a.ammo = {};
    }
    this.score = { attack: this.score.defend, defend: this.score.attack };
    this.lossStreak = { attack: 1, defend: 1 };
  }

  beginPlant(by: Actor, site: "A" | "B", now: number) { if (this.phase === "live" && by.hasBomb && !this.planting) this.planting = { by, site, endsAt: now + RULES.plantTime * 1000 }; }
  cancelPlant(by: Actor) { if (this.planting?.by === by) this.planting = undefined; }
  beginDefuse(by: Actor, now: number) { if (this.phase === "planted" && !this.defusing) this.defusing = { by, endsAt: now + (by.kit ? RULES.defuseKit : RULES.defuse) * 1000 }; }
  cancelDefuse(by: Actor) { if (this.defusing?.by === by) this.defusing = undefined; }
}
