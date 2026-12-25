// Club admins: turn off the account of a student who broke the rules, and
// turn it back on when they come in person. The rules are in
// supabase/sql/18_safety_and_limits.sql.
import { sb, esc, icon, toast, emptyHTML, timeAgo } from "./core.js";
import { formDialog, must, act } from "./kit.js";

export const banBtn = (kind, item, cls = "icon-btn danger") => `<button type="button" class="${cls}" data-ban="${kind}:${esc(item)}" title="Turn off this student's account" aria-label="Turn off this student's account">${icon("ban", 16)}${cls.includes("icon-btn") ? "" : " Turn off account"}</button>`;

// Opens from any [data-ban] button on the club dashboard.
export function wireBans(club, el, onChange) {
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-ban]"); if (!b) return;
    const [kind, item] = b.dataset.ban.split(":");
    formDialog({
      title: "Turn off this account?", submitLabel: "Turn off the account",
      intro: "The student can't use KCMS at all until you turn the account back on. The login page tells them to come to you in person.",
      fields: [{ name: "reason", label: "What happened?", max: 300, required: true, minLength: 3, placeholder: "Bad words in an idea", hint: "Only this club's admins see this." }],
      onSubmit: async (v) => {
        const name = await must(sb.rpc("student_ban", { cid: club.id, p_kind: kind, p_item: item, p_reason: v.reason }));
        toast(`${name}'s account is turned off`); await drawBans(el); onChange?.();
      },
    });
  });
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-unban]"); if (!b || !confirm(`Turn ${b.dataset.name}'s account back on?`)) return;
    act(b, async () => { await must(sb.rpc("student_unban", { uid: b.dataset.unban })); await drawBans(el); onChange?.(); }, "The account is on again");
  });
  return drawBans(el);
}
async function drawBans(el) {
  const { data, error } = await sb.rpc("bans_list");
  if (error || !data) { el.innerHTML = ""; el.hidden = true; return; }     // before 18_safety_and_limits.sql has been run
  el.hidden = false;
  el.innerHTML = `<div class="panel-head"><h2>Accounts turned off</h2><span class="chip">${data.length}</span></div>
    <p class="muted small">Students this club turned off for breaking the rules. Turn one back on when the student has talked to you in person.</p>
    <div class="list">${data.length ? data.map((b) => `<div class="row-item"><div class="who-col"><strong>${esc(b.full_name)}</strong><span>${esc(b.username)}${b.grade ? ` · Grade ${esc(b.grade)}` : ""} · ${timeAgo(b.created_at)}${b.reason ? `<br>${esc(b.reason)}` : ""}</span></div>
      <div class="actions"><button type="button" class="btn small primary" data-unban="${b.user_id}" data-name="${esc(b.full_name)}">${icon("check", 15)} Turn back on</button></div></div>`).join("") : emptyHTML("Nobody. Keep it that way.")}</div>`;
}
