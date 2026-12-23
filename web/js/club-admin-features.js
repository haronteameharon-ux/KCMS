// Club admin: Showcase posting and Contests.
// Shown only for features the school admin switched on for this club.
import {
  sb, $, $$, esc, icon, toast, busy, showError, emptyHTML, openDialog, hasFeature, randomId,
} from "./core.js";
import {
  preparePhoto, upload, remove, publicUrl, formatBytes, MAX_PHOTOS_PER_POST,
} from "./media.js";
import {
  TEXT_BACKGROUNDS, TEXT_FONTS, textCardHTML, cleanStyle, mediaHTML, miniCardHTML,
  videoCardHTML, contestHTML, openViewer,
} from "./showcase.js";

const POST_SELECT = "*, media:showcase_media(id, position, full_path, thumb_path, width, height, bytes)";
const CATEGORY_SUGGESTIONS = ["Drawing", "Painting", "Photo", "Poem", "Story", "Essay", "Idea", "Craft", "Video", "News"];
const CONTEST_SUGGESTIONS = ["Artwork of the Month", "Literature of the Week", "Artistic Idea of the Month", "Photo of the Week"];
const TELEGRAM_RE = /^https:\/\/(t\.me|telegram\.me)\/[A-Za-z0-9_+/-]+/;

let club, profile, mount;
let posts = [];
let likeCounts = new Map();
let storage = { bytes: 0, limit_mb: 0 };
let contests = [];

export async function initClubFeatures(theClub, theProfile, mountEl) {
  club = theClub; profile = theProfile; mount = mountEl;
  const parts = [];
  if (hasFeature(club, "showcase")) parts.push(`
    <section class="panel" id="showcase-admin">
      <div class="panel-head">
        <h2>Showcase</h2>
        <div class="tools"><button class="btn small primary" id="new-post">${icon("plus", 15)} New post</button></div>
      </div>
      <div id="storage-meter"></div>
      <div id="admin-posts"><p class="loading">Loading…</p></div>
    </section>`);
  if (hasFeature(club, "contests")) parts.push(`
    <section class="panel" id="contests-admin">
      <div class="panel-head">
        <h2>Contests</h2>
        <div class="tools"><button class="btn small primary" id="new-contest">${icon("trophy", 15)} New contest</button></div>
      </div>
      <p class="muted small">Pick entries from the showcase and set an end time. Winners go to the club's Collection forever; the contest itself is removed 1 day after voting ends.</p>
      <div id="admin-contests" class="stack"></div>
    </section>`);
  if (!parts.length) return;
  mount.innerHTML = parts.join("");

  $("#new-post")?.addEventListener("click", newPostDialog);
  $("#new-contest")?.addEventListener("click", newContestDialog);
  mount.addEventListener("click", onClick);

  if (hasFeature(club, "contests")) await sb.rpc("finalize_contests");
  await loadAll();
}

async function loadAll() {
  const [pRes, lRes, sRes, cRes] = await Promise.all([
    sb.from("showcase_posts").select(POST_SELECT).eq("club_id", club.id).order("created_at", { ascending: false }),
    sb.rpc("post_like_counts", { cid: club.id }),
    sb.rpc("club_storage_usage"),
    hasFeature(club, "contests")
      ? sb.from("contests").select("*, entries:contest_entries(post_id)").eq("club_id", club.id).order("ends_at")
      : Promise.resolve({ data: [] }),
  ]);
  if (pRes.error) showError(pRes.error, "Could not load the showcase.");
  posts = (pRes.data ?? []).map((p) => ({ ...p, media: (p.media ?? []).sort((a, b) => a.position - b.position) }));
  likeCounts = new Map((lRes.data ?? []).map((r) => [r.post_id, Number(r.likes)]));
  const mine = (sRes.data ?? []).find((r) => r.club_id === club.id);
  storage = { bytes: Number(mine?.bytes ?? 0), limit_mb: Number(mine?.limit_mb ?? 0) };
  contests = cRes.data ?? [];
  drawPosts();
  await drawContests();
}

