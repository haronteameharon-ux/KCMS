// Display pieces for Donations (drives, item board, organizations)
// and "Guess the place" quizzes.
import { esc, icon, formatDate } from "./core.js";
import { publicUrl } from "./media.js";
import { timeLeft } from "./showcase.js";

const num = (n) => Number(n || 0).toLocaleString();

// ------------------------------------------------------------------
// Donations
// ------------------------------------------------------------------

// t = { pledged, received, donors }
export function needState(need, t = {}) {
  const received = Number(t.received || 0), pledged = Number(t.pledged || 0);
  const reached = received >= need.goal;
  const pastDeadline = need.deadline && new Date(`${need.deadline}T23:59:59`) < new Date();
  return {
    received, pledged, donors: Number(t.donors || 0), reached,
    open: !need.closed && !pastDeadline,
    recPct: Math.min(100, (received / need.goal) * 100),
    pledPct: Math.min(100 - Math.min(100, (received / need.goal) * 100), (pledged / need.goal) * 100),
  };
}

// Two shades: solid = handed in, light stripes = promised.
export function twoToneBarHTML(s, { big = false } = {}) {
  return `<div class="tone-bar ${big ? "big" : ""}" role="img" aria-label="${Math.round(s.recPct)} percent received, ${Math.round(s.pledPct)} percent promised">
    <i class="rec" style="--w:${s.recPct}%"></i><i class="pled" style="--w:${s.pledPct}%"></i></div>`;
}

function giveButton(need, s, canGive) {
  if (s.reached) return `<span class="chip ok">${icon("check", 13)} Goal reached</span>`;
  if (!s.open) return `<span class="chip">Closed</span>`;
  return canGive
    ? `<button class="btn small primary" data-give="${need.id}">${icon("gift", 15)} I'll give</button>`
    : "";
}

