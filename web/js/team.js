// "Admins of this club" on the dashboard: who the others are, what each one
// runs, and what they did. Only the admins of the same club can read it
// (supabase/sql/24_club_admins.sql).
import { sb, esc, icon, emptyHTML, timeAgo, featureLabel, initials } from "./core.js";

let open = false;
export async function drawTeam(el) {
  const [t, l] = await Promise.all([sb.rpc("club_team"), sb.rpc("admin_log_list")]);
  if (t.error || !t.data) { el.hidden = true; return; }
  const team = t.data, log = l.data ?? [];
  const runs = (list) => (list?.length ? list.filter((f) => f !== "events").map(featureLabel).join(", ") : "Everything");
  const line = (x) => `<li><p><b>${x.me ? "You" : esc(x.who)}</b> ${esc(x.what.charAt(0).toLowerCase() + x.what.slice(1))}${x.detail ? `: ${esc(x.detail)}` : ""}</p><small class="muted">${timeAgo(x.created_at)}</small></li>`;
  el.hidden = false;
  el.innerHTML = `<div class="panel-head"><h2>Admins of this club</h2><span class="chip">${team.length}</span></div>
    <p class="muted small">${team.length > 1 ? "You all get the notifications. Whoever is first can answer. Admins who run the same parts share the 10 photos a week." : "You are the only one. The school admin can add more. Don't share your password: everyone gets a login of their own."}</p>
    <div class="list">${team.map((a) => `<div class="row-item"><span class="avatar">${esc(initials(a.person || a.username))}</span>
      <div class="who-col"><strong>${esc(a.person || a.username)}${a.me ? ` <span class="chip">You</span>` : ""}</strong><span>${a.person ? `${esc(a.username)} · ` : ""}Runs: ${esc(runs(a.manages))}</span></div></div>`).join("")}</div>
    <h3 class="team-h">Who did what</h3>
    ${log.length ? `<ul class="team-log">${log.slice(0, 5).map(line).join("")}</ul>${log.length > 5 ? `<details class="k-old" ${open ? "open" : ""}><summary>Show more (${log.length - 5})</summary><ul class="team-log">${log.slice(5).map(line).join("")}</ul></details>` : ""}` : emptyHTML("Nothing yet. Approvals, posts and changes show up here.")}`;
  el.querySelector("details")?.addEventListener("toggle", (e) => { open = e.target.open; });
}
