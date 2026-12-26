// Trace it, on a page of its own: every student can open it from the menu and
// report a problem. It belongs to the Health & Campus Club (see trace.js).
import { sb, $, requireUser, renderShell, emptyHTML } from "./core.js";
import { mountTrace, findTraceClub } from "./trace.js";

const profile = await requireUser();
const myClub = profile.kind === "club_admin"
  ? (await sb.from("clubs").select("id, slug, name, features").eq("id", profile.club_id).maybeSingle()).data
  : null;
renderShell(profile, { active: "map", crumbs: ["Trace it"], club: myClub });

const box = $("#campus"), club = await findTraceClub();
if (!club) box.innerHTML = emptyHTML("Trace it isn't switched on yet. The school admin can switch it on for the Health & Campus Club.");
else if (profile.kind === "student" && (await sb.rpc("is_banned", { cid: club.id })).data === true) box.innerHTML = `<div class="panel">${emptyHTML(`You are banned from ${club.name}, so you can't use Trace it. Go to that club's admin in person.`)}</div>`;
else {
  const isAdmin = myClub?.id === club.id && (!profile.manages?.length || profile.manages.includes("trace"));
  await mountTrace(box, { club, profile, isAdmin, mapHeight: "calc(100dvh - 250px)" });
}
