import {
  sb, $, $$, esc, requireUser, renderShell, displayName, initials, showError, toast, busy,
  emptyHTML, announcementHTML, clubStyle, icon, openDialog, manageAccounts, makePassword,
  USERNAME_RE, SCHOOL_NAME, FEATURES, featureLabel,
} from "./core.js";
import { formatBytes } from "./media.js";
import { num, countUp, liveChip, ringHTML } from "./live.js";
import { barsHTML } from "./charts.js";
import { photoHTML, coverOf } from "./photos.js";
import { formDialog, must, act, plural } from "./kit.js";
import { FAQ_TOPICS } from "./help.js";

// The admin pages of each club: a username and what it runs (nothing listed =
// everything in one page). Two clubs share the work between two logins. Any
// club can have more: clubLoginDialog adds as many as the school wants.
// Every login can also approve members, post announcements and add events.
const LOGINS = {
  "mini-media-art": [["media-admin", ["news"]], ["art-admin", ["showcase", "contests"]]],
  "charity-adikha-flet": [["charity-admin", ["donations"]], ["adikha-admin", ["heritage", "quiz"]]],
  "health-campus": [["campus-admin", []]],
  girls: [["girls-admin", []]], sport: [["sport-admin", []]],
  "science-innovation": [["science-admin", []]], "civics-ethics": [["civics-admin", []]],
  "young-explorer": [["explorer-admin", []]], "english-learning": [["english-admin", []]],
};
const whoIs = (p) => (p.person ? `${p.person} (${p.username})` : p.username);
const runsText = (list) => (list?.length ? list.filter((f) => f !== "events").map(featureLabel).join(", ") : "Everything");

const profile = await requireUser(["school_admin"]);
const hashSection = location.hash.slice(1);
renderShell(profile, {
  active: ["clubs", "people", "news"].includes(hashSection) ? hashSection : "dashboard",
  crumbs: ["Dashboard", "Overview"],
});
$("#school-name").textContent = SCHOOL_NAME;

// Colours offered when creating a club. Any colour can still be chosen
// with the "custom" picker, so nothing is fixed.
const PALETTE = ["#b3142a", "#5a3022", "#d4ad62", "#f3d3d6", "#7a1220", "#8f5f3f",
                 "#d98088", "#e8cdb5", "#f1deb8", "#3d1f16"];
const PEOPLE_LIMIT = 1000;

let peopleReady = false;
let bans = new Map();                  // student -> the clubs that banned them
let clubs = [];
let counts = new Map();
let storageUse = new Map();
let people = [];
let news = [];
let faqs = [];
let peopleKind = "student";

await loadAll();
if (hashSection) $(`#${hashSection}`)?.scrollIntoView();

// ------------------------------------------------------------------
// Loading
// ------------------------------------------------------------------
async function loadAll() {
  await Promise.all([loadClubs(), loadPeople(), loadNews(), loadFaq()]);
  renderStats();
  await loadPulse();
}

async function loadClubs() {
  const [cRes, nRes, sRes] = await Promise.all([
    sb.from("clubs").select("*").order("sort_order").order("name"),
    sb.rpc("club_counts"),
    sb.rpc("club_storage_usage"),
  ]);
  storageUse = new Map((sRes.data ?? []).map((r) => [r.club_id, Number(r.bytes)]));
  if (cRes.error) showError(cRes.error, "Could not load clubs.");
  clubs = cRes.data ?? [];
  counts = new Map((nRes.data ?? []).map((c) => [c.club_id, { members: Number(c.members), pending: Number(c.pending) }]));
  renderClubs();
}

async function loadPeople() {
  const { data, error } = await sb.from("profiles")
    .select("id, username, full_name, grade, kind, club_id, manages, person, is_disabled, created_at")
    .order("full_name").limit(PEOPLE_LIMIT);
  if (error) showError(error, "Could not load people.");
  people = data ?? []; peopleReady = true;
  const { data: off } = await sb.rpc("bans_list"); bans = Map.groupBy ? Map.groupBy(off ?? [], (b) => b.user_id) : (off ?? []).reduce((m, b) => m.set(b.user_id, [...(m.get(b.user_id) ?? []), b]), new Map());
  renderPeople();
  if (clubs.length) renderClubs();      // the clubs list shows each club's admin pages
}

async function loadNews() {
  const { data, error } = await sb.from("announcements").select("*")
    .is("club_id", null).order("created_at", { ascending: false }).limit(50);
  if (error) showError(error, "Could not load news.");
  news = data ?? [];
  $("#news-list").innerHTML = news.length
    ? news.map((a) => announcementHTML(a, { canDelete: true })).join("")
    : emptyHTML("No school announcements yet.");
}

// ------------------------------------------------------------------
// Rendering
// ------------------------------------------------------------------
function renderStats() {
  let members = 0, pending = 0;
  counts.forEach((c) => { members += c.members; pending += c.pending; });
  const students = people.filter((p) => p.kind === "student").length;
  $("#stats").innerHTML = `
    <div class="stat panel coral"><span class="label">Clubs</span>${num(clubs.filter((c) => c.is_active).length)}</div>
    <div class="stat panel sky"><span class="label">Students</span>${num(students)}</div>
    <div class="stat panel yellow"><span class="label">Club members</span>${num(members)}</div>
    <div class="stat panel violet"><span class="label">Waiting to join</span>${num(pending)}</div>`;
  countUp($("#stats"));
}

