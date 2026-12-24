// Sends phone notifications. A Supabase Database Webhook calls this on every
// new row in public.notifications (see README, "Phone notifications").
//
// Secrets (supabase secrets set ...):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:you@example.com),
//   PUSH_WEBHOOK_SECRET (any long random text, also typed into the webhook header).
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const SECRET = Deno.env.get("PUSH_WEBHOOK_SECRET") ?? "";
webpush.setVapidDetails(
  Deno.env.get("VAPID_SUBJECT") ?? "mailto:admin@example.com",
  Deno.env.get("VAPID_PUBLIC_KEY") ?? "",
  Deno.env.get("VAPID_PRIVATE_KEY") ?? "",
);
// The secret key: a list in SUPABASE_SECRET_KEYS, or one text on older projects.
function secretKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const key = keys.default ?? Object.values(keys)[0];
    if (key) return String(key);
  } catch { /* use the older one */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
}
const admin = createClient(Deno.env.get("SUPABASE_URL")!, secretKey(), {
  auth: { persistSession: false },
});

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (!SECRET || req.headers.get("x-webhook-secret") !== SECRET) return new Response("Forbidden", { status: 403 });

  const payload = await req.json().catch(() => null);
  const n = payload?.record;
  if (payload?.type !== "INSERT" || payload?.table !== "notifications" || !n?.user_id) {
    return Response.json({ skipped: true });
  }

  const { data: subs, error } = await admin.from("push_subscriptions")
    .select("endpoint, p256dh, auth").eq("user_id", n.user_id);
  if (error) return Response.json({ error: error.message }, { status: 500 });

  const message = JSON.stringify({ id: n.id, title: n.title, body: n.body, link: n.link });
  let sent = 0;
  await Promise.all((subs ?? []).map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, message, { TTL: 86400 });
      sent++;
    } catch (e) {
      // The phone unsubscribed or the app was removed: forget this device.
      const code = (e as { statusCode?: number })?.statusCode;
      if (code === 404 || code === 410) {
        await admin.from("push_subscriptions").delete().eq("endpoint", s.endpoint).eq("user_id", n.user_id);
      }
    }
  }));
  return Response.json({ sent });
});
