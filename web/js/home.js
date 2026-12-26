// The student's first page: what to do today, the week, my clubs, the news.
// "Clubs" in the menu shows the second view of this same page (#all-clubs).
import {
  sb, $, $$, esc, requireUser, renderShell, setActiveNav, displayName, showError, emptyHTML,
  announcementHTML, clubStyle, icon, FEATURES, featureName, cacheGet, cacheSet,
} from "./core.js";
import { leadStoryHTML, storyHTML, orderStories, NEWS_NAME } from "./news.js";
import { photoHTML, coverOf } from "./photos.js";
import { countUp, ringHTML, num, weather, rememberCard, liveChip, slideIn, calm } from "./live.js";
import { mountCalendar } from "./calendar.js";
import { timeLeft, plural } from "./kit.js";
import { artHTML, clubArt, DO_ART } from "./art.js";
import { maybeWelcome } from "./welcome.js";

const SCHOOL_AT = [13.49, 39.47];                       // Mekelle, for the weather
const profile = await requireUser(["student"]);
const viewNow = () => (location.hash === "#all-clubs" ? "clubs" : "home");
renderShell(profile, { active: viewNow(), crumbs: ["KCMS", viewNow() === "clubs" ? "Clubs" : "Home"] });

let clubs = [], clubById = new Map(), mine = new Map(), counts = new Map(), news = [], stories = [], todo = null, filter = "all";

// ---------------------------------------------------------------- Greeting
const first = displayName(profile).split(" ")[0];
function greet() {
  const now = new Date(), h = now.getHours();
  $("#greeting").textContent = `${h < 5 ? "Hello" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"}, ${first}`;
  $("#today-date").textContent = now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" });
  $("#today-clock").textContent = now.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  $("#today").dataset.part = h < 5 || h >= 19 ? "night" : h < 12 ? "morning" : h < 17 ? "day" : "evening";
}
greet(); setInterval(greet, 20000);
weather(...SCHOOL_AT).then((w) => { if (w) { const el = $("#weather"); el.innerHTML = `${icon(w.icon, 19)}<b>${w.temp}°</b>`; el.title = `${w.label} in Mekelle`; el.setAttribute("aria-label", `${w.temp} degrees, ${w.label} in Mekelle`); el.hidden = false; } });

// ---------------------------------------------------------------- Two views
let calendar = null;
function showView(scroll = true) {
  const v = viewNow();
  $$("[data-view]").forEach((el) => { el.hidden = el.dataset.view !== v; });
  setActiveNav(v);
  const crumb = $(".crumbs .current"); if (crumb) crumb.textContent = v === "clubs" ? "Clubs" : "Home";
  if (v === "home" && !calendar) calendar = mountCalendar($("#week"));
  if (scroll) { scrollTo({ top: 0 }); const el = $(`[data-view="${v}"]`); slideIn(v === "clubs" ? el : $("#content"), v === "clubs" ? 1 : -1); }
  if (location.hash === "#week") $("#week").scrollIntoView({ block: "center" });
}
showView(false);
addEventListener("hashchange", () => showView());
document.addEventListener("click", (e) => {
  const a = e.target.closest('a[href="home.html"]');
  if (a && !e.ctrlKey && !e.metaKey) { e.preventDefault(); if (location.hash) { history.pushState(null, "", "home.html"); showView(); } else scrollTo({ top: 0, behavior: calm() ? "auto" : "smooth" }); }
  const card = e.target.closest("a[data-grow]");
  if (card) rememberCard(card, card.dataset.grow);
});
addEventListener("popstate", () => showView());

