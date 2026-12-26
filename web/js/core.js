// Shared code for every page: database clients, remembered accounts,
// login guard, layout (side menu / bottom menu) and helpers.
import { artHTML, artCss } from "./art.js";
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { isSample, sampleFetch, ONLY_LOOKING } from "./sample.js";
import { VAPID_PUBLIC_KEY, SUPABASE_URL, SUPABASE_ANON_KEY, EMAIL_DOMAIN, SCHOOL_NAME, APP_NAME } from "./config.js";

export { SCHOOL_NAME, APP_NAME };

// Features the school admin can switch on per club.
// Add a new feature here once it's built; nothing else is club-specific.
export const FEATURES = [
  { key: "events", label: "Events", hint: "Club events with a photo, date, place and “I'm coming”; reminders the day before" },
  { key: "sports", label: "Sports", hint: "The sports the club offers (football, basketball, volleyball…) with training times and “I want to play”" },
  { key: "showcase", label: "Showcase", hint: "Photos, writing and Telegram video links posted by the club admin" },
  { key: "contests", label: "Contests & Collection", hint: "Votes like “Artwork of the Month”; winners are kept forever" },
  { key: "news", label: "Kallamino News", hint: "Newspaper-style articles the whole school can read" },
  { key: "donations", label: "Donations", hint: "Donation drives, an item board and the organizations the club helps. Donor names stay private" },
  { key: "heritage", label: "Know your country", hint: "Stories about local history and culture (ዓድኻ ፍለጥ)" },
  { key: "quiz", label: "Guess the place", hint: "A photo and 4 choices; answer revealed when it closes; monthly leaderboard" },
  { key: "trace", label: "Trace it", hint: "Anyone can report a problem (trash, no recycle bin, no soap…): find the place on the 3D map, describe it, choose or type what is wrong. The admin approves each report before others see it. Reports clear after 7 days" },
  { key: "fixit", label: "Fix-it board", hint: "Students report a problem spot; the admin moves it Seen → Fixing → Fixed with before/after photos" },
  { key: "clean", label: "Clean areas", hint: "Each class's cleaning area is scored 1-10 every week; the month's best class gets a gold banner" },
  { key: "campaigns", label: "Campaigns", hint: "Cleanup days and tree planting with sign-up, attendance and top helpers" },
  { key: "tips", label: "Tip of the week", hint: "Short health tips on styled text cards (no photos)" },
  { key: "rolemodels", label: "Role models", hint: "Interviews with women and girls students can look up to: one photo and their answers" },
  { key: "scholarships", label: "Scholarships", hint: "The club's own page of scholarships, like the Girls Club has. Every club can post on the school's Scholarships page without this" },
  { key: "football", label: "Football", hint: "Teams, players, competitions (league, knockout, groups), fixtures, line-ups sent by each team's manager, results with goals, cards and ratings, tables and stats" },
  { key: "facilities", label: "Field & equipment", hint: "Students ask to use the field or borrow equipment; the admin approves. No double bookings" },
  { key: "ideas", label: "Ideas & polls", hint: "Students share ideas and suggestions, support each other's and comment; the admin runs polls and shows what was done" },
  { key: "projects", label: "Projects", hint: "Members register projects (team, category, photo), tick off steps and write progress notes until they're done" },
  { key: "opportunities", label: "Classes & competitions", hint: "Online classes and competitions with a poster, an Apply link, Save and deadline reminders" },
  { key: "challenges", label: "Weekly challenges", hint: "Maths and science questions marked by the system, with a points table" },
  { key: "lab", label: "The lab", hint: "Equipment to borrow, and build ideas that show which parts are missing" },
  { key: "debates", label: "Debates", hint: "Sign up to speak for one side; the audience votes before and after" },
  { key: "elections", label: "Elections", hint: "Secret-ballot elections: the admin chooses the candidates, one vote each, counts hidden from everyone until voting closes" },
  { key: "rights", label: "Quotes & rights", hint: "A quote a day, and students' rights in plain words" },
  { key: "ethics", label: "Ethical experiences", hint: "True stories about doing the right thing; names can be hidden" },
  { key: "discoveries", label: "Discoveries", hint: "Students post a photo of something they found and what they noticed" },
  { key: "explore", label: "Exploration challenges", hint: "Clues to find things on campus; a photo is the proof; points and ranks" },
  { key: "words", label: "Word of the day", hint: "One English word a day with sound; students write their own sentences" },
  { key: "library", label: "Library", hint: "Books, texts, quotes and students' own writing" },
  { key: "mistakes", label: "Funny mistakes", hint: "Funny English mistakes and the right way to say it; names can be hidden" },
  { key: "story", label: "Chain story", hint: "Each student adds one sentence to a shared story" },
  { key: "guessing", label: "Guessing game", hint: "Describe a film, singer or character in English and let others guess" },
];
export const hasFeature = (club, key) => Array.isArray(club?.features) && club.features.includes(key);
// Young Explorer has ideas to like or dislike, and no polls.
export const isExplorer = (club) => hasFeature(club, "explore");
export const featureName = (key, club) => (key === "ideas" && isExplorer(club) ? "Exploration ideas" : featureLabel(key));
export const featureLabel = (key) => FEATURES.find((f) => f.key === key)?.label ?? key;

