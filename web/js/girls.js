// Girls Club, student side: Role models, Scholarships, Safety & support.
// Role models and scholarships are open to everyone; Safety & support is
// for Girls Club members (and the club's admins). Help contacts are for everyone.
import { sb, $, $$, esc, icon, toast, busy, showError, openDialog, emptyHTML, timeAgo } from "./core.js";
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
  opportunity: { title: "Classes & competitions", one: "class or competition", many: "classes or competitions", intro: "Online classes, olympiads and contests, checked by the club. Save one and you'll get a reminder 7 days and 1 day before it closes." },
};
export const OPP_KINDS = [["competition", "Competition"], ["class", "Online class"]];
export const showOpportunities = (body, ctx) => showScholarships(body, ctx, "opportunity");

let schView = "open";
export async function showScholarships(body, { club, profile }, mode = "scholarship") {
  const T = SCH_TEXT[mode];
  body.innerHTML = `<p class="loading">Loading…</p>`;
  if (canAct(profile)) sb.rpc("scholarship_reminders").then(() => {}, () => {});
  const [sRes, vRes] = await Promise.all([
    sb.from("scholarships").select("*").eq("club_id", club.id),
    canAct(profile) ? sb.from("scholarship_saves").select("scholarship_id").eq("user_id", profile.id) : { data: [] },
  ]);
  if (sRes.error) return showError(sRes.error, "Could not load this page.");
  const all = (sRes.data ?? []).filter((s) => ((s.kind ?? "scholarship") === "scholarship") === (mode === "scholarship"));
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
        ${mode === "opportunity" ? `<span class="chip feature">${OPP_KINDS.find(([k]) => k === s.kind)?.[1] ?? ""}</span> ` : ""}${deadlineChip(s.deadline)}
        <h3><button type="button" class="link-btn" data-sch="${s.id}">${esc(s.title)}</button></h3>
        ${s.provider ? `<p class="muted small sch-by">${esc(s.provider)}</p>` : ""}
        ${s.benefit ? `<p class="sch-benefit">${esc(s.benefit)}</p>` : ""}
        ${s.grades ? `<p class="muted small">For ${esc(s.grades)}</p>` : ""}
        <div class="sch-actions">
          ${s.link && isOpen(s) ? applyBtn(s, "small") : ""}
          <button type="button" class="btn small" data-sch="${s.id}">Details</button>
          ${canAct(profile) && isOpen(s) ? saveBtn(s.id, saved.has(s.id)) : ""}
        </div>
      </div>
    </article>`;

  body.innerHTML = `
    <div class="health-head"><div><h2>${T.title}</h2>
      <p class="muted">${T.intro}</p></div></div>
    <div class="tabs-pill" role="tablist" aria-label="Show" style="margin-bottom:1rem">
      <button type="button" data-schv="open" class="${schView === "open" ? "active" : ""}">Open (${lists.open.length})</button>
      ${canAct(profile) ? `<button type="button" data-schv="saved" class="${schView === "saved" ? "active" : ""}">Saved (${lists.saved.length})</button>` : ""}
      <button type="button" data-schv="past" class="${schView === "past" ? "active" : ""}">Closed (${lists.past.length})</button>
    </div>
    ${list.length ? `<div class="sch-list">${list.map(card).join("")}</div>`
      : `<div class="panel">${emptyHTML(schView === "saved" ? "Nothing saved yet. Tap Save on one to get deadline reminders." : schView === "past" ? "Nothing closed yet." : `No open ${T.many} right now. Members get a notification when one is posted.`)}</div>`}`;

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
    if (schView === "saved") return showScholarships(body, { club, profile }, mode);
    $$(`[data-save="${id}"]`).forEach((b) => { b.outerHTML = saveBtn(id, !on); });
  };

  body.onclick = (e) => {
    const v = e.target.closest("[data-schv]");
    if (v) { schView = v.dataset.schv; return showScholarships(body, { club, profile }, mode); }
    const sv = e.target.closest("[data-save]");
    if (sv) return toggleSave(sv);
    const o = e.target.closest("[data-sch]");
    if (o) {
      const s = all.find((x) => x.id === Number(o.dataset.sch));
      const dlg = openScholarship(s, saved.has(s.id), canAct(profile) && isOpen(s), isOpen(s));
      dlg.addEventListener("click", (ev) => { const b = ev.target.closest("[data-save]"); if (b) toggleSave(b); });
    }
  };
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
          ${s.link && open ? `<p class="hint">Apply opens ${esc(hostOf(s.link))}. ${s.kind === "scholarship" || !s.kind ? "Never pay anyone to apply for a scholarship. Ask the Girls Club if something looks wrong." : "Ask the club before you pay for anything."}</p>` : ""}
        </div>
      </div>
    </form>`;
  document.body.appendChild(dlg);
  dlg.addEventListener("close", () => dlg.remove());
  dlg.showModal();
  return dlg;
}

