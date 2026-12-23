// Health & Campus Club admin tools: Fix-it board, Clean areas,
// Campaigns, Ask inbox, Tip of the week. Each panel only shows for a
// login that runs that feature.
import { sb, $, $$, esc, icon, toast, busy, showError, emptyHTML, openDialog, canRun, randomId, timeAgo } from "./core.js";
import { preparePhoto, upload, remove, publicUrl, formatBytes } from "./media.js";
import { PLACE_NAMES } from "./campus-places.js";
import { TEXT_BACKGROUNDS, TEXT_FONTS, textCardHTML } from "./showcase.js";
import { refreshMeters } from "./club-admin-features.js";
import { stepsHTML, fixPhotosHTML, openPhoto, mondayISO, weekLabel, rankClasses, todayISO, campaignKind, ASK_SAFETY } from "./health.js";

let club, profile, mount;
const runs = (k) => canRun(profile, club, k);

export async function initHealthAdmin(theClub, theProfile, mountEl) {
  club = theClub; profile = theProfile; mount = mountEl;
  const panels = [
    ["fixit", "fixit-admin"], ["clean", "clean-admin"], ["campaigns", "campaigns-admin"], ["ask", "ask-admin"], ["tips", "tips-admin"],
  ].filter(([k]) => runs(k));
  if (!panels.length) return;
  mount.innerHTML = panels.map(([, id]) => `<section class="panel" id="${id}"><p class="loading">Loading…</p></section>`).join("");
  const loaders = { fixit: loadFixit, clean: loadClean, campaigns: loadCampaigns, ask: loadAsk, tips: loadTips };
  await Promise.all(panels.map(([k]) => loaders[k]()));
  const target = location.hash && $(location.hash);
  if (target && mount.contains(target)) target.scrollIntoView();
}

const placeSelect = (name, value = "") => {
  const known = PLACE_NAMES.includes(value);
  return `
    <select name="${name}" required>
      <option value="">Choose a place</option>
      ${PLACE_NAMES.map((n) => `<option ${n === value ? "selected" : ""}>${esc(n)}</option>`).join("")}
      <option value="__other" ${value && !known ? "selected" : ""}>Somewhere else…</option>
    </select>
    <input name="${name}_other" maxlength="80" placeholder="Name the place" value="${value && !known ? esc(value) : ""}" style="margin-top:.5rem" ${value && !known ? "" : "hidden"}>`;
};
const readPlace = (form, name) => (form[name].value === "__other" ? form[`${name}_other`].value.trim() : form[name].value);
const wirePlace = (form, name) => form[name].addEventListener("change", () => { form[`${name}_other`].hidden = form[name].value !== "__other"; });

