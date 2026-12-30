// Admin tools for everything students send to be checked (ideas,
// discoveries, ethical experiences, mistakes, library posts,
// exploration proofs), plus polls. One inbox, whatever the club.
import { sb, $, esc, icon, toast, showError, emptyHTML, timeAgo, canRun, isExplorer } from "./core.js";
import { publicUrl, remove } from "./media.js";
import { nl, plural, isOpen, pillsHTML, formDialog, must, act, photoDialog, timeChip, inDays, nameOf, showsAtOnce, isTimed, publicAt, clock, release, reloadAt } from "./kit.js";
import { addDislikes, BOARDS, STAGES, VALUES, FINDS, LIB_TYPES, labelOf, sendPost, commentsHTML } from "./boards.js";
import { refreshMeters } from "./club-admin-features.js";
import { banBtn } from "./safety.js";

export const KINDS = {
  idea: ["ideas", "Ideas", "Idea"], discovery: ["discoveries", "Discoveries", "Discovery"], ethics: ["ethics", "Experiences", "Experience"], mistake: ["mistakes", "Mistakes", "Mistake"],
  library: ["library", "Library", "Library"], proof: ["explore", "Exploration proofs", "Exploration proof"],
};
let club, profile, posts = [], view = "";

export async function initBoardsAdmin(theClub, theProfile, mount) {
  club = theClub; profile = theProfile;
  const kinds = Object.keys(KINDS).filter((k) => canRun(profile, club, KINDS[k][0]));
  const polls = canRun(profile, club, "ideas") && !isExplorer(club);
  if (!kinds.length) return;
  mount.innerHTML = `<section class="panel" id="posts-admin"><p class="loading">Loading…</p></section>${polls ? `<section class="panel" id="polls-admin"><p class="loading">Loading…</p></section>` : ""}`;
  document.addEventListener("kcms-decided", () => loadPosts(kinds));          // approved from the bell
  await Promise.all([loadPosts(kinds), polls ? loadPolls() : null]);
}

const headline = (p) => (p.kind === "mistake" ? `“${esc(p.extra.said)}”` : p.kind === "proof" ? esc(p.about ?? "Challenge") : esc(p.title));
const typeText = (p) => labelOf(p.kind === "library" ? LIB_TYPES : p.kind === "ethics" ? VALUES : FINDS, p.extra.type ?? p.extra.value);

