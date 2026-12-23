import { sb, $, usernameToEmail, busy, HOME_FOR } from "./core.js";

const form = $("#login-form");
const errorBox = $("#login-error");

function showLoginError(message) {
  errorBox.textContent = message;
  errorBox.classList.remove("hidden");
}

// Send a logged-in person to the right page for their account.
async function goHome(userId) {
  const { data: profile } = await sb.from("profiles").select("kind, is_disabled").eq("id", userId).maybeSingle();
  if (!profile || profile.is_disabled) {
    await sb.auth.signOut();
    showLoginError("This account is turned off. Ask the school admin.");
    return;
  }
  location.replace(HOME_FOR[profile.kind] ?? "home.html");
}

if (new URLSearchParams(location.search).has("disabled")) {
  showLoginError("This account is turned off. Ask the school admin.");
}

// Already logged in on this device? Skip the form.
const { data: { session } } = await sb.auth.getSession();
if (session) await goHome(session.user.id);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  errorBox.classList.add("hidden");

  const username = form.username.value.trim();
  const password = form.password.value;
  if (!username || !password) return showLoginError("Enter your username and password.");

  await busy(form.querySelector("button"), async () => {
    const { data, error } = await sb.auth.signInWithPassword({ email: usernameToEmail(username), password });
    if (error) {
      if (/invalid login/i.test(error.message)) showLoginError("Wrong username or password.");
      else if (/banned/i.test(error.message)) showLoginError("This account is turned off. Ask the school admin.");
      else if (/fetch|network/i.test(error.message)) showLoginError("No connection. Check your internet and try again.");
      else showLoginError("Could not log in. Please try again.");
      return;
    }
    await goHome(data.user.id);
  });
});
