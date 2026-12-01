// #admin dashboard. Only the site admin (public.is_admin() on the server) gets data; every RPC re-checks.
import { supabase } from "../services/supabase";
import { esc } from "../ui/site";
import "./admin.css";

type Dash = {
  views_by_day: { day: string; views: number }[];
  starts_by_day: { day: string; starts: number }[];
  starts_by_mode: { mode: string; starts: number }[];
  top_scores: { mode: string; period: string; user_id: string; display_name: string; value: number; banned: boolean }[];
  errors: { id: number; created_at: string; message: string; stack: string; url: string; ua: string; version: string; mode: string; count: number }[];
  bans: { user_id: string; display_name: string; reason: string; created_at: string }[];
  players: number;
};

export async function checkAdmin(): Promise<"admin" | "denied" | "guest" | "offline"> {
  if (!supabase) return "offline";
  const { data: sess } = await supabase.auth.getSession();
  if (!sess.session || sess.session.user.is_anonymous) return "guest";
  const { data, error } = await supabase.rpc("is_admin");
  if (error) return "denied";
  return data === true ? "admin" : "denied";
}

function bars(rows: { label: string; value: number }[], title: string) {
  const max = Math.max(1, ...rows.map(r => r.value)), w = 640, h = 140, bw = rows.length ? w / rows.length : w;
  const body = rows.map((r, i) => { const bh = Math.round(r.value / max * (h - 20)); return `<g><rect x="${i * bw + 1}" y="${h - bh}" width="${Math.max(1, bw - 2)}" height="${bh}"><title>${esc(r.label)}: ${r.value}</title></rect></g>`; }).join("");
  const total = rows.reduce((a, r) => a + r.value, 0);
  return `<figure class="adm-chart"><figcaption>${esc(title)} <b>${total}</b></figcaption><svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="${esc(title)}">${body || ""}</svg>
    <div class="adm-axis"><span>${esc(rows[0]?.label ?? "")}</span><span>${esc(rows[rows.length - 1]?.label ?? "")}</span></div></figure>`;
}

export function deniedView(state: "denied" | "guest" | "offline") {
  const why = state === "guest" ? "Sign in with the admin account on the Profile page first." : state === "offline" ? "Supabase is not configured on this build." : "This account is not the site admin.";
  return `<section class="xp-head adm-denied"><p class="eyebrow">SHERIFF'S OFFICE</p><h1>Access denied</h1><p>${why}</p><a class="outline" href="#profile">GO TO PROFILE</a></section>`;
}

export async function renderAdmin(host: HTMLElement) {
  host.innerHTML = `<section class="xp-head"><p class="eyebrow">SHERIFF'S OFFICE</p><h1>Checking badge…</h1></section>`;
  const state = await checkAdmin();
  if (state !== "admin") { host.innerHTML = deniedView(state); return; }
  const { data, error } = await supabase!.rpc("admin_dashboard", { p_days: 30 });
  if (error || !data) { host.innerHTML = `<section class="xp-head"><h1>Dashboard unavailable</h1><p>${esc(error?.message ?? "No data")} — run supabase/migrations/2026113003_admin_errors.sql.</p></section>`; return; }
  const d = data as Dash;
  const asc = <T extends { day: string }>(rows: T[]) => [...rows].sort((a, b) => a.day.localeCompare(b.day));
  const scores = d.top_scores.map(s => `<tr${s.banned ? ' class="banned"' : ""}><td>${esc(s.mode)}</td><td>${esc(s.period)}</td><td>${esc(s.display_name)}${s.banned ? " <i>BANNED</i>" : ""}</td><td>${s.value}</td>
    <td><button class="outline xp-small" data-del="${esc(s.user_id)}|${esc(s.mode)}|${esc(s.period)}">DELETE</button> <button class="outline xp-small" data-ban="${esc(s.user_id)}" data-banned="${s.banned}">${s.banned ? "UNBAN" : "BAN"}</button></td></tr>`).join("");
  const errors = d.errors.map(e => `<details class="adm-err"><summary><b>${esc(e.message)}</b> <span>×${e.count} · v${esc(e.version)} · ${esc(e.mode)} · ${esc(e.created_at.slice(0, 16).replace("T", " "))}</span></summary><pre>${esc(e.stack)}</pre><p class="muted">${esc(e.url)} · ${esc(e.ua)}</p></details>`).join("");
  host.innerHTML = `<section class="xp-head"><p class="eyebrow">SHERIFF'S OFFICE · LAST 30 DAYS</p><h1>Admin</h1><p>${d.players} players with accounts.</p></section>
    <div class="adm-grid">${bars(asc(d.views_by_day).map(r => ({ label: r.day, value: Number(r.views) })), "Visits")}${bars(asc(d.starts_by_day).map(r => ({ label: r.day, value: Number(r.starts) })), "Game starts")}</div>
    <section class="xp-panel"><p class="eyebrow">STARTS BY MODE</p><p class="adm-modes">${d.starts_by_mode.map(m => `<span>${esc(m.mode)} <b>${m.starts}</b></span>`).join("") || "None yet."}</p></section>
    <section class="xp-panel"><p class="eyebrow">TOP SCORES (ALL-TIME, TOP 5 PER MODE)</p><div class="adm-scroll"><table class="adm-table"><thead><tr><th>Mode</th><th>Period</th><th>Player</th><th>Value</th><th></th></tr></thead><tbody>${scores || '<tr><td colspan="5">No scores.</td></tr>'}</tbody></table></div></section>
    <section class="xp-panel"><p class="eyebrow">RECENT ERROR REPORTS</p>${errors || "<p>No errors reported. Nice.</p>"}</section>
    <section class="xp-panel"><p class="eyebrow">LEADERBOARD BANS</p>${d.bans.map(b => `<p>${esc(b.display_name)} — ${esc(b.reason || "no reason")} <button class="outline xp-small" data-ban="${esc(b.user_id)}" data-banned="true">UNBAN</button></p>`).join("") || "<p>Nobody banned.</p>"}</section>
    <p class="adm-status" aria-live="polite"></p>`;
  const status = host.querySelector<HTMLElement>(".adm-status")!;
  host.querySelectorAll<HTMLButtonElement>("[data-del]").forEach(b => b.addEventListener("click", async () => {
    const [user, mode, period] = b.dataset.del!.split("|");
    if (!confirm(`Delete the ${mode} (${period}) entry?`)) return;
    const { error: e } = await supabase!.rpc("admin_delete_entry", { p_user: user, p_mode: mode, p_period: period });
    status.textContent = e ? `Delete failed: ${e.message}` : "Entry deleted."; if (!e) void renderAdmin(host);
  }));
  host.querySelectorAll<HTMLButtonElement>("[data-ban]").forEach(b => b.addEventListener("click", async () => {
    const banning = b.dataset.banned !== "true";
    const reason = banning ? prompt("Reason for the leaderboard ban?", "cheating") ?? "" : "";
    const { error: e } = await supabase!.rpc("admin_set_ban", { p_user: b.dataset.ban, p_banned: banning, p_reason: reason });
    status.textContent = e ? `Ban failed: ${e.message}` : banning ? "Banned from leaderboards." : "Ban lifted."; if (!e) void renderAdmin(host);
  }));
}