// Numbers only: the school admin never sees which student did what.
async function loadPulse() {
  const { data: p } = await sb.rpc("school_pulse");
  if (!p) return;
  const students = people.filter((x) => x.kind === "student" && !x.is_disabled).length;
  const box = (n, one, many) => `<div><span>${n === 1 ? one : many}</span>${num(n)}</div>`;
  const diff = p.joined_week - p.joined_before;
  $("#pulse").innerHTML = `
    <section class="panel live-panel">
      <div class="panel-head"><h2>Right now</h2>${liveChip("Live")}</div>
      <div class="live-boxes">${box(p.live_matches, "match being played", "matches being played")}${box(p.open_elections, "vote open", "votes open")}${box(p.events_week, "event in 7 days", "events in 7 days")}${box(p.posts_waiting, "post waiting for a club admin", "posts waiting for club admins")}</div>
      <div class="in-club">${ringHTML(p.in_a_club, students, { size: 84, label: `${p.in_a_club} of ${students} students are in a club` })}<div><h3>In a club</h3><p class="muted small">${p.in_a_club} of ${plural(students, "student")}. ${p.joined_week} joined this week${p.joined_before || p.joined_week ? `, ${diff === 0 ? "the same as" : `${Math.abs(diff)} ${diff > 0 ? "more" : "fewer"} than`} last week` : ""}.</p></div></div>
    </section>
    <section class="panel"><div class="panel-head"><h2>Activity in all clubs</h2></div>
      <p class="muted small" style="margin:-.5rem 0 .8rem">Posts, answers, sign-ups and reports in the last 14 days. Only numbers, never names.</p>${barsHTML(p.activity)}</section>`;
  countUp($("#pulse"));
}

// ---- Help page questions ----
async function loadFaq() {
  const { data, error } = await sb.from("faq_items").select("*").order("topic").order("position").order("id");
  if (error) return;
  faqs = data ?? [];
  $("#faq-list").innerHTML = faqs.length ? FAQ_TOPICS.map(([k, label]) => {
    const list = faqs.filter((f) => f.topic === k);
    return list.length ? `<details class="k-old"><summary>${esc(label)} (${list.length})</summary>${list.map((f) => `<div class="row-item" data-faq="${f.id}"><div class="who-col"><strong style="white-space:normal">${esc(f.question)}</strong></div><div class="actions"><button class="icon-btn" data-faq-edit aria-label="Edit">${icon("edit", 17)}</button><button class="icon-btn danger" data-faq-del aria-label="Delete">${icon("trash", 17)}</button></div></div>`).join("")}</details>` : "";
  }).join("") : emptyHTML("No questions yet.");
}
function faqForm(f) {
  formDialog({ title: f ? "Edit question" : "Add a question", submitLabel: "Save", fields: [
    { name: "topic", label: "Part of the page", type: "select", options: FAQ_TOPICS, value: f?.topic ?? "start" },
    { name: "question", label: "Question", max: 160, required: true, minLength: 5, value: f?.question },
    { name: "answer", label: "Answer", type: "textarea", rows: 5, max: 1500, required: true, minLength: 5, value: f?.answer },
    { name: "position", label: "Order", type: "number", min: 0, max: 999, value: f?.position ?? faqs.length + 1 },
  ], onSubmit: async (v) => { await must(f ? sb.from("faq_items").update(v).eq("id", f.id) : sb.from("faq_items").insert(v)); toast("Saved"); await loadFaq(); } });
}
$("#add-faq").addEventListener("click", () => faqForm(null));
$("#faq-list").addEventListener("click", (e) => {
  const row = e.target.closest("[data-faq]"); if (!row) return;
  const f = faqs.find((x) => x.id === Number(row.dataset.faq));
  if (e.target.closest("[data-faq-edit]")) return faqForm(f);
  const del = e.target.closest("[data-faq-del]");
  if (del && confirm(`Delete “${f.question}”?`)) act(del, async () => { await must(sb.from("faq_items").delete().eq("id", f.id)); await loadFaq(); }, "Deleted");
});

function clubAdminsOf(clubId) {
  return people.filter((p) => p.kind === "club_admin" && p.club_id === clubId);
}

