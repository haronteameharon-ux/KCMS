import {
  sb, $, esc, requireUser, renderShell, displayName, showError, emptyHTML,
  announcementHTML, clubStyle, icon, SCHOOL_NAME, cacheGet, cacheSet,
} from "./core.js";
import { leadStoryHTML, storyHTML, orderStories, NEWS_NAME } from "./news.js";

const profile = await requireUser(["student"]);
renderShell(profile, { active: location.hash === "#all-clubs" ? "clubs" : "home", crumbs: ["Home", "Overview"] });

$("#greeting").textContent = `Hello, ${displayName(profile).split(" ")[0]}`;
$("#school-name").textContent = SCHOOL_NAME;

let clubs = [];
let clubById = new Map();
let mine = new Map();
let counts = new Map();
let news = [];
let stories = [];

// Draw straight away from the copy saved last time, then refresh.
const cacheKey = `home:${profile.id}`;
const saved = cacheGet(cacheKey);
if (saved) { apply(saved); render(); }

const [clubsRes, mineRes, countsRes, newsRes, storiesRes] = await Promise.all([
  sb.from("clubs").select("id, slug, name, tagline, description, color, features").order("sort_order").order("name"),
  sb.from("memberships").select("club_id, status").eq("user_id", profile.id),
  sb.rpc("club_counts"),
  // The database only returns school news + news of clubs I belong to.
  sb.from("announcements").select("*").order("created_at", { ascending: false }).limit(20),
  // Kallamino News from every club that has it switched on.
  sb.from("news_articles").select("*").eq("channel", "news").order("published_at", { ascending: false }).limit(6),
]);
if (clubsRes.error) {
  showError(clubsRes.error, saved ? "Couldn't refresh. Showing saved copy." : "Could not load clubs.");
} else {
  const fresh = {
    clubs: clubsRes.data ?? [],
    mine: (mineRes.data ?? []).map((m) => [m.club_id, m.status]),
    counts: (countsRes.data ?? []).map((c) => [c.club_id, Number(c.members)]),
    news: newsRes.data ?? [],
    stories: storiesRes.data ?? [],
  };
  cacheSet(cacheKey, fresh);
  apply(fresh);
  render();
}

if (location.hash === "#all-clubs") $("#all-clubs").scrollIntoView();

// ------------------------------------------------------------------
function apply(d) {
  clubs = d.clubs;
  clubById = new Map(clubs.map((c) => [c.id, c]));
  mine = new Map(d.mine);
  counts = new Map(d.counts);
  news = d.news;
  stories = d.stories ?? [];
}

function clubCard(club) {
  const status = mine.get(club.id);
  const n = counts.get(club.id) ?? 0;
  const statusChip =
    status === "approved" ? `<span class="chip dark">Member</span>` :
    status === "pending" ? `<span class="chip pending">Waiting for approval</span>` : "";
  return `
    <a class="club-card" href="club.html?c=${encodeURIComponent(club.slug)}" style="${clubStyle(club)}">
      <div class="top">
        <h3>${esc(club.name)}</h3>
        <span class="round-btn" aria-hidden="true">${icon("arrow", 18)}</span>
      </div>
      <p>${esc(club.tagline || club.description)}</p>
      <div class="bottom">
        <span class="chip light">${n} ${n === 1 ? "member" : "members"}</span>
        ${statusChip}
      </div>
    </a>`;
}

function renderClubs(query = "") {
  const q = query.trim().toLowerCase();
  const list = clubs.filter((c) => !q || `${c.name} ${c.tagline} ${c.description}`.toLowerCase().includes(q));
  $("#club-grid").innerHTML = list.length
    ? list.map(clubCard).join("")
    : emptyHTML(q ? "No club matches your search." : "No clubs yet.");
}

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
    <div class="tibeb" aria-hidden="true" style="margin-bottom:1rem"></div>
    <div class="front">
      ${leadStoryHTML(lead)}
      <div class="stories">${rest.slice(0, 3).map(storyHTML).join("")}</div>
    </div>`;
}

function render() {
  renderStories();
  const myClubs = clubs.filter((c) => mine.get(c.id) === "approved");
  $("#my-clubs-section").classList.toggle("hidden", !myClubs.length);
  $("#my-clubs").innerHTML = myClubs.map(clubCard).join("");

  renderClubs($("#club-search").value);

  $("#news-count").textContent = news.length ? `${news.length} latest` : "";
  $("#announcements").innerHTML = news.length
    ? news.map((a) => {
        const club = a.club_id ? clubById.get(a.club_id) : null;
        const source = club
          ? { label: club.name, style: clubStyle(club) + ";background:var(--club);color:var(--club-ink)" }
          : { label: "School", style: "background:var(--sky);color:var(--sky-ink)" };
        return announcementHTML(a, { source });
      }).join("")
    : emptyHTML("No announcements yet. Join a club to see its news here.");
}

$("#club-search").addEventListener("input", (e) => renderClubs(e.target.value));