// Can this club admin login run a feature? (an empty list = all features)
// Events belong to the whole club: every admin login of the club can add them.
export function canRun(profile, club, key) {
  if (profile?.kind !== "club_admin" || profile.club_id !== club?.id || !hasFeature(club, key)) return false;
  return key === "events" || !profile.manages?.length || profile.manages.includes(key);
}

// ---- "Install app": adds the website to the home screen (no app store) ----
let installEvent = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installEvent = e;
  document.dispatchEvent(new Event("kcms-installable"));
});
window.addEventListener("appinstalled", () => { installEvent = null; });
export const isInstalled = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

export async function installApp() {
  if (installEvent) {
    installEvent.prompt();
    const { outcome } = await installEvent.userChoice;
    installEvent = null;
    if (outcome === "accepted") toast("KCMS is being added to your home screen");
    return;
  }
  const ios = isIOS();
  const steps = ios
    ? ["Open this page in <b>Safari</b>.", "Tap the <b>Share</b> button (the square with an arrow).", "Choose <b>Add to Home Screen</b>, then <b>Add</b>."]
    : ["Open this page in <b>Chrome</b>.", "Tap the <b>⋮</b> menu at the top right.", "Choose <b>Install app</b> or <b>Add to Home screen</b>."];
  const form = openDialog({
    title: "Install KCMS",
    submitLabel: "Got it",
    body: `<p class="muted">KCMS works like an app: it opens from your home screen, full screen, and loads fast. Nothing is downloaded from an app store.</p>
      <ol class="install-steps">${steps.map((t) => `<li><span>${t}</span></li>`).join("")}</ol>
      <p class="hint">On a computer, look for the install icon at the right end of the address bar.</p>`,
  });
  form.addEventListener("submit", (e) => { e.preventDefault(); form.close(); });
}

// Saved copies of data so pages draw instantly, then refresh.
export function cacheGet(key) {
  try { return JSON.parse(localStorage.getItem(`kcms-cache:${key}`))?.data ?? null; } catch { return null; }
}
export function cacheSet(key, data) {
  try { localStorage.setItem(`kcms-cache:${key}`, JSON.stringify({ t: Date.now(), data })); } catch { /* storage full: ignore */ }
}

// Offline / speed cache for the app files, fonts and photos (see sw.js).
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

// ------------------------------------------------------------------
// Two logins at once
//
// A club admin is also a student, so one device can hold two logins:
//   student login -> kept in localStorage: stays until "Log out",
//                    so students go straight in every time.
//   admin login   -> kept in sessionStorage: gone when the browser or
//                    tab is closed, so the password is asked again.
//                    Club admins are also logged out after 1 hour
//                    without activity.
// ------------------------------------------------------------------

const S = isSample ? "kcms-sample" : "kcms";        // the sample school keeps its logins apart
export const net = isSample ? { global: { fetch: sampleFetch } } : {};
const STORE = {
  student: `${S}-student`,        // student session (localStorage)
  admin: `${S}-admin`,            // admin session (sessionStorage)
  active: `${S}-active`,          // which login this tab is using (sessionStorage)
  adminSeen: `${S}-admin-seen`,   // last activity of the admin login (sessionStorage)
  accounts: `${S}-accounts`,      // accounts remembered on this device (localStorage)
};
export const CLUB_ADMIN_IDLE_MS = 60 * 60 * 1000; // 1 hour

const clients = {};
export function getClient(which) {
  if (!clients[which]) {
    clients[which] = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      ...net,
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        storage: which === "admin" ? window.sessionStorage : window.localStorage,
        storageKey: STORE[which],
      },
    });
  }
  return clients[which];
}

function readStore(storage, key) {
  try { return JSON.parse(storage.getItem(key)); } catch { return null; }
}
export const storedStudentId = () => readStore(localStorage, STORE.student)?.user?.id ?? null;
export const storedAdminId = () => readStore(sessionStorage, STORE.admin)?.user?.id ?? null;

// Pages say which login they need: <body data-account="student|admin|any|login">
const pageAccount = document.body.dataset.account || "student";
export const mode =
  pageAccount === "admin" ? "admin" :
  pageAccount === "any" && sessionStorage.getItem(STORE.active) === "admin" && storedAdminId() ? "admin" :
  "student";

// The database client this page uses.
export const sb = getClient(mode);

// ---- remembered accounts (only names, never passwords) ----
export function rememberedAccounts() {
  const list = readStore(localStorage, STORE.accounts);
  return Array.isArray(list) ? list : [];
}
function saveAccounts(list) {
  localStorage.setItem(STORE.accounts, JSON.stringify(list.slice(0, 6)));
}
export function rememberAccount(account) {
  if (isSample) return;
  saveAccounts([account, ...rememberedAccounts().filter((a) => a.id !== account.id)]);
}
export async function forgetAccount(id) {
  saveAccounts(rememberedAccounts().filter((a) => a.id !== id));
  if (storedStudentId() === id) await getClient("student").auth.signOut({ scope: "local" });
  if (storedAdminId() === id) await getClient("admin").auth.signOut({ scope: "local" });
}