// =====================================================================
// Fix-it board
// =====================================================================
let reports = [];
async function loadFixit() {
  // Remove photos of reports fixed more than 30 days ago, then the reports.
  const { data: old } = await sb.rpc("fixit_expired", { cid: club.id });
  if (old?.length) {
    const paths = old.flatMap((r) => r.paths ?? []);
    if (paths.length) await remove(paths).catch(() => {});
    await sb.from("fixit_reports").delete().in("id", old.map((r) => r.report_id));
  }
  const { data, error } = await sb.rpc("list_fixit", { cid: club.id });
  if (error) return showError(error, "Could not load the Fix-it board.");
  reports = (data ?? []).sort((a, b) => (a.status === "fixed") - (b.status === "fixed") || b.me_too - a.me_too || new Date(b.created_at) - new Date(a.created_at));
  const el = $("#fixit-admin");
  const open = reports.filter((r) => r.status !== "fixed").length;
  el.innerHTML = `
    <div class="panel-head"><h2>Fix-it board</h2><span class="chip">${open} open</span></div>
    <p class="muted small">Move each report along as you work on it. Students who reported it (and said Me too) get a notification. Before and after photos count toward your weekly photos.</p>
    <div class="list">${reports.length ? reports.map((r) => `
      <div class="row-item fix-admin-row ${r.status}" data-fix="${r.id}">
        <div class="who-col">
          <strong>${icon("pin", 14)} ${esc(r.place)}${r.me_too ? ` <span class="chip">${r.me_too + 1} people</span>` : ""}</strong>
          <span>${esc(r.description)}</span>
          <span class="muted small">by ${esc(r.reporter ?? "a student")}${r.reporter_grade ? ` (${esc(r.reporter_grade)})` : ""}, ${timeAgo(r.created_at)}</span>
          ${stepsHTML(r.status)}
          ${fixPhotosHTML(r.photos)}
        </div>
        <div class="actions fix-admin-actions">
          <div class="tabs-pill small" role="group" aria-label="Status">
            ${["seen", "fixing", "fixed"].map((s) => `<button type="button" data-status="${s}" class="${r.status === s ? "active" : ""}" aria-pressed="${r.status === s}">${s === "seen" ? "Seen" : s === "fixing" ? "Fixing" : "Fixed"}</button>`).join("")}
          </div>
          <label class="btn small">${icon("image", 14)} Before<input type="file" accept="image/*" data-photo-kind="before" hidden></label>
          <label class="btn small">${icon("image", 14)} After<input type="file" accept="image/*" data-photo-kind="after" hidden></label>
          <button class="icon-btn danger" type="button" data-del-fix aria-label="Delete report" title="Delete">${icon("trash", 17)}</button>
        </div>
      </div>`).join("") : emptyHTML("No reports yet.")}</div>`;

  el.onclick = async (e) => {
    if (e.target.closest("[data-photo]")) return openPhoto(e.target.closest("[data-photo]").dataset.photo);
    const row = e.target.closest("[data-fix]"); if (!row) return;
    const r = reports.find((x) => String(x.id) === row.dataset.fix);
    const st = e.target.closest("[data-status]");
    if (st) {
      const status = st.dataset.status === r.status ? (r.status === "fixed" ? "fixing" : r.status === "fixing" ? "seen" : "new") : st.dataset.status;
      const { error: err } = await sb.from("fixit_reports").update({ status }).eq("id", r.id);
      if (err) return showError(err);
      toast(status === "fixed" ? "Marked fixed. The students were told." : `Marked ${status}`);
      return loadFixit();
    }
    if (e.target.closest("[data-del-fix]")) {
      if (!confirm(`Delete the report about “${r.place}” and its photos?`)) return;
      const paths = (r.photos ?? []).flatMap((p) => [p.path, p.thumb]);
      if (paths.length) await remove(paths).catch(() => {});
      const { error: err } = await sb.from("fixit_reports").delete().eq("id", r.id);
      if (err) return showError(err);
      toast("Report deleted");
      loadFixit(); refreshMeters();
    }
  };
  el.onchange = async (e) => {
    const input = e.target.closest("[data-photo-kind]"); if (!input) return;
    const file = input.files[0]; input.value = "";
    if (!file) return;
    const r = reports.find((x) => String(x.id) === input.closest("[data-fix]").dataset.fix);
    toast("Uploading photo…");
    let paths = [];
    try {
      const p = await preparePhoto(file);
      const folder = `club/${club.id}/fixit-${randomId()}`, ext = p.full.type === "image/webp" ? "webp" : "jpg";
      const full = await upload(`${folder}/full.${ext}`, p.full.blob); paths.push(full);
      const thumb = await upload(`${folder}/thumb.${ext}`, p.thumb.blob); paths.push(thumb);
      const { error } = await sb.from("fixit_photos").insert({
        report_id: r.id, club_id: club.id, author_id: profile.id, kind: input.dataset.photoKind,
        photo_path: full, photo_thumb_path: thumb, photo_width: p.full.width, photo_height: p.full.height,
        bytes: p.full.blob.size + p.thumb.blob.size,
      });
      if (error) throw error;
      toast(`${input.dataset.photoKind === "before" ? "Before" : "After"} photo added`);
    } catch (err) {
      if (paths.length) await remove(paths).catch(() => {});
      const m = err?.message ?? "";
      return toast(/Weekly photo limit|Storage full/.test(m) ? m.replace(/^.*?(Weekly photo limit|Storage full)/, "$1") : "Could not add the photo. Please try again.", "error");
    }
    loadFixit(); refreshMeters();
  };
}

