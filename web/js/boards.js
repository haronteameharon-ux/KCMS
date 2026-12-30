// Pages where students write and the club admin checks before the school
// sees it: ideas (with polls and comments), discoveries, ethical
// experiences, funny mistakes and the library.
import { banBtn } from "./safety.js";
import { sb, $, $$, isExplorer, esc, icon, toast, showError, emptyHTML, timeAgo } from "./core.js";
import { publicUrl, remove } from "./media.js";
import {
  nl, isStudent, plural, isOpen, headHTML, pillsHTML, panelEmpty, nameOf, formDialog, must, act, fail, report, photoDialog, timeChip, dbMessage, showsAtOnce, isTimed, publicAt, clock, release, reloadAt,
} from "./kit.js";

export const STAGES = { "": "", planned: "Planned", doing: "Being done", done: "Done" };
export const VALUES = [["honesty", "Honesty"], ["respect", "Respect"], ["fairness", "Fairness"], ["courage", "Courage"], ["responsibility", "Responsibility"], ["kindness", "Kindness"]];
export const FINDS = [["plant", "Plant"], ["animal", "Animal or insect"], ["rock", "Rock or soil"], ["place", "Place"], ["invention", "Invention"], ["other", "Something else"]];
export const LIB_TYPES = [["book", "Book"], ["text", "Text"], ["quote", "Quote"], ["own", "My own writing"]];
export const labelOf = (list, k) => list.find(([x]) => x === k)?.[1] ?? "";

// What differs between the boards.
export const BOARDS = {
  idea: {
    tab: "ideas", title: "Ideas & polls", heart: "Support", heartIcon: "arrowUp", comments: true, button: "Share an idea",
    intro: { "civics-ethics": "Say what would make life at school better. Support the ideas you agree with; the club takes the strongest ones to the school.",
      "young-explorer": "Where should the club explore next? Share a place or a plan, and like or dislike the others.",
      "science-innovation": "Got a plan for something new? Share it, let others improve it, and vote in the polls." },
    introAny: "Share ideas for the club and the school, support the ones you like, and vote in polls.",
    empty: "No ideas yet. Yours could be the first.",
    fields: () => [
      { name: "title", label: "Your idea in one line", max: 120, required: true, minLength: 4, placeholder: "A homework corner in the library" },
      { name: "body", label: "Tell us more", type: "textarea", max: 4000, placeholder: "Why is it needed? How could it work?" },
      { name: "anonymous", type: "check", label: "Hide my name", hint: "Students can't see your name." }],
  },
  discovery: {
    tab: "discoveries", title: "Discoveries", heart: "Wow", heartIcon: "star", comments: true, button: "Post a discovery", photo: true,
    introAny: "Things students found: a plant, an insect, a rock, a place, an invention. One photo and what you noticed.",
    empty: "No discoveries yet. Look around you, take a photo and post the first one.",
    fields: () => [
      { name: "photo", label: "Photo", type: "photo", required: true, hint: "Don't photograph people without asking." },
      { name: "title", label: "What is it?", max: 120, required: true, minLength: 3, placeholder: "A weaver bird's nest" },
      { name: "x_type", label: "Type", type: "select", options: FINDS, half: true },
      { name: "x_place", label: "Where?", max: 80, half: true, placeholder: "Behind the gym" },
      { name: "body", label: "What did you notice?", type: "textarea", max: 4000, required: true, minLength: 10, placeholder: "Its shape, colour, sound, what it was doing…" }],
  },
  ethics: {
    tab: "ethics", title: "Ethical experiences", heart: "Respect", heartIcon: "heart", button: "Share an experience",
    introAny: "Real moments when someone at school did the right thing, or found it hard to. Please don't write other people's names.",
    empty: "No stories yet. Think of a time someone was honest when it was not easy.",
    fields: () => [
      { name: "title", label: "Title", max: 120, required: true, minLength: 3, placeholder: "The phone on the bus" },
      { name: "x_value", label: "What is it about?", type: "select", options: VALUES },
      { name: "body", label: "What happened, and what did you learn?", type: "textarea", rows: 6, max: 4000, required: true, minLength: 20 },
      { name: "anonymous", type: "check", value: true, label: "Hide my name", hint: "Students can't see your name." }],
  },
  mistake: {
    tab: "mistakes", title: "Funny mistakes", heart: "Ha ha", heartIcon: "smile", button: "Share a mistake",
    introAny: "Everyone who learns a language makes mistakes, and some are very funny. Share yours, and we all learn the right way. A new one shows up after about 5 minutes.",
    empty: "No mistakes yet, and we don't believe it. Share one of yours.",
    fields: () => [
      { name: "x_said", label: "What I said or wrote", max: 300, required: true, minLength: 2, placeholder: "I am very boring in this class" },
      { name: "x_meant", label: "What I meant", max: 300, required: true, minLength: 2, placeholder: "I am very bored in this class" },
      { name: "body", label: "What happened?", type: "textarea", max: 4000, placeholder: "My teacher smiled and said…" },
      { name: "anonymous", type: "check", label: "Hide my name", hint: "Students can't see your name." }],
  },
  library: {
    tab: "library", title: "Library", heart: "Like", heartIcon: "heart", button: "Share something",
    introAny: "Books worth reading, texts and quotes we love, and our own writing in English.",
    empty: "The shelf is empty. Which book would you tell a friend to read?",
    fields: () => [
      { name: "x_type", label: "I'm sharing", type: "select", options: LIB_TYPES, half: true },
      { name: "x_author", label: "Written by", max: 80, half: true, placeholder: "Leave empty if it's yours" },
      { name: "title", label: "Title", max: 120, required: true, minLength: 2 },
      { name: "body", label: "Text", type: "textarea", rows: 7, max: 4000, required: true, minLength: 5, hint: "For a book, say what it's about and why you liked it. From someone else's text, copy only a few lines and name the writer." }],
  },
};
export const boardByTab = (tab) => Object.entries(BOARDS).find(([, b]) => b.tab === tab)?.[0];

