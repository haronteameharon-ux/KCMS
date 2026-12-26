// Girls Club, student side: Role models and Scholarships, open to everyone.
import { sb, $, $$, esc, icon, toast, busy, showError, openDialog, emptyHTML, timeAgo, clubStyle } from "./core.js";
import { publicUrl } from "./media.js";

const canAct = (profile) => ["student", "club_admin"].includes(profile.kind);
const nl = (t) => esc(t).replace(/\n/g, "<br>");
const ADDIS = "Africa/Addis_Ababa";
const todayISO = () => new Intl.DateTimeFormat("en-CA", { timeZone: ADDIS, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

// =====================================================================
// 1. Role models
// =====================================================================
export const RM_KINDS = [
  { key: "teacher", label: "Teacher", plural: "Teachers" },
  { key: "student", label: "Student", plural: "Students" },
  { key: "alumna", label: "Alumna", plural: "Alumnae" },
  { key: "professional", label: "Professional", plural: "Professionals" },
];
export const rmKind = (k) => RM_KINDS.find((x) => x.key === k)?.label ?? k;

// Questions that tend to give answers girls can picture themselves in:
// where she started, what helped, what was hard, and advice.
export const RM_QUESTIONS = [
  "What did you want to be when you were my age?",
  "Who or what helped you get where you are?",
  "What was the hardest part, and how did you get through it?",
  "What does a normal day look like for you?",
  "What do you enjoy most about what you do?",
  "What would you tell a girl at Kallamino today?",
];

let rmFilter = "all";
export async function showRoleModels(body, { club, profile }) {
  body.innerHTML = `<p class="loading">Loading role models…</p>`;
  const [mRes, cRes] = await Promise.all([
    sb.from("role_models").select("*").eq("club_id", club.id).order("created_at", { ascending: false }),
    sb.rpc("role_model_counts", { cid: club.id }),
  ]);
  if (mRes.error) return showError(mRes.error, "Could not load role models.");
  const models = mRes.data ?? [];
  const counts = new Map((cRes.data ?? []).map((c) => [c.model_id, c]));
  const kindsHere = RM_KINDS.filter((k) => models.some((m) => m.kind === k.key));
  if (rmFilter !== "all" && !kindsHere.some((k) => k.key === rmFilter)) rmFilter = "all";

  const card = (m) => {
    const c = counts.get(m.id) ?? { inspired: 0, mine: false };
    return `
      <article class="rm-card">
        <button type="button" class="rm-open" data-rm="${m.id}" aria-label="Read the interview with ${esc(m.name)}">
          <span class="rm-photo"><img src="${esc(publicUrl(m.photo_thumb_path))}" alt="" loading="lazy" decoding="async"></span>
          <span class="rm-text">
            <span class="rm-kind">${esc(rmKind(m.kind))}${m.field ? ` · ${esc(m.field)}` : ""}</span>
            <strong>${esc(m.name)}</strong>
            <span class="rm-role">${esc(m.role)}</span>
            ${m.quote ? `<q>${esc(m.quote)}</q>` : ""}
          </span>
        </button>
        <div class="rm-foot">
          <span class="muted small">${m.qa.length} question${m.qa.length === 1 ? "" : "s"}</span>
          ${inspiredBtn(m, c, profile)}
        </div>
      </article>`;
  };
  const shown = models.filter((m) => rmFilter === "all" || m.kind === rmFilter);
  body.innerHTML = `
    <div class="health-head"><div><h2>Role models</h2>
      <p class="muted">Women and girls from our school and community, in their own words: where they started, what was hard, and what they'd tell you.</p></div></div>
    ${kindsHere.length > 1 ? `<div class="tabs-pill rm-filter" role="tablist" aria-label="Show">
      <button type="button" data-rmf="all" class="${rmFilter === "all" ? "active" : ""}">All</button>
      ${kindsHere.map((k) => `<button type="button" data-rmf="${k.key}" class="${rmFilter === k.key ? "active" : ""}">${k.plural}</button>`).join("")}</div>` : ""}
    ${shown.length ? `<div class="rm-grid">${shown.map(card).join("")}</div>`
      : `<div class="panel">${emptyHTML("No interviews yet. The Girls Club posts a new role model regularly.")}</div>`}
    ${canAct(profile) ? `
    <form class="panel rm-suggest" novalidate>
      <div><h3 style="margin:0">Know someone we should interview?</h3>
        <p class="muted small" style="margin:.2rem 0 0">A teacher, an older student, a woman in your town. Only the club admin sees suggestions, not who sent them.</p></div>
      <div class="rm-suggest-fields">
        <div class="field"><label for="rms-name">Her name</label><input id="rms-name" name="name" maxlength="80" placeholder="Ms. Lemlem, our chemistry teacher"></div>
        <div class="field"><label for="rms-why">Why her? (optional)</label><input id="rms-why" name="reason" maxlength="300" placeholder="She built the school's first solar lamp"></div>
        <button class="btn" type="submit">Suggest</button>
      </div>
      <div class="form-error hidden" role="alert"></div>
    </form>` : ""}`;

  const toggleInspired = async (btn) => {
    if (btn.disabled) return;
    btn.disabled = true;
    const id = Number(btn.dataset.inspired), on = btn.getAttribute("aria-pressed") === "true";
    const { error } = on
      ? await sb.from("role_model_inspired").delete().eq("model_id", id).eq("user_id", profile.id)
      : await sb.from("role_model_inspired").insert({ model_id: id });
    if (error) { btn.disabled = false; return showError(error); }
    const c = counts.get(id) ?? { inspired: 0, mine: false };
    counts.set(id, { ...c, inspired: Number(c.inspired) + (on ? -1 : 1), mine: !on });
    $$(`[data-inspired="${id}"]`).forEach((b) => { b.outerHTML = inspiredBtn(models.find((m) => m.id === id), counts.get(id), profile); });
  };

  body.onclick = (e) => {
    const f = e.target.closest("[data-rmf]");
    if (f) { rmFilter = f.dataset.rmf; return showRoleModels(body, { club, profile }); }
    const ins = e.target.closest("[data-inspired]");
    if (ins) return toggleInspired(ins);
    const open = e.target.closest("[data-rm]");
    if (open) {
      const m = models.find((x) => x.id === Number(open.dataset.rm));
      const dlg = openRoleModel(m, counts.get(m.id) ?? { inspired: 0, mine: false }, profile);
      dlg.addEventListener("click", (ev) => { const b = ev.target.closest("[data-inspired]"); if (b) toggleInspired(b); });
    }
  };

  const form = $(".rm-suggest", body);
  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $(".form-error", form);
    const fail = (m) => { err.textContent = m; err.classList.toggle("hidden", !m); };
    const name = form.name.value.trim(), reason = form.reason.value.trim();
    if (name.length < 2) return fail("Write her name.");
    await busy(e.submitter, async () => {
      const { error } = await sb.from("role_model_suggestions").insert({ club_id: club.id, name, reason });
      if (error) return fail(/Daily limit/.test(error.message) ? "You can suggest 3 people a day. Try again tomorrow." : "Could not send. Please try again.");
      form.reset();
      toast("Thank you! The Girls Club will see your suggestion.");
    });
  });
  form?.addEventListener("input", () => $(".form-error", form).classList.add("hidden"));
}