// =====================================================================
// Clean areas
// =====================================================================
let classes = [], weekScores = [], scoreWeek = 0;
async function loadClean() {
  const week = mondayISO(scoreWeek);
  const [cRes, sRes] = await Promise.all([
    sb.from("clean_classes").select("*").eq("club_id", club.id),
    sb.from("clean_scores").select("class_id, week_start, score, note").gte("week_start", mondayISO(6)),
  ]);
  if (cRes.error) return showError(cRes.error, "Could not load the classes.");
  classes = (cRes.data ?? []).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  weekScores = sRes.data ?? [];
  const ranked = rankClasses(classes, weekScores, todayISO().slice(0, 7) + "-01");
  const el = $("#clean-admin");
  el.innerHTML = `
    <div class="panel-head"><h2>Clean areas</h2>
      <div class="tools"><button class="btn small" type="button" data-add-classes>${icon("plus", 15)} Add classes</button></div></div>
    <p class="muted small">Give each class a score from 1 to 10 for its cleaning area every week. The best average of the month wins a gold banner in the Collection.</p>
    ${classes.length ? `
      <div class="score-week">
        <label for="score-week">Scoring</label>
        <select id="score-week">${[0, 1, 2, 3].map((i) => `<option value="${i}" ${i === scoreWeek ? "selected" : ""}>${i === 0 ? "This week" : i === 1 ? "Last week" : weekLabel(mondayISO(i))}</option>`).join("")}</select>
        <span class="muted small">${esc(weekLabel(week))}</span>
      </div>
      <form class="score-grid" novalidate>
        ${classes.map((c) => {
          const cur = weekScores.find((s) => s.class_id === c.id && s.week_start === week);
          const avg = ranked.find((x) => x.id === c.id)?.avg;
          return `
          <div class="score-row" data-class="${c.id}">
            <div class="clean-who"><b>${esc(c.name)}</b><small>${esc(c.area_name)}${avg != null ? ` · month avg ${avg.toFixed(1)}` : ""}</small></div>
            <div class="score-pick" role="radiogroup" aria-label="Score for ${esc(c.name)}">
              ${Array.from({ length: 10 }, (_, i) => i + 1).map((n) => `
                <label class="${n >= 8 ? "good" : n >= 5 ? "mid" : "low"}"><input type="radio" name="s${c.id}" value="${n}" ${cur?.score === n ? "checked" : ""}><span>${n}</span></label>`).join("")}
            </div>
            <input class="score-note" name="n${c.id}" maxlength="200" placeholder="Note (optional)" value="${esc(cur?.note ?? "")}">
            <div class="row-tools">
              <button class="icon-btn" type="button" data-edit-class="${c.id}" aria-label="Edit class" title="Edit">${icon("edit", 16)}</button>
              <button class="icon-btn danger" type="button" data-del-class="${c.id}" aria-label="Delete class" title="Delete">${icon("trash", 16)}</button>
            </div>
          </div>`; }).join("")}
        <div class="form-actions"><button class="btn primary" type="submit">${icon("check", 16)} Save scores</button></div>
      </form>` : emptyHTML("Add your classes and their cleaning areas to start scoring.")}`;

  $("#score-week", el)?.addEventListener("change", (e) => { scoreWeek = Number(e.target.value); loadClean(); });
  $(".score-grid", el)?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const rows = classes.map((c) => {
      const v = f.querySelector(`input[name="s${c.id}"]:checked`)?.value;
      return v ? { class_id: c.id, week_start: week, score: Number(v), note: f[`n${c.id}`].value.trim() } : null;
    }).filter(Boolean);
    if (!rows.length) return toast("Pick a score for at least one class.", "error");
    await busy(e.submitter, async () => {
      const { error } = await sb.from("clean_scores").upsert(rows, { onConflict: "class_id,week_start" });
      if (error) return showError(error, "Could not save the scores.");
      toast(`Saved ${rows.length} ${rows.length === 1 ? "score" : "scores"}`);
      loadClean();
    });
  });
  el.onclick = async (e) => {
    if (e.target.closest("[data-add-classes]")) return classesDialog();
    const ed = e.target.closest("[data-edit-class]"), del = e.target.closest("[data-del-class]");
    if (ed) return classDialog(classes.find((c) => String(c.id) === ed.dataset.editClass));
    if (del) {
      const c = classes.find((x) => String(x.id) === del.dataset.delClass);
      if (!confirm(`Delete ${c.name} and all its scores? Past gold banners stay.`)) return;
      const { error } = await sb.from("clean_classes").delete().eq("id", c.id);
      if (error) return showError(error);
      loadClean();
    }
  };
}

