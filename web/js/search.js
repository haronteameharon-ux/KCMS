// "What are you looking for?": pages, clubs, features and everything public
// in the school, in one box.
import { sb, $, esc, icon, FEATURES, openDialog, cacheGet, cacheSet, installApp, isInstalled, passwordDialog } from "./core.js";

const RECENT = "searches";
const ICON = { Page: "grid", Club: "users", Feature: "next", News: "news", Event: "calendar", Project: "wrench", Post: "chat", Team: "shirt", Word: "bulb", Scholarship: "cap", Class: "cap", Competition: "trophy", Do: "arrow" };
const TAB = { football: "matches", facilities: "requests" };

function pages(profile) {
  const student = profile.kind === "student";
  return [
    ...(student ? [["Home", "home.html"], ["All clubs", "home.html#all-clubs"], ["Other clubs", "other-clubs.html"], ["My progress and badges", "me.html"], ["School calendar", "home.html#week"]] : []),
    ...(profile.kind === "club_admin" ? [["Club dashboard", "club-admin.html"], ["Join requests", "club-admin.html#requests-panel"], ["Welcome page and club photo", "club-admin.html#about-panel"]] : []),
    ...(profile.kind === "school_admin" ? [["School dashboard", "admin.html"], ["Clubs", "admin.html#clubs"], ["People and passwords", "admin.html#people"], ["School announcement", "admin.html#news"], ["Edit help and questions", "admin.html#faq"]] : []),
    ["Scholarships", "scholarships.html"], ["Trace it: report trash, no recycle bin, no soap…", "campus.html"], ["Help and questions", "help.html"],
  ].map(([title, link]) => ({ kind: "Page", title, detail: "", link }));
}

export async function openSearch(profile) {
  if ($(".search-dialog")) return;
  const form = openDialog({ title: "Search", submitLabel: "Search", body: `
    <label class="search-pill big">${icon("search", 20)}<input name="q" type="search" maxlength="60" autocomplete="off" enterkeyhint="search" placeholder="What are you looking for?" aria-label="Search the school"></label>
    <div class="s-out" role="listbox" aria-label="Results"></div>` });
  const dlg = form.closest("dialog"); dlg.classList.add("search-dialog");
  form.querySelector(".form-actions").remove();
  const out = $(".s-out", form), input = form.q;
  let clubs = cacheGet("clubs") ?? [], at = 0, rows = [], ticket = 0, timer = 0;
  sb.from("clubs").select("id, slug, name, tagline, features").order("sort_order").then(({ data }) => { if (data) { clubs = data; cacheSet("clubs", data); draw(); } });

  const local = (q) => {
    const hit = (t) => t.toLowerCase().includes(q);
    const doing = [
      ...(isInstalled() ? [] : [{ kind: "Do", title: "Install the app", run: installApp }]),
      { kind: "Do", title: "Change my password", run: () => passwordDialog(profile) },
    ].filter((d) => hit(d.title));
    const feats = clubs.flatMap((c) => (c.features ?? []).map((f) => [c, FEATURES.find((x) => x.key === f)])).filter(([, f]) => f && (hit(f.label) || hit(f.hint)))
      .map(([c, f]) => ({ kind: "Feature", title: f.label, detail: c.name, link: `club.html?c=${encodeURIComponent(c.slug)}#${TAB[f.key] ?? f.key}` }));
    return [...pages(profile).filter((p) => hit(p.title)), ...clubs.filter((c) => hit(`${c.name} ${c.tagline}`)).map((c) => ({ kind: "Club", title: c.name, detail: c.tagline, link: `club.html?c=${encodeURIComponent(c.slug)}` })), ...feats.slice(0, 8), ...doing];
  };
  let remote = [];
  function draw() {
    const q = input.value.trim().toLowerCase();
    if (!q) {
      const recent = cacheGet(RECENT) ?? [];
      rows = pages(profile);
      out.innerHTML = `${recent.length ? `<div class="s-recent"><span class="muted small">Last searches</span>${recent.map((r) => `<button type="button" class="chip-btn" data-again="${esc(r)}">${esc(r)}</button>`).join("")}</div>` : ""}${list()}`;
      return;
    }
    rows = [...local(q), ...remote];
    out.innerHTML = rows.length ? list() : `<p class="empty">Nothing found for “${esc(input.value.trim())}”. Try one shorter word.</p>`;
  }
  const list = () => { at = Math.min(at, rows.length - 1); if (at < 0) at = 0; return rows.map((r, i) => `<a role="option" aria-selected="${i === at}" class="s-row ${i === at ? "on" : ""}" data-i="${i}" href="${esc(r.link ?? "#")}"><span class="s-ico">${icon(ICON[r.kind] ?? "next", 18)}</span><span class="who-col"><strong>${esc(r.title)}</strong>${r.detail ? `<span>${esc(r.detail)}</span>` : ""}</span><span class="chip">${esc(r.kind === "Do" ? "Action" : r.kind)}</span></a>`).join(""); };
  const go = (r, e) => {
    if (!r) return;
    const q = input.value.trim();
    if (q) cacheSet(RECENT, [q, ...(cacheGet(RECENT) ?? []).filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 5));
    if (r.run) { e?.preventDefault(); form.close(); return r.run(); }
    // A link to another part of the page we are on: close, then go there.
    form.close();
    if (!e || e.type !== "click") location.href = r.link;
  };
  input.addEventListener("input", () => {
    at = 0; remote = []; draw();
    clearTimeout(timer);
    const q = input.value.trim(), my = ++ticket;
    if (q.length < 2) return;
    timer = setTimeout(async () => {
      const { data } = await sb.rpc("school_search", { q });
      if (my !== ticket) return;
      remote = data ?? []; draw();
    }, 220);
  });
  form.addEventListener("submit", (e) => { e.preventDefault(); go(rows[at]); });
  input.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    at = (at + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % Math.max(1, rows.length);
    out.querySelectorAll(".s-row").forEach((el, i) => { el.classList.toggle("on", i === at); el.setAttribute("aria-selected", i === at); if (i === at) el.scrollIntoView({ block: "nearest" }); });
  });
  out.addEventListener("click", (e) => {
    const again = e.target.closest("[data-again]");
    if (again) { input.value = again.dataset.again; input.dispatchEvent(new Event("input")); input.focus(); return; }
    const r = e.target.closest("[data-i]");
    if (r) go(rows[Number(r.dataset.i)], e);
  });
  draw(); input.focus();
}