// What no login of this club runs yet.
function notCovered(club) {
  const on = clubAdminsOf(club.id).filter((a) => !a.is_disabled);
  if (on.some((a) => !a.manages?.length)) return [];
  return (club.features ?? []).filter((f) => f !== "events" && !on.some((a) => a.manages.includes(f)));
}
// The suggested logins whose work nobody does yet: [username, what it runs, that login if it already exists].
function missingLogins(club) {
  const admins = clubAdminsOf(club.id), open = notCovered(club);
  if (admins.some((a) => !a.is_disabled) && !open.length) return [];
  return (LOGINS[club.slug] ?? [[`${club.slug}-admin`.slice(0, 32), []]])
    .filter(([, runs]) => !runs.length || !admins.length || runs.some((f) => open.includes(f)))
    .map(([user, runs]) => [user, runs, admins.find((a) => a.username === user)]);
}
// What the button for a missing login says.
function missingText([user, runs, who]) {
  return !who ? `+ ${user}: ${runsText(runs)}` : who.is_disabled ? `Turn ${user} back on` : `Let ${user} run: ${runsText(runs)}`;
}
// What a login runs: everything (one page for the whole club), or only the ticked parts.
function runsHTML(club, on = []) {
  const features = (club?.features ?? []).filter((f) => f !== "events"); if (!features.length) return "";
  const box = (attr, title, checked) => `<label class="feature-toggle"><input type="checkbox" ${attr} ${checked ? "checked" : ""}><span><b>${esc(title)}</b></span></label>`;
  return `<div class="field runs"><label>This login runs</label>
    <div class="feature-list">${box("data-all", "Everything, in one page", !on.length)}${features.map((f) => box(`name="manages" value="${esc(f)}"`, featureLabel(f), on.includes(f))).join("")}</div></div>`;
}
function wireRuns(form) {
  const all = form.querySelector("[data-all]"), parts = [...form.querySelectorAll('input[name="manages"]')]; if (!all) return () => {};
  const show = () => { all.checked = !parts.some((x) => x.checked); };
  form.addEventListener("change", (e) => { if (e.target === all && all.checked) parts.forEach((x) => { x.checked = false; }); show(); }); show();
  return (runs) => { parts.forEach((x) => { x.checked = runs.includes(x.value); }); show(); };
}

function renderClubs() {
  const row = (c) => {
        const n = counts.get(c.id) ?? { members: 0, pending: 0 };
        const admins = clubAdminsOf(c.id), missing = missingLogins(c);
        return `
          <div class="row-item" data-club="${c.id}" style="${clubStyle(c)}">
            <span class="swatch-dot">${photoHTML(coverOf(c.slug, c.cover), { sizes: "52px", max: 360, alt: "" })}</span>
            <div class="who-col">
              <strong>${esc(c.name)}</strong>
              <span class="club-desc">${esc(c.tagline || c.description || "No welcome text yet")}</span>
              <div style="display:flex;gap:.3rem;flex-wrap:wrap;margin-top:.35rem">
                <span class="chip">${plural(n.members, "member")}</span>
                ${n.pending ? `<span class="chip pending">${n.pending} waiting</span>` : ""}
                ${c.is_active ? "" : `<span class="chip off">Hidden</span>`}
                ${(c.features ?? []).map((f) => `<span class="chip feature">${esc(FEATURES.find((x) => x.key === f)?.label ?? f)}</span>`).join("")}
                ${(c.features ?? []).includes("showcase") ? `<span class="chip" title="Photo storage used">${formatBytes(storageUse.get(c.id) ?? 0)} / ${c.storage_limit_mb} MB</span>` : ""}
              </div>
              ${peopleReady ? `<div class="club-logins"><b>Admins${admins.length > 1 ? ` (${admins.length})` : ""}</b>
                ${admins.map((a) => `<span class="chip ${a.is_disabled ? "off" : ""}">${icon("key", 12)} ${esc(whoIs(a))}: ${esc(runsText(a.manages))}${a.is_disabled ? " (turned off)" : ""}</span>`).join("")}
                ${missing.map((m, i) => `<button type="button" class="chip-btn" data-action="login" data-suggest="${i}">${esc(missingText(m))}</button>`).join("")}
                ${missing.length ? "" : `<button type="button" class="chip-btn" data-action="login">+ Add an admin</button>`}
              </div>` : ""}
            </div>
            <div class="actions">
              <button class="icon-btn" data-action="login" title="Admins of this club" aria-label="Admins of this club">${icon("key", 18)}</button>
              <button class="icon-btn" data-action="edit" title="Edit club" aria-label="Edit club">${icon("edit", 18)}</button>
              <a class="icon-btn" href="club.html?c=${encodeURIComponent(c.slug)}" title="See club page" aria-label="See club page">${icon("eye", 18)}</a>
            </div>
          </div>`;
      };
  const main = clubs.filter((c) => !c.is_other), others = clubs.filter((c) => c.is_other);
  $("#club-list").innerHTML = main.length ? main.map(row).join("") : emptyHTML("No clubs yet. Press “Add club” to create the first one.");
  $("#other-list").innerHTML = `<div class="panel-head others-head"><h3>Other clubs</h3><div class="tools"><span class="chip">${others.length}</span><button type="button" class="btn small" data-add-other>${icon("plus", 15)} Add</button></div></div>
    <p class="muted small">Smaller clubs, on a page of their own in the students' menu. They work like the main clubs.</p>
    <div class="list">${others.length ? others.map(row).join("") : emptyHTML("None yet.")}</div>`;
  const made = clubs.reduce((n, c) => n + clubAdminsOf(c.id).filter((a) => !a.is_disabled).length, 0), left = clubs.reduce((n, c) => n + missingLogins(c).length, 0);
  $("#logins-line").textContent = !clubs.length || !peopleReady ? "" : left ? `${made} of ${made + left} club admin logins are made. Press a + to make a missing one.` : `${plural(made, "club admin")}, and every part of every club has someone who runs it. A club can have as many as you want.`;
}

