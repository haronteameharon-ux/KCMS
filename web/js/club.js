import {
  sb, $, $$, esc, requireUser, renderShell, showError, toast, busy, emptyHTML, formatDate,
  announcementHTML, clubStyle, inkFor, icon, HOME_FOR, hasFeature, featureName, cacheGet, cacheSet, openDialog, canRun,
} from "./core.js";
import {
  postCardHTML, openViewer, contestHTML, awardCardHTML, likeButtonHTML,
} from "./showcase.js";
import { mastheadHTML, frontPageHTML, orderStories } from "./news.js";
import {
  driveCardHTML, itemRowHTML, orgCardHTML, needState, quizCardHTML, leaderboardHTML,
} from "./charity.js";
import { publicUrl } from "./media.js";
import { photoHTML, photoUrl, standIn, coverOf, tabFocus, TAB_PHOTO } from "./photos.js";
import { artHTML, artCss, clubArt, TAB_ART } from "./art.js";
import { growFrom, share, slideIn, calm } from "./live.js";
import { loadCalendar, timeOf } from "./calendar.js";
import { todayISO, addDays, shortDay, headHTML } from "./kit.js";

const profile = await requireUser();
const slug = new URLSearchParams(location.search).get("c") ?? "";
const isStudent = profile.kind === "student";

const { data: club, error } = await sb.from("clubs").select("*").eq("slug", slug).maybeSingle();

const isOwnClubAdmin = profile.kind === "club_admin" && club && profile.club_id === club.id;
renderShell(profile, {
  active: isOwnClubAdmin ? "view" : club?.is_other && isStudent ? "others" : "clubs",
  crumbs: [club?.is_other ? "Other clubs" : "Clubs", club?.name ?? "Not found"],
  club: isOwnClubAdmin ? club : null,
});

const backHref = profile.kind === "school_admin" ? "admin.html#clubs" : club?.is_other && isStudent ? "other-clubs.html" : HOME_FOR[profile.kind];
$("#back-link").href = backHref;
$("#back-link").innerHTML = `${icon("back", 16)} ${!isStudent ? "Back to dashboard" : club?.is_other ? "Other clubs" : "All clubs"}`;

// Newer features: tab, label, the file it lives in and its function.
const MORE_TABS = [
  ["events", "Events", "events", "showEvents"],
  ["projects", "Projects", "science", "showProjects"], ["challenges", "Challenges", "science", "showChallenges"], ["lab", "The lab", "science", "showLab"],
  ["opportunities", "Classes & competitions", "girls", "showOpportunities"],
  ["words", "Word of the day", "english", "showWords"], ["story", "Chain story", "english", "showStory"], ["guessing", "Guessing game", "english", "showGuessing"],
  ["mistakes", "Funny mistakes", "boards", "showMistakes"], ["library", "Library", "boards", "showLibrary"],
  ["explore", "Exploration", "english", "showExplore"], ["discoveries", "Discoveries", "boards", "showDiscoveries"],
  ["elections", "Elections", "civics", "showElections"], ["debates", "Debates", "civics", "showDebates"],
  ["ideas", "Ideas & polls", "boards", "showIdeas"], ["ethics", "Ethical experiences", "boards", "showEthics"], ["rights", "Quotes & rights", "civics", "showRights"],
];
// Parts drawn in this file get their heading here; the others bring their own.
const BANNERS = {
  tips: ["Tips", "Something small and healthy, every week."],
  showcase: ["Showcase", "Drawings, photos, writing and videos by our students."], contests: ["Contests", "One vote each. You can change it until voting ends."],
  collection: ["Collection", "Every winner, kept forever."], donations: ["Donations", "Promise what you can give. Only the charity admin sees who gave what."],
  quiz: ["Guess the place", "How well do you know your country? One guess for each photo."], announcements: ["Announcements", "Messages from the club to its members."],
};
const MODULES = { science: () => import("./science.js"), civics: () => import("./civics.js"), boards: () => import("./boards.js"), english: () => import("./english.js"), girls: () => import("./girls.js"), events: () => import("./events.js") };

// Page state
let heroNext = "";            // the club's next date, shown in the big card
let status = null;             // my membership: null | pending | approved
let posts = [];                // showcase posts (with media)
let likeCounts = new Map();
let myLikes = new Set();
let awards = [];
let currentTab = null;
let contests = [];
let myVotes = new Map();
let articles = [];
let traceView = null;
let managesTeam = false;       // the sport admin made me the manager of a team
let paperSection = "All";
let paperChannel = "news";
let needs = [];
let orgs = [];
let totals = new Map();
let myPledges = [];
let quizzes = [];
let myGuesses = new Map();
const POST_SELECT = "*, media:showcase_media(id, position, full_path, thumb_path, width, height)";

