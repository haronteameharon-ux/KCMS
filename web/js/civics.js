// Civics & Ethics Club, student side: debates, elections, quotes & rights.
// (Suggestions, polls and ethical experiences are in boards.js.)
import { sb, $$, esc, icon, toast, showError, busy } from "./core.js";
import { nl, isStudent, plural, isOpen, headHTML, panelEmpty, formDialog, must, act, whenLong, timeChip, dbMessage } from "./kit.js";

// =====================================================================
// 1. Debates
// =====================================================================
export const ROLES = [["for", "For"], ["against", "Against"], ["judge", "Judge"], ["timekeeper", "Timekeeper"]];
const SIDES = [["for", "For"], ["against", "Against"], ["unsure", "Not sure"]];
// Which side moved more minds? Compares the vote before and after.
export function debateResult(r) {
  if (!r || !Number(r.n)) return null;
  const pct = (x) => Math.round((Number(x) / Number(r.n)) * 100);
  const f = Number(r.for_after) - Number(r.for_before), a = Number(r.against_after) - Number(r.against_before);
  return { n: Number(r.n), forBefore: pct(r.for_before), forAfter: pct(r.for_after), againstBefore: pct(r.against_before), againstAfter: pct(r.against_after), winner: f > a ? "for" : a > f ? "against" : "draw" };
}
export function resultHTML(d) {
  const r = debateResult(d.result);
  if (!r) return `<p class="muted small">Nobody voted both before and after, so there is no audience result.</p>`;
  const row = (label, before, after, win) => `<div class="db-row ${win ? "win" : ""}"><b>${label}</b><div class="db-track"><i style="--w:${after}%"></i><em style="--x:${before}%" title="Before: ${before}%"></em></div><span>${before}% → <strong>${after}%</strong></span></div>`;
  return `<div class="db-result"><p class="db-win">${r.winner === "draw" ? "A draw: both sides moved the same number of people." : `${icon("trophy", 18)} ${r.winner === "for" ? "For" : "Against"} changed more minds`}</p>
    ${row("For", r.forBefore, r.forAfter, r.winner === "for")}${row("Against", r.againstBefore, r.againstAfter, r.winner === "against")}
    <p class="muted small" style="margin:.4rem 0 0">${plural(r.n, "person", "people")} voted before and after.${d.best_speaker ? ` Best speaker: <b>${esc(d.best_speaker)}</b>` : ""}</p></div>`;
}
export function peopleHTML(d, admin = false) {
  const cell = ([k, l]) => {
    const list = d.people.filter((p) => p.role === k), cap = k === "judge" ? 3 : k === "timekeeper" ? 1 : d.seats;
    return `<div class="db-side ${k}"><h4>${l} <small>${list.length}/${cap}</small></h4>${list.length ? `<ul>${list.map((p) => `<li>${esc(p.name)}${p.grade ? ` <small class="muted">${esc(p.grade)}</small>` : ""}${admin ? `<button type="button" class="icon-btn danger" data-rm-person="${d.id}:${esc(p.user_id)}" aria-label="Remove ${esc(p.name)}">${icon("x", 14)}</button>` : ""}</li>`).join("")}</ul>` : `<p class="muted small">Nobody yet</p>`}</div>`;
  };
  return `<div class="db-people">${ROLES.map(cell).join("")}</div>`;
}
export async function showDebates(body, ctx) {
  const { club, profile } = ctx, student = isStudent(profile);
  body.innerHTML = `<p class="loading">Loading debates…</p>`;
  const { data, error } = await sb.rpc("debates_feed", { cid: club.id });
  if (error) { body.innerHTML = panelEmpty("Could not load the debates."); return showError(error, "Could not load the debates."); }
  const reload = () => showDebates(body, ctx);
  const card = (d) => {
    const canSign = student && d.phase === "signup" && isOpen(d.starts_at), after = d.phase === "after", mineVote = after ? d.my_after : d.my_before;
    const full = (k) => d.people.filter((p) => p.role === k).length >= (k === "judge" ? 3 : k === "timekeeper" ? 1 : d.seats);
    return `<article class="panel k-card db-card">
      <div class="k-chips"><span class="chip ${d.phase === "done" ? "" : after ? "pending" : "ok"}">${d.phase === "done" ? "Finished" : after ? "Vote again now" : isOpen(d.starts_at) ? "Sign-up open" : "On now"}</span>
        <span class="chip">${icon("clock", 13)} ${whenLong(d.starts_at)}</span>${d.place ? `<span class="chip">${icon("pin", 12)} ${esc(d.place)}</span>` : ""}</div>
      <h3 class="db-motion">${esc(d.motion)}</h3>${d.background ? `<p class="k-body">${nl(d.background)}</p>` : ""}
      ${peopleHTML(d)}
      ${canSign ? `<div class="db-act"><span class="small">${d.my_role ? `You're signed up: <b>${ROLES.find(([k]) => k === d.my_role)[1]}</b>` : "Take part as"}</span>
        <div class="db-btns">${ROLES.filter(([k]) => k !== d.my_role).map(([k, l]) => `<button type="button" class="btn small" data-role="${d.id}:${k}" ${full(k) ? "disabled" : ""}>${l}</button>`).join("")}${d.my_role ? `<button type="button" class="btn small ghost" data-role="${d.id}:">Leave</button>` : ""}</div></div>` : ""}
      ${d.phase === "done" ? resultHTML(d) : student && (d.phase === "signup" || d.my_before) ? `<div class="db-act vote"><span class="small">${after ? "You heard both sides. Where do you stand now?" : "Where do you stand before the debate?"}</span>
        <div class="db-btns">${SIDES.map(([k, l]) => `<button type="button" class="btn small ${mineVote === k ? "primary" : ""}" aria-pressed="${mineVote === k}" data-dvote="${d.id}:${k}">${l}</button>`).join("")}</div></div>` : ""}
      <p class="muted small" style="margin:.5rem 0 0">${plural(d.votes, "vote")} so far. The side that changes more minds wins.</p>
    </article>`;
  };
  const list = data ?? [];
  body.innerHTML = `${headHTML("Debates", "Sign up to speak, judge or keep time. The audience votes before and after, so the best arguments win, not the most popular side.")}
    ${list.length ? `<div class="stack">${list.map(card).join("")}</div>` : panelEmpty("No debate is planned yet. Suggest a topic on the ideas page.")}`;
  body.onclick = (e) => {
    const r = e.target.closest("[data-role]"), v = e.target.closest("[data-dvote]");
    if (r) { const [id, role] = r.dataset.role.split(":"); return act(r, async () => { await must(sb.rpc("debate_signup", { did: Number(id), p_role: role || null })); await reload(); }, role ? "You're signed up" : "You left the debate"); }
    if (v) { const [id, side] = v.dataset.dvote.split(":"); return act(v, async () => { await must(sb.rpc("debate_vote", { did: Number(id), p_side: side })); await reload(); }, "Vote saved"); }
  };
}

