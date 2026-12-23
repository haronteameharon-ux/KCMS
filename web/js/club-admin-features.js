// Club admin tools for the features this login runs:
//   Showcase (posts), Contests, Kallamino News.
// Which ones appear depends on the club's features AND what this
// admin login manages (set by the school admin).
import {
  sb, $, $$, esc, icon, toast, busy, showError, emptyHTML, openDialog, canRun, randomId,
} from "./core.js";
import {
  preparePhoto, upload, remove, publicUrl, formatBytes, MAX_PHOTOS_PER_POST,
} from "./media.js";
import {
  TEXT_BACKGROUNDS, TEXT_FONTS, textCardHTML, cleanStyle, mediaHTML, miniCardHTML,
  videoCardHTML, contestHTML, openViewer, CONTEST_KINDS,
} from "./showcase.js";
import {
  SECTION_SUGGESTIONS, renderArticle, readingMinutes, newsDate, CHANNELS, channelName,
} from "./news.js";

const POST_SELECT = "*, media:showcase_media(id, position, full_path, thumb_path, width, height, bytes)";
const CATEGORY_SUGGESTIONS = ["Drawing", "Painting", "Photo", "Poem", "Story", "Essay", "Idea", "Craft", "Video"];
const CONTEST_SUGGESTIONS = ["Artwork of the Month", "Literature of the Week", "Artistic Idea of the Month", "Photo of the Week"];
const TELEGRAM_RE = /^https:\/\/(t\.me|telegram\.me)\/[A-Za-z0-9_+/-]+/;

let club, profile, mount;
let posts = [];
let likeCounts = new Map();
let storage = { bytes: 0, limit_mb: 0 };
let quota = { used: 0, weekly_limit: 10, resets_at: null };
let contests = [];
let articles = { news: [], heritage: [] };   // stories per channel
const CHANNEL_KEYS = Object.keys(CHANNELS);

const runs = (key) => canRun(profile, club, key);

export async function initClubFeatures(theClub, theProfile, mountEl) {
  club = theClub; profile = theProfile; mount = mountEl;
  const parts = [];
  if (["showcase", "news", "heritage", "donations", "quiz", "fixit", "rolemodels", "scholarships"].some(runs)) parts.push(`<div class="panel"><div class="meters" id="meters"></div></div>`);
  for (const ch of CHANNEL_KEYS.filter(runs)) parts.push(`
    <section class="panel" id="${ch}-admin">
      <div class="panel-head">
        <h2>${esc(channelName(ch))}</h2>
        <div class="tools"><button class="btn small primary" data-new-article="${ch}">${icon("news", 15)} Write a story</button></div>
      </div>
      <div id="admin-articles-${ch}" class="list news-admin-list"><p class="loading">Loading…</p></div>
    </section>`);
  if (runs("showcase")) parts.push(`
    <section class="panel" id="showcase-admin">
      <div class="panel-head">
        <h2>Showcase</h2>
        <div class="tools"><button class="btn small primary" id="new-post">${icon("plus", 15)} New post</button></div>
      </div>
      <div id="admin-posts"><p class="loading">Loading…</p></div>
    </section>`);
  if (runs("contests")) parts.push(`
    <section class="panel" id="contests-admin">
      <div class="panel-head">
        <h2>Contests</h2>
        <div class="tools"><button class="btn small primary" id="new-contest">${icon("trophy", 15)} New contest</button></div>
      </div>
      <p class="muted small">Pick entries from the Showcase and an end time. Winners stay in the Collection for good. The contest itself is removed a day after voting ends.</p>
      <div id="admin-contests" class="stack"></div>
    </section>`);
  if (!parts.length) return;
  mount.innerHTML = parts.join("");

  $("#new-post")?.addEventListener("click", newPostDialog);
  $("#new-contest")?.addEventListener("click", newContestDialog);

  mount.addEventListener("click", onClick);

  if (runs("contests")) await sb.rpc("finalize_contests");
  await loadAll();
}