if (error) showError(error, "Could not load this club.");
if (!club) {
  const hero = $("#club-hero");
  hero.classList.remove("club");
  hero.innerHTML = `<h1>Club not found</h1><p class="muted">It may have been removed or turned off.</p>
    <a class="btn" href="${backHref}">Go back</a>`;
} else {
  document.title = `${club.name} · KCMS`;
  // Tidy finished contests before showing anything (fast, safe to repeat).
  if (hasFeature(club, "contests")) await sb.rpc("finalize_contests");
  const { data: banned } = isStudent ? await sb.rpc("is_banned", { cid: club.id }) : {};
  if (banned === true) bannedPage();
  else {
    if (isStudent && hasFeature(club, "football")) { const { data: mine } = await sb.rpc("my_teams", { cid: club.id }); managesTeam = !!mine?.length; }
    await renderHero();
    setupTabs();
  }
}
// A student this club banned: every other club still works.
function bannedPage() {
  $("#club-hero").classList.remove("club");
  $("#club-hero").innerHTML = `<div class="ban-page">${icon("ban", 30)}<h1>You are banned from ${esc(club.name)}</h1>
    <p>You can't open this club, post, comment or vote here. You can still use every other club.</p>
    <p>Go to this club's admin in person. They can let you back in.</p><a class="btn primary" href="home.html#all-clubs">See all clubs</a></div>`;
  $("#club-tabs").classList.add("hidden");
}

// ------------------------------------------------------------------
// Hero (club welcome card)
// ------------------------------------------------------------------
async function renderHero() {
  const [countsRes, myRes] = await Promise.all([
    sb.rpc("club_counts"),
    isStudent
      ? sb.from("memberships").select("status").eq("club_id", club.id).eq("user_id", profile.id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const count = (countsRes.data ?? []).find((c) => c.club_id === club.id);
  const members = Number(count?.members ?? 0);
  status = myRes.data?.status ?? null;

  let actions = "";
  let statusChip = "";
  if (isStudent) {
    if (!status) {
      actions = `<button class="btn dark" data-action="join">${icon("plus", 18)} Join this club</button>`;
    } else if (status === "pending") {
      statusChip = `<span class="chip pending">${icon("clock", 14)} Waiting for the club admin to approve</span>`;
      actions = `<button class="btn ghost" data-action="cancel">Cancel request</button>`;
    } else {
      statusChip = `<span class="chip dark">${icon("check", 14)} You are a member</span>`;
      actions = `<button class="btn ghost" data-action="leave">Leave club</button>`;
    }
  } else if (isOwnClubAdmin) {
    statusChip = `<span class="chip dark">You manage this club</span>`;
    actions = `<a class="btn dark" href="club-admin.html">Open club dashboard</a>`;
  } else if (profile.kind === "school_admin") {
    statusChip = `<span class="chip dark">${icon("eye", 14)} Preview · school admin</span>`;
  }

  const hero = $("#club-hero"), again = hero.dataset.drawn;
  hero.setAttribute("style", clubStyle(club));
  hero.classList.toggle("is-member", status === "approved");
  hero.classList.toggle("has-photo", !!club.cover);
  if (isStudent) actions += `<button class="btn ghost" data-action="share">${icon("share", 17)} Share</button>`;
  hero.innerHTML = `
    ${club.cover ? `<div class="hero-photo" ${again ? "" : "data-first"}>${photoHTML(coverOf(club.slug, club.cover), { sizes: "(min-width: 900px) 760px, 100vw", eager: true, alt: "" })}</div>` : ""}
    ${artHTML(clubArt(club.slug), { big: true, cls: "hero-art float", eager: true })}
    <div class="hero-in">
    <div class="meta">
      <span class="chip light">${members} ${members === 1 ? "member" : "members"}</span>
      ${club.meeting_time ? `<span class="chip light">${icon("clock", 14)} ${esc(club.meeting_time)}</span>` : ""}
      ${statusChip}
    </div>
    <h1>${esc(club.name)}</h1>
    ${club.tagline ? `<p class="tagline">${esc(club.tagline)}</p>` : ""}
    <p class="about">${esc(club.description) || '<span class="muted">The club admin hasn\'t written a welcome message yet.</span>'}</p>
    ${actions ? `<div class="form-actions">${actions}</div>` : ""}
    <div id="hero-next">${heroNext}</div></div>`;
  hero.querySelectorAll(".btn.ghost").forEach((b) => b.style.setProperty("color", inkFor(club.color)));
  if (!again) { hero.dataset.drawn = "1"; growFrom(hero, club.slug); nextUp(); }
}

// The next thing with a date from this club.
async function nextUp() {
  try {
    const today = todayISO();
    const n = (await loadCalendar(today, addDays(today, 30))).find((r) => r.club_id === club.id && new Date(r.at) > Date.now() && r.kind !== "closes");
    if (!n) return;
    const when = n.day === today ? "Today" : n.day === addDays(today, 1) ? "Tomorrow" : shortDay(n.day);
    heroNext = `<a class="next-up" href="#${n.tab}">${icon("calendar", 17)}<span><b>${esc(n.title)}</b> ${when}${n.all_day ? "" : `, ${timeOf(n.at)}`}</span>${icon("next", 16)}</a>`;
    const box = $("#hero-next"); if (box) box.innerHTML = heroNext;
  } catch { /* the club page works without it */ }
}
// A light parallax on the big photo.
if (!calm()) addEventListener("scroll", () => { const ph = $(".hero-photo .ph"); if (ph && scrollY < 700) ph.style.translate = `0 ${Math.round(scrollY * 0.14)}px`; }, { passive: true });

$("#club-hero").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn || !club) return;
  const action = btn.dataset.action;
  if (action === "share") return share({ title: club.name, text: club.tagline || `${club.name} at Kallamino`, url: `club.html?c=${encodeURIComponent(club.slug)}` });
  if (action === "join") {
    await busy(btn, async () => {
      const { error: err } = await sb.from("memberships").insert({ club_id: club.id, user_id: profile.id });
      if (err) return showError(err, "Could not send your request.");
      toast("Request sent. The club admin will approve it.");
      await renderHero();
    });
  }
  if (action === "cancel" || action === "leave") {
    if (action === "leave" && !confirm(`Leave ${club.name}?`)) return;
    await busy(btn, async () => {
      const { error: err } = await sb.from("memberships").delete().eq("club_id", club.id).eq("user_id", profile.id);
      if (err) return showError(err);
      toast(action === "leave" ? "You left the club." : "Request cancelled.");
      await renderHero();
      if (currentTab === "announcements" || currentTab === "sports" || MORE_TABS.some(([k]) => k === currentTab)) showTab(currentTab);
    });
  }
});

