// My progress: only the student sees this page. Points, days and badges.
import { sb, $, esc, icon, requireUser, renderShell, displayName, initials, clubStyle, cacheGet, cacheSet, emptyHTML, installApp, isInstalled, passwordDialog, showError } from "./core.js";
import { photoHTML, coverOf } from "./photos.js";
import { countUp, num, addToCalendar } from "./live.js";
import { dayGridHTML } from "./charts.js";
import { loadCalendar, calRowHTML } from "./calendar.js";
import { todayISO, addDays, plural, shortDay } from "./kit.js";
import { artHTML } from "./art.js";

const profile = await requireUser(["student"]);
renderShell(profile, { active: "me", crumbs: ["KCMS", "My progress"] });

const LEVELS = [[0, "New here"], [10, "Curious"], [30, "Active"], [70, "Contributor"], [140, "Leader"], [250, "Legend"]];
// name, what to do, how far, goal, 3D object
const badges = (p) => [
  ["Club member", "Join a club", p.clubs, 1, "mark"], ["Three worlds", "Be in 3 clubs", p.clubs, 3, "medal"],
  ["Problem solver", "5 challenges right", p.challenges_right, 5, "science"], ["Pathfinder", "3 finds approved", p.finds, 3, "explorer"],
  ["Knows the country", "5 places guessed right", p.places_right, 5, "pin"], ["Voice", "3 posts approved", p.posts, 3, "megaphone"],
  ["Well liked", "25 hearts on your posts", p.hearts, 25, "heart"], ["Word smith", "10 sentences approved", p.sentences, 10, "english"],
  ["Storyteller", "5 lines in chain stories", p.story_lines, 5, "pencil"], ["Maker", "Finish a project", p.projects_done, 1, "gear"],
  ["Voter", "Vote in an election", p.votes, 1, "civics"], ["Helping hand", "Help on 2 campaigns", p.campaigns, 2, "health"],
  ["Speaker", "Take part in a debate", p.debates, 1, "mic"], ["Every day", "Take part on 20 days", Object.keys(p.days ?? {}).length, 20, "flame"],
].map(([name, how, have, goal, art]) => ({ name, how, have: Number(have) || 0, goal, art, got: Number(have) >= goal }));

const key = `me-page:${profile.id}`;
let data = cacheGet(key);
if (data) draw();
const [pr, cl] = await Promise.all([
  sb.rpc("my_progress"),
  sb.from("memberships").select("status, decided_at, club:clubs(slug, name, color, cover, meeting_time)").eq("user_id", profile.id),
]);
if (pr.error || !pr.data) { if (!data) showError(pr.error, "Could not load your progress."); }
else { data = { p: pr.data, clubs: (cl.data ?? []).filter((m) => m.club) }; cacheSet(key, data); draw(); }

