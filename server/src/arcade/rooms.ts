// Arcade multiplayer rooms over WebSocket (/v1/arcade) for the static games in site/arcade/ (Bottle Brawl,
// Dust Devil Derby). Room codes are 4 letters (first letter = region). The server owns the whole simulation at
// a fixed 60 Hz: clients only send inputs, consumed one per tick (so a modified client can't move faster or
// throw more often), and get 20 Hz snapshots with the last input they acknowledged for prediction replay.
import type { IncomingMessage } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { z } from "zod";
import { BrawlGame } from "./brawl-sim.js";
import { DerbyGame } from "./derby-sim.js";

type GameId = "brawl" | "derby";
type Sim = { step(dt: number, inputs: Map<number, object>): void; snapshot(): object; results(): object[]; drop(id: number): void; events: object[]; ended: boolean };
type Conn = { ws: WebSocket; id: number; name: string; room?: Room; q: number[][]; last?: number[]; ack: number; seq: number };
type Room = { code: string; game: GameId; host: number; conns: Conn[]; sim?: Sim; state: "lobby" | "playing" | "results"; results?: object[]; resultsAt: number; slots: Map<number, number> };

const MAX_ROOMS = Math.max(1, Number(process.env.ARCADE_MAX_ROOMS ?? 60) || 60), MAX_PLAYERS = 4, TICK = 60, SNAP_EVERY = 3, PROTOCOL = 1;
const REGION = (process.env.ARENA_REGION ?? "us-west").trim().slice(0, 32) || "us-west";
const PREFIX = ((process.env.IY_CODE_PREFIX ?? "").trim().toUpperCase().slice(0, 1) || (REGION.startsWith("eu") ? "E" : REGION.startsWith("us-east") ? "U" : REGION.startsWith("ap") || REGION.startsWith("sg") ? "S" : "W")).replace(/[^A-Z]/, "W");
const rooms = new Map<string, Room>();
let nextId = 1;

