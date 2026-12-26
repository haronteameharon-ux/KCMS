// Girls Club admin tools: Role models and Scholarships.
// Each panel only shows for a login that runs that feature. Role model
// photos and scholarship posters count toward the weekly photo limit.
import { sb, $, $$, esc, icon, toast, busy, showError, emptyHTML, openDialog, canRun, randomId, timeAgo } from "./core.js";
import { preparePhoto, upload, remove, publicUrl, formatBytes } from "./media.js";
import { refreshMeters } from "./club-admin-features.js";
import { RM_KINDS, RM_QUESTIONS, rmKind, deadlineChip, daysLeft, OPP_KINDS } from "./girls.js";

let club, profile;
let quota = { used: 0, weekly_limit: 10 };
const runs = (k) => canRun(profile, club, k);
const photosLeft = () => Math.max(0, quota.weekly_limit - quota.used);
const nl = (t) => esc(t).replace(/\n/g, "<br>");

export async function initGirlsAdmin(theClub, theProfile, mount) {
  club = theClub; profile = theProfile;
  const panels = [["rolemodels", "rolemodels-admin"], ["scholarships", "scholarships-admin"], ["opportunities", "opportunities-admin"]].filter(([k]) => runs(k));
  if (!panels.length) return;
  mount.innerHTML = panels.map(([, id]) => `<section class="panel" id="${id}"><p class="loading">Loading…</p></section>`).join("");
  if (runs("rolemodels") || runs("scholarships") || runs("opportunities")) {
    const m = await refreshMeters();
    if (m?.quota) quota = m.quota;
  }
  const loaders = { rolemodels: loadRoleModels, scholarships: () => loadScholarships("scholarship"), opportunities: () => loadScholarships("opportunity") };
  await Promise.all(panels.map(([k]) => loaders[k]()));
  const target = location.hash && $(location.hash);
  if (target && mount.contains(target)) target.scrollIntoView();
}

// Photos left this week. On the dashboard this also draws the meters again.
async function loadQuota() {
  if (document.getElementById("meters")) { const m = await refreshMeters(); if (m?.quota) quota = m.quota; return; }
  const { data } = await sb.rpc("my_image_quota");
  if (data?.[0]) quota = { used: Number(data[0].used), weekly_limit: Number(data[0].weekly_limit) };
}
// The Scholarships page uses the same form. The school admin has no club.
export async function initScholarshipPost(theClub, theProfile) { club = theClub; profile = theProfile; await loadQuota(); }

// ------------------------------------------------------------------
// One-photo picker (required) and upload
// ------------------------------------------------------------------
function photoPicker(form, { current = null, label = "Photo", hint = "" } = {}) {
  const state = { prepared: null };
  const box = $(".photo-pick", form);
  box.innerHTML = `
    <label>${label}</label>
    <div class="cover-pick">
      <div class="preview" data-preview>${current ? `<img src="${esc(publicUrl(current))}" alt="">` : ""}</div>
      <div>
        <label class="drop" style="padding:.8rem"><input type="file" accept="image/*" data-file>
          <span><b>${current ? "Change photo" : "Choose photo"}</b><small>1 of your ${quota.weekly_limit} weekly photos (${photosLeft()} left)</small></span></label>
        ${hint ? `<p class="hint" style="margin:.4rem 0 0">${hint}</p>` : ""}
      </div>
    </div>
    <p class="hint" data-photo-status></p>`;
  $("[data-file]", box).addEventListener("change", async (e) => {
    const file = e.target.files[0]; e.target.value = "";
    if (!file) return;
    if (photosLeft() < 1) return toast("You've used this week's photos. They reset on Monday.", "error");
    $("[data-photo-status]", box).textContent = "Preparing photo…";
    try {
      state.prepared = await preparePhoto(file);
      $("[data-preview]", box).innerHTML = `<img src="${URL.createObjectURL(state.prepared.thumb.blob)}" alt="">`;
      $("[data-photo-status]", box).textContent = `${formatBytes(state.prepared.originalBytes)} shrunk to ${formatBytes(state.prepared.full.blob.size + state.prepared.thumb.blob.size)}`;
      form.showError("");
    } catch (err) { $("[data-photo-status]", box).textContent = ""; toast(err.message, "error"); }
  });
  return state;
}

