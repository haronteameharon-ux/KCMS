// Shared code for every page: database client, login guard,
// layout (side menu / bottom menu), and small helpers.
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_ANON_KEY, EMAIL_DOMAIN, SCHOOL_NAME, APP_NAME } from "./config.js";

// persistSession keeps people logged in on their device until they
// press "Log out", so students don't have to log in every time.
export const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: "kcms-session" },
});
export { SCHOOL_NAME, APP_NAME };

// ------------------------------------------------------------------
// Helpers
// ------------------------------------------------------------------

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// Always pass user-written text through esc() before putting it in HTML.
export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

export const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;

export function usernameToEmail(username) {
  return `${username.trim().toLowerCase()}@${EMAIL_DOMAIN}`;
}

export function formatDate(iso) {
  const d = new Date(iso);
  const s = (Date.now() - d.getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} d ago`;
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export function initials(name) {
  return (name || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
}

export function displayName(p) {
  return p?.full_name || p?.username || "Unknown";
}

// Dark or light text, whichever reads better on a club's colour.
export function inkFor(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return "#141416";
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.28 ? "#141416" : "#ffffff";
}

export function clubStyle(club) {
  return `--club:${esc(club.color)};--club-ink:${inkFor(club.color)}`;
}

// Readable random password for handing out (no 0/O, 1/l/I).
export function makePassword(length = 8) {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint32Array(length));
  return [...bytes].map((n) => chars[n % chars.length]).join("");
}

let toastTimer;
export function toast(message, type = "ok") {
  let el = $("#toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    el.setAttribute("role", "status");
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.className = `toast show ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
}

// Turn database errors into plain messages.
export function showError(error, fallback = "Something went wrong. Please try again.") {
  console.error(error);
  const msg = error?.message || "";
  if (/row-level security|permission denied/i.test(msg)) toast("You don't have permission to do that.", "error");
  else if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) toast("No connection. Check your internet and try again.", "error");
  else if (/duplicate key/i.test(msg)) toast("That already exists.", "error");
  else if (/Only the (club|school) admin/i.test(msg)) toast(msg.replace(/^.*?(Only)/, "$1"), "error");
  else toast(fallback, "error");
}

// Disable a button while something runs so it can't be pressed twice.
export async function busy(button, fn) {
  if (!button) return fn();
  const html = button.innerHTML;
  button.disabled = true;
  button.textContent = "Please wait…";
  try { return await fn(); }
  finally { button.disabled = false; button.innerHTML = html; }
}

// Call the secure server function (school admin only).
export async function manageAccounts(payload) {
  const { data, error } = await sb.functions.invoke("manage-accounts", { body: payload });
  if (error) {
    let message = "The account server didn't answer. Check the setup in the README.";
    try {
      const body = await error.context.json();
      if (body?.error) message = body.error;
    } catch { /* not JSON */ }
    throw new Error(message);
  }
  return data;
}

export function emptyHTML(text) {
  return `<p class="empty">${esc(text)}</p>`;
}

// ------------------------------------------------------------------
// Icons (inline SVG so they work offline and load instantly)
// ------------------------------------------------------------------

const ICON_PATHS = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.4 3.3-5.5 6.5-5.5s5.9 2.1 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c2 .7 3.2 2.5 3.5 5.2"/>',
  megaphone: '<path d="M3 10v4a1 1 0 0 0 1 1h3l6 4V5L7 9H4a1 1 0 0 0-1 1z"/><path d="M17 8.5a5 5 0 0 1 0 7"/>',
  inbox: '<path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5 5h14l2 8v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6z"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  logout: '<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4"/><path d="M10 17l-5-5 5-5M5 12h11"/>',
  arrow: '<path d="M7 17 17 7M8 7h9v9"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M14 9l2 2"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14 6l4 4"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
  ban: '<circle cx="12" cy="12" r="8.5"/><path d="m6 6 12 12"/>',
};

