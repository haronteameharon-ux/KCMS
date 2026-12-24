// Campus map: the 3D campus for everyone, with Trace it tags when the
// Health & Campus Club has Trace it switched on, and what's on this week
// at each place.
import { sb, $, requireUser, renderShell, emptyHTML } from "./core.js";
import { mountTrace, findTraceClub } from "./trace.js";
import { loadCalendar, calLink, timeOf } from "./calendar.js";
import { todayISO, addDays, shortDay } from "./kit.js";
import { placeFor } from "./campus-places.js";

const profile = await requireUser();
const myClub = profile.kind === "club_admin"
  ? (await sb.from("clubs").select("id, slug, name, features").eq("id", profile.club_id).maybeSingle()).data
  : null;
renderShell(profile, { active: "map", crumbs: ["Campus map"], club: myClub });

const box = $("#campus");
const traceClub = await findTraceClub();
const isAdmin = !!(traceClub && myClub?.id === traceClub.id &&
  (profile.manages?.length === 0 || profile.manages?.includes("trace")));
let view = null;
if (traceClub) {
  view = (await mountTrace(box, { club: traceClub, profile, isAdmin, placesList: true, mapHeight: "calc(100dvh - 210px)" })).view;
} else {
  box.innerHTML = `<div class="trace-map" style="height:calc(100dvh - 150px)"></div>`;
  try {
    const { mountCampus } = await import("./campus-view.js");
    view = mountCampus(box.firstElementChild, { placesList: true });
  } catch {
    box.innerHTML = emptyHTML("The 3D map could not load. Check your internet connection.");
  }
}

// What's on, where: everything with a place in the next seven days, and any
// match being played now. A place in the address (#hall) opens straight away.
async function whatsOn() {
  if (!view) return;
  const today = todayISO(), live = [], list = [];
  try {
    const { data } = await sb.from("sport_matches").select("id, venue, home_score, away_score, minute, status, club:clubs(slug), home:sport_teams!sport_matches_home_team_id_fkey(name), away:sport_teams!sport_matches_away_team_id_fkey(name)").in("status", ["live", "half_time"]).limit(3);
    for (const m of data ?? []) if (m.home && m.away) live.push({ place: placeFor(m.venue) ?? "football", live: true, title: `${m.home.name} ${m.home_score}–${m.away_score} ${m.away.name}`, when: m.status === "half_time" ? "Half time" : m.minute ? `Live, minute ${m.minute}` : "Live now", link: m.club ? `club.html?c=${encodeURIComponent(m.club.slug)}&m=${m.id}#matches` : null });
  } catch { /* the map works without it */ }
  try {
    for (const r of await loadCalendar(today, addDays(today, 7))) {
      if (r.all_day || new Date(r.at) < Date.now() - 36e5) continue;
      const place = placeFor(r.place) ?? (r.kind === "match" ? "football" : null); if (!place) continue;
      list.push({ place, title: r.title, when: `${r.day === today ? "Today" : r.day === addDays(today, 1) ? "Tomorrow" : shortDay(r.day)}, ${timeOf(r.at)}`, link: calLink(r) });
    }
  } catch { /* the map works without it */ }
  view.setEvents([...live, ...list]);
}
await whatsOn();
setInterval(() => { if (!document.hidden) whatsOn(); }, 60000);
const open = () => { const id = decodeURIComponent(location.hash.slice(1)); if (id && view?.places.some((p) => p.id === id)) view.select(id); };
open(); addEventListener("hashchange", open);
