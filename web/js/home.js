import {
  sb, $, esc, requireUser, renderShell, displayName, showError, emptyHTML,
  announcementHTML, clubStyle, icon, SCHOOL_NAME,
} from "./core.js";

const profile = await requireUser(["student"]);
renderShell(profile, { active: location.hash === "#all-clubs" ? "clubs" : "home", crumbs: ["Home", "Overview"] });

$("#greeting").textContent = `Hello, ${displayName(profile).split(" ")[0]}`;
$("#school-name").textContent = SCHOOL_NAME;

const [clubsRes, mineRes, countsRes, newsRes] = await Promise.all([
  sb.from("clubs").select("id, slug, name, tagline, description, color").order("sort_order").order("name"),
  sb.from("memberships").select("club_id, status").eq("user_id", profile.id),
  sb.rpc("club_counts"),
  // The database only returns school news + news of clubs I belong to.
  sb.from("announcements").select("*").order("created_at", { ascending: false }).limit(20),
]);
if (clubsRes.error) showError(clubsRes.error, "Could not load clubs.");

const clubs = clubsRes.data ?? [];
const clubById = new Map(clubs.map((c) => [c.id, c]));
const mine = new Map((mineRes.data ?? []).map((m) => [m.club_id, m.status]));
const counts = new Map((countsRes.data ?? []).map((c) => [c.club_id, Number(c.members)]));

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

// My clubs
const myClubs = clubs.filter((c) => mine.get(c.id) === "approved");
if (myClubs.length) {
  $("#my-clubs-section").classList.remove("hidden");
  $("#my-clubs").innerHTML = myClubs.map(clubCard).join("");
}

// All clubs + search
function renderClubs(query = "") {
  const q = query.trim().toLowerCase();
  const list = clubs.filter((c) => !q || `${c.name} ${c.tagline} ${c.description}`.toLowerCase().includes(q));
  $("#club-grid").innerHTML = list.length
    ? list.map(clubCard).join("")
    : emptyHTML(q ? "No club matches your search." : "No clubs yet.");
}
renderClubs();
$("#club-search").addEventListener("input", (e) => renderClubs(e.target.value));

// Announcements
const news = newsRes.data ?? [];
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

if (location.hash === "#all-clubs") $("#all-clubs").scrollIntoView();