// ------------------------------------------------------------------
// Showcase list
// ------------------------------------------------------------------
function drawPosts() {
  if (!$("#admin-posts")) return;
  const limit = storage.limit_mb * 1024 * 1024;
  const pct = limit ? Math.min(100, Math.round((storage.bytes / limit) * 100)) : 0;
  $("#storage-meter").innerHTML = `
    <div class="meter ${pct >= 90 ? "full" : pct >= 70 ? "warn" : ""}">
      <div class="meter-label"><span>Photo storage</span><b>${formatBytes(storage.bytes)} of ${storage.limit_mb} MB</b></div>
      <div class="bar"><i style="width:${pct}%"></i></div>
    </div>`;
  $("#admin-posts").innerHTML = posts.length
    ? `<div class="admin-post-grid">${posts.map((p) => `
        <article class="admin-post" data-post="${p.id}">
          <button class="post-media" data-open="${p.id}" aria-label="Open ${esc(p.title)}">${mediaHTML(p)}</button>
          <div class="admin-post-info">
            <div class="post-text"><h3>${esc(p.title)}</h3>
              <span>${esc([p.artist, p.category].filter(Boolean).join(" · ") || kindLabel(p.kind))}</span></div>
            <div class="admin-post-row">
              <span class="chip">${icon("heart", 12)} ${likeCounts.get(p.id) ?? 0}</span>
              ${p.kind === "photo" ? `<span class="chip">${formatBytes(p.media.reduce((a, m) => a + Number(m.bytes || 0), 0))}</span>` : `<span class="chip">0 KB</span>`}
              <button class="icon-btn danger" data-delete-post="${p.id}" title="Delete post" aria-label="Delete post">${icon("trash", 16)}</button>
            </div>
          </div>
        </article>`).join("")}</div>`
    : emptyHTML("Nothing posted yet. Press “New post” to add artwork, writing or a video link.");
}

const kindLabel = (k) => ({ photo: "Photos", text: "Writing", video: "Video" }[k]);