// =====================================================================
// 2. Elections
// =====================================================================
export const electionState = (e) => (isOpen(e.opens_at) ? "soon" : isOpen(e.closes_at) ? "open" : "over");
export const whoCanVote = (e) => `${e.audience === "members" ? "Club members" : "All students"}${e.grades.length ? `, grade ${e.grades.join(", ")}` : ""}`;
const approved = (p) => p.candidates.filter((c) => c.status === "approved");
export function electionResultsHTML(e) {
  return e.positions.map((p) => {
    const list = approved(p), total = list.reduce((n, c) => n + Number(c.votes), 0);
    const sorted = [...list].sort((a, b) => b.votes - a.votes), line = Number(sorted[p.seats - 1]?.votes ?? 0);
    // More people on the last winning number of votes than seats left = a tie.
    const tie = sorted.length > p.seats && line > 0 && Number(sorted[p.seats].votes) === line;
    return `<section class="el-pos"><h4>${esc(p.title)}${p.seats > 1 ? ` <small>${p.seats} seats</small>` : ""}</h4>
      ${sorted.length ? sorted.map((c) => { const n = Number(c.votes), pct = total ? Math.round((n / total) * 100) : 0, won = n > 0 && (tie ? n > line : n >= line), tied = tie && n === line;
        return `<div class="el-res ${won ? "won" : ""}"><span>${won ? `${icon("trophy", 15)} ` : ""}${esc(c.name)} <small class="muted">${esc(c.grade)}</small>${tied ? ` <span class="chip pending">Tie</span>` : ""}</span><div class="pj-bar"><i style="--w:${pct}%"></i></div><b>${n}</b></div>`; }).join("") : `<p class="muted small">No candidates stood.</p>`}
      ${tie ? `<p class="muted small">There is a tie for the last seat. The school decides how to settle it, for example with a second vote.</p>` : ""}</section>`;
  }).join("");
}
export async function showElections(body, ctx) {
  const { club, profile } = ctx, student = isStudent(profile);
  body.innerHTML = `<p class="loading">Loading elections…</p>`;
  const { data, error } = await sb.rpc("elections_feed", { cid: club.id });
  if (error) { body.innerHTML = panelEmpty("Could not load the elections."); return showError(error, "Could not load the elections."); }
  const list = (data ?? []).map((e) => ({ ...e, positions: e.positions ?? [] })), reload = () => showElections(body, ctx);
  const cand = (c) => `<li class="${c.status !== "approved" ? "waiting" : ""}"><b>${esc(c.name)}</b> <small class="muted">${esc(c.grade)}</small>${c.mine && c.status !== "approved" ? ` <span class="chip ${c.status === "pending" ? "pending" : "off"}">${c.status === "pending" ? "Waiting" : "Not approved"}</span>` : ""}${c.manifesto ? `<p>${nl(c.manifesto)}</p>` : ""}</li>`;
  const card = (e) => {
    const st = electionState(e);
    return `<article class="panel k-card el-card ${st}">
      <div class="k-chips"><span class="chip ${st === "open" ? "ok" : st === "soon" ? "gold" : ""}">${st === "open" ? "Voting is open" : st === "soon" ? `Voting opens ${whenLong(e.opens_at)}` : "Finished"}</span>${st === "open" ? timeChip(e.closes_at) : ""}<span class="chip">${esc(whoCanVote(e))}</span></div>
      <h3>${esc(e.title)}</h3>${e.description ? `<p class="k-body">${nl(e.description)}</p>` : ""}
      ${st === "over" ? electionResultsHTML(e) : e.positions.map((p) => `<section class="el-pos"><h4>${esc(p.title)}${p.seats > 1 ? ` <small>${p.seats} seats</small>` : ""}</h4>${p.candidates.length ? `<ul class="el-cands">${p.candidates.map(cand).join("")}</ul>` : `<p class="muted small">No candidates yet.</p>`}</section>`).join("")}
      <div class="el-foot"><span class="muted small">${plural(e.turnout, "student")} voted${st === "open" ? ". Counts stay hidden from everyone until voting closes." : ""}</span>
        <div class="db-btns">${student && st === "soon" && e.can_vote ? (e.my_candidacy ? `<button type="button" class="btn small ghost" data-withdraw="${e.id}">Withdraw</button>` : "") + `<button type="button" class="btn small primary" data-stand="${e.id}">${e.my_candidacy ? "Edit my candidacy" : "Stand as a candidate"}</button>` : ""}
        ${student && st === "open" ? (e.voted ? `<span class="chip ok">${icon("check", 14)} You voted</span>` : e.can_vote ? `<button type="button" class="btn primary" data-ballot="${e.id}">Vote now</button>` : `<span class="chip">Not open to your grade or club</span>`) : ""}</div></div>
    </article>`;
  };
  body.innerHTML = `${headHTML("Elections", "Student council, class representatives and more. Your ballot is secret: the system stores that you voted, and separately the votes, with nothing that joins the two.")}
    ${list.length ? `<div class="stack">${list.map(card).join("")}</div>` : panelEmpty("No election right now. All students get a notification when one is announced.")}`;
  body.onclick = (ev) => {
    const t = (s) => ev.target.closest(s), find = (id) => list.find((x) => x.id === Number(id));
    if (t("[data-ballot]")) return ballotDialog(find(t("[data-ballot]").dataset.ballot), reload);
    if (t("[data-withdraw]")) { if (!confirm("Withdraw from this election?")) return; return act(t("[data-withdraw]"), async () => { await must(sb.rpc("candidate_withdraw", { eid: Number(t("[data-withdraw]").dataset.withdraw) })); await reload(); }, "You withdrew"); }
    if (t("[data-stand]")) {
      const e = find(t("[data-stand]").dataset.stand);
      const mine = e.positions.flatMap((p) => p.candidates.filter((c) => c.mine).map((c) => ({ pos: p.id, c })))[0];
      return formDialog({
        title: "Stand as a candidate", submitLabel: "Send", intro: "Your name and grade are shown with what you write. The election admin checks it first.",
        fields: [{ name: "pos", label: "Position", type: "select", options: e.positions.map((p) => [p.id, p.title]), value: mine?.pos },
          { name: "text", label: "What will you do if you're elected?", type: "textarea", rows: 6, max: 1200, required: true, minLength: 20, value: mine?.c.manifesto }],
        onSubmit: async (v) => { await must(sb.rpc("candidate_apply", { pos_id: Number(v.pos), p_manifesto: v.text })); toast("Sent. You'll get a notification when it's checked."); reload(); },
      });
    }
  };
}

