// Before the site has a database (js/config.js still has the example address)
// it shows a made-up school, so people can look around. Every page works as
// usual, but its answers come from the files in web/sample/ and nothing is
// saved. As soon as config.js has a real address, none of this is used.
import { SUPABASE_URL } from "./config.js";

export const isSample = SUPABASE_URL.includes("YOUR-PROJECT");
export const SAMPLE_PASSWORD = "1234";
export const ONLY_LOOKING = "This is only a sample to look at, so nothing is saved.";
export const samplePhoto = (path) => new URL(`img/photos/${path.split("/").pop()}`, document.baseURI).href;

const file = (name) => fetch(new URL(`sample/${name}.json`, document.baseURI)).then((r) => { if (!r.ok) throw new Error("Failed to fetch"); return r.json(); });
let people = null; const books = {};
export const sampleAccounts = () => (people ??= file("accounts").catch((e) => { people = null; throw e; }));
const bookOf = (id) => (books[id] ??= file(id.slice(-2)).catch((e) => { delete books[id]; throw e; }));

// ---- logins ----
const b64 = (o) => btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const LATE = 4102444800;                                  // the year 2100
const userOf = (a) => ({ id: a.id, aud: "authenticated", role: "authenticated", email: `${a.username}@sample`, app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" });
const sessionOf = (a) => ({ access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: a.id, role: "authenticated", aud: "authenticated", exp: LATE })}.c2FtcGxl`, refresh_token: "sample", token_type: "bearer", expires_in: 86400 * 365, expires_at: LATE, user: userOf(a) });
const whoAsks = (headers) => { try { return JSON.parse(atob(headers.get("authorization").split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).sub ?? null; } catch { return null; } };

const reply = (status, body = "", headers = {}) => new Response(status === 204 ? null : typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const looking = () => reply(400, { code: "SAMPLE", message: ONLY_LOOKING, error: ONLY_LOOKING, statusCode: "400", details: null, hint: null });

async function auth(path, method, body, headers) {
  const list = await sampleAccounts();
  if (path.startsWith("token")) {
    const name = String(body?.email ?? "").split("@")[0], a = list.find((x) => x.username === name);
    if (body?.refresh_token) return reply(400, { code: 400, error_code: "refresh_token_not_found", msg: "Log in again" });
    return a && body.password === SAMPLE_PASSWORD ? reply(200, sessionOf(a)) : reply(400, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" });
  }
  if (path.startsWith("user") && method === "GET") { const a = list.find((x) => x.id === whoAsks(headers)); return a ? reply(200, userOf(a)) : reply(401, { code: 401, msg: "Log in again" }); }
  return path.startsWith("logout") ? reply(204) : looking();
}

// ---- the content, with its dates moved so that "today" is always today ----
const DAY = 864e5, day = (iso) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`), monday = (ms) => ms - ((new Date(ms).getUTCDay() + 6) % 7) * DAY;
const move = (iso, by) => new Date(day(iso) + by * DAY).toISOString().slice(0, 10);
function upToDate(text, made) {
  const now = new Date(Date.now() + 3 * 36e5).toISOString(), days = Math.round((day(now) - day(made)) / DAY), weeks = Math.round((monday(day(now)) - monday(day(made))) / DAY);
  text = text.replaceAll("@just@", new Date(Date.now() - 6e4).toISOString());                  // sent a minute ago, whenever you look
  if (!days) return text;
  return text.replace(/"(\w+)":( ?)"(\d{4}-\d\d-\d\d)(?=["T])/g, (_, k, s, d) => `"${k}":${s}"${k === "month" ? d : move(d, k === "week_start" ? weeks : days)}`)
    .replace(/"(\d{4}-\d\d-\d\d)"(?=\s*:)/g, (_, d) => `"${move(d, days)}"`);
}
export const keyOf = (method, path, body, one) => `${method} ${decodeURIComponent(path.replace(/\+/g, " "))}${one ? " one" : ""} ${body ?? ""}`.replace(/\d{4}-\d\d-\d\d(T[\d:.]+(Z|[+-]\d\d:?\d\d)?)?/g, "@").trim();

async function rest(path, method, body, headers) {
  const id = whoAsks(headers); if (!id) return reply(401, { code: "42501", message: "Log in first" });
  const { made, keys, answers } = await bookOf(id), rpc = path.startsWith("rpc/"), one = (headers.get("accept") ?? "").includes("vnd.pgrst.object");
  const hit = keys[keyOf(method, path, body, one)];
  if (hit !== undefined) { const [status, range, text] = answers[hit]; return reply(status, upToDate(text, made), range ? { "content-range": range } : {}); }
  console.debug("sample: no answer kept for", method, path, body ?? "");
  if (path.startsWith("rpc/school_search")) return search(JSON.parse(body || "{}"), keys, answers, made);
  if (rpc) {                                              // the same question about something else: nothing there
    const same = Object.keys(keys).find((k) => k.startsWith(`POST ${path} `) || k === `POST ${path}`); if (!same) return looking();
    const first = answers[keys[same]][2][0]; return first === undefined ? reply(204) : reply(200, first === "[" ? "[]" : first === "{" ? "null" : /\d/.test(first) ? "0" : "null");
  }
  if (method === "GET") return one ? reply(406, { code: "PGRST116", message: "Nothing here" }) : reply(200, "[]", { "content-range": "*/0" });
  if (method === "HEAD") return reply(200, "", { "content-range": "*/0" });
  return path.startsWith("notifications") ? reply(204) : looking();
}
function search(args, keys, answers, made) {
  const q = String(Object.values(args).find((v) => typeof v === "string") ?? "").trim().toLowerCase(), seen = new Set(), found = [];
  for (const k of Object.keys(keys)) if (k.startsWith("POST rpc/school_search")) for (const r of JSON.parse(upToDate(answers[keys[k]][2], made))) {
    const s = JSON.stringify(r); if (!seen.has(s) && s.toLowerCase().includes(q)) { seen.add(s); found.push(r); }
  }
  return reply(200, found.slice(0, 20));
}

export async function sampleFetch(input, init = {}) {
  const req = input instanceof Request ? input : null, url = new URL(req?.url ?? input), headers = new Headers(init.headers ?? req?.headers), method = (init.method ?? req?.method ?? "GET").toUpperCase(), body = init.body ?? null;
  const [, area, rest_] = url.pathname.match(/^\/(auth|rest|storage|functions)\/v1\/(.*)$/) ?? [], path = `${rest_ ?? ""}${url.search}`;
  if (area === "auth") return auth(path, method, typeof body === "string" ? JSON.parse(body) : null, headers);
  if (area === "rest") return rest(path, method, typeof body === "string" ? body : null, headers);
  return looking();
}