async function loadAll() {
  const needPosts = runs("showcase") || runs("contests");
  const [pRes, lRes, sRes, qRes, cRes, nRes] = await Promise.all([
    needPosts ? sb.from("showcase_posts").select(POST_SELECT).eq("club_id", club.id).order("created_at", { ascending: false }) : Promise.resolve({ data: [] }),
    needPosts ? sb.rpc("post_like_counts", { cid: club.id }) : Promise.resolve({ data: [] }),
    sb.rpc("club_storage_usage"),
    sb.rpc("my_image_quota"),
    runs("contests") ? sb.from("contests").select("*, entries:contest_entries(post_id)").eq("club_id", club.id).order("ends_at") : Promise.resolve({ data: [] }),
    CHANNEL_KEYS.some(runs) ? sb.from("news_articles").select("*").eq("club_id", club.id).order("published_at", { ascending: false }) : Promise.resolve({ data: [] }),
  ]);
  if (pRes.error) showError(pRes.error, "Could not load the showcase.");
  posts = (pRes.data ?? []).map((p) => ({ ...p, media: (p.media ?? []).sort((a, b) => a.position - b.position) }));
  likeCounts = new Map((lRes.data ?? []).map((r) => [r.post_id, Number(r.likes)]));
  const mine = (sRes.data ?? []).find((r) => r.club_id === club.id);
  storage = { bytes: Number(mine?.bytes ?? 0), limit_mb: Number(mine?.limit_mb ?? 0) };
  const q = (qRes.data ?? [])[0];
  if (q) quota = { used: Number(q.used), weekly_limit: Number(q.weekly_limit), resets_at: q.resets_at };
  contests = cRes.data ?? [];
  for (const ch of CHANNEL_KEYS) articles[ch] = (nRes.data ?? []).filter((a) => a.channel === ch);
  drawMeters();
  drawPosts();
  drawArticles();
  await drawContests();
}

// ------------------------------------------------------------------
// Meters: storage + weekly photos
// ------------------------------------------------------------------
const photosLeft = () => Math.max(0, quota.weekly_limit - quota.used);

function meterHTML(label, value, pct) {
  return `
    <div class="meter ${pct >= 90 ? "full" : pct >= 70 ? "warn" : ""}">
      <div class="meter-label"><span>${label}</span><b>${value}</b></div>
      <div class="bar"><i style="--w:${pct}%"></i></div>
    </div>`;
}

function drawMeters() {
  if (!$("#meters")) return;
  const limit = storage.limit_mb * 1024 * 1024;
  const sPct = limit ? Math.min(100, Math.round((storage.bytes / limit) * 100)) : 0;
  const qPct = quota.weekly_limit ? Math.min(100, Math.round((quota.used / quota.weekly_limit) * 100)) : 100;
  const resets = quota.resets_at ? new Date(quota.resets_at).toLocaleDateString(undefined, { weekday: "long", timeZone: "Africa/Addis_Ababa" }) : "Monday";
  $("#meters").innerHTML =
    meterHTML("Your photos this week", `${photosLeft()} of ${quota.weekly_limit} left, resets ${resets}`, qPct) +
    meterHTML("Club photo storage", `${formatBytes(storage.bytes)} of ${storage.limit_mb} MB`, sPct);
}

// ------------------------------------------------------------------
// Showcase list
// ------------------------------------------------------------------
function drawPosts() {
  if (!$("#admin-posts")) return;
  $("#admin-posts").innerHTML = posts.length
    ? `<div class="admin-post-grid">${posts.map((p) => `
        <article class="admin-post" data-post="${p.id}">
          <button class="post-media" data-open="${p.id}" aria-label="Open ${esc(p.title)}">${mediaHTML(p)}</button>
          <div class="admin-post-info">
            <div class="post-text"><h3>${esc(p.title)}</h3>
              ${p.artist ? `<span class="post-by">by ${esc(p.artist)}</span>` : ""}</div>
            <div class="admin-post-row">
              <span class="chip">${icon("heart", 12)} ${likeCounts.get(p.id) ?? 0}</span>
              <span class="chip">${p.kind === "photo" ? `${p.media.length} ${p.media.length === 1 ? "photo" : "photos"}` : p.kind === "text" ? "Writing" : "Video"}</span>
              <button class="icon-btn danger" data-delete-post="${p.id}" title="Delete post" aria-label="Delete post">${icon("trash", 16)}</button>
            </div>
          </div>
        </article>`).join("")}</div>`
    : emptyHTML("Nothing posted yet. Use “New post” for artwork, writing or a video link.");
}