function renderPeople() {
  $$("#people-tabs button").forEach((b) => b.classList.toggle("active", b.dataset.kind === peopleKind));
  const q = $("#people-search").value.trim().toLowerCase();
  const clubName = new Map(clubs.map((c) => [c.id, c.name]));
  const list = people.filter((p) => p.kind === peopleKind
    && (!q || `${p.full_name} ${p.username} ${p.grade} ${p.person} ${clubName.get(p.club_id) ?? ""}`.toLowerCase().includes(q)));

  $("#people-list").innerHTML = list.length
    ? list.slice(0, 200).map((p) => {
        const sub = peopleKind === "club_admin"
          ? `${p.username}, ${clubName.get(p.club_id) ?? "?"}, ${p.manages?.length ? `runs ${p.manages.map(featureLabel).join(", ")}` : "runs everything"}`
          : [p.username, p.grade && `Grade ${p.grade}`].filter(Boolean).join(" · ");
        const self = p.id === profile.id;
        return `
          <div class="row-item" data-user="${p.id}" data-name="${esc(displayName(p))}" data-username="${esc(p.username)}">
            <span class="avatar">${esc(initials(p.person || displayName(p)))}</span>
            <div class="who-col"><strong>${esc(p.person || displayName(p))}${self ? " (you)" : ""}</strong><span>${esc(sub)}</span></div>
            <div class="actions">
              ${p.is_disabled ? `<span class="chip off">Off</span>` : ""}${(bans.get(p.id) ?? []).map((b) => `<button type="button" class="chip off" data-lift="${b.club_id}" title="Let the student back into ${esc(b.club)}">Banned from ${esc(b.club)} ${icon("x", 12)}</button>`).join("")}
              ${p.kind === "club_admin" ? `<button class="icon-btn" data-action="manages" title="Name, and what this login runs" aria-label="Name, and what this login runs">${icon("settings", 17)}</button>` : ""}
              <button class="icon-btn" data-action="password" title="Reset password" aria-label="Reset password">${icon("key", 17)}</button>
              ${self ? "" : `
                <button class="icon-btn" data-action="toggle" title="${p.is_disabled ? "Turn on" : "Turn off"}" aria-label="${p.is_disabled ? "Turn on" : "Turn off"}">${icon(p.is_disabled ? "check" : "ban", 17)}</button>
                ${p.kind === "school_admin" ? "" : `<button class="icon-btn danger" data-action="delete" title="Delete account" aria-label="Delete account">${icon("trash", 17)}</button>`}`}
            </div>
          </div>`;
      }).join("")
    : emptyHTML(q ? "Nobody matches your search." : "No accounts here yet.");

  const more = [];
  if (list.length > 200) more.push(`Showing 200 of ${list.length}. Search to find others.`);
  if (people.length >= PEOPLE_LIMIT) more.push(`Only the first ${PEOPLE_LIMIT} accounts are loaded.`);
  $("#people-more").textContent = more.join(" ");
}

// ------------------------------------------------------------------
// Clubs: add / edit
// ------------------------------------------------------------------
function slugify(text) {
  return text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50);
}

function swatchesHTML(selected) {
  const custom = !PALETTE.includes(selected);
  return `<div class="swatches">
    ${PALETTE.map((c) => `<label><input type="radio" name="color" value="${c}" ${c === selected ? "checked" : ""}><span style="--c:${c}"></span></label>`).join("")}
    <label title="Custom colour"><input type="radio" name="color" value="custom" ${custom ? "checked" : ""}><span style="--c:conic-gradient(red,yellow,lime,cyan,blue,magenta,red)"></span></label>
    <input type="color" name="custom" value="${custom ? selected : "#888888"}" aria-label="Custom colour" style="width:52px;padding:.2rem;min-height:38px">
  </div>`;
}

