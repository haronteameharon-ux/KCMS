// Girls Club admin tools: Role models, Scholarships, Safety & support.
// Each panel only shows for a login that runs that feature. Role model
// photos and scholarship posters count toward the weekly photo limit;
// Safety & support has no photos at all.
import { sb, $, $$, esc, icon, toast, busy, showError, emptyHTML, openDialog, canRun, randomId, timeAgo } from "./core.js";
import { preparePhoto, upload, remove, publicUrl, formatBytes } from "./media.js";
import { refreshMeters } from "./club-admin-features.js";
import { RM_KINDS, RM_QUESTIONS, rmKind, deadlineChip, daysLeft, SUPPORT_TOPICS, topicLabel, STORY_KINDS, OPP_KINDS } from "./girls.js";

let club, profile;
let quota = { used: 0, weekly_limit: 10 };
const runs = (k) => canRun(profile, club, k);
const photosLeft = () => Math.max(0, quota.weekly_limit - quota.used);
const nl = (t) => esc(t).replace(/\n/g, "<br>");

export async function initGirlsAdmin(theClub, theProfile, mount) {
  club = theClub; profile = theProfile;
  const panels = [["rolemodels", "rolemodels-admin"], ["scholarships", "scholarships-admin"], ["opportunities", "opportunities-admin"], ["support", "support-admin"]].filter(([k]) => runs(k));
  if (!panels.length) return;
  mount.innerHTML = panels.map(([, id]) => `<section class="panel" id="${id}"><p class="loading">Loading…</p></section>`).join("");
  if (runs("rolemodels") || runs("scholarships") || runs("opportunities")) {
    const m = await refreshMeters();
    if (m?.quota) quota = m.quota;
  }
  const loaders = { rolemodels: loadRoleModels, scholarships: () => loadScholarships("scholarship"), opportunities: () => loadScholarships("opportunity"), support: loadSupport };
  await Promise.all(panels.map(([k]) => loaders[k]()));
  const target = location.hash && $(location.hash);
  if (target && mount.contains(target)) target.scrollIntoView();
}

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
  const folder = `club/${club.id}/${prefix}-${randomId()}`;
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
      : await sb.from(table).insert({ ...values, club_id: club.id });
    if (error) throw error;
    if (row && up) await remove([row.photo_path, row.photo_thumb_path]).catch(() => {});
    if (up) { const m = await refreshMeters(); if (m?.quota) quota = m.quota; }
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
  const scholarships = (sRes.data ?? []).filter((s) => ((s.kind ?? "scholarship") !== "scholarship") === opp);
  const saveCounts = new Map((cRes.data ?? []).map((c) => [c.scholarship_id, Number(c.saves)]));
  const el = $(opp ? "#opportunities-admin" : "#scholarships-admin");
  const open = scholarships.filter((s) => s.deadline === null || daysLeft(s.deadline) >= 0);
  const closed = scholarships.filter((s) => !open.includes(s));
  const row = (s) => `
    <div class="row-item">
      <span class="story-thumb"><img src="${esc(publicUrl(s.photo_thumb_path))}" alt="" loading="lazy"></span>
      <div class="who-col"><strong>${esc(s.title)}</strong>
        <span>${deadlineChip(s.deadline)} ${s.provider ? esc(s.provider) + " · " : ""}${saveCounts.get(s.id) ?? 0} saved</span></div>
      <div class="actions">
        <button class="icon-btn" data-edit-sch="${s.id}" title="Edit" aria-label="Edit ${esc(s.title)}">${icon("edit", 17)}</button>
        <button class="icon-btn danger" data-del-sch="${s.id}" title="Delete" aria-label="Delete ${esc(s.title)}">${icon("trash", 17)}</button>
      </div>
    </div>`;
  el.innerHTML = `
    <div class="panel-head"><h2>${opp ? "Classes & competitions" : "Scholarships"}</h2>
      <div class="tools"><button class="btn small primary" data-new-sch>${icon("plus", 15)} ${opp ? "New post" : "New scholarship"}</button></div></div>
    <p class="muted small">${opp ? "Online classes, olympiads and contests: the poster, the details and the link. Students who save one get reminders 7 days and 1 day before the deadline." : "Post the poster and the details. Check every scholarship is real before posting: a real one never asks students to pay to apply. Students who save one get reminders 7 days and 1 day before the deadline."}</p>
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

function scholarshipDialog(s = null, mode = "scholarship") {
  const opp = mode === "opportunity";
  if (!s && photosLeft() < 1) return toast("This needs a poster, and you've used this week's photos. They reset on Monday.", "error");
  const v = s ?? { title: "", provider: "", benefit: "", who_for: "", grades: "", deadline: "", how_to_apply: "", documents: "", link: "", contact: "" };
  const form = openDialog({
    title: opp ? (s ? "Edit" : "New class or competition") : s ? "Edit scholarship" : "New scholarship",
    submitLabel: s ? "Save" : opp ? "Post" : "Post scholarship",
    body: `
      <div class="field photo-pick"></div>
      ${opp ? `<div class="field" style="margin-top:.95rem"><label for="sc-kind">Kind</label><select id="sc-kind" name="kind">${OPP_KINDS.map(([k, l]) => `<option value="${k}" ${s?.kind === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>` : ""}
      <div class="field" style="margin-top:.95rem"><label for="sc-title">Name</label>
        <input id="sc-title" name="title" maxlength="120" value="${esc(v.title)}" placeholder="${opp ? "National AI Olympiad" : "Girls in Science Award"}" required></div>
      <div class="row two" style="margin-top:.95rem">
        <div class="field"><label for="sc-provider">From (optional)</label><input id="sc-provider" name="provider" maxlength="120" value="${esc(v.provider)}" placeholder="Mekelle University"></div>
        <div class="field"><label for="sc-benefit">${opp ? "What you get (optional)" : "What she gets (optional)"}</label><input id="sc-benefit" name="benefit" maxlength="150" value="${esc(v.benefit)}" placeholder="${opp ? "Certificate, and a place on the national team" : "Full tuition and a laptop"}"></div>
      </div>
      <div class="row two" style="margin-top:.95rem">
        <div class="field"><label for="sc-grades">Grades (optional)</label><input id="sc-grades" name="grades" maxlength="40" value="${esc(v.grades)}" placeholder="Grade 11 and 12"></div>
        <div class="field"><label for="sc-deadline">Last day to apply</label><input id="sc-deadline" name="deadline" type="date" value="${esc(v.deadline ?? "")}">
          <small class="hint" style="margin:.2rem 0 0">Leave empty if there's no deadline.</small></div>
      </div>
      <div class="field" style="margin-top:.95rem"><label for="sc-who">Who can apply (optional)</label>
        <textarea id="sc-who" name="who_for" maxlength="400" style="min-height:70px" placeholder="${opp ? "Grade 9 to 12 students who know some Python" : "Girls with a grade 10 average of 80% or more who want to study science"}">${esc(v.who_for)}</textarea></div>
      <div class="field" style="margin-top:.95rem"><label for="sc-docs">Documents needed, one per line (optional)</label>
        <textarea id="sc-docs" name="documents" maxlength="1000" style="min-height:80px" placeholder="Grade 10 report card&#10;Letter from the school director&#10;Passport photo">${esc(v.documents)}</textarea></div>
      <div class="field" style="margin-top:.95rem"><label for="sc-how">How to apply (optional)</label>
        <textarea id="sc-how" name="how_to_apply" maxlength="2000" style="min-height:80px" placeholder="Fill in the form online, or bring the documents to the club room">${esc(v.how_to_apply)}</textarea></div>
      <div class="field" style="margin-top:.95rem"><label for="sc-contact">Questions to (optional)</label>
        <input id="sc-contact" name="contact" maxlength="150" value="${esc(v.contact)}" placeholder="${opp ? "Mr. Dawit, ICT lab" : "Ms. Tirhas, Girls Club room"}"></div>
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
    if (!s && !photo.prepared) return form.showError("Add the poster.");
    if (values.title.length < 2) return form.showError("Give it a name.");
    if (values.link && !/^https?:\/\/\S+$/i.test(values.link)) return form.showError("The link must start with https://");
    if (!s && values.deadline && daysLeft(values.deadline) < 0) return form.showError("That deadline has already passed.");
    await busy(e.submitter, async () => {
      try { await saveWithPhoto({ table: "scholarships", row: s, values, photo, prefix: "scholarship" }); }
      catch (err) { return form.showError("Could not save. " + friendly(err)); }
      form.close();
      toast(s ? "Saved" : "Posted. Members get a notification.");
      loadScholarships(mode);
    });
  });
}

// =====================================================================
// Safety & support (text only)
// =====================================================================
let inbox = [], supPosts = [], contacts = [];
async function loadSupport() {
  const [iRes, pRes, cRes] = await Promise.all([
    sb.rpc("support_inbox", { cid: club.id }),
    sb.from("support_posts").select("*").eq("club_id", club.id).order("pinned", { ascending: false }).order("created_at", { ascending: false }),
    sb.from("support_contacts").select("*").eq("club_id", club.id).order("position").order("id"),
  ]);
  if (iRes.error) return showError(iRes.error, "Could not load the inbox.");
  inbox = iRes.data ?? []; supPosts = pRes.data ?? []; contacts = cRes.data ?? [];
  const waiting = inbox.filter((s) => !s.shared_at && !s.private_reply);
  const kindLabel = (k) => STORY_KINDS.find((x) => x.key === k)?.short ?? k;
  const el = $("#support-admin");
  el.innerHTML = `
    <div class="panel-head"><h2>Safety & support</h2><span class="chip">${waiting.length} waiting</span></div>
    <div class="ask-safety" role="note">${icon("shield", 18)}<p>Messages are anonymous: you never see who wrote them. Before sharing a story, take out names, classes, places and anything else that could show who it is or who it's about.
      If a message sounds like a girl is being hurt or is in danger, reply privately today, ask her to come and see you or another trusted adult, and tell the school director as your school's rules say.</p></div>
    <h3 style="margin:1.1rem 0 .5rem">Inbox</h3>
    <div class="list">${inbox.length ? inbox.map((s) => `
      <div class="row-item sup-admin-row ${s.kind === "talk" && !s.private_reply ? "needs-reply" : ""}">
        <span class="avatar admin">${icon(s.kind === "talk" ? "chat" : "heart", 16)}</span>
        <div class="who-col"><strong>${esc(s.body.length > 110 ? s.body.slice(0, 110) + "…" : s.body)}</strong>
          <span>${esc(kindLabel(s.kind))} · ${timeAgo(s.created_at)}${s.shared_at ? " · shared" : ""}${s.private_reply ? " · replied" : ""}${!s.shared_at && !s.private_reply ? " · waiting" : ""}</span></div>
        <div class="actions">
          <button class="btn small ${!s.shared_at && !s.private_reply ? "primary" : ""}" data-review="${s.id}">${s.shared_at || s.private_reply ? "Open" : s.kind === "talk" ? "Reply" : "Review"}</button>
          <button class="icon-btn danger" data-del-story="${s.id}" title="Delete" aria-label="Delete message">${icon("trash", 17)}</button>
        </div>
      </div>`).join("") : emptyHTML("No messages yet. Messages nobody acts on are cleared after 60 days.")}</div>

    <div class="panel-head" style="margin-top:1.4rem"><h3 style="margin:0">Good to know</h3>
      <div class="tools"><button class="btn small" data-new-post>${icon("plus", 15)} New info</button></div></div>
    <p class="muted small">Short, clear information: rights at school, periods and health, staying safe on the way home, stress and sleep. Text only.</p>
    <div class="list">${supPosts.length ? supPosts.map((p) => `
      <div class="row-item">
        <span class="sup-topic t-${p.topic}">${esc(topicLabel(p.topic))}</span>
        <div class="who-col"><strong>${p.pinned ? "★ " : ""}${esc(p.title)}</strong><span>${timeAgo(p.created_at)}</span></div>
        <div class="actions">
          <button class="icon-btn" data-edit-post="${p.id}" title="Edit" aria-label="Edit ${esc(p.title)}">${icon("edit", 17)}</button>
          <button class="icon-btn danger" data-del-post="${p.id}" title="Delete" aria-label="Delete ${esc(p.title)}">${icon("trash", 17)}</button>
        </div>
      </div>`).join("") : emptyHTML("Nothing yet. A good first one: who girls can talk to at school, and when.")}</div>

    <div class="panel-head" style="margin-top:1.4rem"><h3 style="margin:0">Who to talk to</h3>
      <div class="tools"><button class="btn small" data-new-contact>${icon("plus", 15)} Add contact</button></div></div>
    <p class="muted small">Everyone at school sees this list, members or not. Put real names in (with their permission) and check the phone numbers still work each term.</p>
    <div class="list">${contacts.length ? contacts.map((c) => `
      <div class="row-item">
        <span class="avatar admin" style="${c.urgent ? "background:var(--danger);color:#fff" : ""}">${icon(c.urgent ? "phone" : "shield", 16)}</span>
        <div class="who-col"><strong>${esc(c.name)}</strong><span>${esc([c.detail, c.note].filter(Boolean).join(" · "))}</span></div>
        <div class="actions">
          <button class="icon-btn" data-edit-contact="${c.id}" title="Edit" aria-label="Edit ${esc(c.name)}">${icon("edit", 17)}</button>
          <button class="icon-btn danger" data-del-contact="${c.id}" title="Delete" aria-label="Delete ${esc(c.name)}">${icon("trash", 17)}</button>
        </div>
      </div>`).join("") : emptyHTML("No contacts. Add at least one trusted adult at school.")}</div>`;

  el.onclick = async (e) => {
    const r = e.target.closest("[data-review]");
    if (r) return reviewDialog(inbox.find((s) => s.id === Number(r.dataset.review)));
    const ds = e.target.closest("[data-del-story]");
    if (ds) {
      if (!confirm("Delete this message? If it was shared, it disappears from Stories too.")) return;
      const { error } = await sb.rpc("support_delete", { sid: Number(ds.dataset.delStory) });
      if (error) return showError(error);
      return loadSupport();
    }
    if (e.target.closest("[data-new-post]")) return postDialog();
    const ep = e.target.closest("[data-edit-post]");
    if (ep) return postDialog(supPosts.find((p) => p.id === Number(ep.dataset.editPost)));
    const dp = e.target.closest("[data-del-post]");
    if (dp) {
      if (!confirm("Delete this information?")) return;
      const { error } = await sb.from("support_posts").delete().eq("id", Number(dp.dataset.delPost));
      if (error) return showError(error);
      return loadSupport();
    }
    if (e.target.closest("[data-new-contact]")) return contactDialog();
    const ec = e.target.closest("[data-edit-contact]");
    if (ec) return contactDialog(contacts.find((c) => c.id === Number(ec.dataset.editContact)));
    const dc = e.target.closest("[data-del-contact]");
    if (dc) {
      if (!confirm("Remove this contact?")) return;
      const { error } = await sb.from("support_contacts").delete().eq("id", Number(dc.dataset.delContact));
      if (error) return showError(error);
      return loadSupport();
    }
  };
}

function reviewDialog(s) {
  const isTalk = s.kind === "talk";
  const kind = STORY_KINDS.find((x) => x.key === s.kind);
  const form = openDialog({
    title: isTalk ? "Private message" : "Review story",
    submitLabel: "Save",
    body: `
      <p class="muted small" style="margin-top:0">${esc(kind?.label ?? "")} · sent ${timeAgo(s.created_at)}. You can't see who wrote it.</p>
      <blockquote class="review-original">${nl(s.body)}</blockquote>
      ${isTalk ? `<p class="hint">Private messages are never shared. Reply below: only the writer sees it.</p>` : `
      <label class="check" style="margin-top:.9rem"><input type="checkbox" name="share" ${s.shared_at ? "checked" : ""}> Share in Stories from girls</label>
      <div class="field share-field" style="margin-top:.6rem" ${s.shared_at ? "" : "hidden"}><label for="rv-shared">As it will be shared</label>
        <textarea id="rv-shared" name="shared" maxlength="2000" style="min-height:110px">${esc(s.shared_body ?? s.body)}</textarea>
        <small class="hint">Take out names, classes, places and details that could show who it is. Keep her words otherwise.</small></div>`}
      <div class="field" style="margin-top:.95rem"><label for="rv-reply">Private reply (optional)</label>
        <textarea id="rv-reply" name="reply" maxlength="1500" style="min-height:90px" placeholder="${isTalk ? "Thank you for telling me. Can you come to the library at lunch on Tuesday? You can bring a friend." : "Thank you for sharing. If you'd like to talk, I'm in the Girls Club room on Fridays."}">${esc(s.private_reply ?? "")}</textarea>
        <small class="hint">The writer gets a notification that says only "The Girls Club replied to you".</small></div>`,
  });
  const share = form.share;
  share?.addEventListener("change", () => { $(".share-field", form).hidden = !share.checked; });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const shareIt = !!share?.checked, shared = form.shared?.value.trim() ?? "", reply = form.reply.value.trim();
    if (shareIt && shared.length < 10) return form.showError("Write the story as it should be shared.");
    await busy(e.submitter, async () => {
      const { error } = await sb.rpc("support_review", { sid: s.id, p_shared_body: shareIt ? shared : null, p_share: shareIt, p_private_reply: reply || null });
      if (error) return form.showError("Could not save. Please try again.");
      form.close();
      toast(reply && reply !== (s.private_reply ?? "") ? "Reply sent" : shareIt && !s.shared_at ? "Shared with members" : "Saved");
      loadSupport();
    });
  });
}

function postDialog(p = null) {
  const v = p ?? { topic: "rights", title: "", body: "", pinned: false };
  const form = openDialog({
    title: p ? "Edit information" : "New information",
    submitLabel: p ? "Save" : "Post",
    body: `
      <div class="field"><label>Topic</label>
        <div class="tabs-pill sup-topic-pick" role="radiogroup">${SUPPORT_TOPICS.map((t) => `<label class="pill-radio"><input type="radio" name="topic" value="${t.key}" ${t.key === v.topic ? "checked" : ""}><span>${t.label}</span></label>`).join("")}</div></div>
      <div class="field" style="margin-top:.95rem"><label for="sp-title">Title</label>
        <input id="sp-title" name="title" maxlength="100" value="${esc(v.title)}" placeholder="Your right to learn without harassment" required></div>
      <div class="field" style="margin-top:.95rem"><label for="sp-body">Text</label>
        <textarea id="sp-body" name="body" maxlength="3000" style="min-height:160px" placeholder="Short sentences. Say what to do and who can help.">${esc(v.body)}</textarea></div>
      <label class="check" style="margin-top:.9rem"><input type="checkbox" name="pinned" ${v.pinned ? "checked" : ""}> Pin to the top (shown open)</label>`,
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const values = { topic: form.topic.value, title: form.title.value.trim(), body: form.body.value.trim(), pinned: form.pinned.checked };
    if (values.title.length < 3) return form.showError("Give it a title.");
    if (values.body.length < 10) return form.showError("Write a little more.");
    await busy(e.submitter, async () => {
      const { error } = p ? await sb.from("support_posts").update(values).eq("id", p.id) : await sb.from("support_posts").insert({ ...values, club_id: club.id });
      if (error) return form.showError("Could not save. Please try again.");
      form.close();
      toast(p ? "Saved" : "Posted. Members get a notification.");
      loadSupport();
    });
  });
}

function contactDialog(c = null) {
  const v = c ?? { name: "", detail: "", note: "", urgent: false, position: (contacts.at(-1)?.position ?? 0) + 1 };
  const form = openDialog({
    title: c ? "Edit contact" : "Add contact",
    body: `
      <div class="field"><label for="ct-name">Who</label><input id="ct-name" name="name" maxlength="80" value="${esc(v.name)}" placeholder="Ms. Tirhas, biology teacher" required></div>
      <div class="row two" style="margin-top:.95rem">
        <div class="field"><label for="ct-detail">Phone number or where to find her</label><input id="ct-detail" name="detail" maxlength="80" value="${esc(v.detail)}" placeholder="Room 12, or 0914 000 000"></div>
        <div class="field"><label for="ct-pos">Order in the list</label><input id="ct-pos" name="position" type="number" min="0" max="99" value="${v.position}"></div>
      </div>
      <div class="field" style="margin-top:.95rem"><label for="ct-note">Note (optional)</label><input id="ct-note" name="note" maxlength="150" value="${esc(v.note)}" placeholder="Fridays after lunch. You can bring a friend."></div>
      <label class="check" style="margin-top:.9rem"><input type="checkbox" name="urgent" ${v.urgent ? "checked" : ""}> For emergencies (shown in the red "In danger right now?" box)</label>`,
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const values = { name: form.name.value.trim(), detail: form.detail.value.trim(), note: form.note.value.trim(), urgent: form.urgent.checked, position: Number(form.position.value) || 0 };
    if (values.name.length < 2) return form.showError("Say who it is.");
    await busy(e.submitter, async () => {
      const { error } = c ? await sb.from("support_contacts").update(values).eq("id", c.id) : await sb.from("support_contacts").insert({ ...values, club_id: club.id });
      if (error) return form.showError("Could not save. Please try again.");
      form.close();
      toast("Saved");
      loadSupport();
    });
  });
}
