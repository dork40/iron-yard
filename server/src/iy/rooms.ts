// Iron Yard online rooms over WebSocket (/v1/iy): create/join by 4-letter code, auto-balanced teams, host starts,
// bots fill empty slots, 60 Hz server simulation, 20 Hz snapshots. All input is validated and rate-limited.
import type { IncomingMessage } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { z } from "zod";
import { IyGame } from "./game.js";
import { arenaMapIds, type ArenaMapId } from "../shared/map-data.js";
import { IY_MAX_SLOTS, IY_PROTOCOL, type BotConfig, type NetMode, type NetTeam, type RosterEntry, type ServerMsg } from "../shared/net-protocol.js";

const MAX_ROOMS = Math.max(1, Number(process.env.IY_MAX_ROOMS ?? 40) || 40), MAX_HUMANS = 10, TICK = 60, SNAP_EVERY = 3;
const BOT_NAMES = ["Rook", "Vance", "Mako", "Dune", "Hex", "Kilo", "Brick", "Nova", "Ash", "Juno", "Rhett", "Cole", "Wren", "Sable", "Ike", "Dax"];
type Conn = { ws: WebSocket; id: number; name: string; room?: Room; team?: NetTeam; rtt: number };
type Room = { code: string; mode: NetMode; size: 2 | 5; map: ArenaMapId; host: number; conns: Conn[]; game?: IyGame; roster: RosterEntry[]; createdAt: number; idleSince: number;
  /** host bot setup, kept for the room's lifetime (survives rematches) */ cfg: BotConfig; bots: RosterEntry[]; nextBot: number };
/** Region label + room-code first letter, so a code alone tells the client which server to connect to. */
const REGION = (process.env.ARENA_REGION ?? "us-west").trim().slice(0, 32) || "us-west";
const CODE_PREFIX = ((process.env.IY_CODE_PREFIX ?? "").trim().toUpperCase().slice(0, 1) || (REGION.startsWith("eu") ? "E" : REGION.startsWith("us-east") ? "U" : REGION.startsWith("ap") || REGION.startsWith("sg") ? "S" : "W")).replace(/[^A-Z]/, "W");
const rooms = new Map<string, Room>();
let nextId = 1;

const num = z.number().finite();
const vec = z.tuple([num.min(-500).max(500), num.min(-50).max(100), num.min(-500).max(500)]);
const msg = z.discriminatedUnion("t", [
  z.object({ t: z.literal("hello"), name: z.string().max(40), v: z.number().int() }),
  z.object({ t: z.literal("create"), mode: z.enum(["bomb", "dm"]), size: z.union([z.literal(2), z.literal(5)]), map: z.string().max(32) }),
  z.object({ t: z.literal("join"), code: z.string().regex(/^[A-Za-z]{4}$/) }),
  z.object({ t: z.literal("start") }),
  z.object({ t: z.literal("bots"), skill: z.enum(["rookie", "standard", "veteran", "elite"]).optional(), fill: z.boolean().optional(), add: z.enum(["attack", "defend"]).optional(), kick: z.number().int().optional(), counts: z.object({ attack: z.number().int().min(0).max(5), defend: z.number().int().min(0).max(5) }).optional() }),
  z.object({ t: z.literal("leave") }),
  z.object({ t: z.literal("in"), s: z.number().int().min(1).max(2 ** 31), p: vec, yaw: num.min(-1e4).max(1e4), pitch: num.min(-2).max(2), cr: num.min(0).max(1), slot: z.enum(["primary", "secondary", "melee"]), use: z.boolean() }),
  z.object({ t: z.literal("shot"), yaw: num.min(-1e4).max(1e4), pitch: num.min(-2).max(2), vt: num.optional() }),
  z.object({ t: z.literal("buy"), item: z.string().max(16) }),
  z.object({ t: z.literal("reload") }),
  z.object({ t: z.literal("takeover"), id: z.number().int().min(0).max(1e6) }),
  z.object({ t: z.literal("nade"), k: z.enum(["he", "flash", "smoke", "molotov"]), yaw: num.min(-1e4).max(1e4), pitch: num.min(-2).max(2) }),
  z.object({ t: z.literal("ping"), c: num, r: num.min(0).max(10_000).optional() }),
]);