const splitExtra = (values) => {
  const row = { extra: {} };
  for (const [k, v] of Object.entries(values)) (k.startsWith("x_") ? (row.extra[k.slice(2)] = v) : (row[k] = v));
  return row;
};
export async function sendPost(club, kind, values, refId = null) {
  const row = { ...splitExtra(values), club_id: club.id, kind };
  if (refId !== null) row.ref_id = refId;
  await must(sb.from("club_posts").insert(row));
}

export const heartBtn = (p, b, canHeart) => {
  const label = `${icon(p.hearted && b.heartIcon === "heart" ? "heartFill" : b.heartIcon, 16)} ${b.heart}${Number(p.hearts) ? ` <b>${p.hearts}</b>` : ""}`;
  return canHeart ? `<button type="button" class="k-heart ${p.hearted ? "on" : ""}" data-heart="${p.id}" aria-pressed="${!!p.hearted}">${label}</button>`
    : `<span class="k-heart still">${label}</span>`;
};
// Exploration ideas: like or dislike, one choice each. Only the counts show.
export const reactHTML = (p, on) => [["like", "thumbUp", "Like", p.hearted, p.hearts], ["dislike", "thumbDown", "Dislike", p.disliked, p.dislikes]].map(([k, ic, label, mine, n]) => (on
  ? `<button type="button" class="k-heart ${mine ? "on" : ""}" data-react="${p.id}:${k}" aria-pressed="${!!mine}">${icon(ic, 16)} ${label} <b>${n}</b></button>` : `<span class="k-heart still">${icon(ic, 16)} ${label} <b>${n}</b></span>`)).join("");
