// Things that make the site feel alive: counting numbers, rings, confetti,
// sharing, "add to calendar". All of it stays still for people who asked
// their phone for less movement.
import { esc, icon, toast } from "./core.js";
import { saveBlob } from "./media.js";

export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// Count every [data-count-to] number up from zero, once.
export function countUp(root = document) {
  root.querySelectorAll("[data-count-to]:not([data-counted])").forEach((el) => {
    el.dataset.counted = "1";
    const to = Number(el.dataset.countTo) || 0, suffix = el.dataset.suffix ?? "";
    const show = (v) => { el.textContent = `${Math.round(v).toLocaleString()}${suffix}`; };
    if (calm() || to < 2) return show(to);
    const t0 = performance.now(), ms = Math.min(1100, 450 + to * 12);
    const step = (t) => { const p = Math.min(1, (t - t0) / ms); show(to * (1 - (1 - p) ** 3)); if (p < 1) requestAnimationFrame(step); };
    show(0); requestAnimationFrame(step);
    setTimeout(() => show(to), ms + 400);                    // never leave a half-way number
  });
}
export const num = (n, suffix = "") => `<b class="num" data-count-to="${Number(n) || 0}" data-suffix="${esc(suffix)}">${Number(n) || 0}${esc(suffix)}</b>`;

// A progress ring. part/total, drawn on when it appears.
export function ringHTML(part, total, { size = 92, label = "", stroke = 9 } = {}) {
  const r = (size - stroke) / 2, len = 2 * Math.PI * r, share = total ? Math.min(1, part / total) : 0;
  return `<div class="ring" style="--len:${len.toFixed(1)};--off:${(len * (1 - share)).toFixed(1)};width:${size}px;height:${size}px" role="img" aria-label="${esc(label || `${part} of ${total}`)}">
    <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}" class="ring-bg"/><circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}" class="ring-on ${share ? "" : "none"}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>
    <span>${num(Math.round(share * 100), "%")}</span></div>`;
}

// Small paper confetti in the school's colours.
export function confetti(from = null) {
  if (calm()) return;
  const c = document.createElement("canvas"), r = from?.getBoundingClientRect?.();
  c.className = "confetti"; c.width = innerWidth; c.height = innerHeight;
  (document.querySelector("dialog[open]") ?? document.body).appendChild(c);
  const g = c.getContext("2d"), x0 = r ? r.left + r.width / 2 : innerWidth / 2, y0 = r ? r.top : innerHeight * 0.35;
  const colors = ["#b3142a", "#d4ad62", "#5a3022", "#f3d9da", "#ffffff"];
  const bits = Array.from({ length: 70 }, (_, i) => { const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2, v = 5 + Math.random() * 8; return { x: x0, y: y0, vx: Math.cos(a) * v, vy: Math.sin(a) * v, s: 5 + Math.random() * 6, a: Math.random() * 6, va: (Math.random() - 0.5) * 0.3, c: colors[i % colors.length] }; });
  let n = 0;
  const step = () => {
    g.clearRect(0, 0, c.width, c.height);
    g.globalAlpha = Math.max(0, 1 - n / 95);
    for (const b of bits) { b.x += b.vx; b.y += b.vy; b.vy += 0.24; b.vx *= 0.985; b.a += b.va; g.save(); g.translate(b.x, b.y); g.rotate(b.a); g.fillStyle = b.c; g.beginPath(); g.moveTo(0, -b.s); g.lineTo(b.s * 0.7, 0); g.lineTo(0, b.s); g.lineTo(-b.s * 0.7, 0); g.fill(); g.restore(); }
    if (++n < 95) requestAnimationFrame(step); else c.remove();
  };
  requestAnimationFrame(step);
  setTimeout(() => c.remove(), 4000);
}

export async function share({ title, text = "", url = location.href }) {
  const full = new URL(url, location.href).href;
  if (navigator.share) {
    try { await navigator.share({ title, text, url: full }); } catch { /* closed the share sheet */ }
    return;
  }
  try { await navigator.clipboard.writeText(full); toast("Link copied"); }
  catch { prompt("Copy this link:", full); }
}

