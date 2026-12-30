// English Learning Club (word of the day, chain story, guessing game) and
// Young Explorer Club (exploration challenges), student side.
import { sb, $, esc, icon, toast, showError, timeAgo } from "./core.js";
import {
  nl, isStudent, plural, isOpen, headHTML, panelEmpty, formDialog, must, act, report, timeChip, pointsHTML, dayLabel, shortDay, todayISO, photoDialog, publicAt, clock, release, reloadAt,
} from "./kit.js";
import { publicUrl } from "./media.js";
import { sendPost } from "./boards.js";

const loadFail = (body, error, what) => { body.innerHTML = panelEmpty(`Could not load ${what}.`); showError(error, `Could not load ${what}.`); };

// =====================================================================
// 1. Word of the day
// =====================================================================
let wordId = null;
export async function showWords(body, ctx) {
  const { club, profile } = ctx;
  body.innerHTML = `<p class="loading">Loading the word…</p>`;
  const { data: words, error } = await sb.from("words").select("*").eq("club_id", club.id).lte("show_on", todayISO()).order("show_on", { ascending: false }).limit(60);
  if (error) return loadFail(body, error, "the words");
  if (!words.length) { body.innerHTML = `${headHTML("Word of the day", "One new English word every day.")}${panelEmpty("The first word is on its way.")}`; body.onclick = null; return; }
  const w = words.find((x) => x.id === wordId) ?? words[0], isToday = w.show_on === todayISO();
  const samples = w.example.split("\n").map((x) => x.trim()).filter(Boolean);
  if (isStudent(profile) && w === words[0]) try { localStorage.setItem(`kcms-word:${profile.id}`, String(w.id)); } catch { /* storage is off: Home keeps showing the word */ }
  body.innerHTML = `
    ${headHTML("Word of the day", "One new word every day, with sentences that show how to use it.")}
    <div class="stack">
      <article class="word-card">
        <p class="word-date">${isToday ? "Today" : dayLabel(w.show_on)}</p>
        <h3>${esc(w.word)}</h3>
        <p class="word-say"><span class="word-play" aria-hidden="true">${icon("sound", 18)}</span>${w.say ? `<span>${esc(w.say)}</span>` : ""}${w.part ? `<i>${esc(w.part)}</i>` : ""}${w.tigrigna ? `<b lang="ti">${esc(w.tigrigna)}</b>` : ""}</p>
        <p class="word-mean">${esc(w.meaning)}</p>
      </article>
      ${samples.length ? `<section class="panel word-samples"><h2>${samples.length > 1 ? "Sample sentences" : "Sample sentence"}</h2><ul>${samples.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></section>` : ""}
      ${words.length > 1 ? `<section><div class="section-title"><h2>Earlier words</h2></div><div class="word-chips">${words.map((x) => `<button type="button" class="chip-btn ${x.id === w.id ? "on" : ""}" data-word="${x.id}">${esc(x.word)} <small>${shortDay(x.show_on)}</small></button>`).join("")}</div></section>` : ""}
    </div>`;
  body.onclick = (e) => {
    const b = e.target.closest("[data-word]"); if (!b) return;
    wordId = Number(b.dataset.word); showWords(body, ctx).then(() => body.scrollIntoView({ block: "start" }));
  };
}

// =====================================================================
// 2. Chain story
// =====================================================================
let storyId = null;
export async function showStory(body, ctx) {
  const { club, profile } = ctx, student = isStudent(profile);
  body.innerHTML = `<p class="loading">Loading the stories…</p>`;
  const { data, error } = await sb.rpc("chain_feed", { cid: club.id });
  if (error) return loadFail(body, error, "the stories");
  // Every sentence waits for the admin. The story holds the approved ones; the writer also sees what waits.
  const ok = (l) => (l.status ?? "approved") === "approved", list = (data ?? []).map((s) => ({ ...s, lines: (s.lines ?? []).filter(ok), own: (s.lines ?? []).filter((l) => !ok(l) && l.mine) })).filter((s) => s.lines.length || s.own.length), open = list.filter((s) => s.status === "open"), done = list.filter((s) => s.status === "done");
  const s = list.find((x) => x.id === storyId) ?? open[0] ?? done[0] ?? list[0], reload = () => showStory(body, ctx);
  const lastMine = s?.lines.at(-1)?.mine, sent = s?.own.some((l) => l.status === "pending");
  const stateOf = (x) => (x.status === "open" ? `${x.lines.length}/${x.max_lines}, open` : x.status === "done" ? `Finished ${timeAgo(x.ended_at)}` : x.status === "pending" ? "Waiting for the admin" : "Not approved");
  const ownHTML = (l, whole) => `<div class="story-own ${l.status}"><p>${esc(l.body)}</p><span>${l.status === "pending" ? `${icon("clock", 14)} ${whole ? "Your story starts" : "Your sentence is added"} when the admin approves it.` : `${icon("ban", 14)} Not approved${l.note ? `: ${esc(l.note)}` : "."}`}</span>
    <button type="button" class="link-btn" data-back-line="${l.id}">${l.status === "pending" ? "Take it back" : "Remove"}</button></div>`;
  body.innerHTML = `
    ${headHTML("Chain story", "One person starts, and each student adds one sentence. The admin approves each one, and nobody can write two in a row.", student ? `<button type="button" class="btn primary" data-new>${icon("plus", 17)} Start a story</button>` : "")}
    ${!s ? panelEmpty("No stories yet. Start one with a single sentence.") : `<div class="quiz-layout"><div class="stack">
      <article class="panel chain">
        <div class="k-chips"><span class="chip ${s.status === "open" ? "ok" : s.status === "pending" ? "pending" : s.status === "rejected" ? "off" : ""}">${s.status === "open" ? `${s.lines.length} of ${s.max_lines} sentences` : s.status !== "done" ? stateOf(s) : `Finished by ${plural(new Set(s.lines.map((l) => l.author)).size, "writer")}`}</span></div>
        <h3>${esc(s.title)}</h3>
        ${s.lines.length ? `<div class="story-text">${s.lines.map((l) => (l.hidden && !l.body ? `<span class="story-line gone">[a sentence is being checked]</span>` : `<span role="button" tabindex="0" class="story-line ${l.mine ? "mine" : ""}" data-line="${l.id}">${esc(l.body)}</span>`)).join(" ")}</div>
        <p class="story-who muted small" data-who aria-live="polite">Tap a sentence to see who wrote it.</p>` : ""}
        ${s.own.map((l) => ownHTML(l, !s.lines.length)).join("")}
        ${student && s.status === "open" && !sent ? (lastMine ? `<p class="ch-note">${icon("clock", 15)} You wrote the last sentence. Someone else goes next.</p>`
          : `<form class="story-add" novalidate><label for="st-v">What happens next?</label><textarea id="st-v" name="v" maxlength="250" style="min-height:72px" placeholder="Add one sentence"></textarea><button class="btn primary small">Send my sentence</button></form>`) : ""}
      </article></div>
      <section class="panel"><div class="panel-head" style="margin-bottom:.4rem"><h2>Stories</h2></div><div class="list">${list.map((x) => `<button type="button" class="story-pick ${x.id === s.id ? "on" : ""}" data-story="${x.id}"><b>${esc(x.title)}</b><span>${stateOf(x)}${x.own.length && x.lines.length ? `. Yours: ${x.own.some((l) => l.status === "pending") ? "waiting" : "not approved"}` : ""}</span></button>`).join("")}</div></section></div>`}`;
  body.onclick = (e) => {
    const t = (q) => e.target.closest(q);
    if (t("[data-new]")) return formDialog({
      title: "Start a story", submitLabel: "Send", intro: "The club admin reads it first. When it is approved, everyone in the club can add to it.", fields: [
        { name: "title", label: "Title", max: 80, required: true, minLength: 3, placeholder: "The door behind the library" },
        { name: "first", label: "First sentence", type: "textarea", rows: 3, max: 250, required: true, minLength: 3, placeholder: "On Monday morning, a small green door appeared in the wall." },
        { name: "max", label: "How many sentences?", type: "select", value: 20, options: [[10, "10 (short)"], [20, "20"], [40, "40 (long)"]] }],
      onSubmit: async (v) => { storyId = await must(sb.rpc("chain_start", { cid: club.id, p_title: v.title, p_first: v.first, p_max: Number(v.max) })); toast("Sent. Your story starts when the admin approves it."); reload(); },
    });
    if (t("[data-story]")) { storyId = Number(t("[data-story]").dataset.story); return reload(); }
    if (t("[data-back-line]")) return act(t("[data-back-line]"), async () => { await must(sb.rpc("chain_withdraw", { p_line: Number(t("[data-back-line]").dataset.backLine) })); await reload(); }, "Removed");
    if (t("[data-rep-line]")) return report("line", Number(t("[data-rep-line]").dataset.repLine), t("[data-rep-line]"));
    if (t("[data-line]")) {
      const l = s.lines.find((x) => x.id === Number(t("[data-line]").dataset.line));
      body.querySelectorAll(".story-line.sel").forEach((x) => x.classList.remove("sel")); t("[data-line]").classList.add("sel");
      $("[data-who]", body).innerHTML = `Written by <b>${l.mine ? "you" : esc(l.author)}</b>${student && !l.mine ? ` <button type="button" class="link-btn k-more" data-rep-line="${l.id}">Report</button>` : ""}`;
    }
  };
  $(".story-text", body)?.addEventListener("keydown", (e) => { if (["Enter", " "].includes(e.key) && e.target.dataset.line) { e.preventDefault(); e.target.click(); } });
  $(".story-add", body)?.addEventListener("submit", (e) => {
    e.preventDefault();
    const v = e.target.elements.v.value.trim();
    if (v.length < 3) return toast("Write a sentence first.", "error");
    act(e.submitter, async () => { await must(sb.rpc("chain_add", { sid: s.id, p_body: v })); storyId = s.id; await reload(); }, "Sent. It joins the story when the admin approves it.");
  });
}

// =====================================================================
// 3. Guessing game
// =====================================================================
export const GUESS_KINDS = [["film", "Film or series"], ["music", "Singer or band"], ["book", "Book character"], ["sport", "Sports person"], ["history", "Person in history"], ["place", "Place"], ["other", "Something else"]];
const kindLabel = (k) => GUESS_KINDS.find(([x]) => x === k)?.[1] ?? k;
export async function showGuessing(body, ctx) {
  const { club, profile } = ctx, student = isStudent(profile);
  body.innerHTML = `<p class="loading">Loading the game…</p>`;
  await release();
  const month = new Date(); month.setDate(1); month.setHours(0, 0, 0, 0);
  const [gRes, lRes] = await Promise.all([sb.rpc("guess_feed", { cid: club.id }), sb.rpc("guess_leaderboard", { cid: club.id, since: month.toISOString() })]);
  if (gRes.error) return loadFail(body, gRes.error, "the game");
  // A new game waits 5 minutes for the admin; until then only its maker sees it.
  const ok = (g) => (g.status ?? "approved") === "approved", list = (gRes.data ?? []).filter((g) => ok(g) || g.mine), open = list.filter((g) => (ok(g) ? isOpen(g.closes_at) : true)), reload = () => showGuessing(body, ctx);
  const card = (g) => {
    if (!ok(g)) return `<article class="panel k-card gs-card k-mine"><div class="k-chips"><span class="chip feature">${esc(kindLabel(g.category))}</span><span class="chip ${g.status === "pending" ? "pending" : "off"}">${g.status === "pending" ? "Waiting" : "Not approved"}</span></div>
      <ol class="gs-clues">${g.clues.map((c) => `<li>${esc(c)}</li>`).join("")}</ol><p class="ch-note">Answer: <b>${esc(g.answer)}</b></p>
      <p class="k-by">${g.status === "pending" ? `The others can play it from ${clock(publicAt(g.created_at))}, unless the admin says no.` : g.admin_note ? esc(g.admin_note) : "The admin said no to this game."} <button type="button" class="link-btn k-more" data-del-g="${g.id}">Delete</button></p></article>`;
    const on = isOpen(g.closes_at), left = 5 - g.my_tries.length, shown = g.clues.length;
    return `<article class="panel k-card gs-card">
      <div class="k-chips"><span class="chip feature">${esc(kindLabel(g.category))}</span>${timeChip(g.closes_at)}${on && !g.mine && !g.my_points ? `<span class="chip gold">Worth ${plural(4 - shown, "point")} now</span>` : ""}</div>
      <ol class="gs-clues">${[0, 1, 2].map((i) => (i < shown ? `<li>${esc(g.clues[i])}</li>` : `<li class="locked">${icon("lock", 14)} Clue ${i + 1} opens later</li>`)).join("")}</ol>
      ${g.answer ? `<p class="ch-note ${g.my_points ? "good-note" : ""}">${g.my_points ? `${icon("check", 16)} You got it for ${plural(g.my_points, "point")}: ` : "Answer: "}<b>${esc(g.answer)}</b></p>` : ""}
      ${on && student && !g.mine && !g.my_points && left > 0 ? `<form class="pj-add" data-g="${g.id}" novalidate><input name="v" maxlength="80" autocomplete="off" placeholder="Who or what is it?" aria-label="Your guess"><button class="btn primary small">Guess</button></form><p class="muted small" style="margin:.4rem 0 0">${plural(left, "guess", "guesses")} left${g.my_tries.length ? `. You tried: ${g.my_tries.map(esc).join(", ")}` : ""}</p>` : ""}
      ${on && !g.mine && !g.my_points && left <= 0 ? `<p class="ch-note bad-note">No guesses left. You get the answer in a notification when the game ends.</p>` : ""}
      <p class="k-by">By ${g.mine ? "you" : esc(g.author)} · ${plural(g.right_count, "person", "people")} got it, ${plural(g.tries, "guess", "guesses")}
        ${g.mine ? `<button type="button" class="link-btn k-more" data-del-g="${g.id}">Delete</button>` : student ? `<button type="button" class="link-btn k-more" data-rep-g="${g.id}">Report</button>` : ""}</p>
    </article>`;
  };
  body.innerHTML = `
    ${headHTML("Guess who, guess what", "Describe a film, a singer or a character in English and let the others guess. The fewer clues you need, the more points you win.", student ? `<button type="button" class="btn primary" data-new>${icon("plus", 17)} Make a game</button>` : "")}
    <div class="quiz-layout"><div class="stack">${open.length ? open.map(card).join("") : panelEmpty("No game is on. Make one: three clues are enough.")}</div>
      ${pointsHTML(lRes.data ?? [], { title: "Best guessers", note: month.toLocaleDateString(undefined, { month: "long" }), verb: "guessed" })}</div>`;
  reloadAt(body, list.filter((g) => g.status === "pending").map((g) => g.created_at), () => { if ($(".gs-card", body)) reload(); });
  body.onclick = (e) => {
    const t = (q) => e.target.closest(q);
    if (t("[data-new]")) return formDialog({
      title: "Make a game", submitLabel: "Send", intro: "Three clues in English, from hard to easy. Don't use the name in a clue. The admin has 5 minutes to look at it, then everyone can play. The game runs for 3 days; the club can make it longer or shorter.",
      fields: [
        { name: "category", label: "It is a", type: "select", options: GUESS_KINDS },
        { name: "answer", label: "The answer", max: 80, required: true, minLength: 2, half: true },
        { name: "also", label: "Other spellings", max: 200, half: true, placeholder: "Separate with commas" },
        { name: "c1", label: "Clue 1 (hard)", max: 200, required: true, minLength: 10 },
        { name: "c2", label: "Clue 2 (medium)", max: 200, required: true, minLength: 10 },
        { name: "c3", label: "Clue 3 (easy)", max: 200, required: true, minLength: 10 }],
      onSubmit: async (v) => { await must(sb.rpc("guess_start", { cid: club.id, p_category: v.category, p_clues: [v.c1, v.c2, v.c3], p_answer: v.answer, p_accepted: v.also.split(",").map((x) => x.trim()).filter(Boolean) })); toast("Sent. Everyone can play it in 5 minutes, unless the admin says no."); reload(); },
    });
    if (t("[data-rep-g]")) return report("game", Number(t("[data-rep-g]").dataset.repG), t("[data-rep-g]"));
    if (t("[data-del-g]")) { if (!confirm("Delete this game?")) return; return act(t("[data-del-g]"), async () => { await must(sb.rpc("guess_delete", { gid: Number(t("[data-del-g]").dataset.delG) })); await reload(); }, "Deleted"); }
  };
  body.querySelectorAll("[data-g]").forEach((f) => f.addEventListener("submit", (e) => {
    e.preventDefault();
    const v = f.elements.v.value.trim();
    if (!v) return;
    act(e.submitter, async () => {
      const pts = await must(sb.rpc("guess_submit", { gid: Number(f.dataset.g), p_guess: v }));
      toast(pts ? `Yes! You win ${plural(pts, "point")}.` : "Not that one. Try again.", pts ? "ok" : "error");
      await reload();
    });
  }));
}

// =====================================================================
// 4. Exploration challenges (Young Explorer Club)
// =====================================================================
export const RANKS = [[1, "Scout"], [3, "Tracker"], [6, "Pathfinder"], [10, "Master explorer"]];
// What others found: shown as soon as the admin approves it, until the challenge closes.
const findsHTML = (list) => (list.length ? `<div class="ex-finds">${list.map((p) => `<figure>${p.photo_thumb_path ? `<button type="button" data-photo="${esc(p.photo_path)}" aria-label="Open the photo"><img src="${esc(publicUrl(p.photo_thumb_path))}" alt="" loading="lazy" decoding="async"></button>` : ""}<figcaption><b>${esc(p.author ?? "A student")}</b> ${esc(p.body)}</figcaption></figure>`).join("")}</div>` : "");
export async function showExplore(body, ctx) {
  const { club, profile } = ctx, student = isStudent(profile);
  body.innerHTML = `<p class="loading">Loading challenges…</p>`;
  const [cRes, nRes, mRes, lRes, pRes] = await Promise.all([
    sb.from("explore_challenges").select("*").eq("club_id", club.id).order("closes_at", { ascending: false }).limit(40),
    sb.rpc("explore_counts", { cid: club.id }), student ? sb.rpc("my_posts", { cid: club.id, p_kind: "proof" }) : { data: [] },
    sb.rpc("explore_leaderboard", { cid: club.id }), sb.rpc("posts_feed", { cid: club.id, p_kind: "proof" })]);
  if (cRes.error) return loadFail(body, cRes.error, "the challenges");
  const list = cRes.data ?? [], found = new Map((nRes.data ?? []).map((r) => [r.challenge_id, Number(r.found)])), mine = mRes.data ?? [], finds = pRes.data ?? [], reload = () => showExplore(body, ctx);
  const open = list.filter((c) => isOpen(c.closes_at)).reverse();
  const myFinds = mine.filter((p) => p.status === "approved").length, rank = [...RANKS].reverse().find(([n]) => myFinds >= n), next = RANKS.find(([n]) => myFinds < n);
  const card = (c) => {
    const on = isOpen(c.closes_at), my = mine.find((p) => p.ref_id === c.id);
    return `<article class="panel k-card ex-card">
      <div class="k-chips"><span class="chip gold">${plural(c.points, "point")}</span>${timeChip(c.closes_at)}</div>
      <h3>${esc(c.title)}</h3><p class="k-body">${nl(c.clue)}</p>
      ${my ? `<p class="ch-note ${my.status === "approved" ? "good-note" : my.status === "rejected" ? "bad-note" : ""}">${my.status === "approved" ? `${icon("check", 16)} Found: ${plural(c.points, "point")}` : my.status === "pending" ? `${icon("clock", 15)} Sent. The admin is checking it.` : `Not quite${my.admin_note ? `: ${esc(my.admin_note)}` : "."} ${on ? "You can try again." : ""}`}</p>` : ""}
      ${findsHTML(finds.filter((p) => p.ref_id === c.id))}
      <div class="k-foot"><span class="muted small">${plural(found.get(c.id) ?? 0, "explorer")} found it</span>${on && student && (!my || my.status === "rejected") ? `<button type="button" class="btn primary small" data-found="${c.id}">I found it</button>` : ""}</div>
    </article>`;
  };
  body.innerHTML = `
    ${headHTML("Exploration challenges", "Read the clue, find it on campus, and send a photo as proof. When the admin approves it, everyone sees it here until the challenge closes.")}
    <div class="quiz-layout"><div class="stack">
      ${student ? `<div class="ex-rank"><span class="round-btn">${icon("compass", 22)}</span><div><b>${rank ? rank[1] : "New explorer"}</b><span>${plural(myFinds, "find")}${next ? `. ${plural(next[0] - myFinds, "more find")} to become ${next[1]}.` : ". The top rank!"}</span></div></div>` : ""}
      ${open.length ? open.map(card).join("") : panelEmpty("No challenge is open right now. Members get a notification when a new one starts.")}</div>
      ${pointsHTML(lRes.data ?? [], { title: "Top explorers", verb: "found" })}</div>`;
  body.onclick = (e) => {
    const t = (q) => e.target.closest(q);
    if (t("[data-photo]")) return photoDialog(t("[data-photo]").dataset.photo);
    if (t("[data-found]")) {
      const c = list.find((x) => x.id === Number(t("[data-found]").dataset.found));
      formDialog({
        title: c.title, submitLabel: "Send my proof", club, profile, photoPrefix: "proof", intro: "Stay on campus, leave plants and animals where they are, and don't photograph people without asking.",
        fields: [{ name: "photo", label: c.needs_photo ? "Photo" : "Photo (optional)", type: "photo", required: c.needs_photo }, { name: "body", label: "Where and how did you find it?", type: "textarea", rows: 3, max: 600, required: true, minLength: 3 }],
        onSubmit: async (v) => { await sendPost(club, "proof", v, c.id); toast("Sent. You get the points when the admin approves it."); reload(); },
      });
    }
  };
}
