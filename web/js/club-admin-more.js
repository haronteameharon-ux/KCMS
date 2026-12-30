// Admin tools for the Science, Civics, Young Explorer and English clubs:
// projects, challenges, the lab, debates, elections, quotes & rights,
// exploration challenges, words, chain stories and the guessing game.
// Each panel shows only for a login that runs that feature.
import { sb, $, $$, esc, icon, toast, showError, emptyHTML, timeAgo, canRun } from "./core.js";
import { publicUrl } from "./media.js";
import { banBtn } from "./safety.js";
import { nl, plural, isOpen, formDialog, must, act, timeChip, inDays, whenLong, shortDay, todayISO, addDays, publicAt, clock, release, reloadAt } from "./kit.js";
import { loadProjects, projectDialog, projectForm, deleteProject, PROJECT_STAGES, SUBJECTS, letter, buildHTML, buildForm, REQ_CHIP } from "./science.js";
import { peopleHTML, resultHTML, electionState, whoCanVote, electionResultsHTML } from "./civics.js";
import { GUESS_KINDS } from "./english.js";

let club, profile;
const PANELS = [
  ["projects", "projects-admin", loadProjectsAdmin], ["challenges", "challenges-admin", loadChallenges], ["lab", "lab-admin", loadLab],
  ["debates", "debates-admin", loadDebates], ["elections", "elections-admin", loadElections], ["rights", "rights-admin", loadRights],
  ["explore", "explore-admin", loadExplore], ["words", "words-admin", loadWords], ["story", "story-admin", loadStories], ["guessing", "guessing-admin", loadGuessing],
];
export async function initMoreAdmin(theClub, theProfile, mount) {
  club = theClub; profile = theProfile;
  const mine = PANELS.filter(([k]) => canRun(profile, club, k));
  mount.innerHTML = mine.map(([, id]) => `<section class="panel" id="${id}"><p class="loading">Loading…</p></section>`).join("");
  document.addEventListener("kcms-decided", () => mine.filter(([k]) => ["story", "guessing", "rights"].includes(k)).forEach(([, id, load]) => load($(`#${id}`)).catch(() => {})));   // approved from the bell
  await Promise.all(mine.map(async ([, id, load]) => {
    try { await load($(`#${id}`)); } catch (err) { $(`#${id}`).innerHTML = emptyHTML("Could not load this part. Reload the page to try again."); showError(err); }
  }));
}
const head = (title, text, btn = "") => `<div class="panel-head"><h2>${title}</h2><div class="tools">${btn}</div></div><p class="muted small">${text}</p>`;
const addBtn = (label) => `<button type="button" class="btn small primary" data-new>${icon("plus", 15)} ${label}</button>`;
const row = (title, sub, actions, thumb = "") => `<div class="row-item">${thumb}<div class="who-col"><strong>${title}</strong><span>${sub}</span></div><div class="actions">${actions}</div></div>`;
const editBtn = (id) => `<button type="button" class="icon-btn" data-edit="${id}" title="Edit" aria-label="Edit">${icon("edit", 17)}</button>`;
const delBtn = (id) => `<button type="button" class="icon-btn danger" data-del="${id}" title="Delete" aria-label="Delete">${icon("trash", 17)}</button>`;
const timeBtn = (id) => `<button type="button" class="btn small" data-time="${id}">${icon("clock", 15)} Change time</button>`;
// Something a student sent, that waits for the admin.
const checkRow = (title, sub, id, kind, chip = "") => row(title, sub, `${chip}<button type="button" class="btn small primary" data-ok="${id}">${icon("check", 15)} Approve</button><button type="button" class="btn small" data-no="${id}">Don't approve</button>${banBtn(kind, id)}`);
const whyDialog = (title, run) => formDialog({ title, submitLabel: "Don't approve", fields: [{ name: "note", label: "Why not? (only the writer sees this)", max: 200, placeholder: "You can leave this empty" }], onSubmit: async (v) => { await run(v.note); toast("Not approved. The student was told."); } });
// How long a challenge or a game stays: a new closing time, or closed now.
function timeDialog(kind, id, title, closes, done) {
  const left = (d) => { const x = new Date(Date.now() + d * 864e5); return new Date(x - x.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); };
  const form = formDialog({
    title: "How long does it stay?", submitLabel: "Save", intro: esc(title),
    fields: [{ type: "html", name: "quick", html: `<div class="k-chips time-picks">${[[1, "1 day"], [3, "3 days"], [7, "1 week"], [14, "2 weeks"], [30, "1 month"]].map(([d, l]) => `<button type="button" class="chip-btn" data-days="${d}">${l} from now</button>`).join("")}</div>` },
      { name: "closes", label: "Closes", type: "datetime", required: true, value: closes },
      { type: "html", name: "now", html: `<button type="button" class="btn small ghost" data-close-now>${icon("x", 15)} Close it now</button>` }],
    onSubmit: async (v) => { future(v.closes); await must(sb.rpc("challenge_time", { p_kind: kind, p_id: id, p_closes: v.closes })); toast("Time changed"); done(); },
  });
  form.addEventListener("click", (e) => {
    const d = e.target.closest("[data-days]"), now = e.target.closest("[data-close-now]");
    if (d) form.elements.closes.value = left(Number(d.dataset.days));
    if (now && confirm("Close it now? Students can't answer any more.")) act(now, async () => {
      await must(sb.rpc("challenge_time", { p_kind: kind, p_id: id, p_closes: new Date().toISOString() })); await sb.rpc("send_answers"); now.closest("dialog").close(); await done();
    }, "Closed");
  });
}
const listOf = (rows, empty) => `<div class="list">${rows.length ? rows.join("") : emptyHTML(empty)}</div>`;
const future = (iso, what = "The closing time") => { if (!isOpen(iso)) throw new Error(`${what} must be in the future.`); };