const send = (c: Conn, m: ServerMsg) => { if (c.ws.readyState === c.ws.OPEN) c.ws.send(JSON.stringify(m)); };
const cleanName = (s: string) => s.replace(/[^\p{L}\p{N} _.\-]/gu, "").trim().slice(0, 16) || "Player";
const newCode = () => { const A = "ABCDEFGHJKLMNPQRSTUVWXYZ"; let c: string; do { c = CODE_PREFIX + Array.from({ length: 3 }, () => A[Math.floor(Math.random() * A.length)]).join(""); } while (rooms.has(c)); return c; };

function lobbyRoster(r: Room): RosterEntry[] { return r.conns.map(c => ({ id: c.id, name: c.name, team: c.team ?? "attack", bot: false })); }
/** Recompute the lobby bot list: fill tops each team up to the room size; manual keeps the host's bots but trims to free seats. */
function syncBots(r: Room) {
  const humans = (t: NetTeam) => r.conns.filter(c => c.team === t).length;
  const used = new Set(r.bots.map(b => b.name)), freeName = () => BOT_NAMES.find(n => !used.has(n)) ?? `Bot ${r.nextBot}`;
  for (const team of ["attack", "defend"] as NetTeam[]) {
    const want = r.cfg.fill ? Math.max(0, r.size - humans(team)) : Math.min(r.bots.filter(b => b.team === team).length, Math.max(0, r.size - humans(team)));
    let mine = r.bots.filter(b => b.team === team);
    while (mine.length > want) { const drop = mine.pop()!; r.bots = r.bots.filter(b => b !== drop); used.delete(drop.name); }
    while (mine.length < want) { const b = { id: 1000 + r.nextBot++, name: freeName(), team, bot: true }; used.add(b.name); r.bots.push(b); mine = [...mine, b]; }
  }
  // hard cap: humans + bots never exceed IY_MAX_SLOTS
  while (r.conns.length + r.bots.length > IY_MAX_SLOTS) r.bots.pop();
}
function botControl(r: Room, m: { skill?: BotConfig["skill"]; fill?: boolean; add?: NetTeam; kick?: number; counts?: Record<NetTeam, number> }) {
  if (m.skill) r.cfg.skill = m.skill;
  if (m.fill !== undefined) r.cfg.fill = m.fill;
  if (m.add || m.counts || m.kick !== undefined) r.cfg.fill = false; // manual edits switch to an explicit bot list
  if (m.counts) { // restore a saved setup: exact bots per team (trimmed to free seats and the 10-slot cap by syncBots)
    r.bots = [];
    for (const team of ["attack", "defend"] as NetTeam[]) for (let i = 0; i < m.counts[team]; i++) { const used = new Set(r.bots.map(b => b.name)); r.bots.push({ id: 1000 + r.nextBot++, name: BOT_NAMES.find(n => !used.has(n)) ?? `Bot ${r.nextBot}`, team, bot: true }); }
  }
  if (m.kick !== undefined) r.bots = r.bots.filter(b => b.id !== m.kick);
  if (m.add) {
    const team = m.add, onTeam = r.conns.filter(c => c.team === team).length + r.bots.filter(b => b.team === team).length;
    if (onTeam < r.size && r.conns.length + r.bots.length < IY_MAX_SLOTS) { const used = new Set(r.bots.map(b => b.name)); r.bots.push({ id: 1000 + r.nextBot++, name: BOT_NAMES.find(n => !used.has(n)) ?? `Bot ${r.nextBot}`, team, bot: true }); }
  }
  syncBots(r);
}
function balance(r: Room) { // humans alternate attack/defend in join order
  r.conns.forEach((c, i) => { c.team = i % 2 === 0 ? "attack" : "defend"; });
}
function broadcastRoom(r: Room) {
  const players = r.game ? r.roster.map(e => ({ ...e, bot: e.bot || !r.conns.some(c => c.id === e.id) })) : lobbyRoster(r);
  const bots = r.game ? [] : r.bots;
  for (const c of r.conns) send(c, { t: "room", code: r.code, mode: r.mode, size: r.size, map: r.map, host: r.host, you: c.id, players, bots, cfg: r.cfg, region: REGION, state: r.game ? "playing" : "lobby" });
}
function leave(c: Conn) {
  const r = c.room; if (!r) return; c.room = undefined;
  r.conns = r.conns.filter(x => x !== c);
  if (!r.conns.length) { rooms.delete(r.code); return; }
  if (r.host === c.id) r.host = r.conns[0].id;
  if (r.game) { r.game.botify(c.id); r.game.emit({ e: "msg", text: `${c.name} left — a bot took over` }); }
  else { balance(r); syncBots(r); }
  broadcastRoom(r);
}
function start(r: Room) {
  const roster: RosterEntry[] = r.conns.map(c => ({ id: c.id, name: c.name, team: c.team ?? "attack", bot: false }));
  syncBots(r); roster.push(...r.bots.map(b => ({ ...b })));
  r.roster = roster; r.game = new IyGame(r.mode, r.map, roster, r.cfg.skill);
  for (const c of r.conns) send(c, { t: "start", mode: r.mode, map: r.map, you: c.id, roster, toWin: r.game.toWin });
  broadcastRoom(r);
}

