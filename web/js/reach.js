// Messages on the phone: the pop-ups of the app, and the school's Telegram bot.
// Both send what is in the bell. The bell, Me, Home and the dashboards draw
// these switches; the school admin turns the whole thing on (reachAdmin).
// The rules are in supabase/sql/22_phone_telegram.sql, the sender is
// supabase/functions/notify.
import { sb, $, esc, icon, toast, busy, openDialog, installApp, isInstalled, showError, callServer, timeAgo } from "./core.js";
import { isSample, ONLY_LOOKING } from "./sample.js";

// My own messages, and what the database says in plain words, are shown as they are.
const tell = (err) => (err?.message && (!err.code || err.code === "P0001") && !/fetch|network|load failed/i.test(err.message) ? toast(err.message, "error") : showError(err));
let known = null;
async function info(fresh = false) {
  if (known && !fresh) return known;
  const { data, error } = await sb.rpc("delivery_info");
  if (error) throw error;
  return (known = data ?? { push_key: "", bot: "", telegram: 0 });
}

// ---------------------------------------------------------------- pop-ups
const canPop = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
async function popState(d) {
  if (!d.push_key) return "none";
  if (!canPop()) return isApple() && !isInstalled() ? "install" : "none";       // iPhones allow it only in the installed app
  if (Notification.permission === "denied") return "blocked";
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (!sub) return "off";
  const { data } = await sb.from("push_subscriptions").select("endpoint").eq("endpoint", sub.endpoint).maybeSingle();
  return data ? "on" : "off";
}
const bytes = (b64) => Uint8Array.from(atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
async function popOn(d) {
  if (isSample) throw new Error(ONLY_LOOKING);
  if ((await Notification.requestPermission()) !== "granted") throw new Error("Your phone said no. Allow notifications for this site in your browser settings, then try again.");
  const reg = await navigator.serviceWorker.ready, applicationServerKey = bytes(d.push_key);
  let sub = await reg.pushManager.getSubscription();
  const old = sub?.options?.applicationServerKey;
  if (old && String(new Uint8Array(old)) !== String(applicationServerKey)) { await sub.unsubscribe(); sub = null; }   // made with another key
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
  const j = sub.toJSON(), { error } = await sb.rpc("save_push_subscription", { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
  if (error) throw error;
}
async function popOff() {
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (sub) { const { error } = await sb.from("push_subscriptions").delete().eq("endpoint", sub.endpoint); if (error) throw error; }
}

// ---------------------------------------------------------------- Telegram
// Opens the bot with a code that works once; the bot then knows which login is mine.
async function connect(d, done) {
  const { data: code, error } = await sb.rpc("telegram_code");
  if (error) throw error;
  const before = d.telegram;
  const form = openDialog({ title: "Connect Telegram", submitLabel: "Close", cls: "reach-dialog", body: `
    <ol class="reach-steps"><li>Tap <b>Open Telegram</b>.</li><li>Press <b>Start</b> in the chat with <b>@${esc(d.bot)}</b>.</li><li>Come back here.</li></ol>
    <p><a class="btn primary" target="_blank" rel="noopener" href="https://t.me/${encodeURIComponent(d.bot)}?start=${encodeURIComponent(code)}">${icon("send", 18)} Open Telegram</a></p>
    <p class="muted small" data-wait role="status">Waiting for you to press Start…</p>
    <p class="muted small">The link is only for you and works for 15 minutes. The bot never asks for your password.</p>` });
  form.addEventListener("submit", (e) => { e.preventDefault(); form.close(); });
  const timer = setInterval(async () => {
    if (!form.isConnected) { clearInterval(timer); return done(); }
    if (document.hidden) return;
    const now = await info(true).catch(() => null);
    if (now && now.telegram > before) { clearInterval(timer); form.close(); toast("Telegram is connected"); done(); }
  }, 2500);
}

// ---------------------------------------------------------------- the two switches
const row = (ico, name, text, buttons) => `<div class="reach-row"><span class="s-ico">${icon(ico, 18)}</span><div><b>${name}</b>${text ? `<small>${text}</small>` : ""}</div><span class="reach-btns">${buttons}</span></div>`;
const btn = (act, label, main = false) => `<button type="button" class="btn small ${main ? "primary" : ""}" data-reach="${act}">${label}</button>`;
export async function drawReach(box, { title = "" } = {}) {
  let d; try { d = await info(true); } catch { box.innerHTML = ""; return null; }
  const pop = await popState(d).catch(() => "none"), rows = [];
  if (pop === "install") rows.push(row("bell", "Phone pop-ups", "On an iPhone, install the app first and open it from your home screen.", btn("install", "Install")));
  if (pop === "blocked") rows.push(row("bell", "Phone pop-ups", "Blocked. Allow notifications for this site in your browser settings.", ""));
  if (pop === "on") rows.push(row("bell", "Phone pop-ups", "On for this phone", btn("off", "Turn off")));
  if (pop === "off") rows.push(row("bell", "Phone pop-ups", "Shown even when KCMS is closed", btn("on", "Turn on", true)));
  if (d.bot) rows.push(d.telegram ? row("send", "Telegram", d.telegram > 1 ? `Connected to ${d.telegram} chats` : "Connected", btn("gone", "Disconnect")) : row("send", "Telegram", "Messages from the school's bot", btn("connect", "Connect", true)));
  const some = pop === "on" || d.telegram > 0;
  box.innerHTML = rows.length ? `${title}${rows.join("")}${some ? `<div class="reach-more">${d.telegram ? btn("connect", "Connect another phone") : ""}${btn("test", "Send me a test")}</div>` : ""}` : "";
  const again = () => drawReach(box, { title });
  box.onclick = async (e) => {
    const b = e.target.closest("[data-reach]"); if (!b) return;
    const act = b.dataset.reach;
    if (act === "install") return installApp();
    if (act === "gone" && !confirm("Disconnect Telegram? You won't get KCMS messages there any more.")) return;
    try {
      await busy(b, async () => {
        if (act === "on") { await popOn(d); toast("Pop-ups are on for this phone"); }
        if (act === "off") { await popOff(); toast("Pop-ups are off for this phone"); }
        if (act === "connect") await connect(d, again);
        if (act === "gone") { const { error } = await sb.rpc("telegram_disconnect"); if (error) throw error; toast("Telegram is disconnected"); }
        if (act === "test") { const { error } = await sb.rpc("delivery_test"); if (error) throw error; toast("Sent. It comes in a few seconds."); }
      });
    } catch (err) { tell(err); }
    if (act !== "connect" && act !== "test") again();
  };
  return { pop, telegram: d.telegram, bot: d.bot };
}

// A card on Home and on the dashboards, until one of the two is connected or it is closed.
export async function reachCard(box, profile) {
  const key = `kcms-reach:${profile.id}`;
  try { if (localStorage.getItem(key)) return; } catch { /* ignore */ }
  const text = profile.kind === "student" ? "Announcements, events, and news about your posts, even when KCMS is closed." : "Join requests and posts to check, even when KCMS is closed.";
  const title = `<div class="panel-head"><h2>Get told on your phone</h2><button type="button" class="icon-btn" data-reach-close aria-label="Close" title="Close">${icon("x", 18)}</button></div><p class="muted small">${text}</p>`;
  const st = await drawReach(box, { title });
  if (!st || !box.innerHTML || st.pop === "on" || st.telegram) { box.innerHTML = ""; return; }
  box.classList.add("panel", "reach-card");
  box.addEventListener("click", (e) => { if (e.target.closest("[data-reach-close]")) { box.remove(); try { localStorage.setItem(key, "1"); } catch { /* ignore */ } } });
}

// ---------------------------------------------------------------- school admin
export async function reachAdmin(box, problem = "") {
  const { data: s, error } = await sb.rpc("delivery_status");
  if (error || !s) { box.innerHTML = `<div class="panel-head"><h2>Phone messages</h2></div><p class="muted small">Could not load this part.</p>`; return; }
  const line = (ok, name, text) => `<div class="reach-row"><span class="s-ico ${ok ? "" : "off"}">${icon(ok ? "check" : "x", 18)}</span><div><b>${name}</b><small>${text}</small></div></div>`;
  box.innerHTML = `<div class="panel-head"><h2>Phone messages</h2><div class="tools"><button type="button" class="btn small ${s.on && s.bot ? "" : "primary"}" data-switch>${s.on ? "Check again" : "Switch on"}</button></div></div>
    <p class="muted small">Everything in the bell also goes to people's phones. Each person chooses pop-ups, Telegram, or both.</p>
    ${line(s.on, "Phone pop-ups", s.on ? `On. ${s.push_people} ${s.push_people === 1 ? "person uses" : "people use"} them.` : "Off. First add the server function “notify” (see the README), then press Switch on.")}
    ${line(!!s.bot, "Telegram bot", s.bot ? `${isSample ? `@${esc(s.bot)}` : `<a href="https://t.me/${encodeURIComponent(s.bot)}" target="_blank" rel="noopener">@${esc(s.bot)}</a>`}. ${s.telegram_people} ${s.telegram_people === 1 ? "person is" : "people are"} connected.` : "Not connected. Make a bot with @BotFather, save its token in Supabase as TELEGRAM_BOT_TOKEN, then press the button.")}
    ${s.waiting ? `<p class="muted small">${s.waiting} waiting to be sent.</p>` : ""}
    ${problem ? `<p class="reach-problem" role="alert">${icon("help", 17)}<span>${esc(problem)}</span></p>` : s.last_error ? `<p class="reach-problem">${icon("help", 17)}<span>${esc(s.last_error)}${s.last_error_at ? ` <small>${timeAgo(s.last_error_at)}</small>` : ""}</span></p>` : ""}
    <div data-mine></div>`;
  if (s.on) drawReach($("[data-mine]", box), { title: `<h3 class="reach-h">Your own phone</h3>` });
  $("[data-switch]", box).onclick = async (e) => {
    try {
      const r = await busy(e.target, () => callServer("notify", { action: "setup", site: location.href.split(/[?#]/)[0] }, "The function “notify” didn't answer. Deploy it first and turn off its JWT check (see the README)."));
      if (r.problem) toast(r.problem, "error"); else toast(r.bot ? "Pop-ups and Telegram are on" : "Pop-ups are on. Telegram still needs its bot token.");
    } catch (err) { tell(err); return reachAdmin(box, err.message); }
    reachAdmin(box);
  };
}
