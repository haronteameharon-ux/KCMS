// Other clubs: the school's smaller clubs. They work like the main clubs
// (club.html draws both); only this page is their own.
import { sb, $, $$, requireUser, renderShell, showError, emptyHTML, cacheGet, cacheSet } from "./core.js";
import { clubCard, clubHit } from "./club-card.js";
import { plural } from "./kit.js";
import { rememberCard, slideIn } from "./live.js";

const profile = await requireUser(), student = profile.kind === "student";
const myClub = profile.kind === "club_admin" ? (await sb.from("clubs").select("id, slug, name, features").eq("id", profile.club_id).maybeSingle()).data : null;
renderShell(profile, { active: "others", crumbs: ["Other clubs"], club: myClub });
$("#club-filter").hidden = !student;

let clubs = [], mine = new Map(), counts = new Map(), filter = "all";
function draw() {
  const q = $("#club-search").value.trim().toLowerCase();
  const list = clubs.filter((c) => (filter === "all" || (filter === "mine") === mine.has(c.id)) && clubHit(c, q)), joined = clubs.filter((c) => mine.get(c.id) === "approved").length;
  $("#clubs-line").textContent = clubs.length ? `${plural(clubs.length, "more club")} at Kallamino. They work like the main clubs.${student ? ` You're in ${joined || "none yet"}.` : ""}` : "More clubs at Kallamino.";
  $("#club-grid").innerHTML = list.length ? list.map((c) => clubCard(c, { status: mine.get(c.id), members: counts.get(c.id) ?? 0 })).join("")
    : emptyHTML(q ? "No club matches your search." : filter === "mine" ? "You haven't joined one of these clubs yet." : filter === "new" && clubs.length ? "You're in all of them!" : "No other clubs yet. The school adds them here.", q ? "search" : "mark");
}
function apply(d) { clubs = d.clubs; mine = new Map(d.mine); counts = new Map(d.counts); draw(); }
$("#club-search").addEventListener("input", draw);
$("#club-filter").addEventListener("click", (e) => {
  const b = e.target.closest("[data-filter]"); if (!b) return;
  filter = b.dataset.filter; $$("#club-filter button").forEach((x) => x.classList.toggle("active", x === b));
  draw(); slideIn($("#club-grid"), 1);
});
document.addEventListener("click", (e) => { const card = e.target.closest("a[data-grow]"); if (card) rememberCard(card, card.dataset.grow); });

const key = `others:${profile.id}`, saved = cacheGet(key);
if (saved) apply(saved);
const [cRes, mRes, nRes] = await Promise.all([
  sb.from("clubs").select("id, slug, name, tagline, description, color, features, cover, is_other").eq("is_other", true).order("sort_order").order("name"),
  student ? sb.from("memberships").select("club_id, status").eq("user_id", profile.id) : { data: [] },
  sb.rpc("club_counts"),
]);
if (cRes.error) { if (!saved) draw(); showError(cRes.error, saved ? "Couldn't refresh. Showing the saved copy." : "Could not load the clubs."); }
else {
  const fresh = { clubs: cRes.data ?? [], mine: (mRes.data ?? []).map((m) => [m.club_id, m.status]), counts: (nRes.data ?? []).map((c) => [c.club_id, Number(c.members)]) };
  cacheSet(key, fresh); apply(fresh);
}