export async function addDislikes(club, posts) {
  const { data } = await sb.rpc("dislikes_list", { cid: club.id }), by = new Map((data ?? []).map((d) => [d.post_id, d]));
  for (const p of posts) { p.hearts = Number(p.hearts); p.dislikes = Number(by.get(p.id)?.dislikes ?? 0); p.disliked = !!by.get(p.id)?.mine; p.react = true; }
}
async function react(btn, posts) {
  const [id, k] = btn.dataset.react.split(":"), p = posts.find((x) => x.id === Number(id)); if (!p || p.busy) return;
  p.busy = true;
  const old = { hearted: p.hearted, hearts: p.hearts, disliked: p.disliked, dislikes: p.dislikes }, to = (k === "like" ? p.hearted : p.disliked) ? null : k;
  const paint = () => $$(`[data-react="${p.id}:like"]`).forEach((b) => { b.nextElementSibling.remove(); b.outerHTML = reactHTML(p, true); });
  p.hearts += (to === "like") - !!p.hearted; p.dislikes += (to === "dislike") - !!p.disliked; p.hearted = to === "like"; p.disliked = to === "dislike"; paint();
  const { error } = await sb.rpc("post_react", { pid: p.id, p_choice: to });
  p.busy = false;
  if (error) { Object.assign(p, old); paint(); fail(error); }
}
// Flip a heart on the screen first, undo if it fails.
export async function toggleHeart(btn, posts, b, profile) {
  const p = posts.find((x) => x.id === Number(btn.dataset.heart));
  if (!p || p.busy) return;
  p.busy = true;
  const flip = () => { p.hearted = !p.hearted; p.hearts = Number(p.hearts) + (p.hearted ? 1 : -1); $$(`[data-heart="${p.id}"]`).forEach((x) => { x.outerHTML = heartBtn(p, b, true); }); };
  flip();
  const { error } = p.hearted
    ? await sb.from("club_post_hearts").insert({ post_id: p.id })
    : await sb.from("club_post_hearts").delete().eq("post_id", p.id).eq("user_id", profile.id);
  p.busy = false;
  if (error && error.code !== "23505") { flip(); fail(error); }
}

const stageChip = (s) => (s ? `<span class="chip ${s === "done" ? "ok" : "gold"}">${STAGES[s]}</span>` : "");
const byLine = (p) => `<p class="k-by">${nameOf(p)} · ${timeAgo(p.created_at)}</p>`;
const replyHTML = (p) => (p.reply ? `<div class="private-reply public"><small>The club's answer</small>${nl(p.reply)}</div>` : "");
const more = (text, id, n = 260) => (text.length > n ? `${nl(text.slice(0, n).replace(/\s+\S*$/, ""))}… <button type="button" class="link-btn k-more" data-read="${id}">Read more</button>` : nl(text));

