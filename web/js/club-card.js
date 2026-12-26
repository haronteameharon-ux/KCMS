// The card of a club: on the home page, on Clubs and on Other clubs.
import { esc, icon, clubStyle, FEATURES, featureName } from "./core.js";
import { photoHTML, coverOf } from "./photos.js";
import { artHTML, clubArt } from "./art.js";
import { plural } from "./kit.js";

export const clubWords = (c) => (c.features ?? []).filter((f) => f !== "events" && FEATURES.some((x) => x.key === f)).map((f) => featureName(f, c));
export const clubHit = (c, q) => !q || `${c.name} ${c.tagline} ${c.description} ${clubWords(c).join(" ")}`.toLowerCase().includes(q);
export function clubCard(club, { row = false, status = "", members = 0 } = {}) {
  return `
    <a class="club-card" data-grow="${esc(club.slug)}" href="club.html?c=${encodeURIComponent(club.slug)}" style="${clubStyle(club)}">
      ${photoHTML(coverOf(club.slug, club.cover), { sizes: row ? "260px" : "(min-width: 1100px) 340px, (min-width: 640px) 45vw, 92vw", max: 960, alt: "" })}${artHTML(clubArt(club.slug))}
      <div class="club-in">
        <h3>${esc(club.name)}</h3>
        <p>${esc(club.tagline || clubWords(club).slice(0, 3).join(", ") || club.description)}</p>
        <div class="bottom">
          <span class="chip light">${icon("users", 13)} ${plural(members, "member")}</span>
          ${status === "approved" ? `<span class="chip dark">${icon("check", 13)} Member</span>` : status === "pending" ? `<span class="chip pending">Waiting for approval</span>` : ""}
        </div>
      </div>
    </a>`;
}