async function loadPosts(kinds) {
  const el = $("#posts-admin"), timed = kinds.filter(isTimed);
  if (timed.length) await release();
  const { data, error } = await sb.rpc("posts_admin", { cid: club.id });
  if (error) { el.innerHTML = emptyHTML("Could not load what students sent."); return showError(error, "Could not load what students sent."); }
  posts = (data ?? []).filter((p) => KINDS[p.kind]);
  // Kinds that get public by themselves: their newest posts come first when nothing waits.
  const live = kinds.filter((k) => showsAtOnce(club, k) || isTimed(k)), checked = kinds.filter((k) => !live.includes(k));
  if (live.length) {
    const { data: r } = await sb.rpc("post_reports", { cid: club.id }), by = new Map((r ?? []).map((x) => [x.post_id, Number(x.reports)]));
    for (const p of posts) { p.own = by.get(p.id) ?? 0; p.reported = Number(p.reported) + p.own; }
  }
  if (kinds.includes("idea") && isExplorer(club)) await addDislikes(club, posts.filter((p) => p.kind === "idea"));
  const waiting = posts.filter((p) => p.status === "pending"), reported = posts.filter((p) => Number(p.reported));
  const views = [...(live.length ? [["new", "Newest"]] : []), ...(checked.length || waiting.length ? [["pending", `To check (${waiting.length})`]] : []), ...(reported.length ? [["reported", `Reported (${reported.length})`]] : []), ...kinds.map((k) => [k, KINDS[k][1]])];
  if (!views.some(([k]) => k === view)) view = waiting.length || !live.length ? "pending" : "new";
  const shown = view === "new" ? posts.filter((p) => live.includes(p.kind) && p.status === "approved").sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 30) : view === "pending" ? waiting : view === "reported" ? reported : posts.filter((p) => p.kind === view && p.status !== "pending");
  const own = kinds.filter((k) => BOARDS[k]);
  el.innerHTML = `
    <div class="panel-head"><h2>What students sent</h2><div class="tools">${waiting.length ? `<span class="chip pending">${waiting.length} to check</span>` : ""}
      ${own.includes("library") ? `<button type="button" class="btn small" data-own="library">${icon("plus", 15)} Add to the library</button>` : own.includes("discovery") ? `<button type="button" class="btn small" data-own="discovery">${icon("plus", 15)} Post a discovery</button>` : ""}</div></div>
    <p class="muted small">${timed.length ? `Funny mistakes wait 5 minutes for you, then everyone sees them.${checked.length ? " The library waits until you approve, however long it takes." : ""} After the 5 minutes you can still take a mistake down or ban the writer.` : !live.length ? "Nothing here is public until you approve it." : checked.length ? `${live.map((k) => KINDS[k][1]).join(" and ")} show at once; the rest waits for you.` : "These show at once, and you get a notification for each new one. Open one to take it down, see who wrote it, or ban the writer."} When a student hides their name, other students can't see it. Open the post and press Show name only if it breaks a rule.</p>
    ${pillsHTML("av", views, view)}
    <div class="list">${shown.length ? shown.map((p) => `
      <div class="row-item ab-row">
        ${p.photo_thumb_path ? `<button type="button" class="story-thumb" data-photo="${esc(p.photo_path)}" aria-label="Open the photo"><img src="${esc(publicUrl(p.photo_thumb_path))}" alt="" loading="lazy"></button>` : ""}
        <div class="who-col"><strong>${headline(p)}</strong>
          <span>${KINDS[p.kind][2]} · ${nameOf(p)} · ${timeAgo(p.created_at)}${p.status === "approved" && p.kind !== "proof" ? p.react ? ` · ${plural(p.hearts, "like")}, ${plural(p.dislikes, "dislike")}` : ` · ${plural(p.hearts, "heart")}` : ""}${Number(p.comments) ? ` · ${plural(p.comments, "comment")}` : ""}</span>
          ${p.kind === "mistake" ? `<p class="ab-text">Meant: “${esc(p.extra.meant)}”</p>` : p.body ? `<p class="ab-text">${esc(p.body.length > 180 ? `${p.body.slice(0, 180)}…` : p.body)}</p>` : ""}</div>
        <div class="actions">${p.status !== "pending" && p.kind === "idea" && p.stage ? `<span class="chip gold">${STAGES[p.stage]}</span>` : ""}${p.status === "rejected" ? `<span class="chip off">${showsAtOnce(club, p.kind) ? "Taken down" : "Not approved"}</span>` : ""}${p.own ? `<span class="chip off">${plural(p.own, "report")}${p.own >= 3 ? ", hidden" : ""}</span><button type="button" class="btn small" data-fine="${p.id}">It's fine</button>` : ""}
          ${p.status === "pending" ? `${isTimed(p.kind) ? `<span class="chip pending">${icon("clock", 13)} Public at ${clock(publicAt(p.created_at))}</span>` : ""}<button type="button" class="btn small primary" data-ok="${p.id}">${icon("check", 15)} Approve</button>${isTimed(p.kind) ? `<button type="button" class="btn small" data-no="${p.id}">Don't approve</button>` : ""}` : ""}
          <button type="button" class="btn small" data-review="${p.id}">Open</button>${live.includes(p.kind) && p.status !== "pending" ? banBtn("post", p.id) : ""}
          <button type="button" class="icon-btn danger" data-del="${p.id}" title="Delete" aria-label="Delete">${icon("trash", 16)}</button></div>
      </div>`).join("") : emptyHTML(view === "pending" ? "All checked. New ones show up here." : "Nothing here.")}</div>`;
  const reload = async () => { await loadPosts(kinds); };
  reloadAt(el, waiting.filter((p) => isTimed(p.kind)).map((p) => p.created_at), reload);
  el.onclick = async (e) => {
    const t = (s) => e.target.closest(s), find = (id) => posts.find((p) => p.id === Number(id));
    if (t("[data-av]")) { view = t("[data-av]").dataset.av; return reload(); }
    if (t("[data-photo]")) return photoDialog(t("[data-photo]").dataset.photo);
    if (t("[data-ok]")) return act(t("[data-ok]"), async () => { const p = find(t("[data-ok]").dataset.ok); await must(sb.rpc("post_decide", { pid: p.id, p_status: "approved" })); await reload(); }, "Approved. The student gets a notification.");
    if (t("[data-no]")) return act(t("[data-no]"), async () => { await must(sb.rpc("post_decide", { pid: Number(t("[data-no]").dataset.no), p_status: "rejected" })); await reload(); }, "Not approved. The student gets a notification.");
    if (t("[data-fine]")) return act(t("[data-fine]"), async () => { await must(sb.rpc("reports_clear", { p_kind: "post", p_item: Number(t("[data-fine]").dataset.fine) })); await reload(); }, "Reports cleared");
    if (t("[data-review]")) return reviewDialog(find(t("[data-review]").dataset.review), reload);
    if (t("[data-del]")) {
      if (!confirm("Delete this for good?")) return;
      return act(t("[data-del]"), async () => { const files = await must(sb.rpc("post_delete", { pid: Number(t("[data-del]").dataset.del) })); if (files?.length) await remove(files).catch(() => {}); await reload(); refreshMeters().catch(() => {}); }, "Deleted");
    }
    if (t("[data-own]")) {
      const kind = t("[data-own]").dataset.own;
      return formDialog({ title: kind === "library" ? "Add to the library" : "Post a discovery", submitLabel: "Post", club, profile, photoPrefix: kind,
        fields: BOARDS[kind].fields().filter((f) => f.name !== "anonymous"), onSubmit: async (v) => { await sendPost(club, kind, v); toast("Posted"); reload(); refreshMeters().catch(() => {}); } });
    }
  };
}

