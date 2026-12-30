// =====================================================================
// KCMS server function: notify
//
// Sends every KCMS notification to the phone, as a pop-up of the app and as
// a message from the school's Telegram bot, and answers what people write
// to the bot.
//
// Turn OFF "Verify JWT with legacy secret" for this function: Telegram and the
// database call it too. It checks every caller itself:
//   the database   header x-webhook-secret            { action: "send" }
//   Telegram       header x-telegram-bot-api-secret-token
//   school admin   his KCMS login                     { action: "setup", site }
//
// One secret to add (Edge Functions -> Secrets): TELEGRAM_BOT_TOKEN, the
// token that @BotFather gives. Never put it in the website. Without it only
// the pop-ups work. The keys for the pop-ups are made here, at "setup".
// =====================================================================

import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// The secret key: a list in SUPABASE_SECRET_KEYS, or one text on older projects.
function secretKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const key = keys.default ?? Object.values(keys)[0];
    if (key) return String(key);
  } catch { /* use the older one */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
}
const PROJECT = Deno.env.get("SUPABASE_URL") ?? "";
const TOKEN = (Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "").trim();
const TELEGRAM = Deno.env.get("TELEGRAM_API") ?? "https://api.telegram.org";
const admin = createClient(PROJECT, secretKey(), { auth: { persistSession: false, autoRefreshToken: false } });

type Row = Record<string, any>;
const settings = async (): Promise<Row> => {
  const { data, error } = await admin.from("delivery_settings").select("*").single();
  if (error) throw new Error(error.message);
  return data;
};
const call = async (name: string, args: Row) => {
  const { data, error } = await admin.rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
};
// The token is part of Telegram's address, so it must never end up in a message.
const clean = (e: unknown) => { const m = String((e as Error)?.message ?? e); return TOKEN ? m.split(TOKEN).join("…") : m; };