// =====================================================================
// 3. Safety & support (text only)
// =====================================================================
export const SUPPORT_TOPICS = [
  { key: "rights", label: "Your rights" },
  { key: "body", label: "Body & health" },
  { key: "safety", label: "Staying safe" },
  { key: "wellbeing", label: "Feeling well" },
];
export const topicLabel = (k) => SUPPORT_TOPICS.find((t) => t.key === k)?.label ?? k;
export const STORY_KINDS = [
  { key: "good", label: "Something good happened", short: "Something good", hint: "A person who helped, a time you felt strong. It can be shared, without names." },
  { key: "faced", label: "Something I faced", short: "Something I faced", hint: "A problem you met at school or on the way. It can be shared without names, so others know they're not alone." },
  { key: "talk", label: "I just want to talk", short: "Private", hint: "Goes only to the trusted adult who runs this page. Never shared." },
];
const storyKind = (k) => STORY_KINDS.find((x) => x.key === k);

const telHref = (d) => (/^\+?[0-9][0-9 ]{1,15}$/.test(d.trim()) ? `tel:${d.replace(/\s/g, "")}` : "");
export function contactsHTML(contacts) {
  if (!contacts.length) return "";
  return `<ul class="sup-contacts">${contacts.map((c) => {
    const tel = telHref(c.detail);
    return `<li class="${c.urgent ? "urgent" : ""}">
      <span class="sup-c-icon">${icon(tel ? "phone" : "shield", 17)}</span>
      <span class="sup-c-text"><strong>${esc(c.name)}</strong>${c.note ? `<small>${esc(c.note)}</small>` : ""}</span>
      ${tel ? `<a class="btn small ${c.urgent ? "danger" : ""}" href="${tel}">Call ${esc(c.detail)}</a>` : c.detail ? `<span class="sup-c-detail">${esc(c.detail)}</span>` : ""}
    </li>`;
  }).join("")}</ul>`;
}