// ---------------------------------------------------------------- Projects
async function loadProjectsAdmin(el) {
  const all = await loadProjects(club.id), reload = () => loadProjectsAdmin(el);
  const waiting = all.filter((p) => p.status === "pending"), rest = all.filter((p) => p.status !== "pending");
  const line = (p) => row(esc(p.title), `${esc(p.team)} · ${PROJECT_STAGES.find(([k]) => k === p.stage)[1]}${p.steps.length ? ` · ${p.steps.filter((s) => s.done).length}/${p.steps.length} steps` : ""}`,
    `${p.status === "pending" ? `<button type="button" class="btn small primary" data-ok="${p.id}">${icon("check", 15)} Approve</button><button type="button" class="btn small" data-no="${p.id}">Don't approve</button>` : p.status === "rejected" ? `<span class="chip off">Not approved</span>` : ""}
     <button type="button" class="btn small" data-open-p="${p.id}">Open</button>${delBtn(p.id)}`,
    p.photo_thumb_path ? `<span class="story-thumb"><img src="${esc(publicUrl(p.photo_thumb_path))}" alt="" loading="lazy"></span>` : "");
  el.innerHTML = `${head("Projects", "Members register projects here. After you approve one, its owner and teammates tick off steps and write progress notes. They can't change the title, text or photo any more; only you can.", addBtn("New project"))}
    ${waiting.length ? `<h3 class="k-sub">To check (${waiting.length})</h3>${listOf(waiting.map(line), "")}<h3 class="k-sub">All projects</h3>` : ""}${listOf(rest.map(line), "No projects yet.")}`;
  el.onclick = (e) => {
    const t = (s) => e.target.closest(s), find = (id) => all.find((p) => p.id === Number(id)), ctx = { club, profile };
    if (t("[data-new]")) return projectForm(ctx, null, reload);
    if (t("[data-open-p]")) return projectDialog(find(t("[data-open-p]").dataset.openP), ctx, true, reload);
    if (t("[data-del]")) return deleteProject(find(t("[data-del]").dataset.del), t("[data-del]"), reload);
    if (t("[data-ok]")) return act(t("[data-ok]"), async () => { await must(sb.from("projects").update({ status: "approved" }).eq("id", t("[data-ok]").dataset.ok)); await reload(); }, "Approved. The team gets a notification.");
    if (t("[data-no]")) return formDialog({ title: "Don't approve", submitLabel: "Send", fields: [{ name: "note", label: "What should they change?", type: "textarea", rows: 3, max: 300, required: true, minLength: 3 }],
      onSubmit: async (v) => { await must(sb.from("projects").update({ status: "rejected", admin_note: v.note }).eq("id", t("[data-no]").dataset.no)); toast("Sent to the team"); reload(); } });
  };
}

// ---------------------------------------------------------------- Weekly challenges
async function loadChallenges(el) {
  const list = await must(sb.rpc("challenges_feed", { cid: club.id })), reload = () => loadChallenges(el);
  el.innerHTML = `${head("Weekly challenges", "Multiple choice or a short answer. The system marks the answers; everyone who tried gets the solution in a notification when it closes. You decide how long it stays.", addBtn("New challenge"))}
    ${listOf(list.map((c) => row(esc(c.title), `${SUBJECTS.find(([k]) => k === c.subject)[1]} · ${plural(c.points, "point")} · ${plural(c.tries, "answer")}, ${c.right_count} right · Answer: ${esc(c.options.length ? `${letter(c.correct)}. ${c.options[c.correct]}` : c.accepted[0])}`,
      `${timeChip(c.closes_at)}${isOpen(c.closes_at) ? timeBtn(c.id) : ""}${Number(c.tries) ? "" : editBtn(c.id)}${delBtn(c.id)}`)), "No challenges yet. One good puzzle a week is enough.")}`;
  el.onclick = (e) => {
    const t = (s) => e.target.closest(s);
    if (t("[data-new]")) return challengeForm(null, reload);
    if (t("[data-time]")) { const c = list.find((x) => x.id === Number(t("[data-time]").dataset.time)); return timeDialog("science", c.id, c.title, c.closes_at, reload); }
    if (t("[data-edit]")) return challengeForm(list.find((c) => c.id === Number(t("[data-edit]").dataset.edit)), reload);
    if (t("[data-del]") && confirm("Delete this challenge with its answers and points?")) act(t("[data-del]"), async () => { await must(sb.rpc("challenge_delete", { chid: Number(t("[data-del]").dataset.del) })); await reload(); }, "Deleted");
  };
}
function challengeForm(c, done) {
  const mc = c ? c.options.length > 0 : true;
  formDialog({
    title: c ? "Edit challenge" : "New challenge", submitLabel: c ? "Save" : "Start",
    fields: [
      { name: "title", label: "Title", max: 100, required: true, minLength: 3, value: c?.title, placeholder: "The two trains" },
      { name: "subject", label: "Subject", type: "select", options: SUBJECTS, value: c?.subject, half: true },
      { name: "points", label: "Points (1 to 5)", type: "number", min: 1, max: 5, value: c?.points ?? 1, half: true },
      { name: "question", label: "Question", type: "textarea", rows: 4, max: 1500, required: true, minLength: 5, value: c?.question },
      { name: "kind", label: "How do students answer?", type: "select", value: mc ? "mc" : "short", options: [["mc", "Multiple choice"], ["short", "They type a short answer"]] },
      { name: "opts", type: "html", html: `<div class="field" data-mc><label>Answers <span class="muted">(2 to 5; mark the right one)</span></label>${[0, 1, 2, 3, 4].map((i) => `<div class="ch-optrow"><input type="radio" name="right" value="${i}" ${(c?.correct ?? 0) === i ? "checked" : ""} aria-label="Answer ${letter(i)} is right"><span>${letter(i)}</span><input data-opt maxlength="160" value="${esc(c?.options[i] ?? "")}" aria-label="Answer ${letter(i)}"></div>`).join("")}</div>
        <div class="field" data-short><label for="ch-acc">Right answer</label><input id="ch-acc" data-acc maxlength="300" value="${esc((c?.accepted ?? []).join(" | "))}" placeholder="12 m/s | 12"><p class="hint">Write other forms you accept with | between them. Capitals, spaces and 12 or 12.0 don't matter.</p></div>` },
      { name: "solution", label: "Explain the solution", type: "textarea", rows: 4, max: 2000, value: c?.solution },
      { name: "closes", label: "Closes", type: "datetime", required: true, value: c?.closes_at ?? inDays(7) }],
    onReady: (form) => { const sync = () => { const m = form.elements.kind.value === "mc"; $("[data-mc]", form).hidden = !m; $("[data-short]", form).hidden = m; }; form.elements.kind.addEventListener("change", sync); sync(); },
    onSubmit: async (v, form) => {
      future(v.closes);
      const isMc = v.kind === "mc", raw = $$("[data-opt]", form).map((i) => i.value.trim()), right = Number(form.elements.right.value);
      const options = raw.filter(Boolean);
      if (isMc && options.length < 2) throw new Error("Write at least 2 answers.");
      if (isMc && !raw[right]) throw new Error("The answer you marked as right is empty.");
      if (isMc && new Set(options).size < options.length) throw new Error("Two answers are the same.");
      await must(sb.rpc("challenge_save", { cid: club.id, chid: c?.id ?? null, p_subject: v.subject, p_title: v.title, p_question: v.question, p_options: isMc ? options : [], p_points: v.points, p_closes: v.closes,
        p_correct: isMc ? options.indexOf(raw[right]) : null, p_accepted: isMc ? [] : $("[data-acc]", form).value.split("|").map((x) => x.trim()).filter(Boolean), p_solution: v.solution }));
      toast(c ? "Saved" : "Challenge started. Members get a notification."); done();
    },
  });
}

