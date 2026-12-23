// Showcase building blocks shared by the club page and the club admin
// page: post cards, text styles, the viewer, downloads, contest and
// award cards.
import { $, $$, esc, icon, formatDate, toast } from "./core.js";
import { publicUrl, downloadUrl, saveBlob, safeFileName } from "./media.js";

// ------------------------------------------------------------------
// Text pieces: stored as text + style (no image file = no storage used)
// ------------------------------------------------------------------

export const TEXT_BACKGROUNDS = {
  ink:      { label: "Ink",      css: "#161827", ink: "#ffffff", stops: ["#161827"] },
  ocean:    { label: "Ocean",    css: "linear-gradient(135deg,#3d6df2,#7a5af5)", ink: "#ffffff", stops: ["#3d6df2", "#7a5af5"] },
  sunset:   { label: "Sunset",   css: "linear-gradient(135deg,#ff8a5b,#ff3d77)", ink: "#ffffff", stops: ["#ff8a5b", "#ff3d77"] },
  night:    { label: "Night",    css: "linear-gradient(160deg,#0f2027,#203a43,#2c5364)", ink: "#ffffff", stops: ["#0f2027", "#203a43", "#2c5364"] },
  paper:    { label: "Paper",    css: "#fbf5e9", ink: "#2b2118", stops: ["#fbf5e9"] },
  lavender: { label: "Lavender", css: "#ebe4ff", ink: "#33206e", stops: ["#ebe4ff"] },
  mint:     { label: "Mint",     css: "linear-gradient(135deg,#d4f5df,#9fdcca)", ink: "#12392c", stops: ["#d4f5df", "#9fdcca"] },
  gold:     { label: "Gold",     css: "linear-gradient(135deg,#f9d976,#f39f86)", ink: "#3b2410", stops: ["#f9d976", "#f39f86"] },
};

export const TEXT_FONTS = {
  serif:   { label: "Book",       css: "Newsreader, Georgia, 'Noto Serif Ethiopic', serif", canvas: "Newsreader, Georgia, serif", weight: 450, upper: false },
  sans:    { label: "Clean",      css: "Figtree, system-ui, 'Noto Sans Ethiopic', sans-serif", canvas: "Figtree, system-ui, sans-serif", weight: 500, upper: false },
  display: { label: "Poster",     css: "'Bricolage Grotesque', 'Noto Sans Ethiopic', sans-serif", canvas: "'Bricolage Grotesque', sans-serif", weight: 750, upper: false },
  mono:    { label: "Typewriter", css: "'Courier New', ui-monospace, monospace", canvas: "'Courier New', monospace", weight: 600, upper: false },
};

export function cleanStyle(style = {}) {
  return {
    bg: TEXT_BACKGROUNDS[style.bg] ? style.bg : "ocean",
    font: TEXT_FONTS[style.font] ? style.font : "serif",
    align: style.align === "left" ? "left" : "center",
  };
}

function textSizeClass(text) {
  const n = (text || "").length;
  return n <= 90 ? "t-xl" : n <= 220 ? "t-lg" : n <= 600 ? "t-md" : "t-sm";
}

export function textCardHTML(body, style, { full = false } = {}) {
  const s = cleanStyle(style);
  const bg = TEXT_BACKGROUNDS[s.bg], font = TEXT_FONTS[s.font];
  return `
    <div class="text-piece ${textSizeClass(body)} ${full ? "full" : ""}"
         style="background:${bg.css};color:${bg.ink};font-family:${font.css};font-weight:${font.weight};text-align:${s.align};letter-spacing:${s.font === "display" ? "-.02em" : "0"}">
      <div class="text-piece-inner">${esc(body).replace(/\n/g, "<br>")}</div>
    </div>`;
}

// ------------------------------------------------------------------
// Cards
// ------------------------------------------------------------------

const CATEGORY_ICON = { photo: "image", text: "pen", video: "play" };