// ---------------------------------------------------------------- Loading
async function load() {
  const [clubsRes, mineRes, countsRes, newsRes, storiesRes, todoRes] = await Promise.all([
    sb.from("clubs").select("id, slug, name, tagline, description, color, features, cover").order("sort_order").order("name"),
    sb.from("memberships").select("club_id, status").eq("user_id", profile.id),
    sb.rpc("club_counts"),
    // The database only returns school news + news of clubs I belong to.
    sb.from("announcements").select("*").order("created_at", { ascending: false }).limit(20),
    // Kallamino News from every club that has it switched on.
    sb.from("news_articles").select("*").eq("channel", "news").order("published_at", { ascending: false }).limit(6),
    sb.rpc("my_today"),
  ]);
  if (clubsRes.error) { if (!todo) drawToday([]); return showError(clubsRes.error, saved ? "Couldn't refresh. Showing the saved copy." : "Could not load clubs."); }
  const fresh = {
    clubs: clubsRes.data ?? [],
    mine: (mineRes.data ?? []).map((m) => [m.club_id, m.status]),
    counts: (countsRes.data ?? []).map((c) => [c.club_id, Number(c.members)]),
    news: newsRes.data ?? [],
    stories: storiesRes.data ?? [],
    todo: todoRes.data ?? [],
  };
  cacheSet(cacheKey, fresh);
  apply(fresh);
  render();
}
function apply(d) {
  clubs = d.clubs; clubById = new Map(clubs.map((c) => [c.id, c]));
  mine = new Map(d.mine); counts = new Map(d.counts);
  news = d.news; stories = d.stories ?? []; todo = d.todo ?? null;
}
// ---------------------------------------------------------------- Football now
async function liveNow() {
  const { data } = await sb.from("sport_matches").select("id, club_id, kickoff, home:sport_teams!sport_matches_home_team_id_fkey(name), away:sport_teams!sport_matches_away_team_id_fkey(name)")
    .eq("status", "scheduled").lte("kickoff", new Date().toISOString()).gt("kickoff", new Date(Date.now() - 2 * 3600e3).toISOString()).limit(3);
  const list = (data ?? []).filter((m) => clubById.has(m.club_id) && m.home && m.away);
  $("#live-now").innerHTML = list.map((m) => `
    <a class="live-row" href="club.html?c=${encodeURIComponent(clubById.get(m.club_id).slug)}&m=${m.id}#matches">${liveChip("Being played")}
      <span>${esc(m.home.name)}</span><b>v</b><span>${esc(m.away.name)}</span></a>`).join("");
}

// ---------------------------------------------------------------- Today
const DO = {
  election: ["Vote now", "Voting is open"], challenge: ["Solve it", "Weekly challenge"], poll: ["Give your vote", "Poll"], quiz: ["Make a guess", "Guess the place"],
  word: ["Write a sentence", "Word of the day"], debate: ["Say what you think", "Debate"], contest: ["Pick a favourite", "Contest"], explore: ["Start looking", "Exploration challenge"],
};
let order = [];
const cardHTML = (t, i) => `
  <article class="focus-card" data-i="${i}" style="${clubStyle({ color: t.color })};--p:${i}" ${i ? "inert" : ""}>
    ${photoHTML(coverOf(t.club_slug, t.cover), { sizes: "(min-width: 900px) 620px, 92vw", max: 960, eager: i === 0, alt: "" })}${artHTML(DO_ART[t.kind], { cls: "float", eager: i === 0 })}
    <div class="focus-in">
      <div class="k-chips"><span class="chip light">${esc(DO[t.kind][1])}</span>${t.closes_at ? `<span class="chip light">${icon("clock", 13)} ${timeLeft(t.closes_at)}</span>` : ""}</div>
      <h2>${esc(t.title)}</h2><p>${esc(t.club_name)}</p>
      <div class="focus-foot"><a class="btn primary" href="club.html?c=${encodeURIComponent(t.club_slug)}#${t.tab}">${DO[t.kind][0]}</a>
        ${order.length > 1 ? `<button type="button" class="btn ghost" data-later>Next ${icon("next", 16)}</button>` : ""}</div>
    </div>
  </article>`;