async function uploadPrepared(p, prefix) {
  const folder = `${club ? `club/${club.id}` : "school"}/${prefix}-${randomId()}`;
  const ext = p.full.type === "image/webp" ? "webp" : "jpg";
  const full = await upload(`${folder}/full.${ext}`, p.full.blob);
  try {
    const thumb = await upload(`${folder}/thumb.${ext}`, p.thumb.blob);
    return { full, thumb, width: p.full.width, height: p.full.height, bytes: p.full.blob.size + p.thumb.blob.size };
  } catch (err) { await remove([full]).catch(() => {}); throw err; }
}

function friendly(err) {
  const m = err?.message ?? "";
  if (/Storage full|Weekly photo limit/i.test(m)) return m.replace(/^.*?(Storage full|Weekly photo limit)/, "$1");
  if (/interview questions|Each question/i.test(m)) return m;
  if (/fetch|network/i.test(m)) return "Check your internet connection.";
  return "Please try again.";
}

// Save a row that carries one photo: upload a new photo if one was chosen,
// save, then delete the old files (or the new ones if saving failed).
async function saveWithPhoto({ table, row, values, photo, prefix }) {
  let up = null;
  try {
    if (photo.prepared) {
      up = await uploadPrepared(photo.prepared, prefix);
      Object.assign(values, { photo_path: up.full, photo_thumb_path: up.thumb, photo_width: up.width, photo_height: up.height, bytes: up.bytes });
    }
    const { error } = row
      ? await sb.from(table).update(values).eq("id", row.id)
      : await sb.from(table).insert({ club_id: club?.id ?? null, ...values });
    if (error) throw error;
    if (row && up) await remove([row.photo_path, row.photo_thumb_path]).catch(() => {});
    if (up) await loadQuota();
  } catch (err) {
    if (up) await remove([up.full, up.thumb]).catch(() => {});
    throw err;
  }
}

// =====================================================================
// Role models
// =====================================================================
let models = [], inspired = new Map(), suggestions = [];
async function loadRoleModels() {
  const [mRes, cRes, sRes] = await Promise.all([
    sb.from("role_models").select("*").eq("club_id", club.id).order("created_at", { ascending: false }),
    sb.rpc("role_model_counts", { cid: club.id }),
    sb.rpc("rm_suggestions", { cid: club.id }),
  ]);
  if (mRes.error) return showError(mRes.error, "Could not load role models.");
  models = mRes.data ?? [];
  inspired = new Map((cRes.data ?? []).map((c) => [c.model_id, Number(c.inspired)]));
  suggestions = sRes.data ?? [];
  const el = $("#rolemodels-admin");
  el.innerHTML = `
    <div class="panel-head"><h2>Role models</h2>
      <div class="tools"><button class="btn small primary" data-new-rm>${icon("plus", 15)} New interview</button></div></div>
    <p class="muted small">One photo and her answers. Mix teachers, older students, alumnae and women working in town: girls are inspired most by people whose path they can picture. Ask her before you post, and show her the text.</p>
    <div class="list">${models.length ? models.map((m) => `
      <div class="row-item">
        <span class="story-thumb"><img src="${esc(publicUrl(m.photo_thumb_path))}" alt="" loading="lazy"></span>
        <div class="who-col"><strong>${esc(m.name)}</strong>
          <span>${esc(rmKind(m.kind))} · ${esc(m.role)} · ${m.qa.length} question${m.qa.length === 1 ? "" : "s"} · ${inspired.get(m.id) ?? 0} inspired</span></div>
        <div class="actions">
          <button class="icon-btn" data-edit-rm="${m.id}" title="Edit" aria-label="Edit ${esc(m.name)}">${icon("edit", 17)}</button>
          <button class="icon-btn danger" data-del-rm="${m.id}" title="Delete" aria-label="Delete ${esc(m.name)}">${icon("trash", 17)}</button>
        </div>
      </div>`).join("") : emptyHTML("No interviews yet. Start with someone students already know, like a teacher.")}</div>
    ${suggestions.length ? `
    <h3 style="margin:1.3rem 0 .5rem">Suggested by students <span class="chip">${suggestions.length}</span></h3>
    <div class="list">${suggestions.map((s) => `
      <div class="row-item">
        <span class="avatar admin">${icon("star", 16)}</span>
        <div class="who-col"><strong>${esc(s.name)}</strong><span>${s.reason ? esc(s.reason) + " · " : ""}${timeAgo(s.created_at)}</span></div>
        <div class="actions"><button class="icon-btn" data-del-sug="${s.id}" title="Remove" aria-label="Remove suggestion">${icon("x", 17)}</button></div>
      </div>`).join("")}</div>` : ""}`;
  el.onclick = async (e) => {
    if (e.target.closest("[data-new-rm]")) return roleModelDialog();
    const ed = e.target.closest("[data-edit-rm]");
    if (ed) return roleModelDialog(models.find((m) => m.id === Number(ed.dataset.editRm)));
    const del = e.target.closest("[data-del-rm]");
    if (del) {
      const m = models.find((x) => x.id === Number(del.dataset.delRm));
      if (!confirm(`Delete the interview with ${m.name}?`)) return;
      const { error } = await sb.from("role_models").delete().eq("id", m.id);
      if (error) return showError(error);
      await remove([m.photo_path, m.photo_thumb_path]).catch(() => {});
      toast("Deleted");
      return loadRoleModels();
    }
    const ds = e.target.closest("[data-del-sug]");
    if (ds) {
      const { error } = await sb.rpc("rm_suggestion_delete", { sid: Number(ds.dataset.delSug) });
      if (error) return showError(error);
      return loadRoleModels();
    }
  };
}