function clubDialog(club = null, other = false) {
  const isNew = !club;
  const c = club ?? { name: "", slug: "", color: PALETTE[clubs.length % PALETTE.length], is_active: true, sort_order: clubs.length + 1, features: ["events"], storage_limit_mb: 200, is_other: other };
  const form = openDialog({
    title: isNew ? "Add a club" : "Edit club",
    submitLabel: isNew ? "Create club" : "Save",
    body: `
      ${isNew ? `<div class="field" style="margin-bottom:.85rem"><label>Which page?</label><div class="tabs-pill" role="radiogroup"><label class="pill-radio"><input type="radio" name="page" value="main" ${other ? "" : "checked"}><span>Clubs</span></label><label class="pill-radio"><input type="radio" name="page" value="other" ${other ? "checked" : ""}><span>Other clubs</span></label></div>
        <p class="hint">Both work the same. This can't be changed later.</p></div>` : c.is_other ? `<p class="muted small" style="margin-top:0">This club is on the <b>Other clubs</b> page.</p>` : ""}
      <div class="field"><label for="f-name">Club name</label><input id="f-name" name="name" maxlength="80" value="${esc(c.name)}" required></div>
      <div class="row two" style="margin-top:.85rem">
        <div class="field"><label for="f-slug">Web address name</label><input id="f-slug" name="slug" maxlength="50" value="${esc(c.slug)}" placeholder="e.g. chess" autocapitalize="none"></div>
        <div class="field"><label for="f-order">Order in lists</label><input id="f-order" name="sort_order" type="number" min="0" max="999" value="${c.sort_order}"></div>
      </div>
      <p class="hint">Appears in the link: club.html?c=<b id="slug-preview">${esc(c.slug || "…")}</b></p>
      <div class="field"><label>Colour</label>${swatchesHTML(c.color)}</div>
      ${isNew ? `<div class="field"><label for="f-desc">Starting welcome text (the club admin can change it later)</label><textarea id="f-desc" name="description" maxlength="3000"></textarea></div>` : `
        <div class="field"><label>Welcome text (written by the club admin)</label>
          <div class="code-box" style="font-family:inherit;white-space:pre-line;max-height:140px;overflow:auto">${esc(club.description) || "Nothing written yet."}</div></div>`}
      <div class="field"><label>Features</label>
        <div class="feature-list">${FEATURES.map((f) => `
          <label class="feature-toggle">
            <input type="checkbox" name="features" value="${f.key}" ${(c.features ?? []).includes(f.key) ? "checked" : ""}>
            <span><b>${esc(f.label)}</b><small>${esc(f.hint)}</small></span>
          </label>`).join("")}</div></div>
      <div class="field"><label for="f-storage">Photo storage limit (MB)</label>
        <input id="f-storage" name="storage_limit_mb" type="number" min="0" max="100000" value="${c.storage_limit_mb ?? 200}">
        <p class="hint">${club ? `Used now: ${formatBytes(storageUse.get(club.id) ?? 0)}. ` : ""}Photos are shrunk to about 0.3 MB each, so 200 MB holds roughly 600 photos.</p></div>
      <div class="field"><label style="display:flex;gap:.6rem;align-items:center;color:var(--text)">
        <input type="checkbox" name="is_active" style="width:auto;min-height:0" ${c.is_active ? "checked" : ""}> Show this club to students</label></div>
      ${isNew ? "" : `<div class="field"><button type="button" class="btn small danger" id="delete-club">${icon("trash", 15)} Delete club</button>
        <p class="hint">Deletes its members list, requests, announcements and its club admin login.</p></div>`}`,
  });

  const nameInput = $("#f-name", form), slugInput = $("#f-slug", form);
  let slugTouched = !isNew;
  slugInput.addEventListener("input", () => { slugTouched = true; $("#slug-preview", form).textContent = slugInput.value || "…"; });
  nameInput.addEventListener("input", () => {
    if (!slugTouched) { slugInput.value = slugify(nameInput.value); $("#slug-preview", form).textContent = slugInput.value || "…"; }
  });

  $("#delete-club", form)?.addEventListener("click", async () => {
    if (prompt(`This can't be undone. Type the club's web address name "${club.slug}" to delete it.`) !== club.slug) return;
    const { error } = await sb.from("clubs").delete().eq("id", club.id);
    if (error) return showError(error, "Could not delete the club.");
    form.close();
    toast("Club deleted");
    await loadAll();
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const color = fd.get("color") === "custom" ? fd.get("custom") : fd.get("color");
    const values = {
      name: String(fd.get("name")).trim(),
      slug: slugify(String(fd.get("slug") || fd.get("name"))),
      color,
      sort_order: Number(fd.get("sort_order")) || 0,
      is_active: fd.get("is_active") === "on",
      features: fd.getAll("features").map(String),
      storage_limit_mb: Math.max(0, Math.min(100000, Number(fd.get("storage_limit_mb")) || 0)),
    };
    if (values.name.length < 2) return form.showError("Give the club a name.");
    if (values.slug.length < 2) return form.showError("The web address name needs at least 2 letters or numbers.");
    if (isNew) values.is_other = fd.get("page") === "other";
    if (isNew) values.description = String(fd.get("description") ?? "").trim();

    await busy(e.submitter, async () => {
      const { error } = isNew
        ? await sb.from("clubs").insert(values)
        : await sb.from("clubs").update(values).eq("id", club.id);
      if (error) {
        return form.showError(/duplicate key/.test(error.message)
          ? "Another club already uses that web address name." : "Could not save. " + error.message);
      }
      form.close();
      toast(isNew ? "Club created. Now give it a club admin login." : "Club saved");
      await loadAll();
    });
  });
}

// ------------------------------------------------------------------
// Club admin login for a club
// ------------------------------------------------------------------
function credentialsHTML(username, password) {
  return `<div class="code-box">username: <b>${esc(username)}</b><br>password: <b>${esc(password)}</b></div>
    <p class="hint">Copy this now. The password won't be shown again.</p>`;
}

function clubLoginDialog(club, start = null) {
  const admins = clubAdminsOf(club.id), missing = missingLogins(club).filter(([, , who]) => !who);
  const base = (LOGINS[club.slug]?.length === 1 ? LOGINS[club.slug][0][0] : `${club.slug}-admin`).slice(0, 29);
  const free = ["", ...Array.from({ length: 98 }, (_, i) => i + 2)].map((n) => `${base}${n}`).find((u) => !people.some((p) => p.username === u)) ?? "";
  const form = openDialog({
    title: admins.length ? `Add an admin to ${club.name}` : `${club.name} admin`,
    submitLabel: "Create login",
    body: `
      <p class="muted small">Give every admin a login of their own. All of them can approve members, post announcements, add events and edit the welcome page. Choose what else this one runs.</p>
      ${admins.length ? `<div class="list" style="margin-bottom:1rem">${admins.map((a) => `
        <div class="row-item"><span class="avatar">${icon("key", 16)}</span>
          <div class="who-col"><strong>${esc(whoIs(a))}</strong><span>Runs: ${esc(runsText(a.manages))}${a.is_disabled ? ", turned off" : ""}</span></div></div>`).join("")}
        <p class="hint">To change a name, reset a password or turn a login off, use People → Club admins.</p></div>` : ""}
      ${missing.length ? `<div class="login-picks"><p class="k-sub">Still missing</p>${missing.map(([u, runs], i) => `<button type="button" class="chip-btn" data-pick="${i}">${esc(u)}: ${esc(runsText(runs))}</button>`).join("")}</div>` : ""}
      <div class="field" style="margin-bottom:.85rem"><label for="l-person">Who is it for?</label><input id="l-person" name="person" maxlength="80" autocomplete="off" placeholder="Hana Abraha, Grade 11B">
        <p class="hint">Only you and the other admins of this club see the name.</p></div>
      <div class="row two">
        <div class="field"><label for="l-user">New username</label><input id="l-user" name="username" autocapitalize="none" value="${esc(free)}"></div>
        <div class="field"><label for="l-pass">Password</label><input id="l-pass" name="password" value="${makePassword()}"></div>
      </div>
      ${runsHTML(club)}
      ${admins.length ? `<p class="hint">Admins who run the same parts share the 10 photos a week.</p>` : ""}
      <div id="l-result"></div>`,
  });
  // A suggested login fills in the username and ticks what it runs.
  const setRuns = wireRuns(form);
  const pickLogin = (i) => {
    const [user, runs] = missing[i]; form.username.value = user; setRuns(runs);
    form.querySelectorAll("[data-pick]").forEach((b) => b.classList.toggle("on", b.dataset.pick === String(i)));
  };
  form.addEventListener("click", (e) => { const b = e.target.closest("[data-pick]"); if (b) pickLogin(Number(b.dataset.pick)); });
  if (missing.length) pickLogin(Math.max(0, missing.findIndex(([u]) => u === start)));

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const username = form.username.value.trim().toLowerCase();
    const password = form.password.value, person = form.person.value.trim();
    if (!person) return form.showError("Write who this login is for, so the admins can be told apart.");
    if (!USERNAME_RE.test(username)) return form.showError("Username: 3–32 characters, letters, numbers, dot, dash or underscore.");
    if (password.length < 6) return form.showError("Password must be at least 6 characters.");
    form.showError("");
    await busy(e.submitter, async () => {
      try {
        const manages = [...form.querySelectorAll('input[name="manages"]:checked')].map((x) => x.value);
        const label = manages.length ? manages.map(featureLabel).join(" & ") : club.name;
        const made = await manageAccounts({ action: "create", kind: "club_admin", club_id: club.id, username, password, manages,
          full_name: manages.length ? `${label} admin` : `${club.name} admin` });
        // The login exists now, so a problem with the name must not hide its password.
        const named = await sb.from("profiles").update({ person }).eq("id", made?.user?.id ?? "").then((r) => !r.error, () => false);
        if (!named) toast("The login is made, but the name was not saved. Add it in People → Club admins.", "error");
        $("#l-result", form).innerHTML = credentialsHTML(username, password);
        e.submitter.classList.add("hidden");
        if (named) toast(`${person} is an admin of ${club.name} now`);
        await loadPeople();
        renderClubs();
      } catch (err) {
        form.showError(err.message);
      }
    });
  });
}