function drawToday(list) {
  const open = list.filter((t) => !t.done), done = list.length - open.length;
  if (order.length !== open.length || order.some((o) => !open.some((t) => t.kind === o.kind && t.ref === o.ref))) order = open;
  const box = $("#focus");
  if (order.length) {
    box.className = `focus-stack ${order.length > 1 ? "two" : ""} ${order.length > 2 ? "three" : ""}`;
    box.innerHTML = order.slice(0, 3).map(cardHTML).join("");
  } else {
    const joined = [...mine.values()].includes("approved");
    box.className = "focus-stack";
    box.innerHTML = `<article class="focus-card calm-card">${photoHTML(`photo:${list.length ? "kshs-graduation" : joined ? "kshs-campus" : "kshs-assembly"}`, { sizes: "(min-width: 900px) 620px, 92vw", max: 960, alt: "" })}${artHTML(list.length ? "trophy" : joined ? "clock" : "mark", { cls: "float" })}<div class="focus-in">
      <h2>${list.length ? "All done for today" : joined ? "Nothing to do right now" : "Find your first club"}</h2>
      <p>${list.length ? "You did everything that was open. Well done." : joined ? "New votes, challenges and quizzes from your clubs show up here." : "Join a club and its votes, challenges and events will show up here."}</p>
      <div class="focus-foot">${joined ? `<a class="btn primary" href="me.html">See my progress</a>` : `<a class="btn primary" href="#all-clubs">Look at the clubs</a>`}</div></div></article>`;
  }
  $("#progress").innerHTML = list.length
    ? `${ringHTML(done, list.length, { label: `${done} of ${list.length} things done` })}<div><h3>Today</h3><p>${done} of ${plural(list.length, "thing")} done</p></div>`
    : `<div class="count-tile">${num([...mine.values()].filter((s) => s === "approved").length)}<span>of my clubs</span></div><div><h3>My progress</h3><p><a href="me.html">Points and badges</a></p></div>`;
  countUp($("#today"));
}
$("#focus").addEventListener("click", (e) => { if (e.target.closest("[data-later]")) later(); });
let sx = null;
$("#focus").addEventListener("pointerdown", (e) => { sx = e.clientX; });
$("#focus").addEventListener("pointerup", (e) => { if (sx !== null && sx - e.clientX > 60 && order.length > 1) later(); sx = null; });
// The top card slides away and goes to the back; the next one comes forward.
async function later() {
  const top = $('.focus-card[data-i="0"]');
  if (!top || top.dataset.going) return;
  top.dataset.going = "1";
  if (!calm()) {
    $$(".focus-card").forEach((c) => { if (c !== top) c.style.setProperty("--p", c.dataset.i - 1); });
    await top.animate([{ transform: "none", opacity: 1 }, { transform: "translateX(-112%) rotate(-5deg)", opacity: 0 }], { duration: 300, easing: "cubic-bezier(.5,0,.75,.4)", fill: "forwards" }).finished;
  }
  order = [...order.slice(1), order[0]];
  $("#focus").innerHTML = order.slice(0, 3).map(cardHTML).join("");
  $("#focus .btn.primary")?.focus({ preventScroll: true });
}

// ---------------------------------------------------------------- Clubs
const WORDS = (c) => (c.features ?? []).filter((f) => f !== "events" && FEATURES.some((x) => x.key === f)).map((f) => featureName(f, c));
function clubCard(club, { row = false } = {}) {
  const status = mine.get(club.id), n = counts.get(club.id) ?? 0;
  return `
    <a class="club-card" data-grow="${esc(club.slug)}" href="club.html?c=${encodeURIComponent(club.slug)}" style="${clubStyle(club)}">
      ${photoHTML(coverOf(club.slug, club.cover), { sizes: row ? "260px" : "(min-width: 1100px) 340px, (min-width: 640px) 45vw, 92vw", max: 960, alt: "" })}${artHTML(clubArt(club.slug))}
      <div class="club-in">
        <h3>${esc(club.name)}</h3>
        <p>${esc(club.tagline || WORDS(club).slice(0, 3).join(", ") || club.description)}</p>
        <div class="bottom">
          <span class="chip light">${icon("users", 13)} ${plural(n, "member")}</span>
          ${status === "approved" ? `<span class="chip dark">${icon("check", 13)} Member</span>` : status === "pending" ? `<span class="chip pending">Waiting for approval</span>` : ""}
        </div>
      </div>
    </a>`;
}
function renderClubs() {
  const q = $("#club-search").value.trim().toLowerCase();
  const list = clubs.filter((c) => (filter === "all" || (filter === "mine") === mine.has(c.id)) && (!q || `${c.name} ${c.tagline} ${c.description} ${WORDS(c).join(" ")}`.toLowerCase().includes(q)));
  $("#club-grid").innerHTML = list.length ? list.map((c) => clubCard(c)).join("")
    : emptyHTML(q ? "No club matches your search." : filter === "mine" ? "You haven't joined a club yet. Press All and look around." : filter === "new" ? "You're in every club!" : "No clubs yet.", q ? "search" : "mark");
}
$("#club-search").addEventListener("input", renderClubs);
$("#club-filter").addEventListener("click", (e) => {
  const b = e.target.closest("[data-filter]"); if (!b) return;
  filter = b.dataset.filter;
  $$("#club-filter button").forEach((x) => x.classList.toggle("active", x === b));
  renderClubs(); slideIn($("#club-grid"), 1);
});

