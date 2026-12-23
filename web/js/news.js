// Kallamino News: newspaper front page, story cards, article text.
import { esc, emptyHTML } from "./core.js";
import { publicUrl } from "./media.js";

// Article "channels": the same system powers Kallamino News and the
// heritage stories. Add a channel here + in SQL to make another one.
export const CHANNELS = {
  news: { name: "Kallamino News", tagline: "" },
  heritage: { name: "ዓድኻ ፍለጥ", tagline: "Know your country" },
};
export const NEWS_NAME = CHANNELS.news.name;
export const channelName = (ch) => (CHANNELS[ch] ?? CHANNELS.news).name;
export const SECTION_SUGGESTIONS = ["School", "Clubs", "Sport", "Events", "Arts", "Science", "Opinion", "Interviews"];

export function newsDate(iso, { long = false } = {}) {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, long
    ? { weekday: "long", day: "numeric", month: "long", year: "numeric" }
    : { day: "numeric", month: "short", year: "numeric" });
}

export function readingMinutes(text) {
  return Math.max(1, Math.round((text || "").trim().split(/\s+/).length / 200));
}

// ------------------------------------------------------------------
// Article text: a small, safe formatting language.
//   ## Heading      > Quote      - list item
//   **bold**   *italic*   [link text](https://...)
// Everything is escaped first, so no HTML can be injected.
// ------------------------------------------------------------------
function inline(text) {
  return text
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
}

export function renderArticle(body) {
  const blocks = esc(body || "").replace(/\r/g, "").split(/\n{2,}/);
  return blocks.map((block) => {
    const b = block.trim();
    if (!b) return "";
    if (b.startsWith("## ")) return `<h2>${inline(b.slice(3))}</h2>`;
    if (b.startsWith("&gt; ")) return `<blockquote>${inline(b.replace(/^&gt; ?/gm, "")).replace(/\n/g, "<br>")}</blockquote>`;
    if (/^- /.test(b)) return `<ul>${b.split("\n").map((l) => `<li>${inline(l.replace(/^- /, ""))}</li>`).join("")}</ul>`;
    return `<p>${inline(b).replace(/\n/g, "<br>")}</p>`;
  }).join("");
}

// Plain text version for previews.
export function plainText(body) {
  return (body || "").replace(/^##\s|^>\s|^-\s/gm, "").replace(/\*\*|\*/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
}

// ------------------------------------------------------------------
// Pieces
// ------------------------------------------------------------------
export function mastheadHTML({ clubName = "", small = false, channel = "news" } = {}) {
  const ch = CHANNELS[channel] ?? CHANNELS.news;
  if (small) {
    return `<div class="news-strip-head"><h2 class="paper-name">${esc(ch.name)}</h2></div>`;
  }
  return `
    <header class="masthead">
      <h2 class="paper-name">${esc(ch.name)}</h2>
      <div class="dateline">
        ${ch.tagline ? `<span>${esc(ch.tagline)}</span>` : ""}
        <span>${newsDate(new Date().toISOString(), { long: true })}</span>
        ${clubName ? `<span>By the ${esc(clubName)}</span>` : ""}
      </div>
      <div class="tibeb" aria-hidden="true"></div>
    </header>`;
}

function bylineHTML(a) {
  return `<div class="byline">
    ${a.byline ? `<span>By <b>${esc(a.byline)}</b></span>` : ""}
    <time datetime="${esc(a.published_at)}">${newsDate(a.published_at)}</time>
    <span>${readingMinutes(a.body)} min read</span>
  </div>`;
}

const articleHref = (a) => `news.html?id=${a.id}`;

export function leadStoryHTML(a) {
  return `
    <a class="lead-story" href="${articleHref(a)}">
      ${a.cover_path ? `<div class="cover"><img src="${esc(publicUrl(a.cover_path))}" alt="${esc(a.cover_caption || a.headline)}" decoding="async"></div>` : ""}
      <div>
        <span class="kicker">${esc(a.section)}</span>
        <h2>${esc(a.headline)}</h2>
        ${a.summary ? `<p class="standfirst">${esc(a.summary)}</p>` : ""}
        ${bylineHTML(a)}
      </div>
    </a>`;
}

export function storyHTML(a) {
  const summary = a.summary || plainText(a.body).slice(0, 180);
  return `
    <a class="story ${a.cover_thumb_path ? "" : "no-photo"}" href="${articleHref(a)}">
      <div>
        <span class="kicker">${esc(a.section)}</span>
        <h3>${esc(a.headline)}</h3>
        <p>${esc(summary)}</p>
        <div class="byline"><time datetime="${esc(a.published_at)}">${newsDate(a.published_at)}</time><span>${readingMinutes(a.body)} min read</span></div>
      </div>
      ${a.cover_thumb_path ? `<div class="story-thumb"><img src="${esc(publicUrl(a.cover_thumb_path))}" alt="" loading="lazy" decoding="async"></div>` : ""}
    </a>`;
}

// Featured story first, then newest.
export function orderStories(list) {
  return [...list].sort((x, y) => (y.featured - x.featured) || (new Date(y.published_at) - new Date(x.published_at)));
}

export function frontPageHTML(articles) {
  if (!articles.length) return emptyHTML("No stories yet. The first edition is on its way.");
  const [lead, ...rest] = orderStories(articles);
  return `
    <div class="front">
      ${leadStoryHTML(lead)}
      <div class="stories">${rest.slice(0, 12).map(storyHTML).join("") || '<p class="muted small">More stories soon.</p>'}</div>
    </div>`;
}

export function articlePageHTML(a, clubName = "") {
  return `
    <article class="article">
      <div class="article-head">
        <span class="kicker">${esc(a.section)}</span>
        <h1>${esc(a.headline)}</h1>
        ${a.summary ? `<p class="standfirst">${esc(a.summary)}</p>` : ""}
        <div class="byline">
          ${a.byline ? `<span>By <b>${esc(a.byline)}</b></span>` : ""}
          ${clubName ? `<span>${esc(clubName)}</span>` : ""}
          <time datetime="${esc(a.published_at)}">${newsDate(a.published_at, { long: true })}</time>
          <span>${readingMinutes(a.body)} min read</span>
        </div>
      </div>
      ${a.cover_path ? `
        <figure class="figure">
          <div class="frame"><img src="${esc(publicUrl(a.cover_path))}" alt="${esc(a.cover_caption || a.headline)}" decoding="async"
            ${a.cover_width && a.cover_height ? `style="aspect-ratio:${a.cover_width}/${a.cover_height}"` : ""}></div>
          ${a.cover_caption ? `<figcaption>${esc(a.cover_caption)}</figcaption>` : ""}
        </figure>` : ""}
      <div class="article-body">${renderArticle(a.body)}</div>
    </article>`;
}
