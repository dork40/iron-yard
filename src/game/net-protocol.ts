// Iron Yard online protocol (JSON over WebSocket at /v1/iy). Shared by the browser client (net-iy.ts) and the
import type { NadeKind } from "./weapons";
// Node server (server/src/iy), which copies this file at build time. Keep it free of DOM and three.js.
export const IY_PROTOCOL = 2;
export type NetMode = "bomb" | "dm";
export type NetTeam = "attack" | "defend";
export type RosterEntry = { id: number; name: string; team: NetTeam; bot: boolean };
export type BotSkillId = "rookie" | "standard" | "veteran" | "elite";
/** Host-controlled bot setup for a room. fill = bots top every team up to the room size; otherwise exactly `bots` */
export type BotConfig = { skill: BotSkillId; fill: boolean };
export const IY_MAX_SLOTS = 10;
/** Server input/snapshot cadence shared by client and server. */
export const IY_INPUT_HZ = 30, IY_SNAP_HZ = 20, IY_MAX_REWIND_MS = 300;
// ^ rewind cap: a 150 ms RTT player needs ~one-way 75 + interpolation ~155 = ~230 ms, so 200 would under-rewind EU players

export type ClientMsg =
  | { t: "hello"; name: string; v: number }
  | { t: "create"; mode: NetMode; size: 2 | 5; map: string }
  | { t: "join"; code: string }
  | { t: "start" }
  // host bot controls (lobby only): skill, fill on/off, add a bot to a team, kick a bot by id
  | { t: "bots"; skill?: BotSkillId; fill?: boolean; add?: NetTeam; kick?: number; counts?: Record<NetTeam, number> }
  | { t: "leave" }
  // movement: client-predicted position (validated + corrected by the server), aim, stance, held slot, use key
  | { t: "in"; s: number; p: [number, number, number]; yaw: number; pitch: number; cr: number; slot: "primary" | "secondary" | "melee"; use: boolean }
  // vt = server time (ms) of the world the shooter was looking at (interpolated view) — used for lag compensation
  | { t: "shot"; yaw: number; pitch: number; vt?: number }
  | { t: "buy"; item: string }
  | { t: "reload" }
  // dead player takes over the bot teammate they're spectating (CS2 bot takeover; once per round)
  | { t: "takeover"; id: number }
  | { t: "nade"; k: NadeKind; yaw: number; pitch: number }
  // c = client clock at send; r = the client's current smoothed RTT (shown on the scoreboard)
  | { t: "ping"; c: number; r?: number };

/** Packed actor: id, x, y, z, yaw, pitch, crouch, alive(0/1), hp, armor, helmet(0/1), weapon, money, kills, deaths, assists, hasBomb(0/1), team(0 attack / 1 defend) */
export type PackedActor = [number, number, number, number, number, number, number, number, number, number, number, string, number, number, number, number, number, number];

export type NetEvent =
  | { e: "phase"; phase: string }
  | { e: "round-end"; winner: NetTeam; reason: "elimination" | "bomb" | "defuse" | "time" }
  | { e: "planted"; site: "A" | "B"; by: number }
  | { e: "defused"; by: number }
  | { e: "exploded" }
  | { e: "swap" }
  | { e: "match-over"; winner: NetTeam }
  | { e: "kill"; k: number; v: number; w: string; h: boolean }
  | { e: "shot"; id: number; w: string; ends: [number, number, number][] }
  | { e: "hit"; by: number; v: number; dmg: number; head: boolean; kill: boolean }
  | { e: "throw"; id: number; k: NadeKind; yaw: number; pitch: number; p: [number, number, number] }
  | { e: "spawn"; id: number; p: [number, number, number]; yaw: number }
  | { e: "msg"; text: string }
  | { e: "takeover"; id: number; bot: number };

export type Snapshot = {
  /** st = server clock (ms) when the snapshot was taken; ack = last input seq applied for the recipient; pg = [id, ping ms] */
  t: "snap"; st: number; ack: number; pg?: [number, number][]; ph: string; left: number; buyLeft: number; rnd: number; sc: Record<NetTeam, number>;
  bomb?: { p: [number, number, number]; site: "A" | "B"; left: number };
  dropped?: [number, number, number];
  job?: { id: number; kind: "plant" | "defuse"; left: number; total: number };
  a: PackedActor[];
  me?: { primary?: string; secondary: string; nades: Record<string, number>; kit: boolean; ammo: number; reserve: number; flash: number };
  ev: NetEvent[];
};

export type ServerMsg =
  | { t: "welcome"; v: number }
  | { t: "room"; code: string; mode: NetMode; size: number; map: string; host: number; you: number; players: RosterEntry[]; bots: RosterEntry[]; cfg: BotConfig; region: string; state: "lobby" | "playing" }
  | { t: "start"; mode: NetMode; map: string; you: number; roster: RosterEntry[]; toWin: number }
  | Snapshot
  // authoritative correction: the server's position after applying input seq `s` (client replays newer inputs on top)
  | { t: "fix"; s: number; p: [number, number, number] }
  // s = server clock when the ping was answered (NTP-style sync)
  | { t: "pong"; c: number; s: number }
  | { t: "ended"; reason: string }
  | { t: "err"; msg: string };