// ------------------------------------------------------------------
// People: add, import, reset, turn off, delete
// ------------------------------------------------------------------
function addStudentDialog() {
  const form = openDialog({
    title: "Add a student",
    submitLabel: "Create account",
    body: `
      <div class="field"><label for="s-name">Full name</label><input id="s-name" name="full_name" maxlength="100" required></div>
      <div class="row two" style="margin-top:.85rem">
        <div class="field"><label for="s-grade">Grade / section</label><input id="s-grade" name="grade" maxlength="20" placeholder="e.g. 10A"></div>
        <div class="field"><label for="s-user">Username</label><input id="s-user" name="username" autocapitalize="none" placeholder="e.g. abel.t"></div>
      </div>
      <div class="field"><label for="s-pass">Password</label><input id="s-pass" name="password" value="${makePassword()}"></div>
      <div id="s-result"></div>`,
  });
  form.full_name.addEventListener("input", () => {
    if (form.username.dataset.touched) return;
    const parts = form.full_name.value.toLowerCase().normalize("NFKD").replace(/[^a-z\s]/g, "").trim().split(/\s+/);
    form.username.value = parts[0] ? (parts[0] + (parts[1] ? "." + parts[1][0] : "")).slice(0, 32) : "";
  });
  form.username.addEventListener("input", () => { form.username.dataset.touched = "1"; });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const values = {
      full_name: form.full_name.value.trim(),
      grade: form.grade.value.trim(),
      username: form.username.value.trim().toLowerCase(),
      password: form.password.value,
    };
    if (!values.full_name) return form.showError("Enter the student's name.");
    if (!USERNAME_RE.test(values.username)) return form.showError("Username: 3–32 characters, letters, numbers, dot, dash or underscore.");
    if (values.password.length < 6) return form.showError("Password must be at least 6 characters.");
    form.showError("");
    await busy(e.submitter, async () => {
      try {
        await manageAccounts({ action: "create", kind: "student", ...values });
        $("#s-result", form).innerHTML = credentialsHTML(values.username, values.password);
        e.submitter.classList.add("hidden");
        toast("Student account created");
        await loadPeople();
        renderStats();
      } catch (err) {
        form.showError(err.message);
      }
    });
  });
}