function ballotDialog(e, done) {
  const dlg = document.createElement("dialog");
  dlg.className = "dialog ballot";
  const positions = e.positions.map((p) => ({ ...p, list: approved(p) }));
  dlg.innerHTML = `<form novalidate>
    <div class="dialog-head"><h2>${esc(e.title)}</h2><button type="button" class="icon-btn" data-close aria-label="Close">${icon("x")}</button></div>
    <p class="muted small" style="margin-top:0">${icon("lock", 13)} Secret ballot. You can leave a position empty. You vote once, and it can't be changed.</p>
    ${positions.map((p) => `<fieldset data-pos="${p.id}" data-seats="${p.seats}"><legend>${esc(p.title)} <small>${p.seats > 1 ? `choose up to ${p.seats}` : "choose one"}</small></legend>
      ${p.list.length ? p.list.map((c) => `<label class="ballot-row"><input type="${p.seats > 1 ? "checkbox" : "radio"}" name="p${p.id}" value="${c.id}"><span><b>${esc(c.name)}</b> <small class="muted">${esc(c.grade)}</small>${c.manifesto ? `<small class="ballot-man">${esc(c.manifesto.length > 140 ? `${c.manifesto.slice(0, 140)}…` : c.manifesto)}</small>` : ""}</span></label>`).join("") : `<p class="muted small">No candidates.</p>`}</fieldset>`).join("")}
    <div class="form-error hidden" role="alert"></div>
    <div class="form-actions"><button class="btn primary" type="submit">Put my ballot in the box</button><button class="btn ghost" type="button" data-close>Not yet</button></div></form>`;
  document.body.appendChild(dlg);
  dlg.addEventListener("close", () => dlg.remove());
  dlg.addEventListener("click", (ev) => { if (ev.target.closest("[data-close]")) dlg.close(); });
  const err = (m) => { const b = dlg.querySelector(".form-error"); b.textContent = m; b.classList.toggle("hidden", !m); };
  dlg.addEventListener("change", (ev) => {
    const fs = ev.target.closest("fieldset"), seats = Number(fs.dataset.seats), on = $$("input:checked", fs);
    err("");
    if (seats > 1) $$("input", fs).forEach((i) => { i.disabled = on.length >= seats && !i.checked; });
  });
  dlg.querySelector("form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const choices = {}, left = [];
    for (const p of positions) {
      const ids = $$(`fieldset[data-pos="${p.id}"] input:checked`, dlg).map((i) => Number(i.value));
      if (ids.length) choices[p.id] = ids; else if (p.list.length) left.push(p.title);
    }
    if (!Object.keys(choices).length) return err("Choose at least one candidate.");
    if (!confirm(`${left.length ? `You left these empty: ${left.join(", ")}.\n\n` : ""}Put your ballot in the box? You can't change it.`)) return;
    await busy(ev.submitter, async () => {
      const { error } = await sb.rpc("cast_ballot", { eid: e.id, p_choices: choices });
      if (error) return err(dbMessage(error));
      dlg.close(); toast("Your vote is in the box. Thank you for voting!"); done();
    });
  });
  dlg.showModal();
}

