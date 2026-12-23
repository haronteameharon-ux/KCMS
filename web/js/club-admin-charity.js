// Club admin tools for Donations and "Guess the place".
import {
  sb, $, $$, esc, icon, toast, busy, showError, emptyHTML, openDialog, canRun, randomId, formatDate,
} from "./core.js";
import { preparePhoto, upload, remove, publicUrl, formatBytes } from "./media.js";
import { needState, twoToneBarHTML } from "./charity.js";
import { timeLeft } from "./showcase.js";
import { refreshMeters } from "./club-admin-features.js";

const UNIT_SUGGESTIONS = ["birr", "books", "exercise books", "pens", "uniforms", "bars of soap", "kg of food", "blankets"];

let club, profile, mount;
let needs = [], orgs = [], totals = new Map(), pendingCount = new Map();
let quizzes = [], answers = new Map(), quizInfo = new Map();
let quota = { used: 0, weekly_limit: 10 };

const runs = (key) => canRun(profile, club, key);
const photosLeft = () => Math.max(0, quota.weekly_limit - quota.used);

export async function initCharityAdmin(theClub, theProfile, mountEl) {
  club = theClub; profile = theProfile; mount = mountEl;
  const parts = [];
  if (runs("donations")) parts.push(`
    <section class="panel" id="donations-admin">
      <div class="panel-head">
        <h2>Donations</h2>
        <div class="tools">
          <button class="btn small primary" data-new-need="drive">${icon("gift", 15)} New drive</button>
          <button class="btn small" data-new-need="item">${icon("plus", 15)} Board item</button>
          <button class="btn small" data-new-org>${icon("pin", 15)} Organization</button>
        </div>
      </div>
      <p class="muted small">Students promise; you confirm when it's handed in. Only you see donors' names.</p>
      <div id="adm-drives" class="list"></div>
      <h3 class="sub-head">Item board</h3>
      <div id="adm-items" class="list"></div>
      <h3 class="sub-head">Organizations</h3>
      <div id="adm-orgs" class="list"></div>
    </section>`);
  if (runs("quiz")) parts.push(`
    <section class="panel" id="quiz-admin">
      <div class="panel-head">
        <h2>Guess the place</h2>
        <div class="tools"><button class="btn small primary" data-new-quiz>${icon("help", 15)} New quiz</button></div>
      </div>
      <p class="muted small">Post a photo of a place and 4 choices. Students get one guess; the answer and your story appear when it closes.</p>
      <div id="adm-quizzes" class="list"></div>
    </section>`);
  if (!parts.length) return;
  mount.innerHTML = parts.join("");
  mount.addEventListener("click", onClick);
  await loadAll();
}

async function loadAll() {
  const [nRes, oRes, tRes, pRes, qRes, aRes] = await Promise.all([
    runs("donations") ? sb.from("charity_needs").select("*").eq("club_id", club.id).order("created_at", { ascending: false }) : Promise.resolve({ data: [] }),
    runs("donations") ? sb.from("organizations").select("*").eq("club_id", club.id).order("name") : Promise.resolve({ data: [] }),
    runs("donations") ? sb.rpc("need_totals", { cid: club.id }) : Promise.resolve({ data: [] }),
    runs("donations") ? sb.from("pledges").select("need_id, status") : Promise.resolve({ data: [] }),
    runs("quiz") ? sb.from("quizzes").select("*").eq("club_id", club.id).order("created_at", { ascending: false }) : Promise.resolve({ data: [] }),
    runs("quiz") ? sb.from("quiz_answers").select("*") : Promise.resolve({ data: [] }),
  ]);
  needs = nRes.data ?? [];
  orgs = oRes.data ?? [];
  totals = new Map((tRes.data ?? []).map((r) => [r.need_id, r]));
  pendingCount = new Map();
  (pRes.data ?? []).filter((p) => p.status === "pledged").forEach((p) => pendingCount.set(p.need_id, (pendingCount.get(p.need_id) ?? 0) + 1));
  quizzes = qRes.data ?? [];
  answers = new Map((aRes.data ?? []).map((a) => [a.quiz_id, a]));
  const info = await Promise.all(quizzes.map(async (q) => {
    const [st, cnt] = await Promise.all([sb.rpc("quiz_stats", { qid: q.id }), sb.rpc("quiz_guess_count", { qid: q.id })]);
    return [q.id, { stats: new Map((st.data ?? []).map((r) => [r.choice, Number(r.guesses)])), guesses: Number(cnt.data ?? 0) }];
  }));
  quizInfo = new Map(info);
  const m = await refreshMeters();
  if (m?.quota) quota = m.quota;
  draw();
}