export function attachIronYard(origins: string[]) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 2048 });
  wss.on("connection", (ws: WebSocket, request: IncomingMessage) => {
    const origin = request.headers.origin;
    if (origins.length && (!origin || !origins.includes(origin))) return ws.close(1008, "Untrusted browser origin.");
    const c: Conn = { ws, id: nextId++, name: "Player", rtt: 0 };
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
        case "ping": {
          if (m.r !== undefined) { c.rtt = m.r; const s = r?.game?.seat(c.id); if (s) s.ping = m.r; }
          return send(c, { t: "pong", c: m.c, s: Math.round(performance.now() * 100) / 100 });
        }
        case "create": {
          if (r) leave(c);
          if (rooms.size >= MAX_ROOMS) return send(c, { t: "err", msg: "Server is full, try again later." });
          const map = (arenaMapIds as string[]).includes(m.map) ? m.map as ArenaMapId : "sandstone";
          const room: Room = { code: newCode(), mode: m.mode, size: m.size, map, host: c.id, conns: [c], roster: [], createdAt: now, idleSince: now, cfg: { skill: "standard", fill: true }, bots: [], nextBot: 0 };
          rooms.set(room.code, room); c.room = room; balance(room); syncBots(room); broadcastRoom(room); return;
        }
        case "join": {
          const room = rooms.get(m.code.toUpperCase());
          if (!room) return send(c, { t: "err", msg: "Room not found. Check the code." });
          if (room === r) return broadcastRoom(room);
          if (room.game) return send(c, { t: "err", msg: "That match already started." });
          if (room.conns.length >= Math.min(MAX_HUMANS, room.size * 2)) return send(c, { t: "err", msg: "Room is full." });
          if (r) leave(c);
          room.conns.push(c); c.room = room; balance(room); syncBots(room); broadcastRoom(room); return;
        }
        case "leave": leave(c); return;
        case "start": if (r && r.host === c.id && !r.game) start(r); return;
        case "bots": if (r && r.host === c.id && !r.game) { botControl(r, m); broadcastRoom(r); } return;
      }
      const g = r?.game; if (!g) return;
      if (m.t === "in") g.input(c.id, m);
      else if (m.t === "shot") g.shot(c.id, m.yaw, m.pitch, m.vt);
      else if (m.t === "buy") g.buyFor(c.id, m.item);
      else if (m.t === "reload") g.reload(c.id);
      else if (m.t === "takeover") g.takeover(c.id, m.id);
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
          const fix = g.fixes.get(c.id); if (fix) { g.fixes.delete(c.id); send(c, { t: "fix", s: fix.s, p: fix.p }); }
          send(c, g.snapshot(c.id, now, ev.filter(e => !(e.e === "throw" && (e.id === c.id || e.id === g.ctrl.get(c.id))))));
        }
      }
      if (g.ended && g.match.phase === "finished" && !r.idleSince) r.idleSince = Date.now();
      if (g.ended && r.idleSince && Date.now() - r.idleSince > 15_000) { // back to the lobby after the scoreboard
        r.game = undefined; r.idleSince = Date.now(); balance(r); syncBots(r); for (const c of r.conns) send(c, { t: "ended", reason: "Match over" }); broadcastRoom(r);
      }
      if (!g.ended) r.idleSince = 0;
    }
  }, 1000 / TICK).unref();
  return { wss, stats: () => ({ iyFeatures: ["takeover", "molotov", "cistern", "kasbah"], iyRegion: REGION, iyCodePrefix: CODE_PREFIX, iyRooms: rooms.size, iyPlayers: [...rooms.values()].reduce((n, r) => n + r.conns.length, 0) }) };
}
