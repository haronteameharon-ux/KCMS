// The bar under the club photo of a dashboard: one button for each part of the
// page. It reads the parts from the page itself, so a new part of a club gets
// its button without any extra work here.
import { $$, esc } from "./core.js";
import { TAB_ART, artCss } from "./art.js";

export function jumpBar(bar) {
  let parts = [], waiting = new Map(), current = "", still = false, restY = 0, timer = 0, frame = 0;
  const calm = matchMedia("(prefers-reduced-motion: reduce)");

  const name = (title) => (title.length > 18 ? title.split(" & ")[0] : title);   // "Classes & competitions" -> "Classes"

  function draw() {
    parts = $$("section.panel[id]").filter((s) => s.querySelector("h2"));
    for (const s of parts) {                                        // an empty part shows its own object
      const art = TAB_ART[s.id.replace(/-(admin|panel)$/, "")]; if (art) s.style.setProperty("--tab-art", artCss(art));
    }
    const link = (id, label, n) => `<a href="#${id}" ${id === current ? 'class="on" aria-current="true"' : ""}>${esc(label)}${n ? `<b aria-label="${n} waiting">${n}</b>` : ""}</a>`;
    bar.innerHTML = link("hero", "Overview", 0) + parts.map((s) => link(s.id, name(s.querySelector("h2").textContent.trim()), waiting.get(s.id))).join("");
    look();
  }

  function mark(id) {
    if (id === current) return;
    current = id;
    for (const a of bar.children) {
      const on = a.getAttribute("href") === `#${id}`;
      a.classList.toggle("on", on); if (on) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current");
      if (on) bar.scrollTo({ left: a.offsetLeft - (bar.clientWidth - a.offsetWidth) / 2, behavior: calm.matches ? "auto" : "smooth" });
    }
  }

  // Which part is under the bar now?
  function look() {
    frame = 0;
    if (still) return;
    const line = bar.getBoundingClientRect().bottom + 40;
    let id = "hero", best = -Infinity;
    for (const s of parts) { const top = s.getBoundingClientRect().top; if (top <= line && top > best + 1) { best = top; id = s.id; } }
    mark(id);
  }

  function go(id) {
    still = true; restY = NaN; mark(id); settle();
    history.replaceState(null, "", id === "hero" ? location.pathname : `#${id}`);
    const behavior = calm.matches ? "auto" : "smooth";
    if (id === "hero") scrollTo({ top: 0, behavior }); else document.getElementById(id)?.scrollIntoView({ behavior, block: "start" });
  }
  // After a tap the chosen button stays lit until the person scrolls on.
  const settle = () => { clearTimeout(timer); timer = setTimeout(() => { restY = scrollY; }, 180); };

  bar.addEventListener("click", (e) => { const a = e.target.closest("a"); if (!a) return; e.preventDefault(); go(a.getAttribute("href").slice(1)); });
  addEventListener("scroll", () => {
    if (still && Number.isNaN(restY)) return settle();
    if (still && Math.abs(scrollY - restY) < 40) return;
    still = false; frame ||= requestAnimationFrame(look);
  }, { passive: true });

  draw();
  return { draw, go, waiting: (map) => { waiting = map; draw(); } };
}
