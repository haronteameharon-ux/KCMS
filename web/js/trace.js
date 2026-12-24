// Trace it: anyone can report a problem on campus. Find the place on the 3D
// map, describe it, choose what is wrong (trash, no recycle bin, no soap…).
// Reports clear themselves after 7 days. Only the Health admin sees who sent
// one. Used by the club tab, the Trace it page and the Health admin.
import { sb, $, esc, icon, toast, busy, showError, openDialog, emptyHTML, timeAgo } from "./core.js";

export const TAGS = [
  { key: "trash", emoji: "🗑️", label: "Trash here" },
  { key: "bin", emoji: "♻️", label: "No recycle bin" },
  { key: "soap", emoji: "🧼", label: "No soap" },
  { key: "water", emoji: "🚰", label: "No water / broken tap" },
  { key: "toilet", emoji: "🚽", label: "Dirty toilet" },
  { key: "leak", emoji: "💧", label: "Leak or standing water" },
  { key: "light", emoji: "💡", label: "Broken light" },
  { key: "furniture", emoji: "🪑", label: "Broken desk or chair" },
  { key: "insects", emoji: "🦟", label: "Insects" },
  { key: "unsafe", emoji: "⚠️", label: "Unsafe spot" },
  { key: "other", emoji: "✏️", label: "Something else" },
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

export async function mountTrace(el, { club, profile, isAdmin = false, mapHeight = "min(66vh, 600px)" }) {
  const canAdd = !isAdmin && ["student", "club_admin"].includes(profile.kind);
  el.innerHTML = `
    <div class="trace">
      <div class="trace-top">
        <h2>Trace it</h2>
        <p class="muted">${isAdmin ? "What students reported, and where. Tap a pin or a report. Mark it Fixed when it's done, and the student is told."
          : canAdd ? "Trash, no recycle bin, no soap? Show us where and the Health & Campus Club gets it."
          : "What students reported on campus. Only the Health & Campus Club sees who sent a report."}</p>
        ${canAdd ? `<ol class="trace-steps"><li>Tap the place</li><li>Describe it</li><li>Choose the problem</li></ol>` : ""}
      </div>
      <div class="trace-map" style="height:${mapHeight}"><div class="loading-map">Loading the 3D map…</div></div>
      <div class="trace-head"><h3>Reported now <span class="muted" data-count></span></h3></div>
      <div class="trace-filter" role="group" aria-label="Show only one kind of problem"></div>
      <div class="trace-list" aria-live="polite"></div>
    </div>`;
  const mapEl = $(".trace-map", el), listEl = $(".trace-list", el), filterEl = $(".trace-filter", el);

  let view = null, traces = [], only = "", draft = { description: "", tag: "" };
  try {
    const { mountCampus } = await import("./campus-view.js");
    view = mountCampus(mapEl, { onSpot: canAdd ? reportDialog : null, onMarker: (all) => (all.length > 1 ? chooseDialog(all.map((m) => m.trace)) : details(all[0].trace)) });
  } catch (err) {
    mapEl.innerHTML = `<div class="loading-map">The 3D map could not load. Check your internet connection.</div>`;
    console.error(err);
  }

  async function load() {
    const { data, error } = await sb.rpc("list_traces", { cid: club.id });
    if (error) { listEl.innerHTML = emptyHTML("Could not load the reports."); return; }
    traces = data ?? [];
    draw();
  }
  function draw() {
    const open = traces.filter((t) => t.status === "open"), kinds = TAGS.map((t) => [t, open.filter((o) => o.tag === t.key).length]).filter(([, n]) => n);
    if (!kinds.some(([t]) => t.key === only)) only = "";
    $("[data-count]", el).textContent = open.length ? `(${open.length})` : "";
    filterEl.innerHTML = kinds.length > 1 ? `<button type="button" class="chip-btn ${only ? "" : "on"}" data-only="" aria-pressed="${!only}">All</button>${kinds.map(([t, n]) => `<button type="button" class="chip-btn ${only === t.key ? "on" : ""}" data-only="${t.key}" aria-pressed="${only === t.key}">${t.emoji} ${esc(t.label)} ${n}</button>`).join("")}` : "";
    const list = only ? traces.filter((t) => t.tag === only) : traces;
    listEl.innerHTML = list.length ? list.map(cardHTML).join("") : emptyHTML("Nothing reported right now. The campus looks clean!");
    view?.setMarkers(list.map((t) => ({
      x: t.x, z: t.z, emoji: tagInfo(t.tag).emoji, title: `${tagInfo(t.tag).label}: ${t.description}`,
      color: t.status === "fixed" ? "#1f9d55" : t.mine ? "#5a3022" : "#b3142a", count: t.me_too + 1, trace: t,
    })));
  }

  const others = (t) => (t.me_too ? ` · ${t.me_too} ${t.me_too === 1 ? "other student" : "others"} too` : "");
  function cardHTML(t) {
    const tag = tagInfo(t.tag);
    return `
      <article class="trace-card ${t.status}" data-id="${t.id}">
        <span class="trace-emoji" aria-hidden="true">${tag.emoji}</span>
        <div class="trace-main">
          <div class="trace-title"><b>${esc(tag.label)}</b>${t.status === "fixed" ? `<span class="chip ok">${icon("check", 13)} Fixed</span>` : ""}${t.mine ? `<span class="chip">Yours</span>` : ""}</div>
          ${t.near ? `<p class="trace-place">${icon("pin", 14)} ${esc(t.near)}</p>` : ""}
          <p>${esc(t.description)}</p>
          <small>${timeAgo(t.created_at)} · ${timeLeftText(t.expires_at)}${others(t)}${isAdmin && t.reporter ? ` · by ${esc(t.reporter)}${t.reporter_grade ? ` (${esc(t.reporter_grade)})` : ""}` : ""}</small>
        </div>
        <div class="trace-actions">
          <button class="btn small" type="button" data-show="${t.id}">${icon("pin", 15)} Show</button>
          ${!t.mine && t.status === "open" && canAdd ? meTooBtn(t) : ""}
          ${isAdmin ? `<button class="btn small" type="button" data-fix="${t.id}">${t.status === "fixed" ? "Reopen" : `${icon("check", 15)} Fixed`}</button>` : ""}
          ${t.mine || isAdmin ? `<button class="icon-btn danger" type="button" data-del="${t.id}" aria-label="Delete report" title="Delete">${icon("trash", 17)}</button>` : ""}
        </div>
      </article>`;
  }
  const meTooBtn = (t) => `<button class="btn small ${t.i_me_too ? "primary" : ""}" type="button" data-metoo="${t.id}" aria-pressed="${t.i_me_too}">Me too</button>`;

  // ---- what you can do with a report -------------------------------------
  const busyIds = new Set();   // ignore double taps while a Me too is saving
  async function meToo(t) {
    if (busyIds.has(t.id)) return false;
    busyIds.add(t.id);
    const { error } = await (t.i_me_too
      ? sb.from("trace_metoo").delete().eq("trace_id", t.id).eq("user_id", profile.id)
      : sb.from("trace_metoo").insert({ trace_id: t.id, user_id: profile.id }));
    busyIds.delete(t.id);
    if (error) { showError(error); return false; }
    await load();
    return true;
  }
  async function setFixed(t) {
    const { error } = await sb.from("traces").update({ status: t.status === "fixed" ? "open" : "fixed" }).eq("id", t.id);
    if (error) return showError(error);
    toast(t.status === "fixed" ? "Open again" : "Marked fixed. The student who sent it was told.");
    await load();
  }
  async function remove(t) {
    if (!confirm("Delete this report?")) return;
    const { error } = await sb.from("traces").delete().eq("id", t.id);
    if (error) return showError(error);
    toast("Report deleted");
    await load();
  }
  function details(t) {
    const tag = tagInfo(t.tag);
    view?.focusOn(t.x, t.z);
    const form = openDialog({
      title: `${tag.emoji} ${tag.label}`,
      submitLabel: "Close",
      body: `${t.near ? `<p class="trace-place" style="margin-top:0">${icon("pin", 15)} ${esc(t.near)}</p>` : ""}<p style="margin-top:0">${esc(t.description)}</p>
        <p class="muted small">Sent ${timeAgo(t.created_at)} · ${timeLeftText(t.expires_at)}${others(t)}</p>
        ${isAdmin && t.reporter ? `<p class="small">Sent by <b>${esc(t.reporter)}</b>${t.reporter_grade ? `, grade ${esc(t.reporter_grade)}` : ""}</p>` : ""}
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
  // Several reports on one spot: choose which one to read.
  function chooseDialog(list) {
    const form = openDialog({ title: `${list.length} reports here`, submitLabel: "Close", body: `<div class="trace-here">${list.map((t) => `<button type="button" data-open="${t.id}"><span aria-hidden="true">${tagInfo(t.tag).emoji}</span><span><b>${esc(tagInfo(t.tag).label)}</b>${esc(t.description)}</span></button>`).join("")}</div>` });
    form.querySelector(".btn.ghost")?.remove();
    form.addEventListener("submit", (e) => { e.preventDefault(); form.close(); });
    form.addEventListener("click", (e) => { const id = e.target.closest("[data-open]")?.dataset.open; if (!id) return; form.close(); details(list.find((t) => String(t.id) === id)); });
  }

  // ---- a new report: the place is chosen, now describe it and say what's wrong
  function reportDialog(spot) {
    const here = traces.filter((t) => t.status === "open" && Math.hypot(t.x - spot.x, t.z - spot.z) < 16).slice(0, 3);
    const form = openDialog({
      title: "Report a problem",
      submitLabel: "Send",
      cls: "trace-dialog",
      body: `
        <div class="trace-where">${icon("pin", 20)}<b>${esc(spot.label)}</b><button type="button" class="btn-text" data-move>Move the pin</button></div>
        ${here.length ? `<div class="trace-here"><p>Already reported here. Is it the same? Press Me too.</p>${here.map((t) => `<div><span aria-hidden="true">${tagInfo(t.tag).emoji}</span><span><b>${esc(tagInfo(t.tag).label)}</b>${esc(t.description)}</span>${t.mine ? `<span class="chip">Yours</span>` : meTooBtn(t)}</div>`).join("")}</div>` : ""}
        <div class="field"><label for="tr-desc">Describe the place</label>
          <textarea id="tr-desc" name="description" maxlength="300" placeholder="Second floor, boys' toilet, the left sink" required>${esc(draft.description)}</textarea>
          <p class="hint">The map doesn't show every room, so say exactly where.</p></div>
        <fieldset class="tag-pick"><legend>What is the problem?</legend>
          ${TAGS.map((t) => `<label><input type="radio" name="tag" value="${t.key}" ${draft.tag === t.key ? "checked" : ""}><span aria-hidden="true">${t.emoji}</span><b>${esc(t.label)}</b></label>`).join("")}
        </fieldset>
        <p class="hint">Only the Health & Campus admin sees your name.</p>`,
    });
    $(".form-actions", form).prepend($(".form-error", form));      // the message stays in view beside Send
    form.addEventListener("input", () => { draft = { description: form.description.value, tag: form.tag.value }; form.showError(""); });
    form.addEventListener("click", async (e) => {
      if (e.target.closest("[data-move]")) return form.close();
      const id = e.target.closest("[data-metoo]")?.dataset.metoo; if (!id) return;
      const t = here.find((x) => String(x.id) === id), add = !t.i_me_too;
      if (await meToo(t)) { form.close(); view?.clearSpot(); toast(add ? "Added. The Health club sees that more students have this problem." : "Taken back"); }
    });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const description = form.description.value.trim(), tag = form.tag.value;
      if (description.length < 3) { form.showError("Describe the place in a few words so people can find it."); return form.description.focus(); }
      if (!tag) { form.showError("Choose what the problem is."); return $(".tag-pick", form).scrollIntoView({ block: "center", behavior: "smooth" }); }
      await busy(e.submitter, async () => {
        const row = { club_id: club.id, author_id: profile.id, tag, description, near: spot.place?.name ?? "", x: spot.x, z: spot.z };
        let { error } = await sb.from("traces").insert(row);
        // A database from before "No recycle bin" existed: send it as "Something else".
        if (error?.code === "23514" && tag === "bin") ({ error } = await sb.from("traces").insert({ ...row, tag: "other", description: `No recycle bin. ${description}`.slice(0, 300) }));
        if (error) return form.showError(/Daily limit/.test(error.message) ? "You can send 5 reports a day. Try again tomorrow." : "Could not send it. Please try again.");
        draft = { description: "", tag: "" };
        form.close(); view?.clearSpot();
        toast("Sent. The Health & Campus Club can see it now.");
        only = ""; await load();
      });
    });
  }

  filterEl.addEventListener("click", (e) => { const b = e.target.closest("[data-only]"); if (b) { only = b.dataset.only; draw(); } });
  listEl.addEventListener("click", (e) => {
    const find = (attr) => traces.find((t) => String(t.id) === e.target.closest(`[${attr}]`)?.getAttribute(attr));
    let t;
    if ((t = find("data-show"))) { mapEl.scrollIntoView({ behavior: "smooth", block: "center" }); view?.focusOn(t.x, t.z); }
    else if ((t = find("data-metoo"))) meToo(t);
    else if ((t = find("data-fix"))) setFixed(t);
    else if ((t = find("data-del"))) remove(t);
  });

  await load();
  return { reload: load, destroy: () => view?.destroy(), view };
}
