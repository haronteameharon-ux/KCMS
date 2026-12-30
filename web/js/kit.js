// Small building blocks shared by the newest club pages:
// forms in a dialog (with one optional photo), points tables, dates.
import { sb, $, esc, icon, toast, busy, showError, openDialog, emptyHTML, randomId } from "./core.js";
import { preparePhoto, upload, remove, publicUrl, formatBytes } from "./media.js";
import { PHOTOS, photoHTML } from "./photos.js";
import { isSample } from "./sample.js";

export const nl = (t) => esc(t).replace(/\n/g, "<br>");
export const isStudent = (p) => p.kind === "student";
export const plural = (n, one, many = `${one}s`) => `${n} ${Number(n) === 1 ? one : many}`;
export const isOpen = (iso) => new Date(iso) > Date.now();

// Messages written in the database ("raise exception") are meant for people.
export function dbMessage(error, fallback = "Could not save. Please try again.") {
  if (error?.code === "P0001" || error?.code === "SAMPLE") return error.message;
  const m = error?.message ?? "";
  if (/Storage full|Weekly photo limit/i.test(m)) return m;
  if (/fetch|network|load failed/i.test(m)) return "No connection. Check your internet and try again.";
  if (/row-level|permission denied/i.test(m)) return "You can't do that with this account.";
  if (error?.code === "23505") return "That already exists.";
  if (error?.code === "23514") return "Something is too short or too long. Please check it.";
  console.error(error);
  return error instanceof Error && !error.code && m ? m : fallback;
}
export const fail = (error, fallback) => { toast(dbMessage(error, fallback), "error"); };

export const localInput = (d) => new Date(d - new Date(d).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
export const inDays = (n, hour = 18) => { const d = new Date(Date.now() + n * 864e5); d.setHours(hour, 0, 0, 0); return d; };
export const whenLong = (iso) => new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
export const dayLabel = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
export const shortDay = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" });
export const todayISO = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Addis_Ababa", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
export const addDays = (iso, n) => new Date(new Date(`${iso}T00:00:00Z`).getTime() + n * 864e5).toISOString().slice(0, 10);

export const mondayOfDay = (d) => addDays(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7));

export function timeLeft(iso) {
  const ms = new Date(iso) - Date.now();
  if (ms <= 0) return "Closed";
  const h = Math.floor(ms / 36e5), d = Math.floor(h / 24);
  if (d >= 2) return `${d} days left`;
  if (h >= 24) return `1 day ${h - 24} h left`;
  return h >= 1 ? `${h} h left` : `${Math.max(1, Math.floor(ms / 6e4))} min left`;
}
export const timeChip = (iso) => `<span class="chip ${!isOpen(iso) ? "off" : new Date(iso) - Date.now() < 864e5 ? "pending" : "ok"}">${icon("clock", 13)} ${timeLeft(iso)}</span>`;

// Page heading used by every tab.
export const headHTML = (title, text, action = "") => `
  <div class="health-head"><div><h2>${title}</h2><p class="muted">${text}</p></div>${action}</div>`;
export const pillsHTML = (attr, list, active, label = "Show") => `
  <div class="tabs-pill k-pills" role="tablist" aria-label="${label}">${list.map(([k, text]) =>
    `<button type="button" role="tab" aria-selected="${k === active}" data-${attr}="${esc(k)}" class="${k === active ? "active" : ""}">${esc(text)}</button>`).join("")}</div>`;
export const panelEmpty = (text, art = "") => `<div class="panel">${emptyHTML(text, art)}</div>`;
export const nameOf = (r) => (r.author ? `${esc(r.author)}${r.grade ? ` <span class="muted">· ${esc(r.grade)}</span>` : ""}` : "Name hidden");

// Points table (challenges, exploration, guessing game).
export function pointsHTML(rows, { title = "Top solvers", note = "", empty = "No points yet. Be the first.", verb = "solved" } = {}) {
  return `<section class="panel leaderboard">
    <div class="panel-head" style="margin-bottom:.6rem"><h2>${title}</h2>${note ? `<span class="chip">${esc(note)}</span>` : ""}</div>
    ${rows.length ? `<ol class="ranks">${rows.map((r, i) => `
      <li class="${i < 3 ? `top top-${i + 1}` : ""} ${r.mine ? "me" : ""}">
        <span class="rank">${i + 1}</span>
        <span class="who-col"><strong>${esc(r.full_name)}${r.mine ? " (you)" : ""}</strong><span>${r.grade ? `Grade ${esc(r.grade)} · ` : ""}${r.solved} ${verb}</span></span>
        <span class="score"><b>${r.points}</b> pts</span>
      </li>`).join("")}</ol>` : emptyHTML(empty)}
  </section>`;
}