function classesDialog() {
  const form = openDialog({
    title: "Add classes",
    submitLabel: "Add",
    body: `<div class="field"><label for="cl-lines">One class per line: class, then its cleaning area</label>
      <textarea id="cl-lines" name="lines" style="min-height:160px" placeholder="9A, Front of the main building&#10;9B, Round garden&#10;10A, Parking"></textarea>
      <p class="hint">Use a comma between the class and the area.</p></div>`,
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const rows = form.lines.value.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
      const i = l.indexOf(",");
      return i < 0 ? null : { club_id: club.id, name: l.slice(0, i).trim().slice(0, 20), area_name: l.slice(i + 1).trim().slice(0, 60) };
    });
    if (!rows.length || rows.some((r) => !r || !r.name || r.area_name.length < 2)) return form.showError("Write each line as: class, cleaning area (for example: 9A, Round garden).");
    if (rows.some((r) => classes.some((c) => c.name.toLowerCase() === r.name.toLowerCase()))) return form.showError("One of these classes is already in the list.");
    await busy(e.submitter, async () => {
      const { error } = await sb.from("clean_classes").insert(rows);
      if (error) return form.showError("Could not add the classes. Check that each class name is used once.");
      form.close(); toast(`Added ${rows.length} ${rows.length === 1 ? "class" : "classes"}`); loadClean();
    });
  });
}
function classDialog(c) {
  const form = openDialog({
    title: `Edit ${c.name}`,
    submitLabel: "Save",
    body: `<div class="field"><label for="cl-name">Class</label><input id="cl-name" name="name" maxlength="20" value="${esc(c.name)}" required></div>
      <div class="field" style="margin-top:.8rem"><label for="cl-area">Cleaning area</label><input id="cl-area" name="area" maxlength="60" value="${esc(c.area_name)}" required></div>`,
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = form.name.value.trim(), area_name = form.area.value.trim();
    if (!name || area_name.length < 2) return form.showError("Fill in the class and its area.");
    await busy(e.submitter, async () => {
      const { error } = await sb.from("clean_classes").update({ name, area_name }).eq("id", c.id);
      if (error) return form.showError("Could not save. Is that class name already used?");
      form.close(); loadClean();
    });
  });
}