// ------------------------------------------------------------------
// Tabs
// ------------------------------------------------------------------
function tabList() {
  const tabs = [];
  if (hasFeature(club, "showcase")) tabs.push({ key: "showcase", label: "Showcase", icon: "image" });
  if (hasFeature(club, "news")) tabs.push({ key: "news", label: "Kallamino News", icon: "news" });
  if (hasFeature(club, "donations")) tabs.push({ key: "donations", label: "Donations", icon: "gift" });
  if (hasFeature(club, "heritage")) tabs.push({ key: "heritage", label: "Know your country", icon: "news" });
  if (hasFeature(club, "quiz")) tabs.push({ key: "quiz", label: "Guess the place", icon: "help" });
  if (hasFeature(club, "trace")) tabs.push({ key: "trace", label: "Trace it", icon: "tag" });
  if (hasFeature(club, "fixit")) tabs.push({ key: "fixit", label: "Fix-it board", icon: "wrench" });
  if (hasFeature(club, "clean")) tabs.push({ key: "clean", label: "Clean areas", icon: "broom" });
  if (hasFeature(club, "campaigns")) tabs.push({ key: "campaigns", label: "Campaigns", icon: "sprout" });
  if (hasFeature(club, "tips")) tabs.push({ key: "tips", label: "Tips", icon: "bulb" });
  if (hasFeature(club, "rolemodels")) tabs.push({ key: "rolemodels", label: "Role models", icon: "star" });
  if (hasFeature(club, "scholarships")) tabs.push({ key: "scholarships", label: "Scholarships", icon: "cap" });
  if (hasFeature(club, "sports")) tabs.push({ key: "sports", label: "Sports" });
  if (hasFeature(club, "football")) {
    tabs.push({ key: "matches", label: "Matches", icon: "ball" }, { key: "tables", label: "Tables", icon: "table" },
      ...(managesTeam ? [{ key: "myteam", label: "My team", icon: "shirt" }] : []), { key: "teams", label: "Teams", icon: "shirt" }, { key: "stats", label: "Stats", icon: "chart" }, { key: "predict", label: "Predict", icon: "star" });
  }
  if (hasFeature(club, "facilities")) tabs.push({ key: "requests", label: "Field & equipment", icon: "map" });
  for (const [key, label] of MORE_TABS) if (hasFeature(club, key)) tabs.push({ key, label: key === "ideas" ? featureName(key, club) : label });
  if (hasFeature(club, "contests")) tabs.push({ key: "contests", label: "Contests", icon: "trophy" });
  if (hasFeature(club, "contests") || hasFeature(club, "clean")) tabs.push({ key: "collection", label: "Collection", icon: "trophy" });
  // Events sit right after the first thing the club does.
  const ev = tabs.findIndex((t) => t.key === "events");
  if (ev >= 0 && ev !== 1 && tabs.length > 1) tabs.splice(1, 0, ...tabs.splice(ev, 1));
  tabs.push({ key: "announcements", label: "Announcements", icon: "megaphone" });
  return tabs;
}

function setupTabs() {
  const tabs = tabList();
  $("#club-tabs").innerHTML = tabs.map((t) =>
    `<button role="tab" data-tab="${t.key}">${t.label}<span class="tab-count" data-count="${t.key}"></span></button>`).join("");
  $("#club-tabs").classList.toggle("hidden", tabs.length < 2);
  $("#club-tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (b) showTab(b.dataset.tab);
  });
  const fromHash = location.hash.slice(1);
  showTab(tabs.some((t) => t.key === fromHash) ? fromHash : tabs[0].key);
  // A notification link to another tab of this same page (only the # changes).
  window.addEventListener("hashchange", () => {
    const k = location.hash.slice(1);
    if (k !== currentTab && tabs.some((t) => t.key === k)) showTab(k);
  });
}

