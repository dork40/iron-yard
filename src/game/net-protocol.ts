// Iron Yard online protocol (JSON over WebSocket at /v1/iy). Shared by the browser client (net-iy.ts) and the
// Node server (server/src/iy), which copies this file at build time. Keep it free of DOM and three.js.
export const IY_PROTOCOL = 1;
export type NetMode = "bomb" | "dm";
export type NetTeam = "attack" | "defend";
export type RosterEntry = { id: number; name: string; team: NetTeam; bot: boolean };

export type ClientMsg =
  | { t: "hello"; name: string; v: number }
  | { t: "create"; mode: NetMode; size: 2 | 5; map: string }
  | { t: "join"; code: string }
  | { t: "start" }
  | { t: "leave" }
  // movement: client-predicted position (validated + corrected by the server), aim, stance, held slot, use key
  | { t: "in"; p: [number, number, number]; yaw: number; pitch: number; cr: number; slot: "primary" | "secondary" | "melee"; use: boolean }
  | { t: "shot"; yaw: number; pitch: number }
  | { t: "buy"; item: string }
  | { t: "reload" }
  | { t: "nade"; k: "he" | "flash" | "smoke"; yaw: number; pitch: number }
  | { t: "ping"; c: number };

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
  | { e: "throw"; id: number; k: "he" | "flash" | "smoke"; yaw: number; pitch: number; p: [number, number, number] }
  | { e: "spawn"; id: number; p: [number, number, number]; yaw: number }
  | { e: "msg"; text: string };

export type Snapshot = {
  t: "snap"; ph: string; left: number; buyLeft: number; rnd: number; sc: Record<NetTeam, number>;
  bomb?: { p: [number, number, number]; site: "A" | "B"; left: number };
  dropped?: [number, number, number];
  job?: { id: number; kind: "plant" | "defuse"; left: number; total: number };
  a: PackedActor[];
  me?: { primary?: string; secondary: string; nades: Record<string, number>; kit: boolean; ammo: number; reserve: number; flash: number };
  ev: NetEvent[];
};

export type ServerMsg =
  | { t: "welcome"; v: number }
  | { t: "room"; code: string; mode: NetMode; size: number; map: string; host: number; you: number; players: RosterEntry[]; state: "lobby" | "playing" }
  | { t: "start"; mode: NetMode; map: string; you: number; roster: RosterEntry[]; toWin: number }
  | Snapshot
  | { t: "fix"; p: [number, number, number] }
  | { t: "pong"; c: number }
  | { t: "ended"; reason: string }
  | { t: "err"; msg: string };
