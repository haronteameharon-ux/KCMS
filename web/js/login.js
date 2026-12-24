// Login page: remembered accounts + username/password form.
//
//   Student account  -> tap and go straight in (the device keeps them logged in)
//   Club admin       -> tap, then type the password (login lasts until the
//                       browser closes or 1 hour without activity)
//   School admin     -> tap, then type the password (login lasts until the
//                       browser closes)
import {
  $, esc, icon, initials, busy, getClient, signIn, setActive, rememberedAccounts, forgetAccount,
  rememberAccount, storedStudentId, storedAdminId, HOME_FOR, KIND_LABEL,
  installApp, isInstalled,
} from "./core.js";

import { isSample, sampleAccounts, SAMPLE_PASSWORD } from "./sample.js";
import { photoHTML } from "./photos.js";
import { artHTML } from "./art.js";

// The objects of the clubs, floating behind the form.
$("#auth-art").innerHTML = ["sport", "art", "science", "english", "explorer", "health", "civics", "girls", "trophy", "charity"].map((a) => artHTML(a, { cls: "float", eager: true })).join("");

// The photos beside the form (computers only).
if (innerWidth >= 1000) $("#auth-photos").innerHTML = ["kshs-graduation", "kshs-campus", "kshs-stem", "kshs-assembly", "kshs-green"].map((p) => `<span>${photoHTML(`photo:${p}`, { sizes: "300px", max: 640, eager: true, alt: "" })}</span>`).join("");
$("#show-pw").innerHTML = icon("eye", 19);
$("#show-pw").addEventListener("click", (e) => {
  const on = $("#password").type === "password";
  $("#password").type = on ? "text" : "password";
  e.currentTarget.setAttribute("aria-pressed", on); e.currentTarget.setAttribute("aria-label", on ? "Hide the password" : "Show the password");
  $("#password").focus();
});

const params = new URLSearchParams(location.search);
const form = $("#login-form");
const errorBox = $("#login-error");
let picked = null; // account chosen from the list, or null for "another account"


// ---- install the website as an app ----
if (!isInstalled()) {
  $("#install-btn").classList.remove("hidden");
  $("#install-btn").innerHTML = `${icon("install", 18)} Install the app on this phone`;
  $("#install-btn").addEventListener("click", installApp);
}

// ---- messages from other pages ----
if (params.has("expired")) notice("Your club admin login ended after 1 hour without activity. Enter the password again.");
if (params.has("disabled")) notice("That account is turned off. Ask the school admin.");

if (isSample) showSamples();

// No database yet: say which logins open the sample school (see sample.js).
async function showSamples() {
  const box = document.createElement("div"); box.className = "sample-box"; $("#login-form").before(box);
  const chip = (a, text) => `<button type="button" class="chip-btn" data-sample="${esc(a.username)}">${esc(text)}</button>`;
  try {
    const list = (await sampleAccounts()).filter((a) => a.open), clubs = list.filter((a) => a.kind === "club_admin"), one = (k) => list.find((a) => a.kind === k);
    box.innerHTML = `<p><b>Just looking?</b> Type <b>student</b> and <b>${SAMPLE_PASSWORD}</b>, or tap one. The people are made up and nothing is saved.</p>
      <div class="sample-row">${chip(one("student"), "Student")}${chip(one("school_admin"), "School admin")}</div>
      <details><summary>${clubs.length} club admins</summary><div class="sample-row">${clubs.map((a) => chip(a, a.username)).join("")}</div></details>`;
  } catch { box.innerHTML = `<p>No connection. Check your internet and reload the page.</p>`; }
  box.addEventListener("click", (e) => {
    const b = e.target.closest("[data-sample]"); if (!b) return;
    form.username.value = b.dataset.sample; form.password.value = SAMPLE_PASSWORD; form.requestSubmit();
  });
}

function notice(text) {
  $("#notice").textContent = text;
  $("#notice").classList.remove("hidden");
}
function showLoginError(message) {
  errorBox.textContent = message;
  errorBox.classList.toggle("hidden", !message);
}

// ---- where each account goes after login ----
async function enter(which, kind) {
  setActive(which);
  location.replace(HOME_FOR[kind] ?? "home.html");
}

// A student login is still saved on this device -> check it still works.
async function studentStillLoggedIn(id) {
  if (storedStudentId() !== id) return false;
  const client = getClient("student");
  const { data: { session } } = await client.auth.getSession();
  if (!session) return false;
  const { data: profile, error } = await client.from("profiles").select("is_disabled").eq("id", id).maybeSingle();
  if (error && /fetch|network/i.test(error.message)) return true; // offline: let them in, the page will say so
  return !!profile && !profile.is_disabled;
}

// ---- first visit of the page: decide what to show ----
const accounts = isSample ? [] : rememberedAccounts();

// Older saved student login that isn't in the list yet.
const savedStudent = isSample ? null : storedStudentId();
if (savedStudent && !accounts.some((a) => a.id === savedStudent)) {
  const { data: p } = await getClient("student").from("profiles")
    .select("id, username, full_name, kind").eq("id", savedStudent).maybeSingle();
  if (p) { rememberAccount({ id: p.id, username: p.username, name: p.full_name, kind: p.kind, club: "" }); accounts.unshift(rememberedAccounts()[0]); }
}