// ------------------------------------------------------------------
// New post
// ------------------------------------------------------------------
function newPostDialog() {
  let kind = "photo";
  let prepared = [];          // processed photos
  let processing = false;
  let style = cleanStyle({ bg: "ocean", font: "serif", align: "center" });

  const form = openDialog({
    title: "New showcase post",
    submitLabel: "Post",
    body: `
      <div class="tabs-pill kind-pick" role="tablist">
        <button type="button" data-kind="photo" class="active">${icon("image", 15)} Photos</button>
        <button type="button" data-kind="text">${icon("pen", 15)} Writing</button>
        <button type="button" data-kind="video">${icon("play", 15)} Video link</button>
      </div>

      <div class="field"><label for="p-title">Title</label><input id="p-title" name="title" maxlength="120" placeholder="e.g. Sunset over Mekelle" required></div>
      <div class="row two" style="margin-top:.85rem">
        <div class="field"><label for="p-artist">Made by</label><input id="p-artist" name="artist" maxlength="80" placeholder="Student's name"></div>
        <div class="field"><label for="p-cat">Category</label><input id="p-cat" name="category" maxlength="40" list="cat-list" placeholder="e.g. Drawing">
          <datalist id="cat-list">${CATEGORY_SUGGESTIONS.map((c) => `<option value="${c}">`).join("")}</datalist></div>
      </div>

      <div class="kind-section" data-section="photo">
        <div class="field">
          <label>Photos (up to ${MAX_PHOTOS_PER_POST})</label>
          <label class="drop">
            <input type="file" name="photos" accept="image/*" multiple>
            <span>${icon("upload", 22)}<b>Choose photos</b><small>They're shrunk automatically to save space</small></span>
          </label>
          <div class="photo-previews" id="previews"></div>
          <p class="hint" id="photo-status"></p>
        </div>
      </div>

      <div class="kind-section hidden" data-section="text">
        <div class="field"><label for="p-body">The writing</label>
          <textarea id="p-body" name="body" maxlength="5000" placeholder="Paste the poem, story or idea here"></textarea>
          <p class="hint"><span id="body-count">0</span> / 5000 · stored as text, uses no photo storage</p></div>
        <div class="field"><label>Background</label>
          <div class="swatches" id="bg-pick">${Object.entries(TEXT_BACKGROUNDS).map(([k, b]) =>
            `<label title="${b.label}"><input type="radio" name="bg" value="${k}" ${k === style.bg ? "checked" : ""}><span style="--c:${b.css}"></span></label>`).join("")}</div></div>
        <div class="row two" style="margin-top:.85rem">
          <div class="field"><label>Letters</label>
            <div class="tabs-pill" id="font-pick">${Object.entries(TEXT_FONTS).map(([k, f]) =>
              `<button type="button" data-font="${k}" class="${k === style.font ? "active" : ""}">${f.label}</button>`).join("")}</div></div>
          <div class="field"><label>Line up</label>
            <div class="tabs-pill" id="align-pick">
              <button type="button" data-align="center" class="active">Centre</button>
              <button type="button" data-align="left">Left</button></div></div>
        </div>
        <div class="field"><label>Preview</label><div id="text-preview" class="text-preview"></div></div>
      </div>

      <div class="kind-section hidden" data-section="video">
        <div class="field"><label for="p-video">Telegram link</label>
          <input id="p-video" name="video_url" inputmode="url" placeholder="https://t.me/channel/123">
          <p class="hint">In Telegram, open the video → Share → Copy link, then paste it here.</p></div>
        <div class="video-preview">${videoCardHTML()}</div>
      </div>

      <div class="field"><label for="p-caption">Description (optional)</label>
        <textarea id="p-caption" name="caption" maxlength="1000" style="min-height:70px" placeholder="A sentence about the work"></textarea></div>
      <div id="upload-progress" class="hint"></div>`,
  });

  const showKind = (k) => {
    kind = k;
    $$("[data-kind]", form).forEach((b) => b.classList.toggle("active", b.dataset.kind === k));
    $$("[data-section]", form).forEach((s) => s.classList.toggle("hidden", s.dataset.section !== k));
    form.showError("");
  };
  $(".kind-pick", form).addEventListener("click", (e) => { const b = e.target.closest("[data-kind]"); if (b) showKind(b.dataset.kind); });

  // ---- writing preview ----
  const drawPreview = () => {
    const text = form.body.value.trim() || "Your writing will look like this.";
    $("#text-preview", form).innerHTML = textCardHTML(text, style);
    $("#body-count", form).textContent = form.body.value.length;
  };
  form.body.addEventListener("input", drawPreview);
  $("#bg-pick", form).addEventListener("change", (e) => { style.bg = e.target.value; drawPreview(); });
  $("#font-pick", form).addEventListener("click", (e) => {
    const b = e.target.closest("[data-font]"); if (!b) return;
    style.font = b.dataset.font;
    $$("#font-pick button", form).forEach((x) => x.classList.toggle("active", x === b));
    drawPreview();
  });
  $("#align-pick", form).addEventListener("click", (e) => {
    const b = e.target.closest("[data-align]"); if (!b) return;
    style.align = b.dataset.align;
    $$("#align-pick button", form).forEach((x) => x.classList.toggle("active", x === b));
    drawPreview();
  });
  drawPreview();

  // ---- photos: shrink as soon as they're chosen ----
  const drawPreviews = () => {
    $("#previews", form).innerHTML = prepared.map((p, i) => `
      <div class="preview">
        <img src="${p.previewUrl}" alt="">
        <button type="button" class="preview-x" data-remove="${i}" aria-label="Remove photo">${icon("x", 14)}</button>
        <span>${formatBytes(p.full.blob.size + p.thumb.blob.size)}</span>
      </div>`).join("");
    const before = prepared.reduce((a, p) => a + p.originalBytes, 0);
    const after = prepared.reduce((a, p) => a + p.full.blob.size + p.thumb.blob.size, 0);
    $("#photo-status", form).textContent = prepared.length
      ? `${prepared.length} photo${prepared.length > 1 ? "s" : ""} · ${formatBytes(before)} shrunk to ${formatBytes(after)}`
      : "";
  };
  form.photos.addEventListener("change", async () => {
    const files = [...form.photos.files];
    form.photos.value = "";
    const room = MAX_PHOTOS_PER_POST - prepared.length;
    if (files.length > room) toast(`Only ${MAX_PHOTOS_PER_POST} photos per post.`, "error");
    processing = true;
    for (const [i, file] of files.slice(0, room).entries()) {
      $("#photo-status", form).textContent = `Preparing photo ${i + 1} of ${Math.min(files.length, room)}…`;
      try {
        const p = await preparePhoto(file);
        p.previewUrl = URL.createObjectURL(p.thumb.blob);
        prepared.push(p);
      } catch (err) { toast(err.message, "error"); }
    }
    processing = false;
    drawPreviews();
  });
  $("#previews", form).addEventListener("click", (e) => {
    const b = e.target.closest("[data-remove]"); if (!b) return;
    URL.revokeObjectURL(prepared[Number(b.dataset.remove)].previewUrl);
    prepared.splice(Number(b.dataset.remove), 1);
    drawPreviews();
  });

  // ---- save ----
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    form.showError("");
    const base = {
      club_id: club.id, author_id: profile.id, kind,
      title: form.title.value.trim(),
      artist: form.artist.value.trim(),
      category: form.category.value.trim(),
      caption: form.caption.value.trim(),
    };
    if (!base.title) return form.showError("Give the post a title.");
    if (kind === "photo") {
      if (processing) return form.showError("Wait until the photos are ready.");
      if (!prepared.length) return form.showError("Choose at least one photo.");
      const need = prepared.reduce((a, p) => a + p.full.blob.size + p.thumb.blob.size, 0);
      if (storage.bytes + need > storage.limit_mb * 1024 * 1024) {
        return form.showError(`Not enough storage: these photos need ${formatBytes(need)} but only ${formatBytes(Math.max(0, storage.limit_mb * 1024 * 1024 - storage.bytes))} is left. Delete old photos or ask the school admin for more space.`);
      }
    }
    if (kind === "text") {
      base.body = form.body.value.trim();
      base.style = style;
      if (!base.body) return form.showError("Write or paste the text.");
    }
    if (kind === "video") {
      base.video_url = form.video_url.value.trim();
      if (!TELEGRAM_RE.test(base.video_url)) return form.showError("Paste a Telegram link that starts with https://t.me/");
    }

    await busy(e.submitter, async () => {
      const { data: post, error } = await sb.from("showcase_posts").insert(base).select("id").single();
      if (error) return form.showError("Could not save the post. " + friendly(error));

      if (kind === "photo") {
        const folder = `club/${club.id}/${randomId()}`;
        const uploaded = [];
        try {
          const rows = [];
          for (const [i, p] of prepared.entries()) {
            $("#upload-progress", form).textContent = `Uploading photo ${i + 1} of ${prepared.length}…`;
            const ext = p.full.type === "image/webp" ? "webp" : "jpg";
            const fullPath = await upload(`${folder}/${i}-full.${ext}`, p.full.blob);
            uploaded.push(fullPath);
            const thumbPath = await upload(`${folder}/${i}-thumb.${ext}`, p.thumb.blob);
            uploaded.push(thumbPath);
            rows.push({ post_id: post.id, club_id: club.id, position: i, full_path: fullPath, thumb_path: thumbPath,
              width: p.full.width, height: p.full.height, bytes: p.full.blob.size + p.thumb.blob.size });
          }
          const { error: mErr } = await sb.from("showcase_media").insert(rows);
          if (mErr) throw mErr;
        } catch (err) {
          // Undo everything so nothing half-saved is left behind.
          await remove(uploaded).catch(() => {});
          await sb.from("showcase_posts").delete().eq("id", post.id);
          $("#upload-progress", form).textContent = "";
          return form.showError("Upload failed. " + friendly(err));
        }
      }
      prepared.forEach((p) => URL.revokeObjectURL(p.previewUrl));
      form.close();
      toast("Posted to the showcase");
      await loadAll();
    });
  });
}

