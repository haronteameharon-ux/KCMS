import {
  sb, $, esc, requireUser, renderShell, displayName, initials, showError, toast, busy,
  emptyHTML, announcementHTML, formatDate, clubStyle, icon,
} from "./core.js";
import { initClubFeatures } from "./club-admin-features.js";
import { initCharityAdmin } from "./club-admin-charity.js";
import { initTraceAdmin } from "./club-admin-trace.js";
import { initHealthAdmin } from "./club-admin-health.js";
import { initGirlsAdmin } from "./club-admin-girls.js";
import { initSportAdmin } from "./club-admin-sport.js";
import { canRun } from "./core.js";
import { drawPulse, initLiveAdmin, coverDialog } from "./club-admin-live.js";
import { jumpBar } from "./jump.js";
import { wireBans, banBtn } from "./safety.js";
import { photoHTML, coverOf } from "./photos.js";
import { drawTeam } from "./team.js";
import { countUp, num } from "./live.js";

const profile = await requireUser(["club_admin"]);

const { data: club, error: clubErr } = await sb.from("clubs").select("*").eq("id", profile.club_id).single();
renderShell(profile, { active: "dashboard", crumbs: ["Dashboard", club?.name ?? "Club"], club });
if (clubErr || !club) {
  $("#hero").classList.remove("club");
  $("#hero").innerHTML = `<h1>Club not found</h1><p class="muted">This account's club was removed. Ask the school admin.</p>`;
  throw new Error("club missing");
}
document.title = `${club.name} dashboard · KCMS`;

let members = [];
let requests = [];
let announcements = [];

// The bar with the parts of this page. "Needs you" and the numbers in the bar
// are read now, and again after everything the admin does.
const jump = jumpBar($("#jump"));
const pulse = () => drawPulse(club, $("#pulse"), profile).then(jump.waiting).catch(() => {});
let pulseTimer = 0;
document.addEventListener("kcms-done", () => { clearTimeout(pulseTimer); pulseTimer = setTimeout(() => { pulse(); drawTeam($("#team-panel")); }, 500); });
$("#pulse").addEventListener("click", (e) => { const a = e.target.closest('a[href^="#"]'); if (a) { e.preventDefault(); jump.go(a.hash.slice(1)); } });

pulse();
await load();
wireBans(club, $("#bans-panel"), () => load()).then(jump.draw);
drawTeam($("#team-panel")).then(jump.draw);
fillAboutForm();
initLiveAdmin(club, profile, $("#live-panels")).then(jump.draw)
  .then(() => initClubFeatures(club, profile, $("#feature-panels")))
  .then(() => initCharityAdmin(club, profile, $("#charity-panels")))
  .then(() => initTraceAdmin(club, profile, $("#trace-panels"), pulse))
  .then(() => initHealthAdmin(club, profile, $("#health-panels")))
  .then(() => initGirlsAdmin(club, profile, $("#girls-panels")))
  .then(() => initSportAdmin(club, profile, $("#sport-panels"))).then(jump.draw)
  .then(async () => {
    // Loaded only for clubs that use them, so other admins' pages stay light.
    const runs = (keys) => keys.some((k) => canRun(profile, club, k));
    if (runs(["ideas", "discoveries", "ethics", "mistakes", "library", "words", "explore"])) await (await import("./club-admin-boards.js")).initBoardsAdmin(club, profile, $("#board-panels"));
    if (runs(["projects", "challenges", "lab", "debates", "elections", "rights", "explore", "words", "story", "guessing"])) await (await import("./club-admin-more.js")).initMoreAdmin(club, profile, $("#more-panels"));
    jump.draw();
    const target = /^#[\w-]+$/.test(location.hash) && $(location.hash);
    if (target) jump.go(target.id);
  })
  .catch((err) => { jump.draw(); showError(err, "Could not load part of this page. Reload to try again."); });

// ------------------------------------------------------------------
async function load() {
  const [mRes, aRes] = await Promise.all([
    sb.from("memberships")
      .select("user_id, status, requested_at, decided_at, profile:profiles(full_name, username, grade, is_disabled)")
      .eq("club_id", club.id),
    sb.from("announcements").select("*").eq("club_id", club.id)
      .order("created_at", { ascending: false }).limit(50),
  ]);
  if (mRes.error) showError(mRes.error, "Could not load members.");
  if (aRes.error) showError(aRes.error, "Could not load announcements.");

  const all = mRes.data ?? [];
  requests = all.filter((m) => m.status === "pending")
    .sort((a, b) => a.requested_at.localeCompare(b.requested_at));
  members = all.filter((m) => m.status === "approved")
    .sort((a, b) => displayName(a.profile).localeCompare(displayName(b.profile)));
  announcements = aRes.data ?? [];

  renderHero();
  renderStats();
  renderRequests();
  renderMembers($("#member-search").value);
  renderAnnouncements();
}

function renderHero() {
  $("#hero").setAttribute("style", clubStyle(club));
  $("#hero").classList.toggle("has-photo", !!club.cover);
  $("#cover-now").innerHTML = `${photoHTML(coverOf(club.slug, club.cover), { sizes: "420px", max: 640 })}<button type="button" class="btn small" id="change-cover">${icon("image", 16)} Change photo</button>`;
  $("#hero").innerHTML = `
    ${club.cover ? `<div class="hero-photo">${photoHTML(coverOf(club.slug, club.cover), { sizes: "(min-width: 900px) 760px, 100vw", eager: true, alt: "" })}</div>` : ""}<div class="hero-in">
    <div class="panel-head" style="margin:0">
      <span class="chip light">Club dashboard</span>
      <a class="round-btn" href="club.html?c=${encodeURIComponent(club.slug)}" title="See the club page" aria-label="See the club page">${icon("arrow", 18)}</a>
    </div>
    <h1>${esc(club.name)}</h1>
    <p class="tagline" style="margin:0">${esc(club.tagline) || "Manage your members, requests and announcements."}</p></div>`;
}

