// Two small charts: bars for the last days, and a grid of days.
// One colour each (more = darker), a tip on every mark, and the same
// numbers as a table for screen readers.
import { esc } from "./core.js";
import { todayISO, addDays, plural, mondayOfDay } from "./kit.js";

const say = (d, o = { weekday: "short", day: "numeric", month: "short" }) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { ...o, timeZone: "UTC" });
const table = (caption, rows) => `<table class="sr-only"><caption>${esc(caption)}</caption><tbody>${rows.map(([d, n]) => `<tr><th scope="row">${esc(d)}</th><td>${n}</td></tr>`).join("")}</tbody></table>`;

// values: one number for each day, the last one is today.
export function barsHTML(values, what = "thing") {
  const today = todayISO(), n = values.length, max = Math.max(1, ...values), top = values.lastIndexOf(max);
  const days = values.map((_, i) => addDays(today, i - n + 1));
  return `<div class="bars"><div class="bars-plot" aria-hidden="true">${values.map((v, i) => `
      <span class="day-bar ${i === n - 1 ? "now" : ""}" tabindex="-1" data-tip="${esc(`${say(days[i])}: ${plural(v, what)}`)}">${v && (i === top || i === n - 1) ? `<em>${v}</em>` : ""}<i style="--h:${v ? Math.max(4, (v / max) * 100) : 0}%;--i:${i}"></i></span>`).join("")}</div>
    <div class="bars-axis" aria-hidden="true"><span>${say(days[0], { day: "numeric", month: "short" })}</span><span>Today</span></div>
    ${table("Each day", values.map((v, i) => [say(days[i]), v]))}</div>`;
}

// counts: { "2026-12-23": 4, ... }. Weeks go left to right, Monday on top.
export function dayGridHTML(counts, weeks = 12, what = "thing") {
  const today = todayISO(), start = addDays(mondayOfDay(today), -7 * (weeks - 1));
  const cells = Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
  const step = (v) => (!v ? 0 : v < 2 ? 1 : v < 4 ? 2 : v < 7 ? 3 : 4);
  return `<div class="dgrid-wrap"><div class="dgrid" style="--w:${weeks}" role="img" aria-label="Days you took part, last ${weeks} weeks">${cells.map((d) => d > today ? `<i class="off"></i>`
    : `<i class="s${step(counts[d])} ${d === today ? "now" : ""}" data-tip="${esc(`${say(d)}: ${counts[d] ? plural(counts[d], what) : "nothing"}`)}"></i>`).join("")}</div>
    <div class="dgrid-key"><span>${say(start, { day: "numeric", month: "short" })} to today</span><span class="k">Less <i class="s0"></i><i class="s1"></i><i class="s2"></i><i class="s3"></i><i class="s4"></i> More</span></div></div>`;
}

// One tip for every [data-tip] mark: mouse, touch and keyboard.
let tip = null;
function showTip(el) {
  if (!tip) { tip = document.createElement("div"); tip.className = "chart-tip"; document.body.appendChild(tip); }
  tip.textContent = el.dataset.tip; tip.classList.add("on");
  const r = el.getBoundingClientRect(), w = tip.offsetWidth;
  tip.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
  tip.style.top = `${Math.max(8, r.top - tip.offsetHeight - 8)}px`;
}
document.addEventListener("pointerover", (e) => { const el = e.target.closest?.("[data-tip]"); el ? showTip(el) : tip?.classList.remove("on"); });
document.addEventListener("scroll", () => tip?.classList.remove("on"), { passive: true, capture: true });
