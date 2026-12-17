// Bot takeover rules on the authoritative server (run after `npm run build`): node scripts/takeover-test.mjs
import assert from "node:assert/strict";
import { IyGame } from "../dist/iy/game.js";

const roster = [
  { id: 1, name: "Alice", team: "attack", bot: false }, { id: 2, name: "Nova", team: "attack", bot: true },
  { id: 3, name: "Rook", team: "defend", bot: true }, { id: 4, name: "Bob", team: "defend", bot: false },
];
const g = new IyGame("bomb", "sandstone", roster, "rookie");
const seat = id => g.seat(id), A = id => seat(id).actor;
assert.equal(g.takeover(1, 2), false, "not while alive");
A(1).alive = false; A(1).health = 0;
g.match.phase = "freeze"; assert.equal(g.takeover(1, 2), false, "not in freeze time");
g.match.phase = "live";
assert.equal(g.takeover(1, 3), false, "not an enemy bot");
assert.equal(g.takeover(4, 2), false, "a living human can't");
g.match.planting = { by: A(2), endsAt: performance.now() + 3000, site: "A" };
assert.equal(g.takeover(1, 2), false, "not while the bot is planting");
g.match.planting = undefined;
const hp = A(2).health = 63, money = A(2).money = 2350;
assert.equal(g.takeover(1, 2), true, "dead + same team + bot alive + live round");
assert.ok(g.events.some(e => e.e === "takeover" && e.id === 1 && e.bot === 2), "takeover event broadcast");
assert.ok(!g.brains.some(b => b.actor === A(2)), "the bot leaves the AI");
assert.equal(seat(2).human, true); assert.equal(A(2).health, hp); assert.equal(A(2).money, money);
assert.equal(g.seatFor(1), seat(2), "player 1's input now drives the bot");
// movement + shots route to the bot
const p = A(2).body.pos.clone();
g.input(1, { s: 5, p: [p.x + .1, p.y, p.z], yaw: 1, pitch: 0, cr: 0, slot: A(2).slot, use: false });
assert.ok(Math.abs(A(2).body.pos.x - (p.x + .1)) < 1e-6 && A(2).yaw === 1, "input moved the controlled bot");
g.shot(1, 1, 0); assert.equal(seat(2).pendingShots.length, 1, "shot queued on the bot");
assert.equal(g.snapshot(1, performance.now(), []).me.primary, A(2).primary, "snapshot 'me' is the controlled body");
// kill credit
const before = A(1).kills, botBefore = A(2).kills;
g["onKill"](A(2), A(3), "ak", true);
assert.equal(A(1).kills, before + 1, "kill credited to the player"); assert.equal(A(2).kills, botBefore, "not to the bot");
// once per round
A(2).alive = false;
assert.equal(g.takeover(1, 2), false, "once per round");
// round end hands the bot back
g.releaseAll();
assert.equal(seat(2).human, false); assert.ok(g.brains.some(b => b.actor === A(2)), "bot back on AI"); assert.equal(g.seatFor(1), seat(1));
g.match.round++; A(2).alive = true; assert.equal(g.takeover(1, 2), true, "allowed again next round");
console.log("takeover (server): ok");
process.exit(0);