// ------------------------------------------------------------------
// Drawing
// ------------------------------------------------------------------
function draw() {
  if ($("#adm-drives")) {
    const row = (n) => {
      const s = needState(n, totals.get(n.id));
      const waiting = pendingCount.get(n.id) ?? 0;
      return `
        <div class="row-item" data-need-row="${n.id}">
          ${n.cover_thumb_path ? `<span class="story-thumb"><img src="${esc(publicUrl(n.cover_thumb_path))}" alt=""></span>` : `<span class="avatar admin">${icon(n.kind === "drive" ? "gift" : "list", 16)}</span>`}
          <div class="who-col">
            <strong>${esc(n.title)}</strong>
            <span>${s.received.toLocaleString()} of ${n.goal.toLocaleString()} ${esc(n.unit)} received${s.pledged ? `, ${s.pledged.toLocaleString()} promised` : ""}</span>
            ${twoToneBarHTML(s)}
          </div>
          <div class="actions">
            ${s.reached ? `<span class="chip ok">Goal reached</span>` : n.closed ? `<span class="chip">Closed</span>` : ""}
            <button class="btn small ${waiting ? "primary" : ""}" data-pledges="${n.id}">${icon("list", 14)} Promises${waiting ? ` (${waiting})` : ""}</button>
            <button class="icon-btn" data-edit-need="${n.id}" title="Edit" aria-label="Edit">${icon("edit", 17)}</button>
            <button class="icon-btn" data-toggle-need="${n.id}" title="${n.closed ? "Reopen" : "Close"}" aria-label="${n.closed ? "Reopen" : "Close"}">${icon(n.closed ? "check" : "ban", 17)}</button>
            <button class="icon-btn danger" data-delete-need="${n.id}" title="Delete" aria-label="Delete">${icon("trash", 17)}</button>
          </div>
        </div>`;
    };
    const drives = needs.filter((n) => n.kind === "drive"), items = needs.filter((n) => n.kind === "item");
    $("#adm-drives").innerHTML = drives.length ? drives.map(row).join("") : emptyHTML("No drives yet.");
    $("#adm-items").innerHTML = items.length ? items.map(row).join("") : emptyHTML("Nothing on the item board.");
    $("#adm-orgs").innerHTML = orgs.length ? orgs.map((o) => `
      <div class="row-item">
        ${o.photo_thumb_path ? `<span class="story-thumb"><img src="${esc(publicUrl(o.photo_thumb_path))}" alt=""></span>` : `<span class="avatar admin">${icon("pin", 16)}</span>`}
        <div class="who-col"><strong>${esc(o.name)}</strong><span>${esc(o.location || "No location")}</span></div>
        <div class="actions">
          <button class="icon-btn" data-edit-org="${o.id}" title="Edit" aria-label="Edit">${icon("edit", 17)}</button>
          <button class="icon-btn danger" data-delete-org="${o.id}" title="Delete" aria-label="Delete">${icon("trash", 17)}</button>
        </div>
      </div>`).join("") : emptyHTML("Add the organizations your club helps.");
  }
  if ($("#adm-quizzes")) {
    $("#adm-quizzes").innerHTML = quizzes.length ? quizzes.map((q) => {
      const open = new Date(q.closes_at) > Date.now();
      const a = answers.get(q.id);
      const inf = quizInfo.get(q.id) ?? { stats: new Map(), guesses: 0 };
      return `
        <div class="row-item quiz-row">
          <span class="story-thumb"><img src="${esc(publicUrl(q.photo_thumb_path))}" alt=""></span>
          <div class="who-col">
            <strong>${esc(q.question)}</strong>
            <span>Answer: ${a ? esc(q.options[a.correct]) : "?"}, ${inf.guesses} ${inf.guesses === 1 ? "guess" : "guesses"}, ${open ? timeLeft(q.closes_at).toLowerCase() : `closed ${formatDate(q.closes_at)}`}</span>
            <div class="mini-stats">${q.options.map((o, i) => {
              const pct = inf.guesses ? Math.round(((inf.stats.get(i) ?? 0) / inf.guesses) * 100) : 0;
              return `<span class="${a?.correct === i ? "right" : ""}"><i style="--w:${pct}%"></i>${esc(o)} ${pct}%</span>`; }).join("")}</div>
          </div>
          <div class="actions">
            ${open ? `<button class="btn small" data-end-quiz="${q.id}">${icon("clock", 14)} Close now</button>` : `<span class="chip">Closed</span>`}
            <button class="icon-btn danger" data-delete-quiz="${q.id}" title="Delete" aria-label="Delete">${icon("trash", 17)}</button>
          </div>
        </div>`;
    }).join("") : emptyHTML("No quizzes yet.");
  }
}