export function cardHTML(p, kind, { canHeart = false, full = false, canReport = false } = {}) {
  const b = BOARDS[kind];
  const foot = `<div class="k-foot">${p.react ? reactHTML(p, canHeart) : heartBtn(p, b, canHeart)}
    ${b.comments && !full ? `<button type="button" class="k-heart" data-read="${p.id}">${icon("chat", 16)} ${Number(p.comments) ? plural(p.comments, "comment") : "Comment"}</button>` : ""}
    ${p.mine ? `<button type="button" class="icon-btn danger" data-del-post="${p.id}" title="Delete" aria-label="Delete your post">${icon("trash", 16)}</button>` : canReport ? `<button type="button" class="icon-btn" data-rep-post="${p.id}" title="Report" aria-label="Report this post">${icon("flag", 16)}</button>` : ""}</div>`;
  const body = full ? nl(p.body) : more(p.body, p.id);
  if (kind === "mistake") return `
    <article class="panel k-card k-mistake">
      <p class="k-said"><span>Said</span><del>${esc(p.extra.said)}</del></p>
      <p class="k-meant"><span>Meant</span><strong>${esc(p.extra.meant)}</strong></p>
      ${p.body ? `<p class="k-body">${body}</p>` : ""}${byLine(p)}${foot}
    </article>`;
  if (kind === "library") return `
    <article class="panel k-card k-lib ${p.extra.type}">
      <div class="k-lib-top"><div><span class="chip">${esc(labelOf(LIB_TYPES, p.extra.type))}</span><h3>${esc(p.title)}</h3>${p.extra.author ? `<p class="muted small" style="margin:0">by ${esc(p.extra.author)}</p>` : ""}</div></div>
      <${p.extra.type === "quote" ? "blockquote" : "p"} class="k-body k-read">${body}</${p.extra.type === "quote" ? "blockquote" : "p"}>${byLine(p)}${foot}
    </article>`;
  return `
    <article class="panel k-card ${p.featured ? "is-featured" : ""}">
      ${p.photo_thumb_path ? `<button type="button" class="k-photo-big" data-photo="${esc(p.photo_path)}" aria-label="Open the photo"><img src="${esc(publicUrl(p.photo_thumb_path))}" alt="${esc(p.title)}" loading="lazy" decoding="async"></button>` : ""}
      <div class="k-chips">${p.featured ? `<span class="chip gold">${icon("star", 13)} Picked by the club</span>` : ""}${stageChip(p.stage)}
        ${p.extra.type ? `<span class="chip">${esc(labelOf(FINDS, p.extra.type))}</span>` : ""}${p.extra.value ? `<span class="chip feature">${esc(labelOf(VALUES, p.extra.value))}</span>` : ""}
        ${p.extra.place ? `<span class="chip">${icon("pin", 12)} ${esc(p.extra.place)}</span>` : ""}</div>
      <h3>${esc(p.title)}</h3>
      ${p.body ? `<p class="k-body">${body}</p>` : ""}${full ? replyHTML(p) : p.reply ? replyHTML({ reply: p.reply.length > 160 ? `${p.reply.slice(0, 160)}…` : p.reply }) : ""}
      ${byLine(p)}${foot}
    </article>`;
}

// My posts that aren't public (waiting or turned down).
export function mineHTML(list, label, live = false, timed = false) {
  const show = list.filter((p) => p.status !== "approved");
  if (!show.length) return "";
  return `<section class="panel k-mine"><div class="panel-head" style="margin-bottom:.2rem"><h2>${live && show.every((p) => p.status === "rejected") ? "Taken down" : "Waiting to be checked"}</h2></div>
    <div class="list">${show.map((p) => `<div class="row-item"><div class="who-col"><strong>${esc(p.title || p.extra?.said || p.body)}</strong>
      <span>${p.status === "pending" ? timed ? `Everyone sees it from ${clock(publicAt(p.created_at))}, unless the admin says no.` : `Sent ${timeAgo(p.created_at)}. The admin checks each ${label} before others see it.` : `${live ? "The admin took it down" : "Not approved"}${p.admin_note ? `: ${esc(p.admin_note)}` : "."}`}</span></div>
      <div class="actions"><span class="chip ${p.status === "pending" ? "pending" : "off"}">${p.status === "pending" ? "Waiting" : live ? "Taken down" : "Not approved"}</span>
        <button type="button" class="icon-btn danger" data-del-post="${p.id}" title="Delete" aria-label="Delete">${icon("trash", 16)}</button></div></div>`).join("")}</div></section>`;
}
export async function deletePost(id, btn, then) {
  if (!confirm("Delete this? It can't be brought back.")) return;
  btn.disabled = true;
  try {
    const files = await must(sb.rpc("post_delete", { pid: id }));
    if (files?.length) await remove(files).catch(() => {});
    toast("Deleted");
    then();
  } catch (err) { btn.disabled = false; fail(err); }
}

