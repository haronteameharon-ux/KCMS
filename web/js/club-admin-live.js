// Club dashboard: what needs you, how busy the club was, the club photo,
// events and (for the Sport Club) the sports on offer.
import { sb, $, esc, icon, toast, showError, emptyHTML, canRun, openDialog, busy } from "./core.js";
import { publicUrl, preparePhoto, remove } from "./media.js";
import { plural, formDialog, must, act, inDays, pickHTML, uploadPair, dbMessage } from "./kit.js";
import { photoHTML, coverOf, coverChoices } from "./photos.js";
import { eventWhen, eventOver, dateBadge } from "./events.js";
import { barsHTML } from "./charts.js";
import { artHTML, sportArt } from "./art.js";
import { countUp, num } from "./live.js";
import { PLACE_NAMES } from "./campus-places.js";

const TODO = {
  requests: ["person wants to join", "people want to join", "#requests-panel", "users"], posts: ["post to check", "posts to check", "#posts-admin", "chat"],
  projects: ["project to check", "projects to check", "#projects-admin", "wrench"], lab: ["lab request", "lab requests", "#lab-admin", "inbox"],
  story: ["story sentence to check", "story sentences to check", "#story-admin", "chat"], games: ["guessing game to check", "guessing games to check", "#guessing-admin", "chat"],
  quotes: ["quote to check", "quotes to check", "#rights-admin", "chat"],
  fields: ["field or equipment request", "field and equipment requests", "#facilities-admin", "map"],
  fixit: ["Fix-it report to approve", "Fix-it reports to approve", "#fixit-admin", "wrench"], results: ["match needs its result", "matches need their result", "#football-admin", "ball"],
  tracecheck: ["Trace it report to approve", "Trace it reports to approve", "#trace-admin", "pin"], traces: ["reported problem to fix", "reported problems to fix", "#trace-admin", "wrench"],
};

// Draws both boxes, and gives back how many things wait in which part of the page.
export async function drawPulse(club, el, profile) {
  const [{ data }, places] = await Promise.all([
    sb.rpc("club_pulse", { cid: club.id }),
    canRun(profile, club, "trace") ? sb.from("traces").select("status").eq("club_id", club.id).in("status", ["pending", "open"]).gt("expires_at", new Date().toISOString()) : {},
  ]);
  if (!data) { el.innerHTML = ""; return new Map(); }
  for (const [key, status] of [["tracecheck", "pending"], ["traces", "open"]]) { const n = (places.data ?? []).filter((t) => t.status === status).length; if (n) data.todo.push({ key, n }); }
  const total = data.activity.reduce((a, b) => a + b, 0), before = el.offsetHeight;
  el.innerHTML = `
    <section class="panel needs"><div class="panel-head"><h2>Needs you</h2>${data.todo.length ? `<span class="chip pending">${data.todo.reduce((a, t) => a + t.n, 0)}</span>` : ""}</div>
      ${data.todo.length ? `<div class="need-list">${data.todo.filter((t) => TODO[t.key]).map((t) => `<a href="${TODO[t.key][2]}"><span class="s-ico">${icon(TODO[t.key][3], 18)}</span><b>${t.n}</b><span>${TODO[t.key][t.n === 1 ? 0 : 1]}</span>${icon("next", 17)}</a>`).join("")}</div>`
        : `<div class="all-clear">${icon("check", 22)}<p><b>Nothing is waiting.</b> New requests and posts show up here.</p></div>`}</section>
    <section class="panel"><div class="panel-head"><h2>Last 14 days</h2></div>
      <p class="muted small" style="margin:-.5rem 0 .8rem">${num(total)} things done by students in this club: posts, comments, answers, sign-ups.</p>${barsHTML(data.activity)}</section>`;
  countUp(el);
  // Something above changed its height while the admin works further down: stay in place (Safari doesn't do this itself).
  if (before && el.getBoundingClientRect().bottom < 0 && !CSS.supports("overflow-anchor", "auto")) scrollBy({ top: el.offsetHeight - before, behavior: "instant" });
  const parts = new Map();
  for (const t of data.todo) if (TODO[t.key]) { const id = TODO[t.key][2].slice(1); parts.set(id, (parts.get(id) ?? 0) + t.n); }
  return parts;
}
export async function initLiveAdmin(club, profile, mount) {
  const parts = [["events", "events-admin", loadEvents], ["sports", "sports-admin", loadSports]].filter(([k]) => canRun(profile, club, k));
  mount.innerHTML = parts.map(([, id]) => `<section class="panel" id="${id}"><div class="skel-lines"><i></i><i></i><i></i></div></section>`).join("");
  await Promise.all(parts.map(async ([, id, load]) => {
    try { await load(club, profile, $(`#${id}`)); } catch (err) { $(`#${id}`).innerHTML = emptyHTML("Could not load this part. Reload the page to try again."); showError(err); }
  }));
}
const head = (title, text, btn) => `<div class="panel-head"><h2>${title}</h2><div class="tools"><button type="button" class="btn small primary" data-new>${icon("plus", 15)} ${btn}</button></div></div><p class="muted small">${text}</p>`;
const tools = (id) => `<button type="button" class="icon-btn" data-edit="${id}" title="Edit" aria-label="Edit">${icon("edit", 17)}</button><button type="button" class="icon-btn danger" data-del="${id}" title="Delete" aria-label="Delete">${icon("trash", 17)}</button>`;

