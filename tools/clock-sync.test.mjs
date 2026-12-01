// Clock-sync math check: simulate a guest 150 ms RTT from the host with jitter + occasional spikes and a random
// clock skew, then measure how far apart the two DRAW! instants land (host schedules at T on its clock, guest converts).
// Run: node tools/clock-sync.test.mjs (Node 23+ strips the TS types)
import { ClockSync } from "../src/game/clock-sync.ts";
let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
function trial(oneWay, jit, spikes, asym = 0) {
  const skew = (rnd() - .5) * 20000; // guest clock is off by up to ±10 s
  const c = new ClockSync(16); let t = 0, naiveBest = Infinity, naiveOff = 0;
  for (let i = 0; i < 16; i++) {
    t += 100; const up = oneWay + asym + rnd() * jit + (rnd() < spikes ? 80 * rnd() : 0), down = oneWay - asym + rnd() * jit + (rnd() < spikes ? 80 * rnd() : 0);
    const sent = t + skew, hostNow = t + up, recv = t + up + down + skew;
    c.add(sent, hostNow, recv);
    if (recv - sent < naiveBest) { naiveBest = recv - sent; naiveOff = hostNow - (sent + (recv - sent) / 2); }
  }
  // host DRAW! at host time H; guest fires at H - offset on its own clock = true time (H - offset) - skew
  return { err: Math.abs(-c.offset - skew), naive: Math.abs(-naiveOff - skew) };
}
for (const [name, ow, jit, sp, asym] of [["LAN 10ms", 5, 2, 0, 0], ["US-EU 150ms ±15", 75, 30, 0, 0], ["150ms + 20% spikes", 75, 30, .2, 0], ["150ms, 10ms route asymmetry", 75, 30, .1, 10]]) {
  const r = Array.from({ length: 2000 }, () => trial(ow, jit, sp, asym)), e = r.map(x => x.err).sort((a, b) => a - b), n = r.map(x => x.naive).sort((a, b) => a - b);
  console.log(`${name.padEnd(30)} median-of-3-best: p50 ${e[1000].toFixed(1)} ms p99 ${e[1980].toFixed(1)} ms | single-best (old): p50 ${n[1000].toFixed(1)} p99 ${n[1980].toFixed(1)}`);
  if (asym === 0 && e[1980] > 20) { console.log("FAIL: DRAW! misalignment > 20 ms"); process.exitCode = 1; }
}
