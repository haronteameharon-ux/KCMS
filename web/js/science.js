// Science & Innovation Club, student side: projects, weekly challenges
// and the lab. (Ideas are in boards.js, classes & competitions in girls.js.)
import { sb, $, esc, icon, toast, showError, timeAgo } from "./core.js";
import { publicUrl, remove } from "./media.js";
import {
  nl, isStudent, plural, isOpen, headHTML, pillsHTML, panelEmpty, formDialog, must, act, photoDialog, timeChip, pointsHTML, todayISO, addDays, shortDay,
} from "./kit.js";

export const PROJECT_KINDS = [["robotics", "Robotics"], ["electronics", "Electronics"], ["software", "Software & AI"], ["physics", "Physics"], ["chemistry", "Chemistry"],
  ["biology", "Biology"], ["maths", "Maths"], ["environment", "Environment"], ["other", "Other"]];
export const PROJECT_STAGES = [["idea", "Idea"], ["building", "In progress"], ["done", "Done"]];
export const SUBJECTS = [["maths", "Maths"], ["physics", "Physics"], ["chemistry", "Chemistry"], ["biology", "Biology"], ["ict", "ICT"], ["general", "General science"]];
const lab = (list, k) => list.find(([x]) => x === k)?.[1] ?? k;

// =====================================================================
// 1. Projects
// =====================================================================
export const projectPct = (p) => { const n = p.steps.length; return p.stage === "done" ? 100 : n ? Math.round((p.steps.filter((s) => s.done).length / n) * 100) : 0; };
export async function loadProjects(clubId) {
  const [rows, mates] = await Promise.all([must(sb.from("projects").select("*, steps:project_steps(id, title, done, position), updates:project_updates(id, body, created_at)")
    .eq("club_id", clubId).order("created_at", { ascending: false })), sb.rpc("project_teams", { cid: clubId })]);
  for (const p of rows) {
    p.mates = (mates.data ?? []).filter((m) => m.project_id === p.id);
    p.steps.sort((a, b) => a.position - b.position || a.id - b.id);
    p.updates.sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
  return rows;
}
export const projectFields = (p = null) => [
  { name: "title", label: "Project name", max: 100, required: true, minLength: 3, value: p?.title, placeholder: "Solar phone charger" },
  { name: "category", label: "Category", type: "select", options: PROJECT_KINDS, value: p?.category },
  { name: "team", label: "Team members", max: 300, required: true, minLength: 2, value: p?.team, placeholder: "Abel T., Sara H., Meron G." },
  { name: "description", label: "What are you making, and why?", type: "textarea", max: 1500, required: true, minLength: 10, value: p?.description },
  { name: "photo", label: "Photo (optional)", type: "photo", value: p?.photo_thumb_path }];

let pStage = "all";
export async function showProjects(body, ctx) {
  const { club, profile, isMember } = ctx;
  body.innerHTML = `<p class="loading">Loading projects…</p>`;
  let all;
  try { all = await loadProjects(club.id); } catch (err) { body.innerHTML = panelEmpty("Could not load the projects."); return showError(err, "Could not load the projects."); }
  const reload = () => showProjects(body, ctx);
  const mine = (p) => p.owner_id === profile.id && isStudent(profile), inTeam = (p) => mine(p) || p.mates.some((m) => m.me);
  const publicOnes = all.filter((p) => p.status === "approved"), waiting = all.filter((p) => p.status !== "approved" && mine(p));
  const count = (s) => publicOnes.filter((p) => p.stage === s).length;
  const shown = publicOnes.filter((p) => pStage === "all" || p.stage === pStage);
  const card = (p) => `
    <article class="panel k-card pj-card ${p.stage}">
      ${p.photo_thumb_path ? `<button type="button" class="k-photo-big" data-project="${p.id}" aria-label="Open ${esc(p.title)}"><img src="${esc(publicUrl(p.photo_thumb_path))}" alt="" loading="lazy" decoding="async"></button>` : ""}
      <div class="k-chips"><span class="chip ${p.stage === "done" ? "ok" : p.stage === "building" ? "gold" : ""}">${p.stage === "done" ? `${icon("check", 13)} ` : ""}${lab(PROJECT_STAGES, p.stage)}</span><span class="chip">${esc(lab(PROJECT_KINDS, p.category))}</span></div>
      <h3>${esc(p.title)}</h3>
      <p class="k-body">${esc(p.description.length > 150 ? `${p.description.slice(0, 150)}…` : p.description)}</p>
      <p class="k-by">${icon("users", 14)} ${esc(p.team)}</p>
      ${p.steps.length ? `<div class="pj-bar" role="img" aria-label="${projectPct(p)}% of the steps done"><i style="--w:${projectPct(p)}%"></i></div><p class="muted small" style="margin:.3rem 0 0">${p.steps.filter((s) => s.done).length} of ${plural(p.steps.length, "step")} done</p>` : ""}
      <div class="k-foot"><button type="button" class="btn small ${inTeam(p) && p.stage !== "done" ? "primary" : ""}" data-project="${p.id}">${inTeam(p) ? "Update" : "Open"}</button></div>
    </article>`;
  body.innerHTML = `
    ${headHTML("Projects", "What the club is building: from the first idea, step by step, to the finished thing.",
      isMember ? `<button type="button" class="btn primary" data-new>${icon("plus", 17)} Register a project</button>` : "")}
    <div class="stack">
      ${waiting.length ? `<section class="panel k-mine"><div class="panel-head" style="margin-bottom:.2rem"><h2>Your registrations</h2></div><div class="list">${waiting.map((p) => `
        <div class="row-item"><div class="who-col"><strong>${esc(p.title)}</strong><span>${p.status === "pending" ? "The club admin will check it soon." : `Not approved${p.admin_note ? `: ${esc(p.admin_note)}` : "."} Edit it to send it again.`}</span></div>
          <div class="actions"><span class="chip ${p.status === "pending" ? "pending" : "off"}">${p.status === "pending" ? "Waiting" : "Not approved"}</span>
            <button type="button" class="btn small" data-edit="${p.id}">Edit</button><button type="button" class="icon-btn danger" data-del="${p.id}" aria-label="Delete">${icon("trash", 16)}</button></div></div>`).join("")}</div></section>` : ""}
      ${publicOnes.length ? pillsHTML("pstage", [["all", `All (${publicOnes.length})`], ...PROJECT_STAGES.map(([k, l]) => [k, `${l} (${count(k)})`])], pStage) : ""}
      ${shown.length ? `<div class="k-grid">${shown.map(card).join("")}</div>` : panelEmpty(publicOnes.length ? "Nothing here yet." : isMember ? "No projects yet. Register the first one." : "No projects yet. Join the club to register one.")}
    </div>`;
  body.onclick = (e) => {
    const t = (s) => e.target.closest(s), byId = (id) => all.find((p) => p.id === Number(id));
    if (t("[data-new]")) return projectForm(ctx, null, reload);
    if (t("[data-pstage]")) { pStage = t("[data-pstage]").dataset.pstage; return reload(); }
    if (t("[data-edit]")) return projectForm(ctx, byId(t("[data-edit]").dataset.edit), reload);
    if (t("[data-del]")) return deleteProject(byId(t("[data-del]").dataset.del), t("[data-del]"), reload);
    if (t("[data-project]")) return projectDialog(byId(t("[data-project]").dataset.project), ctx, inTeam(byId(t("[data-project]").dataset.project)), reload);
  };
}
export function projectForm({ club, profile }, p, done) {
  formDialog({
    title: p ? "Edit project" : "Register a project", submitLabel: p ? "Save" : "Send", club, profile, photoPrefix: "project", fields: projectFields(p),
    intro: p || !isStudent(profile) ? "" : "The club admin checks it, then it goes on the projects page and you can add steps and teammates. After that the name, text and photo can't be changed, so check them well.",
    onSubmit: async (v) => {
      if (p) {
        await must(sb.from("projects").update(v).eq("id", p.id));
        if (v.photo_path && p.photo_path) await remove([p.photo_path, p.photo_thumb_path]).catch(() => {});
      } else await must(sb.from("projects").insert({ ...v, club_id: club.id }));
      toast(p ? "Saved" : isStudent(profile) ? "Sent. You'll get a notification when it's approved." : "Project added");
      done();
    },
  });
}
export async function deleteProject(p, btn, done) {
  if (!confirm(`Delete "${p.title}" with its steps and notes?`)) return;
  await act(btn, async () => {
    await must(sb.from("projects").delete().eq("id", p.id));
    if (p.photo_path) await remove([p.photo_path, p.photo_thumb_path]).catch(() => {});
    done();
  }, "Deleted");
}

// The project page: steps, progress notes, and the team's own tools.
export function projectDialog(p, ctx, canEdit, reload) {
  const dlg = document.createElement("dialog");
  dlg.className = "dialog k-post-dialog pj-dialog";
  document.body.appendChild(dlg);
  let changed = false;
  dlg.addEventListener("close", () => { dlg.remove(); if (changed) reload(); });
  const admin = !isStudent(ctx.profile), owner = !admin && p.owner_id === ctx.profile.id;      // a teammate can add steps and notes, nothing else
  const matesHTML = () => (p.mates.length || owner ? `<h3 style="margin-top:1.2rem">Teammates</h3>
      ${p.mates.length ? `<ul class="pj-mates">${p.mates.map((m) => `<li>${icon("user", 14)} ${esc(m.full_name)}${m.grade ? ` <small class="muted">${esc(m.grade)}</small>` : ""}${(owner || admin || m.me) && m.user_id ? `<button type="button" class="icon-btn danger" data-rm-mate="${esc(m.user_id)}" aria-label="${m.me ? "Leave the team" : `Remove ${esc(m.full_name)}`}">${icon("x", 14)}</button>` : ""}</li>`).join("")}</ul>` : `<p class="muted small">Nobody yet. Teammates can tick steps and write notes from their own account.</p>`}
      ${owner ? `<form class="pj-add" data-add-mate novalidate><input name="v" maxlength="40" placeholder="Teammate's username" aria-label="Teammate's username" autocapitalize="none" autocomplete="off"><button class="btn small">Add</button></form>` : ""}` : "");
  const draw = () => {
    dlg.innerHTML = `
      <div class="dialog-head"><h2>${esc(p.title)}</h2><button type="button" class="icon-btn" data-close aria-label="Close">${icon("x")}</button></div>
      ${p.photo_path ? `<button type="button" class="k-photo-big" data-photo="${esc(p.photo_path)}" aria-label="Open the photo"><img src="${esc(publicUrl(p.photo_path))}" alt="${esc(p.title)}"></button>` : ""}
      <p class="k-by">${esc(lab(PROJECT_KINDS, p.category))} · ${esc(p.team)}</p>
      <p>${nl(p.description)}</p>
      ${admin && canEdit || owner ? `<div class="pj-stage"><span class="small muted">Where is it now?</span>${pillsHTML("setstage", PROJECT_STAGES, p.stage, "Stage")}</div>`
        : `<p><span class="chip ${p.stage === "done" ? "ok" : "gold"}">${lab(PROJECT_STAGES, p.stage)}</span></p>`}
      <h3>Steps</h3>
      ${p.steps.length ? `<div class="pj-bar"><i style="--w:${projectPct(p)}%"></i></div><ul class="pj-steps">${p.steps.map((s) => `<li class="${s.done ? "done" : ""}">
        <label><input type="checkbox" data-step="${s.id}" ${s.done ? "checked" : ""} ${canEdit ? "" : "disabled"}><span>${esc(s.title)}</span></label>
        ${canEdit ? `<button type="button" class="icon-btn danger" data-del-step="${s.id}" aria-label="Remove step">${icon("x", 15)}</button>` : ""}</li>`).join("")}</ul>` : `<p class="muted small">No steps yet.</p>`}
      ${canEdit ? `<form class="pj-add" data-add-step novalidate><input name="v" maxlength="120" placeholder="Next step, e.g. Buy a 6V motor" aria-label="New step"><button class="btn small">Add</button></form>` : ""}
      <h3 style="margin-top:1.2rem">Progress notes</h3>
      ${canEdit ? `<form class="pj-add" data-add-note novalidate><input name="v" maxlength="600" placeholder="What did you do today?" aria-label="New note"><button class="btn small">Post</button></form>` : ""}
      ${p.updates.length ? `<ol class="pj-notes">${p.updates.map((u) => `<li><small class="muted">${timeAgo(u.created_at)}</small><p>${nl(u.body)}</p>${canEdit ? `<button type="button" class="icon-btn danger" data-del-note="${u.id}" aria-label="Delete note">${icon("trash", 14)}</button>` : ""}</li>`).join("")}</ol>` : `<p class="muted small">Nothing written yet.</p>`}
      ${matesHTML()}
      ${owner ? `<p class="hint">${icon("lock", 13)} The name, text and photo can't be changed after approval. If there is a mistake, tell the science admin.</p>` : ""}
      ${admin && canEdit || owner ? `<div class="form-actions">${admin ? `<button type="button" class="btn small" data-edit-p>${icon("edit", 15)} Edit details</button>` : ""}<button type="button" class="btn small ghost" data-del-p>Delete project</button></div>` : ""}`;
  };
  const refresh = async () => { changed = true; const f = (await loadProjects(ctx.club.id)).find((x) => x.id === p.id); if (!f) return dlg.close(); p = f; draw(); };
  draw();
  dlg.showModal();
  dlg.addEventListener("click", (e) => {
    const t = (s) => e.target.closest(s);
    if (e.target === dlg || t("[data-close]")) return dlg.close();
    if (t("[data-photo]")) return photoDialog(t("[data-photo]").dataset.photo);
    if (t("[data-setstage]") && t("[data-setstage]").dataset.setstage !== p.stage) return act(t("[data-setstage]"), async () => { await must(sb.from("projects").update({ stage: t("[data-setstage]").dataset.setstage }).eq("id", p.id)); await refresh(); }, "Saved");
    if (t("[data-del-step]")) return act(t("[data-del-step]"), async () => { await must(sb.from("project_steps").delete().eq("id", t("[data-del-step]").dataset.delStep)); await refresh(); });
    if (t("[data-del-note]")) return act(t("[data-del-note]"), async () => { await must(sb.from("project_updates").delete().eq("id", t("[data-del-note]").dataset.delNote)); await refresh(); });
    if (t("[data-rm-mate]")) { const m = p.mates.find((x) => x.user_id === t("[data-rm-mate]").dataset.rmMate); if (!confirm(m.me ? "Leave this team?" : `Remove ${m.full_name} from the team?`)) return; return act(t("[data-rm-mate]"), async () => { await must(sb.rpc("project_mate_remove", { pid: p.id, uid: m.user_id })); if (m.me) { changed = true; return dlg.close(); } await refresh(); }, m.me ? "You left the team" : "Removed"); }
    if (t("[data-edit-p]")) { dlg.close(); return projectForm(ctx, p, reload); }
    if (t("[data-del-p]")) return deleteProject(p, t("[data-del-p]"), () => { changed = true; dlg.close(); });
  });
  dlg.addEventListener("change", (e) => {
    const s = e.target.closest("[data-step]");
    if (s) act(null, async () => { await must(sb.from("project_steps").update({ done: s.checked }).eq("id", s.dataset.step)); await refresh(); });
  });
  dlg.addEventListener("submit", (e) => {
    e.preventDefault();
    const v = e.target.elements.v?.value.trim();
    if (!v) return;
    if (e.target.matches("[data-add-mate]")) return act(e.submitter, async () => { const name = await must(sb.rpc("project_mate_add", { pid: p.id, p_username: v })); await refresh(); toast(`${name} is in the team`); });
    const step = e.target.matches("[data-add-step]");
    act(e.submitter, async () => {
      await must(step ? sb.from("project_steps").insert({ project_id: p.id, title: v, position: (p.steps.at(-1)?.position ?? 0) + 1 }) : sb.from("project_updates").insert({ project_id: p.id, body: v }));
      await refresh();
      dlg.querySelector(step ? "[data-add-step] input" : "[data-add-note] input")?.focus();
    });
  });
}

// =====================================================================
// 2. Weekly challenges
// =====================================================================
export const letter = (i) => "ABCDE"[i];
export function challengeHTML(c, { canAnswer = false } = {}) {
  const open = isOpen(c.closes_at), mc = c.options.length > 0;
  return `<article class="panel k-card ch-card ${c.subject}">
    <div class="k-chips"><span class="chip feature">${esc(lab(SUBJECTS, c.subject))}</span><span class="chip gold">${plural(c.points, "point")}</span>${timeChip(c.closes_at)}</div>
    <h3>${esc(c.title)}</h3><p class="k-body ch-q">${nl(c.question)}</p>
    ${mc ? `<div class="k-opts">${c.options.map((o, i) => {
      const cls = `k-opt ${c.my_choice === i ? "mine" : ""} ${c.correct === i ? "right" : c.correct !== null && c.my_choice === i ? "wrong" : ""}`;
      const inner = `<i class="ch-letter">${letter(i)}</i><span class="k-opt-text">${esc(o)}</span>${c.correct === i ? icon("check", 17) : ""}`;
      return canAnswer && open && !c.answered ? `<button type="button" class="${cls}" data-choose="${c.id}:${i}">${inner}</button>` : `<div class="${cls}">${inner}</div>`;
    }).join("")}</div>` : canAnswer && open && !c.answered ? `<form class="pj-add" data-short="${c.id}" novalidate><input name="v" maxlength="100" placeholder="Your answer" aria-label="Your answer" autocomplete="off"><button class="btn primary small">Send</button></form>`
      : c.my_answer !== null ? `<p class="small">Your answer: <b>${esc(c.my_answer)}</b></p>` : ""}
    ${c.answered && open && c.my_right === null ? `<p class="ch-note">${icon("lock", 15)} Answer locked in. You get the solution in a notification when it closes.</p>` : ""}
    ${c.my_right !== null && c.answered ? `<p class="ch-note ${c.my_right ? "good-note" : "bad-note"}">${c.my_right ? `${icon("check", 16)} You got it: ${plural(c.points, "point")}` : "Not this time."}</p>` : ""}
    ${c.correct !== null || c.accepted?.length ? `<details class="ch-sol" ${c.answered && !open ? "open" : ""}><summary>Solution</summary><p>${mc ? `<b>${letter(c.correct)}. ${esc(c.options[c.correct])}</b>` : `<b>${esc(c.accepted[0])}</b>`}</p>${c.solution ? `<p>${nl(c.solution)}</p>` : ""}</details>` : ""}
    <p class="muted small" style="margin:.6rem 0 0">${plural(c.tries, "answer")}${c.right_count !== null && c.right_count !== undefined ? `, ${c.right_count} right` : ""}</p>
  </article>`;
}
let chBoard = "month";
export async function showChallenges(body, ctx) {
  const { club, profile } = ctx, student = isStudent(profile);
  body.innerHTML = `<p class="loading">Loading challenges…</p>`;
  const month = new Date(); month.setDate(1); month.setHours(0, 0, 0, 0);
  const [cRes, lRes] = await Promise.all([sb.rpc("challenges_feed", { cid: club.id }), sb.rpc("challenge_leaderboard", { cid: club.id, since: chBoard === "month" ? month.toISOString() : "2000-01-01T00:00:00Z" })]);
  if (cRes.error) { body.innerHTML = panelEmpty("Could not load the challenges."); return showError(cRes.error, "Could not load the challenges."); }
  const list = cRes.data ?? [], open = list.filter((c) => isOpen(c.closes_at));
  const reload = () => showChallenges(body, ctx);
  body.innerHTML = `
    ${headHTML("Weekly challenges", "Maths, science and ICT puzzles. You get one answer each, and points if it's right. When the time is up, you get the solution in a notification.")}
    <div class="quiz-layout"><div class="stack">
      ${open.length ? open.map((c) => challengeHTML(c, { canAnswer: student })).join("") : panelEmpty("No challenge is open right now. Members get a notification when a new one starts.")}
    </div><div>${pillsHTML("chb", [["month", "This month"], ["all", "All time"]], chBoard, "Time")}
      ${pointsHTML(lRes.data ?? [], { title: "Top solvers", empty: "Points appear after a challenge closes." })}</div></div>`;
  const send = (btn, id, choice, answer) => act(btn, async () => { await must(sb.rpc("challenge_answer", { chid: id, p_choice: choice, p_answer: answer })); await reload(); }, "Answer locked in. Good luck!");
  body.onclick = (e) => {
    const b = e.target.closest("[data-chb]");
    if (b) { chBoard = b.dataset.chb; return reload(); }
    const o = e.target.closest("[data-choose]");
    if (o) {
      const [id, i] = o.dataset.choose.split(":").map(Number), c = list.find((x) => x.id === id);
      if (confirm(`Your answer: ${letter(i)}. ${c.options[i]}\nYou can't change it after this.`)) send(o, id, i, null);
    }
  };
  body.querySelectorAll("[data-short]").forEach((f) => f.addEventListener("submit", (e) => {
    e.preventDefault();
    const v = f.elements.v.value.trim();
    if (!v) return toast("Write your answer first.", "error");
    if (confirm(`Your answer: ${v}\nYou can't change it after this.`)) send(e.submitter, Number(f.dataset.short), null, v);
  }));
}