// ---------------------------------------------------------------- Club photo
export function coverDialog(club, profile, done) {
  const form = openDialog({ title: "Club photo", submitLabel: "Use this photo", art: "camera", body: `
    <p class="muted small" style="margin-top:0">This photo is behind your club's name everywhere. Choose one of ours, or your own.</p>
    <label class="drop" style="padding:.9rem"><input type="file" accept="image/*" data-file><span><b>Upload your own photo</b><small data-st>A wide photo works best. Ask the people in it first.</small></span></label>
    <div data-mine></div>
    <p class="k-sub">Or one of these</p>${pickHTML("cover", coverChoices(club.slug), coverOf(club.slug, club.cover))}` });
  let prepared = null;
  $("[data-file]", form).addEventListener("change", async (e) => {
    const file = e.target.files[0]; e.target.value = ""; if (!file) return;
    try {
      prepared = await preparePhoto(file);
      $("[data-mine]", form).innerHTML = `<div class="cover-prev"><img src="${URL.createObjectURL(prepared.thumb.blob)}" alt="Your photo"><span class="chip ok">${icon("check", 13)} Your photo is chosen</span></div>`;
      form.querySelectorAll('[name="cover"]').forEach((r) => { r.checked = false; }); form.showError("");
    } catch (err) { form.showError(err.message); }
  });
  form.addEventListener("change", (e) => { if (e.target.name === "cover") { prepared = null; $("[data-mine]", form).innerHTML = ""; } });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const pick = form.querySelector('[name="cover"]:checked')?.value ?? null;
    if (!prepared && pick === null) return form.showError("Choose a photo first.");
    await busy(e.submitter, async () => {
      let up = null; const old = club.cover;
      try {
        if (prepared) up = await uploadPair(prepared, club, profile, "cover");
        const row = up ? { cover: up.full, cover_bytes: up.bytes } : { cover: pick, cover_bytes: 0 };
        await must(sb.from("clubs").update(row).eq("id", club.id));
        Object.assign(club, row);
        if (old.startsWith("club/")) await remove([old, old.replace("/full.", "/thumb.")]).catch(() => {});
        form.close(); toast("Club photo changed"); done();
      } catch (err) { if (up) await remove([up.full, up.thumb]).catch(() => {}); form.showError(dbMessage(err)); }
    });
  });
}