export function videoCardHTML(small = false) {
  return `
    <div class="video-card ${small ? "small" : ""}">
      <span class="play">${icon("play", small ? 20 : 30)}</span>
      <span>Watch on Telegram</span>
    </div>`;
}

export function mediaHTML(post, { size = "thumb" } = {}) {
  if (post.kind === "text") return textCardHTML(post.body, post.style);
  if (post.kind === "video") return videoCardHTML();
  const m = post.media?.[0];
  if (!m) return `<div class="photo-missing">${icon("image", 28)}</div>`;
  const ratio = m.width && m.height ? `aspect-ratio:${m.width}/${m.height};` : "";
  return `
    <div class="photo-wrap" style="${ratio}">
      <img src="${esc(publicUrl(size === "full" ? m.full_path : m.thumb_path))}" alt="${esc(post.title)}"
           loading="lazy" decoding="async">
      ${post.media.length > 1 ? `<span class="chip dark album-count">${icon("image", 12)} ${post.media.length}</span>` : ""}
    </div>`;
}

export function awardBadgesHTML(awards = []) {
  return awards.map((a) =>
    `<span class="badge-award" title="${esc(a.title)} · ${esc(new Date(a.awarded_at).toLocaleDateString())}">🏆 ${esc(a.title)}</span>`).join("");
}

// One card in the Showcase grid: picture, then title, maker, description.
export function postCardHTML(post, { likes = 0, liked = false, canLike = false, awards = [] } = {}) {
  const desc = post.kind === "text" ? "" : post.caption;
  return `
    <article class="post" data-post="${post.id}">
      <button class="post-media" data-open="${post.id}" aria-label="Open ${esc(post.title)}">${mediaHTML(post)}</button>
      <div class="post-info">
        ${awards.length ? `<div class="post-badges">${awardBadgesHTML(awards)}</div>` : ""}
        <div class="post-text">
          <h3>${esc(post.title)}</h3>
          ${post.artist ? `<span class="post-by">by ${esc(post.artist)}</span>` : ""}
        </div>
        ${desc ? `<p class="post-desc">${esc(desc)}</p>` : ""}
        <div class="post-foot">
          ${post.category ? `<span class="chip">${esc(post.category)}</span>` : ""}
          ${likeButtonHTML(post.id, likes, liked, canLike)}
        </div>
      </div>
    </article>`;
}

export function likeButtonHTML(postId, likes, liked, canLike) {
  return `<button class="like-btn ${liked ? "liked" : ""}" data-like="${postId}" ${canLike ? "" : "disabled"}
            aria-pressed="${liked}" aria-label="${liked ? "Unlike" : "Like"}" title="${canLike ? (liked ? "Unlike" : "Like") : "Students can like"}">
            ${icon(liked ? "heartFill" : "heart", 18)}<span>${likes}</span></button>`;
}

// Small square version used when picking contest entries.
export function miniCardHTML(post) {
  return `<div class="mini-card">${post.kind === "video" ? videoCardHTML(true) : mediaHTML(post)}</div>`;
}

export function awardCardHTML(a) {
  let visual;
  if (a.kind === "text") visual = textCardHTML(a.body ?? "", a.style);
  else if (a.kind === "video") visual = videoCardHTML();
  else visual = a.thumb_path
    ? `<div class="photo-wrap"><img src="${esc(publicUrl(a.thumb_path))}" alt="${esc(a.post_title)}" loading="lazy" decoding="async"></div>`
    : `<div class="photo-missing">${icon("image", 28)}</div>`;
  return `
    <article class="award">
      <div class="award-ribbon">🏆 ${esc(a.title)}<small>${new Date(a.awarded_at).toLocaleDateString(undefined, { month: "short", year: "numeric", day: "numeric" })}</small></div>
      ${a.kind === "video" && a.video_url ? `<a href="${esc(a.video_url)}" target="_blank" rel="noopener">${visual}</a>` : visual}
      <div class="post-info">
        <div class="post-text"><h3>${esc(a.post_title)}</h3>
          <span class="post-by">${a.artist ? `by ${esc(a.artist)}` : ""}${a.votes ? `${a.artist ? ", " : ""}${a.votes} ${a.votes === 1 ? "vote" : "votes"}` : ""}</span></div>
      </div>
    </article>`;
}