// ------------------------------------------------------------------
// Photo helper (one photo, counts toward the weekly limit)
// ------------------------------------------------------------------
function photoPicker(form, { current = null, required = false, label = "Photo" } = {}) {
  const state = { prepared: null, remove: false };
  const box = $(".photo-pick", form);
  box.innerHTML = `
    <label>${label}${required ? "" : " (optional)"}</label>
    <div class="cover-pick">
      <div class="preview" data-preview>${current ? `<img src="${esc(publicUrl(current))}" alt="">` : ""}</div>
      <div>
        <label class="drop" style="padding:.8rem"><input type="file" accept="image/*" data-file>
          <span><b>${current ? "Change photo" : "Choose photo"}</b><small>1 of your ${quota.weekly_limit} weekly photos (${photosLeft()} left)</small></span></label>
        ${current && !required ? `<button type="button" class="btn-text" data-remove-photo style="margin-top:.4rem">Remove photo</button>` : ""}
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
      state.remove = false;
      $("[data-preview]", box).innerHTML = `<img src="${URL.createObjectURL(state.prepared.thumb.blob)}" alt="">`;
      $("[data-photo-status]", box).textContent = `${formatBytes(state.prepared.originalBytes)} shrunk to ${formatBytes(state.prepared.full.blob.size + state.prepared.thumb.blob.size)}`;
    } catch (err) { $("[data-photo-status]", box).textContent = ""; toast(err.message, "error"); }
  });
  $("[data-remove-photo]", box)?.addEventListener("click", () => {
    state.prepared = null; state.remove = true;
    $("[data-preview]", box).innerHTML = "";
    toast("The photo will be removed when you save");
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
  if (/fetch|network/i.test(m)) return "Check your internet connection.";
  return "Please try again.";
}

// ------------------------------------------------------------------
// Drives and board items
// ------------------------------------------------------------------
function needDialog(kind, need = null) {
  const isDrive = kind === "drive";
  const n = need ?? { title: "", unit: isDrive ? "birr" : "", goal: isDrive ? 1000 : 50, description: "", org_id: null, deadline: "" };
  const form = openDialog({
    title: `${need ? "Edit" : "New"} ${isDrive ? "donation drive" : "board item"}`,
    submitLabel: need ? "Save" : isDrive ? "Start drive" : "Add to board",
    body: `
      <div class="field"><label for="d-title">${isDrive ? "Drive name" : "What's needed"}</label>
        <input id="d-title" name="title" maxlength="120" value="${esc(n.title)}" placeholder="${isDrive ? "Exercise books for Hope Orphanage" : "Pens"}" required></div>
      <div class="row two" style="margin-top:.95rem">
        <div class="field"><label for="d-goal">Goal</label><input id="d-goal" name="goal" type="number" min="1" max="10000000" value="${n.goal}" required></div>
        <div class="field"><label for="d-unit">Counted in</label>
          <input id="d-unit" name="unit" maxlength="30" list="unit-list" value="${esc(n.unit)}" placeholder="books">
          <datalist id="unit-list">${UNIT_SUGGESTIONS.map((u) => `<option value="${u}">`).join("")}</datalist></div>
      </div>
      ${isDrive ? `<div class="field" style="margin-top:.95rem"><label for="d-desc">Why it matters</label>
        <textarea id="d-desc" name="description" maxlength="2000" style="min-height:90px" placeholder="Who it helps and how">${esc(n.description)}</textarea></div>` : ""}
      <div class="row two" style="margin-top:.95rem">
        <div class="field"><label for="d-org">For organization</label>
          <select id="d-org" name="org_id"><option value="">None</option>${orgs.map((o) => `<option value="${o.id}" ${o.id === n.org_id ? "selected" : ""}>${esc(o.name)}</option>`).join("")}</select></div>
        <div class="field"><label for="d-deadline">Last day (optional)</label><input id="d-deadline" name="deadline" type="date" value="${esc(n.deadline ?? "")}"></div>
      </div>
      ${isDrive ? `<div class="field photo-pick" style="margin-top:.95rem"></div>` : ""}`,
  });
  const photo = isDrive ? photoPicker(form, { current: need?.cover_thumb_path, label: "Cover photo" }) : null;

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const values = {
      title: form.title.value.trim(),
      goal: Math.round(Number(form.goal.value)),
      unit: form.unit.value.trim() || "items",
      description: form.description?.value.trim() ?? "",
      org_id: form.org_id.value ? Number(form.org_id.value) : null,
      deadline: form.deadline.value || null,
    };
    if (values.title.length < 2) return form.showError("Give it a name.");
    if (!(values.goal >= 1)) return form.showError("Set a goal of at least 1.");
    await busy(e.submitter, async () => {
      let up = null;
      try {
        if (photo?.prepared) {
          up = await uploadPrepared(photo.prepared, "drive");
          Object.assign(values, { cover_path: up.full, cover_thumb_path: up.thumb, cover_width: up.width, cover_height: up.height, bytes: up.bytes });
        } else if (photo?.remove) {
          Object.assign(values, { cover_path: null, cover_thumb_path: null, cover_width: null, cover_height: null, bytes: 0 });
        }
        const { error } = need
          ? await sb.from("charity_needs").update(values).eq("id", need.id)
          : await sb.from("charity_needs").insert({ ...values, kind, club_id: club.id, author_id: profile.id });
        if (error) throw error;
        if (need?.cover_path && (photo?.prepared || photo?.remove)) await remove([need.cover_path, need.cover_thumb_path]).catch(() => {});
      } catch (err) {
        if (up) await remove([up.full, up.thumb]).catch(() => {});
        return form.showError("Could not save. " + friendly(err));
      }
      form.close();
      toast(need ? "Saved" : isDrive ? "Drive started" : "Added to the board");
      await loadAll();
    });
  });
}

async function pledgesDialog(needId) {
  const n = needs.find((x) => x.id === needId);
  const { data, error } = await sb.from("pledges")
    .select("*, profile:profiles(full_name, username, grade)").eq("need_id", needId).order("created_at");
  if (error) return showError(error, "Could not load promises.");
  let list = data ?? [];
  const form = openDialog({ title: `Promises: ${n.title}`, submitLabel: "Done", body: `<div id="pl-list" class="list"></div>` });
  form.querySelector(".btn.ghost")?.remove();
  const drawList = () => {
    const s = needState(n, totals.get(n.id));
    $("#pl-list", form).innerHTML = `
      <p class="muted small" style="margin-top:0">${s.received.toLocaleString()} of ${n.goal.toLocaleString()} ${esc(n.unit)} received, ${s.pledged.toLocaleString()} still promised. Names are only shown to you.</p>
      ${list.length ? list.map((p) => `
        <div class="row-item" data-pledge="${p.id}">
          <div class="who-col">
            <strong>${esc(p.profile?.full_name || p.profile?.username || "Student")}${p.profile?.grade ? `, grade ${esc(p.profile.grade)}` : ""}</strong>
            <span>${p.amount.toLocaleString()} ${esc(n.unit)} promised ${formatDate(p.created_at)}${p.status === "received" ? `, ${p.received_amount.toLocaleString()} received` : ""}${p.note ? `. “${esc(p.note)}”` : ""}</span>
          </div>
          <div class="actions">
            ${p.status === "received"
              ? `<span class="chip ok">${icon("check", 13)} Received</span><button type="button" class="btn-text" data-undo="${p.id}" style="margin:0 .3rem">Undo</button>`
              : `<button type="button" class="btn small primary" data-receive="${p.id}">${icon("check", 14)} Mark received</button>`}
            <button type="button" class="icon-btn danger" data-remove-pledge="${p.id}" aria-label="Remove">${icon("trash", 16)}</button>
          </div>
        </div>`).join("") : emptyHTML("No promises yet.")}`;
  };
  drawList();
  form.addEventListener("click", async (e) => {
    const rec = e.target.closest("[data-receive]"), undo = e.target.closest("[data-undo]"), rm = e.target.closest("[data-remove-pledge]");
    if (!rec && !undo && !rm) return;
    const id = Number((rec ?? undo ?? rm).dataset.receive ?? (rec ?? undo ?? rm).dataset.undo ?? (rec ?? undo ?? rm).dataset.removePledge);
    const p = list.find((x) => x.id === id);
    let q;
    if (rec) {
      const got = prompt(`How many ${n.unit} did ${p.profile?.full_name || "they"} hand in?`, String(p.amount));
      if (got === null) return;
      const amt = Math.max(0, Math.round(Number(got)));
      if (Number.isNaN(amt)) return;
      q = sb.from("pledges").update({ status: "received", received_amount: amt }).eq("id", id);
    } else if (undo) {
      q = sb.from("pledges").update({ status: "pledged", received_amount: null }).eq("id", id);
    } else {
      if (!confirm("Remove this promise?")) return;
      q = sb.from("pledges").delete().eq("id", id);
    }
    const { error: err } = await q;
    if (err) return showError(err);
    const [fresh, t] = await Promise.all([
      sb.from("pledges").select("*, profile:profiles(full_name, username, grade)").eq("need_id", needId).order("created_at"),
      sb.rpc("need_totals", { cid: club.id }),
    ]);
    list = fresh.data ?? [];
    totals = new Map((t.data ?? []).map((r) => [r.need_id, r]));
    drawList();
  });
  form.addEventListener("submit", async (e) => { e.preventDefault(); form.close(); await loadAll(); });
}

// ------------------------------------------------------------------
// Organizations
// ------------------------------------------------------------------
function orgDialog(org = null) {
  const o = org ?? { name: "", location: "", contact: "", story: "" };
  const form = openDialog({
    title: org ? "Edit organization" : "New organization",
    submitLabel: org ? "Save" : "Add organization",
    body: `
      <div class="field"><label for="o-name">Name</label><input id="o-name" name="name" maxlength="100" value="${esc(o.name)}" placeholder="Hope Children's Home" required></div>
      <div class="row two" style="margin-top:.95rem">
        <div class="field"><label for="o-loc">Where</label><input id="o-loc" name="location" maxlength="100" value="${esc(o.location)}" placeholder="Mekelle, Hawelti"></div>
        <div class="field"><label for="o-contact">Contact</label><input id="o-contact" name="contact" maxlength="120" value="${esc(o.contact)}" placeholder="Phone or person"></div>
      </div>
      <div class="field" style="margin-top:.95rem"><label for="o-story">Their story</label>
        <textarea id="o-story" name="story" maxlength="3000" placeholder="Who they are and what they need">${esc(o.story)}</textarea></div>
      <div class="field photo-pick"></div>`,
  });
  const photo = photoPicker(form, { current: org?.photo_thumb_path });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const values = { name: form.name.value.trim(), location: form.location.value.trim(), contact: form.contact.value.trim(), story: form.story.value.trim() };
    if (values.name.length < 2) return form.showError("Enter the organization's name.");
    await busy(e.submitter, async () => {
      let up = null;
      try {
        if (photo.prepared) {
          up = await uploadPrepared(photo.prepared, "org");
          Object.assign(values, { photo_path: up.full, photo_thumb_path: up.thumb, photo_width: up.width, photo_height: up.height, bytes: up.bytes });
        } else if (photo.remove) {
          Object.assign(values, { photo_path: null, photo_thumb_path: null, photo_width: null, photo_height: null, bytes: 0 });
        }
        const { error } = org
          ? await sb.from("organizations").update(values).eq("id", org.id)
          : await sb.from("organizations").insert({ ...values, club_id: club.id, author_id: profile.id });
        if (error) throw error;
        if (org?.photo_path && (photo.prepared || photo.remove)) await remove([org.photo_path, org.photo_thumb_path]).catch(() => {});
      } catch (err) {
        if (up) await remove([up.full, up.thumb]).catch(() => {});
        return form.showError("Could not save. " + friendly(err));
      }
      form.close();
      toast(org ? "Saved" : "Organization added");
      await loadAll();
    });
  });
}

// ------------------------------------------------------------------
// Guess the place
// ------------------------------------------------------------------
function toLocalInput(d) {
  const pad = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function quizDialog() {
  if (photosLeft() < 1) return toast("A quiz needs a photo, and you've used this week's photos. They reset on Monday.", "error");
  const form = openDialog({
    title: "New Guess the place",
    submitLabel: "Publish quiz",
    body: `
      <div class="field photo-pick"></div>
      <div class="field"><label for="q-question">Question</label><input id="q-question" name="question" maxlength="200" value="Where is this place?"></div>
      <div class="field"><label>Choices (tick the right one)</label>
        <div class="quiz-choices">${[0, 1, 2, 3].map((i) => `
          <label class="choice-row"><input type="radio" name="correct" value="${i}" ${i === 0 ? "checked" : ""} aria-label="Choice ${i + 1} is correct">
            <input name="opt${i}" maxlength="80" placeholder="${["Axum", "Debre Damo", "Gheralta", "Yeha"][i]}" required></label>`).join("")}</div></div>
      <div class="field"><label for="q-reveal">About this place (shown with the answer)</label>
        <textarea id="q-reveal" name="reveal" maxlength="2000" style="min-height:90px" placeholder="A few lines of history about the place"></textarea></div>
      <div class="field"><label for="q-close">Answer revealed</label>
        <div class="tabs-pill quick-close" style="margin-bottom:.55rem;flex-wrap:wrap">
          ${[["1 day", 1], ["3 days", 3], ["1 week", 7]].map(([l, d]) => `<button type="button" data-days="${d}" class="${d === 3 ? "active" : ""}">${l}</button>`).join("")}
        </div>
        <input id="q-close" name="closes" type="datetime-local" value="${toLocalInput(new Date(Date.now() + 3 * 864e5))}"></div>`,
  });
  const photo = photoPicker(form, { required: true, label: "Photo of the place" });
  $(".quick-close", form).addEventListener("click", (e) => {
    const b = e.target.closest("[data-days]"); if (!b) return;
    $$(".quick-close button", form).forEach((x) => x.classList.toggle("active", x === b));
    form.closes.value = toLocalInput(new Date(Date.now() + Number(b.dataset.days) * 864e5));
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const options = [0, 1, 2, 3].map((i) => form[`opt${i}`].value.trim());
    const closes = new Date(form.closes.value);
    if (!photo.prepared) return form.showError("Choose a photo of the place.");
    if (options.some((o) => !o)) return form.showError("Fill in all 4 choices.");
    if (new Set(options.map((o) => o.toLowerCase())).size < 4) return form.showError("The 4 choices must be different.");
    if (!(closes > new Date(Date.now() + 5 * 6e4))) return form.showError("Pick a time at least a few minutes from now.");
    await busy(e.submitter, async () => {
      let up = null, quizId = null;
      try {
        up = await uploadPrepared(photo.prepared, "quiz");
        const { data, error } = await sb.from("quizzes").insert({
          club_id: club.id, author_id: profile.id, question: form.question.value.trim() || "Where is this place?",
          options, photo_path: up.full, photo_thumb_path: up.thumb, photo_width: up.width, photo_height: up.height,
          bytes: up.bytes, closes_at: closes.toISOString(),
        }).select("id").single();
        if (error) throw error;
        quizId = data.id;
        const { error: aErr } = await sb.from("quiz_answers").insert({ quiz_id: quizId, correct: Number(form.correct.value), reveal: form.reveal.value.trim() });
        if (aErr) throw aErr;
      } catch (err) {
        if (quizId) await sb.from("quizzes").delete().eq("id", quizId);
        if (up) await remove([up.full, up.thumb]).catch(() => {});
        return form.showError("Could not publish. " + friendly(err));
      }
      form.close();
      toast("Quiz published");
      await loadAll();
    });
  });
}

// ------------------------------------------------------------------
// Clicks
// ------------------------------------------------------------------
async function onClick(e) {
  const t = (sel) => e.target.closest(sel);
  if (t("[data-new-need]")) return needDialog(t("[data-new-need]").dataset.newNeed);
  if (t("[data-new-org]")) return orgDialog();
  if (t("[data-new-quiz]")) return quizDialog();
  if (t("[data-pledges]")) return pledgesDialog(Number(t("[data-pledges]").dataset.pledges));
  if (t("[data-edit-need]")) { const n = needs.find((x) => x.id === Number(t("[data-edit-need]").dataset.editNeed)); return needDialog(n.kind, n); }
  if (t("[data-edit-org]")) return orgDialog(orgs.find((x) => x.id === Number(t("[data-edit-org]").dataset.editOrg)));

  if (t("[data-toggle-need]")) {
    const n = needs.find((x) => x.id === Number(t("[data-toggle-need]").dataset.toggleNeed));
    const { error } = await sb.from("charity_needs").update({ closed: !n.closed }).eq("id", n.id);
    if (error) return showError(error);
    toast(n.closed ? "Reopened" : "Closed. Students can't promise any more.");
    return loadAll();
  }
  if (t("[data-delete-need]")) {
    const n = needs.find((x) => x.id === Number(t("[data-delete-need]").dataset.deleteNeed));
    if (!confirm(`Delete “${n.title}” and all its promises? This can't be undone.`)) return;
    if (n.cover_path) await remove([n.cover_path, n.cover_thumb_path]).catch(() => {});
    const { error } = await sb.from("charity_needs").delete().eq("id", n.id);
    if (error) return showError(error);
    toast("Deleted");
    return loadAll();
  }
  if (t("[data-delete-org]")) {
    const o = orgs.find((x) => x.id === Number(t("[data-delete-org]").dataset.deleteOrg));
    if (!confirm(`Delete “${o.name}”? Its drives stay, without the organization.`)) return;
    if (o.photo_path) await remove([o.photo_path, o.photo_thumb_path]).catch(() => {});
    const { error } = await sb.from("organizations").delete().eq("id", o.id);
    if (error) return showError(error);
    toast("Deleted");
    return loadAll();
  }
  if (t("[data-end-quiz]")) {
    if (!confirm("Close this quiz now and show the answer?")) return;
    const { error } = await sb.from("quizzes").update({ closes_at: new Date().toISOString() }).eq("id", t("[data-end-quiz]").dataset.endQuiz);
    if (error) return showError(error);
    toast("Closed. Students can see the answer now.");
    return loadAll();
  }
  if (t("[data-delete-quiz]")) {
    const q = quizzes.find((x) => x.id === Number(t("[data-delete-quiz]").dataset.deleteQuiz));
    if (!confirm("Delete this quiz and its guesses?")) return;
    await remove([q.photo_path, q.photo_thumb_path]).catch(() => {});
    const { error } = await sb.from("quizzes").delete().eq("id", q.id);
    if (error) return showError(error);
    toast("Quiz deleted");
    return loadAll();
  }
}
