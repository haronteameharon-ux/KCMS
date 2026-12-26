// The first time a student opens KCMS: a short look at everything in it.
import { $, openDialog, displayName, installApp, isInstalled } from "./core.js";
import { artHTML } from "./art.js";
import { calm } from "./live.js";

const PAGES = (name) => [
  ["mark", `Welcome, ${name}`, "KCMS is where the clubs of Kallamino live. Here is a quick look, it takes less than a minute."],
  ["calendar", "Start with Today", "Your home page shows what is open right now: a vote, a challenge, an event. The ring fills up as you do them."],
  ["sport", "Join clubs", "Open a club, look around, and press Join this club. Then you can take part in everything it does."],
  ["map", "Trace it", "Trash, no recycle bin, no soap? Tap the place on the 3D map, describe it, and the Health & Campus Club gets it."],
  ["girls", "Scholarships", "Clubs and the school post them on one page. Save one and you get a reminder before it closes."],
  ["lock", "Your privacy", "Votes are secret, and you can hide your name on posts. Points and badges are only for you to see."],
];
export function maybeWelcome(profile, { force = false } = {}) {
  const key = `kcms-welcome:${profile.id}`;
  try { if (!force && localStorage.getItem(key)) return false; localStorage.setItem(key, "1"); } catch { if (!force) return false; }
  const pages = PAGES(displayName(profile).split(" ")[0]), form = openDialog({ title: "Welcome", submitLabel: "Next", body: `<div class="wel"><div class="wel-art"></div><h2></h2><p></p><div class="wel-dots">${pages.map(() => "<i></i>").join("")}</div></div>` });
  const dlg = form.closest("dialog"), next = $("button[type=submit]", form), skip = $(".form-actions [data-close]", form); let i = 0;
  dlg.classList.add("welcome"); next.classList.add("primary"); skip.textContent = "Skip";
  const draw = () => {
    const [art, title, text] = pages[i], last = i === pages.length - 1;
    $(".wel-art", form).innerHTML = artHTML(art, { big: true, eager: true }); $("h2", $(".wel", form)).textContent = title; $("p", $(".wel", form)).textContent = text;
    form.querySelectorAll(".wel-dots i").forEach((d, k) => d.classList.toggle("on", k === i));
    next.textContent = last ? "Look at the clubs" : "Next"; skip.textContent = last && !isInstalled() ? "Install the app" : "Skip";
    if (!calm()) $(".wel", form).animate([{ opacity: 0, transform: "translateX(28px)" }, { opacity: 1, transform: "none" }], { duration: 300, easing: "cubic-bezier(.2,.8,.2,1)" });
  };
  form.addEventListener("submit", (e) => { e.preventDefault(); if (++i < pages.length) return draw(); form.close(); location.hash = "all-clubs"; });
  skip.addEventListener("click", () => { if (i === pages.length - 1 && !isInstalled()) installApp(); });
  draw(); return true;
}
