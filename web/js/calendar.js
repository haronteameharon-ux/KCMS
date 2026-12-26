// The school calendar: a row of days, or the whole month, with everything
// that has a date (events, matches, debates, votes, last days to apply).
import { sb, $, esc, icon, clubStyle } from "./core.js";
import { must, todayISO, addDays, plural, mondayOfDay as mondayOf } from "./kit.js";
import { addToCalendar, slideIn } from "./live.js";

const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Addis_Ababa", year: "numeric", month: "2-digit", day: "2-digit" });
export const dayOf = (iso) => fmt.format(new Date(iso));
export const timeOf = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", timeZone: "Africa/Addis_Ababa" });
const utc = (d) => new Date(`${d}T00:00:00Z`);
const label = (d, o) => utc(d).toLocaleDateString(undefined, { timeZone: "UTC", ...o });
const KIND = { event: "Event", match: "Match", debate: "Debate", campaign: "Campaign", vote: "Vote", deadline: "Last day", closes: "Ends" };

export async function loadCalendar(from, to) {
  const rows = await must(sb.rpc("school_calendar", { p_from: from, p_to: to }));
  return (rows ?? []).map((r) => ({ ...r, day: dayOf(r.at) }));
}
export const calLink = (r) => r.tab === "page" ? `scholarships.html?s=${r.ref}` : `club.html?c=${encodeURIComponent(r.club_slug)}#${r.tab}`;

export function calRowHTML(r, i = 0) {
  return `<li class="cal-row" style="${clubStyle({ color: r.color })};--i:${i}">
    <time>${r.all_day ? "All day" : timeOf(r.at)}</time>
    <a href="${esc(calLink(r))}"><strong>${esc(r.title)}</strong><span>${KIND[r.kind] ?? ""}, ${esc(r.club_name)}${r.place ? `, ${esc(r.place)}` : ""}</span></a>
    ${r.mine ? `<span class="chip ok">${icon("check", 13)} ${r.kind === "deadline" ? "Saved" : "You're in"}</span>` : ""}
    <button type="button" class="icon-btn" data-ics="${i}" title="Add to my phone's calendar" aria-label="Add ${esc(r.title)} to my calendar">${icon("calendar", 17)}</button>
  </li>`;
}