// =====================================================================
// Campaigns
// =====================================================================
let campaigns = [], counts = new Map();
async function loadCampaigns() {
  const [cRes, nRes] = await Promise.all([
    sb.from("campaigns").select("*").eq("club_id", club.id).order("starts_at", { ascending: false }),
    sb.rpc("campaign_counts", { cid: club.id }),
  ]);
  if (cRes.error) return showError(cRes.error, "Could not load campaigns.");
  campaigns = cRes.data ?? [];
  counts = new Map((nRes.data ?? []).map((r) => [r.campaign_id, r]));
  const now = Date.now();
  const el = $("#campaigns-admin");
  el.innerHTML = `
    <div class="panel-head"><h2>Campaigns</h2>
      <div class="tools"><button class="btn small primary" type="button" data-new-campaign>${icon("plus", 15)} New campaign</button></div></div>
    <p class="muted small">Club members get a notification for each new campaign. After the day, tick who came: they count as helpers.</p>
    <div class="list">${campaigns.length ? campaigns.map((c) => {
      const n = counts.get(c.id) ?? { taken: 0, came: 0 }, past = new Date(c.starts_at) <= now;
      return `
      <div class="row-item" data-campaign="${c.id}">
        <span class="avatar admin">${campaignKind(c.kind).emoji}</span>
        <div class="who-col"><strong>${esc(c.title)}</strong>
          <span>${esc(new Date(c.starts_at).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))}, ${esc(c.place)}</span>
          <span class="muted small">${past ? `${n.came} of ${n.taken} came` : `${n.taken} of ${c.spots} spots taken`}${c.closed ? " · sign-up closed" : ""}</span></div>
        <div class="actions">
          <button class="btn small ${past && n.taken && !n.came ? "primary" : ""}" type="button" data-signups>${icon("users", 15)} ${past ? "Who came" : "Sign-ups"}</button>
          ${past ? "" : `<button class="btn small" type="button" data-toggle-close>${c.closed ? "Reopen" : "Close sign-up"}</button>`}
          <button class="icon-btn" type="button" data-edit-campaign aria-label="Edit" title="Edit">${icon("edit", 16)}</button>
          <button class="icon-btn danger" type="button" data-del-campaign aria-label="Delete" title="Delete">${icon("trash", 16)}</button>
        </div>
      </div>`; }).join("") : emptyHTML("No campaigns yet. Plan a cleanup day or a tree planting.")}</div>`;

  el.onclick = async (e) => {
    if (e.target.closest("[data-new-campaign]")) return campaignDialog();
    const row = e.target.closest("[data-campaign]"); if (!row) return;
    const c = campaigns.find((x) => String(x.id) === row.dataset.campaign);
    if (e.target.closest("[data-edit-campaign]")) return campaignDialog(c);
    if (e.target.closest("[data-signups]")) return signupsDialog(c);
    if (e.target.closest("[data-toggle-close]")) {
      const { error } = await sb.from("campaigns").update({ closed: !c.closed }).eq("id", c.id);
      if (error) return showError(error);
      return loadCampaigns();
    }
    if (e.target.closest("[data-del-campaign]")) {
      if (!confirm(`Delete “${c.title}” and its sign-ups?`)) return;
      const { error } = await sb.from("campaigns").delete().eq("id", c.id);
      if (error) return showError(error);
      toast("Campaign deleted"); loadCampaigns();
    }
  };
}

function localInput(d) {
  const p = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
function campaignDialog(c = null) {
  const start = c ? new Date(c.starts_at) : (() => { const d = new Date(Date.now() + 3 * 864e5); d.setHours(8, 0, 0, 0); return d; })();
  const form = openDialog({
    title: c ? "Edit campaign" : "New campaign",
    submitLabel: c ? "Save" : "Create campaign",
    body: `
      <div class="field"><label>Kind</label>
        <div class="tabs-pill" role="radiogroup">${["cleanup", "planting", "other"].map((k) => `
          <label class="pill-radio"><input type="radio" name="kind" value="${k}" ${(c?.kind ?? "cleanup") === k ? "checked" : ""}><span>${campaignKind(k).emoji} ${campaignKind(k).label}</span></label>`).join("")}</div></div>
      <div class="field" style="margin-top:.8rem"><label for="cp-title">Title</label><input id="cp-title" name="title" maxlength="80" value="${esc(c?.title ?? "")}" placeholder="Clean the avenue to the gate"></div>
      <div class="row two" style="margin-top:.8rem">
        <div class="field"><label for="cp-when">Date and time</label><input id="cp-when" name="when" type="datetime-local" value="${localInput(start)}"></div>
        <div class="field"><label for="cp-spots">Spots</label><input id="cp-spots" name="spots" type="number" min="1" max="500" value="${c?.spots ?? 20}"></div>
      </div>
      <div class="field" style="margin-top:.8rem"><label>Place</label>${placeSelect("place", c?.place ?? "")}</div>
      <div class="field" style="margin-top:.8rem"><label for="cp-desc">Details (optional)</label>
        <textarea id="cp-desc" name="description" maxlength="600" style="min-height:80px" placeholder="Bring gloves. We meet at the gate.">${esc(c?.description ?? "")}</textarea></div>`,
  });
  wirePlace(form, "place");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const v = {
      kind: form.kind.value, title: form.title.value.trim(), place: readPlace(form, "place"),
      starts_at: new Date(form.when.value).toISOString(), spots: Math.round(Number(form.spots.value)), description: form.description.value.trim(),
    };
    if (v.title.length < 3) return form.showError("Give the campaign a title.");
    if (v.place.length < 2) return form.showError("Choose a place.");
    if (!c && new Date(v.starts_at) <= new Date()) return form.showError("Pick a date and time in the future.");
    if (!(v.spots >= 1 && v.spots <= 500)) return form.showError("Spots must be between 1 and 500.");
    await busy(e.submitter, async () => {
      const { error } = c ? await sb.from("campaigns").update(v).eq("id", c.id)
        : await sb.from("campaigns").insert({ ...v, club_id: club.id, author_id: profile.id });
      if (error) return form.showError("Could not save the campaign. Please try again.");
      form.close(); toast(c ? "Saved" : "Campaign created. Club members were told."); loadCampaigns();
    });
  });
}