// A calendar file every phone can open.
export function icsText({ title, place = "", description = "", starts, ends = null, id = "", allDay = false }) {
  const t = (d) => new Date(d).toISOString().replace(/[-:]|\.\d{3}/g, "");
  const safe = (s) => String(s ?? "").replace(/\\/g, "\\\\").replace(/([,;])/g, "\\$1").replace(/\r?\n/g, "\\n");
  const day = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Addis_Ababa" }).format(new Date(d)).replace(/-/g, "");
  const end = ends ?? new Date(+new Date(starts) + 3600e3);
  const when = allDay ? [`DTSTART;VALUE=DATE:${day(starts)}`] : [`DTSTART:${t(starts)}`, `DTEND:${t(end)}`];
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//KCMS//EN", "BEGIN:VEVENT", `UID:kcms-${id || t(starts)}@kallamino`, `DTSTAMP:${t(Date.now())}`, ...when,
    `SUMMARY:${safe(title)}`, place && `LOCATION:${safe(place)}`, description && `DESCRIPTION:${safe(description)}`,
    "BEGIN:VALARM", "TRIGGER:-PT1H", "ACTION:DISPLAY", `DESCRIPTION:${safe(title)}`, "END:VALARM", "END:VEVENT", "END:VCALENDAR"].filter(Boolean).join("\r\n");
}
export function addToCalendar(ev) {
  saveBlob(new Blob([icsText(ev)], { type: "text/calendar;charset=utf-8" }), `${(ev.title || "event").replace(/[^\p{L}\p{N} _-]+/gu, "").trim().slice(0, 40) || "event"}.ics`);
  toast("Open the file to add it to your calendar");
}

// Slide new content in from the side you moved to.
export function slideIn(el, dir = 1) {
  if (calm() || !el?.animate) return;
  el.animate([{ opacity: 0, transform: `translateX(${dir * 26}px)` }, { opacity: 1, transform: "none" }], { duration: 280, easing: "cubic-bezier(.2,.8,.2,1)" });
}
// Remember where a card was, so the next page can grow out of it.
export function rememberCard(card, name) {
  const r = card.getBoundingClientRect();
  try { sessionStorage.setItem("kcms-from", JSON.stringify({ name, t: Date.now(), x: r.left, y: r.top, w: r.width, h: r.height })); } catch { /* ignore */ }
}
export function growFrom(el, name) {
  let f = null;
  try { f = JSON.parse(sessionStorage.getItem("kcms-from")); sessionStorage.removeItem("kcms-from"); } catch { /* ignore */ }
  if (!f || f.name !== name || Date.now() - f.t > 4000 || calm() || !el.animate) return;
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return;
  el.style.transformOrigin = "0 0";
  el.animate([{ transform: `translate(${f.x - r.left}px, ${f.y - r.top}px) scale(${f.w / r.width}, ${f.h / r.height})`, borderRadius: "16px" }, { transform: "none" }], { duration: 420, easing: "cubic-bezier(.2,.8,.2,1)" });
  [...el.children].forEach((c) => c.animate([{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1 }], { duration: 480 }));
}

// Weather for the school (Open-Meteo, no account needed). Fails silently.
const WX = [[0, "sun", "Clear"], [2, "sun", "Mostly sunny"], [3, "cloud", "Cloudy"], [48, "cloud", "Fog"], [67, "rain", "Rain"], [77, "cloud", "Cold"], [99, "rain", "Showers"]];
export async function weather(lat, lon) {
  const key = "kcms-cache:wx";
  try { const c = JSON.parse(localStorage.getItem(key)); if (c && Date.now() - c.t < 30 * 6e4) return c.data; } catch { /* ignore */ }
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code`, { signal: AbortSignal.timeout?.(6000) });
    const { current } = await res.json();
    const [, ic, label] = WX.find(([max]) => current.weather_code <= max) ?? WX[0];
    const data = { temp: Math.round(current.temperature_2m), icon: ic, label };
    if (!Number.isFinite(data.temp)) return null;
    localStorage.setItem(key, JSON.stringify({ t: Date.now(), data }));
    return data;
  } catch { return null; }
}
export const liveChip = (text = "Live") => `<span class="live-chip"><i></i>${esc(text)}</span>`;
export { icon };

// Cards tilt a little towards the pointer, like something you can pick up.
if (matchMedia("(hover: hover) and (pointer: fine)").matches && !calm()) {
  const sel = ".club-card, .sp-card, .badge.got"; let el = null, raf = 0;
  const flat = () => { if (!el) return; el.style.removeProperty("--rx"); el.style.removeProperty("--ry"); el.classList.remove("tilting"); el = null; };
  document.addEventListener("pointermove", (e) => {
    const card = e.target.closest?.(sel); if (card !== el) flat(); if (!card) return;
    el = card; cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => { if (el !== card) return; const r = card.getBoundingClientRect(); card.classList.add("tilting"); card.style.setProperty("--ry", `${((e.clientX - r.left) / r.width - .5) * 9}deg`); card.style.setProperty("--rx", `${(.5 - (e.clientY - r.top) / r.height) * 9}deg`); });
  }, { passive: true });
  document.documentElement.addEventListener("pointerleave", flat);
}