async function showTab(key) {
  const keys = $$("#club-tabs [data-tab]").map((b) => b.dataset.tab), dir = currentTab && currentTab !== key ? Math.sign(keys.indexOf(key) - keys.indexOf(currentTab)) : 0;
  currentTab = key;
  if (key !== "trace" && traceView) { traceView.destroy(); traceView = null; }
  $$("#club-tabs [data-tab]").forEach((b) => b.classList.toggle("active", b.dataset.tab === key));
  const bar = $("#club-tabs"), on = $("#club-tabs .active");
  $$("#club-tabs [data-tab]").forEach((b) => b.setAttribute("aria-selected", b === on));
  if (on) bar.scrollLeft += on.getBoundingClientRect().left - bar.getBoundingClientRect().left - (bar.clientWidth - on.offsetWidth) / 2;
  history.replaceState(null, "", `${location.pathname}${location.search}#${key}`);
  const body = $("#club-body");
  body.onchange = null;
  // A real photo behind the heading of this part (see photos.js).
  const ph = TAB_PHOTO[key];
  body.classList.toggle("tab-photo", !!ph);
  const src = ph ? photoUrl(ph, innerWidth < 640 ? 800 : 1200) : "", backup = ph ? standIn(ph) : "", tabPhoto = (u) => [body, $("#tab-banner")].forEach((el) => { el.style.setProperty("--tab-photo", u ? `url("${u}")` : "none"); el.style.setProperty("--tab-pos", ph ? tabFocus(ph) : "50% 50%"); });
  tabPhoto(src);
  if (src && backup) { const probe = new Image(); probe.onerror = () => { if (location.hash === `#${key}`) tabPhoto(new URL(backup, document.baseURI).href); }; probe.src = src; }
  for (const el of [body, $("#tab-banner")]) el.style.setProperty("--tab-art", artCss(TAB_ART[key] ?? "list"));
  const banner = BANNERS[key];
  $("#tab-banner").className = banner ? "tab-photo" : "";
  $("#tab-banner").innerHTML = banner ? headHTML(...banner) : "";
  if (dir) { slideIn(body, dir); if (banner) slideIn($("#tab-banner"), dir); }
  body.onclick = null;
  // Parts from other files draw into their own box, so a slow one can't
  // draw over the part you opened next. The box shows at once that the tap worked.
  const own = () => { const box = document.createElement("div"); box.innerHTML = `<div class="skel" style="height:260px"></div>`; body.replaceChildren(box); return box; };
  if (key === "showcase") return showShowcase(body);
  if (key === "contests") return showContests(body);
  if (key === "collection") return showCollection(body);
  if (key === "news" || key === "heritage") return showPaper(body, key);
  if (key === "donations") return showDonations(body);
  if (key === "quiz") return showQuiz(body);
  if (key === "trace") return showTrace(own());
  if (["fixit", "clean", "campaigns", "tips"].includes(key)) {
    const box = own(), h = await import("./health.js");
    if (currentTab !== key) return;
    const fn = { fixit: h.showFixit, clean: h.showClean, campaigns: h.showCampaigns, tips: h.showTips }[key];
    return fn(box, { club, profile });
  }
  if (["matches", "tables", "teams", "stats", "predict", "requests"].includes(key)) {
    const box = own(), sp = await import("./sport.js");
    if (currentTab !== key) return;
    const fn = { matches: sp.showMatches, tables: sp.showTables, teams: sp.showTeams, stats: sp.showStats, predict: sp.showPredict, requests: sp.showRequests }[key];
    return fn(box, { club, profile });
  }
  if (["rolemodels", "scholarships"].includes(key)) {
    const box = own(), g = await import("./girls.js");
    if (currentTab !== key) return;
    const fn = { rolemodels: g.showRoleModels, scholarships: g.showScholarships }[key];
    return fn(box, { club, profile, isMember: status === "approved" });
  }
  if (key === "myteam") {
    const box = own(), mod = await import("./sport-manager.js");
    if (currentTab !== key) return;
    return mod.showMyTeam(box, { club, profile });
  }
  const extra = key === "sports" ? ["sports", "Sports", "events", "showSports"] : MORE_TABS.find(([k]) => k === key);
  if (extra) {
    const box = own(), mod = await MODULES[extra[2]]();
    if (currentTab !== key) return;
    return mod[extra[3]](box, { club, profile, isMember: status === "approved" });
  }
  return showNews(body);
}

// ------------------------------------------------------------------
// Showcase
// ------------------------------------------------------------------
function sortMedia(list) {
  list.forEach((p) => p.media?.sort((a, b) => a.position - b.position));
  return list;
}

function awardsFor(postId) { return awards.filter((a) => a.post_id === postId); }

function drawShowcase(body) {
  if (currentTab !== "showcase") return;
  body.innerHTML = posts.length
    ? `<div class="showcase-grid">${posts.map((p) => postCardHTML(p, {
        likes: likeCounts.get(p.id) ?? 0, liked: myLikes.has(p.id), canLike: isStudent, awards: awardsFor(p.id),
      })).join("")}</div>`
    : `<div class="panel">${emptyHTML("Nothing in the showcase yet.")}</div>`;
}

async function showShowcase(body) {
  const cacheKey = `showcase:${club.id}`;
  const cached = cacheGet(cacheKey);
  if (cached) {
    posts = cached.posts; awards = cached.awards; likeCounts = new Map(cached.likes);
    drawShowcase(body);
  } else {
    body.innerHTML = `<p class="loading">Loading the showcase…</p>`;
  }

  const [pRes, lRes, aRes] = await Promise.all([
    sb.from("showcase_posts").select(POST_SELECT).eq("club_id", club.id).order("created_at", { ascending: false }).limit(60),
    sb.rpc("post_like_counts", { cid: club.id }),
    sb.from("awards").select("*").eq("club_id", club.id).order("awarded_at", { ascending: false }),
  ]);
  if (pRes.error) return showError(pRes.error, "Could not load the showcase.");
  posts = sortMedia(pRes.data ?? []);
  likeCounts = new Map((lRes.data ?? []).map((r) => [r.post_id, Number(r.likes)]));
  awards = aRes.data ?? [];
  if (isStudent && posts.length) {
    const { data: mine } = await sb.from("showcase_likes").select("post_id").in("post_id", posts.map((p) => p.id));
    myLikes = new Set((mine ?? []).map((r) => r.post_id));
  }
  cacheSet(cacheKey, { posts, awards, likes: [...likeCounts] });
  drawShowcase(body);
}

