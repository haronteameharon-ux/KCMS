// Campus map: the 3D campus for everyone, with Trace it tags when the
// Health & Campus Club has Trace it switched on.
import { sb, $, requireUser, renderShell, emptyHTML } from "./core.js";
import { mountTrace, findTraceClub } from "./trace.js";

const profile = await requireUser();
const myClub = profile.kind === "club_admin"
  ? (await sb.from("clubs").select("id, slug, name, features").eq("id", profile.club_id).maybeSingle()).data
  : null;
renderShell(profile, { active: "map", crumbs: ["Campus map"], club: myClub });

const box = $("#campus");
const traceClub = await findTraceClub();
const isAdmin = !!(traceClub && myClub?.id === traceClub.id &&
  (profile.manages?.length === 0 || profile.manages?.includes("trace")));
if (traceClub) {
  await mountTrace(box, { club: traceClub, profile, isAdmin, placesList: true, mapHeight: "calc(100dvh - 210px)" });
} else {
  box.innerHTML = `<div class="trace-map" style="height:calc(100dvh - 150px)"></div>`;
  try {
    const { mountCampus } = await import("./campus-view.js");
    mountCampus(box.firstElementChild, { placesList: true });
  } catch {
    box.innerHTML = emptyHTML("The 3D map could not load. Check your internet connection.");
  }
}