// ------------------------------------------------------------------
// Viewer (tap a post)
// ------------------------------------------------------------------

export function openViewer(post, { likes = 0, liked = false, canLike = false, awards = [], onLike } = {}) {
  let index = 0;
  const dlg = document.createElement("dialog");
  dlg.className = "viewer";
  document.body.appendChild(dlg);

  const draw = () => {
    let stage = "";
    let download = "";
    if (post.kind === "photo") {
      const m = post.media[index];
      stage = m ? `<img src="${esc(publicUrl(m.full_path))}" alt="${esc(post.title)}">` : "";
      if (post.media.length > 1) {
        stage += `
          <button class="viewer-nav prev" data-nav="-1" aria-label="Previous photo" ${index === 0 ? "disabled" : ""}>${icon("back", 22)}</button>
          <button class="viewer-nav next" data-nav="1" aria-label="Next photo" ${index === post.media.length - 1 ? "disabled" : ""}>${icon("next", 22)}</button>
          <span class="chip dark viewer-count">${index + 1} / ${post.media.length}</span>`;
      }
      download = `<button class="btn small" data-download>${icon("download", 16)} Download photo</button>`;
    } else if (post.kind === "text") {
      stage = textCardHTML(post.body, post.style, { full: true });
      download = `<button class="btn small" data-download>${icon("download", 16)} Save as image</button>
                  <button class="btn small ghost" data-copy>${icon("copy", 16)} Copy text</button>`;
    } else {
      stage = `<a href="${esc(post.video_url)}" target="_blank" rel="noopener" class="video-stage">${videoCardHTML()}</a>`;
      download = `<a class="btn small primary" href="${esc(post.video_url)}" target="_blank" rel="noopener">${icon("play", 16)} Open in Telegram</a>`;
    }

    dlg.innerHTML = `
      <div class="viewer-top">
        <button class="icon-btn" data-close aria-label="Close">${icon("x", 22)}</button>
      </div>
      <div class="viewer-stage ${post.kind}">${stage}</div>
      <div class="viewer-info">
        ${awards.length ? `<div class="post-badges">${awardBadgesHTML(awards)}</div>` : ""}
        <div class="post-row">
          <div class="post-text">
            <h2>${esc(post.title)}</h2>
            <span class="post-by">${post.artist ? `by ${esc(post.artist)}, ` : ""}${formatDate(post.created_at)}</span>
          </div>
          ${likeButtonHTML(post.id, likes, liked, canLike)}
        </div>
        ${post.caption ? `<p class="viewer-caption">${esc(post.caption).replace(/\n/g, "<br>")}</p>` : ""}
        <div class="form-actions" style="margin-top:.8rem">${download}</div>
      </div>`;
  };
  draw();
  dlg.showModal();

  dlg.addEventListener("close", () => dlg.remove());
  dlg.addEventListener("click", async (e) => {
    if (e.target === dlg || e.target.closest("[data-close]")) return dlg.close();
    const nav = e.target.closest("[data-nav]");
    if (nav) { index = Math.max(0, Math.min(post.media.length - 1, index + Number(nav.dataset.nav))); return draw(); }

    if (e.target.closest("[data-like]") && onLike) {
      const res = await onLike(post.id);
      if (res) { likes = res.likes; liked = res.liked; draw(); }
      return;
    }
    const dl = e.target.closest("[data-download]");
    if (dl) {
      dl.disabled = true;
      try {
        if (post.kind === "photo") {
          const m = post.media[index];
          const ext = m.full_path.split(".").pop();
          await downloadUrl(publicUrl(m.full_path), `${safeFileName(post.title)}${post.media.length > 1 ? `-${index + 1}` : ""}.${ext}`);
        } else {
          saveBlob(await textToImage(post), `${safeFileName(post.title)}.png`);
        }
        toast("Saved to your downloads");
      } catch {
        toast("Download failed. Check your connection.", "error");
      } finally { dl.disabled = false; }
    }
    if (e.target.closest("[data-copy]")) {
      try { await navigator.clipboard.writeText(`${post.title}\n\n${post.body}\n\n— ${post.artist}`); toast("Text copied"); }
      catch { toast("Couldn't copy on this device", "error"); }
    }
  });

  // Swipe between photos on phones.
  let startX = null;
  dlg.addEventListener("touchstart", (e) => { startX = e.touches[0].clientX; }, { passive: true });
  dlg.addEventListener("touchend", (e) => {
    if (startX === null || post.kind !== "photo" || post.media.length < 2) return;
    const dx = e.changedTouches[0].clientX - startX;
    if (Math.abs(dx) > 50) { index = Math.max(0, Math.min(post.media.length - 1, index + (dx < 0 ? 1 : -1))); draw(); }
    startX = null;
  });
  dlg.addEventListener("keydown", (e) => {
    if (post.kind !== "photo") return;
    if (e.key === "ArrowRight" && index < post.media.length - 1) { index++; draw(); }
    if (e.key === "ArrowLeft" && index > 0) { index--; draw(); }
  });
  return dlg;
}

