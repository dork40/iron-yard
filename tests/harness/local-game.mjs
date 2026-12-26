// For the online tests: the real game server on this computer, and a line to it that can be held up or made slow.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import net from "node:net";

export const listen = async server => { server.listen(0, "127.0.0.1"); await new Promise(ok => server.once("listening", ok)); return server.address().port; };

export function built() {
  if (existsSync("server/dist/index.js") && existsSync("server/node_modules")) return true;
  assert(!process.env.CI, "the game server is not built");
  console.log("online checks skipped: the game server is not built (npm ci --prefix server && npm run build --prefix server)"); return false;
}

export async function localGame() {
  const line = { held: undefined, delay: () => 0 }, free = net.createServer(), gamePort = await listen(free); await new Promise(ok => free.close(ok));
  const proxy = net.createServer(a => {
    const b = net.connect(gamePort, "127.0.0.1"); a.setNoDelay(); b.setNoDelay();
    for (const [from, to] of [[a, b], [b, a]]) {
      let last = 0; // everything arrives in order, also when one piece takes longer
      const later = go => { if (line.held) return line.held.push(() => later(go)); const now = performance.now(); last = Math.max(last, now + line.delay()); last > now ? setTimeout(go, last - now) : go(); };
      from.on("data", d => later(() => to.write(d))); from.on("close", () => later(() => to.destroy())); from.on("error", () => {});
    }
  });
  line.url = `http://127.0.0.1:${await listen(proxy)}`;
  line.hold = () => { line.held = []; };
  line.release = () => { const waiting = line.held; line.held = undefined; for (const go of waiting) go(); };
  let game;
  line.start = async origin => {
    game = spawn(process.execPath, ["server/dist/index.js"], { env: { ...process.env, NODE_ENV: "", PORT: String(gamePort), ALLOWED_ORIGINS: origin }, stdio: ["ignore", "ignore", "inherit"] });
    for (let n = 0; n < 100; n++) if (await fetch(`http://127.0.0.1:${gamePort}/health`).then(r => r.ok, () => false)) return; else await new Promise(ok => setTimeout(ok, 100));
    throw new Error("the game server does not start");
  };
  line.close = () => { game?.kill(); proxy.close(); };
  return line;
}