// ---------------------------------------------------------------- The lab
async function loadLab(el) {
  const [stock, builds, reqs] = await Promise.all([must(sb.rpc("lab_stock", { cid: club.id })), must(sb.rpc("lab_builds_feed", { cid: club.id })), must(sb.rpc("lab_requests_admin", { cid: club.id }))]);
  const reload = () => loadLab(el), openReqs = reqs.filter((r) => ["pending", "approved"].includes(r.status)), old = reqs.filter((r) => !openReqs.includes(r));
  const req = (r) => row(`${r.qty} × ${esc(r.item)}`, `${esc(r.who)}${r.grade ? ` (${esc(r.grade)})` : ""} · ${shortDay(r.need_on)} to ${shortDay(r.back_on)} · ${esc(r.reason)}`,
    r.status === "pending" ? `<span class="chip ${r.free >= r.qty ? "ok" : "off"}">${r.free} free then</span><button type="button" class="btn small primary" data-yes="${r.id}" ${r.free >= r.qty ? "" : "disabled"}>Approve</button><button type="button" class="btn small" data-nope="${r.id}">Decline</button>`
      : r.status === "approved" ? `${r.late ? `<span class="chip off">Late</span>` : `<span class="chip ok">Out</span>`}<button type="button" class="btn small" data-back="${r.id}">It's back</button>` : `<span class="chip ${REQ_CHIP[r.status][0]}">${REQ_CHIP[r.status][1]}</span>`);
  el.innerHTML = `${head("The lab", "List the equipment and parts once. Members ask to borrow, and the build ideas always show what is missing.", `<button type="button" class="btn small" data-newb>${icon("plus", 15)} Build idea</button>${addBtn("Equipment")}`)}
    <h3 class="k-sub">Requests</h3>${listOf(openReqs.map(req), "Nobody is waiting.")}
    ${old.length ? `<details class="k-old"><summary>Earlier requests (${old.length})</summary>${listOf(old.map(req), "")}</details>` : ""}
    <h3 class="k-sub">Build ideas</h3>${builds.length ? `<div class="k-grid">${builds.map((b) => buildHTML({ ...b, parts: b.parts ?? [] }, `<div class="k-foot">${b.status === "pending" ? `<button type="button" class="btn small primary" data-okb="${b.id}">Approve</button>` : ""}<button type="button" class="btn small ghost" data-delb="${b.id}">Delete</button></div>`)).join("")}</div>` : emptyHTML("No build ideas yet.")}
    <h3 class="k-sub">Equipment and parts</h3>${listOf(stock.map((i) => row(esc(i.name), `${i.category ? `${esc(i.category)} · ` : ""}${i.free} of ${i.total} free today${i.note ? ` · ${esc(i.note)}` : ""}`, editBtn(i.id) + delBtn(i.id))), "Nothing listed yet. Start with what is on the shelf.")}`;
  const itemForm = (i) => formDialog({
    title: i ? "Edit equipment" : "Add equipment", submitLabel: i ? "Save" : "Add", fields: [
      { name: "name", label: "Name", max: 80, required: true, minLength: 2, value: i?.name, placeholder: "Arduino Uno" },
      { name: "category", label: "Group", max: 40, half: true, value: i?.category, placeholder: "Electronics" }, { name: "total", label: "How many do we have?", type: "number", min: 0, max: 10000, value: i?.total ?? 1, half: true },
      { name: "note", label: "Note", max: 200, value: i?.note, placeholder: "Use only with a teacher" }],
    onSubmit: async (v) => { await must(i ? sb.from("lab_items").update(v).eq("id", i.id) : sb.from("lab_items").insert({ ...v, club_id: club.id })); toast(i ? "Saved" : "Added"); reload(); },
  });
  const decide = (btn, id, status, note = "") => act(btn, async () => { await must(sb.rpc("lab_decide", { rid: Number(id), p_status: status, p_note: note })); await reload(); }, status === "returned" ? "Marked as returned" : "Approved. The student gets a notification.");
  el.onclick = (e) => {
    const t = (s) => e.target.closest(s);
    if (t("[data-newb]")) return buildForm(club, stock, reload, true);
    if (t("[data-new]")) return itemForm(null);
    if (t("[data-edit]")) return itemForm(stock.find((i) => i.id === Number(t("[data-edit]").dataset.edit)));
    if (t("[data-del]") && confirm("Delete this from the list? Its requests go too.")) return act(t("[data-del]"), async () => { await must(sb.from("lab_items").delete().eq("id", t("[data-del]").dataset.del)); await reload(); }, "Deleted");
    if (t("[data-yes]")) return decide(t("[data-yes]"), t("[data-yes]").dataset.yes, "approved");
    if (t("[data-back]")) return decide(t("[data-back]"), t("[data-back]").dataset.back, "returned");
    if (t("[data-nope]")) return formDialog({ title: "Decline request", submitLabel: "Decline", fields: [{ name: "note", label: "Reason", max: 300, placeholder: "It's needed for a class that day" }],
      onSubmit: async (v) => { await must(sb.rpc("lab_decide", { rid: Number(t("[data-nope]").dataset.nope), p_status: "declined", p_note: v.note })); toast("Declined"); reload(); } });
    if (t("[data-okb]") || (t("[data-delb]") && confirm("Delete this build idea?"))) { const b = t("[data-okb]") ?? t("[data-delb]"), ok = !!t("[data-okb]"); return act(b, async () => { await must(sb.rpc("lab_build_decide", { bid: Number(b.dataset.okb ?? b.dataset.delb), p_ok: ok })); await reload(); }, ok ? "Approved" : "Deleted"); }
  };
}