export function icon(name, size = 20) {
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name] ?? ""}</svg>`;
}

// ------------------------------------------------------------------
// Login guard
// ------------------------------------------------------------------

export const HOME_FOR = {
  student: "home.html",
  club_admin: "club-admin.html",
  school_admin: "admin.html",
};

const never = new Promise(() => {}); // pauses the page while redirecting

// Call at the top of every page except login.
// `kinds` = which account kinds may open this page.
export async function requireUser(kinds = ["student", "club_admin", "school_admin"]) {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { location.replace("index.html"); return never; }

  const { data: profile, error } = await sb
    .from("profiles").select("*").eq("id", session.user.id).maybeSingle();

  if (error && /fetch|network/i.test(error.message)) {
    document.body.innerHTML = `<div class="offline"><h1>NO CONNECTION</h1><p>Check your internet and reload the page.</p><button class="btn" onclick="location.reload()">Try again</button></div>`;
    return never;
  }
  if (error || !profile || profile.is_disabled) {
    await sb.auth.signOut();
    location.replace("index.html?disabled=1");
    return never;
  }
  if (!kinds.includes(profile.kind)) {
    location.replace(HOME_FOR[profile.kind]);
    return never;
  }
  return profile;
}

export async function logout() {
  await sb.auth.signOut();
  location.replace("index.html");
}

// ------------------------------------------------------------------
// Page layout: side menu on computers, bottom menu on phones
// ------------------------------------------------------------------

// options: { active, crumbs: ["Dashboard", "Overview"], club }
export function renderShell(profile, { active = "", crumbs = [], club = null } = {}) {
  const items = {
    student: [
      { key: "home", href: "home.html", icon: "home", label: "Home" },
      { key: "clubs", href: "home.html#all-clubs", icon: "grid", label: "Clubs" },
    ],
    club_admin: [
      { key: "dashboard", href: "club-admin.html", icon: "home", label: "Dashboard" },
      { key: "view", href: club ? `club.html?c=${encodeURIComponent(club.slug)}` : "club.html", icon: "eye", label: "Club page" },
    ],
    school_admin: [
      { key: "dashboard", href: "admin.html", icon: "home", label: "Dashboard" },
      { key: "clubs", href: "admin.html#clubs", icon: "grid", label: "Clubs" },
      { key: "people", href: "admin.html#people", icon: "users", label: "People" },
      { key: "news", href: "admin.html#news", icon: "megaphone", label: "News" },
    ],
  }[profile.kind] ?? [];

  const navLinks = items.map((i) => `
    <a href="${i.href}" class="nav-item ${i.key === active ? "active" : ""}" title="${i.label}" aria-label="${i.label}">
      ${icon(i.icon)}<span>${i.label}</span>
    </a>`).join("");

  const name = displayName(profile);
  const kindLabel = { student: "Student", club_admin: "Club admin", school_admin: "School admin" }[profile.kind];

  const shell = document.createElement("div");
  shell.className = "app";
  shell.innerHTML = `
    <aside class="sidebar">
      <a class="logo" href="${HOME_FOR[profile.kind]}" aria-label="${APP_NAME} home">K</a>
      <nav class="side-nav">${navLinks}</nav>
      <button class="nav-item logout-btn" title="Log out" aria-label="Log out">${icon("logout")}<span>Log out</span></button>
      <span class="avatar side-avatar" title="${esc(name)}">${esc(initials(name))}</span>
    </aside>
    <div class="main">
      <header class="topbar">
        <div class="crumbs">${crumbs.map((c, i) =>
          `<span class="${i === crumbs.length - 1 ? "current" : ""}">${esc(c)}</span>`).join('<span class="sep">/</span>')}</div>
        <div class="topbar-right">
          <span class="who"><b>${esc(name)}</b><small>${kindLabel}</small></span>
          <span class="avatar">${esc(initials(name))}</span>
        </div>
      </header>
      <main class="content" id="content"></main>
    </div>
    <nav class="bottom-nav">${navLinks}
      <button class="nav-item logout-btn" aria-label="Log out">${icon("logout")}<span>Log out</span></button>
    </nav>`;

  // Move the page's own markup into the content area.
  const page = $("#page");
  shell.querySelector("#content").append(...page.childNodes);
  page.replaceWith(shell);

  $$(".logout-btn", shell).forEach((b) => b.addEventListener("click", logout));
  return shell;
}

// ------------------------------------------------------------------
// Shared pieces of UI
// ------------------------------------------------------------------

export function announcementHTML(a, { canDelete = false, source = "" } = {}) {
  return `
    <article class="note" data-id="${a.id}">
      <div class="note-head">
        ${source ? `<span class="chip" style="${source.style ?? ""}">${esc(source.label)}</span>` : ""}
        <time datetime="${esc(a.created_at)}">${formatDate(a.created_at)}</time>
        ${canDelete ? `<button class="icon-btn danger" data-delete-announcement="${a.id}" title="Delete" aria-label="Delete announcement">${icon("trash", 16)}</button>` : ""}
      </div>
      <h3>${esc(a.title)}</h3>
      <p>${esc(a.body).replace(/\n/g, "<br>")}</p>
    </article>`;
}

// Simple modal dialog. Returns the form element.
export function openDialog({ title, body, submitLabel = "Save", danger = false }) {
  const dlg = document.createElement("dialog");
  dlg.className = "dialog";
  dlg.innerHTML = `
    <form method="dialog" novalidate>
      <div class="dialog-head">
        <h2>${esc(title)}</h2>
        <button type="button" class="icon-btn" data-close aria-label="Close">${icon("x")}</button>
      </div>
      <div class="dialog-body">${body}</div>
      <div class="form-error hidden" role="alert"></div>
      <div class="form-actions">
        <button class="btn ${danger ? "danger" : ""}" type="submit">${esc(submitLabel)}</button>
        <button class="btn ghost" type="button" data-close>Cancel</button>
      </div>
    </form>`;
  document.body.appendChild(dlg);
  dlg.addEventListener("close", () => dlg.remove());
  $$("[data-close]", dlg).forEach((b) => b.addEventListener("click", () => dlg.close()));
  dlg.showModal();
  const form = $("form", dlg);
  form.showError = (msg) => {
    const box = $(".form-error", form);
    box.textContent = msg;
    box.classList.toggle("hidden", !msg);
  };
  form.close = () => dlg.close();
  return form;
}