function renderStories() {
  const box = $("#news-strip");
  box.classList.toggle("hidden", !stories.length);
  if (!stories.length) return;
  const [lead, ...rest] = orderStories(stories);
  const paperClub = clubById.get(lead.club_id);
  box.innerHTML = `
    <div class="news-strip-head">
      <h2 class="paper-name">${NEWS_NAME}</h2>
      ${paperClub ? `<a href="club.html?c=${encodeURIComponent(paperClub.slug)}#news">All stories</a>` : ""}
    </div>
    <div class="front">
      ${leadStoryHTML(lead)}
      <div class="stories">${rest.slice(0, 3).map(storyHTML).join("")}</div>
    </div>`;
}

function render() {
  if (todo) drawToday(todo);
  renderStories();
  const myClubs = clubs.filter((c) => mine.get(c.id) === "approved"), others = clubs.filter((c) => !mine.has(c.id));
  $("#my-clubs-section").classList.toggle("hidden", !myClubs.length);
  $("#my-clubs").innerHTML = myClubs.map((c) => clubCard(c, { row: true })).join("");
  $("#more-clubs-section").classList.toggle("hidden", !others.length);
  $("#more-title").textContent = myClubs.length ? "Clubs you could join" : "Pick a club";
  $("#more-clubs").innerHTML = others.slice(0, 5).map((c) => `
    <a data-grow="${esc(c.slug)}" href="club.html?c=${encodeURIComponent(c.slug)}" style="${clubStyle(c)}"><span class="mini-ph">${photoHTML(coverOf(c.slug, c.cover), { sizes: "72px", max: 360, alt: "" })}</span>
      <span class="who-col"><strong>${esc(c.name)}</strong><span>${plural(counts.get(c.id) ?? 0, "member")}</span></span>${icon("next", 18)}</a>`).join("");
  $("#clubs-line").textContent = `${plural(clubs.length, "club")} at Kallamino. You're in ${myClubs.length || "none yet"}.`;
  renderClubs();

  $("#news-count").textContent = news.length ? `${news.length} latest` : "";
  $("#announcements").innerHTML = news.length
    ? news.map((a) => {
        const club = a.club_id ? clubById.get(a.club_id) : null;
        const source = club
          ? { label: club.name, style: clubStyle(club) + ";background:var(--club);color:var(--club-ink)" }
          : { label: "School", style: "background:var(--sky);color:var(--sky-ink)" };
        return announcementHTML(a, { source });
      }).join("")
    : emptyHTML("No announcements yet. Join a club to see its news here.", "megaphone");
}

// ---------------------------------------------------------------- Start (last, when every part above is ready)
// Draw straight away from the copy saved last time, then refresh.
const cacheKey = `home:${profile.id}`;
const saved = cacheGet(cacheKey);
if (saved) { apply(saved); render(); }
await load();
// Reminders for events tomorrow (also sent every morning by the database).
sb.rpc("event_reminders").then(() => {}, () => {});
// Answers of the challenges and games that have closed (also sent by the database).
sb.rpc("send_answers").then(() => {}, () => {});
// A day before a match (line-up missing) and after it (add the result).
sb.rpc("match_reminders").then(() => {}, () => {});
liveNow(); setInterval(() => { if (!document.hidden) liveNow(); }, 45000);
if (!location.hash) maybeWelcome(profile);