// ---------------------------------------------------------------- Debates
async function loadDebates(el) {
  const list = await must(sb.rpc("debates_feed", { cid: club.id })), reload = () => loadDebates(el);
  const step = { signup: ["The speeches are over: open the second vote", "after"], after: ["Close the vote and show the result", "done"] };
  el.innerHTML = `${head("Debates", "Students sign up and vote. After the speeches, open the second vote; then close it, and the page shows which side changed more minds.", addBtn("New debate"))}
    ${list.length ? list.map((d) => `<article class="db-admin"><div class="k-chips"><span class="chip">${whenLong(d.starts_at)}</span><span class="chip">${plural(d.votes, "vote")}</span></div><h3>${esc(d.motion)}</h3>${peopleHTML(d, true)}
      ${d.phase === "done" ? resultHTML(d) : `<button type="button" class="btn small primary" data-step="${d.id}">${step[d.phase][0]}</button>`}
      <div class="k-foot">${d.phase === "done" ? `<button type="button" class="btn small" data-best="${d.id}">${d.best_speaker ? "Change best speaker" : "Name the best speaker"}</button>` : ""}${editBtn(d.id)}${delBtn(d.id)}</div></article>`).join("") : emptyHTML("No debates yet.")}`;
  const form = (d) => formDialog({
    title: d ? "Edit debate" : "New debate", submitLabel: d ? "Save" : "Announce", fields: [
      { name: "motion", label: "Motion", max: 200, required: true, minLength: 8, value: d?.motion, placeholder: "Phones should be allowed at school", hint: "One clear sentence people can agree or disagree with." },
      { name: "background", label: "Background", type: "textarea", rows: 3, max: 1500, value: d?.background },
      { name: "starts_at", label: "When", type: "datetime", required: true, value: d?.starts_at ?? inDays(7, 16), half: true }, { name: "place", label: "Where", max: 80, value: d?.place, half: true, placeholder: "Main hall" },
      { name: "seats", label: "Speakers on each side", type: "number", min: 1, max: 10, value: d?.seats ?? 3 }],
    onSubmit: async (v) => { if (!d) future(v.starts_at, "The debate"); await must(d ? sb.from("debates").update(v).eq("id", d.id) : sb.from("debates").insert({ ...v, club_id: club.id })); toast(d ? "Saved" : "Announced. Members get a notification."); reload(); },
  });
  el.onclick = (e) => {
    const t = (s) => e.target.closest(s), find = (id) => list.find((d) => d.id === Number(id));
    if (t("[data-new]")) return form(null);
    if (t("[data-edit]")) return form(find(t("[data-edit]").dataset.edit));
    if (t("[data-step]")) { const d = find(t("[data-step]").dataset.step), to = step[d.phase][1];
      if (!confirm(to === "after" ? "Close sign-up and open the second vote?" : "Close the vote? The result is shown to everyone.")) return;
      return act(t("[data-step]"), async () => { await must(sb.from("debates").update({ phase: to }).eq("id", d.id)); await reload(); }, "Done"); }
    if (t("[data-best]")) { const d = find(t("[data-best]").dataset.best), sp = d.people.filter((p) => ["for", "against"].includes(p.role));
      return formDialog({ title: "Best speaker", fields: [sp.length ? { name: "best", label: "Speaker", type: "select", value: d.best_speaker, options: [["", "Nobody"], ...sp.map((p) => [p.name, p.name])] } : { name: "best", label: "Name", max: 80, value: d.best_speaker }],
        onSubmit: async (v) => { await must(sb.from("debates").update({ best_speaker: v.best }).eq("id", d.id)); toast("Saved"); reload(); } }); }
    if (t("[data-rm-person]")) { const [did, uid] = t("[data-rm-person]").dataset.rmPerson.split(":"); if (!confirm("Remove this person from the debate?")) return; return act(t("[data-rm-person]"), async () => { await must(sb.rpc("debate_remove", { did: Number(did), p_user: uid })); await reload(); }, "Removed"); }
    if (t("[data-del]") && confirm("Delete this debate with its votes?")) act(t("[data-del]"), async () => { await must(sb.from("debates").delete().eq("id", t("[data-del]").dataset.del)); await reload(); }, "Deleted");
  };
}