// Small CSV reader that understands quoted values.
function parseCSV(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === "," || ch === ";" || ch === "\t") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((v) => v.trim())) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((v) => v.trim())) rows.push(row);
  return rows;
}

function importDialog() {
  const form = openDialog({
    title: "Import students",
    submitLabel: "Create accounts",
    body: `
      <p class="muted small">Paste a list or choose a CSV file. First row must be the headings:<br>
        <code>full_name, grade, username, password</code><br>Leave password empty to make one up.</p>
      <div class="field"><input type="file" name="file" accept=".csv,text/csv"></div>
      <div class="field"><textarea name="csv" placeholder="full_name,grade,username,password&#10;Abel Tesfay,10A,abel.t,&#10;Sara Haile,11B,sara.h," style="font-family:ui-monospace,monospace;font-size:.85rem"></textarea></div>
      <p class="hint" id="i-preview"></p>
      <div id="i-result"></div>`,
  });

  let rows = [];
  const preview = () => {
    const table = parseCSV(form.csv.value);
    const head = (table.shift() ?? []).map((h) => h.trim().toLowerCase());
    const idx = (k) => head.indexOf(k);
    if (idx("username") < 0) { rows = []; $("#i-preview", form).textContent = table.length ? "The first row needs a “username” heading." : ""; return; }
    rows = table.map((r) => ({
      full_name: (r[idx("full_name")] ?? "").trim(),
      grade: (r[idx("grade")] ?? "").trim(),
      username: (r[idx("username")] ?? "").trim().toLowerCase(),
      password: (r[idx("password")] ?? "").trim() || makePassword(),
    })).filter((r) => r.username);
    const bad = rows.filter((r) => !USERNAME_RE.test(r.username)).length;
    $("#i-preview", form).textContent = `${rows.length} students found${bad ? `, ${bad} with a username that isn't allowed` : ""}.`;
  };
  form.csv.addEventListener("input", preview);
  form.file.addEventListener("change", async () => {
    const file = form.file.files[0];
    if (file) { form.csv.value = await file.text(); preview(); }
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!rows.length) return form.showError("Add at least one student.");
    if (rows.length > 500) return form.showError("Import at most 500 students at a time.");
    form.showError("");
    await busy(e.submitter, async () => {
      try {
        const { results } = await manageAccounts({ action: "bulk_create", rows });
        const ok = results.filter((r) => r.ok).length;
        const byName = new Map(rows.map((r) => [r.username, r]));
        // Logins file to print and hand out.
        const csv = ["full_name,grade,username,password,result",
          ...results.map((r) => {
            const s = byName.get(r.username) ?? {};
            return [s.full_name, s.grade, r.username, r.ok ? s.password : "", r.ok ? "created" : `FAILED: ${r.error}`]
              .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",");
          })].join("\n");
        const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
        $("#i-result", form).innerHTML = `
          <p><b>${ok} created</b>, ${results.length - ok} failed.</p>
          <a class="btn small primary" href="${url}" download="student-logins.csv">${icon("upload", 15)} Download logins (CSV)</a>
          <p class="hint">Keep this file private. It has every password.</p>
          <div class="result-list">${results.filter((r) => !r.ok).map((r) =>
            `<span class="bad">${esc(r.username)}: ${esc(r.error)}</span>`).join("")}</div>`;
        e.submitter.classList.add("hidden");
        await loadPeople();
        renderStats();
      } catch (err) {
        form.showError(err.message);
      }
    });
  });
}

function turnLogin(btn, person, off) {
  return busy(btn, async () => {
    try {
      await manageAccounts({ action: "set_disabled", user_id: person.id, disabled: off });
      toast(`${displayName(person)} is turned ${off ? "off" : "back on"}`);
      await loadPeople();
      renderClubs();
    } catch (err) { toast(err.message, "error"); }
  });
}