function draw() {
  const { p, clubs } = data;
  const parts = [["Challenges", p.challenge_points], ["Exploration", p.explore_points], ["Guessing game", p.guess_points]].map(([k, v]) => [k, Number(v) || 0]);
  const points = parts.reduce((a, [, v]) => a + v, 0);
  const at = LEVELS.findLastIndex(([min]) => points >= min), next = LEVELS[at + 1], from = LEVELS[at][0];
  const list = badges(p), got = list.filter((b) => b.got), days = Object.keys(p.days ?? {}).length;
  $("#me-hero").innerHTML = `
    <div class="me-top"><span class="avatar big">${esc(initials(displayName(profile)))}</span><div><h1>${esc(displayName(profile))}</h1><p>${esc([profile.grade && `Grade ${profile.grade}`, LEVELS[at][1]].filter(Boolean).join(", "))}</p></div></div>
    <div class="me-level"><div class="lv-line"><span>${num(points)} points</span><span>${next ? `${next[0] - points} more to be “${next[1]}”` : "The highest level"}</span></div>
      <div class="lv-bar" role="img" aria-label="${points} points"><i style="--w:${next ? Math.max(3, ((points - from) / (next[0] - from)) * 100) : 100}%"></i></div>
      <p class="lv-from">${parts.map(([k, v]) => `${k} ${v}`).join(", ")}</p></div>
    <div class="me-stats">${[[p.clubs, "clubs"], [p.hearts, "hearts"], [Number(p.posts) + Number(p.sentences) + Number(p.finds), "posts"], [days, "days"]].map(([n, t]) => `<div>${num(n)}<span>${t}</span></div>`).join("")}</div>`;
  $("#me-days").innerHTML = `<div class="panel-head"><h2>Days you took part</h2><span class="chip">${plural(days, "day")}</span></div>${dayGridHTML(p.days ?? {})}`;
  $("#me-badges").innerHTML = `<div class="section-title"><h2>Badges</h2><span class="muted small">${got.length} of ${list.length}</span></div>
    <ul class="badges">${[...list].sort((a, b) => b.got - a.got || b.have / b.goal - a.have / a.goal).map((b) => `<li class="badge ${b.got ? "got" : ""}"><span class="medal">${artHTML(b.art)}${b.got ? "" : `<i>${icon("lock", 14)}</i>`}</span><b>${b.name}</b><small>${b.got ? "Earned" : b.how}</small>${b.got ? "" : `<div class="pj-bar"><i style="--w:${Math.min(100, (b.have / b.goal) * 100)}%"></i></div><small class="num">${Math.min(b.have, b.goal)} / ${b.goal}</small>`}</li>`).join("")}</ul>`;
  $("#me-clubs").innerHTML = `<div class="panel-head"><h2>My clubs</h2></div>${clubs.length ? `<div class="mini-clubs flat">${clubs.map((m) => `<a href="club.html?c=${encodeURIComponent(m.club.slug)}" style="${clubStyle(m.club)}"><span class="mini-ph">${photoHTML(coverOf(m.club.slug, m.club.cover), { sizes: "72px", max: 360, alt: "" })}</span><span class="who-col"><strong>${esc(m.club.name)}</strong><span>${m.status === "pending" ? "Waiting for approval" : esc(m.club.meeting_time || "Member")}</span></span>${icon("next", 18)}</a>`).join("")}</div>` : `${emptyHTML("You're not in a club yet.", "mark")}<p style="text-align:center"><a class="btn primary" href="home.html#all-clubs">Look at the clubs</a></p>`}`;
  countUp($("#content"));
}

import("./reach.js").then((m) => m.drawReach($("#me-phone"), { title: `<div class="panel-head"><h2>On my phone</h2></div>` })).then(() => { $("#me-phone").hidden = !$("#me-phone").innerHTML; }).catch(() => {});
$("#me-tools").innerHTML = `<div class="panel-head"><h2>Settings</h2></div><div class="tool-list">
  <button type="button" data-do="pw">${icon("key", 19)}<span><b>Change password</b><small>Do this if someone else knows it</small></span>${icon("next", 17)}</button>
  ${isInstalled() ? "" : `<button type="button" data-do="app">${icon("install", 19)}<span><b>Install the app</b><small>Opens from your home screen</small></span>${icon("next", 17)}</button>`}
  <button type="button" data-do="tour">${icon("spark", 19)}<span><b>Show me around</b><small>The short welcome tour again</small></span>${icon("next", 17)}</button>
  <a href="help.html">${icon("help", 19)}<span><b>Help and questions</b><small>How things work, and who can see what</small></span>${icon("next", 17)}</a></div>
  <p class="muted small" style="margin:.9rem 0 0">Only you see this page. Teachers and admins don't.</p>`;
$("#me-tools").addEventListener("click", (e) => { const d = e.target.closest("[data-do]")?.dataset.do; if (d === "pw") passwordDialog(profile); if (d === "app") installApp(); if (d === "tour") import("./welcome.js").then((m) => m.maybeWelcome(profile, { force: true })); });

// What I said I'm coming to, and what I saved.
let mine = [];
try { mine = (await loadCalendar(todayISO(), addDays(todayISO(), 60))).filter((r) => r.mine && (r.all_day || new Date(r.at) > Date.now() - 36e5)); } catch { /* shown as empty */ }
$("#me-next").innerHTML = `<div class="panel-head"><h2>My plans</h2></div>${mine.length ? `<ul class="plans">${mine.slice(0, 8).map((r) => `<li><span class="plan-day">${shortDay(r.day)}</span><ul>${calRowHTML(r, mine.indexOf(r))}</ul></li>`).join("")}</ul>` : emptyHTML("Nothing planned. Say “I'm coming” to an event, or save a scholarship.", "calendar")}`;
$("#me-next").addEventListener("click", (e) => { const b = e.target.closest("[data-ics]"); if (!b) return; const r = mine[Number(b.dataset.ics)]; addToCalendar({ title: r.title, place: r.place, starts: r.at, allDay: r.all_day, id: `${r.kind}-${r.ref}` }); });