// ---------------------------------------------------------------- Events
async function loadEvents(club, profile, el) {
  const list = await must(sb.rpc("events_feed", { cid: club.id })), reload = () => loadEvents(club, profile, el);
  const next = list.filter((e) => !eventOver(e)).reverse(), past = list.filter(eventOver);
  const line = (e) => `<div class="row-item">${dateBadge(e.starts_at)}<div class="who-col"><strong>${esc(e.title)}</strong><span>${eventWhen(e)}${e.place ? `, ${esc(e.place)}` : ""}</span></div>
    <div class="actions"><button type="button" class="btn small" data-who="${e.id}">${plural(e.going, "person", "people")}</button>${tools(e.id)}</div></div>`;
  el.innerHTML = `${head("Events", "Members get a notification for a new event. Everyone who says “I'm coming” gets a reminder the day before.", "New event")}
    <div class="list">${next.length ? next.map(line).join("") : emptyHTML("No events planned.")}</div>
    ${past.length ? `<details class="k-old"><summary>Past events (${past.length})</summary><div class="list">${past.map(line).join("")}</div></details>` : ""}`;
  el.onclick = async (ev) => {
    const t = (s) => ev.target.closest(s), find = (id) => list.find((e) => e.id === Number(id));
    if (t("[data-new]")) return eventForm(club, profile, null, reload);
    if (t("[data-edit]")) return eventForm(club, profile, find(t("[data-edit]").dataset.edit), reload);
    if (t("[data-who]")) {
      const e = find(t("[data-who]").dataset.who), people = await must(sb.rpc("event_people", { eid: e.id })).catch((err) => { showError(err); return null; });
      if (people) peopleDialog(`Coming to ${e.title}`, people, "Nobody has signed up yet.");
      return;
    }
    if (t("[data-del]")) {
      const e = find(t("[data-del]").dataset.del);
      if (!confirm(`Delete “${e.title}” and its list of people?`)) return;
      return act(t("[data-del]"), async () => { await must(sb.from("club_events").delete().eq("id", e.id)); if (e.photo_path) await remove([e.photo_path, e.photo_thumb_path]).catch(() => {}); await reload(); }, "Deleted");
    }
  };
}
function eventForm(club, profile, e, done) {
  formDialog({
    title: e ? "Edit event" : "New event", submitLabel: e ? "Save" : "Post event", profile, club, photoPrefix: "event",
    intro: e ? "If you change the time or the place, everyone who is coming gets a notification." : "",
    fields: [
      { name: "title", label: "What is it?", max: 100, required: true, minLength: 3, value: e?.title, placeholder: "Science fair" },
      { name: "starts_at", label: "Starts", type: "datetime", required: true, value: e?.starts_at ?? inDays(7, 15), half: true },
      { name: "ends_at", label: "Ends", type: "datetime", value: e?.ends_at, half: true },
      { name: "place", label: "Where", max: 80, value: e?.place, placeholder: "Hall", half: true, suggest: PLACE_NAMES },
      { name: "spots", label: "Places (0 = no limit)", type: "number", min: 0, max: 5000, value: e?.spots ?? 0, half: true },
      { name: "description", label: "What happens there?", type: "textarea", rows: 4, max: 2000, value: e?.description },
      { name: "photo", label: "Photo or poster", type: "photo", value: e?.photo_thumb_path, hint: "Optional. Counts in your weekly 10 photos." },
    ],
    onSubmit: async (v) => {
      if (!e && new Date(v.starts_at) < Date.now()) throw new Error("The start time must be in the future.");
      if (v.ends_at && v.ends_at <= v.starts_at) throw new Error("The end must be after the start.");
      const row = { ...v, spots: v.spots || null };
      await must(e ? sb.from("club_events").update(row).eq("id", e.id) : sb.from("club_events").insert({ ...row, club_id: club.id }));
      if (e?.photo_path && v.photo_path) await remove([e.photo_path, e.photo_thumb_path]).catch(() => {});
      toast(e ? "Saved" : "Posted. Members get a notification."); await done();
    },
  });
}
function peopleDialog(title, people, empty, onRemove = null) {
  const text = people.map((p) => `${p.full_name}${p.grade ? `, ${p.grade}` : ""}`).join("\n");
  const form = openDialog({ title, submitLabel: "Copy the list", body: people.length ? `<p class="muted small" style="margin-top:0">${plural(people.length, "person", "people")}. Only this login sees the names.</p><div class="list">${people.map((p) => `<div class="row-item"><div class="who-col"><strong>${esc(p.full_name)}</strong><span>${esc(p.grade)}</span></div>${onRemove ? `<div class="actions"><button type="button" class="icon-btn danger" data-out="${esc(p.user_id)}" aria-label="Take ${esc(p.full_name)} off the list">${icon("x", 17)}</button></div>` : ""}</div>`).join("")}</div>` : emptyHTML(empty) });
  if (!people.length) form.querySelector('[type="submit"]').remove();
  form.addEventListener("submit", async (e) => { e.preventDefault(); try { await navigator.clipboard.writeText(text); toast("List copied"); } catch { prompt("Copy:", text); } });
  if (onRemove) form.addEventListener("click", async (e) => { const b = e.target.closest("[data-out]"); if (b && confirm("Take this person off the list?")) { await act(b, () => onRemove(b.dataset.out)); b.closest(".row-item").remove(); } });
}