function inspiredBtn(m, c, profile) {
  const n = Number(c?.inspired ?? 0);
  if (!canAct(profile)) return n ? `<span class="rm-inspired-count">${icon("heartFill", 15)} ${n}</span>` : "";
  return `<button type="button" class="rm-inspired ${c?.mine ? "on" : ""}" data-inspired="${m.id}" aria-pressed="${c?.mine ? "true" : "false"}">
    ${icon(c?.mine ? "heartFill" : "heart", 16)} Inspired me${n ? ` <b>${n}</b>` : ""}</button>`;
}

function openRoleModel(m, c, profile) {
  const dlg = document.createElement("dialog");
  dlg.className = "dialog rm-dialog";
  dlg.innerHTML = `
    <form method="dialog">
      <div class="rm-dialog-top">
        <img src="${esc(publicUrl(m.photo_path))}" alt="${esc(m.name)}">
        <button type="submit" class="icon-btn rm-close" aria-label="Close">${icon("x")}</button>
      </div>
      <div class="rm-dialog-body">
        <span class="rm-kind">${esc(rmKind(m.kind))}${m.field ? ` · ${esc(m.field)}` : ""}</span>
        <h2>${esc(m.name)}</h2>
        <p class="rm-role">${esc(m.role)}</p>
        ${m.quote ? `<blockquote>${esc(m.quote)}</blockquote>` : ""}
        <dl class="rm-qa">${m.qa.map((x) => `<dt>${esc(x.q)}</dt><dd>${nl(x.a)}</dd>`).join("")}</dl>
        <div class="rm-dialog-foot">${inspiredBtn(m, c, profile)}<small class="muted">Posted ${timeAgo(m.created_at)}</small></div>
      </div>
    </form>`;
  document.body.appendChild(dlg);
  dlg.addEventListener("close", () => dlg.remove());
  dlg.showModal();
  return dlg;
}