// Choose one of our photos (a grid of small pictures).
export const pickHTML = (name, options, value) => `<div class="ph-pick">${options.map((k) => `
  <label title="${esc(PHOTOS[k]?.alt ?? "No photo")}"><input type="radio" name="${name}" value="${k ? `photo:${k}` : ""}" ${(k ? `photo:${k}` : "") === (value ?? "") ? "checked" : ""}>
    <span>${k ? photoHTML(`photo:${k}`, { sizes: "110px", max: 360 }) : "None"}</span></label>`).join("")}</div>`;

// ------------------------------------------------------------------
// A form in a dialog.
// fields: [{ name, label, type, value, options, max, min, required, hint, placeholder, rows }]
//   type: text | textarea | number | select | datetime | date | check | photo | pick | html
// onSubmit(values, form) saves; throw an Error (or a database error) to show it.
// ------------------------------------------------------------------
export function formDialog({ title, intro = "", fields, submitLabel = "Save", onSubmit, onReady, profile = null, club = null, photoPrefix = "post" }) {
  const id = (f) => `fd-${f.name}`;
  const control = (f) => {
    const v = f.value ?? "";
    const common = `id="${id(f)}" name="${f.name}" ${f.max && f.type !== "number" ? `maxlength="${f.max}"` : ""} ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ""} ${f.required ? "required" : ""}`;
    switch (f.type) {
      case "textarea": return `<textarea ${common} style="min-height:${(f.rows ?? 4) * 26}px">${esc(v)}</textarea>`;
      case "select": return `<select ${common}>${f.options.map(([k, t]) => `<option value="${esc(k)}" ${String(k) === String(v) ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
      case "number": return `<input ${common} type="number" inputmode="numeric" min="${f.min ?? 0}" max="${f.max ?? 100000}" value="${esc(v)}">`;
      case "datetime": return `<input ${common} type="datetime-local" value="${v ? esc(localInput(new Date(v))) : ""}">`;
      case "date": return `<input ${common} type="date" value="${esc(v)}" ${f.min ? `min="${f.min}"` : ""} ${f.maxDate ? `max="${f.maxDate}"` : ""}>`;
      default: return `<input ${common} type="${f.type === "url" ? "url" : "text"}" value="${esc(v)}" ${f.suggest ? `list="${id(f)}-list" autocomplete="off"` : ""}>${f.suggest ? `<datalist id="${id(f)}-list">${f.suggest.map((o) => `<option value="${esc(o)}">`).join("")}</datalist>` : ""}`;
    }
  };
  const row = (f) => {
    if (f.type === "html") return f.html;
    if (f.type === "check") return `<label class="feature-toggle k-check"><input type="checkbox" name="${f.name}" ${f.value ? "checked" : ""}><span><b>${f.label}</b>${f.hint ? `<small>${f.hint}</small>` : ""}</span></label>`;
    if (f.type === "pick") return `<div class="field"><label>${f.label}</label>${pickHTML(f.name, f.options, f.value)}${f.hint ? `<p class="hint">${f.hint}</p>` : ""}</div>`;
    if (f.type === "photo") return `<div class="field k-photo">
      <label for="${id(f)}">${f.label}</label>
      <div class="cover-pick"><div class="preview" data-preview>${f.value ? `<img src="${esc(publicUrl(f.value))}" alt="">` : ""}</div>
        <label class="drop" style="padding:.8rem"><input type="file" accept="image/*" id="${id(f)}" data-file><span><b>${f.value ? "Change photo" : "Choose a photo"}</b><small>${f.hint ?? "Shrunk on your phone before sending."}</small></span></label></div>
      <p class="hint" data-photo-status></p></div>`;
    return `<div class="field ${f.half ? "half" : ""}"><label for="${id(f)}">${f.label}${f.required || f.type === "select" ? "" : f.type === "number" ? "" : " <span class=\"muted\">(optional)</span>"}</label>${control(f)}${f.hint ? `<p class="hint">${f.hint}</p>` : ""}</div>`;
  };
  const form = openDialog({ title, submitLabel, body: `${intro ? `<p class="muted small" style="margin-top:0">${intro}</p>` : ""}<div class="k-fields">${fields.map(row).join("")}</div>` });
  const photoField = fields.find((f) => f.type === "photo");
  let prepared = null;
  if (photoField) {
    $("[data-file]", form).addEventListener("change", async (e) => {
      const file = e.target.files[0]; e.target.value = "";
      if (!file) return;
      const st = $("[data-photo-status]", form);
      st.textContent = "Preparing photo…";
      try {
        prepared = await preparePhoto(file);
        $("[data-preview]", form).innerHTML = `<img src="${URL.createObjectURL(prepared.thumb.blob)}" alt="">`;
        st.textContent = `Ready (${formatBytes(prepared.full.blob.size + prepared.thumb.blob.size)})`;
        form.showError("");
      } catch (err) { st.textContent = ""; form.showError(err.message); }
    });
  }
  form.addEventListener("input", () => form.showError(""));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const values = {};
    for (const f of fields) {
      if (f.type === "html" || f.type === "photo") continue;
      const el = form.elements[f.name];
      if (f.type === "pick") { values[f.name] = el?.value ?? ""; continue; }
      let v = f.type === "check" ? el.checked : el.value.trim();
      if (f.type === "number") {
        v = v === "" ? null : Math.round(Number(v));
        if (v === null || Number.isNaN(v) || v < (f.min ?? 0) || v > (f.max ?? 100000)) { el.focus(); return form.showError(`${f.label}: choose a number from ${f.min ?? 0} to ${f.max ?? 100000}.`); }
      } else if (f.required && f.type !== "check") {
        if (!v) { el.focus(); return form.showError(`${f.label}: please fill this in.`); }
        if (f.minLength && v.length < f.minLength) { el.focus(); return form.showError(`${f.label}: write at least ${f.minLength} letters.`); }
      }
      if (f.type === "datetime") v = v ? new Date(v).toISOString() : null;
      if (f.type === "date") v = v || null;
      values[f.name] = v;
    }
    if (photoField?.required && !prepared && !photoField.value) return form.showError(`${photoField.label}: please add one.`);
    await busy(e.submitter, async () => {
      let up = null;
      try {
        if (prepared) {
          up = await uploadPair(prepared, club, profile, photoPrefix);
          Object.assign(values, { photo_path: up.full, photo_thumb_path: up.thumb, photo_width: prepared.full.width, photo_height: prepared.full.height, bytes: up.bytes });
        }
        await onSubmit(values, form);
        form.close();
      } catch (err) {
        if (up) await remove([up.full, up.thumb]).catch(() => {});
        form.showError(dbMessage(err));
      }
    });
  });
  onReady?.(form);
  return form;
}

