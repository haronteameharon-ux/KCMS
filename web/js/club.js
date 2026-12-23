import {
  sb, $, esc, requireUser, renderShell, showError, toast, busy, emptyHTML,
  announcementHTML, clubStyle, inkFor, icon, HOME_FOR,
} from "./core.js";

const profile = await requireUser();
const slug = new URLSearchParams(location.search).get("c") ?? "";

const { data: club, error } = await sb.from("clubs").select("*").eq("slug", slug).maybeSingle();

const isOwnClubAdmin = profile.kind === "club_admin" && club && profile.club_id === club.id;
renderShell(profile, {
  active: profile.kind === "student" ? "clubs" : isOwnClubAdmin ? "view" : "clubs",
  crumbs: ["Clubs", club?.name ?? "Not found"],
  club: isOwnClubAdmin ? club : null,
});

const backHref = profile.kind === "school_admin" ? "admin.html#clubs" : HOME_FOR[profile.kind];
$("#back-link").href = backHref;
$("#back-link").innerHTML = `${icon("back", 16)} ${profile.kind === "student" ? "All clubs" : "Back to dashboard"}`;

if (error) showError(error, "Could not load this club.");
if (!club) {
  const hero = $("#club-hero");
  hero.classList.remove("club");
  hero.innerHTML = `<h1>Club not found</h1><p class="muted">It may have been removed or turned off.</p>
    <a class="btn" href="${backHref}">Go back</a>`;
} else {
  document.title = `${club.name} · KCMS`;
  await render();
}

// ------------------------------------------------------------------
async function render() {
  const [countsRes, myRes] = await Promise.all([
    sb.rpc("club_counts"),
    profile.kind === "student"
      ? sb.from("memberships").select("status").eq("club_id", club.id).eq("user_id", profile.id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const count = (countsRes.data ?? []).find((c) => c.club_id === club.id);
  const members = Number(count?.members ?? 0);
  const status = myRes.data?.status ?? null; // null | pending | approved

  const canSeeInside = status === "approved" || isOwnClubAdmin || profile.kind === "school_admin";

  // ---- hero ----
  let actions = "";
  let statusChip = "";
  if (profile.kind === "student") {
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

  // ---- body ----
  const body = $("#club-body");
  if (!canSeeInside) {
    body.innerHTML = `
      <div class="panel locked">
        <span class="round-btn">${icon("megaphone", 18)}</span>
        <div>
          <h3>Members only</h3>
          <p class="muted small" style="margin:0">Join the club to see its announcements and activities.</p>
        </div>
      </div>`;
    return;
  }

  const { data: news, error: newsErr } = await sb.from("announcements")
    .select("*").eq("club_id", club.id).order("created_at", { ascending: false }).limit(50);
  if (newsErr) showError(newsErr, "Could not load announcements.");

  body.innerHTML = `
    <div class="panel">
      <div class="panel-head"><h2>Club announcements</h2></div>
      <div class="notes">${(news ?? []).length
        ? news.map((a) => announcementHTML(a)).join("")
        : emptyHTML("No announcements yet.")}</div>
    </div>`;
}

// ------------------------------------------------------------------
$("#club-hero").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn || !club) return;
  const action = btn.dataset.action;

  if (action === "join") {
    await busy(btn, async () => {
      const { error: err } = await sb.from("memberships").insert({ club_id: club.id, user_id: profile.id });
      if (err) return showError(err, "Could not send your request.");
      toast("Request sent. The club admin will approve it.");
      await render();
    });
  }

  if (action === "cancel" || action === "leave") {
    if (action === "leave" && !confirm(`Leave ${club.name}?`)) return;
    await busy(btn, async () => {
      const { error: err } = await sb.from("memberships").delete()
        .eq("club_id", club.id).eq("user_id", profile.id);
      if (err) return showError(err);
      toast(action === "leave" ? "You left the club." : "Request cancelled.");
      await render();
    });
  }
});