async function telegram(method: string, body: Row): Promise<Row> {
  const res = await fetch(`${TELEGRAM}/bot${TOKEN}/${method}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000),
  });
  return await res.json().catch(() => ({ ok: false, error_code: res.status, description: "Telegram gave no answer" }));
}
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const same = (a: string | null, b: string) => {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);
  try {
    const s = await settings();
    if (req.headers.has("x-telegram-bot-api-secret-token")) {
      if (!same(req.headers.get("x-telegram-bot-api-secret-token"), s.bot_secret)) return json({ error: "Forbidden" }, 403);
      // Always answer 200, or Telegram sends the same message again and again.
      try { await fromTelegram(await req.json(), s); } catch (e) { console.error(clean(e)); }
      return json({ ok: true });
    }
    if (req.headers.has("x-webhook-secret")) {
      if (!same(req.headers.get("x-webhook-secret"), s.hook_secret)) return json({ error: "Forbidden" }, 403);
      return json(await send(s));
    }
    return await setup(req, s);
  } catch (e) {
    console.error(clean(e));
    return json({ error: clean(e) }, 500);
  }
});

// ---------------------------------------------------------------- send
async function send(s: Row) {
  const jobs: Row[] = await call("delivery_claim", { p_max: 100 });
  if (!jobs.length) return { sent: 0 };
  const done: number[] = [], later: number[] = [], goneChats: number[] = [], gonePush: string[] = [];
  let wait = 60, problem = "";

  const push = async (j: Row) => {
    try {
      const r = webpush.generateRequestDetails({ endpoint: j.target, keys: { p256dh: j.p256dh, auth: j.auth } },
        JSON.stringify({ id: j.notification_id, title: j.title, body: j.body, link: j.link }),
        { TTL: 86400, urgency: "high", vapidDetails: { subject: s.site_url.startsWith("https://") ? s.site_url : "mailto:admin@example.com", publicKey: s.push_public, privateKey: s.push_private } });
      const res = await fetch(r.endpoint, { method: r.method, headers: r.headers as HeadersInit, body: new Uint8Array(r.body as Uint8Array), signal: AbortSignal.timeout(10000) });
      await res.body?.cancel();
      if (res.ok) done.push(j.id);
      else if (res.status === 404 || res.status === 410) gonePush.push(j.target);        // turned off, or the app was removed
      else if (res.status === 429 || res.status >= 500) later.push(j.id);
      else { done.push(j.id); problem = `Pop-up not sent: the phone company answered ${res.status}`; }
    } catch (e) {
      if (/p256dh|auth|subscription/i.test(clean(e))) gonePush.push(j.target);           // a broken address never works
      else { later.push(j.id); problem = `Pop-up not sent: ${clean(e)}`; }
    }
  };
  const message = async (j: Row) => {
    const page = s.site_url + (j.link || ""), rows: Row[][] = [];
    if (j.action) rows.push([{ text: "Approve", callback_data: `ok:${j.notification_id}` }, { text: "Don't approve", callback_data: `no:${j.notification_id}` }]);
    if (page.startsWith("https://")) rows.push([{ text: "Open in KCMS", url: page }]);
    try {
      const r = await telegram("sendMessage", {
        chat_id: Number(j.target), parse_mode: "HTML", link_preview_options: { is_disabled: true },
        text: `<b>${esc(j.title)}</b>${j.body ? `\n${esc(j.body)}` : ""}${j.label ? `\n<i>For ${esc(j.label)}</i>` : ""}`,
        ...(rows.length ? { reply_markup: { inline_keyboard: rows } } : {}),
      });
      if (r.ok) done.push(j.id);
      else if (r.error_code === 429) { later.push(j.id); wait = Math.max(wait, (r.parameters?.retry_after ?? 5) + 1); return false; }
      else if (r.error_code === 403 || /chat not found|user is deactivated/i.test(r.description ?? "")) goneChats.push(Number(j.target));   // blocked the bot
      else if (r.error_code >= 500) later.push(j.id);
      else { done.push(j.id); problem = `Telegram: ${r.description}`; }
    } catch (e) { later.push(j.id); problem = `Telegram: ${clean(e)}`; }
    return true;
  };

  const pops = jobs.filter((j) => j.channel === "push"), chats = jobs.filter((j) => j.channel === "telegram");
  await Promise.all([
    (async () => { for (let i = 0; i < pops.length; i += 20) await Promise.all(pops.slice(i, i + 20).map(push)); })(),
    // Telegram allows about 30 messages a second.
    (async () => {
      for (let i = 0; i < chats.length; i += 20) {
        const part = chats.slice(i, i + 20), start = Date.now();
        if (!TOKEN) { done.push(...part.map((j) => j.id)); continue; }
        const ok = await Promise.all(part.map(message));
        if (ok.includes(false)) { later.push(...chats.slice(i + 20).map((j) => j.id)); break; }
        if (i + 20 < chats.length) await new Promise((r) => setTimeout(r, Math.max(0, 1000 - (Date.now() - start))));
      }
    })(),
  ]);
  await call("delivery_done", { p_done: done, p_later: later, p_wait: wait, p_gone_push: gonePush, p_gone_chats: goneChats, p_error: problem });
  return { sent: done.length, later: later.length };
}

// ---------------------------------------------------------------- the bot
async function fromTelegram(update: Row, s: Row) {
  if (update?.callback_query) return await pressed(update.callback_query);
  const m = update?.message, chat = m?.chat;
  if (!chat || typeof m.text !== "string") return;
  const say = (text: string) => telegram("sendMessage", {
    chat_id: chat.id, text, link_preview_options: { is_disabled: true },
    ...(s.site_url.startsWith("https://") ? { reply_markup: { inline_keyboard: [[{ text: "Open KCMS", url: s.site_url }]] } } : {}),
  });
  if (chat.type !== "private") { if (m.text.startsWith("/start")) await say("I only write to one person at a time. Open a private chat with me."); return; }
  const [command, code = ""] = m.text.trim().split(/\s+/);

  if (command === "/start" && /^[0-9a-f]{32}$/.test(code)) {
    const name = await call("telegram_connect", { p_code: code, p_chat: chat.id });
    if (name === null) return void await say("This link is too old or was already used. In KCMS, open the bell and press Connect again.");
    if (name === "") return void await say("This KCMS login already has 5 Telegram chats. In KCMS, open the bell and press Disconnect first.");
    return void await say(`Connected to ${name}.\n\nYou get a message here for every KCMS notification. Send /stop when you don't want them any more.`);
  }
  if (command === "/stop") {
    const n = await call("telegram_stop", { p_chat: chat.id });
    return void await say(n ? "Disconnected. You won't get messages from KCMS here." : "This chat is not connected to KCMS.");
  }
  await say("I send you your KCMS notifications: announcements, events, reminders, and news about your posts.\n\nTo connect: open KCMS, tap the bell at the top, and press Connect next to Telegram.\nTo stop: send /stop.\n\nI never ask for your password.");
}