async function signupsDialog(c) {
  const { data, error } = await sb.from("campaign_signups").select("*, profile:profiles(full_name, username, grade)").eq("campaign_id", c.id).order("created_at");
  if (error) return showError(error);
  let list = data ?? [];
  const past = new Date(c.starts_at) <= new Date();
  const form = openDialog({ title: `${past ? "Who came" : "Sign-ups"}: ${c.title}`, submitLabel: "Done", body: `<div class="list" id="su-list"></div>` });
  form.querySelector(".btn.ghost")?.remove();
  const draw = () => {
    $("#su-list", form).innerHTML = list.length ? `
      <p class="muted small" style="margin-top:0">${list.length} signed up${past ? `, ${list.filter((s) => s.attended).length} came. Tick everyone who came.` : ". You can tick who came after the day."}</p>
      ${list.map((s) => `
        <label class="row-item su-row">
          <input type="checkbox" data-att="${s.user_id}" ${s.attended ? "checked" : ""} ${past ? "" : "disabled"}>
          <div class="who-col"><strong>${esc(s.profile?.full_name || s.profile?.username || "Student")}</strong><span>${s.profile?.grade ? `Grade ${esc(s.profile.grade)} · ` : ""}signed up ${timeAgo(s.created_at)}</span></div>
          <button type="button" class="icon-btn danger" data-rm="${s.user_id}" aria-label="Remove from the list">${icon("x", 15)}</button>
        </label>`).join("")}` : emptyHTML("Nobody has signed up yet.");
  };
  draw();
  form.addEventListener("change", async (e) => {
    const cb = e.target.closest("[data-att]"); if (!cb) return;
    const { error: err } = await sb.from("campaign_signups").update({ attended: cb.checked }).eq("campaign_id", c.id).eq("user_id", cb.dataset.att);
    if (err) { cb.checked = !cb.checked; return showError(err); }
    list.find((s) => s.user_id === cb.dataset.att).attended = cb.checked;
  });
  form.addEventListener("click", async (e) => {
    const rm = e.target.closest("[data-rm]"); if (!rm) return;
    e.preventDefault();
    if (!confirm("Remove this student from the list?")) return;
    const { error: err } = await sb.from("campaign_signups").delete().eq("campaign_id", c.id).eq("user_id", rm.dataset.rm);
    if (err) return showError(err);
    list = list.filter((s) => s.user_id !== rm.dataset.rm); draw();
  });
  form.addEventListener("submit", (e) => { e.preventDefault(); form.close(); loadCampaigns(); });
}