export function setActive(which) {
  sessionStorage.setItem(STORE.active, which);
  if (which === "admin") touchAdmin();
}
function touchAdmin() { sessionStorage.setItem(STORE.adminSeen, String(Date.now())); }
function adminIdleTooLong() {
  const seen = Number(sessionStorage.getItem(STORE.adminSeen) || 0);
  return Date.now() - seen > CLUB_ADMIN_IDLE_MS;
}

// Log in with username + password. Works out whether the account is a
// student or an admin, and keeps the login in the right place.
export async function signIn(username, password) {
  const temp = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    ...net,
    auth: { persistSession: false, autoRefreshToken: false, storageKey: "kcms-temp" },
  });
  const { data, error } = await temp.auth.signInWithPassword({ email: usernameToEmail(username), password });
  if (error) throw error;

  const { data: profile } = await temp.from("profiles")
    .select("id, username, full_name, kind, club_id, is_disabled").eq("id", data.user.id).maybeSingle();
  if (!profile) throw new Error("No profile for this account");
  if (profile.is_disabled) throw new Error("banned");

  let club = "";
  if (profile.kind === "club_admin") {
    const { data: c } = await temp.from("clubs").select("name").eq("id", profile.club_id).maybeSingle();
    club = c?.name ?? "";
  }

  const which = profile.kind === "student" ? "student" : "admin";
  const { error: setErr } = await getClient(which).auth.setSession({
    access_token: data.session.access_token,
    refresh_token: data.session.refresh_token,
  });
  if (setErr) throw setErr;
  setActive(which);
  rememberAccount({ id: profile.id, username: profile.username, name: profile.full_name, kind: profile.kind, club });
  return profile;
}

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

// The KCMS mark: a K whose arms meet at a gold diamond.
export const CREST = `<img class="klogo" src="img/kcms-mark.svg" width="240" height="240" alt="">`;

export function clubStyle(club) {
  return `--club:${esc(club.color)};--club-ink:${inkFor(club.color)}`;
}

// Random folder/file names. Works on plain http too (crypto.randomUUID
// only exists on https), e.g. when running on a school computer.
export function randomId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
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
  if (type !== "error") document.dispatchEvent(new Event("kcms-done"));   // the dashboard counts again what waits
}