// ---------------------------------------------------------------- Elections
async function loadElections(el) {
  const list = (await must(sb.rpc("elections_feed", { cid: club.id }))).map((e) => ({ ...e, positions: e.positions ?? [] })), reload = () => loadElections(el);
  el.innerHTML = `${head("Elections", "You choose the candidates and write about them; students read and vote. Ballots are secret: no counts until voting closes, and never who chose whom. Positions and candidates lock when voting opens.", addBtn("New election"))}
    ${list.length ? list.map((e) => { const st = electionState(e);
      return `<article class="db-admin"><div class="k-chips"><span class="chip ${st === "open" ? "ok" : st === "soon" ? "gold" : ""}">${st === "open" ? "Voting is open" : st === "soon" ? `Opens ${whenLong(e.opens_at)}` : "Finished"}</span><span class="chip">${st === "over" ? "Closed" : "Closes"} ${whenLong(e.closes_at)}</span><span class="chip">${esc(whoCanVote(e))}</span><span class="chip">${plural(e.turnout, "student")} voted</span></div>
        <h3>${esc(e.title)}</h3>${st === "over" ? electionResultsHTML(e) : e.positions.map((p) => `<section class="el-pos"><h4>${esc(p.title)}${p.seats > 1 ? ` <small>${p.seats} seats</small>` : ""}</h4>${p.candidates.length ? `<ul class="el-cands">${p.candidates.map((c) => `<li><b>${esc(c.name)}</b> <small class="muted">${esc(c.grade)}</small>${c.manifesto ? `<p>${nl(c.manifesto)}</p>` : ""}
          ${st === "soon" ? `<span class="db-btns"><button type="button" class="btn small" data-cand="${e.id}:${p.id}:${c.id}">Edit</button><button type="button" class="btn small ghost" data-rm-cand="${c.id}">Remove</button></span>` : ""}</li>`).join("")}</ul>` : `<p class="muted small">No candidates yet.</p>`}
          ${st === "soon" ? `<button type="button" class="btn small" data-cand="${e.id}:${p.id}:">${icon("plus", 15)} Add a candidate</button>` : ""}</section>`).join("")}
        <div class="k-foot">${st !== "over" ? editBtn(e.id) : ""}${delBtn(e.id)}</div></article>`; }).join("") : emptyHTML("No elections yet.")}`;
  const candForm = (e, posId, c) => formDialog({
    title: c ? "Edit candidate" : "Add a candidate", submitLabel: c ? "Save" : "Add", intro: "Words only, no photo. Students see the name, the grade and the text.", fields: [
      ...(e.positions.length > 1 ? [{ name: "pos", label: "Position", type: "select", options: e.positions.map((p) => [p.id, p.title]), value: posId }] : []),
      { name: "name", label: "Full name", max: 80, required: true, minLength: 2, value: c?.name, half: true }, { name: "grade", label: "Grade", max: 10, value: c?.grade, half: true, placeholder: "11A" },
      { name: "text", label: "What will they do if they are elected?", type: "textarea", rows: 6, max: 1200, required: true, minLength: 10, value: c?.manifesto },
      { name: "username", label: c ? "Username (only to change it)" : "Username", max: 40, placeholder: "sara.h", hint: "The student gets a notification that they are a candidate." }],
    onSubmit: async (v) => { await must(sb.rpc("candidate_save", { pos_id: Number(v.pos ?? posId), cand_id: c?.id ?? null, p_name: v.name, p_grade: v.grade, p_text: v.text, p_username: v.username })); toast(c ? "Saved" : "Candidate added"); reload(); },
  });
  el.onclick = (ev) => {
    const t = (s) => ev.target.closest(s);
    if (t("[data-new]")) return electionForm(null, reload);
    if (t("[data-edit]")) return electionForm(list.find((e) => e.id === Number(t("[data-edit]").dataset.edit)), reload);
    if (t("[data-cand]")) { const [eid, pid, cid] = t("[data-cand]").dataset.cand.split(":"), e = list.find((x) => x.id === Number(eid)); return candForm(e, Number(pid), cid ? e.positions.flatMap((p) => p.candidates).find((c) => c.id === Number(cid)) : null); }
    if (t("[data-rm-cand]") && confirm("Remove this candidate?")) return act(t("[data-rm-cand]"), async () => { await must(sb.rpc("candidate_delete", { cand_id: Number(t("[data-rm-cand]").dataset.rmCand) })); await reload(); }, "Removed");
    if (t("[data-del]")) { const e = list.find((x) => x.id === Number(t("[data-del]").dataset.del));
      if (!confirm(`Delete "${e.title}"${Number(e.turnout) ? ` and its ${plural(e.turnout, "ballot")}` : ""}? This can't be undone.`)) return;
      return act(t("[data-del]"), async () => { await must(sb.rpc("election_delete", { eid: e.id })); await reload(); }, "Deleted"); }
  };
}
function electionForm(e, done) {
  const started = e && electionState(e) === "open";
  const posRow = (p) => `<div class="ch-optrow el-prow"><input data-pt maxlength="80" value="${esc(p?.title ?? "")}" placeholder="President" aria-label="Position" data-id="${p?.id ?? ""}"><input data-ps type="number" min="1" max="10" value="${p?.seats ?? 1}" aria-label="Seats" title="Seats"><button type="button" class="icon-btn danger" data-rmp aria-label="Remove position">${icon("x", 16)}</button></div>`;
  formDialog({
    title: e ? "Edit election" : "New election", submitLabel: e ? "Save" : "Announce", intro: started ? "Voting has started, so you can only change the text or give more time." : "After you announce it, add the candidates. Leave a few days so students can read about them.",
    fields: [
      ...(started ? [] : [{ name: "title", label: "Name", max: 120, required: true, minLength: 4, value: e?.title, placeholder: "Student council 2027" }]),
      { name: "description", label: "What is it for?", type: "textarea", rows: 3, max: 1500, value: e?.description },
      ...(started ? [] : [{ name: "audience", label: "Who votes?", type: "select", value: e?.audience ?? "school", options: [["school", "All students"], ["members", "Members of this club"]], half: true },
        { name: "grades", label: "Only these grades", max: 120, value: e?.grades.join(", "), half: true, placeholder: "9, 10 or 10A", hint: "Leave empty for every grade." },
        { name: "opens", label: "Voting opens", type: "datetime", required: true, value: e?.opens_at ?? inDays(7, 8), half: true }]),
      { name: "closes", label: "Voting closes", type: "datetime", required: true, value: e?.closes_at ?? inDays(8, 17), half: !started },
      ...(started ? [] : [{ name: "pos", type: "html", html: `<div class="field"><label>Positions and seats</label><div data-pos>${(e?.positions.length ? e.positions : [null]).map(posRow).join("")}</div><button type="button" class="btn small" data-addp>${icon("plus", 15)} Add a position</button><p class="hint">Seats is how many people win. For separate girls' and boys' places, make two positions.</p></div>` }])],
    onReady: (form) => form.addEventListener("click", (ev) => { if (ev.target.closest("[data-addp]")) $("[data-pos]", form).insertAdjacentHTML("beforeend", posRow(null)); if (ev.target.closest("[data-rmp]")) ev.target.closest(".el-prow").remove(); }),
    onSubmit: async (v, form) => {
      const positions = $$(".el-prow", form).map((r) => ({ id: $("[data-pt]", r).dataset.id || null, title: $("[data-pt]", r).value.trim(), seats: Math.round(Number($("[data-ps]", r).value)) || 1 })).filter((p) => p.title);
      if (!started && !positions.length) throw new Error("Add at least one position.");
      await must(sb.rpc("election_save", { cid: club.id, eid: e?.id ?? null, p_title: v.title ?? e.title, p_description: v.description, p_audience: v.audience ?? e.audience,
        p_grades: started ? e.grades : v.grades.split(",").map((g) => g.trim()).filter(Boolean), p_opens: v.opens ?? e.opens_at, p_closes: v.closes, p_positions: positions }));
      toast(e ? "Saved" : "Announced. Now add the candidates."); done();
    },
  });
}