function managesDialog(person, runs = person.manages ?? []) {
  const club = clubs.find((c) => c.id === person.club_id), parts = runsHTML(club, runs);
  const form = openDialog({
    title: "Change this admin",
    submitLabel: "Save",
    body: `<p class="muted small"><b>${esc(person.username)}</b>, ${esc(club?.name ?? "club")}</p>
      <div class="field" style="margin-bottom:.85rem"><label for="m-person">Who uses it?</label><input id="m-person" name="person" maxlength="80" autocomplete="off" value="${esc(person.person ?? "")}" placeholder="Hana Abraha, Grade 11B"></div>
      ${parts || `<p class="muted">This club has no features switched on yet. Turn them on with the pencil button in Clubs.</p>`}`,
  });
  wireRuns(form);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const manages = [...form.querySelectorAll('input[name="manages"]:checked')].map((x) => x.value);
    await busy(e.submitter, async () => {
      try {
        const name = form.person.value.trim();
        if (name !== (person.person ?? "")) { const { error } = await sb.from("profiles").update({ person: name }).eq("id", person.id); if (error) throw error; }
        if ([...manages].sort().join() !== [...(person.manages ?? [])].sort().join()) await manageAccounts({ action: "set_manages", user_id: person.id, manages });
        form.close();
        toast("Saved");
        await loadPeople();
        renderClubs();
      } catch (err) { form.showError(err.message); }
    });
  });
}

function resetPasswordDialog(userId, username) {
  const form = openDialog({
    title: "Reset password",
    submitLabel: "Set new password",
    body: `<p class="muted small">For <b>${esc(username)}</b>. They'll use the new password next time they log in.</p>
      <div class="field"><label for="r-pass">New password</label><input id="r-pass" name="password" value="${makePassword()}"></div>
      <div id="r-result"></div>`,
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const password = form.password.value;
    if (password.length < 6) return form.showError("Password must be at least 6 characters.");
    await busy(e.submitter, async () => {
      try {
        await manageAccounts({ action: "reset_password", user_id: userId, password });
        $("#r-result", form).innerHTML = credentialsHTML(username, password);
        e.submitter.classList.add("hidden");
        toast("Password changed");
      } catch (err) { form.showError(err.message); }
    });
  });
}

// ------------------------------------------------------------------
// Events
// ------------------------------------------------------------------
$("#add-club").addEventListener("click", () => clubDialog());

$("#clubs").addEventListener("click", (e) => {
  if (e.target.closest("[data-add-other]")) return clubDialog(null, true);
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;
  const club = clubs.find((c) => c.id === Number(btn.closest("[data-club]").dataset.club));
  if (btn.dataset.action === "edit") clubDialog(club);
  if (btn.dataset.action === "login") {
    const [user, runs, who] = missingLogins(club)[btn.dataset.suggest] ?? [];
    if (who?.is_disabled) turnLogin(btn, who, false); else if (who) managesDialog(who, runs); else clubLoginDialog(club, user);
  }
});

$("#people-tabs").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-kind]");
  if (!btn) return;
  peopleKind = btn.dataset.kind;
  renderPeople();
});
$("#people-search").addEventListener("input", renderPeople);
$("#add-student").addEventListener("click", addStudentDialog);
$("#import-students").addEventListener("click", importDialog);

$("#people-list").addEventListener("click", async (e) => {
  const lift = e.target.closest("[data-lift]");
  if (lift) {
    const { user, name } = lift.closest(".row-item").dataset, b = bans.get(user).find((x) => String(x.club_id) === lift.dataset.lift);
    if (!confirm(`Let ${name} back into ${b.club}?`)) return;
    return act(lift, async () => { await must(sb.rpc("student_unban", { cid: b.club_id, uid: user })); await loadPeople(); }, `${name} can use ${b.club} again`);
  }
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;
  const row = btn.closest(".row-item");
  const { user: userId, name, username } = row.dataset;
  const person = people.find((p) => p.id === userId);

  if (btn.dataset.action === "password") return resetPasswordDialog(userId, username);
  if (btn.dataset.action === "manages") return managesDialog(person);

  if (btn.dataset.action === "toggle") {
    const disable = !person.is_disabled;
    if (disable && !confirm(`Turn off ${name}'s account? They won't be able to log in until you turn it back on.`)) return;
    await turnLogin(btn, person, disable);
  }

  if (btn.dataset.action === "delete") {
    if (!confirm(`Delete ${name}'s account for good? Their club memberships go too. This can't be undone.`)) return;
    await busy(btn, async () => {
      try {
        await manageAccounts({ action: "delete", user_id: userId });
        toast(`${name}'s account was deleted`);
        await loadAll();
      } catch (err) { toast(err.message, "error"); }
    });
  }
});

$("#news-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const title = $("#news-title").value.trim();
  const body = $("#news-body").value.trim();
  if (!title || !body) return toast("Add a title and some text.", "error");
  await busy(e.submitter, async () => {
    const { error } = await sb.from("announcements").insert({ club_id: null, author_id: profile.id, title, body });
    if (error) return showError(error, "Could not post.");
    e.target.reset();
    toast("Posted to everyone");
    await loadNews();
  });
});

$("#news-list").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-delete-announcement]");
  if (!btn || !confirm("Delete this announcement?")) return;
  const { error } = await sb.from("announcements").delete().eq("id", btn.dataset.deleteAnnouncement);
  if (error) return showError(error);
  toast("Announcement deleted");
  await loadNews();
});
import("./reach.js").then((m) => m.reachAdmin($("#phones"))).catch(() => {});