function renderStats() {
  $("#stats").innerHTML = `
    <div class="stat panel violet"><span class="label">Members</span>${num(members.length)}</div>
    <div class="stat panel yellow"><span class="label">Waiting</span>${num(requests.length)}</div>
    <div class="stat panel sky"><span class="label">Announcements</span>${num(announcements.length)}</div>
    <div class="stat panel coral"><span class="label">New this week</span>${num(
      members.filter((m) => m.decided_at && Date.now() - new Date(m.decided_at) < 7 * 864e5).length)}</div>`;
  countUp($("#stats"));
}

function personRow(m, actions) {
  const p = m.profile ?? {};
  const sub = [p.username, p.grade && `Grade ${p.grade}`].filter(Boolean).join(" · ");
  return `
    <div class="row-item" data-user="${esc(m.user_id)}" data-name="${esc(displayName(p))}">
      <span class="avatar">${esc(initials(displayName(p)))}</span>
      <div class="who-col"><strong>${esc(displayName(p))}</strong><span>${esc(sub)}</span></div>
      <div class="actions">${actions}</div>
    </div>`;
}

function renderRequests() {
  $("#requests-count").textContent = requests.length ? `${requests.length} waiting` : "None";
  $("#requests").innerHTML = requests.length
    ? requests.map((m) => personRow(m, `
        <span class="muted small">${formatDate(m.requested_at)}</span>
        <button class="btn small primary" data-action="approve">${icon("check", 16)} Approve</button>
        <button class="icon-btn danger" data-action="decline" title="Decline" aria-label="Decline">${icon("x", 18)}</button>`)).join("")
    : emptyHTML("No one is waiting to join.");
}

function renderMembers(query = "") {
  const q = query.trim().toLowerCase();
  const list = members.filter((m) =>
    !q || `${m.profile?.full_name} ${m.profile?.username} ${m.profile?.grade}`.toLowerCase().includes(q));
  $("#members-count").textContent = `${members.length}`;
  $("#members").innerHTML = list.length
    ? list.map((m) => personRow(m,
        `${m.profile?.is_disabled ? `<span class="chip off">Turned off</span>` : banBtn("member", m.user_id)}<button class="icon-btn danger" data-action="remove" title="Remove from club" aria-label="Remove from club">${icon("trash", 17)}</button>`)).join("")
    : emptyHTML(q ? "No member matches." : "No members yet. Approve requests to add them.");
}

function renderAnnouncements() {
  $("#announcements").innerHTML = announcements.length
    ? announcements.map((a) => announcementHTML(a, { canDelete: true })).join("")
    : emptyHTML("Nothing posted yet.");
}

function fillAboutForm() {
  $("#about-tagline").value = club.tagline;
  $("#about-description").value = club.description;
  $("#about-meeting").value = club.meeting_time;
}

// ------------------------------------------------------------------
// Actions
// ------------------------------------------------------------------

$("#requests").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const row = btn.closest(".row-item");
  const approve = btn.dataset.action === "approve";
  await busy(btn, async () => {
    const q = approve
      ? sb.from("memberships").update({ status: "approved" })
      : sb.from("memberships").delete();
    const { error } = await q.eq("club_id", club.id).eq("user_id", row.dataset.user);
    if (error) return showError(error);
    toast(approve ? `${row.dataset.name} is now a member` : "Request declined");
    await load();
  });
});

$("#members").addEventListener("click", async (e) => {
  const btn = e.target.closest('[data-action="remove"]');
  if (!btn) return;
  const row = btn.closest(".row-item");
  if (!confirm(`Remove ${row.dataset.name} from ${club.name}?`)) return;
  const { error } = await sb.from("memberships").delete()
    .eq("club_id", club.id).eq("user_id", row.dataset.user);
  if (error) return showError(error);
  toast(`${row.dataset.name} was removed`);
  await load();
});

$("#member-search").addEventListener("input", (e) => renderMembers(e.target.value));

$("#post-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const title = $("#post-title").value.trim();
  const body = $("#post-body").value.trim();
  if (!title || !body) return toast("Add a title and some text.", "error");
  await busy(e.submitter, async () => {
    const { error } = await sb.from("announcements").insert({ club_id: club.id, author_id: profile.id, title, body });
    if (error) return showError(error, "Could not post.");
    e.target.reset();
    toast("Posted to members");
    await load();
  });
});

$("#announcements").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-delete-announcement]");
  if (!btn || !confirm("Delete this announcement?")) return;
  const { error } = await sb.from("announcements").delete().eq("id", btn.dataset.deleteAnnouncement);
  if (error) return showError(error);
  toast("Announcement deleted");
  await load();
});

$("#cover-now").addEventListener("click", (e) => { if (e.target.closest("#change-cover")) coverDialog(club, profile, renderHero); });

$("#about-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const changes = {
    tagline: $("#about-tagline").value.trim(),
    description: $("#about-description").value.trim(),
    meeting_time: $("#about-meeting").value.trim(),
  };
  await busy(e.submitter, async () => {
    const { error } = await sb.from("clubs").update(changes).eq("id", club.id);
    if (error) return showError(error, "Could not save.");
    Object.assign(club, changes);
    renderHero();
    toast("Welcome page saved");
  });
});
import("./reach.js").then((m) => m.reachCard($("#reach"), profile)).catch(() => {});
