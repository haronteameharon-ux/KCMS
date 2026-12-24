// Help & questions, with the photo credits.
import { sb, $, esc, requireUser, renderShell, cacheGet, cacheSet, emptyHTML } from "./core.js";
import { FAQ_TOPICS } from "./help.js";
import { PHOTOS } from "./photos.js";
import { nl } from "./kit.js";
import { artHTML } from "./art.js";

const profile = await requireUser();
renderShell(profile, { active: "", crumbs: ["KCMS", "Help"] });
$(".help-hero").insertAdjacentHTML("beforeend", artHTML("chat", { big: true, cls: "float", eager: true }));
let items = cacheGet("faq") ?? [];
function draw() {
  const q = $("#help-search").value.trim().toLowerCase(), words = q.split(/\s+/).filter(Boolean);
  const hit = (f) => words.every((w) => `${f.question} ${f.answer}`.toLowerCase().includes(w));
  const topics = FAQ_TOPICS.filter(([k]) => k !== "admin" || profile.kind !== "student");
  if (profile.kind === "club_admin") topics.unshift(topics.pop());
  const html = topics.map(([k, label]) => {
    const list = items.filter((f) => f.topic === k && hit(f));
    return list.length ? `<section class="faq-part"><h2>${esc(label)}</h2><div class="panel">${list.map((f) => `<details class="faq" ${q ? "open" : ""}><summary>${esc(f.question)}</summary><div><p>${nl(f.answer)}</p></div></details>`).join("")}</div></section>` : "";
  }).join("");
  $("#faq").innerHTML = html || `<div class="panel">${emptyHTML(items.length ? "No question matches. Try one shorter word." : "No questions yet.", "search")}</div>`;
}
if (items.length) draw();
$("#help-search").addEventListener("input", draw);
const { data } = await sb.from("faq_items").select("*").order("position").order("id");
if (data) { items = data; cacheSet("faq", data); }
draw();
const LICENCE = { "CC BY 2.0": "https://creativecommons.org/licenses/by/2.0/", "CC BY 3.0": "https://creativecommons.org/licenses/by/3.0/", CC0: "https://creativecommons.org/publicdomain/zero/1.0/" };
const licence = (l) => (LICENCE[l] ? `<a href="${LICENCE[l]}" target="_blank" rel="noopener">${esc(l)}</a>` : esc(l));
$("#credits").innerHTML = Object.values(PHOTOS).filter((p) => !p.local).map((p) => `<li><b>${esc(p.by)}</b> ${esc(p.alt)}</li>`).join("");
$("#credits-own").innerHTML = Object.values(PHOTOS).filter((p) => p.local && !p.school).map((p) => `<li><b>${esc(p.by)}</b> ${p.title ? `“${esc(p.title)}”` : esc(p.alt)}, ${licence(p.licence)}</li>`).join("");