// ---------------------------------------------------------------- Quotes & rights
async function loadRights(el) {
  const [list, sent] = await Promise.all([must(sb.from("civics_cards").select("*").eq("club_id", club.id).order("kind").order("id")), must(sb.rpc("quotes_to_check", { cid: club.id }))]), reload = () => loadRights(el);
  el.innerHTML = `${head("Quotes & rights", "Quotes take turns, one a day. Always name where a quote or a right comes from, and check it before you post.", addBtn("New card"))}
    ${sent.length ? `<div class="quotes-in"><h3>Quotes from students <span class="chip pending">${sent.length} to check</span></h3>${listOf(sent.map((q) => row(`“${esc(q.body)}”`, `${esc(q.source)}<br>Sent by ${esc(q.author)} (${esc(q.username)}${q.grade ? `, Grade ${esc(q.grade)}` : ""}) · ${timeAgo(q.created_at)}`,
      `<button type="button" class="btn small primary" data-q-ok="${q.id}">${icon("check", 15)} Approve</button><button type="button" class="btn small" data-q-no="${q.id}">Don't approve</button><button type="button" class="icon-btn" data-q-fix="${q.id}" title="Correct it, then approve" aria-label="Correct it, then approve">${icon("edit", 17)}</button>${banBtn("quote", q.id)}`)), "")}</div>` : ""}
    ${listOf(list.map((c) => row(esc(c.kind === "quote" ? c.body : c.title), `${c.kind === "quote" ? "Quote" : "Right"}${c.source ? ` · ${esc(c.source)}` : ""}`, editBtn(c.id) + delBtn(c.id))), "No cards yet.")}`;
  const form = (c) => formDialog({
    title: c ? "Edit card" : "New card", fields: [
      ...(c ? [] : [{ name: "kind", label: "Kind", type: "select", options: [["quote", "Quote"], ["right", "Right"]] }]),
      ...(c?.kind === "quote" ? [] : [{ name: "title", label: "Title (for a right)", max: 100, value: c?.title, placeholder: "You have the right to education" }]),
      { name: "body", label: "Text", type: "textarea", max: 1200, required: true, minLength: 3, value: c?.body }, { name: "source", label: "Who said it, or which article", max: 150, required: true, value: c?.source }],
    onSubmit: async (v) => { if ((c?.kind ?? v.kind) === "right" && !v.title) throw new Error("A right needs a title."); await must(c ? sb.from("civics_cards").update(v).eq("id", c.id) : sb.from("civics_cards").insert({ ...v, club_id: club.id })); toast("Saved"); reload(); },
  });
  simpleClicks(el, list, form, "civics_cards", reload);
  const others = el.onclick;
  el.onclick = (e) => {
    const b = e.target.closest("[data-q-ok], [data-q-no], [data-q-fix]"); if (!b) return others(e);
    const id = Number(b.dataset.qOk ?? b.dataset.qNo ?? b.dataset.qFix), q = sent.find((x) => x.id === id);
    const decide = (v) => must(sb.rpc("quote_decide", { qid: id, ...v }));
    if (b.dataset.qOk) return act(b, async () => { await decide({ p_ok: true }); await reload(); }, "Approved. The student gets a notification.");
    if (b.dataset.qFix) return formDialog({ title: "Correct it, then approve", submitLabel: "Approve", fields: [{ name: "body", label: "The quote", type: "textarea", rows: 4, max: 500, required: true, minLength: 3, value: q.body }, { name: "source", label: "Who said or wrote it?", max: 150, required: true, minLength: 2, value: q.source }],
      onSubmit: async (v) => { await decide({ p_ok: true, p_body: v.body, p_source: v.source }); toast("Approved. The student gets a notification."); reload(); } });
    return formDialog({ title: "Don't approve this quote?", submitLabel: "Don't approve", intro: "The student who sent it is told.", fields: [{ name: "note", label: "Why?", max: 200, placeholder: "We can't find who said it" }],
      onSubmit: async (v) => { await decide({ p_ok: false, p_note: v.note }); toast("Not approved. The student was told."); reload(); } });
  };
}
function simpleClicks(el, list, form, table, reload, warn = "Delete this?") {
  el.onclick = (e) => {
    const t = (s) => e.target.closest(s);
    if (t("[data-new]")) return form(null);
    if (t("[data-edit]")) return form(list.find((x) => x.id === Number(t("[data-edit]").dataset.edit)));
    if (t("[data-del]") && confirm(warn)) act(t("[data-del]"), async () => { await must(sb.from(table).delete().eq("id", t("[data-del]").dataset.del)); await reload(); }, "Deleted");
  };
}

// ---------------------------------------------------------------- Exploration challenges
async function loadExplore(el) {
  const [list, counts] = await Promise.all([must(sb.from("explore_challenges").select("*").eq("club_id", club.id).order("closes_at", { ascending: false })), must(sb.rpc("explore_counts", { cid: club.id }))]);
  const found = new Map(counts.map((c) => [c.challenge_id, c.found])), reload = () => loadExplore(el);
  el.innerHTML = `${head("Exploration challenges", "Write a clue, students send a photo as proof, and you approve it in the list of what students sent. You decide how long it stays: press Edit to change the time.", addBtn("New challenge"))}
    ${listOf(list.map((c) => row(esc(c.title), `${plural(c.points, "point")} · ${found.get(c.id) ?? 0} found it · ${esc(c.clue.slice(0, 90))}`, timeChip(c.closes_at) + editBtn(c.id) + delBtn(c.id))), "No challenges yet. Try: find the oldest tree, a bird's nest, three kinds of leaves.")}`;
  simpleClicks(el, list, (c) => formDialog({
    title: c ? "Edit challenge" : "New challenge", submitLabel: c ? "Save" : "Start", fields: [
      { name: "title", label: "Title", max: 100, required: true, minLength: 3, value: c?.title, placeholder: "The tree older than the school" },
      { name: "clue", label: "Clue", type: "textarea", rows: 4, max: 1000, required: true, minLength: 5, value: c?.clue, hint: "Keep it on campus and safe: no roofs, wells or roads." },
      { name: "points", label: "Points (1 to 10)", type: "number", min: 1, max: 10, value: c?.points ?? 2, half: true }, { name: "closes_at", label: "Closes", type: "datetime", required: true, value: c?.closes_at ?? inDays(7), half: true },
      { name: "needs_photo", type: "check", label: "A photo is needed as proof", value: c?.needs_photo ?? true }],
    onSubmit: async (v) => { if (!c) future(v.closes_at); await must(c ? sb.from("explore_challenges").update(v).eq("id", c.id) : sb.from("explore_challenges").insert({ ...v, club_id: club.id })); toast(c ? "Saved" : "Started. Members get a notification."); reload(); },
  }), "explore_challenges", reload, "Delete this challenge with all its proofs, photos and points?");
}

