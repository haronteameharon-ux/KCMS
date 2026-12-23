// Health & Campus Club, student side: Fix-it board, Clean areas,
// Campaigns, Ask the health club, Tip of the week, and the Collection's
// gold banners for the cleanest class of each month.
import { sb, $, $$, esc, icon, toast, busy, showError, openDialog, emptyHTML, timeAgo } from "./core.js";
import { PLACE_NAMES } from "./campus-places.js";
import { textCardHTML } from "./showcase.js";
import { publicUrl } from "./media.js";

const canAct = (profile) => ["student", "club_admin"].includes(profile.kind);
const monthName = (d) => new Date(`${String(d).slice(0, 10)}T12:00:00Z`).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
const dateTime = (iso) => new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const ADDIS = "Africa/Addis_Ababa";

export const todayISO = () => new Intl.DateTimeFormat("en-CA", { timeZone: ADDIS, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

// Monday of a week (YYYY-MM-DD) in the school's time zone, weeksAgo back.
export function mondayISO(weeksAgo = 0) {
  const d = new Date(`${todayISO()}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow - weeksAgo * 7);
  return d.toISOString().slice(0, 10);
}
export const weekLabel = (iso) => `Week of ${new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" })}`;
export const scoreColor = (s) => (s >= 8 ? "good" : s >= 5 ? "mid" : "low");

// =====================================================================
// 1. Fix-it board
// =====================================================================
export const FIX_STEPS = [
  { key: "new", label: "Reported" }, { key: "seen", label: "Seen" }, { key: "fixing", label: "Fixing" }, { key: "fixed", label: "Fixed" },
];
export function stepsHTML(status) {
  const at = FIX_STEPS.findIndex((s) => s.key === status);
  return `<ol class="fix-steps" aria-label="Status: ${esc(FIX_STEPS[at]?.label ?? "")}">${FIX_STEPS.map((s, i) =>
    `<li class="${i < at ? "done" : i === at ? "now" : ""}">${s.label}</li>`).join("")}</ol>`;
}
export function fixPhotosHTML(photos) {
  if (!photos?.length) return "";
  return `<div class="fix-photos">${photos.map((p) => `
    <button type="button" class="fix-photo" data-photo="${esc(p.path)}" aria-label="Open ${p.kind} photo">
      <img src="${esc(publicUrl(p.thumb))}" alt="" loading="lazy" decoding="async"><span>${p.kind === "before" ? "Before" : "After"}</span>
    </button>`).join("")}</div>`;
}
export function openPhoto(path) {
  const dlg = document.createElement("dialog");
  dlg.className = "dialog photo-dialog";
  dlg.innerHTML = `<form method="dialog"><img src="${esc(publicUrl(path))}" alt=""><button class="btn" type="submit">Close</button></form>`;
  document.body.appendChild(dlg);
  dlg.addEventListener("close", () => dlg.remove());
  dlg.showModal();
}

let fixFilter = "open";
export async function showFixit(body, { club, profile }) {
  body.innerHTML = `<p class="loading">Loading the Fix-it board…</p>`;
  const { data, error } = await sb.rpc("list_fixit", { cid: club.id });
  if (error) return showError(error, "Could not load the Fix-it board.");
  const reports = data ?? [];
  const open = reports.filter((r) => r.status !== "fixed")
    .sort((a, b) => b.me_too - a.me_too || new Date(b.created_at) - new Date(a.created_at));
  const fixed = reports.filter((r) => r.status === "fixed").sort((a, b) => new Date(b.fixed_at) - new Date(a.fixed_at));
  const list = fixFilter === "open" ? open : fixed;
  body.innerHTML = `
    <div class="health-head">
      <div><h2>Fix-it board</h2>
        <p class="muted">Something broken or dirty? Report it. Tap <b>Me too</b> on problems you've seen, so the worst ones rise to the top.</p></div>
      ${canAct(profile) ? `<button class="btn primary" type="button" data-fix-new>${icon("wrench", 18)} Report a problem</button>` : ""}
    </div>
    <div class="tabs-pill" role="tablist" style="margin-bottom:1rem">
      <button type="button" data-fix-filter="open" class="${fixFilter === "open" ? "active" : ""}">Open (${open.length})</button>
      <button type="button" data-fix-filter="fixed" class="${fixFilter === "fixed" ? "active" : ""}">Fixed (${fixed.length})</button>
    </div>
    <div class="fix-list">${list.length ? list.map((r, i) => fixCardHTML(r, i, profile)).join("")
      : emptyHTML(fixFilter === "open" ? "Nothing to fix right now." : "Nothing fixed in the last 30 days yet.")}</div>`;

  body.onclick = async (e) => {
    const t = (s) => e.target.closest(s);
    if (t("[data-fix-filter]")) { fixFilter = t("[data-fix-filter]").dataset.fixFilter; return showFixit(body, { club, profile }); }
    if (t("[data-fix-new]")) return reportDialog(club, () => showFixit(body, { club, profile }));
    if (t("[data-photo]")) return openPhoto(t("[data-photo]").dataset.photo);
    const r = reports.find((x) => String(x.id) === (t("[data-fix-metoo]")?.dataset.fixMetoo ?? t("[data-fix-withdraw]")?.dataset.fixWithdraw));
    if (!r) return;
    if (t("[data-fix-metoo]")) {
      const btn = t("[data-fix-metoo]");
      if (btn.disabled) return;
      btn.disabled = true;
      const { error: err } = r.i_me_too
        ? await sb.from("fixit_metoo").delete().eq("report_id", r.id).eq("user_id", profile.id)
        : await sb.from("fixit_metoo").insert({ report_id: r.id, user_id: profile.id });
      if (err) return showError(err);
    } else {
      if (!confirm("Withdraw this report?")) return;
      const { error: err } = await sb.from("fixit_reports").delete().eq("id", r.id);
      if (err) return showError(err);
      toast("Report withdrawn");
    }
    showFixit(body, { club, profile });
  };
}

function fixCardHTML(r, i, profile) {
  return `
    <article class="fix-card ${r.status}">
      ${r.status !== "fixed" && r.me_too ? `<span class="fix-rank" title="Me too count">${r.me_too + 1}</span>` : ""}
      <div class="fix-main">
        <div class="fix-place">${icon("pin", 16)} <b>${esc(r.place)}</b>${r.mine ? `<span class="chip">Yours</span>` : ""}</div>
        <p>${esc(r.description)}</p>
        ${stepsHTML(r.status)}
        ${fixPhotosHTML(r.photos)}
        <small class="muted">Reported ${timeAgo(r.created_at)}${r.status === "fixed" ? `, fixed ${timeAgo(r.fixed_at)}` : r.status !== "new" ? `, updated ${timeAgo(r.updated_at)}` : ""}${r.me_too ? ` · ${r.me_too} ${r.me_too === 1 ? "other student" : "others"} too` : ""}</small>
      </div>
      <div class="fix-actions">
        ${!r.mine && r.status !== "fixed" && canAct(profile) ? `<button class="btn small ${r.i_me_too ? "primary" : ""}" type="button" data-fix-metoo="${r.id}" aria-pressed="${r.i_me_too}">Me too</button>` : ""}
        ${r.mine && r.status === "new" ? `<button class="btn small" type="button" data-fix-withdraw="${r.id}">Withdraw</button>` : ""}
      </div>
    </article>`;
}

function reportDialog(club, done) {
  const form = openDialog({
    title: "Report a problem",
    submitLabel: "Send report",
    body: `
      <div class="field"><label for="fx-place">Where?</label>
        <select id="fx-place" name="place" required>
          <option value="">Choose a place</option>
          ${PLACE_NAMES.map((n) => `<option>${esc(n)}</option>`).join("")}
          <option value="__other">Somewhere else…</option>
        </select></div>
      <div class="field hidden" data-other style="margin-top:.8rem"><label for="fx-other">Name the place</label>
        <input id="fx-other" name="other" maxlength="60" placeholder="Behind the cafeteria"></div>
      <div class="field" style="margin-top:.8rem"><label for="fx-desc">What's wrong?</label>
        <textarea id="fx-desc" name="description" maxlength="300" style="min-height:84px" placeholder="The tap near the boys toilet is broken and leaking"></textarea>
        <p class="hint">Only the club's admin sees your name.</p></div>`,
  });
  form.place.addEventListener("change", () => $("[data-other]", form).classList.toggle("hidden", form.place.value !== "__other"));
  form.addEventListener("input", () => form.showError(""));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const place = form.place.value === "__other" ? form.other.value.trim() : form.place.value;
    const description = form.description.value.trim();
    if (place.length < 2) return form.showError("Choose where the problem is.");
    if (description.length < 3) return form.showError("Say in a few words what's wrong.");
    await busy(e.submitter, async () => {
      const { error } = await sb.from("fixit_reports").insert({ club_id: club.id, place, description });
      if (error) return form.showError(/Daily limit/.test(error.message) ? "You can send 5 reports a day. Try again tomorrow." : "Could not send the report. Please try again.");
      form.close();
      toast("Report sent. Thank you!");
      fixFilter = "open";
      done();
    });
  });
}

// =====================================================================
// 2. Clean areas
// =====================================================================
export function rankClasses(classes, scores, monthISO) {
  const inMonth = (w) => w.slice(0, 7) === monthISO.slice(0, 7);
  return classes.map((c) => {
    const mine = scores.filter((s) => s.class_id === c.id).sort((a, b) => b.week_start.localeCompare(a.week_start));
    const month = mine.filter((s) => inMonth(s.week_start));
    const avg = month.length ? month.reduce((t, s) => t + s.score, 0) / month.length : null;
    return { ...c, avg, weeks: month.length, last: mine[0] ?? null };
  }).sort((a, b) => (b.avg ?? -1) - (a.avg ?? -1) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

export async function showClean(body, { club }) {
  body.innerHTML = `<p class="loading">Loading the clean areas…</p>`;
  await sb.rpc("clean_finalize", { cid: club.id });
  const [cRes, sRes, wRes] = await Promise.all([
    sb.from("clean_classes").select("id, name, area_name").eq("club_id", club.id),
    sb.from("clean_scores").select("class_id, week_start, score, note").gte("week_start", mondayISO(9)),
    sb.from("clean_winners").select("*").eq("club_id", club.id).order("month", { ascending: false }).limit(1),
  ]);
  if (cRes.error) return showError(cRes.error, "Could not load the clean areas.");
  const classes = cRes.data ?? [], scores = sRes.data ?? [];
  const thisMonth = todayISO().slice(0, 7) + "-01";
  const ranked = rankClasses(classes, scores, thisMonth);
  const lastWinner = wRes.data?.[0];
  const leaders = ranked.filter((c) => c.avg !== null && c.avg === ranked[0]?.avg);
  body.innerHTML = `
    <div class="health-head">
      <div><h2>Clean areas</h2>
        <p class="muted">Every class looks after its own cleaning area. The health club scores each area every week, from 1 to 10. The best average this month wins a gold banner in the Collection.</p></div>
    </div>
    ${lastWinner ? `<a class="clean-last" href="#collection">🏆 <span>${esc(monthName(lastWinner.month))}: <b>${esc(lastWinner.class_name)}</b> won with ${Number(lastWinner.average).toFixed(1)} / 10</span></a>` : ""}
    ${classes.length ? `
      <section class="panel clean-board">
        <div class="panel-head"><h3>${esc(monthName(thisMonth))}</h3>${leaders.length ? `<span class="chip ok">Leading: ${leaders.map((c) => esc(c.name)).join(", ")}</span>` : ""}</div>
        <ol class="clean-rank">${ranked.map((c, i) => `
          <li class="${c.avg !== null && i < 3 ? `top-${i + 1}` : ""}">
            <span class="rank">${c.avg === null ? "–" : i + 1}</span>
            <div class="clean-who"><b>${esc(c.name)}</b><small>${esc(c.area_name)}</small></div>
            <div class="clean-bar" aria-hidden="true"><i class="${c.avg === null ? "" : scoreColor(c.avg)}" style="--w:${c.avg === null ? 0 : c.avg * 10}%"></i></div>
            <div class="clean-score">${c.avg === null ? `<small>No scores yet</small>` : `<b>${c.avg.toFixed(1)}</b><small>${c.weeks} ${c.weeks === 1 ? "week" : "weeks"}</small>`}</div>
            ${c.last ? `<span class="clean-last-score ${scoreColor(c.last.score)}" title="${esc(weekLabel(c.last.week_start))}${c.last.note ? `: ${esc(c.last.note)}` : ""}">${c.last.score}</span>` : `<span class="clean-last-score"></span>`}
          </li>`).join("")}</ol>
        <p class="muted small" style="margin:.6rem 0 0">The small number on the right is the latest weekly score. Tap or hover it to see the week.</p>
      </section>` : `<div class="panel">${emptyHTML("The club hasn't added the classes and their cleaning areas yet.")}</div>`}`;
}

export function cleanWinnerHTML(w) {
  return `
    <article class="award clean-win">
      <div class="award-ribbon">🏆 Cleanest area<small>${esc(monthName(w.month))}</small></div>
      <div class="clean-win-body"><span class="clean-win-class">${esc(w.class_name)}</span><span>${esc(w.area_name)}</span></div>
      <div class="post-info"><div class="post-text"><h3>${Number(w.average).toFixed(1)} / 10</h3>
        <span class="post-by">average over ${w.weeks} ${w.weeks === 1 ? "week" : "weeks"}</span></div></div>
    </article>`;
}

// =====================================================================
// 3. Campaigns
// =====================================================================
const KINDS = { cleanup: { label: "Cleanup day", icon: "broom", emoji: "🧹" }, planting: { label: "Tree planting", icon: "sprout", emoji: "🌱" }, other: { label: "Campaign", icon: "heart", emoji: "✨" } };
export const campaignKind = (k) => KINDS[k] ?? KINDS.other;
let helperRange = "month";

export async function showCampaigns(body, { club, profile }) {
  body.innerHTML = `<p class="loading">Loading campaigns…</p>`;
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const [cRes, nRes, mRes, hRes] = await Promise.all([
    sb.from("campaigns").select("*").eq("club_id", club.id).order("starts_at", { ascending: true }),
    sb.rpc("campaign_counts", { cid: club.id }),
    sb.from("campaign_signups").select("campaign_id, attended").eq("user_id", profile.id),
    sb.rpc("top_helpers", { cid: club.id, since: helperRange === "month" ? monthStart.toISOString() : "1970-01-01T00:00:00Z" }),
  ]);
  if (cRes.error) return showError(cRes.error, "Could not load campaigns.");
  const counts = new Map((nRes.data ?? []).map((r) => [r.campaign_id, r]));
  const mine = new Map((mRes.data ?? []).map((r) => [r.campaign_id, r]));
  const now = Date.now();
  const upcoming = (cRes.data ?? []).filter((c) => new Date(c.starts_at) > now);
  const past = (cRes.data ?? []).filter((c) => new Date(c.starts_at) <= now).reverse().slice(0, 8);
  const myHelped = [...mine.values()].filter((m) => m.attended).length;
  const student = profile.kind === "student";

  body.innerHTML = `
    <div class="health-head">
      <div><h2>Campaigns</h2><p class="muted">Cleanup days and tree planting. Sign up for a spot, come along, and you'll count as a helper.</p></div>
    </div>
    <div class="quiz-layout">
      <div class="stack">
        ${upcoming.length ? upcoming.map((c) => {
          const n = counts.get(c.id)?.taken ?? 0, left = c.spots - n, me = mine.get(c.id), k = campaignKind(c.kind);
          return `
          <article class="campaign ${c.kind}">
            <div class="campaign-date"><b>${new Date(c.starts_at).toLocaleDateString(undefined, { day: "numeric" })}</b><span>${new Date(c.starts_at).toLocaleDateString(undefined, { month: "short" })}</span></div>
            <div class="campaign-body">
              <span class="chip">${k.emoji} ${k.label}</span>
              <h3>${esc(c.title)}</h3>
              <p class="campaign-meta">${icon("clock", 15)} ${esc(dateTime(c.starts_at))} &nbsp; ${icon("pin", 15)} ${esc(c.place)}</p>
              ${c.description ? `<p class="campaign-desc">${esc(c.description)}</p>` : ""}
              <div class="tone-bar" aria-hidden="true"><i class="rec" style="--w:${Math.min(100, (n / c.spots) * 100)}%"></i></div>
              <p class="muted small" style="margin:.2rem 0 0">${n} of ${c.spots} spots taken${left > 0 && left <= 3 ? `, only ${left} left` : ""}</p>
              <div class="campaign-actions">
                ${me ? `<span class="chip ok">${icon("check", 13)} You're signed up</span>${student ? `<button class="btn small" type="button" data-cancel-signup="${c.id}">Cancel</button>` : ""}`
                  : !student ? "" : c.closed ? `<span class="chip">Sign-up closed</span>` : left <= 0 ? `<span class="chip">Full</span>`
                  : `<button class="btn primary small" type="button" data-signup="${c.id}">${icon("plus", 15)} Sign up</button>`}
              </div>
            </div>
          </article>`; }).join("") : `<div class="panel">${emptyHTML("No campaigns planned right now. Watch this space!")}</div>`}
        ${past.length ? `<section class="panel"><h3 style="margin-top:0">Past campaigns</h3><div class="list">${past.map((c) => `
          <div class="row-item"><span class="avatar admin">${campaignKind(c.kind).emoji}</span>
            <div class="who-col"><strong>${esc(c.title)}</strong><span>${esc(new Date(c.starts_at).toLocaleDateString())} · ${counts.get(c.id)?.came ?? 0} came${mine.get(c.id)?.attended ? " · you helped" : ""}</span></div></div>`).join("")}</div></section>` : ""}
      </div>
      <section class="panel leaderboard">
        <div class="panel-head"><h3 style="margin:0">Top helpers</h3>
          <div class="tabs-pill small"><button type="button" data-range="month" class="${helperRange === "month" ? "active" : ""}">This month</button><button type="button" data-range="all" class="${helperRange === "all" ? "active" : ""}">All time</button></div></div>
        ${(hRes.data ?? []).length ? `<ol class="ranks">${hRes.data.map((h, i) => `
          <li class="${i < 3 ? `top top-${i + 1}` : ""}"><span class="rank">${i + 1}</span>
            <div class="who-col"><strong>${esc(h.full_name)}</strong><span>${h.grade ? `Grade ${esc(h.grade)}` : ""}</span></div>
            <span class="score"><b>${h.helped}</b> ${h.helped === 1 ? "time" : "times"}</span></li>`).join("")}</ol>`
          : emptyHTML(helperRange === "month" ? "No helpers yet this month." : "No helpers yet.")}
        ${student ? `<p class="muted small" style="margin:.8rem 0 0">You've helped ${myHelped} ${myHelped === 1 ? "time" : "times"}.</p>` : ""}
      </section>
    </div>`;

  body.onclick = async (e) => {
    const t = (s) => e.target.closest(s);
    if (t("[data-range]")) { helperRange = t("[data-range]").dataset.range; return showCampaigns(body, { club, profile }); }
    const sign = t("[data-signup]"), cancel = t("[data-cancel-signup]");
    if (!sign && !cancel) return;
    const id = Number((sign ?? cancel).dataset.signup ?? (sign ?? cancel).dataset.cancelSignup);
    if (cancel && !confirm("Cancel your sign-up? Your spot goes to someone else.")) return;
    await busy(sign ?? cancel, async () => {
      const { error } = sign
        ? await sb.from("campaign_signups").insert({ campaign_id: id, user_id: profile.id })
        : await sb.from("campaign_signups").delete().eq("campaign_id", id).eq("user_id", profile.id);
      if (error) return showError(error, sign ? "Could not sign up. The campaign may be full." : "Could not cancel.");
      toast(sign ? "You're signed up. See you there!" : "Sign-up cancelled");
      showCampaigns(body, { club, profile });
    });
  };
}

// =====================================================================
// 4. Ask the health club
// =====================================================================
export const ASK_SAFETY = `
  <div class="ask-safety" role="note">
    ${icon("heart", 20)}
    <div><b>This is for general questions</b> about hygiene, food, sleep and staying healthy. Answers come from students in the health club and are general information, not medical advice.
      For anything personal, or if you feel unwell, see the <b>school nurse</b> or a doctor.
      If you feel unsafe or something serious is happening, talk to the school nurse or a teacher you trust <b>today</b>.</div>
  </div>`;

export async function showAsk(body, { club, profile }) {
  body.innerHTML = `<p class="loading">Loading…</p>`;
  const [fRes, mRes] = await Promise.all([sb.rpc("ask_faq", { cid: club.id }), canAct(profile) ? sb.rpc("my_questions", { cid: club.id }) : { data: [] }]);
  if (fRes.error) return showError(fRes.error, "Could not load the questions.");
  const faq = fRes.data ?? [], mine = mRes.data ?? [];
  body.innerHTML = `
    <div class="health-head"><div><h2>Ask the health club</h2>
      <p class="muted">Ask anything about hygiene, food or sleep. Nobody, not even the club admin, can see who asked.</p></div></div>
    ${ASK_SAFETY}
    <div class="quiz-layout" style="margin-top:1rem">
      <div class="stack">
        <section class="panel">
          <h3 style="margin-top:0">Questions and answers</h3>
          ${faq.length ? `<div class="faq">${faq.map((q) => `
            <details class="faq-item"><summary>${esc(q.question)}</summary><div class="faq-answer">${esc(q.answer).replace(/\n/g, "<br>")}<small>Answered ${timeAgo(q.answered_at)}</small></div></details>`).join("")}</div>`
            : emptyHTML("No answers yet. Be the first to ask!")}
        </section>
      </div>
      ${canAct(profile) ? `
      <div class="stack">
        <form class="panel ask-form" novalidate>
          <h3 style="margin-top:0">Ask a question</h3>
          <div class="field"><label for="ask-q" class="sr-only">Your question</label>
            <textarea id="ask-q" name="q" maxlength="500" style="min-height:96px" placeholder="How much water should I drink in a day?"></textarea></div>
          <div class="form-error hidden" role="alert"></div>
          <button class="btn primary" type="submit" style="margin-top:.7rem">${icon("chat", 17)} Ask anonymously</button>
          <p class="hint">Up to 3 questions a day. Unanswered questions are cleared after 30 days.</p>
        </form>
        ${mine.length ? `<section class="panel"><h3 style="margin-top:0">Your questions</h3><div class="list">${mine.map((q) => `
          <div class="my-q">
            <p><b>${esc(q.question)}</b></p>
            ${q.private_reply ? `<div class="private-reply"><small>Reply just for you</small>${esc(q.private_reply).replace(/\n/g, "<br>")}</div>` : ""}
            ${q.answer && q.is_public ? `<div class="private-reply public"><small>Answered in the list</small>${esc(q.answer).replace(/\n/g, "<br>")}</div>` : ""}
            <div class="my-q-foot"><small class="muted">Asked ${timeAgo(q.created_at)}${q.answer || q.private_reply ? "" : " · waiting for an answer"}</small>
              <button type="button" class="btn-text" data-del-q="${q.id}">Delete</button></div>
          </div>`).join("")}</div></section>` : ""}
      </div>` : ""}
    </div>`;

  const form = $(".ask-form", body);
  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = form.q.value.trim(), err = $(".form-error", form);
    const fail = (m) => { err.textContent = m; err.classList.toggle("hidden", !m); };
    if (q.length < 5) return fail("Write your question in a few words.");
    await busy(e.submitter, async () => {
      const { error } = await sb.from("health_questions").insert({ club_id: club.id, question: q });
      if (error) return fail(/Daily limit/.test(error.message) ? "You can ask 3 questions a day. Try again tomorrow." : "Could not send your question. Please try again.");
      toast("Question sent. You'll get a notification when it's answered.");
      showAsk(body, { club, profile });
    });
  });
  form?.addEventListener("input", () => $(".form-error", form).classList.add("hidden"));
  body.onclick = async (e) => {
    const d = e.target.closest("[data-del-q]"); if (!d) return;
    if (!confirm("Delete your question?")) return;
    const { error } = await sb.rpc("ask_delete", { qid: Number(d.dataset.delQ) });
    if (error) return showError(error);
    showAsk(body, { club, profile });
  };
}

// =====================================================================
// 5. Tip of the week
// =====================================================================
export async function showTips(body, { club }) {
  body.innerHTML = `<p class="loading">Loading tips…</p>`;
  const { data, error } = await sb.from("health_tips").select("*").eq("club_id", club.id).order("created_at", { ascending: false }).limit(30);
  if (error) return showError(error, "Could not load the tips.");
  const [latest, ...older] = data ?? [];
  body.innerHTML = latest ? `
    <div class="tip-week">
      <div class="tip-label">${icon("bulb", 18)} Tip of the week <small>${timeAgo(latest.created_at)}</small></div>
      ${textCardHTML(latest.body, latest.style, { full: true })}
    </div>
    ${older.length ? `<h3 style="margin:1.4rem 0 .7rem">Earlier tips</h3><div class="tip-grid">${older.map((t) => `
      <div class="tip-card">${textCardHTML(t.body, t.style)}<small class="muted">${new Date(t.created_at).toLocaleDateString()}</small></div>`).join("")}</div>` : ""}`
    : `<div class="panel">${emptyHTML("No tips yet. The health club posts one every week.")}</div>`;
}