async function toggleLike(postId) {
  if (!isStudent) return null;
  const liked = myLikes.has(postId);
  const q = liked
    ? sb.from("showcase_likes").delete().eq("post_id", postId).eq("user_id", profile.id)
    : sb.from("showcase_likes").insert({ post_id: postId, user_id: profile.id });
  // Update the screen first, undo if it fails.
  liked ? myLikes.delete(postId) : myLikes.add(postId);
  likeCounts.set(postId, Math.max(0, (likeCounts.get(postId) ?? 0) + (liked ? -1 : 1)));
  refreshLikeButtons(postId);
  const { error: err } = await q;
  if (err && !/duplicate/i.test(err.message)) {
    liked ? myLikes.add(postId) : myLikes.delete(postId);
    likeCounts.set(postId, Math.max(0, (likeCounts.get(postId) ?? 0) + (liked ? 1 : -1)));
    refreshLikeButtons(postId);
    showError(err, "Could not save your like.");
  }
  return { likes: likeCounts.get(postId) ?? 0, liked: myLikes.has(postId) };
}

function refreshLikeButtons(postId) {
  $$(`#club-body [data-like="${postId}"]`).forEach((b) => {
    b.outerHTML = likeButtonHTML(postId, likeCounts.get(postId) ?? 0, myLikes.has(postId), isStudent);
  });
}

function openPost(postId) {
  const post = posts.find((p) => p.id === postId);
  if (!post) return;
  openViewer(post, {
    likes: likeCounts.get(postId) ?? 0, liked: myLikes.has(postId), canLike: isStudent,
    awards: awardsFor(postId), onLike: toggleLike,
  });
}

// ------------------------------------------------------------------
// Contests
// ------------------------------------------------------------------
async function showContests(body) {
  body.innerHTML = `<p class="loading">Loading contests…</p>`;
  const { data, error: err } = await sb.from("contests")
    .select("*, entries:contest_entries(post_id)").eq("club_id", club.id).order("ends_at");
  if (err) return showError(err, "Could not load contests.");
  contests = data ?? [];

  // Make sure every entry's post is loaded.
  const need = [...new Set(contests.flatMap((c) => c.entries.map((e) => e.post_id)))]
    .filter((id) => !posts.some((p) => p.id === id));
  if (need.length) {
    const { data: extra } = await sb.from("showcase_posts").select(POST_SELECT).in("id", need);
    posts = posts.concat(sortMedia(extra ?? []));
  }
  if (isStudent && contests.length) {
    const { data: votes } = await sb.from("contest_votes").select("contest_id, post_id").in("contest_id", contests.map((c) => c.id));
    myVotes = new Map((votes ?? []).map((v) => [v.contest_id, v.post_id]));
  }
  await drawContests(body);
}

async function drawContests(body) {
  if (currentTab !== "contests") return;
  const counts = $('[data-count="contests"]');
  const openCount = contests.filter((c) => new Date(c.ends_at) > Date.now()).length;
  if (counts) counts.textContent = openCount ? ` ${openCount}` : "";
  if (!contests.length) {
    body.innerHTML = `<div class="panel">${emptyHTML("No contests right now. Check the Collection for past winners.")}</div>`;
    return;
  }
  const blocks = await Promise.all(contests.map(async (c) => {
    const [rRes, vRes] = await Promise.all([sb.rpc("contest_results", { cid: c.id }), sb.rpc("contest_voter_count", { cid: c.id })]);
    const rows = rRes.data ?? [];
    const results = rows.length ? new Map(rows.map((r) => [r.post_id, Number(r.votes)])) : null;
    const entryPosts = c.entries.map((e) => posts.find((p) => p.id === e.post_id)).filter(Boolean);
    return contestHTML(c, entryPosts, { myVote: myVotes.get(c.id) ?? null, canVote: isStudent, results, voters: Number(vRes.data ?? 0) });
  }));
  body.innerHTML = `<div class="stack">${blocks.join("")}
    ${!isStudent ? `<p class="muted small">Only students can vote.</p>` : ""}</div>`;
}

async function vote(contestId, postId, btn) {
  const had = myVotes.has(contestId);
  if (myVotes.get(contestId) === postId) return;
  await busy(btn, async () => {
    const { error: err } = had
      ? await sb.from("contest_votes").update({ post_id: postId }).eq("contest_id", contestId).eq("user_id", profile.id)
      : await sb.from("contest_votes").insert({ contest_id: contestId, user_id: profile.id, post_id: postId });
    if (err) return showError(err, "Could not save your vote. Voting may have ended.");
    myVotes.set(contestId, postId);
    toast(had ? "Vote changed" : "Vote saved");
  });
  await drawContests($("#club-body"));
}