function reviewDialog(p, reload) {
  const live = (showsAtOnce(club, p.kind) || isTimed(p.kind)) && p.status !== "pending", isIdea = p.kind === "idea", canReply = isIdea || p.kind === "discovery";
  const form = formDialog({
    title: p.status === "pending" ? "Check this" : live ? "This post" : "Change", submitLabel: "Save",
    fields: [
      { type: "html", name: "show", html: `<div class="ab-full">${p.photo_path ? `<img src="${esc(publicUrl(p.photo_path))}" alt="">` : ""}
        <h3>${headline(p)}</h3><p class="muted small" style="margin:0 0 .5rem"><span data-name>${nameOf(p)}</span>${typeText(p) ? ` · ${esc(typeText(p))}` : ""}${p.extra.place ? ` · ${esc(p.extra.place)}` : ""}${p.extra.author ? ` · by ${esc(p.extra.author)}` : ""}</p>
        ${p.kind === "mistake" ? `<p>Meant: “${esc(p.extra.meant)}”</p>` : ""}${p.body ? `<p>${nl(p.body)}</p>` : ""}
        <div class="ab-safety">${p.author ? "" : `<button type="button" class="btn small" data-show-name>${icon("eye", 15)} Show name</button>`}${banBtn("post", p.id, "btn small ghost")}</div></div>` },
      { name: "status", label: "Decision", type: "select", value: p.status === "rejected" ? "rejected" : "approved", options: [["approved", p.kind === "proof" ? "Approve and give the points" : live ? "Leave it: everyone can see it" : "Approve: everyone can see it"], ["rejected", live ? "Take it down" : "Don't approve"]] },
      { name: "note", label: "Private note to the writer", max: 300, value: p.admin_note, placeholder: "Why not, or how to make it better" },
      ...(isIdea ? [{ name: "stage", label: "Where is this idea now?", type: "select", value: p.stage, options: [["", "Just shared"], ["planned", "Planned"], ["doing", "Being done"], ["done", "Done"]], hint: "Everyone who supported it is told when this changes." }] : []),
      ...(canReply ? [{ name: "reply", label: "Public answer", type: "textarea", rows: 3, max: 1000, value: p.reply }] : []),
      ...(["idea", "discovery", "ethics", "library", "mistake"].includes(p.kind) ? [{ name: "featured", type: "check", label: "Pin to the top", value: p.featured, hint: "Shown first, as picked by the club." }] : []),
      ...(Number(p.comments) ? [{ type: "html", name: "comments", html: `<div class="k-comments"><h3>Comments</h3><div data-comments><p class="loading">Loading…</p></div></div>` }] : [])],
    onSubmit: async (v) => {
      await must(sb.rpc("post_decide", { pid: p.id, p_status: v.status, p_note: v.note, p_stage: v.stage ?? "", p_reply: v.reply ?? "", p_featured: v.featured ?? false }));
      toast(v.status === "approved" ? "Saved" : live ? "Taken down. The student gets a notification." : "Not approved. The student gets a notification."); reload();
    },
  });
  form.querySelector("[data-show-name]")?.addEventListener("click", (e) => act(e.currentTarget, async () => {
    const [a] = await must(sb.rpc("post_author", { pid: p.id })), out = form.querySelector("[data-name]");
    out.innerHTML = a ? `<b>${esc(a.full_name)}</b> (${esc(a.username)}${a.grade ? `, Grade ${esc(a.grade)}` : ""}). Hidden from students.` : "This name was hidden before admins could see names, so it stays hidden.";
    form.querySelector("[data-show-name]")?.remove();
  }));
  if (!Number(p.comments)) return;
  const load = async () => { const { data } = await sb.rpc("post_comments", { pid: p.id }); $("[data-comments]", form).innerHTML = commentsHTML(data ?? [], { admin: true }); };
  load();
  form.addEventListener("click", (e) => {
    const d = e.target.closest("[data-del-c]"), ok = e.target.closest("[data-ok-c]");
    if (d) act(d, async () => { await must(sb.rpc("comment_delete", { comment_id: Number(d.dataset.delC) })); await load(); reload(); }, "Comment deleted");
    if (ok) act(ok, async () => { await must(sb.rpc("reports_clear", { p_kind: "comment", p_item: Number(ok.dataset.okC) })); await load(); reload(); }, "Reports cleared");
  });
}

