// Deterministic lag-compensation check (no network): a target strafes at 6 m/s; the shooter aims where the target
// was 230 ms ago (what a 150 ms-RTT player sees). With the view time (vt) the server rewinds and the shot lands;
// without it (old protocol) the same shot misses. Run after `npm run build`: node scripts/lagcomp-test.mjs
import { IyGame } from "../dist/iy/game.js";
const g = new IyGame("dm", "sandstone", [{ id: 1, name: "Shooter", team: "attack", bot: false }, { id: 2, name: "Target", team: "defend", bot: false }]);
const [S, T] = [g.seat(1), g.seat(2)];
let now = performance.now(); const dt = 1000 / 60, place = (a, x, z) => { a.body.pos.set(x, 0, z); a.body.vel.set(0, 0, 0); };
function run(withVt, lagMs) {
  for (const a of g.actors) { a.alive = true; a.health = 100; a.armor = 0; }
  place(S.actor, 2, 47.5); let x = -2, dir = 1, aimAt;
  const want = 60; // shoot after 1 s of strafing
  for (let i = 0; i < want + 30; i++) {
    x += dir * 6 * dt / 1000; if (x > 6 || x < -2) dir = -dir; place(T.actor, x, 41);
    now += dt; g.step(dt / 1000, now);
    if (i === want - Math.round(lagMs / dt)) aimAt = { x, t: now }; // what the shooter's screen shows at fire time
    if (i === want) {
      const dx = aimAt.x - 2, dz = 41 - 47.5, dy = 1.25 - 1.63;
      g.shot(1, Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)), withVt ? aimAt.t : undefined);
    }
  }
  return T.actor.health < 100;
}
const results = [];
for (const lag of [0, 100, 230, 280]) results.push({ viewLagMs: lag, hitWithLagComp: run(true, lag), hitWithout: run(false, lag) });
console.table(results);
const ok = results.every(r => r.hitWithLagComp) && results.filter(r => r.viewLagMs >= 100).every(r => !r.hitWithout);
console.log(ok ? "PASS lag compensation" : "FAIL lag compensation"); process.exit(ok ? 0 : 1);