// ------------------------------------------------------------------
// Save a text piece as a picture (made on the phone, nothing stored)
// ------------------------------------------------------------------

export async function textToImage(post, clubName = "") {
  const s = cleanStyle(post.style);
  const bg = TEXT_BACKGROUNDS[s.bg], font = TEXT_FONTS[s.font];
  const W = 1080, H = 1350, pad = 110;
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d");

  const grad = ctx.createLinearGradient(0, 0, W, H);
  bg.stops.forEach((c, i) => grad.addColorStop(bg.stops.length === 1 ? 0 : i / (bg.stops.length - 1), c));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  try { await document.fonts?.ready; } catch { /* ignore */ }

  const text = font.upper ? post.body.toUpperCase() : post.body;
  const maxW = W - pad * 2, maxH = H - pad * 2 - 160;
  let size = 76, lines = [];
  // Shrink the font until the text fits.
  for (; size >= 22; size -= 2) {
    ctx.font = `${font.weight} ${size}px ${font.canvas}`;
    lines = wrap(ctx, text, maxW);
    if (lines.length * size * 1.35 <= maxH) break;
  }
  const lh = size * 1.35;
  let y = pad + (maxH - lines.length * lh) / 2 + size;
  ctx.fillStyle = bg.ink;
  ctx.textAlign = s.align === "left" ? "left" : "center";
  const x = s.align === "left" ? pad : W / 2;
  for (const line of lines) { ctx.fillText(line, x, y); y += lh; }

  ctx.globalAlpha = 0.85;
  ctx.textAlign = "left";
  ctx.font = `700 34px 'Bricolage Grotesque', Figtree, sans-serif`;
  ctx.fillText(post.title, pad, H - pad - 40);
  ctx.globalAlpha = 0.65;
  ctx.font = `500 28px Figtree, system-ui, sans-serif`;
  ctx.fillText([post.artist, clubName || "Kallamino Clubs"].filter(Boolean).join(" · "), pad, H - pad + 4);

  return new Promise((r) => canvas.toBlob(r, "image/png"));
}

function wrap(ctx, text, maxW) {
  const out = [];
  for (const para of text.split("\n")) {
    if (!para.trim()) { out.push(""); continue; }
    let line = "";
    for (const word of para.split(/\s+/)) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxW && line) { out.push(line); line = word; }
      else line = test;
    }
    out.push(line);
  }
  return out;
}