// ---------------------------------------------------------------- Words
async function loadWords(el) {
  const list = await must(sb.from("words").select("*").eq("club_id", club.id).order("show_on", { ascending: false })), reload = () => loadWords(el), today = todayISO();
  const coming = list.filter((w) => w.show_on > today).reverse(), past = list.filter((w) => w.show_on <= today), lastDay = list[0]?.show_on;
  const nextFree = () => { const used = new Set(list.map((w) => w.show_on)); let d = today; while (used.has(d)) d = addDays(d, 1); return d; };
  const line = (w) => row(esc(w.word), `${shortDay(w.show_on)}${w.show_on === today ? " (today)" : ""} · ${esc(w.meaning)}`, editBtn(w.id) + delBtn(w.id));
  el.innerHTML = `${head("Word of the day", coming.length ? `${plural(coming.length, "word")} ready, up to ${shortDay(lastDay)}. Students see each word from its own day on and only read it.` : "No words are ready for the next days. Add a few now and they appear by themselves.", `<button type="button" class="btn small" data-many>Add many</button>${addBtn("New word")}`)}
    ${listOf(coming.map(line), "Nothing ready yet.")}${past.length ? `<details class="k-old"><summary>Shown already (${past.length})</summary>${listOf(past.map(line), "")}</details>` : ""}`;
  const form = (w) => formDialog({
    title: w ? "Edit word" : "New word", fields: [
      { name: "word", label: "Word", max: 40, required: true, value: w?.word, half: true }, { name: "show_on", label: "Day", type: "date", required: true, value: w?.show_on ?? nextFree(), half: true },
      { name: "part", label: "Part of speech", type: "select", value: w?.part, half: true, options: [["", "Choose"], ["noun", "Noun"], ["verb", "Verb"], ["adjective", "Adjective"], ["adverb", "Adverb"], ["phrase", "Phrase"], ["idiom", "Idiom"]] },
      { name: "say", label: "How to say it", max: 60, value: w?.say, half: true, placeholder: "kun-SID-er" },
      { name: "meaning", label: "Meaning", max: 300, required: true, minLength: 2, value: w?.meaning }, { name: "example", label: "Sample sentences", type: "textarea", rows: 4, max: 600, value: w?.example, placeholder: "He considered the offer for a week.\nPlease consider my idea.", hint: "One sentence on each line. Two or three are enough." }, { name: "tigrigna", label: "In Tigrigna", max: 60, value: w?.tigrigna, placeholder: "ትርጉም" }],
    onSubmit: async (v) => { try { await must(w ? sb.from("words").update(v).eq("id", w.id) : sb.from("words").insert({ ...v, club_id: club.id })); } catch (err) { throw err.code === "23505" ? new Error("That day already has a word. Pick another day.") : err; } toast("Saved"); reload(); },
  });
  simpleClicks(el, list, form, "words", reload, "Delete this word?");
  const base = el.onclick;
  el.onclick = (e) => {
    if (!e.target.closest("[data-many]")) return base(e);
    formDialog({
      title: "Add many words", submitLabel: "Add them", intro: "One word per line: word | meaning | sample sentence. For more sample sentences, add another | after each one. They fill the next free days in this order.",
      fields: [{ name: "lines", label: "Words", type: "textarea", rows: 9, max: 8000, required: true, placeholder: "brave | not afraid of danger | The brave girl spoke first.\nborrow | to take and give back later | Can I borrow your pen?" }],
      onSubmit: async (v) => {
        const used = new Set(list.map((w) => w.show_on)); let d = today;
        const rows = v.lines.split("\n").map((l) => l.trim()).filter(Boolean).map((l, i) => {
          const [word, meaning, ...more] = l.split("|").map((x) => x.trim()), example = more.filter(Boolean).join("\n");
          if (!word || !meaning) throw new Error(`Line ${i + 1} needs a word and a meaning with | between them.`);
          if (word.length > 40 || meaning.length > 300 || example.length > 600) throw new Error(`Line ${i + 1} is too long.`);
          while (used.has(d)) d = addDays(d, 1);
          used.add(d);
          return { club_id: club.id, word, meaning, example, show_on: d };
        });
        await must(sb.from("words").insert(rows)); toast(`${plural(rows.length, "word")} added`); reload();
      },
    });
  };
}