// ---------------------------------------------------------------- Sports
const MAX_SPORTS = 10;
async function loadSports(club, profile, el) {
  const list = await must(sb.rpc("sports_feed", { cid: club.id })), reload = () => loadSports(club, profile, el);
  const full = list.length >= MAX_SPORTS;
  el.innerHTML = `${head("Sports", "Add training days, the place and the coach. Students tap “I want to play”, and you see their names.", "Add a sport").replace(`<button type="button" class="btn small primary" data-new>`, `<span class="chip">${list.length} of ${MAX_SPORTS}</span>$&`)}
    ${full ? `<p class="limit-note">${icon("ban", 16)} Limit reached: 10 sports. Delete one to add another.</p>` : ""}
    <div class="list">${list.length ? list.map((k) => `<div class="row-item"><span class="story-thumb">${sportThumb(k)}</span><div class="who-col"><strong>${esc(k.name)}</strong><span>${esc([k.training, k.place, k.coach].filter(Boolean).join(", ") || "No training time yet")}</span></div>
      <div class="actions">${k.open ? "" : `<span class="chip off">Closed</span>`}<button type="button" class="btn small" data-who="${k.id}">${plural(k.players, "player")}</button>${tools(k.id)}</div></div>`).join("") : emptyHTML("No sports yet.")}</div>`;
  $("[data-new]", el).disabled = full;
  el.onclick = async (ev) => {
    const t = (s) => ev.target.closest(s), find = (id) => list.find((k) => k.id === Number(id));
    if (t("[data-new]")) return sportForm(club, profile, null, Math.max(0, ...list.map((k) => k.position)) + 1, reload);
    if (t("[data-edit]")) return sportForm(club, profile, find(t("[data-edit]").dataset.edit), 0, reload);
    if (t("[data-who]")) {
      const k = find(t("[data-who]").dataset.who), people = await must(sb.rpc("sport_people", { kid: k.id })).catch((err) => { showError(err); return null; });
      if (people) peopleDialog(`${k.name} players`, people, "Nobody has signed up yet.", async (uid) => { await must(sb.rpc("sport_people_remove", { kid: k.id, p_user: uid })); reload(); });
      return;
    }
    if (t("[data-del]")) {
      const k = find(t("[data-del]").dataset.del);
      if (!confirm(`Delete ${k.name} and its list of players?`)) return;
      return act(t("[data-del]"), async () => { await must(sb.from("sport_kinds").delete().eq("id", k.id)); if (k.photo_path) await remove([k.photo_path, k.photo_thumb_path]).catch(() => {}); await reload(); }, "Deleted");
    }
  };
}
const sportThumb = (k) => (k.photo_thumb_path ? `<img src="${esc(publicUrl(k.photo_thumb_path))}" alt="" loading="lazy">` : k.photo ? photoHTML(k.photo, { sizes: "72px", max: 360, alt: "" }) : artHTML(sportArt(k)));
function sportForm(club, profile, k, position, done) {
  formDialog({
    title: k ? `Edit ${k.name}` : "Add a sport", submitLabel: "Save", club, profile, photoPrefix: "sport",
    fields: [
      { name: "name", label: "Sport", max: 40, required: true, minLength: 2, value: k?.name, placeholder: "Handball" },
      { name: "tagline", label: "One line about it", max: 120, value: k?.tagline },
      { name: "training", label: "Training days and time", max: 120, value: k?.training, placeholder: "Tuesday and Thursday, 4:30 pm" },
      { name: "place", label: "Place", max: 80, value: k?.place, placeholder: "Football field", half: true, suggest: PLACE_NAMES },
      { name: "coach", label: "Coach or captain", max: 80, value: k?.coach, half: true },
      { name: "description", label: "Rules, what to bring", type: "textarea", rows: 3, max: 1000, value: k?.description },
      { name: "photo", label: "Photo", type: "photo", value: k?.photo_thumb_path, hint: "Upload your own picture. Without one the card is a plain colour." },
      { name: "open", label: "Students can sign up", type: "check", value: k ? k.open : true },
    ],
    onSubmit: async (v) => { if (v.photo_path === null) for (const f of ["photo_path", "photo_thumb_path", "photo_width", "photo_height", "bytes"]) delete v[f];
      await must(k ? sb.from("sport_kinds").update(v).eq("id", k.id) : sb.from("sport_kinds").insert({ ...v, club_id: club.id, position }));
      if (v.photo_path && k?.photo_path) await remove([k.photo_path, k.photo_thumb_path]).catch(() => {});
      toast("Saved"); await done(); },
  });
}
export { publicUrl };