function qaRow(q = "", a = "") {
  return `
    <div class="qa-row">
      <div class="field"><label class="sr-only">Question</label><input name="q" maxlength="200" value="${esc(q)}" placeholder="Question"></div>
      <div class="field"><label class="sr-only">Her answer</label><textarea name="a" maxlength="1500" placeholder="Her answer, in her words">${esc(a)}</textarea></div>
      <button type="button" class="icon-btn" data-qa-del title="Remove question" aria-label="Remove question">${icon("trash", 16)}</button>
    </div>`;
}

function roleModelDialog(m = null) {
  if (!m && photosLeft() < 1) return toast("An interview needs a photo, and you've used this week's photos. They reset on Monday.", "error");
  const v = m ?? { name: "", kind: "teacher", role: "", field: "", quote: "", qa: [{ q: RM_QUESTIONS[0], a: "" }, { q: RM_QUESTIONS[2], a: "" }, { q: RM_QUESTIONS[5], a: "" }] };
  const form = openDialog({
    title: m ? "Edit interview" : "New interview",
    submitLabel: m ? "Save" : "Post interview",
    body: `
      <div class="field photo-pick"></div>
      <div class="row two" style="margin-top:.95rem">
        <div class="field"><label for="rm-name">Her name</label><input id="rm-name" name="name" maxlength="80" value="${esc(v.name)}" placeholder="Ms. Tirhas Gebru" required></div>
        <div class="field"><label for="rm-kind">She is a</label>
          <select id="rm-kind" name="kind">${RM_KINDS.map((k) => `<option value="${k.key}" ${k.key === v.kind ? "selected" : ""}>${k.label}</option>`).join("")}</select></div>
      </div>
      <div class="row two" style="margin-top:.95rem">
        <div class="field"><label for="rm-role">What she does</label><input id="rm-role" name="role" maxlength="100" value="${esc(v.role)}" placeholder="Biology teacher at Kallamino" required></div>
        <div class="field"><label for="rm-field">Field (optional)</label><input id="rm-field" name="field" maxlength="40" value="${esc(v.field)}" placeholder="Medicine, engineering, law…"></div>
      </div>
      <div class="field" style="margin-top:.95rem"><label for="rm-quote">One line from her (optional)</label>
        <input id="rm-quote" name="quote" maxlength="200" value="${esc(v.quote)}" placeholder="Nobody in my village had finished grade 12. I wanted to be first."></div>
      <h3 style="margin:1.2rem 0 .3rem;font-size:1rem">The interview</h3>
      <p class="hint" style="margin:0 0 .6rem">1 to 8 questions. Tap a suggestion to add it.</p>
      <div class="qa-list">${v.qa.map((x) => qaRow(x.q, x.a)).join("")}</div>
      <div class="qa-suggest">${RM_QUESTIONS.map((q, i) => `<button type="button" class="chip-btn" data-add-q="${i}">+ ${esc(q)}</button>`).join("")}
        <button type="button" class="chip-btn" data-add-q="">+ My own question</button></div>`,
  });
  const photo = photoPicker(form, { current: m?.photo_thumb_path, label: "Her photo", hint: "A clear, friendly photo she's happy to share." });
  const list = $(".qa-list", form);
  form.addEventListener("click", (e) => {
    const add = e.target.closest("[data-add-q]");
    if (add) {
      if ($$(".qa-row", list).length >= 8) return form.showError("8 questions is the most.");
      list.insertAdjacentHTML("beforeend", qaRow(add.dataset.addQ === "" ? "" : RM_QUESTIONS[Number(add.dataset.addQ)]));
      $$(".qa-row", list).at(-1).querySelector(add.dataset.addQ === "" ? "input" : "textarea").focus();
    }
    const del = e.target.closest("[data-qa-del]");
    if (del) del.closest(".qa-row").remove();
  });
  form.addEventListener("input", () => form.showError(""));

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const qa = $$(".qa-row", list).map((r) => ({ q: r.querySelector("[name=q]").value.trim(), a: r.querySelector("[name=a]").value.trim() }))
      .filter((x) => x.q || x.a);
    const values = { name: form.name.value.trim(), kind: form.kind.value, role: form.role.value.trim(), field: form.field.value.trim(), quote: form.quote.value.trim(), qa };
    if (!m && !photo.prepared) return form.showError("Add her photo.");
    if (values.name.length < 2) return form.showError("Write her name.");
    if (values.role.length < 2) return form.showError("Say what she does.");
    if (!qa.length) return form.showError("Add at least one question with her answer.");
    if (qa.some((x) => x.q.length < 2 || !x.a)) return form.showError("Every question needs her answer (or remove the question).");
    await busy(e.submitter, async () => {
      try { await saveWithPhoto({ table: "role_models", row: m, values, photo, prefix: "rolemodel" }); }
      catch (err) { return form.showError("Could not save. " + friendly(err)); }
      form.close();
      toast(m ? "Saved" : "Interview posted. Members get a notification.");
      loadRoleModels();
    });
  });
}