// =====================================================================
// 3. Quotes & rights
// =====================================================================
export async function showRights(body, { club }) {
  body.innerHTML = `<p class="loading">Loading…</p>`;
  const { data, error } = await sb.from("civics_cards").select("*").eq("club_id", club.id).order("id");
  if (error) { body.innerHTML = panelEmpty("Could not load this page."); return showError(error, "Could not load this page."); }
  const quotes = data.filter((c) => c.kind === "quote"), rights = data.filter((c) => c.kind === "right");
  // Everyone sees the same quote on the same day.
  const q = quotes[Math.floor((Date.now() + 3 * 36e5) / 864e5) % (quotes.length || 1)];
  body.innerHTML = `${headHTML("Quotes & rights", "One quote a day, and the rights every student should know, in plain words.")}
    <div class="stack">
      ${q ? `<figure class="quote-day"><blockquote>${esc(q.body)}</blockquote>${q.source ? `<figcaption>${esc(q.source)}</figcaption>` : ""}</figure>` : ""}
      ${rights.length ? `<div class="right-grid">${rights.map((r) => `<article class="panel right-card"><h3>${esc(r.title)}</h3><p>${nl(r.body)}</p>${r.source ? `<p class="right-src">${esc(r.source)}</p>` : ""}</article>`).join("")}</div>` : panelEmpty("No rights cards yet.")}
      ${quotes.length > 1 ? `<details class="k-old panel"><summary>All quotes (${quotes.length})</summary><ul class="quote-list">${quotes.map((x) => `<li><q>${esc(x.body)}</q> <small class="muted">${esc(x.source)}</small></li>`).join("")}</ul></details>` : ""}
      <p class="muted small">These cards explain the articles in simple words. For the exact law, read the article named on the card.</p>
    </div>`;
  body.onclick = null;
}