// =====================================================================
// 2. Scholarships
// =====================================================================
export function daysLeft(deadline) {
  if (!deadline) return null;
  return Math.round((new Date(`${deadline}T00:00:00Z`) - new Date(`${todayISO()}T00:00:00Z`)) / 86400000);
}
export function deadlineChip(deadline) {
  const d = daysLeft(deadline);
  if (d === null) return `<span class="sch-due open">No deadline</span>`;
  if (d < 0) return `<span class="sch-due past">Closed</span>`;
  const date = new Date(`${deadline}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" });
  const txt = d === 0 ? "Last day today" : d === 1 ? "Last day tomorrow" : `${d} days left`;
  return `<span class="sch-due ${d <= 7 ? "soon" : ""}" title="Apply by ${esc(date)}">${txt} · ${esc(date)}</span>`;
}

// The same page serves two tabs: Scholarships, and Classes & competitions.
const SCH_TEXT = {
  scholarship: { title: "Scholarships", one: "scholarship", many: "scholarships", intro: "Opportunities for girls, checked and posted by the Girls Club. Save one and you'll get a reminder 7 days and 1 day before it closes." },
  page: { title: "Scholarships", one: "scholarship", many: "scholarships", intro: "Scholarships posted by the clubs and the school. Save one and you'll get a reminder 7 days and 1 day before it closes." },
  opportunity: { title: "Classes & competitions", one: "class or competition", many: "classes or competitions", intro: "Online classes, olympiads and contests, checked by the club. Save one and you'll get a reminder 7 days and 1 day before it closes." },
};
export const OPP_KINDS = [["competition", "Competition"], ["class", "Online class"]];
export const showOpportunities = (body, ctx) => showScholarships(body, ctx, "opportunity");

let schView = "open", schClub = "all";
// mode "page" is the school's Scholarships page: posts of every club, each with
// its club's name. post = { may(s), create(), edit(s), remove(s), counts } for admins.
export async function showScholarships(body, ctx, mode = "scholarship") {
  const { club, profile, post = null, mine = new Set() } = ctx, page = mode === "page", T = SCH_TEXT[mode];
  body.innerHTML = `<p class="loading">Loading…</p>`;
  if (canAct(profile)) sb.rpc("scholarship_reminders").then(() => {}, () => {});
  const [sRes, vRes] = await Promise.all([
    page ? sb.from("scholarships").select("*, club:clubs(id, slug, name, color)").in("place", ["page", "both"]) : sb.from("scholarships").select("*").eq("club_id", club.id),
    canAct(profile) ? sb.from("scholarship_saves").select("scholarship_id").eq("user_id", profile.id) : { data: [] },
  ]);
  if (sRes.error) return showError(sRes.error, "Could not load this page.");
  const every = (sRes.data ?? []).filter((s) => page || (s.place !== "page" && ((s.kind ?? "scholarship") === "scholarship") === (mode === "scholarship")));
  // Show one club, or only my clubs.
  const labels = page ? [...new Map(every.map((s) => [s.club?.id ?? 0, s.club?.name ?? "Whole school"]))].sort((a, b) => (b[0] === 0) - (a[0] === 0) || a[1].localeCompare(b[1])) : [];
  if (schClub !== "all" && schClub !== "mine" && !labels.some(([id]) => String(id) === schClub)) schClub = "all";
  const all = !page || schClub === "all" ? every : every.filter((s) => (schClub === "mine" ? mine.has(s.club_id) : String(s.club?.id ?? 0) === schClub));
  const saved = new Set((vRes.data ?? []).map((v) => v.scholarship_id));
  const isOpen = (s) => s.deadline === null || daysLeft(s.deadline) >= 0;
  const byDeadline = (a, b) => (a.deadline ?? "9999") < (b.deadline ?? "9999") ? -1 : (a.deadline ?? "9999") > (b.deadline ?? "9999") ? 1 : new Date(b.created_at) - new Date(a.created_at);
  const lists = {
    open: all.filter(isOpen).sort(byDeadline),
    saved: all.filter((s) => saved.has(s.id)).sort(byDeadline),
    past: all.filter((s) => !isOpen(s)).sort((a, b) => (a.deadline < b.deadline ? 1 : -1)),
  };
  if (!canAct(profile) && schView === "saved") schView = "open";
  const list = lists[schView];

  const card = (s) => `
    <article class="sch-card ${isOpen(s) ? "" : "is-past"}">
      <button type="button" class="sch-poster" data-sch="${s.id}" aria-label="Open ${esc(s.title)}">
        <img src="${esc(publicUrl(s.photo_thumb_path))}" alt="" loading="lazy" decoding="async"></button>
      <div class="sch-body">
        ${page ? `<span class="sch-tags"><span class="chip sch-club" style="${s.club ? clubStyle(s.club) : ""}">${esc(s.club?.name ?? "Whole school")}</span>${s.audience === "members" ? `<span class="chip">${icon("lock", 12)} Members only</span>` : ""}</span> ` : ""}${mode === "opportunity" ? `<span class="chip feature">${OPP_KINDS.find(([k]) => k === s.kind)?.[1] ?? ""}</span> ` : ""}${deadlineChip(s.deadline)}
        <h3><button type="button" class="link-btn" data-sch="${s.id}">${esc(s.title)}</button></h3>
        ${s.provider ? `<p class="muted small sch-by">${esc(s.provider)}</p>` : ""}
        ${s.benefit ? `<p class="sch-benefit">${esc(s.benefit)}</p>` : ""}
        ${s.grades ? `<p class="muted small">For ${esc(s.grades)}</p>` : ""}
        <div class="sch-actions">
          ${s.link && isOpen(s) ? applyBtn(s, "small") : ""}
          <button type="button" class="btn small" data-sch="${s.id}">Details</button>
          ${canAct(profile) && isOpen(s) ? saveBtn(s.id, saved.has(s.id)) : ""}
          ${post?.may(s) ? `<span class="sch-mine"><small class="muted">${post.counts.get(s.id) ?? 0} saved</small><button type="button" class="icon-btn" data-edit-post="${s.id}" title="Edit" aria-label="Edit ${esc(s.title)}">${icon("edit", 17)}</button><button type="button" class="icon-btn danger" data-del-post="${s.id}" title="Delete" aria-label="Delete ${esc(s.title)}">${icon("trash", 17)}</button></span>` : ""}
        </div>
      </div>
    </article>`;

  body.innerHTML = `
    <div class="health-head"><div><h2>${T.title}</h2>
      <p class="muted">${T.intro}</p></div>${post ? `<button type="button" class="btn primary" data-new-post>${icon("plus", 17)} New scholarship</button>` : ""}</div>
    ${labels.length > 1 ? `<label class="sp-select sch-pick"><span class="sr-only">Show</span><select data-sch-club><option value="all">All clubs</option>${mine.size ? `<option value="mine" ${schClub === "mine" ? "selected" : ""}>My clubs</option>` : ""}${labels.map(([id, name]) => `<option value="${id}" ${String(id) === schClub ? "selected" : ""}>${esc(name)}</option>`).join("")}</select></label>` : ""}
    <div class="tabs-pill" role="tablist" aria-label="Show" style="margin-bottom:1rem">
      <button type="button" data-schv="open" class="${schView === "open" ? "active" : ""}">Open (${lists.open.length})</button>
      ${canAct(profile) ? `<button type="button" data-schv="saved" class="${schView === "saved" ? "active" : ""}">Saved (${lists.saved.length})</button>` : ""}
      <button type="button" data-schv="past" class="${schView === "past" ? "active" : ""}">Closed (${lists.past.length})</button>
    </div>
    ${list.length ? `<div class="sch-list">${list.map(card).join("")}</div>`
      : `<div class="panel">${emptyHTML(schView === "saved" ? "Nothing saved yet. Tap Save on one to get deadline reminders." : schView === "past" ? "Nothing closed yet." : `No open ${T.many} right now. ${page ? "You get" : "Members get"} a notification when one is posted.`)}</div>`}`;

  const toggleSave = async (btn) => {
    if (btn.disabled) return;
    btn.disabled = true;
    const id = Number(btn.dataset.save), on = saved.has(id);
    const { error } = on
      ? await sb.from("scholarship_saves").delete().eq("scholarship_id", id).eq("user_id", profile.id)
      : await sb.from("scholarship_saves").insert({ scholarship_id: id });
    if (error) { btn.disabled = false; return showError(error); }
    on ? saved.delete(id) : saved.add(id);
    toast(on ? "Removed from saved" : "Saved. We'll remind you before the deadline.");
    if (schView === "saved") return showScholarships(body, ctx, mode);
    $$(`[data-save="${id}"]`).forEach((b) => { b.outerHTML = saveBtn(id, !on); });
  };

  body.onclick = (e) => {
    const v = e.target.closest("[data-schv]");
    if (v) { schView = v.dataset.schv; return showScholarships(body, ctx, mode); }
    if (e.target.closest("[data-new-post]")) return post.create();
    const mod = e.target.closest("[data-edit-post], [data-del-post]");
    if (mod) { const s = all.find((x) => x.id === Number(mod.dataset.editPost ?? mod.dataset.delPost)); return mod.dataset.editPost ? post.edit(s) : post.remove(s); }
    const sv = e.target.closest("[data-save]");
    if (sv) return toggleSave(sv);
    const o = e.target.closest("[data-sch]");
    if (o) open(all.find((x) => x.id === Number(o.dataset.sch)));
  };
  body.onchange = (e) => { if (e.target.matches("[data-sch-club]")) { schClub = e.target.value; showScholarships(body, ctx, mode); } };
  function open(s) {
    const dlg = openScholarship(s, saved.has(s.id), canAct(profile) && isOpen(s), isOpen(s));
    dlg.addEventListener("click", (ev) => { const b = ev.target.closest("[data-save]"); if (b) toggleSave(b); });
  }
  // A notification or a search result opens its post.
  const asked = page && every.find((s) => String(s.id) === new URLSearchParams(location.search).get("s"));
  if (page && location.search) history.replaceState(null, "", location.pathname);
  if (asked) open(asked);
}

const hostOf = (url) => { try { return new URL(url).hostname; } catch { return "the application page"; } };
// Opens the application page the admin added under "Link", in a new tab.
const applyBtn = (s, size = "") => `<a class="btn primary ${size} sch-apply" href="${esc(s.link)}" target="_blank" rel="noopener noreferrer"
  aria-label="Apply for ${esc(s.title)} (opens ${esc(hostOf(s.link))})">${icon("link", size ? 15 : 16)} Apply</a>`;

const saveBtn = (id, on) => `<button type="button" class="btn small ${on ? "on" : "ghost"} sch-save" data-save="${id}" aria-pressed="${on}">
  ${icon(on ? "bookmarkFill" : "bookmark", 15)} ${on ? "Saved" : "Save"}</button>`;

function openScholarship(s, isSaved, canSave, open) {
  const docs = s.documents.split("\n").map((d) => d.replace(/^[-•*\s]+/, "").trim()).filter(Boolean);
  const dlg = document.createElement("dialog");
  dlg.className = "dialog sch-dialog";
  dlg.innerHTML = `
    <form method="dialog">
      <div class="dialog-head"><h2>${esc(s.title)}</h2><button type="submit" class="icon-btn" aria-label="Close">${icon("x")}</button></div>
      <div class="sch-dialog-grid">
        <a class="sch-dialog-poster" href="${esc(publicUrl(s.photo_path))}" target="_blank" rel="noopener" title="Open the poster full size">
          <img src="${esc(publicUrl(s.photo_path))}" alt="Poster for ${esc(s.title)}"></a>
        <div class="sch-facts">
          ${deadlineChip(s.deadline)}
          <dl>
            ${s.club ? `<dt>Posted for</dt><dd>${esc(s.club.name)}${s.audience === "members" ? ", members only" : ""}</dd>` : ""}
            ${s.provider ? `<dt>From</dt><dd>${esc(s.provider)}</dd>` : ""}
            ${s.benefit ? `<dt>What you get</dt><dd>${esc(s.benefit)}</dd>` : ""}
            ${s.who_for ? `<dt>Who can apply</dt><dd>${nl(s.who_for)}</dd>` : ""}
            ${s.grades ? `<dt>Grades</dt><dd>${esc(s.grades)}</dd>` : ""}
            ${s.deadline ? `<dt>Apply by</dt><dd>${new Date(`${s.deadline}T00:00:00Z`).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</dd>` : ""}
          </dl>
          ${docs.length ? `<h3>What you'll need</h3><ul class="sch-docs">${docs.map((d) => `<li>${esc(d)}</li>`).join("")}</ul>` : ""}
          ${s.how_to_apply ? `<h3>How to apply</h3><p>${nl(s.how_to_apply)}</p>` : ""}
          ${s.contact ? `<p class="muted small">Questions? ${esc(s.contact)}</p>` : ""}
          <div class="sch-dialog-actions">
            ${s.link && open ? applyBtn(s) : ""}
            ${canSave ? saveBtn(s.id, isSaved) : ""}
          </div>
          ${s.link && open ? `<p class="hint">Apply opens ${esc(hostOf(s.link))}. ${s.kind === "scholarship" || !s.kind ? "Never pay anyone to apply for a scholarship. Ask the club that posted it if something looks wrong." : "Ask the club before you pay for anything."}</p>` : ""}
        </div>
      </div>
    </form>`;
  document.body.appendChild(dlg);
  dlg.addEventListener("close", () => dlg.remove());
  dlg.showModal();
  return dlg;
}