let supTopic = "all";
export async function showSupport(body, { club, profile, isMember }) {
  body.innerHTML = `<p class="loading">Loading…</p>`;
  const canSee = isMember || profile.club_id === club.id;
  const cRes = await sb.from("support_contacts").select("*").eq("club_id", club.id).order("position").order("id");
  const contacts = cRes.data ?? [];
  const urgent = contacts.filter((c) => c.urgent);
  const dangerBar = `
    <div class="sup-danger" role="note">
      ${icon("shield", 20)}
      <p><b>In danger right now?</b> ${urgent.length ? urgent.map((c) => { const t = telHref(c.detail); return t ? `Call <a href="${t}">${esc(c.detail)}</a> (${esc(c.name)})` : esc(c.name); }).join(" or ") + ", or go" : "Go"} to a teacher you trust. You don't have to explain everything at once.</p>
    </div>`;

  if (!canSee) {
    body.innerHTML = `
      <div class="health-head"><div><h2>Safety & support</h2>
        <p class="muted">A private space for Girls Club members: your rights, body and health, staying safe, and stories from other girls.</p></div></div>
      ${dangerBar}
      <div class="panel locked" style="margin-top:1rem">
        <span class="round-btn">${icon("lock", 18)}</span>
        <div><h3>For Girls Club members</h3>
          <p class="muted small" style="margin:0">Join the club at the top of this page to read the information and stories, and to share your own.</p></div>
      </div>
      ${contacts.length ? `<section class="panel"><h3 style="margin-top:0">Who to talk to</h3>${contactsHTML(contacts)}</section>` : ""}`;
    return;
  }

  const [pRes, fRes, mRes] = await Promise.all([
    sb.from("support_posts").select("*").eq("club_id", club.id).order("pinned", { ascending: false }).order("created_at", { ascending: false }),
    sb.rpc("support_feed", { cid: club.id }),
    isMember && canAct(profile) ? sb.rpc("my_support_stories", { cid: club.id }) : { data: [] },
  ]);
  if (pRes.error) return showError(pRes.error, "Could not load this page.");
  const posts = pRes.data ?? [], feed = fRes.data ?? [], mine = mRes.data ?? [];
  const topicsHere = SUPPORT_TOPICS.filter((t) => posts.some((p) => p.topic === t.key));
  if (supTopic !== "all" && !topicsHere.some((t) => t.key === supTopic)) supTopic = "all";
  const shownPosts = posts.filter((p) => supTopic === "all" || p.topic === supTopic);
  const canWrite = isMember && canAct(profile);

  body.innerHTML = `
    <div class="health-head"><div><h2>Safety & support</h2>
      <p class="muted">A space just for girls in the club. Learn your rights, ask for help, and read what other girls have been through.</p></div></div>
    ${dangerBar}
    <div class="sup-layout">
      <div class="stack">
        <section class="panel">
          <div class="panel-head"><h3 style="margin:0">Good to know</h3></div>
          ${topicsHere.length > 1 ? `<div class="tabs-pill sup-topics" role="tablist" aria-label="Topic">
            <button type="button" data-topic="all" class="${supTopic === "all" ? "active" : ""}">All</button>
            ${topicsHere.map((t) => `<button type="button" data-topic="${t.key}" class="${supTopic === t.key ? "active" : ""}">${t.label}</button>`).join("")}</div>` : ""}
          ${shownPosts.length ? `<div class="faq sup-posts">${shownPosts.map((p) => `
            <details class="faq-item"${p.pinned ? " open" : ""}><summary><span class="sup-topic t-${p.topic}">${esc(topicLabel(p.topic))}</span>${esc(p.title)}</summary>
              <div class="faq-answer">${nl(p.body)}<small>${timeAgo(p.created_at)}</small></div></details>`).join("")}</div>`
            : emptyHTML("Nothing here yet. The Girls Club will add information about your rights, health and safety.")}
        </section>
        <section class="panel">
          <h3 style="margin-top:0">Stories from girls</h3>
          <p class="muted small" style="margin-top:-.3rem">Shared without names. If one helped you, tap the heart so the writer knows.</p>
          ${feed.length ? `<div class="sup-stories">${feed.map((s) => `
            <article class="sup-story k-${s.kind}">
              <span class="sup-story-kind">${esc(storyKind(s.kind)?.short ?? "")}</span>
              <p>${nl(s.body)}</p>
              <div class="sup-story-foot"><small class="muted">${timeAgo(s.shared_at)}</small>${heartBtn(s, canAct(profile) && isMember)}</div>
            </article>`).join("")}</div>`
            : emptyHTML("No stories yet. Yours could be the first.")}
        </section>
      </div>
      <div class="stack">
        ${canWrite ? `
        <form class="panel sup-form" novalidate>
          <h3 style="margin-top:0">Share or talk</h3>
          <fieldset class="sup-kinds"><legend class="sr-only">What is it?</legend>
            ${STORY_KINDS.map((k, i) => `<label class="sup-kind"><input type="radio" name="kind" value="${k.key}" ${i === 0 ? "checked" : ""}>
              <span><b>${k.label}</b><small>${k.hint}</small></span></label>`).join("")}
          </fieldset>
          <div class="field" style="margin-top:.8rem"><label for="sup-body" class="sr-only">Your message</label>
            <textarea id="sup-body" name="body" maxlength="2000" style="min-height:120px" placeholder="Write it in your own words."></textarea></div>
          <p class="hint">Nobody, not even the club admin, can see who wrote it. Leave out names and places; the admin takes out anything that could show who it is before sharing.</p>
          <div class="form-error hidden" role="alert"></div>
          <button class="btn primary" type="submit">${icon("shield", 17)} Send anonymously</button>
          <p class="hint">If someone is hurting you, please also tell a trusted adult in person today. A message here might not be read until later.</p>
        </form>` : ""}
        <section class="panel">
          <h3 style="margin-top:0">Who to talk to</h3>
          ${contactsHTML(contacts) || emptyHTML("The club admin will add contacts here.")}
        </section>
        ${mine.length ? `<section class="panel"><h3 style="margin-top:0">Your messages</h3><div class="list">${mine.map((s) => `
          <div class="my-q">
            <span class="sup-story-kind">${esc(storyKind(s.kind)?.short ?? "")}</span>
            <p>${nl(s.body)}</p>
            ${s.private_reply ? `<div class="private-reply"><small>Reply just for you</small>${nl(s.private_reply)}</div>` : ""}
            ${s.shared ? `<div class="private-reply public"><small>Shared in Stories from girls</small></div>` : ""}
            <div class="my-q-foot"><small class="muted">Sent ${timeAgo(s.created_at)}${s.private_reply || s.shared ? "" : " · not read yet"}</small>
              <button type="button" class="btn-text" data-del-story="${s.id}">Delete</button></div>
          </div>`).join("")}</div></section>` : ""}
      </div>
    </div>`;

  const form = $(".sup-form", body);
  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $(".form-error", form);
    const fail = (m) => { err.textContent = m; err.classList.toggle("hidden", !m); };
    const text = form.body.value.trim(), kind = form.kind.value;
    if (text.length < 10) return fail("Write a little more, at least a sentence.");
    await busy(e.submitter, async () => {
      const { error } = await sb.from("support_stories").insert({ club_id: club.id, kind, body: text });
      if (error) return fail(/Daily limit/.test(error.message) ? "You can send 3 messages a day. Try again tomorrow, or talk to someone from the list." : "Could not send. Please try again.");
      toast(kind === "talk" ? "Sent. You'll get a notification when there's a reply." : "Sent. Thank you for sharing.");
      showSupport(body, { club, profile, isMember });
    });
  });
  form?.addEventListener("input", () => $(".form-error", form).classList.add("hidden"));

  body.onclick = async (e) => {
    const t = e.target.closest("[data-topic]");
    if (t) { supTopic = t.dataset.topic; return showSupport(body, { club, profile, isMember }); }
    const h = e.target.closest("[data-heart]");
    if (h) {
      if (h.disabled) return;
      h.disabled = true;
      const id = Number(h.dataset.heart), on = h.getAttribute("aria-pressed") === "true";
      const { error } = on
        ? await sb.from("story_hearts").delete().eq("story_id", id).eq("user_id", profile.id)
        : await sb.from("story_hearts").insert({ story_id: id });
      if (error) { h.disabled = false; return showError(error); }
      const s = feed.find((x) => x.id === id);
      s.mine = !on; s.hearts = Number(s.hearts) + (on ? -1 : 1);
      h.outerHTML = heartBtn(s, true);
      return;
    }
    const d = e.target.closest("[data-del-story]");
    if (d) {
      if (!confirm("Delete this message? If it was shared, it's removed from Stories too.")) return;
      const { error } = await sb.rpc("support_delete", { sid: Number(d.dataset.delStory) });
      if (error) return showError(error);
      showSupport(body, { club, profile, isMember });
    }
  };
}

function heartBtn(s, can) {
  const n = Number(s.hearts);
  if (!can) return n ? `<span class="rm-inspired-count">${icon("heartFill", 14)} ${n}</span>` : "";
  return `<button type="button" class="rm-inspired small ${s.mine ? "on" : ""}" data-heart="${s.id}" aria-pressed="${s.mine ? "true" : "false"}"
    aria-label="This helped me">${icon(s.mine ? "heartFill" : "heart", 15)}${n ? ` <b>${n}</b>` : ""}</button>`;
}