// =====================================================================
// Ask the health club: inbox
// =====================================================================
let inbox = [];
async function loadAsk() {
  const { data, error } = await sb.rpc("ask_inbox", { cid: club.id });
  if (error) return showError(error, "Could not load the questions.");
  inbox = data ?? [];
  const waiting = inbox.filter((q) => !q.answer && !q.private_reply).length;
  const el = $("#ask-admin");
  el.innerHTML = `
    <div class="panel-head"><h2>Ask the health club</h2><span class="chip ${waiting ? "" : "ok"}">${waiting} waiting</span></div>
    <p class="muted small">Questions are anonymous: you never see who asked. Answer with general information only. For anything personal, reply privately and point them to the school nurse.
      If a question sounds like someone is in danger, send a private reply asking them to talk to the school nurse or a trusted teacher today, and tell a teacher yourself.</p>
    <div class="list">${inbox.length ? inbox.map((q) => `
      <div class="row-item ask-row" data-q="${q.id}">
        <div class="who-col"><strong>${esc(q.question)}</strong>
          <span>${q.is_public ? `<span class="chip ok">In the FAQ</span> ` : ""}${q.private_reply ? `<span class="chip">Private reply sent</span> ` : ""}${!q.answer && !q.private_reply ? `<span class="chip">Waiting</span> ` : ""}<span class="muted small">asked ${timeAgo(q.created_at)}</span></span></div>
        <div class="actions">
          <button class="btn small ${q.answer || q.private_reply ? "" : "primary"}" type="button" data-answer>${icon("chat", 15)} ${q.answer || q.private_reply ? "Edit answer" : "Answer"}</button>
          <button class="icon-btn danger" type="button" data-del-q aria-label="Delete question" title="Delete">${icon("trash", 16)}</button>
        </div>
      </div>`).join("") : emptyHTML("No questions yet.")}</div>`;
  el.onclick = async (e) => {
    const row = e.target.closest("[data-q]"); if (!row) return;
    const q = inbox.find((x) => String(x.id) === row.dataset.q);
    if (e.target.closest("[data-answer]")) return answerDialog(q);
    if (e.target.closest("[data-del-q]")) {
      if (!confirm("Delete this question?")) return;
      const { error: err } = await sb.rpc("ask_delete", { qid: q.id });
      if (err) return showError(err);
      loadAsk();
    }
  };
}
function answerDialog(q) {
  const form = openDialog({
    title: "Answer a question",
    submitLabel: "Save",
    body: `
      <blockquote class="ask-quote">${esc(q.question)}</blockquote>
      <div class="field"><label for="aq-q">Question as shown in the FAQ</label>
        <input id="aq-q" name="pq" maxlength="500" value="${esc(q.public_question ?? q.question)}">
        <p class="hint">Remove anything personal before it goes public.</p></div>
      <div class="field" style="margin-top:.8rem"><label for="aq-a">Answer</label>
        <textarea id="aq-a" name="answer" maxlength="2000" style="min-height:110px" placeholder="General information only.">${esc(q.answer ?? "")}</textarea></div>
      <label class="check" style="margin-top:.6rem"><input type="checkbox" name="pub" ${q.is_public ? "checked" : ""}> Show in the public questions and answers</label>
      <div class="field" style="margin-top:1rem"><label for="aq-p">Private reply (only the person who asked sees it)</label>
        <textarea id="aq-p" name="priv" maxlength="1000" style="min-height:80px" placeholder="This sounds personal. Please talk to the school nurse this week.">${esc(q.private_reply ?? "")}</textarea></div>`,
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (form.pub.checked && form.answer.value.trim().length < 3) return form.showError("Write an answer before showing it in the FAQ.");
    if (!form.answer.value.trim() && !form.priv.value.trim()) return form.showError("Write an answer or a private reply.");
    await busy(e.submitter, async () => {
      const { error } = await sb.rpc("ask_reply", { qid: q.id, p_public_question: form.pq.value.trim(), p_answer: form.answer.value.trim(), p_public: form.pub.checked, p_private_reply: form.priv.value.trim() });
      if (error) return form.showError("Could not save. Please try again.");
      form.close(); toast("Saved. The person who asked was told."); loadAsk();
    });
  });
}