function friendly(err) {
  const m = err?.message ?? "";
  if (/Storage full/i.test(m)) return m.replace(/^.*?(Storage full)/, "$1");
  if (/fetch|network/i.test(m)) return "Check your internet connection.";
  return "Please try again.";
}

async function deletePost(id) {
  const post = posts.find((p) => p.id === id);
  if (!post) return;
  const inContest = contests.some((c) => c.entries.some((e) => e.post_id === id) && new Date(c.ends_at) > Date.now());
  if (!confirm(`Delete “${post.title}”?${inContest ? "\n\nIt is in a running contest and will be removed from it." : ""}\nThis can't be undone.`)) return;

  // Keep thumbnails that belong to awards, so the Collection keeps its pictures.
  const { data: aw } = await sb.from("awards").select("thumb_path").eq("post_id", id);
  const keep = new Set((aw ?? []).map((a) => a.thumb_path));
  const paths = post.media.flatMap((m) => [m.full_path, m.thumb_path]).filter((p) => !keep.has(p));
  try { await remove(paths); } catch (err) { return showError(err, "Could not delete the photos. Try again."); }
  const { error } = await sb.from("showcase_posts").delete().eq("id", id);
  if (error) return showError(error, "Could not delete the post.");
  toast("Post deleted");
  await loadAll();
}

