// One Kallamino News article.
import { sb, $, esc, requireUser, renderShell, showError, icon, HOME_FOR } from "./core.js";
import { articlePageHTML, storyHTML, mastheadHTML, channelName, orderStories } from "./news.js";

const profile = await requireUser();
const id = Number(new URLSearchParams(location.search).get("id"));

const { data: a, error } = await sb.from("news_articles").select("*").eq("id", id).maybeSingle();
const { data: club } = a
  ? await sb.from("clubs").select("id, slug, name").eq("id", a.club_id).maybeSingle()
  : { data: null };

renderShell(profile, {
  active: profile.kind === "student" ? "home" : "dashboard",
  crumbs: [channelName(a?.channel), a?.section ?? "Story"],
  club: profile.kind === "club_admin" && club?.id === profile.club_id ? club : null,
});

const back = club ? `club.html?c=${encodeURIComponent(club.slug)}#${a.channel}` : HOME_FOR[profile.kind];
$("#back-link").href = back;
$("#back-link").innerHTML = `${icon("back", 16)} ${club ? `All of ${esc(channelName(a.channel))}` : "Back"}`;

if (error) showError(error, "Could not load this story.");
if (!a) {
  $("#paper").innerHTML = `<h1>Story not found</h1><p class="muted">It may have been removed.</p>`;
} else {
  document.title = `${a.headline} | ${channelName(a.channel)}`;
  $("#paper").innerHTML = articlePageHTML(a, club?.name ?? "");

  // More stories from the same paper.
  const { data: more } = await sb.from("news_articles").select("*")
    .eq("club_id", a.club_id).eq("channel", a.channel).order("published_at", { ascending: false }).limit(5);
  const others = orderStories((more ?? []).filter((x) => x.id !== a.id)).slice(0, 4);
  if (others.length) {
    $("#paper").insertAdjacentHTML("beforeend", `
      <section class="article article-end">
        <div class="tibeb" aria-hidden="true"></div>
        ${mastheadHTML({ small: true, channel: a.channel })}
        <div class="stories">${others.map(storyHTML).join("")}</div>
      </section>`);
  }
}