// =====================================================================
// Tip of the week
// =====================================================================
let tips = [];
async function loadTips() {
  const { data, error } = await sb.from("health_tips").select("*").eq("club_id", club.id).order("created_at", { ascending: false });
  if (error) return showError(error, "Could not load the tips.");
  tips = data ?? [];
  const el = $("#tips-admin");
  el.innerHTML = `
    <div class="panel-head"><h2>Tip of the week</h2>
      <div class="tools"><button class="btn small primary" type="button" data-new-tip>${icon("bulb", 15)} New tip</button></div></div>
    <p class="muted small">The newest tip is shown as the tip of the week. Tips are text cards, so they use no photo storage.</p>
    ${tips.length ? `<div class="tip-grid">${tips.map((t) => `
      <div class="tip-card">${textCardHTML(t.body, t.style)}
        <div class="my-q-foot"><small class="muted">${new Date(t.created_at).toLocaleDateString()}</small>
          <button class="btn-text" type="button" data-del-tip="${t.id}">Delete</button></div></div>`).join("")}</div>` : emptyHTML("No tips yet.")}`;
  el.onclick = async (e) => {
    if (e.target.closest("[data-new-tip]")) return tipDialog();
    const d = e.target.closest("[data-del-tip]");
    if (d) {
      if (!confirm("Delete this tip?")) return;
      const { error: err } = await sb.from("health_tips").delete().eq("id", Number(d.dataset.delTip));
      if (err) return showError(err);
      loadTips();
    }
  };
}
function tipDialog() {
  const style = { bg: "ocean", font: "sans", align: "center" };
  const form = openDialog({
    title: "New tip of the week",
    submitLabel: "Post tip",
    body: `
      <div class="field"><label for="tp-body">Tip</label>
        <textarea id="tp-body" name="body" maxlength="280" style="min-height:90px" placeholder="Drink a glass of water before every meal."></textarea>
        <p class="hint"><span data-count>0</span> / 280</p></div>
      <div class="field"><label>Background</label><div class="swatches">${Object.entries(TEXT_BACKGROUNDS).map(([k, b]) =>
        `<button type="button" class="swatch ${k === style.bg ? "on" : ""}" data-bg="${k}" style="background:${b.css}" aria-label="${esc(b.label)}" title="${esc(b.label)}"></button>`).join("")}</div></div>
      <div class="field"><label>Letters</label><div class="tabs-pill">${Object.entries(TEXT_FONTS).map(([k, f]) =>
        `<button type="button" data-font="${k}" class="${k === style.font ? "active" : ""}">${esc(f.label)}</button>`).join("")}</div></div>
      <div class="tip-preview" data-preview></div>`,
  });
  const draw = () => {
    $("[data-preview]", form).innerHTML = textCardHTML(form.body.value.trim() || "Your tip appears here.", style);
    $("[data-count]", form).textContent = form.body.value.length;
  };
  draw();
  form.addEventListener("input", () => { draw(); form.showError(""); });
  form.addEventListener("click", (e) => {
    const b = e.target.closest("[data-bg]"), f = e.target.closest("[data-font]");
    if (b) { style.bg = b.dataset.bg; $$("[data-bg]", form).forEach((x) => x.classList.toggle("on", x === b)); draw(); }
    if (f) { style.font = f.dataset.font; $$("[data-font]", form).forEach((x) => x.classList.toggle("active", x === f)); draw(); }
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = form.body.value.trim();
    if (body.length < 3) return form.showError("Write the tip first.");
    await busy(e.submitter, async () => {
      const { error } = await sb.from("health_tips").insert({ club_id: club.id, author_id: profile.id, body, style });
      if (error) return form.showError("Could not post the tip. Please try again.");
      form.close(); toast("Tip posted. Club members were told."); loadTips();
    });
  });
}