// Approve or Don't approve, under a message. The database checks that this chat
// belongs to the admin who got the notification.
async function pressed(q: Row) {
  const [, word, id] = /^(ok|no):(\d{1,18})$/.exec(String(q.data ?? "")) ?? [], chat = q.message?.chat;
  if (!word || chat?.type !== "private" || q.from?.id !== chat.id) return void await telegram("answerCallbackQuery", { callback_query_id: q.id });
  let text = "Something went wrong. Open KCMS and try there.", ok = false;
  try { text = await call("telegram_decide", { p_chat: chat.id, p_notification: Number(id), p_ok: word === "ok" }); ok = true; } catch (e) { console.error(clean(e)); }
  await telegram("answerCallbackQuery", { callback_query_id: q.id, text, show_alert: !/^(Approved|Not approved)/.test(text) });
  if (!ok || typeof q.message.text !== "string") return;
  const links = (q.message.reply_markup?.inline_keyboard ?? []).filter((r: Row[]) => r.every((b) => b.url));      // the two buttons are used up
  await telegram("editMessageText", { chat_id: chat.id, message_id: q.message.message_id, parse_mode: "HTML", link_preview_options: { is_disabled: true },
    text: `${esc(q.message.text)}\n\n<b>${esc(text)}</b>`, ...(links.length ? { reply_markup: { inline_keyboard: links } } : {}) });
}

// ---------------------------------------------------------------- "Switch on", school admin only
async function setup(req: Request, s: Row) {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: auth } = await admin.auth.getUser(token);
  if (!auth?.user) return json({ error: "Please log in again." }, 401);
  const { data: me } = await admin.from("profiles").select("kind, is_disabled").eq("id", auth.user.id).single();
  if (!me || me.kind !== "school_admin" || me.is_disabled) return json({ error: "Only the school admin can do this." }, 403);

  const body = await req.json().catch(() => ({}));
  let site: URL;
  try { site = new URL(String(body.site)); } catch { return json({ error: "Bad request" }, 400); }
  if (body.action !== "setup" || !/^https?:$/.test(site.protocol)) return json({ error: "Bad request" }, 400);

  const url = `${PROJECT}/functions/v1/notify`;
  // New keys would switch off every phone, so they are made only once.
  const keys = s.push_public && s.push_private ? { publicKey: s.push_public, privateKey: s.push_private } : webpush.generateVAPIDKeys();
  let bot = "", problem = "";
  if (TOKEN) {
    try {
      const me = await telegram("getMe", {});
      if (!me.ok) problem = me.error_code === 401 || me.error_code === 404 ? "Telegram doesn't know this bot token. Copy it again from @BotFather." : `Telegram: ${me.description}`;
      else {
        const hook = await telegram("setWebhook", { url, secret_token: s.bot_secret, allowed_updates: ["message", "callback_query"] });
        if (!hook.ok) problem = `Telegram: ${hook.description}`;
        else {
          bot = me.result.username;
          await telegram("setMyCommands", { commands: [{ command: "stop", description: "Stop the messages" }, { command: "help", description: "What this bot does" }] });
          await telegram("setMyDescription", { description: "I send your KCMS notifications: announcements, events, reminders and news about your posts. Connect me from the bell in KCMS." });
        }
      }
    } catch (e) { problem = `Telegram: ${clean(e)}`; }
  }
  const { error } = await admin.from("delivery_settings").update({
    function_url: url, site_url: new URL(".", site).href, push_public: keys.publicKey, push_private: keys.privateKey, bot_username: bot,
    last_error: problem, last_error_at: problem ? new Date().toISOString() : null,
  }).eq("id", 1);
  if (error) throw new Error(error.message);
  return json({ ok: true, bot, has_token: !!TOKEN, problem });
}
