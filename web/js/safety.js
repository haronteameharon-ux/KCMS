// Club admins: ban a student who broke the rules from this club, and let
// them back in when they come in person. Every other club still works for the
// student. The rules are in supabase/sql/19_adjustments.sql.
import { sb, esc, icon, toast, emptyHTML, timeAgo } from "./core.js";
import { formDialog, must, act } from "./kit.js";

export const banBtn = (kind, item, cls = "icon-btn danger") => `<button type="button" class="${cls}" data-ban="${kind}:${esc(item)}" title="Ban from this club" aria-label="Ban this student from the club">${icon("ban", 16)}${cls.includes("icon-btn") ? "" : " Ban from this club"}</button>`;

// Opens from any [data-ban] button on the club dashboard.
export function wireBans(club, el, onChange) {
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-ban]"); if (!b) return;
    const [kind, item] = b.dataset.ban.split(":");
    formDialog({
      title: "Ban from this club?", submitLabel: "Ban from this club",
      intro: `The student can't open ${esc(club.name)}, post, comment, vote or join until you let them back in. Every other club still works for them. The club page tells them to come to you in person.`,
      fields: [{ name: "reason", label: "What happened?", max: 300, required: true, minLength: 3, placeholder: "Bad words in an idea", hint: "Only this club's admins see this." }],
      onSubmit: async (v) => {
        const name = await must(sb.rpc("student_ban", { cid: club.id, p_kind: kind, p_item: item, p_reason: v.reason }));
        toast(`${name} is banned from this club`); await drawBans(club, el); onChange?.();
      },
    });
  });
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-unban]"); if (!b || !confirm(`Let ${b.dataset.name} back into the club?`)) return;
    act(b, async () => { await must(sb.rpc("student_unban", { cid: club.id, uid: b.dataset.unban })); await drawBans(club, el); onChange?.(); }, "The student can use the club again");
  });
  return drawBans(club, el);
}
async function drawBans(club, el) {
  const { data, error } = await sb.rpc("bans_list");
  if (error || !data) { el.innerHTML = ""; el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = `<div class="panel-head"><h2>Banned from this club</h2><span class="chip">${data.length}</span></div>
    <p class="muted small">Only this club is closed for them. Let one back in when the student has talked to you in person: a member gets the place back.</p>
    <div class="list">${data.length ? data.map((b) => `<div class="row-item"><div class="who-col"><strong>${esc(b.full_name)}</strong><span>${esc(b.username)}${b.grade ? ` · Grade ${esc(b.grade)}` : ""} · ${timeAgo(b.created_at)}${b.reason ? `<br>${esc(b.reason)}` : ""}</span></div>
      <div class="actions"><button type="button" class="btn small primary" data-unban="${b.user_id}" data-name="${esc(b.full_name)}">${icon("check", 15)} Let back in</button></div></div>`).join("") : emptyHTML("Nobody.")}</div>`;
}