export function driveCardHTML(need, t, { org = null, canGive = false } = {}) {
  const s = needState(need, t);
  return `
    <article class="drive" data-need="${need.id}">
      ${need.cover_path
        ? `<div class="drive-cover"><img src="${esc(publicUrl(need.cover_path))}" alt="" loading="lazy" decoding="async"></div>`
        : `<div class="drive-cover plain">${icon("gift", 34)}</div>`}
      <div class="drive-body">
        ${org ? `<button class="drive-org" data-org="${org.id}">${icon("pin", 13)} ${esc(org.name)}</button>` : ""}
        <h3>${esc(need.title)}</h3>
        ${need.description ? `<p class="drive-desc">${esc(need.description)}</p>` : ""}
        <div class="drive-figures">
          <span class="big-num">${num(s.received)}</span>
          <span class="of">of ${num(need.goal)} ${esc(need.unit)} received</span>
        </div>
        ${twoToneBarHTML(s, { big: true })}
        <div class="drive-meta">
          ${s.pledged ? `<span class="legend pled">${num(s.pledged)} more promised</span>` : ""}
          <span>${s.donors} ${s.donors === 1 ? "person" : "people"} helping</span>
          ${need.deadline ? `<span>Until ${new Date(`${need.deadline}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</span>` : ""}
        </div>
        <div class="drive-actions">${giveButton(need, s, canGive)}</div>
      </div>
    </article>`;
}

export function itemRowHTML(need, t, { canGive = false } = {}) {
  const s = needState(need, t);
  return `
    <div class="board-item" data-need="${need.id}">
      <div class="board-main">
        <div class="board-top">
          <strong>${esc(need.title)}</strong>
          <span class="board-count"><b>${num(s.received)}</b> / ${num(need.goal)} ${esc(need.unit)}</span>
        </div>
        ${twoToneBarHTML(s)}
        ${s.pledged ? `<span class="legend pled small">${num(s.pledged)} promised</span>` : ""}
      </div>
      <div class="board-action">${giveButton(need, s, canGive)}</div>
    </div>`;
}

export function orgCardHTML(org, openCount = 0) {
  return `
    <button class="org-card" data-org="${org.id}">
      ${org.photo_thumb_path
        ? `<span class="org-photo"><img src="${esc(publicUrl(org.photo_thumb_path))}" alt="" loading="lazy"></span>`
        : `<span class="org-photo plain">${icon("pin", 24)}</span>`}
      <span class="org-text">
        <b>${esc(org.name)}</b>
        ${org.location ? `<small>${icon("pin", 12)} ${esc(org.location)}</small>` : ""}
        <span>${esc(org.story).slice(0, 140)}${org.story.length > 140 ? "…" : ""}</span>
        ${openCount ? `<span class="chip feature">${openCount} open ${openCount === 1 ? "need" : "needs"}</span>` : ""}
      </span>
    </button>`;
}

// ------------------------------------------------------------------
// Guess the place
// ------------------------------------------------------------------

// state: { myGuess, answer: {correct, reveal} | null, stats: Map(choice->n) | null, guesses }
export function quizCardHTML(q, { myGuess = null, answer = null, stats = null, guesses = 0, canGuess = false } = {}) {
  const open = new Date(q.closes_at) > Date.now();
  const total = stats ? [...stats.values()].reduce((a, b) => a + b, 0) : 0;
  const opts = q.options.map((text, i) => {
    const isMine = myGuess === i;
    const isRight = answer && answer.correct === i;
    const n = stats?.get(i) ?? 0;
    const pct = total ? Math.round((n / total) * 100) : 0;
    const cls = [isMine ? "mine" : "", isRight ? "right" : "", answer && isMine && !isRight ? "wrong" : ""].join(" ");
    const clickable = open && canGuess && myGuess === null;
    return `
      <${clickable ? "button" : "div"} class="quiz-option ${cls}" ${clickable ? `data-guess="${i}" data-quiz="${q.id}"` : ""}>
        ${stats ? `<i class="fill" style="--w:${pct}%"></i>` : ""}
        <span class="opt-text">${esc(text)}</span>
        <span class="opt-tail">
          ${isRight ? icon("check", 16) : answer && isMine ? icon("x", 16) : ""}
          ${stats ? `<b>${pct}%</b>` : isMine ? "Your guess" : ""}
        </span>
      </${clickable ? "button" : "div"}>`;
  }).join("");

  let status;
  if (open && myGuess === null) status = canGuess ? "Pick one. You get one guess." : "Students can guess.";
  else if (open) status = `Your guess is in. The answer appears ${new Date(q.closes_at).toLocaleString(undefined, { weekday: "long", hour: "numeric", minute: "2-digit" })}.`;
  else if (answer && myGuess !== null) status = answer.correct === myGuess ? "You got it right." : `Not this time. It was ${esc(q.options[answer.correct])}.`;
  else status = answer ? `The answer: ${esc(q.options[answer.correct])}.` : "Answer coming soon.";

  return `
    <article class="quiz ${open ? "open" : "closed"}" data-quiz-card="${q.id}">
      <div class="quiz-photo">
        <img src="${esc(publicUrl(q.photo_path))}" alt="A place in Tigray" decoding="async"
          ${q.photo_width && q.photo_height ? `style="aspect-ratio:${q.photo_width}/${q.photo_height}"` : ""}>
        <span class="countdown ${open ? "" : "done"}">${icon(open ? "clock" : "check", 14)} ${open ? timeLeft(q.closes_at) : "Closed"}</span>
      </div>
      <div class="quiz-body">
        <h3>${esc(q.question)}</h3>
        <div class="quiz-options">${opts}</div>
        <p class="quiz-status ${answer && myGuess !== null ? (answer.correct === myGuess ? "good" : "bad") : ""}">${status}</p>
        ${answer?.reveal ? `<div class="quiz-reveal"><b>About this place</b><p>${esc(answer.reveal).replace(/\n/g, "<br>")}</p></div>` : ""}
        <p class="muted small" style="margin:.6rem 0 0">${guesses} ${guesses === 1 ? "guess" : "guesses"}${open ? "" : `, closed ${formatDate(q.closes_at)}`}</p>
      </div>
    </article>`;
}

export function leaderboardHTML(rows, { monthLabel = "", myScore = null } = {}) {
  return `
    <section class="panel leaderboard">
      <div class="panel-head" style="margin-bottom:.6rem"><h2>Top guessers</h2><span class="chip">${esc(monthLabel)}</span></div>
      ${rows.length ? `<ol class="ranks">${rows.map((r, i) => `
        <li class="${i < 3 ? `top top-${i + 1}` : ""}">
          <span class="rank">${i + 1}</span>
          <span class="who-col"><strong>${esc(r.full_name || "Student")}</strong>${r.grade ? `<span>Grade ${esc(r.grade)}</span>` : ""}</span>
          <span class="score"><b>${r.correct}</b> of ${r.played}</span>
        </li>`).join("")}</ol>`
        : `<p class="empty">No correct guesses yet this month.</p>`}
      ${myScore !== null ? `<p class="muted small" style="margin:.7rem 0 0">You: ${myScore.correct} right out of ${myScore.played} this month.</p>` : ""}
    </section>`;
}