// Turn database errors into plain messages.
export function showError(error, fallback = "Something went wrong. Please try again.") {
  console.error(error);
  const msg = error?.message || "";
  if (msg === ONLY_LOOKING) return toast(msg, "error");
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

export function emptyHTML(text, art = "") {
  return `<p class="empty" ${art ? `style="--tab-art:${esc(artCss(art))}"` : ""}>${esc(text)}</p>`;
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
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>',
  switch: '<path d="M7 4 3 8l4 4"/><path d="M3 8h13a4 4 0 0 1 4 4"/><path d="m17 20 4-4-4-4"/><path d="M21 16H8a4 4 0 0 1-4-4"/>',
  lock: '<rect x="5" y="11" width="14" height="9.5" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>',
  heart: '<path d="M12 20s-7.5-4.6-9.2-9.3C1.6 7.3 3.9 4 7.3 4c2 0 3.4 1.1 4.7 2.7C13.3 5.1 14.7 4 16.7 4c3.4 0 5.7 3.3 4.5 6.7C19.5 15.4 12 20 12 20z"/>',
  heartFill: '<path d="M12 20s-7.5-4.6-9.2-9.3C1.6 7.3 3.9 4 7.3 4c2 0 3.4 1.1 4.7 2.7C13.3 5.1 14.7 4 16.7 4c3.4 0 5.7 3.3 4.5 6.7C19.5 15.4 12 20 12 20z" fill="currentColor"/>',
  next: '<path d="m9 18 6-6-6-6"/>',
  download: '<path d="M12 4v12M7 11l5 5 5-5M4 20h16"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  install: '<rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M12 7v7M9 11l3 3 3-3M10 18.5h4"/>',
  news: '<path d="M4 5h13v14H6a2 2 0 0 1-2-2z"/><path d="M17 9h3v8a2 2 0 0 1-2 2"/><path d="M7 9h7M7 12h7M7 15h4"/>',
  gift: '<rect x="3.5" y="9" width="17" height="11.5" rx="1.5"/><path d="M2.5 9h19v3.5h-19zM12 9v11.5M12 9c-1.5-3.5-6-4.5-6-1.5S10 9 12 9zm0 0c1.5-3.5 6-4.5 6-1.5S14 9 12 9z"/>',
  pin: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0C18.5 15 12 21 12 21z"/><circle cx="12" cy="10" r="2.3"/>',
  help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.1-2.4 3.6M12 16.8v.2"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2H4.5z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  map: '<path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20z"/><path d="M9 4v13.5M15 6.5V20"/>',
  wrench: '<path d="M14.5 6.5a4 4 0 0 0 5 5L12 19a2.1 2.1 0 0 1-3-3z"/><path d="M14.5 6.5 17 4l3 3-2.5 2.5"/>',
  sprout: '<path d="M12 21v-9"/><path d="M12 12C12 8 9 5.5 4.5 5.5 4.5 10 7.5 12 12 12zM12 10c0-3.5 2.5-6 7-6 0 4.5-3 6.5-7 6.5"/>',
  broom: '<path d="M19 3 11 11"/><path d="M11 11c-2.5-1-5.5.5-6.5 3L3 21l7-1.5c2.5-1 4-4 3-6.5z"/><path d="M6.5 15.5 9 18"/>',
  chat: '<path d="M4 5.5h16v10H9l-5 4z"/><path d="M8.5 10.5h.01M12 10.5h.01M15.5 10.5h.01"/>',
  bulb: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
  tag: '<path d="M3.5 12.5V4.5a1 1 0 0 1 1-1h8l8 8-9 9z"/><circle cx="8.5" cy="8.5" r="1.6"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
  ball: '<circle cx="12" cy="12" r="8.5"/><path d="m12 7.5 3.8 2.8-1.5 4.4h-4.6l-1.5-4.4zM12 3.5v4M15.8 10.3l4-1.3M14.3 14.7l2.4 3.6M9.7 14.7l-2.4 3.6M8.2 10.3l-4-1.3"/>',
  table: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17M3.5 14.5h17M9 9.5v10"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
  shirt: '<path d="M8 3.5 3.5 6.5 5.5 10l2-1v11.5h9V9l2 1 2-3.5L16 3.5c-.5 1.5-2 2.5-4 2.5S8.5 5 8 3.5z"/>',
  gridPlus: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><path d="M17.5 14v7M14 17.5h7"/>',
  cap: '<path d="m2.5 9 9.5-4.5L21.5 9 12 13.5z"/><path d="M6.5 11v5c1.5 1.5 3.4 2.2 5.5 2.2s4-.7 5.5-2.2v-5M21.5 9v5"/>',
  shield: '<path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.2 7.5 9.5 4.4-1.3 7.5-4.9 7.5-9.5V6z"/><path d="m9 12 2.2 2.2L15.5 10"/>',
  bookmark: '<path d="M6.5 3.5h11v17L12 16.5l-5.5 4z"/>',
  bookmarkFill: '<path d="M6.5 3.5h11v17L12 16.5l-5.5 4z" fill="currentColor"/>',
  phone: '<path d="M5 4h3.5l1.5 4-2 1.5a11 11 0 0 0 6.5 6.5l1.5-2 4 1.5V19a1.5 1.5 0 0 1-1.5 1.5C10 20.5 3.5 14 3.5 5.5A1.5 1.5 0 0 1 5 4z"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  star: '<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>',
  thumbUp: '<path d="M7 11v9H4.2A1.2 1.2 0 0 1 3 18.800v-6.600A1.200 1.200 0 0 1 4.200 11H7Zm0 0 4-7.500a2.300 2.300 0 0 1 2.300 2.300V9.500h5a2 2 0 0 1 2 2.300l-1 6.500A2 2 0 0 1 17.300 20H7"/>',
  thumbDown: '<path d="M17 13V4h2.800A1.200 1.200 0 0 1 21 5.200v6.600a1.200 1.200 0 0 1-1.200 1.200H17Zm0 0-4 7.500a2.300 2.300 0 0 1-2.300-2.300V14.500h-5a2 2 0 0 1-2-2.300l1-6.500A2 2 0 0 1 6.700 4H17"/>',
  arrowUp: '<path d="M12 20V5M6 11l6-6 6 6"/>',
  smile: '<circle cx="12" cy="12" r="8.5"/><path d="M8 13.5c.8 2.2 2.2 3.2 4 3.2s3.2-1 4-3.2zM8.7 9.3h.01M15.3 9.3h.01"/>',
  flag: '<path d="M5.5 21V4M5.5 4.5h12l-2.5 4 2.5 4h-12"/>',
  sound: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"/>',
  compass: '<circle cx="12" cy="12" r="8.5"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  share: '<circle cx="6" cy="12" r="2.6"/><circle cx="17.5" cy="5.8" r="2.6"/><circle cx="17.5" cy="18.2" r="2.6"/><path d="m8.4 10.8 6.8-3.7M8.4 13.2l6.8 3.7"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c.8-4 3.8-6.2 7.5-6.2s6.7 2.2 7.5 6.2"/>',
  cloud: '<path d="M7 18.5a4.2 4.2 0 0 1-.4-8.4 5.5 5.5 0 0 1 10.6 1 3.7 3.7 0 0 1-.2 7.4z"/>',
  rain: '<path d="M7 15a4.2 4.2 0 0 1-.4-8.4 5.5 5.5 0 0 1 10.6 1 3.7 3.7 0 0 1-.2 7.4M8.5 18l-1 2.5M12.5 18l-1 2.5M16.5 18l-1 2.5"/>',
  flame: '<path d="M12 21a6.5 6.5 0 0 0 6.5-6.5c0-4.5-4-6-4.5-10.5-3 1.5-4.5 4-4.3 7-1-.5-1.7-1.4-2-2.5-1.4 1.6-2.2 3.7-2.2 6A6.5 6.5 0 0 0 12 21z"/>',
  dots: '<path d="M5 12h.01M12 12h.01M19 12h.01"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H4.5a3.5 3.5 0 0 0 3.6 4M16 6h3.5a3.5 3.5 0 0 1-3.6 4M12 13v4M8 20h8M9.5 17h5"/>',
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
export const KIND_LABEL = { student: "Student", club_admin: "Club admin", school_admin: "School admin" };

const never = new Promise(() => {}); // pauses the page while redirecting

// Call at the top of every page except login.
// `kinds` = which account kinds may open this page.
export async function requireUser(kinds = ["student", "club_admin", "school_admin"]) {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    location.replace(mode === "admin" ? "index.html?switch=1" : "index.html");
    return never;
  }

  // Seen before on this device: open the page at once with the saved copy and
  // check in the background. The database checks every request by itself.
  const key = `me:${session.user.id}`, saved = cacheGet(key);
  const ask = () => sb.from("profiles").select("*").eq("id", session.user.id).maybeSingle();
  if (saved && kinds.includes(saved.kind)) {
    if (mode === "admin" && saved.kind === "club_admin") {
      if (adminIdleTooLong()) return expireAdmin();
      watchAdminActivity();
    }
    ask().then(async ({ data, error: err }) => {
      if (err) return;                                    // offline: keep going
      if (!data || data.is_disabled) {
        try { localStorage.removeItem(`kcms-cache:${key}`); } catch { /* ignore */ }
        await sb.auth.signOut({ scope: "local" });
        return location.replace("index.html?disabled=1");
      }
      cacheSet(key, data);
      if (["kind", "club_id", "full_name", "grade"].some((k) => data[k] !== saved[k]) || String(data.manages) !== String(saved.manages)) location.reload();
    });
    return saved;
  }

  const { data: profile, error } = await ask();

  if (error && /fetch|network/i.test(error.message)) {
    document.body.innerHTML = `<div class="offline"><h1>No connection</h1><p>Check your internet and reload the page.</p><button class="btn primary" onclick="location.reload()">Try again</button></div>`;
    return never;
  }
  if (error || !profile || profile.is_disabled) {
    await sb.auth.signOut({ scope: "local" });
    location.replace("index.html?disabled=1");
    return never;
  }

  // Club admins: logged out after 1 hour without activity.
  if (mode === "admin" && profile.kind === "club_admin") {
    if (adminIdleTooLong()) return expireAdmin();
    watchAdminActivity();
  }

  if (!kinds.includes(profile.kind)) {
    location.replace(HOME_FOR[profile.kind]);
    return never;
  }
  cacheSet(key, profile);
  return profile;
}

export const banText = "Your account is turned off by the school admin. Go to them in person to turn it back on.";

async function expireAdmin() {
  await getClient("admin").auth.signOut({ scope: "local" });
  sessionStorage.setItem(STORE.active, "student");
  location.replace("index.html?expired=1");
  return never;
}

function watchAdminActivity() {
  touchAdmin();
  let last = 0;
  const onActivity = () => {
    if (Date.now() - last > 15000) { last = Date.now(); touchAdmin(); }
  };
  ["click", "keydown", "touchstart", "scroll"].forEach((ev) =>
    window.addEventListener(ev, onActivity, { passive: true }));
  const check = () => { if (adminIdleTooLong()) expireAdmin(); };
  setInterval(check, 30000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
}

// Log out of the login this page is using. The account stays in the
// remembered list (as a name only) so it's one tap + password next time.
export async function logout() {
  await sb.auth.signOut({ scope: "local" });
  if (mode === "admin") sessionStorage.setItem(STORE.active, "student");
  location.replace("index.html?switch=1");
}

// One look for everyone (the old dark theme was removed; forget the choice).
try { localStorage.removeItem("kcms-theme"); } catch {}

// ------------------------------------------------------------------
// Page layout: side menu on computers, bottom menu on phones
// ------------------------------------------------------------------

// options: { active, crumbs: ["Dashboard", "Overview"], club }
export function renderShell(profile, { active = "", crumbs = [], club = null } = {}) {
  const items = {
    student: [
      { key: "home", href: "home.html", icon: "home", label: "Home" },
      { key: "clubs", href: "home.html#all-clubs", icon: "grid", label: "Clubs" },
      { key: "others", href: "other-clubs.html", icon: "gridPlus", label: "Other clubs" },
      { key: "map", href: "campus.html", icon: "pin", label: "Trace it" },
      { key: "scholarships", href: "scholarships.html", icon: "cap", label: "Scholarships" },
      { key: "me", href: "me.html", icon: "user", label: "Me" },
    ],
    club_admin: [
      { key: "dashboard", href: "club-admin.html", icon: "home", label: "Dashboard" },
      { key: "view", href: club ? `club.html?c=${encodeURIComponent(club.slug)}` : "club.html", icon: "eye", label: "Club page" },
      { key: "map", href: "campus.html", icon: "pin", label: "Trace it" },
      { key: "scholarships", href: "scholarships.html", icon: "cap", label: "Scholarships" },
    ],
    school_admin: [
      { key: "dashboard", href: "admin.html", icon: "home", label: "Dashboard" },
      { key: "clubs", href: "admin.html#clubs", icon: "grid", label: "Clubs" },
      { key: "people", href: "admin.html#people", icon: "users", label: "People" },
      { key: "news", href: "admin.html#news", icon: "megaphone", label: "News" },
      { key: "map", href: "campus.html", icon: "pin", label: "Trace it" },
      { key: "scholarships", href: "scholarships.html", icon: "cap", label: "Scholarships" },
    ],
  }[profile.kind] ?? [];

  const navLinks = items.map((i) => `
    <a href="${i.href}" data-nav="${i.key}" class="nav-item ${i.key === active ? "active" : ""}" ${i.key === active ? 'aria-current="page"' : ""} title="${i.label}" aria-label="${i.label}">
      ${icon(i.icon)}<span>${i.label}</span>
    </a>`).join("");

  const name = displayName(profile);
  const avatarBtn = (extra = "") =>
    `<button class="avatar avatar-btn ${extra}" data-account-menu aria-haspopup="true" aria-label="Account menu" title="${esc(name)}">${esc(initials(name))}</button>`;

  const shell = document.createElement("div");
  shell.className = "app";
  shell.innerHTML = `
    <aside class="sidebar">
      <a class="logo" href="${HOME_FOR[profile.kind]}" aria-label="${APP_NAME} home">${CREST}</a>
      <nav class="side-nav">${navLinks}</nav>
      ${avatarBtn("side-avatar")}
    </aside>
    <div class="main">
      <header class="topbar">
        <div class="top-left">
          <a class="top-logo" href="${HOME_FOR[profile.kind]}" aria-label="${APP_NAME} home">${CREST}</a>
          <div class="crumbs">${crumbs.map((c, i) =>
            `<span class="${i === crumbs.length - 1 ? "current" : ""}">${esc(c)}</span>`).join('<span class="sep">/</span>')}</div>
        </div>
        <div class="topbar-right">
          <button class="bell" type="button" data-search aria-label="Search" title="Search (press /)">${icon("search", 21)}</button>
          <button class="bell" type="button" data-bell aria-haspopup="true" aria-label="Notifications" title="Notifications">${icon("bell", 21)}<i class="bell-count" hidden></i></button>
          <button class="who" data-account-menu><b>${esc(name)}</b><small>${KIND_LABEL[profile.kind]}</small></button>
          ${avatarBtn("top-avatar")}
        </div>
      </header>
      <main class="content" id="content"></main>
    </div>
    <nav class="bottom-nav ${items.length > 5 ? "six" : ""}"><i class="nav-pill" aria-hidden="true"></i>${navLinks}</nav>`;

  // Move the page's own markup into the content area.
  const page = $("#page");
  shell.querySelector("#content").append(...page.childNodes);
  page.replaceWith(shell);

  $$("[data-account-menu]", shell).forEach((b) =>
    b.addEventListener("click", (e) => { e.stopPropagation(); openAccountMenu(b, profile); }));
  initBell(shell.querySelector("[data-bell]"), profile);
  initSearch(profile);
  setActiveNav(active);
  initOffline();
  return shell;
}

// Move the coloured pill of the phone menu to the open page. It starts
// where it was on the last page, so changing pages feels like one move.
export function setActiveNav(key) {
  $$("[data-nav]").forEach((a) => {
    const on = a.dataset.nav === key;
    a.classList.toggle("active", on);
    on ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
  });
  const pill = $(".nav-pill"), on = $(".bottom-nav .active");
  if (!pill || !on) { pill?.style.setProperty("opacity", "0"); return; }
  const place = (el) => { pill.style.transform = `translateX(${el.offsetLeft}px)`; pill.style.width = `${el.offsetWidth}px`; };
  let last = null;
  try { last = sessionStorage.getItem("kcms-nav"); sessionStorage.setItem("kcms-nav", key); } catch { /* ignore */ }
  const from = last && $(`.bottom-nav [data-nav="${CSS.escape(last)}"]`);
  if (from && !pill.dataset.ready) { pill.style.transition = "none"; place(from); void pill.offsetWidth; pill.style.transition = ""; }
  pill.style.opacity = "1";
  place(on);
  if (!pill.dataset.ready) {
    pill.dataset.ready = "1";
    const again = () => { const now = $(".bottom-nav .active"); if (now) place(now); };
    addEventListener("resize", again); document.fonts?.ready.then(again);
    if ("ResizeObserver" in window) new ResizeObserver(again).observe($(".bottom-nav"));   // also when a scroll bar appears
  }
}

// Search: the glass button, "/" on a keyboard, or any [data-search] button.
function initSearch(profile) {
  const open = async () => (await import("./search.js")).openSearch(profile);
  document.addEventListener("click", (e) => { if (e.target.closest("[data-search]")) open().catch((err) => showError(err, "Could not open search.")); });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "/" || e.ctrlKey || e.metaKey || e.target.closest("input, textarea, select, [contenteditable]") || $("dialog[open]")) return;
    e.preventDefault(); open();
  });
}

