// Iron Yard online rooms over WebSocket (/v1/iy): create/join by 4-letter code, auto-balanced teams, host starts,
// bots fill empty slots, 60 Hz server simulation, 20 Hz snapshots. All input is validated and rate-limited.
import type { IncomingMessage } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { z } from "zod";
import { IyGame } from "./game.js";
import { arenaMapIds, type ArenaMapId } from "../shared/map-data.js";
import { IY_PROTOCOL, type NetMode, type NetTeam, type RosterEntry, type ServerMsg } from "../shared/net-protocol.js";

const MAX_ROOMS = Math.max(1, Number(process.env.IY_MAX_ROOMS ?? 40) || 40), MAX_HUMANS = 10, TICK = 60, SNAP_EVERY = 3;
const BOT_NAMES = ["Rook", "Vance", "Mako", "Dune", "Hex", "Kilo", "Brick", "Nova", "Ash", "Juno", "Rhett", "Cole", "Wren", "Sable", "Ike", "Dax"];
type Conn = { ws: WebSocket; id: number; name: string; room?: Room; team?: NetTeam };
type Room = { code: string; mode: NetMode; size: 2 | 5; map: ArenaMapId; host: number; conns: Conn[]; game?: IyGame; roster: RosterEntry[]; createdAt: number; idleSince: number };
const rooms = new Map<string, Room>();
let nextId = 1;

const num = z.number().finite();
const vec = z.tuple([num.min(-500).max(500), num.min(-50).max(100), num.min(-500).max(500)]);
const msg = z.discriminatedUnion("t", [
  z.object({ t: z.literal("hello"), name: z.string().max(40), v: z.number().int() }),
  z.object({ t: z.literal("create"), mode: z.enum(["bomb", "dm"]), size: z.union([z.literal(2), z.literal(5)]), map: z.string().max(32) }),
  z.object({ t: z.literal("join"), code: z.string().regex(/^[A-Za-z]{4}$/) }),
  z.object({ t: z.literal("start") }),
  z.object({ t: z.literal("leave") }),
  z.object({ t: z.literal("in"), p: vec, yaw: num.min(-1e4).max(1e4), pitch: num.min(-2).max(2), cr: num.min(0).max(1), slot: z.enum(["primary", "secondary", "melee"]), use: z.boolean() }),
  z.object({ t: z.literal("shot"), yaw: num.min(-1e4).max(1e4), pitch: num.min(-2).max(2) }),
  z.object({ t: z.literal("buy"), item: z.string().max(16) }),
  z.object({ t: z.literal("reload") }),
  z.object({ t: z.literal("nade"), k: z.enum(["he", "flash", "smoke"]), yaw: num.min(-1e4).max(1e4), pitch: num.min(-2).max(2) }),
  z.object({ t: z.literal("ping"), c: num }),
]);

const send = (c: Conn, m: ServerMsg) => { if (c.ws.readyState === c.ws.OPEN) c.ws.send(JSON.stringify(m)); };
const cleanName = (s: string) => s.replace(/[^\p{L}\p{N} _.\-]/gu, "").trim().slice(0, 16) || "Player";
const newCode = () => { const A = "ABCDEFGHJKLMNPQRSTUVWXYZ"; let c: string; do { c = Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join(""); } while (rooms.has(c)); return c; };

function lobbyRoster(r: Room): RosterEntry[] { return r.conns.map(c => ({ id: c.id, name: c.name, team: c.team ?? "attack", bot: false })); }
function balance(r: Room) { // humans alternate attack/defend in join order
  r.conns.forEach((c, i) => { c.team = i % 2 === 0 ? "attack" : "defend"; });
}
function broadcastRoom(r: Room) {
  const players = r.game ? r.roster.map(e => ({ ...e, bot: e.bot || !r.conns.some(c => c.id === e.id) })) : lobbyRoster(r);
  for (const c of r.conns) send(c, { t: "room", code: r.code, mode: r.mode, size: r.size, map: r.map, host: r.host, you: c.id, players, state: r.game ? "playing" : "lobby" });
}
function leave(c: Conn) {
  const r = c.room; if (!r) return; c.room = undefined;
  r.conns = r.conns.filter(x => x !== c);
  if (!r.conns.length) { rooms.delete(r.code); return; }
  if (r.host === c.id) r.host = r.conns[0].id;
  if (r.game) { r.game.botify(c.id); r.game.emit({ e: "msg", text: `${c.name} left — a bot took over` }); }
  else balance(r);
  broadcastRoom(r);
}
function start(r: Room) {
  const roster: RosterEntry[] = r.conns.map(c => ({ id: c.id, name: c.name, team: c.team ?? "attack", bot: false }));
  const names = [...BOT_NAMES].sort(() => Math.random() - .5); let bi = 0, botId = 1000;
  for (const team of ["attack", "defend"] as NetTeam[]) {
    const have = roster.filter(e => e.team === team).length;
    for (let i = have; i < r.size; i++) roster.push({ id: botId++, name: names[bi++ % names.length], team, bot: true });
  }
  r.roster = roster; r.game = new IyGame(r.mode, r.map, roster);
  for (const c of r.conns) send(c, { t: "start", mode: r.mode, map: r.map, you: c.id, roster, toWin: r.game.toWin });
  broadcastRoom(r);
}