// ------------------------------------------------------------------
// The board page
// ------------------------------------------------------------------
const sortBy = {}, filterBy = {};
export async function showBoard(body, ctx, kind) {
  const { club, profile } = ctx, explorer = kind === "idea" && isExplorer(club), student = isStudent(profile), live = showsAtOnce(club, kind), timed = isTimed(kind);
  const b = explorer ? { ...BOARDS.idea, title: "Exploration ideas" } : BOARDS[kind];
  body.innerHTML = `<p class="loading">Loading…</p>`;
  if (timed) await release();
  const [fRes, mRes, pRes] = await Promise.all([
    sb.rpc("posts_feed", { cid: club.id, p_kind: kind }),
    student ? sb.rpc("my_posts", { cid: club.id, p_kind: kind }) : { data: [] },
    kind === "idea" && !explorer ? sb.rpc("polls_feed", { cid: club.id }) : { data: [] },
  ]);
  if (fRes.error) { body.innerHTML = panelEmpty("Could not load this page."); return showError(fRes.error, "Could not load this page."); }
  const posts = fRes.data ?? [], mine = mRes.data ?? [], polls = pRes.data ?? [];
  if (explorer) await addDislikes(club, posts);
  const reload = () => showBoard(body, ctx, kind);
  const typeKey = { library: "type", discovery: "type", ethics: "value" }[kind], typeList = { library: LIB_TYPES, discovery: FINDS, ethics: VALUES }[kind];
  sortBy[kind] ??= kind === "idea" ? "top" : "new";

  const listHTML = () => {
    const used = typeKey ? typeList.filter(([k]) => posts.some((p) => p.extra[typeKey] === k)) : [];
    const f = used.some(([k]) => k === filterBy[kind]) ? filterBy[kind] : "all";
    let shown = f === "all" ? posts : posts.filter((p) => p.extra[typeKey] === f);
    if (sortBy[kind] === "top") shown = [...shown].sort((x, y) => y.featured - x.featured || y.hearts - x.hearts || (x.dislikes ?? 0) - (y.dislikes ?? 0) || new Date(y.created_at) - new Date(x.created_at));
    return `${posts.length > 1 ? `<div class="k-bar">
        ${pillsHTML("sort", [["top", kind === "idea" && !explorer ? "Most supported" : "Most liked"], ["new", "Newest"]], sortBy[kind], "Sort")}
        ${used.length > 1 ? pillsHTML("ftype", [["all", "All"], ...used], f, "Type") : ""}</div>` : ""}
      ${shown.length ? `<div class="k-grid ${kind}">${shown.map((p) => cardHTML(p, kind, { canHeart: student, canReport: student && (live || timed) })).join("")}</div>` : panelEmpty(b.empty)}`;
  };
  body.innerHTML = `
    ${headHTML(b.title, b.intro?.[club.slug] ?? b.introAny, student ? `<button type="button" class="btn primary" data-new>${icon("plus", 17)} ${b.button}</button>` : "")}
    <div class="stack">
      ${polls.length ? `<section class="k-polls">${polls.filter((p) => isOpen(p.closes_at)).map((p) => pollHTML(p, student)).join("")}
        ${polls.some((p) => !isOpen(p.closes_at)) ? `<details class="k-old"><summary>Finished polls (${polls.filter((p) => !isOpen(p.closes_at)).length})</summary>${polls.filter((p) => !isOpen(p.closes_at)).map((p) => pollHTML(p, false)).join("")}</details>` : ""}</section>` : ""}
      ${mineHTML(mine, { idea: "idea", discovery: "discovery", ethics: "story", mistake: "mistake", library: "post" }[kind], live, timed)}
      <div data-list>${listHTML()}</div>
    </div>`;

  if (timed) reloadAt(body, mine.filter((p) => p.status === "pending").map((p) => p.created_at), () => { if ($("[data-list]", body)) reload(); });
  const openPost = (id) => {
    const p = posts.find((x) => x.id === id);
    if (p) postDialog(p, kind, ctx, posts, reload);
  };
  body.onclick = async (e) => {
    const t = (s) => e.target.closest(s);
    if (t("[data-new]")) {
      return formDialog({
        title: b.button, submitLabel: live ? "Post" : "Send", club, profile, photoPrefix: kind, fields: b.fields(),
        intro: live ? "Everyone can see it at once. The club admin can see who wrote it, take it down, and ban a student who breaks the rules." : timed ? "The club admin has 5 minutes to look at it. After that everyone can see it. A student who breaks the rules can be banned from the club." : "The club admin checks it first, then everyone can see it.",
        onSubmit: async (v) => { await sendPost(club, kind, v); toast(live ? "Posted. Everyone can see it now." : timed ? "Sent. Everyone sees it in 5 minutes, unless the admin says no." : "Sent. You'll get a notification when it's approved."); reload(); },
      });
    }
    if (t("[data-sort]")) { sortBy[kind] = t("[data-sort]").dataset.sort; $("[data-list]", body).innerHTML = listHTML(); return; }
    if (t("[data-ftype]")) { filterBy[kind] = t("[data-ftype]").dataset.ftype; $("[data-list]", body).innerHTML = listHTML(); return; }
    if (t("[data-heart]")) return student ? toggleHeart(t("[data-heart]"), posts, b, profile) : undefined;
    if (t("[data-react]")) return react(t("[data-react]"), posts);
    if (t("[data-photo]")) return photoDialog(t("[data-photo]").dataset.photo);
    if (t("[data-read]")) return openPost(Number(t("[data-read]").dataset.read));
    if (t("[data-rep-post]")) return report("post", Number(t("[data-rep-post]").dataset.repPost), t("[data-rep-post]"));
    if (t("[data-del-post]")) return deletePost(Number(t("[data-del-post]").dataset.delPost), t("[data-del-post]"), reload);
    const v = t("[data-pollv]");
    if (v) {
      const [pid, choice] = v.dataset.pollv.split(":").map(Number);
      return act(v, async () => { await must(sb.rpc("poll_vote", { pid, p_choice: choice })); await reload(); }, "Vote saved");
    }
  };
}

