// =====================================================================
// KCMS server function: manage-accounts
//
// Turn OFF "Verify JWT with legacy secret" for this function: it checks the
// caller itself (step 1 below), and that switch rejects today's logins.
//
// Creating logins and resetting passwords needs Supabase's secret
// service key, which must never be in the website. This function runs
// on Supabase's servers, checks that the caller is the school admin,
// and only then does the action.
//
// Actions (POST JSON body):
//   { action: "create", kind: "student"|"club_admin", username, password,
//     full_name?, grade?, club_id?, manages? }
//   { action: "bulk_create", rows: [{ username, password, full_name?, grade? }] }
//   { action: "reset_password", user_id, password }
//   { action: "set_disabled", user_id, disabled: true|false }
//   { action: "set_manages", user_id, manages: ["news", ...] }   (club admins; [] = all features)
//   { action: "delete", user_id }
// =====================================================================

import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;
const MIN_PASSWORD = 6;
const MAX_BULK = 500;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

class UserError extends Error {}

// The pop-ups and Telegram chats that were connected with this login.
async function forgetPhones(admin: any, id: string) {
  const { error } = await admin.rpc("forget_phones", { uid: id });
  if (error) console.error(error.message);
}

// Supabase gives every function its secret key: a list in SUPABASE_SECRET_KEYS,
// or one text in SUPABASE_SERVICE_ROLE_KEY on older projects.
function secretKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const key = keys.default ?? Object.values(keys)[0];
    if (key) return String(key);
  } catch { /* use the older one */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = secretKey();
  const domain = Deno.env.get("EMAIL_DOMAIN") ?? "kcms.school";
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  // 1. Who is calling? Must be an active school admin.
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: auth } = await admin.auth.getUser(token);
  if (!auth?.user) return json({ error: "Please log in again." }, 401);

  const { data: me } = await admin
    .from("profiles").select("kind, is_disabled").eq("id", auth.user.id).single();
  if (!me || me.kind !== "school_admin" || me.is_disabled) {
    return json({ error: "Only the school admin can manage accounts." }, 403);
  }

  // 2. Do the action.
  let body: Record<string, any>;
  try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }

  try {
    switch (body.action) {
      case "create": {
        const user = await createAccount(admin, domain, body);
        return json({ ok: true, user });
      }

      case "bulk_create": {
        const rows = Array.isArray(body.rows) ? body.rows : [];
        if (!rows.length) throw new UserError("The list is empty.");
        if (rows.length > MAX_BULK) throw new UserError(`Import at most ${MAX_BULK} students at a time.`);
        const results = [];
        for (const row of rows) {
          try {
            await createAccount(admin, domain, { ...row, kind: "student" });
            results.push({ username: row.username, ok: true });
          } catch (e) {
            results.push({ username: row.username, ok: false, error: messageOf(e) });
          }
        }
        return json({ ok: true, results });
      }

      case "reset_password": {
        const target = await getTarget(admin, body.user_id);
        checkPassword(body.password);
        const { error } = await admin.auth.admin.updateUserById(target.id, { password: body.password });
        if (error) throw error;
        await forgetPhones(admin, target.id);           // whoever had the old password gets no more messages
        return json({ ok: true });
      }

      case "set_disabled": {
        const target = await getTarget(admin, body.user_id);
        if (target.id === auth.user.id) throw new UserError("You can't disable your own account.");
        const disabled = body.disabled === true;
        const { error } = await admin.auth.admin.updateUserById(target.id, {
          ban_duration: disabled ? "876000h" : "none", // ~100 years = disabled
        });
        if (error) throw error;
        await admin.from("profiles").update({ is_disabled: disabled }).eq("id", target.id);
        if (disabled) await forgetPhones(admin, target.id);
        return json({ ok: true });
      }

      case "set_manages": {
        const target = await getTarget(admin, body.user_id);
        if (target.kind !== "club_admin") throw new UserError("Only club admin logins manage features.");
        const manages = cleanManages(body.manages);
        const { error } = await admin.auth.admin.updateUserById(target.id, { app_metadata: { manages } });
        if (error) throw error;
        await admin.from("profiles").update({ manages }).eq("id", target.id);
        return json({ ok: true, manages });
      }

      case "delete": {
        const target = await getTarget(admin, body.user_id);
        if (target.id === auth.user.id) throw new UserError("You can't delete your own account.");
        if (target.kind === "school_admin") throw new UserError("School admin accounts can't be deleted here.");
        const { error } = await admin.auth.admin.deleteUser(target.id);
        if (error) throw error;
        return json({ ok: true });
      }

      default:
        throw new UserError("Unknown action.");
    }
  } catch (e) {
    const status = e instanceof UserError ? 400 : 500;
    if (status === 500) console.error(e);
    return json({ error: messageOf(e) }, status);
  }
});

// ---------------------------------------------------------------------

async function createAccount(admin: any, domain: string, input: Record<string, any>) {
  const username = String(input.username ?? "").trim().toLowerCase();
  const kind = input.kind === "club_admin" ? "club_admin" : "student";

  if (!USERNAME_RE.test(username)) {
    throw new UserError("Username must be 3–32 characters: letters, numbers, dot, dash or underscore.");
  }
  checkPassword(input.password);

  let clubId: number | null = null;
  if (kind === "club_admin") {
    clubId = Number(input.club_id);
    const { data: club } = await admin.from("clubs").select("id").eq("id", clubId).maybeSingle();
    if (!club) throw new UserError("Choose a club for this club admin.");
  }

  const { data, error } = await admin.auth.admin.createUser({
    email: `${username}@${domain}`,
    password: input.password,
    email_confirm: true,
    user_metadata: {
      username,
      full_name: String(input.full_name ?? "").trim().slice(0, 100),
      grade: String(input.grade ?? "").trim().slice(0, 20),
    },
    app_metadata: { kind, club_id: clubId, manages: kind === "club_admin" ? cleanManages(input.manages) : [] },
  });
  if (error) {
    if (/already|exists|registered/i.test(error.message)) {
      throw new UserError(`The username "${username}" is already taken.`);
    }
    throw error;
  }
  return { id: data.user.id, username, kind };
}

async function getTarget(admin: any, userId: unknown) {
  if (typeof userId !== "string" || !userId) throw new UserError("No account chosen.");
  const { data } = await admin.from("profiles").select("id, kind").eq("id", userId).maybeSingle();
  if (!data) throw new UserError("That account doesn't exist.");
  return data as { id: string; kind: string };
}

// Feature keys like "news" or "showcase". Empty list = every feature.
function cleanManages(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(String).filter((v) => /^[a-z_]{2,30}$/.test(v)))].slice(0, 20);
}

function checkPassword(password: unknown) {
  if (typeof password !== "string" || password.length < MIN_PASSWORD) {
    throw new UserError(`Password must be at least ${MIN_PASSWORD} characters.`);
  }
}

function messageOf(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}
