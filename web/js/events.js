// Two parts any club can use:
//   Events - a photo, date and place; "I'm coming"; add to the phone's calendar.
//   Sports - the sports the club offers, with training times and "I want to play".
import { sb, $, esc, icon, toast, emptyHTML } from "./core.js";
import { publicUrl } from "./media.js";
import { nl, plural, isStudent, isOpen, must, act, headHTML, pillsHTML, panelEmpty, photoDialog } from "./kit.js";
import { photoHTML } from "./photos.js";
import { addToCalendar, share, confetti, countUp, num } from "./live.js";
import { dayOf, timeOf } from "./calendar.js";
import { placeFor } from "./campus-places.js";
import { artHTML, sportArt } from "./art.js";

const part = (iso, o) => new Date(iso).toLocaleDateString(undefined, { timeZone: "Africa/Addis_Ababa", ...o });
export const eventOver = (e) => !isOpen(e.ends_at ?? new Date(+new Date(e.starts_at) + 2 * 3600e3).toISOString());
export const eventWhen = (e) => `${part(e.starts_at, { weekday: "long", day: "numeric", month: "long" })}, ${timeOf(e.starts_at)}${e.ends_at ? ` to ${dayOf(e.ends_at) === dayOf(e.starts_at) ? timeOf(e.ends_at) : `${part(e.ends_at, { day: "numeric", month: "short" })} ${timeOf(e.ends_at)}`}` : ""}`;
export const dateBadge = (iso) => `<span class="date-badge"><small>${part(iso, { month: "short" })}</small><b>${part(iso, { day: "numeric" })}</b><small>${part(iso, { weekday: "short" })}</small></span>`;
function countdown(iso) {
  const ms = new Date(iso) - Date.now(), d = Math.floor(ms / 864e5), h = Math.floor(ms / 36e5);
  if (ms <= 0) return "Happening now";
  return d >= 2 ? `In ${d} days` : h >= 24 ? "In 1 day" : h >= 1 ? `In ${h} h` : `In ${Math.max(1, Math.floor(ms / 6e4))} min`;
}

let evPick = "next";
export async function showEvents(box, ctx) {
  const { club, profile } = ctx;
  box.innerHTML = `<div class="skel" style="height:260px"></div>`;
  let list;
  try { list = await must(sb.rpc("events_feed", { cid: club.id })); }
  catch { box.innerHTML = panelEmpty("Could not load the events. Check your internet and open this tab again."); return; }
  const draw = () => {
    const next = list.filter((e) => !eventOver(e)).sort((a, b) => a.starts_at.localeCompare(b.starts_at)), past = list.filter(eventOver);
    const shown = evPick === "next" ? next : past, going = next.filter((e) => e.mine).length;
    box.innerHTML = `
      ${headHTML("Events", going ? `You're going to ${plural(going, "event")}. You get a reminder the day before.` : "Tell the club you're coming and you get a reminder the day before.")}
      ${pillsHTML("ev", [["next", `Coming up (${next.length})`], ["past", `Past (${past.length})`]], evPick, "Events")}
      ${shown.length ? `<div class="ev-grid">${shown.map((e, i) => eventCard(e, { student: isStudent(profile), big: i === 0 && evPick === "next" })).join("")}</div>`
        : panelEmpty(evPick === "next" ? "No events planned yet. When the club plans one, members get a notification." : "No past events.")}`;
  };
  box.onclick = async (ev) => {
    const t = (s) => ev.target.closest(s), find = (el) => list.find((e) => e.id === Number(el.closest("[data-event]").dataset.event));
    if (t("[data-ev]")) { evPick = t("[data-ev]").dataset.ev; return draw(); }
    if (t("[data-photo]")) return photoDialog(find(t("[data-photo]")).photo_path, find(t("[data-photo]")).title);
    if (t("[data-cal]")) { const e = find(t("[data-cal]")); return addToCalendar({ title: e.title, place: e.place, description: e.description, starts: e.starts_at, ends: e.ends_at, id: `event-${e.id}` }); }
    if (t("[data-share]")) { const e = find(t("[data-share]")); return share({ title: e.title, text: `${e.title}, ${eventWhen(e)}${e.place ? `, ${e.place}` : ""}`, url: `club.html?c=${encodeURIComponent(club.slug)}#events` }); }
    if (t("[data-going]")) {
      const btn = t("[data-going]"), e = find(btn), on = !e.mine;
      const r = btn.getBoundingClientRect();
      await act(btn, async () => {
        await must(sb.rpc("event_rsvp", { eid: e.id, p_going: on }));
        e.mine = on; e.going = Number(e.going) + (on ? 1 : -1);
        toast(on ? "See you there. We'll remind you the day before." : "OK, you're not on the list any more.");
      });
      draw();
      if (e.mine === on && on) confetti({ getBoundingClientRect: () => r });
    }
  };
  draw();
}
// The place, with a way to see it on the 3D map when the map knows it.
export const whereHTML = (place) => { const at = placeFor(place); return `${icon("pin", 13)} ${at ? `<a class="where" href="campus.html#${at}" title="See it on the 3D map">${esc(place)}</a>` : esc(place)}`; };
function eventCard(e, { student, big }) {
  const over = eventOver(e), full = e.spots && Number(e.going) >= e.spots, left = e.spots ? Math.max(0, e.spots - e.going) : null;
  return `<article class="panel ev-card ${big ? "big" : ""} ${over ? "over" : ""}" data-event="${e.id}">
    ${e.photo_path ? `<button type="button" class="ev-photo" data-photo aria-label="See the photo of ${esc(e.title)}"><img src="${esc(publicUrl(big ? e.photo_path : e.photo_thumb_path))}" alt="" loading="lazy"></button>` : ""}
    <div class="ev-in">
      <div class="ev-top">${dateBadge(e.starts_at)}<div><h3>${esc(e.title)}</h3><p class="muted small">${eventWhen(e)}${e.place ? `<br>${whereHTML(e.place)}` : ""}</p></div></div>
      ${e.description ? `<p class="k-body">${nl(e.description)}</p>` : ""}
      <div class="k-chips">${over ? `<span class="chip off">Over</span>` : `<span class="chip gold">${countdown(e.starts_at)}</span>`}<span class="chip">${over ? `${plural(e.going, "person", "people")} came` : `${plural(e.going, "person", "people")} coming`}</span>${!over && left !== null ? `<span class="chip ${left ? "" : "off"}">${left ? `${plural(left, "place")} left` : "Full"}</span>` : ""}</div>
      ${e.spots && !over ? `<div class="pj-bar"><i style="--w:${Math.min(100, (e.going / e.spots) * 100)}%"></i></div>` : ""}
      <div class="k-foot">
        ${student && !over ? `<button type="button" class="btn ${e.mine ? "" : "primary"}" data-going ${full && !e.mine ? "disabled" : ""}>${e.mine ? `${icon("check", 17)} You're coming` : full ? "Full" : "I'm coming"}</button>` : ""}
        ${over ? "" : `<button type="button" class="btn" data-cal>${icon("calendar", 17)} Add to calendar</button>`}
        <button type="button" class="icon-btn" data-share aria-label="Share ${esc(e.title)}" title="Share">${icon("share", 18)}</button>
      </div>
    </div></article>`;
}