function pollHTML(p, canVote) {
  const open = isOpen(p.closes_at), total = Number(p.total), voted = p.my_choice !== null;
  const best = p.counts ? Math.max(...p.counts.map(Number)) : 0;
  return `<article class="panel k-poll">
    <div class="k-chips"><span class="chip feature">Poll</span>${timeChip(p.closes_at)}</div>
    <h3>${esc(p.question)}</h3>
    <div class="k-opts">${p.options.map((o, i) => {
      const n = Number(p.counts?.[i] ?? 0), pct = total ? Math.round((n / total) * 100) : 0;
      const inner = `<span class="k-opt-text">${voted && p.my_choice === i ? `${icon("check", 15)} ` : ""}${esc(o)}</span>${p.counts ? `<b>${pct}%</b>` : ""}`;
      const cls = `k-opt ${p.counts ? "counted" : ""} ${p.my_choice === i ? "mine" : ""} ${!open && best && n === best ? "win" : ""}`;
      return canVote && open ? `<button type="button" class="${cls}" style="--w:${p.counts ? pct : 0}%" data-pollv="${p.id}:${i}" aria-pressed="${p.my_choice === i}">${inner}</button>`
        : `<div class="${cls}" style="--w:${p.counts ? pct : 0}%">${inner}</div>`;
    }).join("")}</div>
    <p class="muted small" style="margin:.5rem 0 0">${plural(total, "vote")}${open ? (voted ? ". You can change your vote until it closes." : canVote ? ". Results show after you vote." : "") : ". Voting is over."}</p>
  </article>`;
}

