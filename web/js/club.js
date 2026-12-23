import {
  sb, $, $$, esc, requireUser, renderShell, showError, toast, busy, emptyHTML,
  announcementHTML, clubStyle, inkFor, icon, HOME_FOR, hasFeature, cacheGet, cacheSet,
} from "./core.js";
import {
  postCardHTML, openViewer, contestHTML, awardCardHTML, likeButtonHTML,
} from "./showcase.js";
import { mastheadHTML, frontPageHTML, orderStories } from "./news.js";

const profile = await requireUser();
const slug = new URLSearchParams(location.search).get("c") ?? "";
const isStudent = profile.kind === "student";

const { data: club, error } = await sb.from("clubs").select("*").eq("slug", slug).maybeSingle();

const isOwnClubAdmin = profile.kind === "club_admin" && club && profile.club_id === club.id;
renderShell(profile, {
  active: isOwnClubAdmin ? "view" : "clubs",
  crumbs: ["Clubs", club?.name ?? "Not found"],
  club: isOwnClubAdmin ? club : null,
});

const backHref = profile.kind === "school_admin" ? "admin.html#clubs" : HOME_FOR[profile.kind];
$("#back-link").href = backHref;
$("#back-link").innerHTML = `${icon("back", 16)} ${isStudent ? "All clubs" : "Back to dashboard"}`;

// Page state
let status = null;             // my membership: null | pending | approved
let posts = [];                // showcase posts (with media)
let likeCounts = new Map();
let myLikes = new Set();
let awards = [];
let currentTab = null;
let contests = [];
let myVotes = new Map();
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
  await renderHero();
  setupTabs();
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

  const hero = $("#club-hero");
  hero.setAttribute("style", clubStyle(club));
  hero.innerHTML = `
    <div class="meta">
      <span class="chip light">${members} ${members === 1 ? "member" : "members"}</span>
      ${club.meeting_time ? `<span class="chip light">${icon("clock", 14)} ${esc(club.meeting_time)}</span>` : ""}
      ${statusChip}
    </div>
    <h1>${esc(club.name)}</h1>
    ${club.tagline ? `<p class="tagline">${esc(club.tagline)}</p>` : ""}
    <p class="about">${esc(club.description) || '<span class="muted">The club admin hasn\'t written a welcome message yet.</span>'}</p>
    ${actions ? `<div class="form-actions">${actions}</div>` : ""}`;
  hero.querySelector(".btn.ghost")?.style.setProperty("color", inkFor(club.color));
}

$("#club-hero").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn || !club) return;
  const action = btn.dataset.action;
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
      if (currentTab === "announcements") showTab("announcements");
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
  if (hasFeature(club, "contests")) {
    tabs.push({ key: "contests", label: "Contests", icon: "trophy" });
    tabs.push({ key: "collection", label: "Collection", icon: "trophy" });
  }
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
}

async function showTab(key) {
  currentTab = key;
  $$("#club-tabs [data-tab]").forEach((b) => b.classList.toggle("active", b.dataset.tab === key));
  history.replaceState(null, "", `${location.pathname}${location.search}#${key}`);
  const body = $("#club-body");
  if (key === "showcase") return showShowcase(body);
  if (key === "contests") return showContests(body);
  if (key === "collection") return showCollection(body);
  if (key === "news") return showPaper(body);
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
  const { data, error: err } = await sb.from("awards").select("*").eq("club_id", club.id).order("awarded_at", { ascending: false });
  if (err) return showError(err, "Could not load the collection.");
  awards = data ?? [];
  if (currentTab !== "collection") return;
  body.innerHTML = awards.length
    ? `<div class="showcase-grid">${awards.map(awardCardHTML).join("")}</div>`
    : `<div class="panel">${emptyHTML("No winners yet. Contest winners are kept here forever.")}</div>`;
}

// ------------------------------------------------------------------
// Kallamino News (whole school reads it)
// ------------------------------------------------------------------
let articles = [];
let paperSection = "All";

async function showPaper(body) {
  const cacheKey = `news:${club.id}`;
  const cached = cacheGet(cacheKey);
  if (cached) { articles = cached; drawPaper(body); }
  else body.innerHTML = `<p class="loading">Loading the news…</p>`;
  const { data, error: err } = await sb.from("news_articles").select("*")
    .eq("club_id", club.id).order("published_at", { ascending: false }).limit(40);
  if (err) return showError(err, "Could not load the news.");
  articles = data ?? [];
  cacheSet(cacheKey, articles);
  drawPaper(body);
}

function drawPaper(body) {
  if (currentTab !== "news") return;
  // Sections come from the stories themselves, nothing fixed in code.
  const sections = ["All", ...new Set(orderStories(articles).map((a) => a.section))];
  if (!sections.includes(paperSection)) paperSection = "All";
  const shown = paperSection === "All" ? articles : articles.filter((a) => a.section === paperSection);
  body.innerHTML = `
    <section class="paper">
      ${mastheadHTML({ clubName: club.name })}
      ${sections.length > 2 ? `<nav class="section-nav" aria-label="Sections">${sections.map((s) =>
        `<button data-section="${esc(s)}" class="${s === paperSection ? "active" : ""}">${esc(s)}</button>`).join("")}</nav>` : ""}
      ${frontPageHTML(shown)}
    </section>`;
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
  if (sec) { paperSection = sec.dataset.section; drawPaper($("#club-body")); }
});