// =====================================================================
// Scholarships
// =====================================================================
async function loadScholarships(mode) {
  const opp = mode === "opportunity";
  const [sRes, cRes] = await Promise.all([
    sb.from("scholarships").select("*").eq("club_id", club.id).order("deadline", { ascending: true, nullsFirst: false }),
    sb.rpc("scholarship_save_counts", { cid: club.id }),
  ]);
  if (sRes.error) return showError(sRes.error, "Could not load scholarships.");
  const scholarships = (sRes.data ?? []).filter((s) => s.place !== "page" && ((s.kind ?? "scholarship") !== "scholarship") === opp);
  const saveCounts = new Map((cRes.data ?? []).map((c) => [c.scholarship_id, Number(c.saves)]));
  const el = $(opp ? "#opportunities-admin" : "#scholarships-admin");
  const open = scholarships.filter((s) => s.deadline === null || daysLeft(s.deadline) >= 0);
  const closed = scholarships.filter((s) => !open.includes(s));
  const row = (s) => `
    <div class="row-item">
      <span class="story-thumb"><img src="${esc(publicUrl(s.photo_thumb_path))}" alt="" loading="lazy"></span>
      <div class="who-col"><strong>${esc(s.title)}</strong>
        <span>${deadlineChip(s.deadline)} ${s.provider ? esc(s.provider) + " · " : ""}${saveCounts.get(s.id) ?? 0} saved${s.place === "both" ? " · Also on the Scholarships page" : ""}</span></div>
      <div class="actions">
        <button class="icon-btn" data-edit-sch="${s.id}" title="Edit" aria-label="Edit ${esc(s.title)}">${icon("edit", 17)}</button>
        <button class="icon-btn danger" data-del-sch="${s.id}" title="Delete" aria-label="Delete ${esc(s.title)}">${icon("trash", 17)}</button>
      </div>
    </div>`;
  el.innerHTML = `
    <div class="panel-head"><h2>${opp ? "Classes & competitions" : "Scholarships"}</h2>
      <div class="tools"><button class="btn small primary" data-new-sch>${icon("plus", 15)} ${opp ? "New post" : "New scholarship"}</button></div></div>
    <p class="muted small">${opp ? "Online classes, olympiads and contests: the poster, the details and the link. Students who save one get reminders 7 days and 1 day before the deadline." : "Post the poster and the details. Check every scholarship is real before posting: a real one never asks students to pay to apply. Students who save one get reminders 7 days and 1 day before the deadline. For each one you choose if it also shows on the school's Scholarships page."}</p>
    <div class="list">${open.length ? open.map(row).join("") : emptyHTML("Nothing open. Members get a notification when you post one.")}</div>
    ${closed.length ? `<details style="margin-top:1rem"><summary class="muted" style="cursor:pointer;font-weight:650">Closed (${closed.length})</summary>
      <p class="hint">Delete closed ones to free storage.</p><div class="list">${closed.map(row).join("")}</div></details>` : ""}`;
  el.onclick = async (e) => {
    if (e.target.closest("[data-new-sch]")) return scholarshipDialog(null, mode);
    const ed = e.target.closest("[data-edit-sch]");
    if (ed) return scholarshipDialog(scholarships.find((s) => s.id === Number(ed.dataset.editSch)), mode);
    const del = e.target.closest("[data-del-sch]");
    if (del) {
      const s = scholarships.find((x) => x.id === Number(del.dataset.delSch));
      if (!confirm(`Delete "${s.title}"? Students who saved it will lose it.`)) return;
      const { error } = await sb.from("scholarships").delete().eq("id", s.id);
      if (error) return showError(error);
      await remove([s.photo_path, s.photo_thumb_path]).catch(() => {});
      toast("Deleted");
      loadScholarships(mode);
    }
  };
}