// Students upload into their own folder of the club; admins into the club's.
export async function uploadPair(p, club, profile, prefix) {
  const folder = `club/${club.id}/${isStudent(profile) ? `u-${profile.id}` : "admin"}/${prefix}-${randomId()}`;
  const ext = p.full.type === "image/webp" ? "webp" : "jpg";
  let full = null;
  try {
    full = await upload(`${folder}/full.${ext}`, p.full.blob);
    const thumb = await upload(`${folder}/thumb.${ext}`, p.thumb.blob);
    return { full, thumb, bytes: p.full.blob.size + p.thumb.blob.size };
  } catch (err) {
    if (full) await remove([full]).catch(() => {});
    if (/row-level|unauthorized|403/i.test(`${err?.message} ${err?.statusCode}`)) throw new Error("You've sent a lot of photos today. Try again tomorrow.");
    throw new Error("The photo could not be sent. Check your internet and try again.");
  }
}

// Throw database errors so forms and buttons can show them.
export async function must(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}
// Run something from a button: disabled while it runs, errors as a toast.
export async function act(btn, fn, done = "") {
  await busy(btn, async () => {
    try { await fn(); if (done) toast(done); } catch (err) { fail(err); }
  });
}
export async function report(kind, itemId, btn) {
  if (!confirm("Report this to the club admin? They won't see who reported it.")) return;
  await act(btn, () => must(sb.rpc("report_content", { p_kind: kind, p_item: itemId })), "Reported. Thank you, the admin will look at it.");
}
// Ideas and ethical experiences of the Civics club show at once (post_is_live in the database).
export const showsAtOnce = (club, kind) => kind === "ethics" || (kind === "idea" && (club.features ?? []).includes("ethics"));
// Funny mistakes and guessing games wait 5 minutes for the admin, then the database makes them public by itself.
export const isTimed = (kind) => kind === "mistake";
export const publicAt = (sent) => new Date(new Date(sent).getTime() + 5 * 60000);
export const clock = (d) => d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
export const release = async () => { if (!isSample) await sb.rpc("release_due"); };
// Reload a list when the next waiting thing becomes public, if nobody is busy in it.
export function reloadAt(el, times, reload) {
  clearTimeout(el.dueTimer);
  const next = Math.min(...times.map((t) => publicAt(t) - Date.now()).filter((ms) => ms > 0));
  if (Number.isFinite(next)) el.dueTimer = setTimeout(() => { if (el.isConnected && !document.querySelector("dialog[open]") && !el.contains(document.activeElement?.closest("input, textarea"))) reload(); }, next + 1500);
}
export function photoDialog(path, alt = "") {
  const dlg = document.createElement("dialog");
  dlg.className = "dialog photo-dialog";
  dlg.innerHTML = `<form method="dialog"><img src="${esc(publicUrl(path))}" alt="${esc(alt)}"><button class="btn small">Close</button></form>`;
  document.body.appendChild(dlg);
  dlg.addEventListener("close", () => dlg.remove());
  dlg.showModal();
}
export { showError };