// ---------------------------------------------------------------- Chain stories
async function loadStories(el) {
  const all = (await must(sb.rpc("chain_feed", { cid: club.id }))).map((s) => ({ ...s, wait: (s.lines ?? []).filter((l) => l.status === "pending"), lines: (s.lines ?? []).filter((l) => (l.status ?? "approved") === "approved") })), reload = () => loadStories(el);
  const list = all.filter((s) => s.lines.length), wait = all.flatMap((s) => s.wait.map((l) => ({ ...l, s }))).sort((a, b) => a.s.id - b.s.id || a.id - b.id);
  const bad = list.reduce((n, s) => n + s.lines.filter((l) => l.reports).length, 0);
  el.innerHTML = `${head("Chain stories", "Every new story and every sentence waits here until you approve it, with no time limit. When several sentences wait for the same story, approve the one that should come next.", `${wait.length ? `<span class="chip pending">${wait.length} to check</span>` : ""}${bad ? `<span class="chip off">${bad} reported</span>` : ""}${addBtn("Start a story")}`)}
    ${wait.length ? `<div class="list st-check">${wait.map((l) => checkRow(esc(l.body), l.s.lines.length ? `For “${esc(l.s.title)}” · ${esc(l.author)} · ${timeAgo(l.at)}<br>Comes after: “${esc(l.s.lines.at(-1).body)}”` : `New story: “${esc(l.s.title)}” · ${esc(l.author)} · ${timeAgo(l.at)}`, l.id, "line")).join("")}</div>` : ""}
    ${list.length ? list.map((s) => `<details class="k-old st-admin" ${s.lines.some((l) => l.reports) ? "open" : ""}><summary><b>${esc(s.title)}</b> <span class="muted small">${s.status === "open" ? `${s.lines.length} of ${s.max_lines}` : "Finished"}</span></summary>
      ${listOf(s.lines.map((l) => row(esc(l.body), `${esc(l.author)}${l.reports ? ` · <b style="color:var(--danger)">${plural(l.reports, "report")}</b>${l.hidden ? ", hidden" : ""}` : ""}`, `${l.reports ? `<button type="button" class="btn small" data-fine="${l.id}">It's fine</button>` : ""}${l.mine ? "" : banBtn("line", l.id)}<button type="button" class="icon-btn danger" data-dl="${s.id}:${l.id}" aria-label="Delete sentence">${icon("trash", 15)}</button>`)), "")}
      <div class="k-foot">${s.status === "open" ? `<button type="button" class="btn small" data-fin="${s.id}">End the story</button>` : ""}<button type="button" class="btn small ghost" data-ds="${s.id}">Delete story</button></div></details>`).join("") : emptyHTML("No stories yet.")}`;
  const run = (btn, args, msg) => act(btn, async () => { await must(sb.rpc("chain_manage", args)); await reload(); }, msg);
  el.onclick = (e) => {
    const t = (s) => e.target.closest(s), decide = (id, p_ok, p_note = "") => must(sb.rpc("chain_decide", { p_line: Number(id), p_ok, p_note }));
    if (t("[data-ok]")) return act(t("[data-ok]"), async () => { await decide(t("[data-ok]").dataset.ok, true); await reload(); }, "Approved. Everyone can see it now.");
    if (t("[data-no]")) { const id = t("[data-no]").dataset.no; return whyDialog("Don't approve this sentence", async (note) => { await decide(id, false, note); await reload(); }); }
    if (t("[data-new]")) return formDialog({ title: "Start a story", submitLabel: "Start", fields: [{ name: "title", label: "Title", max: 80, required: true, minLength: 3 }, { name: "first", label: "First sentence", type: "textarea", rows: 3, max: 250, required: true, minLength: 3 }, { name: "max", label: "How many sentences?", type: "number", min: 5, max: 60, value: 20 }],
      onSubmit: async (v) => { await must(sb.rpc("chain_start", { cid: club.id, p_title: v.title, p_first: v.first, p_max: v.max })); toast("Started"); reload(); } });
    if (t("[data-fine]")) return act(t("[data-fine]"), async () => { await must(sb.rpc("reports_clear", { p_kind: "line", p_item: Number(t("[data-fine]").dataset.fine) })); await reload(); }, "Reports cleared");
    if (t("[data-dl]") && confirm("Delete this sentence?")) { const [sid, line] = t("[data-dl]").dataset.dl.split(":").map(Number); return run(t("[data-dl]"), { sid, p_action: "delete_line", p_line: line }, "Deleted"); }
    if (t("[data-fin]")) return run(t("[data-fin]"), { sid: Number(t("[data-fin]").dataset.fin), p_action: "finish" }, "Story ended");
    if (t("[data-ds]") && confirm("Delete the whole story?")) return run(t("[data-ds]"), { sid: Number(t("[data-ds]").dataset.ds), p_action: "delete" }, "Deleted");
  };
}

// ---------------------------------------------------------------- Guessing game
async function loadGuessing(el) {
  await release();
  const all = await must(sb.rpc("guess_feed", { cid: club.id })), wait = all.filter((g) => g.status === "pending"), list = all.filter((g) => (g.status ?? "approved") === "approved"), reload = () => loadGuessing(el);
  el.innerHTML = `${head("Guessing game", "A new game waits 5 minutes for you, then everyone can play it for 3 days. After that you can still change its time, delete it, or ban the maker. A game 3 students report is hidden until you look.", wait.length ? `<span class="chip pending">${wait.length} to check</span>` : "")}
    ${wait.length ? `<div class="list st-check">${wait.map((g) => checkRow(esc(g.answer), `${esc(GUESS_KINDS.find(([k]) => k === g.category)?.[1] ?? "")} · by ${esc(g.author)}<br>${g.clues.map(esc).join(" / ")}`, g.id, "game", `<span class="chip pending">${icon("clock", 13)} Public at ${clock(publicAt(g.created_at))}</span>`)).join("")}</div>` : ""}
    ${listOf(list.map((g) => row(esc(g.answer), `${esc(GUESS_KINDS.find(([k]) => k === g.category)?.[1] ?? "")} · by ${esc(g.author)} · ${timeAgo(g.created_at)} · ${g.right_count} got it<br>${g.clues.map(esc).join(" / ")}`,
      `${g.reports ? `<span class="chip off">${plural(g.reports, "report")}</span><button type="button" class="btn small" data-fine="${g.id}">It's fine</button>` : timeChip(g.closes_at)}${isOpen(g.closes_at) ? timeBtn(g.id) : ""}${g.mine ? "" : banBtn("game", g.id)}${delBtn(g.id)}`)), "No games yet.")}`;
  reloadAt(el, wait.map((g) => g.created_at), reload);
  el.onclick = (e) => {
    const yes = e.target.closest("[data-ok]"), no = e.target.closest("[data-no]"), decide = (id, p_ok, p_note = "") => must(sb.rpc("guess_decide", { gid: Number(id), p_ok, p_note }));
    if (yes) return act(yes, async () => { await decide(yes.dataset.ok, true); await reload(); }, "Approved. Everyone can play it now.");
    if (no) return whyDialog("Don't approve this game", async (note) => { await decide(no.dataset.no, false, note); await reload(); });
    const f = e.target.closest("[data-fine]"), d = e.target.closest("[data-del]"), tm = e.target.closest("[data-time]");
    if (tm) { const g = list.find((x) => x.id === Number(tm.dataset.time)); return timeDialog("game", g.id, g.answer, g.closes_at, reload); }
    if (f) return act(f, async () => { await must(sb.rpc("reports_clear", { p_kind: "game", p_item: Number(f.dataset.fine) })); await reload(); }, "Reports cleared");
    if (d && confirm("Delete this game?")) act(d, async () => { await must(sb.rpc("guess_delete", { gid: Number(d.dataset.del) })); await reload(); }, "Deleted");
  };
}