// page = { clubs, done } when it is opened from the Scholarships page.
export function scholarshipDialog(s = null, mode = "scholarship", page = null) {
  const opp = mode === "opportunity", school = !club, own = !school && canRun(profile, club, "scholarships");
  const girls = !page;                                    // the club's own page speaks to girls
  const place = s?.place ?? (page ? "page" : "club"), who = s?.audience ?? "all";
  const pick = (id, name, label, options, value, hint = "") => `<div class="field" style="margin-top:.95rem"><label for="${id}">${label}</label><select id="${id}" name="${name}">${options.map(([k, l]) => `<option value="${k}" ${String(k) === String(value) ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>${hint ? `<p class="hint">${hint}</p>` : ""}</div>`;
  const labelHTML = opp ? "" : `
      ${school ? pick("sc-club", "club_id", "Which club is it for?", [["", "Whole school"], ...page.clubs.map((c) => [c.id, c.name])], s?.club_id ?? "") : page ? `<p class="sch-for">${icon("users", 16)} <span>For <b>${esc(club.name)}</b>. Students see this name on the post.</span></p>` : ""}
      ${own ? pick("sc-place", "place", "Where does it show?", [["club", `${club.name} page only`], ["both", "Both pages"], ["page", "Scholarships page only"]], place) : ""}
      <div data-who>${pick("sc-aud", "audience", "Who can see it?", [["all", "Everyone"], ["members", "Only members of the club"]], who)}</div>`;
  if (!s && photosLeft() < 1) return toast("This needs a poster, and you've used this week's photos. They reset on Monday.", "error");
  const v = s ?? { title: "", provider: "", benefit: "", who_for: "", grades: "", deadline: "", how_to_apply: "", documents: "", link: "", contact: "" };
  const form = openDialog({
    title: opp ? (s ? "Edit" : "New class or competition") : s ? "Edit scholarship" : "New scholarship",
    submitLabel: s ? "Save" : opp ? "Post" : "Post scholarship",
    body: `
      ${page ? labelHTML : ""}
      <div class="field photo-pick" ${page ? 'style="margin-top:.95rem"' : ""}></div>
      ${page ? "" : labelHTML}
      ${opp ? `<div class="field" style="margin-top:.95rem"><label for="sc-kind">Kind</label><select id="sc-kind" name="kind">${OPP_KINDS.map(([k, l]) => `<option value="${k}" ${s?.kind === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>` : ""}
      <div class="field" style="margin-top:.95rem"><label for="sc-title">Name</label>
        <input id="sc-title" name="title" maxlength="120" value="${esc(v.title)}" placeholder="${opp ? "National AI Olympiad" : girls ? "Girls in Science Award" : "Mastercard Foundation Scholars"}" required></div>
      <div class="row two" style="margin-top:.95rem">
        <div class="field"><label for="sc-provider">From (optional)</label><input id="sc-provider" name="provider" maxlength="120" value="${esc(v.provider)}" placeholder="Mekelle University"></div>
        <div class="field"><label for="sc-benefit">${opp || !girls ? "What you get (optional)" : "What she gets (optional)"}</label><input id="sc-benefit" name="benefit" maxlength="150" value="${esc(v.benefit)}" placeholder="${opp ? "Certificate, and a place on the national team" : "Full tuition and a laptop"}"></div>
      </div>
      <div class="row two" style="margin-top:.95rem">
        <div class="field"><label for="sc-grades">Grades (optional)</label><input id="sc-grades" name="grades" maxlength="40" value="${esc(v.grades)}" placeholder="Grade 11 and 12"></div>
        <div class="field"><label for="sc-deadline">Last day to apply</label><input id="sc-deadline" name="deadline" type="date" value="${esc(v.deadline ?? "")}">
          <small class="hint" style="margin:.2rem 0 0">Leave empty if there's no deadline.</small></div>
      </div>
      <div class="field" style="margin-top:.95rem"><label for="sc-who">Who can apply (optional)</label>
        <textarea id="sc-who" name="who_for" maxlength="400" style="min-height:70px" placeholder="${opp ? "Grade 9 to 12 students who know some Python" : girls ? "Girls with a grade 10 average of 80% or more who want to study science" : "Grade 12 students with an average of 85% or more"}">${esc(v.who_for)}</textarea></div>
      <div class="field" style="margin-top:.95rem"><label for="sc-docs">Documents needed, one per line (optional)</label>
        <textarea id="sc-docs" name="documents" maxlength="1000" style="min-height:80px" placeholder="Grade 10 report card&#10;Letter from the school director&#10;Passport photo">${esc(v.documents)}</textarea></div>
      <div class="field" style="margin-top:.95rem"><label for="sc-how">How to apply (optional)</label>
        <textarea id="sc-how" name="how_to_apply" maxlength="2000" style="min-height:80px" placeholder="Fill in the form online, or bring the documents to the club room">${esc(v.how_to_apply)}</textarea></div>
      <div class="field" style="margin-top:.95rem"><label for="sc-contact">Questions to (optional)</label>
        <input id="sc-contact" name="contact" maxlength="150" value="${esc(v.contact)}" placeholder="${opp ? "Mr. Dawit, ICT lab" : girls ? "Ms. Tirhas, Girls Club room" : "Mr. Dawit, library"}"></div>
      <section class="sch-link-box">
        <h3>${icon("link", 16)} Link</h3>
        <div class="field"><label for="sc-link" class="sr-only">Link</label>
          <input id="sc-link" name="link" type="url" inputmode="url" maxlength="500" value="${esc(v.link)}" placeholder="https://"></div>
        <p class="hint">Paste the address of the application page, starting with https://. Students get an <b>Apply</b> button that opens it.
          Leave it empty if they apply on paper.</p>
        <p class="hint sch-link-check" hidden></p>
      </section>`,
  });
  const photo = photoPicker(form, { current: s?.photo_thumb_path, label: "Poster", hint: "A photo of the poster or flyer." });
  form.addEventListener("input", () => form.showError(""));
  // "Only members" needs a club, and a post that is not only on the club's own page.
  const syncWho = () => { const box = $("[data-who]", form); if (box) box.hidden = (school && !form.club_id.value) || form.place?.value === "club"; };
  form.addEventListener("change", syncWho); syncWho();
  // Show where the Apply button will go, so a typo is easy to spot.
  const linkCheck = $(".sch-link-check", form);
  const showLink = () => {
    const val = form.link.value.trim();
    let host = "";
    try { if (/^https?:\/\/\S+$/i.test(val)) host = new URL(val).hostname; } catch {}
    linkCheck.hidden = !val;
    linkCheck.innerHTML = host ? `Apply will open <b>${esc(host)}</b>. <a href="${esc(val)}" target="_blank" rel="noopener noreferrer">Test the link</a>` : "The link must start with https://";
  };
  form.link.addEventListener("input", showLink);
  showLink();
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const values = {};
    for (const k of ["title", "provider", "benefit", "who_for", "grades", "how_to_apply", "documents", "link", "contact"]) values[k] = form[k].value.trim();
    values.deadline = form.deadline.value || null;
    if (opp) values.kind = form.kind.value;
    else {
      values.place = form.place?.value ?? place;
      values.audience = $("[data-who]", form).hidden ? "all" : form.audience.value;
      if (school) values.club_id = form.club_id.value ? Number(form.club_id.value) : null;
    }
    if (!s && !photo.prepared) return form.showError("Add the poster.");
    if (values.title.length < 2) return form.showError("Give it a name.");
    if (values.link && !/^https?:\/\/\S+$/i.test(values.link)) return form.showError("The link must start with https://");
    if (!s && values.deadline && daysLeft(values.deadline) < 0) return form.showError("That deadline has already passed.");
    await busy(e.submitter, async () => {
      try { await saveWithPhoto({ table: "scholarships", row: s, values, photo, prefix: "scholarship" }); }
      catch (err) { return form.showError("Could not save. " + friendly(err)); }
      form.close();
      toast(s ? "Saved" : page || values.place === "both" ? (values.audience === "all" ? "Posted. Every student gets a notification." : "Posted. The members get a notification.") : "Posted. Members get a notification.");
      page ? page.done() : loadScholarships(mode);
    });
  });
}