// ------------------------------------------------------------------
// New showcase post
// ------------------------------------------------------------------
function newPostDialog() {
  let kind = "photo";
  let prepared = [];
  let processing = false;
  const style = cleanStyle({ bg: "ocean", font: "serif", align: "center" });

  const form = openDialog({
    title: "New showcase post",
    submitLabel: "Post",
    body: `
      <div class="tabs-pill kind-pick" role="tablist">
        <button type="button" data-kind="photo" class="active">${icon("image", 15)} Photos</button>
        <button type="button" data-kind="text">${icon("pen", 15)} Writing</button>
        <button type="button" data-kind="video">${icon("play", 15)} Video link</button>
      </div>

      <div class="field"><label for="p-title">Title</label><input id="p-title" name="title" maxlength="120" placeholder="Sunset over Mekelle" required></div>
      <div class="row two" style="margin-top:.95rem">
        <div class="field"><label for="p-artist">Made by</label><input id="p-artist" name="artist" maxlength="80" placeholder="Student's name"></div>
        <div class="field"><label for="p-cat">Category</label><input id="p-cat" name="category" maxlength="40" list="cat-list" placeholder="Drawing">
          <datalist id="cat-list">${CATEGORY_SUGGESTIONS.map((c) => `<option value="${c}">`).join("")}</datalist></div>
      </div>

      <div class="kind-section" data-section="photo">
        <div class="field">
          <label>Photos (up to ${MAX_PHOTOS_PER_POST} per post)</label>
          <label class="drop">
            <input type="file" name="photos" accept="image/*" multiple>
            <span>${icon("upload", 22)}<b>Choose photos</b><small>${photosLeft()} of your ${quota.weekly_limit} photos left this week. They're shrunk automatically.</small></span>
          </label>
          <div class="photo-previews" id="previews"></div>
          <p class="hint" id="photo-status"></p>
        </div>
      </div>

      <div class="kind-section hidden" data-section="text">
        <div class="field"><label for="p-body">The writing</label>
          <textarea id="p-body" name="body" maxlength="5000" placeholder="Paste the poem, story or idea"></textarea>
          <p class="hint"><span id="body-count">0</span> / 5000. Writing has no weekly limit.</p></div>
        <div class="field"><label>Background</label>
          <div class="swatches" id="bg-pick">${Object.entries(TEXT_BACKGROUNDS).map(([k, b]) =>
            `<label title="${b.label}"><input type="radio" name="bg" value="${k}" ${k === style.bg ? "checked" : ""}><span style="--c:${b.css}"></span></label>`).join("")}</div></div>
        <div class="row two" style="margin-top:.95rem">
          <div class="field"><label>Lettering</label>
            <div class="tabs-pill" id="font-pick">${Object.entries(TEXT_FONTS).map(([k, f]) =>
              `<button type="button" data-font="${k}" class="${k === style.font ? "active" : ""}">${f.label}</button>`).join("")}</div></div>
          <div class="field"><label>Alignment</label>
            <div class="tabs-pill" id="align-pick">
              <button type="button" data-align="center" class="active">Centre</button>
              <button type="button" data-align="left">Left</button></div></div>
        </div>
        <div class="field"><label>Preview</label><div id="text-preview" class="text-preview"></div></div>
      </div>

      <div class="kind-section hidden" data-section="video">
        <div class="field"><label for="p-video">Telegram link</label>
          <input id="p-video" name="video_url" inputmode="url" placeholder="https://t.me/channel/123">
          <p class="hint">In Telegram, open the video, tap Share, then Copy link.</p></div>
        <div class="video-preview">${videoCardHTML()}</div>
      </div>

      <div class="field"><label for="p-caption">Description</label>
        <textarea id="p-caption" name="caption" maxlength="1000" style="min-height:80px" placeholder="What is it, how was it made, what inspired it?"></textarea></div>
      <div id="upload-progress" class="hint"></div>`,
  });

  const showKind = (k) => {
    kind = k;
    $$("[data-kind]", form).forEach((b) => b.classList.toggle("active", b.dataset.kind === k));
    $$("[data-section]", form).forEach((s) => s.classList.toggle("hidden", s.dataset.section !== k));
    form.showError("");
  };
  $(".kind-pick", form).addEventListener("click", (e) => { const b = e.target.closest("[data-kind]"); if (b) showKind(b.dataset.kind); });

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
      ? `${prepared.length} ${prepared.length > 1 ? "photos" : "photo"}, ${formatBytes(before)} shrunk to ${formatBytes(after)}`
      : "";
  };
  form.photos.addEventListener("change", async () => {
    const files = [...form.photos.files];
    form.photos.value = "";
    const room = Math.min(MAX_PHOTOS_PER_POST, photosLeft()) - prepared.length;
    if (room <= 0) return toast(photosLeft() ? `Up to ${MAX_PHOTOS_PER_POST} photos per post.` : "You've used this week's photos. Writing is still unlimited.", "error");
    if (files.length > room) toast(`Only ${room} more ${room === 1 ? "photo fits" : "photos fit"} (weekly limit ${quota.weekly_limit}).`, "error");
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
      if (prepared.length > photosLeft()) return form.showError(`You have ${photosLeft()} photos left this week.`);
      const need = prepared.reduce((a, p) => a + p.full.blob.size + p.thumb.blob.size, 0);
      if (storage.bytes + need > storage.limit_mb * 1024 * 1024) {
        return form.showError(`Not enough club storage: these photos need ${formatBytes(need)}. Delete old photos or ask the school admin for more space.`);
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
          await remove(uploaded).catch(() => {});
          await sb.from("showcase_posts").delete().eq("id", post.id);
          $("#upload-progress", form).textContent = "";
          return form.showError("Upload failed. " + friendly(err));
        }
      }
      prepared.forEach((p) => URL.revokeObjectURL(p.previewUrl));
      form.close();
      toast("Posted to the Showcase");
      await loadAll();
    });
  });
}