// ------------------------------------------------------------------
// Contests
// ------------------------------------------------------------------

export function timeLeft(iso) {
  const ms = new Date(iso) - Date.now();
  if (ms <= 0) return "Voting ended";
  const d = Math.floor(ms / 864e5), h = Math.floor((ms % 864e5) / 36e5), m = Math.floor((ms % 36e5) / 6e4);
  if (d > 0) return `Ends in ${d}d ${h}h`;
  if (h > 0) return `Ends in ${h}h ${m}m`;
  return `Ends in ${Math.max(1, m)} min`;
}

export const CONTEST_KINDS = {
  any: { label: "Images and writing", icon: "trophy" },
  photo: { label: "Images", icon: "image" },
  text: { label: "Writing", icon: "pen" },
};

// results: Map(postId -> votes) or null when hidden
export function contestHTML(contest, posts, { myVote = null, canVote = false, results = null, voters = 0, adminControls = "" } = {}) {
  const open = new Date(contest.ends_at) > Date.now();
  const total = results ? [...results.values()].reduce((a, b) => a + b, 0) : 0;
  const top = results ? Math.max(0, ...results.values()) : 0;
  const kind = CONTEST_KINDS[contest.entry_kind] ?? CONTEST_KINDS.any;
  // Show results largest first once they're visible.
  const ordered = results ? [...posts].sort((a, b) => (results.get(b.id) ?? 0) - (results.get(a.id) ?? 0)) : posts;

  const entries = ordered.map((p) => {
    const votes = results?.get(p.id) ?? 0;
    const pct = total ? Math.round((votes / total) * 100) : 0;
    const won = !open && results && votes === top && top > 0;
    return `
      <div class="entry ${myVote === p.id ? "mine" : ""} ${won ? "won" : ""}" data-entry="${p.id}">
        <button class="entry-media" data-open="${p.id}" aria-label="Open ${esc(p.title)}">${miniCardHTML(p)}</button>
        <div class="entry-info">
          <div class="entry-top">
            <div>
              <strong>${won ? "🏆 " : ""}${esc(p.title)}</strong>
              ${p.artist ? `<span class="by">by ${esc(p.artist)}</span>` : ""}
            </div>
            ${results ? `<span class="entry-pct">${pct}%</span>` : ""}
          </div>
          ${results ? `<div class="bar" role="img" aria-label="${pct} percent"><i style="--w:${pct}%"></i></div>
            <span class="votes-line">${votes} ${votes === 1 ? "vote" : "votes"}</span>` : ""}
          ${open && canVote ? `<button class="btn small ${myVote === p.id ? "primary" : ""}" data-vote="${p.id}" data-contest="${contest.id}">
              ${myVote === p.id ? `${icon("check", 15)} Your vote` : "Vote for this"}</button>` : ""}
        </div>
      </div>`;
  }).join("");

  const note = open
    ? (results ? "Live results, only you can see these." : "Results appear when voting ends.")
    : "Winners are kept in the Collection.";

  return `
    <article class="panel contest" data-contest-card="${contest.id}">
      <div class="contest-head">
        <div>
          <span class="contest-kind">${icon(kind.icon, 14)} ${kind.label}</span>
          <h2>${esc(contest.title)}</h2>
          ${contest.description ? `<p class="muted small" style="margin:.3rem 0 0">${esc(contest.description)}</p>` : ""}
        </div>
      </div>
      <div class="contest-meta">
        <span class="countdown ${open ? "" : "done"}">${icon(open ? "clock" : "check", 14)} ${open ? timeLeft(contest.ends_at) : "Voting closed"}</span>
        <span class="chip">${voters} ${voters === 1 ? "vote" : "votes"} cast</span>
      </div>
      <div class="entries">${entries || '<p class="empty">No entries.</p>'}</div>
      <p class="muted small" style="margin:.8rem 0 0">${note}</p>
      ${adminControls}
    </article>`;
}