// =====================================================================
// 3. The lab: builds and equipment
// =====================================================================
export const REQ_CHIP = { pending: ["pending", "Waiting"], approved: ["ok", "Approved"], declined: ["off", "Declined"], returned: ["", "Returned"], cancelled: ["", "Cancelled"] };
export const buildReady = (b) => (b.parts ?? []).every((p) => p.have >= p.qty);
export function buildHTML(b, tools = "") {
  const ready = buildReady(b), missing = b.parts.filter((p) => p.have < p.qty);
  return `<article class="panel k-card lab-build ${ready ? "ready" : ""}">
    <div class="k-chips">${b.status === "pending" ? `<span class="chip pending">Waiting</span>` : ""}<span class="chip ${ready ? "ok" : "gold"}">${ready ? `${icon("check", 13)} We can build this now` : `${plural(missing.length, "part")} missing`}</span></div>
    <h3>${esc(b.title)}</h3>${b.description ? `<p class="k-body">${nl(b.description)}</p>` : ""}
    <ul class="lab-parts">${b.parts.map((p) => `<li class="${p.have >= p.qty ? "have" : "need"}">${icon(p.have >= p.qty ? "check" : "x", 14)} <span>${esc(p.name)}</span><b>${p.have >= p.qty ? `× ${p.qty}` : `${p.have} of ${p.qty}`}</b></li>`).join("")}</ul>
    ${b.author ? `<p class="k-by">Idea by ${esc(b.author)}</p>` : ""}${tools}
  </article>`;
}
export async function showLab(body, ctx) {
  const { club, isMember } = ctx;
  body.innerHTML = `<p class="loading">Loading the lab…</p>`;
  const [sRes, bRes, rRes] = await Promise.all([sb.rpc("lab_stock", { cid: club.id }), sb.rpc("lab_builds_feed", { cid: club.id }), isMember ? sb.rpc("my_lab_requests", { cid: club.id }) : { data: [] }]);
  if (sRes.error) { body.innerHTML = panelEmpty("Could not load the lab."); return showError(sRes.error, "Could not load the lab."); }
  const stock = sRes.data ?? [], builds = (bRes.data ?? []).map((b) => ({ ...b, parts: b.parts ?? [] })), reqs = rRes.data ?? [];
  const reload = () => showLab(body, ctx);
  const cats = [...new Set(stock.map((i) => i.category || "Other"))];
  body.innerHTML = `
    ${headHTML("The lab", "What we have, what we can build with it, and which parts are still missing.", isMember ? `<button type="button" class="btn primary" data-newb>${icon("plus", 17)} Suggest a build</button>` : "")}
    <div class="stack">
      ${reqs.length ? `<section class="panel"><div class="panel-head" style="margin-bottom:.2rem"><h2>Your requests</h2></div><div class="list">${reqs.map((r) => `<div class="row-item"><div class="who-col"><strong>${r.qty} × ${esc(r.item)}</strong>
        <span>${shortDay(r.need_on)} to ${shortDay(r.back_on)}${r.admin_note ? ` · ${esc(r.admin_note)}` : ""}</span></div><div class="actions"><span class="chip ${REQ_CHIP[r.status][0]}">${REQ_CHIP[r.status][1]}</span>
        ${r.status === "pending" ? `<button type="button" class="btn small ghost" data-cancel="${r.id}">Cancel</button>` : ""}</div></div>`).join("")}</div></section>` : ""}
      <section><div class="section-title"><h2>What can we build?</h2></div>
        ${builds.length ? `<div class="k-grid">${[...builds].sort((a, b) => buildReady(b) - buildReady(a)).map((b) => buildHTML(b, b.mine && b.status === "pending" ? `<div class="k-foot"><button type="button" class="btn small ghost" data-delb="${b.id}">Take back</button></div>` : "")).join("")}</div>`
          : panelEmpty(isMember ? "No build ideas yet. Look at the parts below: what could they become?" : "No build ideas yet.")}</section>
      <section class="panel"><div class="panel-head"><h2>Equipment</h2>${isMember ? "" : `<span class="chip">Members can borrow</span>`}</div>
        ${stock.length ? cats.map((c) => `<h3 class="lab-cat">${esc(c)}</h3><div class="list">${stock.filter((i) => (i.category || "Other") === c).map((i) => `<div class="row-item"><div class="who-col"><strong>${esc(i.name)}</strong><span>${i.free} of ${i.total} free today${i.note ? ` · ${esc(i.note)}` : ""}</span></div>
          <div class="actions"><span class="lab-dots" aria-hidden="true">${Array.from({ length: Math.min(i.total, 8) }, (_, n) => `<i class="${n < Math.round((i.free / i.total) * Math.min(i.total, 8)) ? "on" : ""}"></i>`).join("")}</span>
          ${isMember && i.total ? `<button type="button" class="btn small" data-borrow="${i.id}">Borrow</button>` : ""}</div></div>`).join("")}</div>`).join("") : `<p class="empty">The admin hasn't listed any equipment yet.</p>`}
      </section>
    </div>`;
  body.onclick = (e) => {
    const t = (s) => e.target.closest(s);
    if (t("[data-newb]")) return buildForm(club, stock, reload);
    if (t("[data-cancel]")) return act(t("[data-cancel]"), async () => { await must(sb.rpc("lab_cancel", { rid: Number(t("[data-cancel]").dataset.cancel) })); await reload(); }, "Request cancelled");
    if (t("[data-delb]")) return act(t("[data-delb]"), async () => { await must(sb.rpc("lab_build_decide", { bid: Number(t("[data-delb]").dataset.delb), p_ok: false })); await reload(); }, "Taken back");
    if (t("[data-borrow]")) {
      const i = stock.find((x) => x.id === Number(t("[data-borrow]").dataset.borrow)), today = todayISO();
      return formDialog({
        title: `Borrow ${i.name}`, submitLabel: "Send request", fields: [
          { name: "qty", label: "How many?", type: "number", min: 1, max: i.total, value: 1 },
          { name: "from", label: "From", type: "date", required: true, value: today, min: today, maxDate: addDays(today, 60), half: true },
          { name: "to", label: "Back on", type: "date", required: true, value: addDays(today, 3), min: today, half: true },
          { name: "reason", label: "What for?", max: 300, required: true, minLength: 3, placeholder: "Testing the motor for our car" }],
        onSubmit: async (v) => { await must(sb.rpc("lab_request", { iid: i.id, p_qty: v.qty, p_from: v.from, p_to: v.to, p_reason: v.reason })); toast("Sent. The lab admin will answer you."); reload(); },
      });
    }
  };
}
export function buildForm(club, stock, done, admin = false) {
  const row = () => `<div class="lab-row"><select data-item aria-label="Part"><option value="">Another part…</option>${stock.map((i) => `<option value="${i.id}">${esc(i.name)} (${i.total})</option>`).join("")}</select>
    <input data-name maxlength="80" placeholder="Name of the part" aria-label="Name of the part"><input data-qty type="number" min="1" max="1000" value="1" inputmode="numeric" aria-label="How many"><button type="button" class="icon-btn danger" data-rm aria-label="Remove part">${icon("x", 16)}</button></div>`;
  formDialog({
    title: "Suggest a build", submitLabel: admin ? "Add" : "Send", intro: "List every part it needs. Pick from our lab, or type a part we don't have; the page then shows what is missing.",
    fields: [
      { name: "title", label: "What could we build?", max: 100, required: true, minLength: 3, placeholder: "Line-following car" },
      { name: "description", label: "How would it work?", type: "textarea", max: 1000, rows: 3 },
      { name: "parts", type: "html", html: `<div class="field"><label>Parts</label><div class="lab-rows">${row()}${row()}</div><button type="button" class="btn small" data-addpart>${icon("plus", 15)} Add a part</button></div>` }],
    onReady: (form) => {
      const sync = (r) => { $("[data-name]", r).hidden = !!$("[data-item]", r).value; };
      form.addEventListener("click", (e) => {
        if (e.target.closest("[data-addpart]")) $(".lab-rows", form).insertAdjacentHTML("beforeend", row());
        if (e.target.closest("[data-rm]")) e.target.closest(".lab-row").remove();
      });
      form.addEventListener("change", (e) => { const r = e.target.closest(".lab-row"); if (r) sync(r); });
    },
    onSubmit: async (v, form) => {
      const parts = [...form.querySelectorAll(".lab-row")].map((r) => {
        const qty = Math.round(Number($("[data-qty]", r).value)) || 1, item = $("[data-item]", r).value;
        return item ? { item_id: Number(item), qty } : { name: $("[data-name]", r).value.trim(), qty };
      }).filter((p) => p.item_id || p.name);
      if (!parts.length) throw new Error("Add at least one part.");
      await must(sb.rpc("lab_build_save", { cid: club.id, p_title: v.title, p_description: v.description, p_parts: parts }));
      toast(admin ? "Added" : "Sent. The lab admin will check it.");
      done();
    },
  });
}