// A small line at the top while there is no internet.
function initOffline() {
  const bar = document.createElement("div");
  bar.className = "offline-bar"; bar.setAttribute("role", "status");
  const draw = () => {
    if (!navigator.onLine) { bar.textContent = "No internet. You're seeing saved pages."; bar.classList.add("show"); bar.classList.remove("back"); }
    else if (bar.classList.contains("show")) { bar.textContent = "Back online"; bar.classList.add("back"); setTimeout(() => bar.classList.remove("show"), 1600); }
  };
  document.body.appendChild(bar);
  addEventListener("online", draw); addEventListener("offline", draw); draw();
}

// Change your own password: the current one is checked first.
export function passwordDialog(profile) {
  const form = openDialog({
    title: "Change password", submitLabel: "Change password", art: "lock",
    body: `
      <div class="field"><label for="pw-old">Current password</label><input id="pw-old" name="old" type="password" autocomplete="current-password" required></div>
      <div class="field"><label for="pw-new">New password</label><input id="pw-new" name="new1" type="password" autocomplete="new-password" minlength="8" required>
        <p class="hint">At least 8 characters. Don't use your name or your username.</p></div>
      <div class="field"><label for="pw-new2">New password again</label><input id="pw-new2" name="new2" type="password" autocomplete="new-password" required></div>`,
  });
  form.addEventListener("input", () => form.showError(""));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const old = form.old.value, pw = form.new1.value;
    if (!old) return form.showError("Type your current password.");
    if (pw.length < 8) return form.showError("The new password needs at least 8 characters.");
    if (pw.toLowerCase().includes(profile.username.toLowerCase())) return form.showError("Don't put your username in the password.");
    if (pw !== form.new2.value) return form.showError("The two new passwords are not the same.");
    if (pw === old) return form.showError("Choose a password that is different from the current one.");
    await busy(e.submitter, async () => {
      const temp = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { ...net, auth: { persistSession: false, autoRefreshToken: false, storageKey: "kcms-check" } });
      const { error: wrong } = await temp.auth.signInWithPassword({ email: usernameToEmail(profile.username), password: old });
      if (wrong) return form.showError(/fetch|network/i.test(wrong.message) ? "No connection. Check your internet and try again." : "The current password is not right.");
      temp.auth.signOut({ scope: "local" }).catch(() => {});
      const { error: err } = await sb.auth.updateUser({ password: pw });
      if (err) return form.showError(/weak|short/i.test(err.message) ? "That password is too easy to guess. Try a longer one." : "Could not change the password. Please try again.");
      form.close();
      toast("Password changed");
    });
  });
}