// ------------------------------------------------------------------
// Contests
// ------------------------------------------------------------------
async function drawContests() {
  const box = $("#admin-contests");
  if (!box) return;
  if (!contests.length) { box.innerHTML = emptyHTML("No contests running."); return; }
  const html = await Promise.all(contests.map(async (c) => {
    const [rRes, vRes] = await Promise.all([sb.rpc("contest_results", { cid: c.id }), sb.rpc("contest_voter_count", { cid: c.id })]);
    const results = new Map((rRes.data ?? []).map((r) => [r.post_id, Number(r.votes)]));
    const entryPosts = c.entries.map((e) => posts.find((p) => p.id === e.post_id)).filter(Boolean);
    const open = new Date(c.ends_at) > Date.now();
    const controls = `<div class="form-actions">
      ${open ? `<button class="btn small" data-end-contest="${c.id}">${icon("clock", 15)} End voting now</button>` : ""}
      <button class="btn small ghost" data-delete-contest="${c.id}">${icon("trash", 15)} Delete contest</button></div>`;
    return contestHTML(c, entryPosts, { results, voters: Number(vRes.data ?? 0), adminControls: controls })
      .replace('class="panel contest"', 'class="contest admin-contest"');
  }));
  box.innerHTML = html.join("");
}

function toLocalInput(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function newContestDialog() {
  if (posts.length < 2) return toast("Post at least 2 things in the showcase first.", "error");
  const inWeek = new Date(Date.now() + 7 * 864e5);
  const form = openDialog({
    title: "New contest",
    submitLabel: "Start contest",
    body: `
      <div class="field"><label for="c-title">Name</label>
        <input id="c-title" name="title" maxlength="80" list="contest-list" placeholder="e.g. Artwork of the Month" required>
        <datalist id="contest-list">${CONTEST_SUGGESTIONS.map((c) => `<option value="${c}">`).join("")}</datalist></div>
      <div class="field"><label for="c-desc">Rules or note (optional)</label>
        <input id="c-desc" name="description" maxlength="500" placeholder="e.g. Vote for the drawing you like most"></div>
      <div class="field"><label for="c-end">Voting ends</label>
        <div class="tabs-pill quick-end" style="margin-bottom:.5rem;flex-wrap:wrap">
          ${[["1 day", 1], ["3 days", 3], ["1 week", 7], ["2 weeks", 14], ["1 month", 30]].map(([l, d]) =>
            `<button type="button" data-days="${d}" class="${d === 7 ? "active" : ""}">${l}</button>`).join("")}
        </div>
        <input id="c-end" name="ends" type="datetime-local" value="${toLocalInput(inWeek)}"></div>
      <div class="field"><label>Entries (choose at least 2)</label>
        <div class="entry-pick">${posts.map((p) => `
          <label class="pick">
            <input type="checkbox" name="entry" value="${p.id}">
            ${miniCardHTML(p)}
            <span>${esc(p.title)}</span>
          </label>`).join("")}</div>
        <p class="hint" id="pick-count">0 chosen</p></div>`,
  });
  $(".quick-end", form).addEventListener("click", (e) => {
    const b = e.target.closest("[data-days]"); if (!b) return;
    $$(".quick-end button", form).forEach((x) => x.classList.toggle("active", x === b));
    form.ends.value = toLocalInput(new Date(Date.now() + Number(b.dataset.days) * 864e5));
  });
  form.addEventListener("change", () => {
    form.showError("");
    $("#pick-count", form).textContent = `${$$('input[name="entry"]:checked', form).length} chosen`;
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = form.title.value.trim();
    const ends = new Date(form.ends.value);
    const ids = $$('input[name="entry"]:checked', form).map((x) => Number(x.value));
    if (title.length < 2) return form.showError("Give the contest a name.");
    if (!(ends > new Date(Date.now() + 5 * 6e4))) return form.showError("The end time must be at least a few minutes from now.");
    if (ids.length < 2) return form.showError("Choose at least 2 entries.");
    await busy(e.submitter, async () => {
      const { data: c, error } = await sb.from("contests")
        .insert({ club_id: club.id, title, description: form.description.value.trim(), ends_at: ends.toISOString() })
        .select("id").single();
      if (error) return form.showError("Could not create the contest. " + friendly(error));
      const { error: eErr } = await sb.from("contest_entries").insert(ids.map((post_id) => ({ contest_id: c.id, post_id })));
      if (eErr) {
        await sb.from("contests").delete().eq("id", c.id);
        return form.showError("Could not add the entries. " + friendly(eErr));
      }
      form.close();
      toast("Contest started. Students can vote on the club page.");
      await loadAll();
    });
  });
}

// ------------------------------------------------------------------
// Clicks
// ------------------------------------------------------------------
async function onClick(e) {
  const del = e.target.closest("[data-delete-post]");
  if (del) return deletePost(Number(del.dataset.deletePost));

  const open = e.target.closest("[data-open]");
  if (open) {
    const post = posts.find((p) => p.id === Number(open.dataset.open));
    if (post) openViewer(post, { likes: likeCounts.get(post.id) ?? 0, canLike: false });
    return;
  }

  const end = e.target.closest("[data-end-contest]");
  if (end) {
    if (!confirm("End voting now? The winner goes to the Collection.")) return;
    await busy(end, async () => {
      const { error } = await sb.from("contests").update({ ends_at: new Date().toISOString() }).eq("id", end.dataset.endContest);
      if (error) return showError(error, "Could not end the contest.");
      await sb.rpc("finalize_contests");
      toast("Voting ended. Winner added to the Collection.");
      await loadAll();
    });
    return;
  }

  const delC = e.target.closest("[data-delete-contest]");
  if (delC) {
    if (!confirm("Delete this contest and all its votes? Awards already given stay in the Collection.")) return;
    const { error } = await sb.from("contests").delete().eq("id", delC.dataset.deleteContest);
    if (error) return showError(error, "Could not delete the contest.");
    toast("Contest deleted");
    await loadAll();
  }
}