export function attachIronYard(origins: string[]) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 2048 });
  wss.on("connection", (ws: WebSocket, request: IncomingMessage) => {
    const origin = request.headers.origin;
    if (origins.length && (!origin || !origins.includes(origin))) return ws.close(1008, "Untrusted browser origin.");
    const c: Conn = { ws, id: nextId++, name: "Player" };
    let windowAt = Date.now(), count = 0, alive = true;
    ws.on("pong", () => { alive = true; });
    const hb = setInterval(() => { if (!alive) return ws.terminate(); alive = false; ws.ping(); }, 20_000);
    send(c, { t: "welcome", v: IY_PROTOCOL });
    ws.on("message", raw => {
      const now = Date.now(); if (now - windowAt >= 1000) { windowAt = now; count = 0; }
      if (++count > 120) return ws.close(1008, "Message rate exceeded.");
      let parsed; try { parsed = msg.safeParse(JSON.parse(raw.toString())); } catch { return send(c, { t: "err", msg: "Malformed message." }); }
      if (!parsed.success) return send(c, { t: "err", msg: "Invalid message." });
      const m = parsed.data, r = c.room;
      switch (m.t) {
        case "hello": c.name = cleanName(m.name); return;
        case "ping": return send(c, { t: "pong", c: m.c });
        case "create": {
          if (r) leave(c);
          if (rooms.size >= MAX_ROOMS) return send(c, { t: "err", msg: "Server is full, try again later." });
          const map = (arenaMapIds as string[]).includes(m.map) ? m.map as ArenaMapId : "sandstone";
          const room: Room = { code: newCode(), mode: m.mode, size: m.size, map, host: c.id, conns: [c], roster: [], createdAt: now, idleSince: now };
          rooms.set(room.code, room); c.room = room; balance(room); broadcastRoom(room); return;
        }
        case "join": {
          const room = rooms.get(m.code.toUpperCase());
          if (!room) return send(c, { t: "err", msg: "Room not found. Check the code." });
          if (room === r) return broadcastRoom(room);
          if (room.game) return send(c, { t: "err", msg: "That match already started." });
          if (room.conns.length >= Math.min(MAX_HUMANS, room.size * 2)) return send(c, { t: "err", msg: "Room is full." });
          if (r) leave(c);
          room.conns.push(c); c.room = room; balance(room); broadcastRoom(room); return;
        }
        case "leave": leave(c); return;
        case "start": if (r && r.host === c.id && !r.game) start(r); return;
      }
      const g = r?.game; if (!g) return;
      if (m.t === "in") g.input(c.id, m);
      else if (m.t === "shot") g.shot(c.id, m.yaw, m.pitch);
      else if (m.t === "buy") g.buyFor(c.id, m.item);
      else if (m.t === "reload") g.reload(c.id);
      else if (m.t === "nade") g.nade(c.id, m.k, m.yaw, m.pitch);
    });
    ws.on("close", () => { clearInterval(hb); leave(c); });
    ws.on("error", () => undefined);
  });

  // simulation loop: fixed 60 Hz, snapshots every 3rd tick
  let tick = 0, last = performance.now();
  setInterval(() => {
    const now = performance.now(), steps = Math.min(6, Math.max(1, Math.round((now - last) / (1000 / TICK)))); last = now; tick++;
    for (const r of rooms.values()) {
      const g = r.game; if (!g) continue;
      try { for (let k = 0; k < steps; k++) g.step(1 / TICK, now - (steps - 1 - k) * 1000 / TICK); }
      catch (e) { console.error("iy step", e); }
      if (tick % SNAP_EVERY === 0 || g.events.length > 12) {
        const ev = g.events.splice(0);
        for (const c of r.conns) {
          const fix = g.fixes.get(c.id); if (fix) { g.fixes.delete(c.id); send(c, { t: "fix", p: fix }); }
          send(c, g.snapshot(c.id, now, ev.filter(e => !(e.e === "throw" && e.id === c.id))));
        }
      }
      if (g.ended && g.match.phase === "finished" && !r.idleSince) r.idleSince = Date.now();
      if (g.ended && r.idleSince && Date.now() - r.idleSince > 15_000) { // back to the lobby after the scoreboard
        r.game = undefined; r.idleSince = Date.now(); balance(r); for (const c of r.conns) send(c, { t: "ended", reason: "Match over" }); broadcastRoom(r);
      }
      if (!g.ended) r.idleSince = 0;
    }
  }, 1000 / TICK).unref();
  return { wss, stats: () => ({ iyRooms: rooms.size, iyPlayers: [...rooms.values()].reduce((n, r) => n + r.conns.length, 0) }) };
}