// ------------------------------------------------------------------
// One post, full, with its comments
// ------------------------------------------------------------------
async function postDialog(p, kind, { club, profile }, posts, reload) {
  const b = p.react ? { ...BOARDS.idea, title: "Exploration ideas" } : BOARDS[kind], student = isStudent(profile);
  const dlg = document.createElement("dialog");
  dlg.className = "dialog k-post-dialog";
  const canWrite = b.comments && student;
  dlg.innerHTML = `
    <div class="dialog-head"><h2>${esc(b.title)}</h2><button type="button" class="icon-btn" data-close aria-label="Close">${icon("x")}</button></div>
    ${cardHTML(p, kind, { canHeart: student, full: true, canReport: student && (showsAtOnce(club, kind) || isTimed(kind)) })}
    ${b.comments ? `<section class="k-comments"><h3>Comments</h3><div data-comments><p class="loading">Loading…</p></div>
      ${canWrite ? `<form data-cform novalidate><label class="sr-only" for="k-c">Your comment</label><textarea id="k-c" name="c" maxlength="500" placeholder="Write something helpful. Your name is shown." style="min-height:64px"></textarea>
        <div class="form-error hidden" role="alert"></div><button class="btn primary small" type="submit">Comment</button></form>` : ""}</section>` : ""}`;
  document.body.appendChild(dlg);
  dlg.showModal();
  let changed = false;
  dlg.addEventListener("close", () => { dlg.remove(); if (changed) reload(); });
  const load = async () => {
    const { data, error } = await sb.rpc("post_comments", { pid: p.id });
    $("[data-comments]", dlg).innerHTML = error ? emptyHTML("Could not load the comments.") : commentsHTML(data ?? [], { canReport: student });
  };
  if (b.comments) load();
  dlg.addEventListener("click", async (e) => {
    const t = (s) => e.target.closest(s);
    if (e.target === dlg || t("[data-close]")) return dlg.close();
    if (t("[data-heart]")) return student && toggleHeart(t("[data-heart]"), posts, b, profile);
    if (t("[data-react]")) return react(t("[data-react]"), posts);
    if (t("[data-photo]")) return photoDialog(t("[data-photo]").dataset.photo);
    if (t("[data-rep-post]")) return report("post", p.id, t("[data-rep-post]"));
    if (t("[data-del-post]")) return deletePost(p.id, t("[data-del-post]"), () => { changed = true; dlg.close(); });
    if (t("[data-rep]")) return report("comment", Number(t("[data-rep]").dataset.rep), t("[data-rep]"));
    if (t("[data-del-c]")) return act(t("[data-del-c]"), async () => { await must(sb.rpc("comment_delete", { comment_id: Number(t("[data-del-c]").dataset.delC) })); changed = true; await load(); });
  });
  $("[data-cform]", dlg)?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const box = $(".form-error", dlg), text = e.target.c.value.trim();
    box.classList.add("hidden");
    if (!text) return;
    e.submitter.disabled = true;
    const { error } = await sb.from("club_post_comments").insert({ post_id: p.id, body: text });
    e.submitter.disabled = false;
    if (error) { box.textContent = dbMessage(error); return box.classList.remove("hidden"); }
    e.target.reset(); changed = true; load();
  });
}
export const commentsHTML = (list, { canReport = false, admin = false } = {}) => (list.length ? `<ul class="k-clist">${list.map((c) => `
  <li class="${c.hidden ? "is-hidden" : ""}"><div><b>${esc(c.author)}</b> <small class="muted">${c.grade ? `${esc(c.grade)} · ` : ""}${timeAgo(c.created_at)}</small>
    ${admin && c.reports ? `<span class="chip off">${plural(c.reports, "report")}${c.hidden ? ", hidden" : ""}</span>` : ""}<p>${nl(c.body)}</p></div>
    <span class="k-ctools">${admin && c.reports ? `<button type="button" class="btn small" data-ok-c="${c.id}">It's fine</button>` : ""}
      ${admin && !c.mine ? banBtn("comment", c.id) : ""}${c.mine || admin ? `<button type="button" class="icon-btn danger" data-del-c="${c.id}" title="Delete" aria-label="Delete comment">${icon("trash", 15)}</button>`
        : canReport ? `<button type="button" class="icon-btn" data-rep="${c.id}" title="Report" aria-label="Report comment">${icon("flag", 15)}</button>` : ""}</span></li>`).join("")}</ul>`
  : emptyHTML("No comments yet."));

export const showIdeas = (body, ctx) => showBoard(body, ctx, "idea");
export const showDiscoveries = (body, ctx) => showBoard(body, ctx, "discovery");
export const showEthics = (body, ctx) => showBoard(body, ctx, "ethics");
export const showMistakes = (body, ctx) => showBoard(body, ctx, "mistake");
export const showLibrary = (body, ctx) => showBoard(body, ctx, "library");