// Small menu under the avatar: switch account, install, log out.
function openAccountMenu(anchor, profile) {
  $(".account-menu")?.remove();
  const otherAccounts = rememberedAccounts().filter((a) => a.id !== profile.id).length;
  const menu = document.createElement("div");
  menu.className = "account-menu";
  menu.setAttribute("role", "menu");
  menu.innerHTML = `
    <div class="am-head">
      <span class="avatar">${esc(initials(displayName(profile)))}</span>
      <div><b>${esc(displayName(profile))}</b><small>${esc(profile.username)} · ${KIND_LABEL[profile.kind]}</small></div>
    </div>
    ${profile.kind === "student" ? `<button role="menuitem" data-am="me">${icon("chart", 18)}<span>My progress</span></button>` : ""}
    <button role="menuitem" data-am="help">${icon("help", 18)}<span>Help & questions</span></button>
    <button role="menuitem" data-am="password">${icon("key", 18)}<span>Change password</span></button>
    ${isInstalled() ? "" : `<button role="menuitem" data-am="install">${icon("install", 18)}<span>Install app</span></button>`}
    <button role="menuitem" data-am="switch">${icon("switch", 18)}
      <span>Switch account${otherAccounts ? ` <small class="muted">(${otherAccounts} more)</small>` : ""}</span></button>
    <button role="menuitem" data-am="logout" class="danger">${icon("logout", 18)}<span>Log out</span></button>`;
  document.body.appendChild(menu);

  // Place it next to the button that opened it, kept on screen.
  const r = anchor.getBoundingClientRect();
  const w = menu.offsetWidth, h = menu.offsetHeight;
  let top = r.bottom + 8, left = r.right - w;
  if (top + h > innerHeight - 8) top = r.top - h - 8;
  if (left < 8) left = Math.min(r.left, innerWidth - w - 8);
  menu.style.top = `${Math.max(8, top)}px`;
  menu.style.left = `${Math.max(8, left)}px`;

  const close = () => { menu.remove(); document.removeEventListener("click", outside); document.removeEventListener("keydown", onKey); };
  const outside = (e) => { if (!menu.contains(e.target)) close(); };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  setTimeout(() => { document.addEventListener("click", outside); document.addEventListener("keydown", onKey); });

  menu.addEventListener("click", (e) => {
    const action = e.target.closest("[data-am]")?.dataset.am;
    if (action === "me") location.href = "me.html";
    if (action === "help") location.href = "help.html";
    if (action === "password") { close(); passwordDialog(profile); }
    if (action === "switch") location.href = "index.html?switch=1";
    if (action === "install") { close(); installApp(); }
    if (action === "logout") logout();
  });
  menu.querySelector("button")?.focus();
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
export function openDialog({ title, body, submitLabel = "Save", danger = false, art = "", cls = "" }) {
  const dlg = document.createElement("dialog");
  dlg.className = `dialog ${cls}`.trim();
  dlg.innerHTML = `
    <form method="dialog" novalidate>
      <div class="dialog-head">
        ${artHTML(art, { cls: "dialog-art", eager: true })}<h2>${esc(title)}</h2>
        <button type="button" class="icon-btn" data-close aria-label="Close">${icon("x")}</button>
      </div>
      <div class="dialog-body">${body}</div>
      <div class="form-error hidden" role="alert"></div>
      <div class="form-actions">
        <button class="btn ${danger ? "danger" : submitLabel === "Close" ? "" : "primary"}" type="submit">${esc(submitLabel)}</button>
        <button class="btn ghost" type="button" data-close>Cancel</button>
      </div>
    </form>`;
  document.body.appendChild(dlg);
  dlg.addEventListener("close", () => dlg.remove());
  const shut = () => {
    if (!dlg.open || dlg.classList.contains("closing")) return;
    dlg.classList.add("closing");
    setTimeout(() => dlg.close(), matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 150);
  };
  $$("[data-close]", dlg).forEach((b) => b.addEventListener("click", shut));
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


// ------------------------------------------------------------------
// Notifications: the bell, its panel, and phone notifications.
// Rows are written by the database (see 05_trace_notifications.sql).
// ------------------------------------------------------------------
export function timeAgo(iso) {
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}
let bellTimer = 0;
async function refreshBell(btn) {
  const { count, error } = await sb.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null);
  if (error) return;
  const badge = btn.querySelector(".bell-count");
  badge.hidden = !count;
  badge.textContent = count > 9 ? "9+" : String(count);
  btn.setAttribute("aria-label", count ? `Notifications, ${count} new` : "Notifications");
}
function initBell(btn, profile) {
  if (!btn) return;
  refreshBell(btn);
  clearInterval(bellTimer);
  bellTimer = setInterval(() => { if (!document.hidden) refreshBell(btn); }, 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshBell(btn); });
  btn.addEventListener("click", (e) => { e.stopPropagation(); openBell(btn, profile); });
}
const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && !!VAPID_PUBLIC_KEY;
async function pushState() {
  if (!pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return "off";
  const { data } = await sb.from("push_subscriptions").select("endpoint").eq("endpoint", sub.endpoint).maybeSingle();
  return data ? "on" : "off";
}
function b64ToBytes(b64) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
async function turnPushOn() {
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("Notifications are blocked for this site. Allow them in your browser settings.");
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID_PUBLIC_KEY) }));
  const j = sub.toJSON();
  const { error } = await sb.rpc("save_push_subscription", { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
  if (error) throw error;
}
async function turnPushOff() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) await sb.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
}
async function openBell(anchor, profile) {
  if ($(".bell-panel")) { $(".bell-panel").remove(); return; }
  const panel = document.createElement("div");
  panel.className = "bell-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Notifications");
  panel.innerHTML = `<div class="bp-head"><b>Notifications</b></div><div class="bp-list"><p class="muted small" style="padding:1rem">Loading…</p></div><div class="bp-foot"></div>`;
  document.body.appendChild(panel);
  const r = anchor.getBoundingClientRect();
  panel.style.top = `${Math.round(r.bottom + 8)}px`;
  if (innerWidth > 560) panel.style.left = `${Math.max(8, Math.min(r.right - panel.offsetWidth, innerWidth - panel.offsetWidth - 8))}px`;

  const close = () => { panel.remove(); document.removeEventListener("click", outside); document.removeEventListener("keydown", onKey); };
  const outside = (e) => { if (!panel.contains(e.target) && !anchor.contains(e.target)) close(); };
  const onKey = (e) => { if (e.key === "Escape") { close(); anchor.focus(); } };
  setTimeout(() => { document.addEventListener("click", outside); document.addEventListener("keydown", onKey); });

  const { data, error } = await sb.from("notifications").select("id, kind, title, body, link, created_at, read_at")
    .order("created_at", { ascending: false }).limit(30);
  const list = panel.querySelector(".bp-list");
  if (error) { list.innerHTML = `<p class="muted small" style="padding:1rem">Could not load notifications.</p>`; return; }
  list.innerHTML = data.length ? data.map((n) => `
    <a class="bp-item ${n.read_at ? "" : "new"}" href="${esc(n.link || "#")}" data-id="${n.id}">
      <b>${esc(n.title)}</b>${n.body ? `<span>${esc(n.body)}</span>` : ""}<small>${timeAgo(n.created_at)}</small>
    </a>`).join("") : `<div class="bp-empty">${icon("bell", 26)}<p>Nothing yet. You'll hear about join requests, club news, contests and your Trace it reports here.</p></div>`;
  if (data.some((n) => !n.read_at)) {
    await sb.from("notifications").update({ read_at: new Date().toISOString() }).is("read_at", null);
    refreshBell(anchor);
  }

  // Phone notifications switch
  const foot = panel.querySelector(".bp-foot");
  const drawFoot = async () => {
    const st = await pushState();
    if (st === "unsupported") { foot.innerHTML = isInstalled() || !VAPID_PUBLIC_KEY ? "" : `<p class="muted small">Install the app to get notifications on your phone.</p>`; return; }
    foot.innerHTML = st === "blocked"
      ? `<p class="muted small">Phone notifications are blocked. Allow them for this site in your browser settings.</p>`
      : `<div class="bp-push"><span>${icon("bell", 17)} Phone notifications</span>
          <button type="button" class="btn small ${st === "on" ? "" : "primary"}" data-push="${st === "on" ? "off" : "on"}">${st === "on" ? "Turn off" : "Turn on"}</button></div>`;
  };
  foot.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-push]"); if (!b) return;
    b.disabled = true;
    try { b.dataset.push === "on" ? await turnPushOn() : await turnPushOff(); toast(b.dataset.push === "on" ? "Phone notifications on" : "Phone notifications off"); }
    catch (err) { toast(err.message || "Could not change phone notifications", "error"); }
    drawFoot();
  });
  drawFoot();
}