// index.html?look=student (or admin, sport-admin, ...) opens the sample school
// straight away, without the login. It does nothing once there is a database.
const look = isSample && /^[a-z.-]{2,40}$/.test(params.get("look") ?? "") ? params.get("look") : "";
const hasAdminAccount = accounts.some((a) => a.kind !== "student");
const quiet = !params.has("switch") && !params.has("expired") && !params.has("disabled");

// Only a student account on this device and it's still logged in: go straight in.
if (look) {
  document.body.classList.add("looking");
  signIn(look, SAMPLE_PASSWORD)
    .then((p) => enter(p.kind === "student" ? "student" : "admin", p.kind))
    .catch(() => { document.body.classList.remove("looking"); showForm(null); });
} else if (quiet && !hasAdminAccount && savedStudent && await studentStillLoggedIn(savedStudent)) {
  await enter("student", "student");
} else if (accounts.length) {
  showPicker();
} else {
  showForm(null);
}

// ------------------------------------------------------------------
function showPicker() {
  $("#login").classList.add("hidden");
  $("#picker").classList.remove("hidden");
  const list = rememberedAccounts();
  const studentId = storedStudentId();
  const adminId = storedAdminId();

  $("#account-list").innerHTML = list.map((a) => {
    const open = (a.kind === "student" && a.id === studentId) || (a.kind !== "student" && a.id === adminId);
    const sub = a.kind === "club_admin" ? `Club admin · ${a.club || "club"}` : KIND_LABEL[a.kind];
    return `
      <div class="account" data-id="${esc(a.id)}">
        <button class="account-main" type="button" data-pick="${esc(a.id)}">
          <span class="avatar ${a.kind === "student" ? "" : "admin"}">${a.kind === "student" ? esc(initials(a.name || a.username)) : icon("key", 16)}</span>
          <span class="account-text"><b>${esc(a.name || a.username)}</b><small>${esc(a.username)} · ${esc(sub)}</small></span>
          <span class="chip ${open ? "ok" : ""}">${open ? "Continue" : `${icon("lock", 13)} Password`}</span>
        </button>
        <button class="icon-btn" type="button" data-forget="${esc(a.id)}" title="Forget on this device" aria-label="Forget ${esc(a.username)} on this device">${icon("x", 16)}</button>
      </div>`;
  }).join("");
}

function showForm(account) {
  picked = account;
  $("#picker").classList.add("hidden");
  $("#login").classList.remove("hidden");
  showLoginError("");
  form.reset();

  if (account) {
    form.username.value = account.username;
    $("#username-field").classList.add("hidden");
    $("#login-title").textContent = account.kind === "student" ? "Log in" : "Admin login";
    $("#login-lead").innerHTML = `Enter the password for <b>${esc(account.username)}</b>${
      account.kind === "club_admin" ? ` (${esc(account.club || "club admin")})` : account.kind === "school_admin" ? " (school admin)" : ""}.`;
    form.password.focus();
  } else {
    $("#username-field").classList.remove("hidden");
    $("#login-title").textContent = "Log in";
    $("#login-lead").textContent = "Use the username and password your school gave you.";
  }
  $("#back-to-picker").classList.toggle("hidden", !rememberedAccounts().length);
}

// ------------------------------------------------------------------
$("#account-list").addEventListener("click", async (e) => {
  const forget = e.target.closest("[data-forget]");
  if (forget) {
    const a = rememberedAccounts().find((x) => x.id === forget.dataset.forget);
    if (!confirm(`Forget ${a?.username ?? "this account"} on this device?`)) return;
    await forgetAccount(forget.dataset.forget);
    rememberedAccounts().length ? showPicker() : showForm(null);
    return;
  }

  const pick = e.target.closest("[data-pick]");
  if (!pick) return;
  const account = rememberedAccounts().find((a) => a.id === pick.dataset.pick);
  if (!account) return;

  if (account.kind === "student") {
    if (await studentStillLoggedIn(account.id)) return enter("student", "student");
    return showForm(account);
  }
  // Admin: straight in only if this same browser tab is still logged in.
  if (storedAdminId() === account.id) return enter("admin", account.kind);
  showForm(account);
});

$("#use-other").addEventListener("click", () => showForm(null));
$("#back-to-picker").addEventListener("click", showPicker);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  showLoginError("");
  const username = form.username.value.trim();
  const password = form.password.value;
  if (!username || !password) return showLoginError("Enter your username and password.");

  await busy(form.querySelector("button[type=submit]"), async () => {
    try {
      const profile = await signIn(username, password);
      await enter(profile.kind === "student" ? "student" : "admin", profile.kind);
    } catch (error) {
      const msg = error?.message ?? "";
      if (/invalid login/i.test(msg)) showLoginError("Wrong username or password.");
      else if (/banned/i.test(msg)) showLoginError("This account is turned off. Ask the school admin.");
      else if (/fetch|network/i.test(msg)) showLoginError("No connection. Check your internet and try again.");
      else showLoginError("Could not log in. Please try again.");
    }
  });
});
