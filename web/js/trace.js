// Trace it: students put tags (trash, no soap, broken tap…) on the 3D
// campus map. Tags clear themselves after 7 days. Only the Health admin
// sees who posted a tag. Used by the club tab and the Campus map page.
import { sb, $, $$, esc, icon, toast, busy, showError, openDialog, emptyHTML, timeAgo } from "./core.js";

export const TAGS = [
  { key: "trash", emoji: "🗑️", label: "Trash here" },
  { key: "soap", emoji: "🧼", label: "No soap" },
  { key: "water", emoji: "🚰", label: "No water / broken tap" },
  { key: "toilet", emoji: "🚽", label: "Dirty toilet" },
  { key: "leak", emoji: "💧", label: "Leak or standing water" },
  { key: "light", emoji: "💡", label: "Broken light" },
  { key: "furniture", emoji: "🪑", label: "Broken desk or chair" },
  { key: "insects", emoji: "🦟", label: "Insects" },
  { key: "unsafe", emoji: "⚠️", label: "Unsafe spot" },
  { key: "other", emoji: "✏️", label: "Other" },
];
export const tagInfo = (key) => TAGS.find((t) => t.key === key) ?? TAGS[TAGS.length - 1];

export function timeLeftText(iso) {
  const h = Math.max(0, Math.round((new Date(iso) - Date.now()) / 3600000));
  if (h < 24) return h <= 1 ? "clears within the hour" : `clears in ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? "clears tomorrow" : `clears in ${d} days`;
}

// Find the club that runs Trace it (the Health & Campus Club).
export async function findTraceClub() {
  const { data } = await sb.from("clubs").select("id, slug, name, features").contains("features", ["trace"]).limit(1);
  return data?.[0] ?? null;
}

export async function mountTrace(el, { club, profile, isAdmin = false, placesList = false, mapHeight = "min(62vh, 560px)" }) {
  const canAdd = ["student", "club_admin"].includes(profile.kind);
  el.innerHTML = `
    <div class="trace">
      <div class="trace-top">
        <div>
          <h2>Trace it</h2>
          <p class="muted">See trash, no soap or a broken tap? Put a tag on the map. Tags clear themselves after 7 days${isAdmin ? "" : ", and only the Health club admin sees who posted them"}.</p>
        </div>
        ${canAdd ? `<button class="btn primary" type="button" data-trace-add>${icon("tag", 18)} Trace a spot</button>` : ""}
      </div>
      <div class="trace-map" style="height:${mapHeight}"><div class="loading-map">Loading the 3D map…</div></div>
      <div class="trace-head"><h3>Open tags <span class="muted" data-count></span></h3></div>
      <div class="trace-list" aria-live="polite"></div>
    </div>`;
  const mapEl = $(".trace-map", el), listEl = $(".trace-list", el);

  let view = null, traces = [], pending = null;
  try {
    const { mountCampus } = await import("./campus-view.js");
    view = mountCampus(mapEl, { placesList, onMarker: (m) => m.trace && details(m.trace) });
  } catch (err) {
    mapEl.innerHTML = `<div class="loading-map">The 3D map could not load. Check your internet connection.</div>`;
    console.error(err);
  }

  function markers() {
    const list = traces.map((t) => ({
      x: t.x, z: t.z, emoji: tagInfo(t.tag).emoji, title: `${tagInfo(t.tag).label}: ${t.description}`,
      color: t.status === "fixed" ? "#1f9d55" : t.mine ? "#5a3022" : "#b3142a", count: t.me_too + 1, trace: t,
    }));
    if (pending) list.push({ x: pending.x, z: pending.z, emoji: "📍", title: "New tag", pending: true });
    view?.setMarkers(list);
  }

  async function load() {
    const { data, error } = await sb.rpc("list_traces", { cid: club.id });
    if (error) { listEl.innerHTML = emptyHTML("Could not load the tags."); return; }
    traces = data ?? [];
    const open = traces.filter((t) => t.status === "open");
    $("[data-count]", el).textContent = open.length ? `(${open.length})` : "";
    listEl.innerHTML = traces.length ? traces.map(cardHTML).join("") : emptyHTML("No tags right now. The campus looks clean!");
    markers();
  }

  function cardHTML(t) {
    const tag = tagInfo(t.tag);
    return `
      <article class="trace-card ${t.status}" data-id="${t.id}">
        <span class="trace-emoji" aria-hidden="true">${tag.emoji}</span>
        <div class="trace-main">
          <div class="trace-title"><b>${esc(tag.label)}</b>${t.status === "fixed" ? `<span class="chip ok">${icon("check", 13)} Fixed</span>` : ""}${t.mine ? `<span class="chip">Yours</span>` : ""}</div>
          <p>${esc(t.description)}</p>
          <small>${t.near ? `Near ${esc(t.near)} · ` : ""}${timeAgo(t.created_at)} · ${timeLeftText(t.expires_at)}${t.me_too ? ` · ${t.me_too} ${t.me_too === 1 ? "other student" : "others"} too` : ""}${isAdmin && t.reporter ? ` · by ${esc(t.reporter)}${t.reporter_grade ? ` (${esc(t.reporter_grade)})` : ""}` : ""}</small>
        </div>
        <div class="trace-actions">
          <button class="btn small" type="button" data-show="${t.id}">${icon("pin", 15)} Map</button>
          ${!t.mine && t.status === "open" && canAdd && !isAdmin ? `<button class="btn small ${t.i_me_too ? "primary" : ""}" type="button" data-metoo="${t.id}" aria-pressed="${t.i_me_too}">Me too</button>` : ""}
          ${isAdmin ? `<button class="btn small" type="button" data-fix="${t.id}">${t.status === "fixed" ? "Reopen" : `${icon("check", 15)} Fixed`}</button>` : ""}
          ${t.mine || isAdmin ? `<button class="icon-btn danger" type="button" data-del="${t.id}" aria-label="Delete tag" title="Delete">${icon("trash", 17)}</button>` : ""}
        </div>
      </article>`;
  }

  // ---- actions ---------------------------------------------------------
  const busyIds = new Set();   // ignore double taps while a Me too is saving
  async function meToo(t) {
    if (busyIds.has(t.id)) return;
    busyIds.add(t.id);
    const q = t.i_me_too
      ? sb.from("trace_metoo").delete().eq("trace_id", t.id).eq("user_id", profile.id)
      : sb.from("trace_metoo").insert({ trace_id: t.id, user_id: profile.id });
    const { error } = await q;
    busyIds.delete(t.id);
    if (error) return showError(error);
    await load();
  }
  async function setFixed(t) {
    const { error } = await sb.from("traces").update({ status: t.status === "fixed" ? "open" : "fixed" }).eq("id", t.id);
    if (error) return showError(error);
    toast(t.status === "fixed" ? "Reopened" : "Marked fixed. The student who posted it was told.");
    await load();
  }
  async function remove(t) {
    if (!confirm("Delete this tag?")) return;
    const { error } = await sb.from("traces").delete().eq("id", t.id);
    if (error) return showError(error);
    toast("Tag deleted");
    await load();
  }
  function details(t) {
    const tag = tagInfo(t.tag);
    view?.focusOn(t.x, t.z, 70);
    const form = openDialog({
      title: `${tag.emoji} ${tag.label}`,
      submitLabel: "Close",
      body: `<p style="margin-top:0">${esc(t.description)}</p>
        <p class="muted small">${t.near ? `Near ${esc(t.near)} · ` : ""}posted ${timeAgo(t.created_at)} · ${timeLeftText(t.expires_at)}${t.me_too ? ` · ${t.me_too} ${t.me_too === 1 ? "other student" : "others"} too` : ""}</p>
        ${isAdmin && t.reporter ? `<p class="small">Posted by <b>${esc(t.reporter)}</b>${t.reporter_grade ? `, grade ${esc(t.reporter_grade)}` : ""}</p>` : ""}
        <div class="trace-actions" style="justify-content:flex-start">
          ${!t.mine && t.status === "open" && canAdd ? `<button class="btn small ${t.i_me_too ? "primary" : ""}" type="button" data-d="metoo">${t.i_me_too ? "You said me too" : "Me too"}</button>` : ""}
          ${isAdmin ? `<button class="btn small" type="button" data-d="fix">${t.status === "fixed" ? "Reopen" : "Mark fixed"}</button>` : ""}
          ${t.mine || isAdmin ? `<button class="btn small danger" type="button" data-d="del">Delete</button>` : ""}
        </div>`,
    });
    form.querySelector(".btn.ghost")?.remove();
    form.addEventListener("submit", (e) => { e.preventDefault(); form.close(); });
    form.addEventListener("click", async (e) => {
      const a = e.target.closest("[data-d]")?.dataset.d; if (!a) return;
      form.close();
      if (a === "metoo") await meToo(t);
      if (a === "fix") await setFixed(t);
      if (a === "del") await remove(t);
    });
  }

  function addDialog(spot) {
    pending = spot; markers();
    const nearText = spot.near ? `${spot.near.name}${spot.distance > 25 ? ` (about ${Math.round(spot.distance / 5) * 5} m away)` : ""}` : "";
    const form = openDialog({
      title: "Trace a spot",
      submitLabel: "Post tag",
      body: `
        <fieldset class="tag-pick"><legend>What's wrong?</legend>
          ${TAGS.map((t, i) => `<label><input type="radio" name="tag" value="${t.key}" ${i === 0 ? "checked" : ""}><span>${t.emoji}</span><b>${esc(t.label)}</b></label>`).join("")}
        </fieldset>
        <div class="field" style="margin-top:1rem"><label for="tr-desc">Describe the place</label>
          <textarea id="tr-desc" name="description" maxlength="300" style="min-height:84px" placeholder="Behind STEM, next to the second tap" required></textarea>
          <p class="hint">${nearText ? `Near: ${esc(nearText)}. ` : ""}Your name is only shown to the Health club admin.</p></div>`,
    });
    const done = () => { pending = null; markers(); };
    form.addEventListener("input", () => form.showError(""));
    form.closest("dialog").addEventListener("close", done);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const description = form.description.value.trim();
      if (description.length < 3) return form.showError("Describe the place in a few words so people can find it.");
      await busy(e.submitter, async () => {
        const { error } = await sb.from("traces").insert({
          club_id: club.id, author_id: profile.id, tag: form.tag.value, description,
          near: spot.near?.name ?? "", x: spot.x, z: spot.z,
        });
        if (error) return form.showError(/Daily limit/.test(error.message) ? "You can add 5 tags a day. Try again tomorrow." : "Could not post the tag. Please try again.");
        form.close();
        toast("Tag posted. Thank you!");
        await load();
      });
    });
  }

  el.addEventListener("click", (e) => {
    const find = (attr) => traces.find((t) => String(t.id) === e.target.closest(`[${attr}]`)?.getAttribute(attr));
    if (e.target.closest("[data-trace-add]")) {
      if (!view) return toast("The map isn't loaded yet.", "error");
      mapEl.scrollIntoView({ behavior: "smooth", block: "center" });
      view.startPlacing("Tap the spot on the map", (spot) => addDialog(spot));
      return;
    }
    let t;
    if ((t = find("data-show"))) { mapEl.scrollIntoView({ behavior: "smooth", block: "center" }); view?.focusOn(t.x, t.z, 70); }
    else if ((t = find("data-metoo"))) meToo(t);
    else if ((t = find("data-fix"))) setFixed(t);
    else if ((t = find("data-del"))) remove(t);
  });

  await load();
  return { reload: load, destroy: () => view?.destroy(), view };
}