// ------------------------------------------------------------------
// Collection (permanent awards)
// ------------------------------------------------------------------
async function showCollection(body) {
  body.innerHTML = `<p class="loading">Loading the collection…</p>`;
  const clean = hasFeature(club, "clean");
  if (clean) await sb.rpc("clean_finalize", { cid: club.id });
  const [aRes, wRes] = await Promise.all([
    hasFeature(club, "contests") ? sb.from("awards").select("*").eq("club_id", club.id).order("awarded_at", { ascending: false }) : { data: [] },
    clean ? sb.from("clean_winners").select("*").eq("club_id", club.id).order("month", { ascending: false }) : { data: [] },
  ]);
  if (aRes.error) return showError(aRes.error, "Could not load the collection.");
  awards = aRes.data ?? [];
  const winners = wRes.data ?? [];
  if (currentTab !== "collection") return;
  const cleanWinnerHTML = winners.length ? (await import("./health.js")).cleanWinnerHTML : () => "";
  body.innerHTML = awards.length || winners.length
    ? `<div class="showcase-grid">${winners.map(cleanWinnerHTML).join("")}${awards.map(awardCardHTML).join("")}</div>`
    : `<div class="panel">${emptyHTML(clean ? "No winners yet. Each month's cleanest class gets a gold banner here, kept forever." : "No winners yet. Contest winners are kept here forever.")}</div>`;
}

// ------------------------------------------------------------------
// Kallamino News (whole school reads it)
// ------------------------------------------------------------------

async function showPaper(body, channel = "news") {
  if (paperChannel !== channel) { paperSection = "All"; articles = []; }
  paperChannel = channel;
  const cacheKey = `${channel}:${club.id}`;
  const cached = cacheGet(cacheKey);
  if (cached) { articles = cached; drawPaper(body); }
  else body.innerHTML = `<p class="loading">Loading the stories…</p>`;
  const { data, error: err } = await sb.from("news_articles").select("*")
    .eq("club_id", club.id).eq("channel", channel).order("published_at", { ascending: false }).limit(40);
  if (err) return showError(err, "Could not load the news.");
  articles = data ?? [];
  cacheSet(cacheKey, articles);
  drawPaper(body);
}

function drawPaper(body) {
  if (currentTab !== paperChannel) return;
  // Sections come from the stories themselves, nothing fixed in code.
  const sections = ["All", ...new Set(orderStories(articles).map((a) => a.section))];
  if (!sections.includes(paperSection)) paperSection = "All";
  const shown = paperSection === "All" ? articles : articles.filter((a) => a.section === paperSection);
  body.innerHTML = `
    <section class="paper">
      ${mastheadHTML({ clubName: club.name, channel: paperChannel })}
      ${sections.length > 2 ? `<nav class="section-nav" aria-label="Sections">${sections.map((s) =>
        `<button data-section="${esc(s)}" class="${s === paperSection ? "active" : ""}">${esc(s)}</button>`).join("")}</nav>` : ""}
      ${frontPageHTML(shown)}
    </section>`;
}

// ------------------------------------------------------------------
// Donations: drives, item board, organizations (names stay private)
// ------------------------------------------------------------------

async function showDonations(body) {
  body.innerHTML = `<p class="loading">Loading donations…</p>`;
  const [nRes, oRes, tRes, mRes] = await Promise.all([
    sb.from("charity_needs").select("*").eq("club_id", club.id).order("created_at", { ascending: false }),
    sb.from("organizations").select("*").eq("club_id", club.id).order("name"),
    sb.rpc("need_totals", { cid: club.id }),
    isStudent ? sb.from("pledges").select("*").order("created_at", { ascending: false }) : Promise.resolve({ data: [] }),
  ]);
  if (nRes.error) return showError(nRes.error, "Could not load donations.");
  needs = nRes.data ?? [];
  orgs = oRes.data ?? [];
  totals = new Map((tRes.data ?? []).map((r) => [r.need_id, r]));
  myPledges = (mRes.data ?? []).filter((p) => needs.some((n) => n.id === p.need_id));
  drawDonations(body);
}

function drawDonations(body) {
  if (currentTab !== "donations") return;
  const orgById = new Map(orgs.map((o) => [o.id, o]));
  const sortOpenFirst = (a, b) => (needState(b, totals.get(b.id)).open - needState(a, totals.get(a.id)).open);
  const drives = needs.filter((n) => n.kind === "drive").sort(sortOpenFirst);
  const items = needs.filter((n) => n.kind === "item").sort(sortOpenFirst);
  const openNeedsOf = (oid) => needs.filter((n) => n.org_id === oid && needState(n, totals.get(n.id)).open).length;

  const mine = myPledges.length ? `
    <section class="panel">
      <div class="panel-head" style="margin-bottom:.2rem"><h2>Your promises</h2></div>
      <p class="muted small" style="margin:0 0 .4rem;display:flex;align-items:center;gap:.35rem">${icon("lock", 13)} Only you and the charity admin see these.</p>
      <div class="list">${myPledges.map((p) => {
        const n = needs.find((x) => x.id === p.need_id);
        return `<div class="row-item">
          <span class="avatar admin">${icon("gift", 16)}</span>
          <div class="who-col"><strong>${p.amount} ${esc(n.unit)} for ${esc(n.title)}</strong>
            <span>${p.status === "received" ? `Handed in ${formatDate(p.received_at)}. Thank you!` : `Promised ${formatDate(p.created_at)}. Bring it to the charity admin.`}</span></div>
          <div class="actions">${p.status === "received" ? `<span class="chip ok">${icon("check", 13)} Received</span>`
            : `<button class="btn small ghost" data-cancel-pledge="${p.id}">Cancel</button>`}</div>
        </div>`; }).join("")}</div>
    </section>` : "";

  body.innerHTML = `
    <div class="stack">
      ${mine}
      <section>
        <div class="section-title"><h2>Donation drives</h2></div>
        ${drives.length ? `<div class="drive-grid">${drives.map((n) => driveCardHTML(n, totals.get(n.id), { org: orgById.get(n.org_id), canGive: isStudent })).join("")}</div>`
          : `<div class="panel">${emptyHTML("No donation drives right now.")}</div>`}
      </section>
      <section class="panel">
        <div class="panel-head"><h2>Item board</h2><span class="legend-key"><i class="rec"></i>Received <i class="pled"></i>Promised</span></div>
        ${items.length ? `<div class="board">${items.map((n) => itemRowHTML(n, totals.get(n.id), { canGive: isStudent })).join("")}</div>`
          : emptyHTML("Nothing on the board yet.")}
      </section>
      ${orgs.length ? `<section>
        <div class="section-title"><h2>Who we help</h2></div>
        <div class="org-grid">${orgs.map((o) => orgCardHTML(o, openNeedsOf(o.id))).join("")}</div>
      </section>` : ""}
    </div>`;
}