export function mountCalendar(el, { mine = false } = {}) {
  const today = todayISO();
  let mode = "week", anchor = mondayOf(today), pick = today, rows = [], range = null, onlyMine = mine;
  const span = () => {
    if (mode === "week") return [anchor, addDays(anchor, 6)];
    const first = `${anchor.slice(0, 7)}-01`, start = mondayOf(first);
    return [start, addDays(start, 41)];
  };
  async function load(dir = 0) {
    const [a, b] = span();
    // Ask for a bit more than is shown, so the next step is instant.
    if (!range || a < range[0] || b > range[1]) {
      const from = addDays(a, -7), to = addDays(a, 50);
      draw(dir);
      try { rows = await loadCalendar(from, to); range = [from, to]; }
      catch { $(".cal-list", el).innerHTML = `<p class="empty">Could not load the calendar. Check your internet.</p>`; return; }
      dir = 0;
    }
    draw(dir);
  }
  function draw(dir = 0) {
    const [a] = span(), count = mode === "week" ? 7 : 42, month = anchor.slice(0, 7);
    const shown = onlyMine ? rows.filter((r) => r.mine) : rows;
    const day = (d) => {
      const list = shown.filter((r) => r.day === d), colors = [...new Set(list.map((r) => r.color))].slice(0, 3);
      return `<button type="button" class="cal-day ${d === today ? "is-today" : ""} ${d === pick ? "on" : ""} ${mode === "month" && d.slice(0, 7) !== month ? "out" : ""}" data-day="${d}" aria-pressed="${d === pick}" aria-label="${label(d, { weekday: "long", day: "numeric", month: "long" })}, ${list.length ? plural(list.length, "thing") : "nothing"}">
        ${mode === "week" ? `<small>${label(d, { weekday: "short" })}</small>` : ""}<b>${Number(d.slice(8))}</b><i>${colors.map((c) => `<u style="background:${esc(c)}"></u>`).join("")}</i></button>`;
    };
    const list = shown.filter((r) => r.day === pick);
    const next = shown.find((r) => r.day > pick && r.day >= today);
    el.innerHTML = `
      <div class="cal-head">
        <h2>${mode === "week" ? (a === mondayOf(today) ? "This week" : `${label(a, { day: "numeric", month: "short" })} to ${label(addDays(a, 6), { day: "numeric", month: "short" })}`) : label(`${month}-01`, { month: "long", year: "numeric" })}</h2>
        <div class="cal-tools">
          ${pick !== today || a > today || addDays(a, count - 1) < today ? `<button type="button" class="btn small" data-now>Today</button>` : ""}
          <button type="button" class="icon-btn" data-step="-1" aria-label="${mode === "week" ? "Week" : "Month"} before">${icon("back", 18)}</button>
          <button type="button" class="icon-btn" data-step="1" aria-label="Next ${mode}">${icon("next", 18)}</button>
          <button type="button" class="btn small" data-mode>${mode === "week" ? "Month" : "Week"}</button>
        </div>
      </div>
      ${mode === "month" ? `<div class="cal-names" aria-hidden="true">${[0, 1, 2, 3, 4, 5, 6].map((i) => `<span>${label(addDays(a, i), { weekday: "short" })}</span>`).join("")}</div>` : ""}
      <div class="cal-days ${mode}">${Array.from({ length: count }, (_, i) => day(addDays(a, i))).join("")}</div>
      <div class="cal-list" aria-live="polite">
        <p class="cal-pick"><b>${pick === today ? "Today" : pick === addDays(today, 1) ? "Tomorrow" : label(pick, { weekday: "long", day: "numeric", month: "long" })}</b>
          <button type="button" class="chip-btn ${onlyMine ? "on" : ""}" data-mine aria-pressed="${onlyMine}">Only mine</button></p>
        ${list.length ? `<ul>${list.map((r) => calRowHTML(r, rows.indexOf(r))).join("")}</ul>`
          : `<p class="cal-none">${range ? (next ? `Nothing on this day. Next: <button type="button" data-go="${next.day}">${esc(next.title)}, ${label(next.day, { weekday: "short", day: "numeric", month: "short" })}</button>` : "Nothing on this day.") : "Loading…"}</p>`}
      </div>`;
    if (dir) slideIn($(".cal-days", el), dir);
  }
  el.addEventListener("click", (e) => {
    const t = (s) => e.target.closest(s);
    if (t("[data-ics]")) { const r = rows[Number(t("[data-ics]").dataset.ics)]; return addToCalendar({ title: r.title, place: r.place, starts: r.at, allDay: r.all_day, id: `${r.kind}-${r.ref}` }); }
    if (t("[data-day]")) { pick = t("[data-day]").dataset.day; if (mode === "month") anchor = pick; draw(); $(`[data-day="${pick}"]`, el)?.focus({ preventScroll: true }); return slideIn($(".cal-list ul, .cal-none", el), 1); }
    if (t("[data-go]")) { pick = t("[data-go]").dataset.go; anchor = mode === "week" ? mondayOf(pick) : pick; return load(1); }
    if (t("[data-mine]")) { onlyMine = !onlyMine; return draw(); }
    if (t("[data-now]")) { const back = anchor > today; pick = today; anchor = mode === "week" ? mondayOf(today) : today; return load(back ? -1 : 1); }
    if (t("[data-mode]")) { mode = mode === "week" ? "month" : "week"; anchor = mode === "week" ? mondayOf(pick) : pick; return load(); }
    if (t("[data-step]")) {
      const n = Number(t("[data-step]").dataset.step);
      if (mode === "week") { anchor = addDays(anchor, 7 * n); pick = anchor <= today && today <= addDays(anchor, 6) ? today : anchor; }
      else { const d = utc(`${anchor.slice(0, 7)}-01`); d.setUTCMonth(d.getUTCMonth() + n); anchor = d.toISOString().slice(0, 10); pick = anchor.slice(0, 7) === today.slice(0, 7) ? today : anchor; }
      return load(n);
    }
  });
  // Swipe the days to move a week.
  let x0 = null;
  el.addEventListener("pointerdown", (e) => { x0 = e.target.closest(".cal-days") ? e.clientX : null; });
  el.addEventListener("pointerup", (e) => { if (x0 !== null && Math.abs(e.clientX - x0) > 60) $(`[data-step="${e.clientX < x0 ? 1 : -1}"]`, el).click(); x0 = null; });
  load();
  return { reload: () => { range = null; load(); }, rows: () => rows };
}