// ------------------------------------------------------------------
// Polls
// ------------------------------------------------------------------
async function loadPolls() {
  const el = $("#polls-admin");
  const { data, error } = await sb.rpc("polls_feed", { cid: club.id });
  if (error) { el.innerHTML = emptyHTML("Could not load the polls."); return showError(error, "Could not load the polls."); }
  el.innerHTML = `<div class="panel-head"><h2>Polls</h2><div class="tools"><button type="button" class="btn small primary" data-new>${icon("plus", 15)} New poll</button></div></div>
    <p class="muted small">Students see the results after they vote. You see how many chose each answer, never who.</p>
    <div class="list">${data.length ? data.map((p) => `<div class="row-item"><div class="who-col"><strong>${esc(p.question)}</strong><span>${p.options.map((o, i) => `${esc(o)}: ${p.counts?.[i] ?? 0}`).join(" · ")}</span></div>
      <div class="actions">${timeChip(p.closes_at)}<button type="button" class="icon-btn danger" data-del="${p.id}" aria-label="Delete poll">${icon("trash", 16)}</button></div></div>`).join("") : emptyHTML("No polls yet. Ask one question a week to keep the page alive.")}</div>`;
  el.onclick = (e) => {
    if (e.target.closest("[data-new]")) return formDialog({
      title: "New poll", submitLabel: "Start poll", fields: [
        { name: "question", label: "Question", max: 200, required: true, minLength: 5, placeholder: "Where should we explore next?" },
        { name: "options", label: "Answers, one per line", type: "textarea", rows: 5, max: 800, required: true, hint: "2 to 8 answers." },
        { name: "closes", label: "Closes", type: "datetime", required: true, value: inDays(7) }],
      onSubmit: async (v) => {
        const options = [...new Set(v.options.split("\n").map((x) => x.trim()).filter(Boolean))];
        if (options.length < 2 || options.length > 8) throw new Error("Write 2 to 8 different answers, one per line.");
        if (!isOpen(v.closes)) throw new Error("The closing time must be in the future.");
        await must(sb.from("club_polls").insert({ club_id: club.id, question: v.question, options, closes_at: v.closes }));
        toast("Poll started. Members get a notification."); loadPolls();
      },
    });
    const d = e.target.closest("[data-del]");
    if (d && confirm("Delete this poll and its votes?")) act(d, async () => { await must(sb.from("club_polls").delete().eq("id", d.dataset.del)); await loadPolls(); }, "Poll deleted");
  };
}