function pledgeDialog(needId) {
  const n = needs.find((x) => x.id === needId);
  if (!n) return;
  const s = needState(n, totals.get(n.id));
  const left = Math.max(1, n.goal - s.received - s.pledged);
  const quick = /birr|br|money/i.test(n.unit) ? [10, 50, 100, 200] : [1, 2, 5, 10];
  const form = openDialog({
    title: "I'll give",
    submitLabel: "Promise to give",
    body: `
      <p style="margin-top:0"><b>${esc(n.title)}</b><br><span class="muted small">${left.toLocaleString()} ${esc(n.unit)} still needed</span></p>
      <div class="field"><label for="pl-amount">How many ${esc(n.unit)}?</label>
        <div class="tabs-pill" id="quick-amount" style="margin-bottom:.55rem">${quick.map((q) => `<button type="button" data-q="${q}">${q}</button>`).join("")}</div>
        <input id="pl-amount" name="amount" type="number" min="1" max="10000000" inputmode="numeric" value="${quick[0]}" required></div>
      <div class="field"><label for="pl-note">Note for the charity admin (optional)</label>
        <input id="pl-note" name="note" maxlength="200" placeholder="I'll bring them on Friday"></div>
      <p class="hint">${icon("lock", 12)} Your name is private. Only the charity admin sees who promised what.</p>`,
  });
  form.querySelector("#quick-amount").addEventListener("click", (e) => {
    const b = e.target.closest("[data-q]"); if (b) form.amount.value = b.dataset.q;
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const amount = Math.round(Number(form.amount.value));
    if (!(amount >= 1)) return form.showError("Enter how many you'll give.");
    await busy(e.submitter, async () => {
      const { error: err } = await sb.from("pledges").insert({ need_id: n.id, user_id: profile.id, amount, note: form.note.value.trim() });
      if (err) return form.showError(/row-level/i.test(err.message) ? "This need is closed now." : "Could not save your promise. Try again.");
      form.close();
      toast("Thank you! Bring it to the charity admin.");
      await showDonations($("#club-body"));
    });
  });
}

function orgDialog(orgId) {
  const o = orgs.find((x) => x.id === orgId);
  if (!o) return;
  const its = needs.filter((n) => n.org_id === o.id);
  const form = openDialog({
    title: o.name,
    submitLabel: "Close",
    body: `
      ${o.photo_path ? `<div class="figure" style="margin-top:0"><div class="frame"><img src="${esc(publicUrl(o.photo_path))}" alt="" style="width:100%;display:block"></div></div>` : ""}
      ${o.location ? `<p class="muted small">${icon("pin", 13)} ${esc(o.location)}</p>` : ""}
      <p style="white-space:pre-line">${esc(o.story)}</p>
      ${o.contact ? `<p class="small"><b>Contact:</b> ${esc(o.contact)}</p>` : ""}
      ${its.length ? `<div class="board">${its.map((n) => itemRowHTML(n, totals.get(n.id), { canGive: false })).join("")}</div>` : ""}`,
  });
  form.querySelector(".btn.ghost")?.remove();
  form.addEventListener("submit", (e) => { e.preventDefault(); form.close(); });
}

// ------------------------------------------------------------------
// Guess the place
// ------------------------------------------------------------------