// ---------------------------------------------------------------- Sports
export async function showSports(box, ctx) {
  const { club, profile } = ctx;
  box.innerHTML = `<div class="sp-grid"><div class="skel card-skel"></div><div class="skel card-skel"></div></div>`;
  let list;
  try { list = await must(sb.rpc("sports_feed", { cid: club.id })); }
  catch { box.innerHTML = panelEmpty("Could not load the sports. Check your internet and open this tab again."); return; }
  const draw = () => {
    const mine = list.filter((k) => k.mine);
    box.innerHTML = `${headHTML("Sports", mine.length ? `You signed up for ${esc(mine.map((k) => k.name.toLowerCase()).join(", "))}.` : "Pick a sport and tap “I want to play”. The coach sees your name and contacts you.")}
      ${list.length ? `<div class="sp-grid">${list.map((k) => sportCard(k, isStudent(profile))).join("")}</div>` : panelEmpty("No sports added yet.")}`;
    countUp(box);
  };
  box.onclick = async (ev) => {
    const b = ev.target.closest("[data-play]"); if (!b) return;
    const k = list.find((x) => x.id === Number(b.dataset.play)), on = !k.mine, r = b.getBoundingClientRect();
    if (!on && !confirm(`Take your name off ${k.name}?`)) return;
    await act(b, async () => {
      await must(sb.rpc("sport_play", { kid: k.id, p_on: on }));
      k.mine = on; k.players = Number(k.players) + (on ? 1 : -1);
      toast(on ? `You're on the ${k.name} list` : "Your name was taken off");
    });
    draw();
    if (k.mine === on && on) confetti({ getBoundingClientRect: () => r });
  };
  draw();
}
export function sportCard(k, student) {
  const fact = (ic, text) => (text ? `<li>${icon(ic, 15)} ${esc(text)}</li>` : "");
  return `<article class="sp-card ${k.mine ? "mine" : ""}">
    <div class="sp-photo">${photoHTML(k.photo, { sizes: "(min-width: 1100px) 380px, (min-width: 640px) 46vw, 92vw", max: 960 })}${artHTML(sportArt(k), { cls: "float" })}<div><h3>${esc(k.name)}</h3><span class="chip light">${icon("users", 13)} ${num(k.players)} ${Number(k.players) === 1 ? "player" : "players"}</span></div></div>
    <div class="sp-in">
      ${k.tagline ? `<p class="sp-line">${esc(k.tagline)}</p>` : ""}
      ${k.description ? `<p class="k-body">${nl(k.description)}</p>` : ""}
      <ul class="sp-facts">${fact("clock", k.training)}${fact("pin", k.place)}${fact("user", k.coach)}</ul>
      ${student ? `<button type="button" class="btn ${k.mine ? "" : "primary"}" data-play="${k.id}" ${!k.open && !k.mine ? "disabled" : ""}>${k.mine ? `${icon("check", 17)} You're on the list` : k.open ? "I want to play" : "Sign-up is closed"}</button>` : k.open ? "" : `<span class="chip off">Sign-up is closed</span>`}
    </div></article>`;
}
export { emptyHTML, $ };