function friendly(err) {
  const m = err?.message ?? "";
  if (/Storage full|Weekly photo limit|only accepts/i.test(m)) return m.replace(/^.*?(Storage full|Weekly photo limit|This contest)/, "$1");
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
  if (posts.length < 2) return toast("Post at least 2 things in the Showcase first.", "error");
  let entryKind = "any";
  const inWeek = new Date(Date.now() + 7 * 864e5);
  const form = openDialog({
    title: "New contest",
    submitLabel: "Start contest",
    body: `
      <div class="field"><label for="c-title">Name</label>
        <input id="c-title" name="title" maxlength="80" list="contest-list" placeholder="Artwork of the Month" required>
        <datalist id="contest-list">${CONTEST_SUGGESTIONS.map((c) => `<option value="${c}">`).join("")}</datalist></div>
      <div class="field"><label>What competes</label>
        <div class="tabs-pill kind-pick" id="entry-kind">
          ${Object.entries(CONTEST_KINDS).map(([k, v]) =>
            `<button type="button" data-entry-kind="${k}" class="${k === "any" ? "active" : ""}">${icon(v.icon, 15)} ${k === "any" ? "Mixed" : v.label}</button>`).join("")}
        </div></div>
      <div class="field"><label for="c-desc">Note for voters</label>
        <input id="c-desc" name="description" maxlength="500" placeholder="Vote for the piece you like most"></div>
      <div class="field"><label for="c-end">Voting ends</label>
        <div class="tabs-pill quick-end" style="margin-bottom:.55rem;flex-wrap:wrap">
          ${[["1 day", 1], ["3 days", 3], ["1 week", 7], ["2 weeks", 14], ["1 month", 30]].map(([l, d]) =>
            `<button type="button" data-days="${d}" class="${d === 7 ? "active" : ""}">${l}</button>`).join("")}
        </div>
        <input id="c-end" name="ends" type="datetime-local" value="${toLocalInput(inWeek)}"></div>
      <div class="field"><label>Entries, choose at least 2</label>
        <div class="entry-pick">${posts.map((p) => `
          <label class="pick" data-kind="${p.kind}">
            <input type="checkbox" name="entry" value="${p.id}">
            ${miniCardHTML(p)}
            <span>${esc(p.title)}</span>
          </label>`).join("")}</div>
        <p class="hint" id="pick-count">0 chosen</p></div>`,
  });

  const applyKind = () => {
    $$(".pick", form).forEach((el) => {
      const ok = entryKind === "any" || el.dataset.kind === entryKind;
      el.classList.toggle("disabled", !ok);
      if (!ok) el.querySelector("input").checked = false;
    });
    $("#pick-count", form).textContent = `${$$('input[name="entry"]:checked', form).length} chosen`;
  };
  $("#entry-kind", form).addEventListener("click", (e) => {
    const b = e.target.closest("[data-entry-kind]"); if (!b) return;
    entryKind = b.dataset.entryKind;
    $$("#entry-kind button", form).forEach((x) => x.classList.toggle("active", x === b));
    applyKind();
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
        .insert({ club_id: club.id, title, description: form.description.value.trim(), ends_at: ends.toISOString(), entry_kind: entryKind })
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
// Kallamino News
// ------------------------------------------------------------------
// Called by other admin tools after they upload a photo.
export async function refreshMeters() {
  const [sRes, qRes] = await Promise.all([sb.rpc("club_storage_usage"), sb.rpc("my_image_quota")]);
  const mine = (sRes.data ?? []).find((r) => r.club_id === club.id);
  storage = { bytes: Number(mine?.bytes ?? 0), limit_mb: Number(mine?.limit_mb ?? 0) };
  const q = (qRes.data ?? [])[0];
  if (q) quota = { used: Number(q.used), weekly_limit: Number(q.weekly_limit), resets_at: q.resets_at };
  drawMeters();
  return { quota, storage };
}

function drawArticles() {
  for (const ch of CHANNEL_KEYS) drawChannel(ch);
}

function drawChannel(ch) {
  const box = $(`#admin-articles-${ch}`);
  if (!box) return;
  const list = articles[ch];
  box.innerHTML = list.length
    ? list.map((a) => `
        <div class="row-item" data-article="${a.id}">
          ${a.cover_thumb_path ? `<span class="story-thumb"><img src="${esc(publicUrl(a.cover_thumb_path))}" alt="" loading="lazy"></span>` : `<span class="avatar admin">${icon("news", 16)}</span>`}
          <div class="who-col">
            <strong>${a.featured ? "★ " : ""}${esc(a.headline)}</strong>
            <span>${esc(a.section)}, ${newsDate(a.published_at)}, ${readingMinutes(a.body)} min read</span>
          </div>
          <div class="actions">
            <a class="icon-btn" href="news.html?id=${a.id}" title="Read" aria-label="Read story">${icon("eye", 17)}</a>
            <button class="icon-btn" data-edit-article="${a.id}" title="Edit" aria-label="Edit story">${icon("edit", 17)}</button>
            <button class="icon-btn danger" data-delete-article="${a.id}" title="Delete" aria-label="Delete story">${icon("trash", 17)}</button>
          </div>
        </div>`).join("")
    : emptyHTML("No stories yet. Your first story becomes the front page.");
}

function articleDialog(article = null, channel = article?.channel ?? "news") {
  const isNew = !article;
  let cover = null;           // newly chosen photo (prepared)
  let removeCover = false;
  const a = article ?? { section: "School", headline: "", summary: "", body: "", byline: "", cover_caption: "", featured: false };

  const form = openDialog({
    title: `${isNew ? "Write a story" : "Edit story"}: ${channelName(channel)}`,
    submitLabel: isNew ? "Publish" : "Save changes",
    body: `
      <div class="row two">
        <div class="field"><label for="n-section">Section</label>
          <input id="n-section" name="section" maxlength="30" list="section-list" value="${esc(a.section)}">
          <datalist id="section-list">${SECTION_SUGGESTIONS.map((s) => `<option value="${s}">`).join("")}</datalist></div>
        <div class="field"><label for="n-byline">Written by</label>
          <input id="n-byline" name="byline" maxlength="80" value="${esc(a.byline)}" placeholder="Reporter's name"></div>
      </div>
      <div class="field" style="margin-top:.95rem"><label for="n-headline">Headline</label>
        <input id="n-headline" name="headline" maxlength="140" value="${esc(a.headline)}" placeholder="Grade 10 wins the inter-class science fair" required></div>
      <div class="field"><label for="n-summary">Summary</label>
        <textarea id="n-summary" name="summary" maxlength="300" style="min-height:70px" placeholder="One or two sentences that make people want to read on">${esc(a.summary)}</textarea></div>

      <div class="field"><label>Cover photo</label>
        <div class="cover-pick">
          <div class="preview" id="cover-preview">${a.cover_thumb_path ? `<img src="${esc(publicUrl(a.cover_thumb_path))}" alt="">` : ""}</div>
          <div>
            <label class="drop" style="padding:.8rem">
              <input type="file" name="cover" accept="image/*">
              <span><b>${a.cover_path ? "Change photo" : "Choose photo"}</b><small>Counts as 1 of your ${quota.weekly_limit} weekly photos (${photosLeft()} left)</small></span>
            </label>
            ${a.cover_path ? `<button type="button" class="btn-text" id="cover-remove" style="margin-top:.4rem">Remove photo</button>` : ""}
          </div>
        </div>
        <input name="cover_caption" maxlength="200" value="${esc(a.cover_caption)}" placeholder="Photo caption" style="margin-top:.6rem">
      </div>

      <div class="field"><label for="n-body">Story</label>
        <div class="editor-toolbar" id="toolbar">
          <button type="button" data-wrap="**" title="Bold">B</button>
          <button type="button" data-wrap="*" title="Italic"><i>I</i></button>
          <button type="button" data-line="## " title="Subheading">Subheading</button>
          <button type="button" data-line="> " title="Quote">Quote</button>
          <button type="button" data-line="- " title="List">List</button>
          <button type="button" data-preview style="margin-left:auto">Preview</button>
        </div>
        <textarea id="n-body" name="body" maxlength="20000" style="min-height:220px" placeholder="Write the story. Leave an empty line between paragraphs.">${esc(a.body)}</textarea>
        <div id="body-preview" class="article-body hidden" style="padding:1rem;border-radius:14px;background:var(--panel-2);max-height:340px;overflow:auto"></div>
        <p class="hint"><span id="word-count">0</span> words</p></div>

      <label class="feature-toggle"><input type="checkbox" name="featured" ${a.featured ? "checked" : ""}>
        <span><b>Top story</b><small>Show this story first on the front page</small></span></label>
      <div id="article-progress" class="hint"></div>`,
  });

  const words = () => { $("#word-count", form).textContent = form.body.value.trim() ? form.body.value.trim().split(/\s+/).length : 0; };
  form.body.addEventListener("input", words);
  words();

  $("#toolbar", form).addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const ta = form.body;
    if (b.hasAttribute("data-preview")) {
      const showing = !$("#body-preview", form).classList.contains("hidden");
      $("#body-preview", form).innerHTML = renderArticle(ta.value);
      $("#body-preview", form).classList.toggle("hidden", showing);
      ta.classList.toggle("hidden", !showing);
      b.textContent = showing ? "Preview" : "Edit";
      return;
    }
    const [s0, s1] = [ta.selectionStart, ta.selectionEnd];
    const sel = ta.value.slice(s0, s1);
    if (b.dataset.wrap) {
      ta.setRangeText(`${b.dataset.wrap}${sel || "text"}${b.dataset.wrap}`, s0, s1, "end");
    } else {
      const lineStart = ta.value.lastIndexOf("\n", s0 - 1) + 1;
      ta.setRangeText(b.dataset.line, lineStart, lineStart, "end");
    }
    ta.focus(); words();
  });

  form.cover.addEventListener("change", async () => {
    const file = form.cover.files[0];
    form.cover.value = "";
    if (!file) return;
    if (photosLeft() < 1) return toast("You've used this week's photos. You can still publish without a photo.", "error");
    $("#article-progress", form).textContent = "Preparing photo…";
    try {
      cover = await preparePhoto(file);
      removeCover = false;
      $("#cover-preview", form).innerHTML = `<img src="${URL.createObjectURL(cover.thumb.blob)}" alt="">`;
      $("#article-progress", form).textContent = `Photo ready: ${formatBytes(cover.originalBytes)} shrunk to ${formatBytes(cover.full.blob.size + cover.thumb.blob.size)}`;
    } catch (err) { $("#article-progress", form).textContent = ""; toast(err.message, "error"); }
  });
  $("#cover-remove", form)?.addEventListener("click", () => {
    cover = null; removeCover = true;
    $("#cover-preview", form).innerHTML = "";
    toast("The photo will be removed when you save");
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    form.showError("");
    const values = {
      section: form.section.value.trim() || "School",
      byline: form.byline.value.trim(),
      headline: form.headline.value.trim(),
      summary: form.summary.value.trim(),
      body: form.body.value.trim(),
      cover_caption: form.cover_caption.value.trim(),
      featured: form.featured.checked,
    };
    if (values.headline.length < 4) return form.showError("Write a headline (at least 4 characters).");
    if (!values.body) return form.showError("Write the story.");

    await busy(e.submitter, async () => {
      const oldFiles = article?.cover_path ? [article.cover_path, article.cover_thumb_path] : [];
      const uploaded = [];
      try {
        if (cover) {
          const folder = `club/${club.id}/news-${randomId()}`;
          const ext = cover.full.type === "image/webp" ? "webp" : "jpg";
          $("#article-progress", form).textContent = "Uploading photo…";
          values.cover_path = await upload(`${folder}/cover-full.${ext}`, cover.full.blob);
          uploaded.push(values.cover_path);
          values.cover_thumb_path = await upload(`${folder}/cover-thumb.${ext}`, cover.thumb.blob);
          uploaded.push(values.cover_thumb_path);
          values.cover_width = cover.full.width;
          values.cover_height = cover.full.height;
          values.bytes = cover.full.blob.size + cover.thumb.blob.size;
        } else if (removeCover) {
          Object.assign(values, { cover_path: null, cover_thumb_path: null, cover_width: null, cover_height: null, bytes: 0 });
        }
        // Only one top story at a time.
        if (values.featured) {
          await sb.from("news_articles").update({ featured: false }).eq("club_id", club.id).eq("channel", channel).eq("featured", true);
        }
        const { error } = isNew
          ? await sb.from("news_articles").insert({ ...values, club_id: club.id, author_id: profile.id, channel })
          : await sb.from("news_articles").update(values).eq("id", article.id);
        if (error) throw error;
        if ((cover || removeCover) && oldFiles.length) await remove(oldFiles).catch(() => {});
      } catch (err) {
        await remove(uploaded).catch(() => {});
        $("#article-progress", form).textContent = "";
        return form.showError("Could not save the story. " + friendly(err));
      }
      form.close();
      toast(isNew ? "Story published" : "Story updated");
      await loadAll();
    });
  });
}

const findArticle = (id) => CHANNEL_KEYS.flatMap((ch) => articles[ch]).find((x) => x.id === id);

async function deleteArticle(id) {
  const a = findArticle(id);
  if (!a || !confirm(`Delete “${a.headline}”? This can't be undone.`)) return;
  if (a.cover_path) await remove([a.cover_path, a.cover_thumb_path]).catch(() => {});
  const { error } = await sb.from("news_articles").delete().eq("id", id);
  if (error) return showError(error, "Could not delete the story.");
  toast("Story deleted");
  await loadAll();
}

// ------------------------------------------------------------------
// Clicks
// ------------------------------------------------------------------
async function onClick(e) {
  const del = e.target.closest("[data-delete-post]");
  if (del) return deletePost(Number(del.dataset.deletePost));

  const newA = e.target.closest("[data-new-article]");
  if (newA) return articleDialog(null, newA.dataset.newArticle);
  const editA = e.target.closest("[data-edit-article]");
  if (editA) return articleDialog(findArticle(Number(editA.dataset.editArticle)));
  const delA = e.target.closest("[data-delete-article]");
  if (delA) return deleteArticle(Number(delA.dataset.deleteArticle));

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
      toast("Voting ended. The winner is in the Collection.");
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