async function showQuiz(body) {
  body.innerHTML = `<p class="loading">Loading the quiz…</p>`;
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const [qRes, gRes, aRes, lRes] = await Promise.all([
    sb.from("quizzes").select("*").eq("club_id", club.id).order("closes_at", { ascending: false }).limit(20),
    isStudent ? sb.from("quiz_guesses").select("quiz_id, choice") : Promise.resolve({ data: [] }),
    sb.from("quiz_answers").select("*"),
    sb.rpc("quiz_leaderboard", { cid: club.id, since: monthStart.toISOString() }),
  ]);
  if (qRes.error) return showError(qRes.error, "Could not load the quiz.");
  quizzes = qRes.data ?? [];
  myGuesses = new Map((gRes.data ?? []).map((g) => [g.quiz_id, g.choice]));
  const answers = new Map((aRes.data ?? []).map((a) => [a.quiz_id, a]));
  const ids = quizzes.map((q) => q.id);
  const extra = await Promise.all(ids.map(async (id) => {
    const [st, cnt] = await Promise.all([sb.rpc("quiz_stats", { qid: id }), sb.rpc("quiz_guess_count", { qid: id })]);
    const rows = st.data ?? [];
    return [id, { stats: rows.length ? new Map(rows.map((r) => [r.choice, Number(r.guesses)])) : null, guesses: Number(cnt.data ?? 0) }];
  }));
  const info = new Map(extra);
  if (currentTab !== "quiz") return;

  const open = quizzes.filter((q) => new Date(q.closes_at) > Date.now());
  const past = quizzes.filter((q) => new Date(q.closes_at) <= Date.now());
  let myScore = null;
  if (isStudent) {
    const monthPast = past.filter((q) => new Date(q.closes_at) >= monthStart && myGuesses.has(q.id) && answers.has(q.id));
    myScore = { played: monthPast.length, correct: monthPast.filter((q) => answers.get(q.id).correct === myGuesses.get(q.id)).length };
  }
  const card = (q) => quizCardHTML(q, {
    myGuess: myGuesses.has(q.id) ? myGuesses.get(q.id) : null,
    answer: answers.get(q.id) ?? null, stats: info.get(q.id)?.stats ?? null,
    guesses: info.get(q.id)?.guesses ?? 0, canGuess: isStudent,
  });
  const monthLabel = monthStart.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  body.innerHTML = `
    <div class="quiz-layout">
      <div class="stack">
        ${open.length ? open.map(card).join("") : `<div class="panel">${emptyHTML("No quiz is open right now. Check back soon.")}</div>`}
        ${past.length ? `<div class="section-title" style="margin-top:.4rem"><h2>Past places</h2></div>
          <div class="quiz-past">${past.map(card).join("")}</div>` : ""}
      </div>
      ${leaderboardHTML(lRes.data ?? [], { monthLabel, myScore })}
    </div>`;
}

async function guess(quizId, choice, btn) {
  if (myGuesses.has(quizId)) return;
  const q = quizzes.find((x) => x.id === quizId);
  if (!confirm(`Your guess: ${q.options[choice]}?\nYou can't change it after this.`)) return;
  btn.disabled = true;
  const { error: err } = await sb.from("quiz_guesses").insert({ quiz_id: quizId, user_id: profile.id, choice });
  if (err) { btn.disabled = false; return showError(err, /row-level/i.test(err.message) ? "This quiz has closed." : "Could not save your guess."); }
  toast("Guess saved. Good luck!");
  await showQuiz($("#club-body"));
}

// ------------------------------------------------------------------
// Announcements (members only)
// ------------------------------------------------------------------
async function showNews(body) {
  const canSee = status === "approved" || isOwnClubAdmin || profile.kind === "school_admin";
  if (!canSee) {
    body.innerHTML = `
      <div class="panel locked">
        <span class="round-btn">${icon("lock", 18)}</span>
        <div>
          <h3>Members only</h3>
          <p class="muted small" style="margin:0">${status === "pending"
            ? "You'll see the club's announcements once the club admin approves you."
            : "Join the club to see its announcements."}</p>
        </div>
      </div>`;
    return;
  }
  body.innerHTML = `<p class="loading">Loading…</p>`;
  const { data: news, error: err } = await sb.from("announcements")
    .select("*").eq("club_id", club.id).order("created_at", { ascending: false }).limit(50);
  if (err) return showError(err, "Could not load announcements.");
  if (currentTab !== "announcements") return;
  body.innerHTML = `
    <div class="panel">
      <div class="notes">${(news ?? []).length ? news.map((a) => announcementHTML(a)).join("") : emptyHTML("No announcements yet.")}</div>
    </div>`;
}

// ------------------------------------------------------------------
// Clicks inside the tab area
// ------------------------------------------------------------------
$("#club-body").addEventListener("click", async (e) => {
  const like = e.target.closest("[data-like]");
  if (like && !like.disabled) { e.stopPropagation(); return toggleLike(Number(like.dataset.like)); }
  const voteBtn = e.target.closest("[data-vote]");
  if (voteBtn) return vote(Number(voteBtn.dataset.contest), Number(voteBtn.dataset.vote), voteBtn);
  const open = e.target.closest("[data-open]");
  if (open) return openPost(Number(open.dataset.open));
  const sec = e.target.closest("[data-section]");
  if (sec) { paperSection = sec.dataset.section; drawPaper($("#club-body")); return; }
  const give = e.target.closest("[data-give]");
  if (give) return pledgeDialog(Number(give.dataset.give));
  const org = e.target.closest("[data-org]");
  if (org) return orgDialog(Number(org.dataset.org));
  const cancel = e.target.closest("[data-cancel-pledge]");
  if (cancel) {
    if (!confirm("Cancel this promise?")) return;
    const { error: err } = await sb.from("pledges").delete().eq("id", cancel.dataset.cancelPledge);
    if (err) return showError(err);
    toast("Promise cancelled");
    return showDonations($("#club-body"));
  }
  const g = e.target.closest("[data-guess]");
  if (g) return guess(Number(g.dataset.quiz), Number(g.dataset.guess), g);
});

// ------------------------------------------------------------------
// Trace it (Health & Campus Club): problems reported on the 3D campus map
// ------------------------------------------------------------------
async function showTrace(body) {
  traceView?.destroy();
  const { mountTrace } = await import("./trace.js");
  const isAdmin = profile.kind === "club_admin" && profile.club_id === club.id && canRun(profile, club, "trace");
  const view = await mountTrace(body, { club, profile, isAdmin });
  if (currentTab !== "trace") return view.destroy();      // moved on while the map was loading
  traceView = view;
}
