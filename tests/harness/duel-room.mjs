// For tests of the live duels: a stand-in for Supabase on this computer. It keeps one room, answers the page and tells it
// about every change, so nothing leaves the machine. The rival is played by the test, with change().
import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import { listen } from "./local-game.mjs";

export const PLAYER = "11111111-1111-4111-8111-111111111111", RIVAL = "22222222-2222-4222-8222-222222222222";
const HEADERS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "content-type": "application/json" };
const part = value => Buffer.from(JSON.stringify(value)).toString("base64url");

export async function duelRoom() {
  const town = { room: undefined }, listeners = new Set();
  const tell = () => {
    const columns = Object.keys(town.room).map(name => ({ name, type: name === "round_state" ? "jsonb" : "text" }));
    const data = { type: "UPDATE", schema: "public", table: "duel_rooms", commit_timestamp: new Date().toISOString(), columns, record: town.room, old_record: {}, errors: null };
    for (const { send, topic } of listeners) if (topic.includes("duel-room-")) send(null, null, topic, "postgres_changes", { ids: [1], data });
  };
  town.change = values => { town.room = { ...town.room, ...values }; tell(); };
  const http = createServer(async (q, r) => {
    let body = ""; for await (const piece of q) body += piece;
    const answer = (json, status = 200) => r.writeHead(status, HEADERS).end(JSON.stringify(json));
    if (q.method === "OPTIONS") return r.writeHead(204, HEADERS).end();
    const { pathname } = new URL(q.url, "http://x");
    const user = { id: PLAYER, aud: "authenticated", role: "authenticated", is_anonymous: true, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
    if (pathname === "/auth/v1/user") return answer(user);
    if (pathname === "/auth/v1/signup") {
      const exp = Math.floor(Date.now() / 1000) + 3600;
      return answer({ access_token: `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: PLAYER, exp })}.${part("signature")}`, refresh_token: "refresh", token_type: "bearer", expires_in: 3600, expires_at: exp, user });
    }
    if (pathname !== "/rest/v1/duel_rooms") return answer([]);
    if (q.method === "POST") town.room = { guest_id: null, created_at: new Date().toISOString(), ...JSON.parse(body), code: "ABC234" };
    if (q.method === "PATCH") town.change(JSON.parse(body));
    answer(q.headers.accept?.includes("pgrst.object") ? town.room : [town.room]);
  });
  new WebSocketServer({ server: http }).on("connection", socket => {
    socket.on("close", () => { for (const listener of listeners) if (listener.socket === socket) listeners.delete(listener); });
    socket.on("message", (data, binary) => {
      if (binary) return; // for the rival's browser, and there is none
      const message = JSON.parse(data), list = Array.isArray(message);
      const [joinRef, ref, topic, event, payload] = list ? message : [message.join_ref, message.ref, message.topic, message.event, message.payload];
      const send = (join_ref, ref, topic, event, payload) => socket.send(JSON.stringify(list ? [join_ref, ref, topic, event, payload] : { join_ref, ref, topic, event, payload }));
      const response = event === "phx_join" ? { postgres_changes: (payload.config.postgres_changes ?? []).map((change, i) => ({ id: i + 1, ...change })) } : {};
      send(joinRef, ref, topic, "phx_reply", { status: "ok", response });
      if (event === "phx_leave") for (const listener of listeners) if (listener.socket === socket && listener.topic === topic) listeners.delete(listener);
      if (event !== "phx_join") return;
      listeners.add({ socket, topic, send });
      send(null, null, topic, "system", { channel: topic, extension: "postgres_changes", message: "Subscribed to PostgreSQL", status: "ok" });
    });
  });
  town.url = `http://127.0.0.1:${await listen(http)}`;
  town.close = () => { http.close(); http.closeAllConnections(); };
  return town;
}