const num = z.number().finite();
const msg = z.discriminatedUnion("t", [
  z.object({ t: z.literal("hello"), name: z.string().max(40) }),
  z.object({ t: z.literal("create"), game: z.enum(["brawl", "derby"]) }),
  z.object({ t: z.literal("join"), code: z.string().regex(/^[A-Za-z]{4}$/), game: z.enum(["brawl", "derby"]) }),
  z.object({ t: z.literal("start") }),
  z.object({ t: z.literal("leave") }),
  z.object({ t: z.literal("ping"), c: num }),
  // a batch of inputs: s = sequence number of the first, k = rows of numbers (game-specific, clamped below)
  z.object({ t: z.literal("in"), s: z.number().int().min(1).max(2 ** 31), k: z.array(z.array(num).max(5)).min(1).max(8) }),
]);
const send = (c: Conn, m: object) => { if (c.ws.readyState === c.ws.OPEN) c.ws.send(JSON.stringify(m)); };
const cleanName = (s: string) => s.replace(/[^\p{L}\p{N} _.'\-]/gu, "").trim().slice(0, 14) || "Stranger";
const newCode = () => { const A = "ABCDEFGHJKLMNPQRSTUVWXYZ"; let c: string; do { c = PREFIX + Array.from({ length: 3 }, () => A[Math.floor(Math.random() * A.length)]).join(""); } while (rooms.has(c)); return c; };
const clamp = (v: number | undefined, a: number, b: number) => Math.max(a, Math.min(b, Number.isFinite(v) ? v as number : 0));

function freeSlot(r: Room) { for (let s = 0; s < MAX_PLAYERS; s++) if (![...r.slots.values()].includes(s)) return s; return -1; }
function roster(r: Room) { return r.conns.map(c => ({ id: c.id, name: c.name, slot: r.slots.get(c.id) ?? 0 })); }
function broadcastRoom(r: Room) { for (const c of r.conns) send(c, { t: "room", code: r.code, game: r.game, host: r.host, you: c.id, players: roster(r), state: r.state, results: r.results, region: REGION }); }
function leave(c: Conn) {
  const r = c.room; if (!r) return; c.room = undefined;
  r.conns = r.conns.filter(x => x !== c); r.slots.delete(c.id);
  if (!r.conns.length) { rooms.delete(r.code); return; }
  if (r.host === c.id) r.host = r.conns[0].id;
  if (r.sim) { r.sim.drop(c.id); r.sim.events.push({ e: "left", id: c.id, name: c.name }); }
  broadcastRoom(r);
}
function start(r: Room) {
  const ros = roster(r);
  r.sim = (r.game === "brawl" ? new BrawlGame(ros) : new DerbyGame(ros)) as unknown as Sim;
  r.state = "playing"; r.results = undefined;
  for (const c of r.conns) { c.q = []; c.last = undefined; send(c, { t: "start", game: r.game, you: c.id, players: ros, ack: c.ack }); }
  broadcastRoom(r);
}
// turn a raw input row into the sim's input object, clamped. Repeats (no fresh input this tick) drop one-shots.
function decode(game: GameId, k: number[] | undefined, fresh: boolean) {
  if (!k) return {};
  if (game === "brawl") return { mx: clamp(k[0], -1, 1), my: clamp(k[1], -1, 1), a: clamp(k[2], -7, 7), fire: fresh && k[3] === 1, dash: fresh && k[4] === 1 };
  return { mx: clamp(k[0], -1, 1), my: clamp(k[1], -1, 1), boost: fresh && k[2] === 1 };
}

export function attachArcade(origins: string[]) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 2048 });
  wss.on("connection", (ws: WebSocket, request: IncomingMessage) => {
    const origin = request.headers.origin;
    if (origins.length && (!origin || !origins.includes(origin))) return ws.close(1008, "Untrusted browser origin.");
    const c: Conn = { ws, id: nextId++, name: "Stranger", q: [], ack: 0, seq: 0 };
    let windowAt = Date.now(), count = 0, alive = true;
    ws.on("pong", () => { alive = true; });
    const hb = setInterval(() => { if (!alive) return ws.terminate(); alive = false; ws.ping(); }, 20_000);
    send(c, { t: "welcome", v: PROTOCOL, region: REGION, prefix: PREFIX });
    ws.on("message", raw => {
      const now = Date.now(); if (now - windowAt >= 1000) { windowAt = now; count = 0; }
      if (++count > 90) return ws.close(1008, "Message rate exceeded.");
      let parsed; try { parsed = msg.safeParse(JSON.parse(raw.toString())); } catch { return send(c, { t: "err", msg: "Malformed message." }); }
      if (!parsed.success) return send(c, { t: "err", msg: "Invalid message." });
      const m = parsed.data, r = c.room;
      switch (m.t) {
        case "hello": c.name = cleanName(m.name); if (r) broadcastRoom(r); return;
        case "ping": return send(c, { t: "pong", c: m.c });
        case "create": {
          if (r) leave(c);
          if (rooms.size >= MAX_ROOMS) return send(c, { t: "err", msg: "The server is full right now. Try again in a minute." });
          const room: Room = { code: newCode(), game: m.game, host: c.id, conns: [c], state: "lobby", resultsAt: 0, slots: new Map([[c.id, 0]]) };
          rooms.set(room.code, room); c.room = room; broadcastRoom(room); return;
        }
        case "join": {
          const room = rooms.get(m.code.toUpperCase());
          if (!room) return send(c, { t: "err", msg: "No room with that code. Check the letters." });
          if (room.game !== m.game) return send(c, { t: "err", msg: `That code is for ${room.game === "brawl" ? "Bottle Brawl" : "Dust Devil Derby"}.` });
          if (room === r) return broadcastRoom(room);
          if (room.conns.length >= MAX_PLAYERS) return send(c, { t: "err", msg: "That room is full (4 players)." });
          if (room.state === "playing") return send(c, { t: "err", msg: "That round is already under way. Try again when it ends." });
          if (r) leave(c);
          room.conns.push(c); room.slots.set(c.id, freeSlot(room)); c.room = room; broadcastRoom(room); return;
        }
        case "leave": leave(c); return;
        case "start": if (r && r.host === c.id && r.state !== "playing") start(r); return;
        case "in": {
          if (m.s + m.k.length - 1 <= c.seq) return; // stale or replayed batch
          if (!r?.sim) { c.seq = c.ack = m.s + m.k.length - 1; return; } // between rounds: just keep the count in step
          const skip = Math.max(0, c.seq + 1 - m.s); // overlap with what we already have
          for (let i = skip; i < m.k.length; i++) c.q.push(m.k[i]);
          c.seq = m.s + m.k.length - 1;
          if (c.q.length > 12) { const drop = c.q.length - 4; c.q.splice(0, drop); c.ack += drop; } // lag spike: catch up instead of running behind
          return;
        }
      }
    });
    ws.on("close", () => { clearInterval(hb); leave(c); });
    ws.on("error", () => undefined);
  });

  let tick = 0;
  setInterval(() => {
    tick++;
    for (const r of rooms.values()) {
      const sim = r.sim; if (!sim) continue;
      try {
        const inputs = new Map<number, object>();
        for (const c of r.conns) {
          const k = c.q.shift(); if (k) { c.last = k; c.ack++; }
          inputs.set(c.id, decode(r.game, k ?? c.last, !!k));
        }
        sim.step(1 / TICK, inputs);
      } catch (e) { console.error("arcade step", e); }
      if (tick % SNAP_EVERY === 0 || sim.ended) {
        const snap = sim.snapshot(), ev = sim.events.splice(0);
        for (const c of r.conns) send(c, { t: "snap", ...snap, ack: c.ack, ev });
      }
      if (sim.ended) {
        r.results = sim.results(); r.sim = undefined; r.state = "results"; r.resultsAt = Date.now();
        for (const c of r.conns) { c.ack += c.q.length; c.q = []; send(c, { t: "end", results: r.results }); }
        broadcastRoom(r);
      }
    }
  }, 1000 / TICK).unref();
  return { wss, stats: () => ({ arcadeGames: ["brawl", "derby"], arcadeRooms: rooms.size, arcadePlayers: [...rooms.values()].reduce((n, r) => n + r.conns.length, 0) }) };
}
