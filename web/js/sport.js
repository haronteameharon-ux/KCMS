// Sport Club, student side: Matches (with a BeSoccer-style match page and
// both line-ups on one pitch), Tables and brackets, Teams and players,
// Stats, and Field & equipment requests. The shared helpers (standings,
// player stats, formations, the pitch) are also used by the admin page.
import { sb, $, $$, esc, icon, toast, busy, showError, emptyHTML } from "./core.js";
import { saveBlob, safeFileName } from "./media.js";
import {
  highlights, highlightsHTML, winStreak, awardsHTML, tieResult, fairPlay, teamOfRound, playedRounds, xiPitchHTML, compStats, playDraw, makePoster, AWARD_INFO,
} from "./tournament.js";

const ADDIS = "Africa/Addis_Ababa";
export const canAct = (profile) => ["student", "club_admin"].includes(profile.kind);
const fmt = (iso, o) => new Date(iso).toLocaleString(undefined, { timeZone: ADDIS, ...o });
export const dayLabel = (iso) => fmt(iso, { weekday: "short", day: "numeric", month: "short" });
export const timeLabel = (iso) => fmt(iso, { hour: "2-digit", minute: "2-digit", hour12: false });
const dayKey = (iso) => new Intl.DateTimeFormat("en-CA", { timeZone: ADDIS, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));

// ---------------------------------------------------------------------
// Shared: labels, colours, badges
// ---------------------------------------------------------------------
export const POSITIONS = [
  { key: "GK", label: "Goalkeeper", plural: "Goalkeepers" }, { key: "DF", label: "Defender", plural: "Defenders" },
  { key: "MF", label: "Midfielder", plural: "Midfielders" }, { key: "FW", label: "Forward", plural: "Forwards" },
];
export const PLAYER_STATUS = { available: { label: "Fit", cls: "" }, injured: { label: "Injured", cls: "bad" } };
export const MATCH_STATUS = { scheduled: "Scheduled", finished: "Full time", postponed: "Postponed", cancelled: "Cancelled" };
// There are no live updates: the clock says where a match is, and the
// result shows once the sport admin publishes it.
export const MATCH_LASTS = 2 * 3600e3;
export function matchPhase(m) {
  if (m.status !== "scheduled") return m.status;
  if (!m.kickoff || new Date(m.kickoff) > new Date()) return "before";
  return Date.now() - new Date(m.kickoff) < MATCH_LASTS ? "playing" : "waiting";
}
export const PHASE_TEXT = { playing: "The match is currently being played", waiting: "Match ended, waiting for the result" };
export const GENDERS = { boys: "Boys", girls: "Girls", mixed: "Mixed" };
export const FORMATS = { league: "League", knockout: "Knockout", groups: "Groups, then knockout" };
export const EVENT_KINDS = {
  goal: "Goal", pen_goal: "Penalty goal", own_goal: "Own goal", pen_miss: "Missed penalty",
  yellow: "Yellow card", second_yellow: "Second yellow", red: "Red card", sub: "Substitution", injury: "Injury", note: "Note",
};

// Rating colours: red (poor) → orange → yellow → green (good) → blue → purple (outstanding).
export const ratingClass = (r) => (r == null ? "" : r < 6 ? "r1" : r < 6.5 ? "r2" : r < 7 ? "r3" : r < 8 ? "r4" : r < 9 ? "r5" : "r6");
export const ratingBadge = (r, cls = "") => (r == null || r === "" ? "" : `<span class="rating ${ratingClass(Number(r))} ${cls}">${Number(r).toFixed(1)}</span>`);

export function crest(team, size = 34) {
  if (!team) return `<span class="crest tbd" style="--s:${size}px">?</span>`;
  return `<span class="crest" style="--s:${size}px;--c1:${esc(team.color)};--c2:${esc(team.color2)}" aria-hidden="true">${esc(team.short_name)}</span>`;
}
export const teamName = (team, label) => (team ? esc(team.name) : `<span class="muted">${esc(label || "To be decided")}</span>`);

// Ethiopian names put the given name first, so the pitch shows the first
// name (with an initial when two players in a team share it).
export function shortNames(players) {
  const first = (p) => p.name.trim().split(/\s+/)[0];
  const count = new Map();
  players.forEach((p) => count.set(first(p), (count.get(first(p)) ?? 0) + 1));
  return new Map(players.map((p) => {
    const parts = p.name.trim().split(/\s+/);
    return [p.id, count.get(parts[0]) > 1 && parts[1] ? `${parts[0]} ${parts[1][0]}.` : parts[0]];
  }));
}

export function matchStatusChip(m) {
  const ph = matchPhase(m);
  if (ph === "playing") return `<span class="m-status live"><i></i>Now</span>`;
  if (ph === "waiting") return `<span class="m-status">Ended</span>`;
  if (m.status === "finished") return `<span class="m-status ft">FT</span>`;
  if (m.status === "postponed") return `<span class="m-status off">Postp.</span>`;
  if (m.status === "cancelled") return `<span class="m-status off">Canc.</span>`;
  return m.kickoff ? `<span class="m-status">${timeLabel(m.kickoff)}</span>` : `<span class="m-status">TBD</span>`;
}
export const hasScore = (m) => m.status === "finished";
export const isPlayed = (m) => m.status === "finished";

export function matchWinner(m) {
  if (m.winner_team_id) return m.winner_team_id;
  if (m.home_score > m.away_score) return m.home_team_id;
  if (m.away_score > m.home_score) return m.away_team_id;
  if (m.home_pens != null && m.away_pens != null && m.home_pens !== m.away_pens) return m.home_pens > m.away_pens ? m.home_team_id : m.away_team_id;
  return null;
}

// ---------------------------------------------------------------------
// Shared: formations and positions
// Team space: x 0-100 across, y 0 = own goal line, 100 = halfway line.
// ---------------------------------------------------------------------
export const FORMATION_PRESETS = ["4-4-2", "4-3-3", "4-2-3-1", "3-5-2", "5-3-2", "4-1-4-1", "3-4-3", "3-2-1", "2-3-1", "3-3-2", "2-2"];
export function parseFormation(f) {
  const lines = String(f || "").split("-").map((n) => parseInt(n, 10)).filter((n) => n > 0 && n <= 7);
  return lines.length ? lines : [4, 4, 2];
}
export function formationSlots(f) {
  const lines = parseFormation(f);
  const slots = [{ x: 50, y: 4 }];
  const top = 84, bottom = lines.length === 1 ? 55 : 27;
  lines.forEach((n, i) => {
    const y = lines.length === 1 ? 60 : bottom + (i * (top - bottom)) / (lines.length - 1);
    for (let j = 0; j < n; j++) slots.push({ x: Math.round(((j + 1) * 100) / (n + 1)), y: Math.round(y) });
  });
  return slots;
}
const POS_ORDER = { GK: 0, DF: 1, MF: 2, FW: 3 };
// Where each starter stands: their saved spot, or a formation slot.
export function placeStarters(starters, playersById, formation) {
  const slots = formationSlots(formation);
  const sorted = [...starters].sort((a, b) => (POS_ORDER[playersById.get(a.player_id)?.position] ?? 2) - (POS_ORDER[playersById.get(b.player_id)?.position] ?? 2));
  return sorted.map((l, i) => {
    const s = slots[i] ?? { x: 10 + ((i * 17) % 80), y: 60 };
    return { ...l, px: l.x != null ? Number(l.x) : s.x, py: l.y != null ? Number(l.y) : s.y };
  });
}
// Team space → % of the whole vertical pitch. Home attacks upward from the bottom.
// A small margin keeps shirts and names inside the touchlines.
const MX = 7, MY = 4.5, KX = (100 - 2 * MX) / 100, KY = (50 - MY) / 100;
export const toScreen = (side, x, y) => (side === "home" ? { sx: MX + x * KX, sy: 100 - MY - y * KY } : { sx: 100 - MX - x * KX, sy: MY + y * KY });
export const fromScreen = (side, sx, sy) => {
  const c = (v) => Math.max(0, Math.min(100, v));
  return side === "home" ? { x: c((sx - MX) / KX), y: c((100 - MY - sy) / KY) } : { x: c((100 - MX - sx) / KX), y: c((sy - MY) / KY) };
};

// Per-player marks from the events: goals, cards, subs.
export function eventMarks(events) {
  const m = new Map();
  const get = (id) => { if (!m.has(id)) m.set(id, { goals: 0, own: 0, assists: 0, yellow: 0, red: 0, subOn: null, subOff: null }); return m.get(id); };
  for (const e of events) {
    if (!e.player_id && !e.player2_id) continue;
    if (e.kind === "goal" || e.kind === "pen_goal") { if (e.player_id) get(e.player_id).goals++; if (e.player2_id && e.kind === "goal") get(e.player2_id).assists++; }
    if (e.kind === "own_goal" && e.player_id) get(e.player_id).own++;
    if (e.kind === "yellow" && e.player_id) get(e.player_id).yellow++;
    if (e.kind === "second_yellow" && e.player_id) { get(e.player_id).yellow++; get(e.player_id).red++; }
    if (e.kind === "red" && e.player_id) get(e.player_id).red++;
    if (e.kind === "sub") { if (e.player_id) get(e.player_id).subOn = e.minute; if (e.player2_id) get(e.player2_id).subOff = e.minute; }
  }
  return m;
}

function markerHTML(l, side, team, player, name, marks, motm, editable) {
  const { sx, sy } = toScreen(side, l.px, l.py);
  const mk = marks.get(l.player_id) ?? {};
  const shirt = l.shirt ?? player?.number ?? "";
  return `
    <div class="pl ${editable ? "drag" : ""}" style="left:${sx}%;top:${sy}%;--c1:${esc(team.color)};--c2:${esc(team.color2)}"
      data-pl="${l.player_id}" data-pside="${side}" ${editable ? `tabindex="0" role="button" aria-label="Move ${esc(player?.name ?? "")}"` : ""}>
      <span class="pl-shirt">${esc(String(shirt))}${l.captain ? `<b class="pl-c" title="Captain">C</b>` : ""}</span>
      ${ratingBadge(l.rating, "pl-r")}
      <span class="pl-icons">${l.injured ? `<i class="inj" title="Injured">✚</i>` : ""}${"⚽".repeat(Math.min(mk.goals || 0, 3))}${mk.yellow && !mk.red ? `<i class="card-y"></i>` : ""}${mk.red ? `<i class="card-r"></i>` : ""}${mk.subOff != null ? `<i class="sub-off" title="Off ${mk.subOff}'">↓</i>` : ""}${motm ? `<i class="motm" title="Man of the match">★</i>` : ""}</span>
      <span class="pl-name">${esc(name ?? "")}</span>
    </div>`;
}

// The pitch with both teams (or one, when editing). opts.editSide makes
// that side's markers draggable.
export function pitchHTML({ match, home, away, lineups, players, events = [], editSide = null, only = null }) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const marks = eventMarks(events);
  const parts = [], has = (t) => lineups.some((l) => l.team_id === t.id);
  for (const [side, team, formation] of [["home", home, match.home_formation], ["away", away, match.away_formation]]) {
    if (!team || (only && only !== side)) continue;
    const starters = lineups.filter((l) => l.team_id === team.id && l.starter);
    const names = shortNames(players.filter((p) => p.team_id === team.id));
    placeStarters(starters, byId, formation).forEach((l) =>
      parts.push(markerHTML(l, side, team, byId.get(l.player_id), names.get(l.player_id), marks, match.motm_player_id === l.player_id, editSide === side)));
  }
  return `
    <div class="pitch" data-pitch>
      <svg class="pitch-lines" viewBox="0 0 68 105" preserveAspectRatio="none" aria-hidden="true">
        <rect x="1" y="1" width="66" height="103" rx=".5"/><line x1="1" y1="52.5" x2="67" y2="52.5"/><circle cx="34" cy="52.5" r="9.15"/><circle cx="34" cy="52.5" r=".6" class="dot"/>
        <rect x="13.84" y="1" width="40.32" height="16.5"/><rect x="24.84" y="1" width="18.32" height="5.5"/><circle cx="34" cy="12" r=".6" class="dot"/>
        <path d="M26.7 17.5a9.15 9.15 0 0 0 14.6 0"/>
        <rect x="13.84" y="87.5" width="40.32" height="16.5"/><rect x="24.84" y="98.5" width="18.32" height="5.5"/><circle cx="34" cy="93" r=".6" class="dot"/>
        <path d="M26.7 87.5a9.15 9.15 0 0 1 14.6 0"/>
      </svg>
      ${away && (!only || only === "away") && has(away) ? `<span class="pitch-team top">${esc(away.short_name)} · ${esc(match.away_formation)}</span>` : ""}
      ${home && (!only || only === "home") && (only || has(home)) ? `<span class="pitch-team bottom">${esc(home.short_name)} · ${esc(match.home_formation)}</span>` : ""}
      ${parts.join("")}
    </div>`;
}

// ---------------------------------------------------------------------
// Shared: standings and stats
// ---------------------------------------------------------------------
export function computeStandings(comp, compTeams, matches) {
  const entries = compTeams.filter((ct) => ct.competition_id === comp.id);
  const groups = new Map();
  const rows = new Map();
  for (const ct of entries) {
    const g = comp.format === "league" ? "" : ct.group_name || "";
    if (comp.format === "groups" && !g) continue;
    const row = { team_id: ct.team_id, group: g, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: ct.adjust_points ?? 0, adj: ct.adjust_points ?? 0, form: [] };
    rows.set(ct.team_id, row);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(row);
  }
  if (comp.format === "knockout") return [];
  const played = matches.filter((m) => m.competition_id === comp.id && isPlayed(m) && ["league", "group"].includes(m.stage_kind) && rows.has(m.home_team_id) && rows.has(m.away_team_id))
    .sort((a, b) => new Date(a.kickoff ?? a.created_at) - new Date(b.kickoff ?? b.created_at));
  for (const m of played) {
    const h = rows.get(m.home_team_id), a = rows.get(m.away_team_id);
    h.p++; a.p++; h.gf += m.home_score; h.ga += m.away_score; a.gf += m.away_score; a.ga += m.home_score;
    if (m.home_score > m.away_score) { h.w++; a.l++; h.pts += comp.points_win; a.pts += comp.points_loss; h.form.push("W"); a.form.push("L"); }
    else if (m.home_score < m.away_score) { a.w++; h.l++; a.pts += comp.points_win; h.pts += comp.points_loss; h.form.push("L"); a.form.push("W"); }
    else { h.d++; a.d++; h.pts += comp.points_draw; a.pts += comp.points_draw; h.form.push("D"); a.form.push("D"); }
  }
  // Head-to-head points and goal difference among a set of tied teams.
  const h2h = (ids) => {
    const r = new Map(ids.map((id) => [id, { pts: 0, gd: 0 }]));
    for (const m of played) {
      if (!r.has(m.home_team_id) || !r.has(m.away_team_id)) continue;
      const h = r.get(m.home_team_id), a = r.get(m.away_team_id);
      h.gd += m.home_score - m.away_score; a.gd += m.away_score - m.home_score;
      if (m.home_score > m.away_score) h.pts += comp.points_win; else if (m.home_score < m.away_score) a.pts += comp.points_win; else { h.pts += comp.points_draw; a.pts += comp.points_draw; }
    }
    return r;
  };
  const out = [];
  for (const [g, list] of [...groups].sort((a, b) => a[0].localeCompare(b[0]))) {
    list.forEach((r) => { r.gd = r.gf - r.ga; r.form = r.form.slice(-5); });
    const byPts = new Map();
    list.forEach((r) => { if (!byPts.has(r.pts)) byPts.set(r.pts, []); byPts.get(r.pts).push(r.team_id); });
    const h2hFor = new Map();
    for (const ids of byPts.values()) if (ids.length > 1) { const r = h2h(ids); ids.forEach((id) => h2hFor.set(id, r.get(id))); }
    const H = (r) => h2hFor.get(r.team_id) ?? { pts: 0, gd: 0 };
    list.sort((a, b) => {
      if (b.pts !== a.pts) return b.pts - a.pts;
      const overall = (b.gd - a.gd) || (b.gf - a.gf);
      const head = (H(b).pts - H(a).pts) || (H(b).gd - H(a).gd);
      return (comp.tiebreak === "head_to_head" ? head || overall : overall || head) || a.team_id - b.team_id;
    });
    list.forEach((r, i) => { r.pos = i + 1; });
    out.push({ group: g, rows: list });
  }
  return out;
}

export function playerStats(lineups, events, matches) {
  const finished = new Map(matches.filter(isPlayed).map((m) => [m.id, m]));
  const s = new Map();
  const get = (id) => { if (!s.has(id)) s.set(id, { apps: 0, starts: 0, goals: 0, pens: 0, assists: 0, yellow: 0, red: 0, own: 0, motm: 0, ratings: [], clean: 0, matches: [] }); return s.get(id); };
  const subsOn = new Set(events.filter((e) => e.kind === "sub" && e.player_id).map((e) => `${e.match_id}:${e.player_id}`));
  for (const l of lineups) {
    const m = finished.get(l.match_id);
    if (!m) continue;
    const played = l.starter || subsOn.has(`${l.match_id}:${l.player_id}`) || l.rating != null;
    if (!played) continue;
    const st = get(l.player_id);
    st.apps++; if (l.starter) st.starts++;
    if (l.rating != null) st.ratings.push(Number(l.rating));
    st.matches.push({ match: m, rating: l.rating, starter: l.starter });
    const against = l.team_id === m.home_team_id ? m.away_score : m.home_score;
    if (l.starter && against === 0) st.clean++;
  }
  for (const e of events) {
    if (!finished.has(e.match_id)) continue;
    if ((e.kind === "goal" || e.kind === "pen_goal") && e.player_id) { get(e.player_id).goals++; if (e.kind === "pen_goal") get(e.player_id).pens++; }
    if (e.kind === "goal" && e.player2_id) get(e.player2_id).assists++;
    if (e.kind === "own_goal" && e.player_id) get(e.player_id).own++;
    if (e.kind === "yellow" && e.player_id) get(e.player_id).yellow++;
    if (e.kind === "second_yellow" && e.player_id) { get(e.player_id).yellow++; get(e.player_id).red++; }
    if (e.kind === "red" && e.player_id) get(e.player_id).red++;
  }
  for (const m of finished.values()) if (m.motm_player_id) get(m.motm_player_id).motm++;
  for (const st of s.values()) st.avg = st.ratings.length ? st.ratings.reduce((a, b) => a + b, 0) / st.ratings.length : null;
  return s;
}

export function teamRecord(teamId, matches) {
  const r = { p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, form: [] };
  matches.filter((m) => isPlayed(m) && (m.home_team_id === teamId || m.away_team_id === teamId))
    .sort((a, b) => new Date(a.kickoff ?? a.created_at) - new Date(b.kickoff ?? b.created_at))
    .forEach((m) => {
      const home = m.home_team_id === teamId, f = home ? m.home_score : m.away_score, a = home ? m.away_score : m.home_score;
      r.p++; r.gf += f; r.ga += a;
      const w = matchWinner(m);
      if (f > a || (f === a && w === teamId)) { r.w++; r.form.push("W"); } else if (f < a || (f === a && w && w !== teamId)) { r.l++; r.form.push("L"); } else { r.d++; r.form.push("D"); }
    });
  r.form = r.form.slice(-5);
  return r;
}
export const formHTML = (form) => `<span class="form">${form.map((f) => `<i class="f-${f}">${f}</i>`).join("")}</span>`;

// ---------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------
const LINEUP_COLS = "match_id, player_id, team_id, starter, x, y, shirt, captain, injured";
const withRatings = (lineups, ratings) => { const by = new Map(ratings.map((r) => [`${r.match_id}:${r.player_id}`, Number(r.rating)])); return lineups.map((l) => ({ ...l, rating: by.get(`${l.match_id}:${l.player_id}`) ?? null })); };
// Each side's formation comes with the line-up its manager sent.
function setFormations(matches, sent) {
  const by = new Map(sent.map((s) => [`${s.match_id}:${s.team_id}`, s.formation]));
  for (const m of matches) { m.home_formation = by.get(`${m.id}:${m.home_team_id}`) ?? m.home_formation; m.away_formation = by.get(`${m.id}:${m.away_team_id}`) ?? m.away_formation; }
}
export async function loadFootball(clubId, { withDetail = false } = {}) {
  const [t, p, c, ct, m] = await Promise.all([
    sb.from("sport_teams").select("*").eq("club_id", clubId).order("name"),
    sb.from("sport_players").select("*").eq("club_id", clubId).order("number"),
    sb.from("sport_competitions").select("*").eq("club_id", clubId).order("created_at", { ascending: false }),
    sb.from("sport_competition_teams").select("*"),
    sb.from("sport_matches").select("*").eq("club_id", clubId).order("kickoff"),
  ]);
  const err = t.error || p.error || c.error || m.error;
  if (err) throw err;
  const data = {
    teams: t.data ?? [], players: p.data ?? [], comps: c.data ?? [], matches: m.data ?? [], lineups: [], events: [], sent: [],
  };
  const compIds = new Set(data.comps.map((x) => x.id));
  data.compTeams = (ct.data ?? []).filter((x) => compIds.has(x.competition_id));
  data.awards = [];
  if (compIds.size) { const a = await sb.from("sport_awards").select("*").in("competition_id", [...compIds]); data.awards = a.data ?? []; }
  data.teamById = new Map(data.teams.map((x) => [x.id, x]));
  data.playerById = new Map(data.players.map((x) => [x.id, x]));
  data.compById = new Map(data.comps.map((x) => [x.id, x]));
  if (withDetail && data.matches.length) {
    const ids = data.matches.map((x) => x.id);
    const [l, e, s, rt] = await Promise.all([sb.from("sport_lineups").select(LINEUP_COLS).in("match_id", ids), sb.from("sport_events").select("*").in("match_id", ids),
      sb.from("sport_lineups_sent").select("*").in("match_id", ids), sb.rpc("lineup_ratings", { cid: clubId })]);
    data.events = e.data ?? []; data.sent = s.data ?? [];
    data.lineups = withRatings(l.data ?? [], rt.data ?? []);
    setFormations(data.matches, data.sent);
  }
  return data;
}

// The logged-in account, set by each tab (used by the match page).
let me = null;

// Gender filter shared by the tabs (remembered while the page is open).
let genderFilter = "all";
const genderPills = (counts) => {
  const keys = Object.keys(GENDERS).filter((g) => counts[g]);
  if (keys.length < 2) return "";
  return `<div class="tabs-pill sp-gender" role="tablist" aria-label="Show">
    <button type="button" data-gender="all" class="${genderFilter === "all" ? "active" : ""}">All</button>
    ${keys.map((g) => `<button type="button" data-gender="${g}" class="${genderFilter === g ? "active" : ""}">${GENDERS[g]}</button>`).join("")}</div>`;
};
const genderOk = (g) => genderFilter === "all" || g === genderFilter;
const compLabel = (data, m) => (m.competition_id ? esc(data.compById.get(m.competition_id)?.name ?? "") : "Friendly");
const stageLabel = (m) => (m.stage && !(!m.competition_id && /^friendly$/i.test(m.stage)) ? ` · ${esc(m.stage)}` : "");

// =====================================================================
// 1. Matches
// =====================================================================
export function matchRowHTML(data, m, { showComp = true } = {}) {
  const h = data.teamById.get(m.home_team_id), a = data.teamById.get(m.away_team_id);
  const w = isPlayed(m) ? matchWinner(m) : null;
  return `
    <button type="button" class="m-row ${matchPhase(m) === "playing" ? "is-live" : ""}" data-match="${m.id}">
      <span class="m-when">${matchStatusChip(m)}</span>
      <span class="m-teams">
        <span class="m-team ${w && w !== m.home_team_id ? "lost" : ""}">${crest(h, 24)}<span>${teamName(h, m.home_label)}</span></span>
        <span class="m-team ${w && w !== m.away_team_id ? "lost" : ""}">${crest(a, 24)}<span>${teamName(a, m.away_label)}</span></span>
      </span>
      <span class="m-score">${hasScore(m) ? `<b>${m.home_score}</b><b>${m.away_score}</b>` : ""}</span>
      ${PHASE_TEXT[matchPhase(m)] ? `<span class="m-meta m-now">${PHASE_TEXT[matchPhase(m)]}</span>` : showComp ? `<span class="m-meta">${compLabel(data, m)}${stageLabel(m)}</span>` : ""}
      ${m.home_pens != null && m.away_pens != null && isPlayed(m) ? `<span class="m-pens">Pens ${m.home_pens}–${m.away_pens}</span>` : ""}
    </button>`;
}

let matchComp = "all";
export async function showMatches(body, { club, profile }) {
  me = profile;
  body.innerHTML = `<p class="loading">Loading matches…</p>`;
  let data;
  try { data = await loadFootball(club.id, { withDetail: true }); } catch (err) { return showError(err, "Could not load matches."); }
  const draw = () => {
    const counts = {};
    data.comps.forEach((c) => { counts[c.gender] = (counts[c.gender] ?? 0) + 1; });
    data.teams.forEach((t) => { counts[t.gender] = (counts[t.gender] ?? 0) + 1; });
    const comps = data.comps.filter((c) => genderOk(c.gender));
    if (matchComp !== "all" && matchComp !== "friendly" && !comps.some((c) => String(c.id) === matchComp)) matchComp = "all";
    const list = data.matches.filter((m) => {
      if (matchComp === "friendly") return !m.competition_id;
      if (matchComp !== "all") return String(m.competition_id) === matchComp;
      const g = m.competition_id ? data.compById.get(m.competition_id)?.gender : data.teamById.get(m.home_team_id)?.gender;
      return genderOk(g);
    });
    const now = list.filter((m) => matchPhase(m) === "playing"), waiting = list.filter((m) => matchPhase(m) === "waiting").sort((a, b) => (a.kickoff < b.kickoff ? 1 : -1));
    const upcoming = list.filter((m) => ["before", "postponed"].includes(matchPhase(m))).sort((a, b) => (a.kickoff ?? "9") < (b.kickoff ?? "9") ? -1 : 1);
    const results = list.filter((m) => m.status === "finished" || m.status === "cancelled").sort((a, b) => (a.kickoff ?? "") < (b.kickoff ?? "") ? 1 : -1);
    const byDay = (arr) => {
      const g = new Map();
      arr.forEach((m) => { const k = m.kickoff ? dayKey(m.kickoff) : "tbd"; if (!g.has(k)) g.set(k, []); g.get(k).push(m); });
      return [...g].map(([k, ms]) => `<h4 class="m-day">${k === "tbd" ? "Date to be set" : dayLabel(ms[0].kickoff)}</h4><div class="m-list">${ms.map((m) => matchRowHTML(data, m, { showComp: matchComp === "all" })).join("")}</div>`).join("");
    };
    body.innerHTML = `
      <div class="health-head"><div><h2>Matches</h2><p class="muted">Fixtures and results. Line-ups show from kick-off; the score, goals and ratings show when the result is published.</p></div></div>
      ${highlightsHTML(highlights(data, { comp: matchComp !== "all" && matchComp !== "friendly" ? data.compById.get(Number(matchComp)) : null }).filter((h) => {
        const g = h.match.competition_id ? data.compById.get(h.match.competition_id)?.gender : data.teamById.get(h.match.home_team_id)?.gender; return genderOk(g); }))}
      <div class="sp-filters">
        ${genderPills(counts)}
        ${comps.length ? `<label class="sp-select"><span class="sr-only">Competition</span><select data-comp>
          <option value="all">All competitions</option>${comps.map((c) => `<option value="${c.id}" ${String(c.id) === matchComp ? "selected" : ""}>${esc(c.name)}${c.season ? ` ${esc(c.season)}` : ""}</option>`).join("")}
          ${data.matches.some((m) => !m.competition_id) ? `<option value="friendly" ${matchComp === "friendly" ? "selected" : ""}>Friendlies</option>` : ""}</select></label>` : ""}
      </div>
      ${!list.length ? `<div class="panel">${emptyHTML("No matches yet. The Sport Club will post fixtures here.")}</div>` : ""}
      ${now.length ? `<section class="panel m-section"><h3 class="m-h live-h"><i></i>Being played now</h3><div class="m-list">${now.map((m) => matchRowHTML(data, m)).join("")}</div></section>` : ""}
      ${waiting.length ? `<section class="panel m-section"><h3 class="m-h">Waiting for the result</h3><div class="m-list">${waiting.map((m) => matchRowHTML(data, m)).join("")}</div></section>` : ""}
      ${upcoming.length ? `<section class="panel m-section"><h3 class="m-h">Fixtures</h3>${byDay(upcoming.slice(0, 40))}</section>` : ""}
      ${results.length ? `<section class="panel m-section"><h3 class="m-h">Results</h3>${byDay(results.slice(0, 40))}</section>` : ""}`;
  };
  draw();
  body.onclick = (e) => {
    const g = e.target.closest("[data-gender]");
    if (g) { genderFilter = g.dataset.gender; return draw(); }
    const m = e.target.closest("[data-match]");
    if (m) openMatch(Number(m.dataset.match), data);
  };
  body.onchange = (e) => { if (e.target.matches("[data-comp]")) { matchComp = e.target.value; draw(); } };
  const deep = new URLSearchParams(location.search).get("m");
  if (deep && data.matches.some((m) => String(m.id) === deep)) {
    openMatch(Number(deep), data);
    const u = new URL(location.href); u.searchParams.delete("m"); history.replaceState(null, "", u);
  }
}

// ---------------------------------------------------------------------
// The match page
// ---------------------------------------------------------------------
export async function openMatch(matchId, data) {
  const m = data.matches.find((x) => x.id === matchId);
  const home = data.teamById.get(m.home_team_id), away = data.teamById.get(m.away_team_id);
  const dlg = document.createElement("dialog");
  dlg.className = "dialog match-dialog";
  dlg.innerHTML = `<form method="dialog"><p class="loading" style="padding:2rem">Loading the match…</p></form>`;
  document.body.appendChild(dlg);
  dlg.addEventListener("close", () => dlg.remove());
  dlg.showModal();
  const student = me && canAct(me);
  const predOpen = m.status === "scheduled" && m.home_team_id && m.away_team_id && (!m.kickoff || new Date(m.kickoff) > new Date());
  const phase = matchPhase(m), started = !["before", "postponed", "cancelled"].includes(phase);
  const voteOpen = isPlayed(m) && new Date(m.kickoff ?? m.created_at) > new Date(Date.now() - 3 * 864e5);
  const [lRes, eRes, myPred, counts, myVote, votes, sRes] = await Promise.all([
    started ? sb.from("sport_lineups").select(LINEUP_COLS).eq("match_id", m.id) : { data: [] },
    sb.from("sport_events").select("*").eq("match_id", m.id).order("minute"),
    student ? sb.from("sport_predictions").select("*").eq("match_id", m.id).eq("user_id", me.id).maybeSingle() : { data: null },
    m.home_team_id && m.away_team_id ? sb.rpc("prediction_counts", { mid: m.id }) : { data: [] },
    student && voteOpen ? sb.from("sport_fan_votes").select("*").eq("match_id", m.id).eq("user_id", me.id).maybeSingle() : { data: null },
    isPlayed(m) ? sb.rpc("fan_vote_results", { mid: m.id }) : { data: [] },
    started ? sb.from("sport_lineups_sent").select("*").eq("match_id", m.id) : { data: [] },
  ]);
  setFormations([m], sRes.data ?? []);
  let pred = myPred.data, crowd = (counts.data ?? [])[0] ?? null, vote = myVote.data, voteRows = votes.data ?? [];
  const lineups = withRatings(lRes.data ?? [], data.lineups.filter((l) => l.match_id === m.id && l.rating != null)), events = (eRes.data ?? []).sort((a, b) => a.minute - b.minute || a.added - b.added || a.id - b.id);
  const players = data.players.filter((p) => p.team_id === m.home_team_id || p.team_id === m.away_team_id);
  const byId = new Map(players.map((p) => [p.id, p]));
  const comp = m.competition_id ? data.compById.get(m.competition_id) : null;
  const motm = m.motm_player_id ? byId.get(m.motm_player_id) : null;
  const motmL = motm ? lineups.find((l) => l.player_id === motm.id) : null;
  const scorers = (teamId) => events.filter((e) => ((e.kind === "goal" || e.kind === "pen_goal") && e.team_id === teamId) || (e.kind === "own_goal" && e.team_id !== teamId && (e.team_id === m.home_team_id || e.team_id === m.away_team_id)))
    .map((e) => `${esc(byId.get(e.player_id)?.name.split(" ")[0] ?? "")} ${e.minute}'${e.added ? `+${e.added}` : ""}${e.kind === "pen_goal" ? " (P)" : e.kind === "own_goal" ? " (OG)" : ""}`);
  const sent = (team) => team && lineups.some((l) => l.team_id === team.id);
  const noLineup = (team) => (team && !sent(team) ? `<p class="no-lineup">${crest(team, 22)}<span><b>${esc(team.name)}</b> Line-up not available</span></p>` : "");
  // During the match the page is the line-ups and nothing else.
  const TABS = isPlayed(m) ? [["summary", "Summary"], ["lineups", "Line-ups"], ["ratings", "Ratings"]] : [];
  let tab = isPlayed(m) ? "summary" : started ? "lineups" : "summary";

  const eventRow = (e) => {
    const side = e.team_id === m.home_team_id ? "home" : "away";
    const p1 = byId.get(e.player_id)?.name ?? "", p2 = byId.get(e.player2_id)?.name ?? "";
    const ico = { goal: "⚽", pen_goal: "⚽", own_goal: "⚽", pen_miss: "✕", yellow: `<i class="card-y"></i>`, second_yellow: `<i class="card-y"></i><i class="card-r"></i>`, red: `<i class="card-r"></i>`, sub: "⇄", injury: "✚", note: "•" }[e.kind];
    const main = e.kind === "sub" ? `<b>${esc(p1)}</b><small>for ${esc(p2)}</small>`
      : `<b>${esc(p1 || EVENT_KINDS[e.kind])}</b><small>${e.kind === "goal" && p2 ? `Assist: ${esc(p2)}` : e.kind !== "goal" ? EVENT_KINDS[e.kind] : ""}${e.note ? `${e.kind === "goal" && p2 ? " · " : e.kind !== "goal" ? " · " : ""}${esc(e.note)}` : ""}</small>`;
    return `<li class="ev ${side} k-${e.kind}"><span class="ev-min">${e.minute}'${e.added ? `<sup>+${e.added}</sup>` : ""}</span><span class="ev-ico">${ico}</span><span class="ev-text">${main}</span></li>`;
  };
  const bench = (team) => {
    if (!team) return "";
    const names = shortNames(players.filter((p) => p.team_id === team.id));
    const subs = lineups.filter((l) => l.team_id === team.id && !l.starter);
    const marks = eventMarks(events);
    return `<div class="bench"><h4>${crest(team, 20)} ${esc(team.short_name)} bench</h4>${subs.length ? `<ul>${subs.map((l) => {
      const p = byId.get(l.player_id), mk = marks.get(l.player_id) ?? {};
      return `<li><span class="bench-no" style="--c1:${esc(team.color)};--c2:${esc(team.color2)}">${esc(String(l.shirt ?? p?.number ?? ""))}</span>
        <span class="bench-name">${esc(p?.name ?? "")}${l.injured ? ` <span class="st-chip bad">Injured</span>` : ""}${mk.subOn != null ? ` <small class="sub-on">↑ ${mk.subOn}'</small>` : ""}${mk.goals ? " ⚽".repeat(mk.goals) : ""}</span>${ratingBadge(l.rating)}</li>`;
    }).join("")}</ul>` : `<p class="muted small">No substitutes listed.</p>`}</div>`;
  };
  const ratingsList = (team) => {
    if (!team) return "";
    const rows = lineups.filter((l) => l.team_id === team.id && l.rating != null).sort((a, b) => b.rating - a.rating);
    return rows.length ? `<div class="r-list"><h4>${crest(team, 20)} ${esc(team.name)}</h4><ol>${rows.map((l) => `<li><span>${esc(byId.get(l.player_id)?.name ?? "")}${m.motm_player_id === l.player_id ? ` <i class="motm">★</i>` : ""}</span>${ratingBadge(l.rating)}</li>`).join("")}</ol></div>` : "";
  };

  const crowdBar = () => {
    if (!crowd || !Number(crowd.total)) return "";
    const t = Number(crowd.total), pct = (n) => Math.round((Number(n) / t) * 100);
    return `<div class="crowd"><div class="crowd-bar"><i style="--w:${pct(crowd.home_win)}%;--c:${esc(home?.color ?? "#555")}"></i><i style="--w:${pct(crowd.draw)}%;--c:#8a8fa0"></i><i style="--w:${pct(crowd.away_win)}%;--c:${esc(away?.color ?? "#555")}"></i></div>
      <div class="crowd-legend"><span>${esc(home?.short_name ?? "")} win ${pct(crowd.home_win)}%</span><span>Draw ${pct(crowd.draw)}%</span><span>${esc(away?.short_name ?? "")} win ${pct(crowd.away_win)}%</span></div>
      <small class="muted">${t} prediction${t === 1 ? "" : "s"}</small></div>`;
  };
  const predictBox = () => {
    if (!m.home_team_id || !m.away_team_id) return "";
    if (predOpen && student) {
      const ph = pred?.home ?? 0, pa = pred?.away ?? 0;
      return `<div class="pred-box"><h4>${icon("star", 16)} Predict the score</h4>
        <div class="pred-row">${crest(home, 30)}<span class="stepper" data-step="home"><button type="button" data-d="-1" aria-label="${esc(home.short_name)} one less">−</button><b>${ph}</b><button type="button" data-d="1" aria-label="${esc(home.short_name)} one more">+</button></span>
          <i>–</i><span class="stepper" data-step="away"><button type="button" data-d="-1" aria-label="${esc(away.short_name)} one less">−</button><b>${pa}</b><button type="button" data-d="1" aria-label="${esc(away.short_name)} one more">+</button></span>${crest(away, 30)}</div>
        <button type="button" class="btn primary small" data-save-pred>${pred ? "Update prediction" : "Save prediction"}</button>
        <p class="hint">Exact score: 3 points. Right winner or draw: 1 point. You can change it until kick-off.</p>${crowdBar()}</div>`;
    }
    if (pred && isPlayed(m)) {
      const pts = pred.home === m.home_score && pred.away === m.away_score ? 3 : Math.sign(pred.home - pred.away) === Math.sign(m.home_score - m.away_score) ? 1 : 0;
      return `<div class="pred-box done"><span>Your prediction <b>${pred.home}–${pred.away}</b></span><span class="pred-pts p${pts}">+${pts} point${pts === 1 ? "" : "s"}</span></div>`;
    }
    if (pred) return `<div class="pred-box done"><span>Your prediction <b>${pred.home}–${pred.away}</b></span><span class="muted small">Locked at kick-off</span></div>${crowdBar()}`;
    return crowd && Number(crowd.total) ? `<div class="pred-box done">${crowdBar()}</div>` : "";
  };
  const fanVoteBox = () => {
    const played = lineups.filter((l) => l.starter || events.some((e) => e.kind === "sub" && e.player_id === l.player_id));
    if (!played.length || (!voteOpen && !voteRows.length)) return "";
    const total = voteRows.reduce((n, r) => n + Number(r.votes), 0);
    const showResults = vote || !voteOpen || !student;
    const byVotes = new Map(voteRows.map((r) => [r.player_id, Number(r.votes)]));
    const list = played.map((l) => ({ l, p: byId.get(l.player_id), v: byVotes.get(l.player_id) ?? 0 })).filter((x) => x.p)
      .sort((a, b) => showResults ? b.v - a.v : (a.l.team_id === m.home_team_id ? 0 : 1) - (b.l.team_id === m.home_team_id ? 0 : 1) || (a.p.number ?? 99) - (b.p.number ?? 99));
    return `<div class="fan-box"><h4>📣 Fans' man of the match ${voteOpen ? "" : `<small class="muted">Voting closed</small>`}</h4>
      ${showResults ? `<ul class="fan-results">${list.filter((x) => x.v || vote?.player_id === x.p.id).slice(0, 6).map((x) => `<li class="${vote?.player_id === x.p.id ? "mine" : ""}">
          <span class="fan-name">${esc(x.p.name)} <small>${esc(data.teamById.get(x.p.team_id)?.short_name ?? "")}</small></span>
          <span class="fan-bar"><i style="--w:${total ? Math.round((x.v / total) * 100) : 0}%"></i></span><b>${total ? Math.round((x.v / total) * 100) : 0}%</b></li>`).join("") || `<li class="muted small">No votes yet.</li>`}</ul>
        <small class="muted">${total} vote${total === 1 ? "" : "s"}${vote && voteOpen ? " · tap a name below to change your vote" : ""}</small>` : `<p class="muted small" style="margin:.2rem 0 .5rem">Who played best? Tap one player.</p>`}
      ${voteOpen && student ? `<div class="fan-pick">${list.map((x) => `<button type="button" class="fan-chip ${vote?.player_id === x.p.id ? "on" : ""}" data-vote="${x.p.id}" style="--c1:${esc(data.teamById.get(x.p.team_id)?.color ?? "#555")}">
          <i>${x.p.number ?? ""}</i>${esc(shortNames(players.filter((pp) => pp.team_id === x.p.team_id)).get(x.p.id) ?? x.p.name)}</button>`).join("")}</div>` : ""}</div>`;
  };

  const draw = () => {
    const showScore = hasScore(m);
    dlg.querySelector("form").innerHTML = `
      <div class="mh" style="--hc:${esc(home?.color ?? "#555")};--ac:${esc(away?.color ?? "#555")}">
        <button type="submit" class="icon-btn mh-close" aria-label="Close">${icon("x")}</button>
        <p class="mh-comp">${comp ? esc(comp.name) : "Friendly"}${stageLabel(m)}</p>
        <div class="mh-row">
          <div class="mh-team">${crest(home, 52)}<b>${teamName(home, m.home_label)}</b></div>
          <div class="mh-mid">
            ${showScore ? `<span class="mh-score">${m.home_score}<i>–</i>${m.away_score}</span>` : `<span class="mh-time">${m.kickoff ? timeLabel(m.kickoff) : "TBD"}</span>`}
            ${m.home_pens != null && m.away_pens != null && showScore ? `<span class="mh-pens">${m.home_pens}–${m.away_pens} on penalties</span>` : m.decided === "extra_time" && isPlayed(m) ? `<span class="mh-pens">After extra time</span>` : m.decided === "walkover" && isPlayed(m) ? `<span class="mh-pens">Walkover</span>` : ""}
            ${PHASE_TEXT[phase] ? "" : `<span class="mh-status">${MATCH_STATUS[m.status]}</span>`}
          </div>
          <div class="mh-team">${crest(away, 52)}<b>${teamName(away, m.away_label)}</b></div>
        </div>
        ${showScore ? `<div class="mh-scorers"><span>${scorers(m.home_team_id).join("<br>")}</span><span>${scorers(m.away_team_id).join("<br>")}</span></div>` : ""}
        <p class="mh-info">${m.kickoff ? `${icon("clock", 14)} ${dayLabel(m.kickoff)}, ${timeLabel(m.kickoff)}` : ""}${m.venue ? ` · ${icon("pin", 14)} ${esc(m.venue)}` : ""}${m.referee ? ` · Referee: ${esc(m.referee)}` : ""}</p>
      </div>
      ${TABS.length ? `<div class="tabs-pill mh-tabs" role="tablist">${TABS.map(([k, label]) => `<button type="button" data-mtab="${k}" class="${tab === k ? "active" : ""}">${label}</button>`).join("")}</div>` : ""}
      ${PHASE_TEXT[phase] ? `<p class="mh-now ${phase}">${PHASE_TEXT[phase]}</p>` : ""}
      <div class="mh-body">
        ${tab === "summary" ? `
          ${predictBox()}
          ${fanVoteBox()}
          ${motm ? `<div class="motm-card"><span class="motm-star">★</span><div><small>Man of the match</small><b>${esc(motm.name)}</b><span class="muted small">${esc(data.teamById.get(motm.team_id)?.name ?? "")}</span></div>${ratingBadge(motmL?.rating, "big")}</div>` : ""}
          ${events.length ? `<ol class="timeline">${events.map(eventRow).join("")}</ol>` : `<p class="muted" style="text-align:center;padding:1.5rem 0">${isPlayed(m) ? "No match events were added." : "The line-ups show here from kick-off."}</p>`}
          ${m.notes ? `<div class="mh-notes">${esc(m.notes).replace(/\n/g, "<br>")}</div>` : ""}` : ""}
        ${tab === "lineups" ? (lineups.length ? `
          ${pitchHTML({ match: m, home, away, lineups, players, events })}
          ${lineups.some((l) => l.injured) ? `<p class="hint inj-key"><i class="inj">✚</i> Injured, but picked by the team's manager.</p>` : ""}
          ${noLineup(away)}${noLineup(home)}
          <div class="benches">${sent(away) ? bench(away) : ""}${sent(home) ? bench(home) : ""}</div>` : `<p class="no-lineup all"><b>Line-up not available</b></p>`) : ""}
        ${tab === "ratings" ? (lineups.some((l) => l.rating != null) ? `<div class="r-lists">${ratingsList(home)}${ratingsList(away)}</div>
          <p class="hint">Ratings from 1 to 10, given by the Sport Club after the match.</p>` : `<p class="muted" style="text-align:center;padding:1.5rem 0">No ratings yet. They're added after the match.</p>`) : ""}
      </div>`;
  };
  draw();
  let ph = pred?.home ?? 0, pa = pred?.away ?? 0;
  dlg.addEventListener("click", async (e) => {
    const t = e.target.closest("[data-mtab]");
    if (t) { tab = t.dataset.mtab; draw(); }
    if (e.target === dlg) dlg.close();
    const st = e.target.closest("[data-step] [data-d]");
    if (st) {
      const side = st.closest("[data-step]").dataset.step, d = Number(st.dataset.d);
      if (side === "home") ph = Math.max(0, Math.min(30, ph + d)); else pa = Math.max(0, Math.min(30, pa + d));
      st.closest("[data-step]").querySelector("b").textContent = side === "home" ? ph : pa;
    }
    const sp = e.target.closest("[data-save-pred]");
    if (sp) {
      await busy(sp, async () => {
        const { error } = pred
          ? await sb.from("sport_predictions").update({ home: ph, away: pa }).eq("match_id", m.id).eq("user_id", me.id)
          : await sb.from("sport_predictions").insert({ match_id: m.id, home: ph, away: pa });
        if (error) return toast(/closed/.test(error.message) ? "Predictions are closed for this match." : "Could not save your prediction.", "error");
        pred = { match_id: m.id, user_id: me.id, home: ph, away: pa };
        const c = await sb.rpc("prediction_counts", { mid: m.id }); crowd = (c.data ?? [])[0] ?? crowd;
        toast("Prediction saved"); draw();
      });
    }
    const v = e.target.closest("[data-vote]");
    if (v && !v.disabled) {
      v.disabled = true;
      const pid = Number(v.dataset.vote);
      const { error } = vote
        ? await sb.from("sport_fan_votes").update({ player_id: pid }).eq("match_id", m.id).eq("user_id", me.id)
        : await sb.from("sport_fan_votes").insert({ match_id: m.id, player_id: pid });
      if (error) { v.disabled = false; return toast(/closed/.test(error.message) ? "Voting is closed for this match." : "Could not save your vote.", "error"); }
      vote = { match_id: m.id, user_id: me.id, player_id: pid };
      const r = await sb.rpc("fan_vote_results", { mid: m.id }); voteRows = r.data ?? voteRows;
      toast("Vote saved"); draw();
    }
  });
}

// =====================================================================
// 2. Tables and brackets
// =====================================================================
export function standingsHTML(data, comp) {
  const groups = computeStandings(comp, data.compTeams, data.matches);
  if (!groups.length || groups.every((g) => !g.rows.length)) return "";
  return groups.map((g) => `
    <div class="st-wrap">
      ${g.group ? `<h4 class="st-group">Group ${esc(g.group)}</h4>` : ""}
      <table class="standings">
        <thead><tr><th class="st-pos">#</th><th class="st-team">Team</th><th title="Played">P</th><th title="Won">W</th><th title="Drawn">D</th><th title="Lost">L</th>
          <th class="st-hide" title="Goals for">GF</th><th class="st-hide" title="Goals against">GA</th><th title="Goal difference">GD</th><th title="Points">Pts</th><th class="st-form st-hide">Form</th></tr></thead>
        <tbody>${g.rows.map((r) => {
          const t = data.teamById.get(r.team_id);
          return `<tr${comp.winner_team_id === r.team_id ? ` class="champ"` : ""}><td class="st-pos">${r.pos}</td><td class="st-team">${crest(t, 22)}<span>${esc(t?.name ?? "")}</span></td>
            <td>${r.p}</td><td>${r.w}</td><td>${r.d}</td><td>${r.l}</td><td class="st-hide">${r.gf}</td><td class="st-hide">${r.ga}</td><td>${r.gd > 0 ? "+" : ""}${r.gd}</td>
            <td class="st-pts">${r.pts}${r.adj ? `<sup title="Points adjusted by ${r.adj > 0 ? "+" : ""}${r.adj}">*</sup>` : ""}</td><td class="st-form st-hide">${formHTML(r.form)}</td></tr>`;
        }).join("")}</tbody>
      </table>
    </div>`).join("") + `<p class="hint">${comp.points_win} points for a win, ${comp.points_draw} for a draw${comp.points_loss ? `, ${comp.points_loss} for a loss` : ""}. Level on points: ${comp.tiebreak === "head_to_head" ? "head-to-head first, then goal difference and goals scored" : "goal difference, goals scored, then head-to-head"}.</p>`;
}

export function bracketHTML(data, comp) {
  const ko = data.matches.filter((m) => m.competition_id === comp.id && m.stage_kind === "knockout" && m.slot != null);
  if (!ko.length) return "";
  const rounds = [...new Set(ko.map((m) => m.round_no))].sort((a, b) => a - b);
  const tieBox = (r, slot) => {
    const res = tieResult(data.matches, comp, r, slot);
    if (!res) return "";
    const first = res.legs[0], h = data.teamById.get(res.home), a = data.teamById.get(res.away), w = res.winner;
    const started = res.legs.some((m) => hasScore(m));
    const pens = !res.twoLegs ? [first.home_pens, first.away_pens] : [res.legs[1]?.away_pens, res.legs[1]?.home_pens];
    const side = (t, label, score, pen, id) => `<span class="br-side ${w && w === id ? "won" : w ? "lost" : ""}">${crest(t, 20)}<span class="br-name">${t ? esc(t.short_name) : `<span class="muted">${esc(label || "TBD")}</span>`}</span>
      <b>${started ? score : ""}${pen != null && res.done ? `<small>(${pen})</small>` : ""}</b></span>`;
    const legsLine = res.twoLegs ? `<span class="br-legs">${res.legs.map((m) => `<button type="button" class="br-leg" data-match="${m.id}">Leg ${m.leg}${hasScore(m) ? ` ${m.home_score}–${m.away_score}` : m.kickoff ? ` · ${dayLabel(m.kickoff)}` : ""}</button>`).join("")}</span>` : "";
    const tag = res.twoLegs ? "div" : "button";
    return `<${tag} ${res.twoLegs ? "" : `type="button" data-match="${first.id}"`} class="br-match ${res.twoLegs ? "two-legs" : ""}">
      ${side(h, first.home_label, res.aggH, pens[0], res.home)}${side(a, first.away_label, res.aggA, pens[1], res.away)}
      ${res.twoLegs ? `${legsLine}${res.done ? `<span class="br-when">Aggregate</span>` : ""}` : `<span class="br-when">${isPlayed(first) ? "FT" : matchPhase(first) === "playing" ? "Now" : first.kickoff ? `${dayLabel(first.kickoff)} ${timeLabel(first.kickoff)}` : ""}</span>`}</${tag}>`;
  };
  return `<div class="bracket" style="--rounds:${rounds.length}">${rounds.map((r) => {
    const ms = ko.filter((m) => m.round_no === r);
    const slots = [...new Set(ms.filter((m) => m.stage !== "Third place").map((m) => m.slot))].sort((a, b) => a - b);
    const third = ms.find((m) => m.stage === "Third place");
    const name = ms.find((m) => m.stage !== "Third place")?.stage || `Round ${r}`;
    return `<div class="br-round"><h4>${esc(name)}</h4><div class="br-matches">${slots.map((sl) => tieBox(r, sl)).join("")}
      ${third ? `<div class="br-third"><h4>Third place</h4>${tieBox(r, third.slot)}</div>` : ""}</div></div>`;
  }).join("")}</div>`;
}

export function fairPlayHTML(data, comp) {
  const rows = fairPlay(data, comp);
  if (!rows.length) return "";
  return `<details class="fold"><summary>🤝 Fair-play table</summary>
    <table class="standings fp"><thead><tr><th class="st-pos">#</th><th class="st-team">Team</th><th title="Yellow cards"><i class="card-y"></i></th><th title="Red cards"><i class="card-r"></i></th><th title="Points: yellow 1, red 3">Pts</th></tr></thead>
    <tbody>${rows.map((r, i) => { const t = data.teamById.get(r.team_id); return `<tr><td class="st-pos">${i + 1}</td><td class="st-team">${crest(t, 22)}<span>${esc(t?.name ?? "")}</span></td><td>${r.yellow}</td><td>${r.red}</td><td class="st-pts">${r.points}</td></tr>`; }).join("")}</tbody></table>
    <p class="hint">Fewest points wins the Fair Play award: a yellow card is 1 point, a red card 3.</p></details>`;
}

let torRound = null;
function teamOfRoundHTML(data, comp) {
  const rounds = playedRounds(data, comp);
  if (!rounds.length) return "";
  if (!rounds.includes(torRound)) torRound = rounds.at(-1);
  const xi = teamOfRound(data, comp, torRound);
  if (xi.length < 5) return "";
  return `<section class="tor"><div class="tor-head"><h4>🧩 Team of the round</h4>
    ${rounds.length > 1 ? `<label class="sp-select"><span class="sr-only">Round</span><select data-tor>${rounds.map((r) => `<option ${r === torRound ? "selected" : ""}>${esc(r)}</option>`).join("")}</select></label>` : `<span class="muted small">${esc(torRound)}</span>`}</div>
    ${xiPitchHTML(data, xi)}<p class="hint">The best rated player in each position, picked automatically after every round.</p></section>`;
}

let tableComp = null;
export async function showTables(body, { club, profile }) {
  me = profile;
  body.innerHTML = `<p class="loading">Loading tables…</p>`;
  let data;
  try { data = await loadFootball(club.id, { withDetail: true }); } catch (err) { return showError(err, "Could not load the tables."); }
  const draw = () => {
    const counts = {};
    data.comps.forEach((c) => { counts[c.gender] = (counts[c.gender] ?? 0) + 1; });
    const comps = data.comps.filter((c) => genderOk(c.gender));
    if (!comps.some((c) => c.id === tableComp)) tableComp = (comps.find((c) => c.status === "running") ?? comps[0])?.id ?? null;
    const comp = data.compById.get(tableComp);
    const champ = comp?.winner_team_id ? data.teamById.get(comp.winner_team_id) : null;
    const compAwards = comp ? data.awards.filter((a) => a.competition_id === comp.id) : [];
    body.innerHTML = `
      <div class="health-head"><div><h2>Tables</h2><p class="muted">League tables, group tables and knockout brackets.</p></div></div>
      <div class="sp-filters">${genderPills(counts)}
        ${comps.length > 1 ? `<label class="sp-select"><span class="sr-only">Competition</span><select data-tcomp>${comps.map((c) => `<option value="${c.id}" ${c.id === tableComp ? "selected" : ""}>${esc(c.name)}${c.season ? ` ${esc(c.season)}` : ""}</option>`).join("")}</select></label>` : ""}</div>
      ${!comp ? `<div class="panel">${emptyHTML("No competitions yet.")}</div>` : `
      <section class="panel">
        <div class="comp-head"><div><h3>${esc(comp.name)}</h3><p class="muted small">${GENDERS[comp.gender]} · ${FORMATS[comp.format]}${comp.ko_legs === 2 ? " · two legs" : ""}${comp.third_place ? " · third-place match" : ""}${comp.season ? ` · ${esc(comp.season)}` : ""}</p></div>
          <span class="chip">${{ upcoming: "Starting soon", running: "In progress", finished: "Finished" }[comp.status]}</span></div>
        <div class="comp-actions">
          ${Array.isArray(comp.draw) && comp.draw.length ? `<button type="button" class="btn small" data-watch-draw>🎲 Watch the draw</button>` : ""}
          <button type="button" class="btn small" data-poster>${icon("download", 15)} Poster</button>
        </div>
        ${compAwards.length ? awardsHTML(data, compAwards) : champ ? `<div class="champ-banner">${crest(champ, 40)}<div><small>Winners</small><b>${esc(champ.name)}</b></div><span aria-hidden="true">🏆</span></div>` : ""}
        ${comp.description ? `<p class="small" style="color:var(--text-2)">${esc(comp.description)}</p>` : ""}
        ${comp.format !== "knockout" ? standingsHTML(data, comp) || emptyHTML("The table appears once teams are added.") : ""}
        ${comp.format !== "league" ? `${comp.format === "groups" ? `<h4 style="margin:1.4rem 0 .6rem">Knockout stage</h4>` : ""}${bracketHTML(data, comp) || emptyHTML(comp.format === "groups" ? "The knockout stage is made automatically when the groups finish." : "The bracket appears once the draw is made.")}` : ""}
        ${teamOfRoundHTML(data, comp)}
        ${fairPlayHTML(data, comp)}
      </section>`}`;
  };
  draw();
  body.onclick = async (e) => {
    const g = e.target.closest("[data-gender]");
    if (g) { genderFilter = g.dataset.gender; return draw(); }
    const m = e.target.closest("[data-match]");
    if (m) return openMatch(Number(m.dataset.match), data);
    const comp = data.compById.get(tableComp);
    if (!comp) return;
    if (e.target.closest("[data-watch-draw]")) return openDrawReveal(data, comp);
    const pb = e.target.closest("[data-poster]");
    if (pb) await busy(pb, async () => {
      const blob = await makePoster(data, comp, data.awards.filter((a) => a.competition_id === comp.id));
      saveBlob(blob, `${safeFileName(comp.name)} poster.png`);
      toast("Poster saved. Share it on Telegram!");
    });
  };
  body.onchange = (e) => {
    if (e.target.matches("[data-tcomp]")) { tableComp = Number(e.target.value); draw(); }
    if (e.target.matches("[data-tor]")) { torRound = e.target.value; draw(); }
  };
}

export function openDrawReveal(data, comp) {
  const dlg = document.createElement("dialog");
  dlg.className = "dialog draw-dialog";
  dlg.innerHTML = `<form method="dialog"><div class="dialog-head"><h2>🎲 The draw: ${esc(comp.name)}</h2><button type="submit" class="icon-btn" aria-label="Close">${icon("x")}</button></div>
    <div class="draw-stage"></div><div class="form-actions"><button type="button" class="btn" data-skip>Show all</button><button type="button" class="btn" data-again>Watch again</button></div></form>`;
  document.body.appendChild(dlg);
  let player;
  const start = () => { player?.stop(); player = playDraw($(".draw-stage", dlg), data, comp, [...comp.draw].sort((a, b) => a.order - b.order)); };
  dlg.addEventListener("close", () => { player?.stop(); dlg.remove(); });
  dlg.addEventListener("click", (e) => {
    if (e.target.closest("[data-skip]")) player?.skip();
    if (e.target.closest("[data-again]")) start();
  });
  dlg.showModal();
  start();
}

// =====================================================================
// 3. Teams and players
// =====================================================================
export async function showTeams(body, { club, profile }) {
  me = profile;
  body.innerHTML = `<p class="loading">Loading teams…</p>`;
  let data;
  try { data = await loadFootball(club.id, { withDetail: true }); } catch (err) { return showError(err, "Could not load teams."); }
  const stats = playerStats(data.lineups, data.events, data.matches);
  const draw = () => {
    const counts = {};
    data.teams.forEach((t) => { counts[t.gender] = (counts[t.gender] ?? 0) + 1; });
    const teams = data.teams.filter((t) => genderOk(t.gender));
    body.innerHTML = `
      <div class="health-head"><div><h2>Teams</h2><p class="muted">Squads, positions and each player's season.</p></div></div>
      <div class="sp-filters">${genderPills(counts)}</div>
      ${teams.length ? `<div class="team-grid">${teams.map((t) => {
        const r = teamRecord(t.id, data.matches);
        const n = data.players.filter((p) => p.team_id === t.id).length;
        return `<button type="button" class="team-card" data-team="${t.id}" style="--c1:${esc(t.color)};--c2:${esc(t.color2)}">
          <span class="team-stripe"></span>${crest(t, 46)}
          <span class="team-text"><b>${esc(t.name)}${winStreak(data, t.id) >= 3 ? ` <span class="fire" title="${winStreak(data, t.id)} wins in a row">🔥 ${winStreak(data, t.id)}</span>` : ""}</b><small>${GENDERS[t.gender]} · ${n} player${n === 1 ? "" : "s"}</small>
            <small>${r.p ? `${r.w}W ${r.d}D ${r.l}L` : "No matches yet"}</small></span>${r.form.length ? formHTML(r.form) : ""}</button>`;
      }).join("")}</div>` : `<div class="panel">${emptyHTML("No teams yet.")}</div>`}`;
  };
  draw();
  body.onclick = (e) => {
    const g = e.target.closest("[data-gender]");
    if (g) { genderFilter = g.dataset.gender; return draw(); }
    const t = e.target.closest("[data-team]");
    if (t) openTeam(Number(t.dataset.team), data, stats);
  };
}

function openTeam(teamId, data, stats) {
  const t = data.teamById.get(teamId);
  const squad = data.players.filter((p) => p.team_id === teamId).sort((a, b) => (a.number ?? 99) - (b.number ?? 99));
  const r = teamRecord(teamId, data.matches);
  const recent = data.matches.filter((m) => (m.home_team_id === teamId || m.away_team_id === teamId)).sort((a, b) => (a.kickoff ?? "") < (b.kickoff ?? "") ? 1 : -1).slice(0, 6);
  const dlg = document.createElement("dialog");
  dlg.className = "dialog team-dialog";
  dlg.innerHTML = `<form method="dialog">
    <div class="team-dlg-head" style="--c1:${esc(t.color)};--c2:${esc(t.color2)}">
      ${crest(t, 64)}<div><h2>${esc(t.name)}</h2><p>${GENDERS[t.gender]}${t.note ? ` · ${esc(t.note)}` : ""}</p></div>
      <button type="submit" class="icon-btn" aria-label="Close">${icon("x")}</button></div>
    <div class="team-dlg-body">
      <div class="team-record">${[["Played", r.p], ["Won", r.w], ["Drawn", r.d], ["Lost", r.l], ["Goals", `${r.gf}:${r.ga}`]].map(([k, v]) => `<span><b>${v}</b><small>${k}</small></span>`).join("")}</div>
      ${POSITIONS.map((pos) => {
        const ps = squad.filter((p) => p.position === pos.key);
        return ps.length ? `<h4>${pos.plural}</h4><ul class="squad">${ps.map((p) => {
          const st = stats.get(p.id), stt = PLAYER_STATUS[p.status];
          return `<li><button type="button" class="squad-row" data-player="${p.id}">
            <span class="bench-no" style="--c1:${esc(t.color)};--c2:${esc(t.color2)}">${p.number ?? ""}</span>
            <span class="squad-name"><b>${esc(p.name)}</b>${p.role !== "player" ? ` <span class="role-chip">${p.role === "captain" ? "Captain" : "Vice-captain"}</span>` : ""}
              <small>${[p.detail, p.grade].filter(Boolean).map(esc).join(" · ")}${p.status !== "available" ? ` <span class="st-chip ${stt.cls}">${stt.label}</span>` : ""}</small></span>
            <span class="squad-stats">${st?.goals ? `⚽ ${st.goals}` : ""}${st?.avg != null ? ratingBadge(st.avg) : ""}</span></button></li>`;
        }).join("")}</ul>` : "";
      }).join("") || `<p class="muted">No players yet.</p>`}
      ${recent.length ? `<h4>Matches</h4><div class="m-list">${recent.map((m) => matchRowHTML(data, m)).join("")}</div>` : ""}
    </div></form>`;
  document.body.appendChild(dlg);
  dlg.addEventListener("close", () => dlg.remove());
  dlg.showModal();
  dlg.addEventListener("click", (e) => {
    const p = e.target.closest("[data-player]");
    if (p) openPlayer(Number(p.dataset.player), data, stats);
    const m = e.target.closest("[data-match]");
    if (m) openMatch(Number(m.dataset.match), data);
  });
}

export function openPlayer(playerId, data, stats) {
  const p = data.playerById.get(playerId), t = data.teamById.get(p.team_id), st = stats.get(playerId);
  const stt = PLAYER_STATUS[p.status];
  const items = [["Matches", st?.apps ?? 0], ["Started", st?.starts ?? 0], ["Goals", st?.goals ?? 0], ["Assists", st?.assists ?? 0],
    ...(p.position === "GK" ? [["Clean sheets", st?.clean ?? 0]] : []), ["Man of the match", st?.motm ?? 0], ["Yellow cards", st?.yellow ?? 0], ["Red cards", st?.red ?? 0]];
  const dlg = document.createElement("dialog");
  dlg.className = "dialog player-dialog";
  dlg.innerHTML = `<form method="dialog">
    <div class="player-head" style="--c1:${esc(t.color)};--c2:${esc(t.color2)}">
      <span class="player-no">${p.number ?? ""}</span>
      <div><h2>${esc(p.name)}</h2><p>${esc(t.name)} · ${POSITIONS.find((x) => x.key === p.position)?.label}${p.detail ? ` (${esc(p.detail)})` : ""}${p.role !== "player" ? ` · ${p.role === "captain" ? "Captain" : "Vice-captain"}` : ""}</p></div>
      <button type="submit" class="icon-btn" aria-label="Close">${icon("x")}</button></div>
    <div class="player-body">
      ${p.status !== "available" ? `<p class="st-line"><span class="st-chip ${stt.cls}">${stt.label}</span> ${esc(p.status_note)}</p>` : ""}
      <div class="player-avg">${st?.avg != null ? `${ratingBadge(st.avg, "huge")}<span><b>Average rating</b><small>${st.ratings.length} rated match${st.ratings.length === 1 ? "" : "es"}</small></span>` : `<span class="muted">No ratings yet</span>`}</div>
      <dl class="player-stats">${items.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>
      ${st?.matches.length ? `<h4>Recent matches</h4><ul class="player-matches">${st.matches.slice().sort((a, b) => (a.match.kickoff ?? "") < (b.match.kickoff ?? "") ? 1 : -1).slice(0, 8).map(({ match: m, rating, starter }) => {
        const opp = data.teamById.get(m.home_team_id === p.team_id ? m.away_team_id : m.home_team_id);
        const f = m.home_team_id === p.team_id ? m.home_score : m.away_score, a = m.home_team_id === p.team_id ? m.away_score : m.home_score;
        return `<li><span>${m.kickoff ? dayLabel(m.kickoff) : ""}</span><span>vs ${esc(opp?.short_name ?? "?")} <b>${f}–${a}</b>${starter ? "" : ` <small class="muted">sub</small>`}${m.motm_player_id === p.id ? ` <i class="motm">★</i>` : ""}</span>${ratingBadge(rating)}</li>`;
      }).join("")}</ul>` : ""}
    </div></form>`;
  document.body.appendChild(dlg);
  dlg.addEventListener("close", () => dlg.remove());
  dlg.showModal();
}

// =====================================================================
// 4. Stats leaders
// =====================================================================
let statsComp = "all";
export async function showStats(body, { club, profile }) {
  me = profile;
  body.innerHTML = `<p class="loading">Loading stats…</p>`;
  let data;
  try { data = await loadFootball(club.id, { withDetail: true }); } catch (err) { return showError(err, "Could not load stats."); }
  const draw = () => {
    const counts = {};
    data.comps.forEach((c) => { counts[c.gender] = (counts[c.gender] ?? 0) + 1; });
    const comps = data.comps.filter((c) => genderOk(c.gender));
    if (statsComp !== "all" && !comps.some((c) => String(c.id) === statsComp)) statsComp = "all";
    const matches = data.matches.filter((m) => statsComp === "all" ? genderOk(m.competition_id ? data.compById.get(m.competition_id)?.gender : data.teamById.get(m.home_team_id)?.gender) : String(m.competition_id) === statsComp);
    const ids = new Set(matches.map((m) => m.id));
    const stats = playerStats(data.lineups.filter((l) => ids.has(l.match_id)), data.events.filter((e) => ids.has(e.match_id)), matches);
    const rows = [...stats].map(([id, s]) => ({ p: data.playerById.get(id), s })).filter((r) => r.p);
    const board = (title, key, fmtv, filter = () => true, n = 5) => {
      const list = rows.filter((r) => filter(r) && r.s[key] != null && r.s[key] > 0).sort((a, b) => (b.s[key] - a.s[key]) || (b.s.avg ?? 0) - (a.s.avg ?? 0)).slice(0, n);
      return `<section class="panel leaders"><h3>${title}</h3>${list.length ? `<ol>${list.map((r, i) => {
        const t = data.teamById.get(r.p.team_id);
        return `<li><button type="button" class="leader-row" data-player="${r.p.id}"><span class="lr-pos">${i + 1}</span>${crest(t, 26)}
          <span class="lr-name"><b>${esc(r.p.name)}</b><small>${esc(t?.short_name ?? "")} · ${r.p.position}</small></span><span class="lr-val">${fmtv(r.s[key], r.s)}</span></button></li>`;
      }).join("")}</ol>` : `<p class="muted small">Nothing yet.</p>`}</section>`;
    };
    body.innerHTML = `
      <div class="health-head"><div><h2>Stats</h2><p class="muted">Top scorers, assists, ratings and more, from finished matches.</p></div></div>
      <div class="sp-filters">${genderPills(counts)}
        ${comps.length ? `<label class="sp-select"><span class="sr-only">Competition</span><select data-scomp><option value="all">All competitions</option>
          ${comps.map((c) => `<option value="${c.id}" ${String(c.id) === statsComp ? "selected" : ""}>${esc(c.name)}${c.season ? ` ${esc(c.season)}` : ""}</option>`).join("")}</select></label>` : ""}</div>
      ${racesHTML(data, statsComp !== "all" ? data.compById.get(Number(statsComp)) : comps.find((c) => c.status === "running") ?? comps[0])}
      <div class="leaders-grid">
        ${board("Top scorers", "goals", (v, s) => `${v}${s.pens ? `<small> (${s.pens} pen)</small>` : ""}`)}
        ${board("Assists", "assists", (v) => v)}
        ${board("Best average rating", "avg", (v) => ratingBadge(v), (r) => r.s.ratings.length >= 2)}
        ${board("Man of the match", "motm", (v) => `${v}×`)}
        ${board("Clean sheets", "clean", (v) => v, (r) => r.p.position === "GK")}
        ${board("Cards", "yellow", (v, s) => `<i class="card-y"></i>${v}${s.red ? ` <i class="card-r"></i>${s.red}` : ""}`)}
      </div>
      <p class="hint">Best average rating needs at least 2 rated matches.</p>`;
  };
  draw();
  body.onclick = (e) => {
    const g = e.target.closest("[data-gender]");
    if (g) { genderFilter = g.dataset.gender; return draw(); }
    const p = e.target.closest("[data-player]");
    if (p) openPlayer(Number(p.dataset.player), data, playerStats(data.lineups, data.events, data.matches));
  };
  body.onchange = (e) => { if (e.target.matches("[data-scomp]")) { statsComp = e.target.value; draw(); } };
}

function racesHTML(data, comp) {
  if (!comp) return "";
  const finals = data.awards.filter((a) => a.competition_id === comp.id);
  if (finals.length) return `<section class="panel"><h3 style="margin-top:0">🏅 ${esc(comp.name)} awards</h3>${awardsHTML(data, finals)}</section>`;
  const st = compStats(data, comp);
  const rows = [...st].map(([id, x]) => ({ p: data.playerById.get(id), s: x })).filter((r) => r.p);
  const race = (key, label, ico, filter, fmtv) => {
    const list = rows.filter(filter).filter((r) => r.s[key] != null && r.s[key] > 0).sort((a, b) => b.s[key] - a.s[key]).slice(0, 3);
    if (!list.length) return `<div class="race"><span class="race-ico">${ico}</span><div><small>${label}</small><b class="muted">No leader yet</b></div></div>`;
    const [a, b] = list, t = data.teamById.get(a.p.team_id);
    return `<button type="button" class="race" data-player="${a.p.id}"><span class="race-ico">${ico}</span><div><small>${label}</small><b>${esc(a.p.name)}</b>
      <span>${esc(t?.short_name ?? "")} · ${fmtv(a.s[key])}${b ? ` · next: ${esc(b.p.name.split(" ")[0])} ${fmtv(b.s[key])}` : ""}</span></div></button>`;
  };
  const maxApps = Math.max(0, ...rows.map((r) => r.s.apps));
  return `<section class="panel races"><h3 style="margin-top:0">🏅 Award races: ${esc(comp.name)}</h3><div class="race-grid">
    ${race("goals", "Golden Boot", "👟", () => true, (v) => `${v} goal${v === 1 ? "" : "s"}`)}
    ${race("clean", "Golden Glove", "🧤", (r) => r.p.position === "GK", (v) => `${v} clean sheet${v === 1 ? "" : "s"}`)}
    ${race("avg", "Best Player", "⭐", (r) => r.s.ratings.length >= Math.max(1, Math.ceil(maxApps / 2)), (v) => v.toFixed(2))}
    ${race("assists", "Playmaker", "🎯", () => true, (v) => `${v} assist${v === 1 ? "" : "s"}`)}
  </div><p class="hint">Awards are given automatically when the tournament ends.</p></section>`;
}

// =====================================================================
// 4b. Predictions game
// =====================================================================
let predComp = "all";
export async function showPredict(body, { club, profile }) {
  me = profile;
  body.innerHTML = `<p class="loading">Loading…</p>`;
  let data;
  try { data = await loadFootball(club.id); } catch (err) { return showError(err, "Could not load matches."); }
  const student = canAct(profile);
  const mine = student ? ((await sb.from("sport_predictions").select("*").eq("user_id", profile.id)).data ?? []) : [];
  const myBy = new Map(mine.map((x) => [x.match_id, x]));
  const draw = async () => {
    const comps = data.comps;
    const inComp = (m) => predComp === "all" || String(m.competition_id) === predComp;
    const open = data.matches.filter((m) => inComp(m) && m.status === "scheduled" && m.home_team_id && m.away_team_id && (!m.kickoff || new Date(m.kickoff) > new Date()))
      .sort((a, b) => (a.kickoff ?? "9") < (b.kickoff ?? "9") ? -1 : 1).slice(0, 12);
    const done = data.matches.filter((m) => inComp(m) && isPlayed(m) && myBy.has(m.id)).sort((a, b) => (a.kickoff ?? "") < (b.kickoff ?? "") ? 1 : -1).slice(0, 10);
    const { data: board } = await sb.rpc("prediction_leaderboard", { cid: club.id, comp: predComp === "all" ? null : Number(predComp) });
    const lb = board ?? [];
    const myRank = lb.findIndex((r) => r.user_id === profile.id);
    const pts = (pr, m) => (pr.home === m.home_score && pr.away === m.away_score ? 3 : Math.sign(pr.home - pr.away) === Math.sign(m.home_score - m.away_score) ? 1 : 0);
    body.innerHTML = `
      <div class="health-head"><div><h2>Predict</h2><p class="muted">Guess the score before kick-off. Exact score 3 points, right winner or draw 1 point. The top predictor wins an award when the tournament ends.</p></div></div>
      ${comps.length ? `<div class="sp-filters"><label class="sp-select"><span class="sr-only">Competition</span><select data-pcomp><option value="all">All competitions</option>
        ${comps.map((c) => `<option value="${c.id}" ${String(c.id) === predComp ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></label></div>` : ""}
      ${student ? `<div class="pred-me"><div><small>Your points</small><b>${myRank >= 0 ? lb[myRank].points : 0}</b></div><div><small>Rank</small><b>${myRank >= 0 ? `#${myRank + 1}` : "–"}</b></div>
        <div><small>Exact scores</small><b>${myRank >= 0 ? lb[myRank].exact : 0}</b></div></div>` : ""}
      <div class="sup-layout">
        <div class="stack">
          <section class="panel"><h3 style="margin-top:0">Open for predictions</h3>
            ${open.length ? `<ul class="pred-list">${open.map((m) => {
              const h = data.teamById.get(m.home_team_id), a = data.teamById.get(m.away_team_id), pr = myBy.get(m.id);
              return `<li data-pm="${m.id}"><span class="pl-when">${m.kickoff ? `${dayLabel(m.kickoff)}<br>${timeLabel(m.kickoff)}` : "TBD"}</span>
                <span class="pl-team">${crest(h, 26)}<span>${esc(h.short_name)}</span></span>
                ${student ? `<input type="number" min="0" max="30" value="${pr?.home ?? ""}" placeholder="–" data-ph aria-label="${esc(h.name)} goals"><i>–</i><input type="number" min="0" max="30" value="${pr?.away ?? ""}" placeholder="–" data-pa aria-label="${esc(a.name)} goals">` : `<i>v</i>`}
                <span class="pl-team right"><span>${esc(a.short_name)}</span>${crest(a, 26)}</span>
                ${student ? `<span class="pl-state">${pr ? "✓" : ""}</span>` : ""}</li>`;
            }).join("")}</ul>${student ? `<button type="button" class="btn primary" data-save-preds>Save predictions</button>` : ""}` : emptyHTML("No matches open for predictions right now.")}
          </section>
          ${done.length ? `<section class="panel"><h3 style="margin-top:0">Your results</h3><ul class="pred-done">${done.map((m) => {
            const pr = myBy.get(m.id), p = pts(pr, m), h = data.teamById.get(m.home_team_id), a = data.teamById.get(m.away_team_id);
            return `<li><span>${esc(h?.name ?? "")} <b>${m.home_score}–${m.away_score}</b> ${esc(a?.name ?? "")}</span><span class="muted small">You said ${pr.home}–${pr.away}</span><span class="pred-pts p${p}">+${p}</span></li>`;
          }).join("")}</ul></section>` : ""}
        </div>
        <section class="panel leaders"><h3>🔮 Leaderboard</h3>
          ${lb.length ? `<ol>${lb.slice(0, 20).map((r, i) => `<li><div class="leader-row ${r.user_id === profile.id ? "me" : ""}"><span class="lr-pos">${i + 1}</span>
            <span class="lr-name"><b>${esc(r.full_name)}</b><small>${esc(r.grade ?? "")} · ${r.exact} exact · ${r.played} played</small></span><span class="lr-val">${r.points}</span></div></li>`).join("")}</ol>`
            : `<p class="muted small">No points yet. They appear after the first predicted match ends.</p>`}
        </section>
      </div>`;
  };
  await draw();
  body.onchange = (e) => { if (e.target.matches("[data-pcomp]")) { predComp = e.target.value; draw(); } };
  body.onclick = async (e) => {
    const sv = e.target.closest("[data-save-preds]");
    if (!sv) return;
    await busy(sv, async () => {
      let saved = 0, closed = 0;
      for (const li of $$("[data-pm]", body)) {
        const ph = li.querySelector("[data-ph]").value, pa = li.querySelector("[data-pa]").value;
        if (ph === "" || pa === "") continue;
        const mid = Number(li.dataset.pm), h = Math.max(0, Math.min(30, Number(ph))), a = Math.max(0, Math.min(30, Number(pa)));
        const old = myBy.get(mid);
        if (old && old.home === h && old.away === a) continue;
        const { error } = old
          ? await sb.from("sport_predictions").update({ home: h, away: a }).eq("match_id", mid).eq("user_id", profile.id)
          : await sb.from("sport_predictions").insert({ match_id: mid, home: h, away: a });
        if (error) { closed++; continue; }
        myBy.set(mid, { match_id: mid, user_id: profile.id, home: h, away: a }); saved++;
      }
      toast(saved ? `${saved} prediction${saved === 1 ? "" : "s"} saved${closed ? ` (${closed} already closed)` : ""}` : closed ? "Those matches have already started." : "Fill in both scores for a match first.", saved || !closed ? undefined : "error");
      draw();
    });
  };
}

// =====================================================================
// 5. Field & equipment requests
// =====================================================================
export const REQ_STATUS = {
  pending: { label: "Waiting", cls: "warn" }, approved: { label: "Approved", cls: "good" }, declined: { label: "Not approved", cls: "bad" },
  cancelled: { label: "Cancelled", cls: "" }, returned: { label: "Returned", cls: "" },
};
const localISO = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: ADDIS, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
// "2026-12-24" + "15:30" in Addis time → an exact moment.
export const addisMoment = (date, time) => new Date(`${date}T${time}:00+03:00`);

export async function showRequests(body, { club, profile }) {
  body.innerHTML = `<p class="loading">Loading…</p>`;
  const from = new Date(), to = new Date(Date.now() + 14 * 864e5);
  const [bRes, eRes, mRes, lRes] = await Promise.all([
    sb.rpc("field_bookings", { cid: club.id, p_from: from.toISOString(), p_to: to.toISOString() }),
    sb.from("sport_equipment").select("*").eq("club_id", club.id).order("name"),
    canAct(profile) ? sb.from("sport_requests").select("*").eq("club_id", club.id).eq("author_id", profile.id).order("starts_at", { ascending: false }).limit(20) : { data: [] },
    sb.rpc("sport_requests_left", { cid: club.id }),
  ]);
  if (bRes.error) return showError(bRes.error, "Could not load the field calendar.");
  const bookings = bRes.data ?? [], equipment = eRes.data ?? [], mine = mRes.data ?? [];
  const left = lRes.data ?? 10;                          // the whole school shares 10 requests a day
  const eqById = new Map(equipment.map((x) => [x.id, x]));
  let kind = "field";
  const days = [];
  for (let i = 0; i < 7; i++) days.push(localISO(new Date(Date.now() + i * 864e5)));

  const draw = () => {
    body.innerHTML = `
      <div class="health-head"><div><h2>Field & equipment</h2><p class="muted">See when the field is booked, and ask to use it or borrow balls, bibs and more. The Sport Club approves each request.</p></div></div>
      <div class="sup-layout">
        <div class="stack">
          <section class="panel">
            <h3 style="margin-top:0">Field this week</h3>
            <ul class="field-week">${days.map((d) => {
              const bs = bookings.filter((b) => dayKey(b.starts_at) === d);
              return `<li><span class="fw-day">${new Date(`${d}T12:00:00+03:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", timeZone: ADDIS })}</span>
                <span class="fw-slots">${bs.length ? bs.map((b) => `<span class="fw-slot">${timeLabel(b.starts_at)}–${timeLabel(b.ends_at)} <small>${esc(b.purpose)}</small></span>`).join("") : `<span class="fw-free">Free all day</span>`}</span></li>`;
            }).join("")}</ul>
          </section>
          ${mine.length ? `<section class="panel"><h3 style="margin-top:0">Your requests</h3><div class="list">${mine.map((r) => `
            <div class="req-row">
              <span class="avatar admin">${icon(r.kind === "field" ? "map" : "gift", 16)}</span>
              <div class="who-col"><strong>${esc(r.purpose)}</strong>
                <span>${dayLabel(r.starts_at)}, ${timeLabel(r.starts_at)}–${timeLabel(r.ends_at)}${r.kind === "equipment" ? ` · ${r.items.map((i) => `${i.qty}× ${esc(eqById.get(Number(i.id))?.name ?? "item")}`).join(", ")}` : ""}</span>
                ${r.admin_note ? `<span class="req-note">${esc(r.admin_note)}</span>` : ""}</div>
              <span class="st-chip ${REQ_STATUS[r.status].cls}">${REQ_STATUS[r.status].label}</span>
              ${["pending", "approved"].includes(r.status) && new Date(r.starts_at) > new Date() ? `<button type="button" class="btn-text" data-cancel-req="${r.id}" style="margin:0">Cancel</button>` : ""}
            </div>`).join("")}</div></section>` : ""}
        </div>
        ${canAct(profile) && left <= 0 ? `<section class="panel req-form"><h3 style="margin-top:0">Limit reached</h3><p class="muted" style="margin:0">10 requests were already sent today, and that is the most the school can send in one day. Try again tomorrow.</p></section>` : canAct(profile) ? `
        <form class="panel req-form" novalidate>
          <div class="panel-head" style="margin-bottom:.8rem"><h3 style="margin:0">New request</h3><span class="chip ${left <= 3 ? "pending" : ""}">${left} of 10 left today</span></div>
          <div class="tabs-pill" role="radiogroup" style="margin-bottom:.9rem">
            <label class="pill-radio"><input type="radio" name="kind" value="field" ${kind === "field" ? "checked" : ""}><span>Use the field</span></label>
            <label class="pill-radio"><input type="radio" name="kind" value="equipment" ${kind === "equipment" ? "checked" : ""}><span>Borrow equipment</span></label>
          </div>
          <div class="field"><label for="rq-purpose">What for</label><input id="rq-purpose" name="purpose" maxlength="200" placeholder="${kind === "field" ? "10A team training" : "Balls for the grade 9 match"}"></div>
          <div class="field" style="margin-top:.9rem"><label for="rq-date">Day</label><input id="rq-date" name="date" type="date" min="${days[0]}" value="${days[1]}"></div>
          <div class="field rq-times" style="margin-top:.9rem"><label>Time</label><div class="rq-time-pair"><input name="start" type="time" value="15:30" aria-label="From"><span>to</span><input name="end" type="time" value="17:00" aria-label="Until"></div></div>
          ${kind === "equipment" ? `<div class="field" style="margin-top:.9rem"><label>What you need</label>
            ${equipment.length ? `<ul class="eq-pick">${equipment.map((x) => `<li><span><b>${esc(x.name)}</b><small data-free="${x.id}">${x.total} in total</small></span>
              <input type="number" min="0" max="99" value="0" data-qty="${x.id}" aria-label="How many ${esc(x.name)}"></li>`).join("")}</ul>` : `<p class="muted small">The Sport Club hasn't listed any equipment yet.</p>`}</div>` : ""}
          <div class="form-error hidden" role="alert"></div>
          <button class="btn primary" type="submit" style="margin-top:.9rem">Send request</button>
          <p class="hint">Up to 60 days ahead and 12 hours long. You'll get a notification when it's approved.</p>
        </form>` : ""}
      </div>`;
    const form = $("form.req-form", body);
    if (!form) return;
    const refreshFree = async () => {
      if (kind !== "equipment" || !equipment.length) return;
      const s = addisMoment(form.date.value, form.start.value), e = addisMoment(form.date.value, form.end.value);
      if (!(e > s)) return;
      const { data } = await sb.rpc("equipment_free", { cid: club.id, p_from: s.toISOString(), p_to: e.toISOString() });
      (data ?? []).forEach((f) => { const el = $(`[data-free="${f.id}"]`, form); if (el) el.textContent = `${f.free} of ${f.total} free then`; });
    };
    refreshFree();
    form.addEventListener("change", (e) => {
      if (e.target.name === "kind") { kind = e.target.value; draw(); return; }
      if (["date", "start", "end"].includes(e.target.name)) refreshFree();
    });
    form.addEventListener("input", () => $(".form-error", form).classList.add("hidden"));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const err = $(".form-error", form);
      const fail = (m) => { err.textContent = m; err.classList.toggle("hidden", !m); };
      const purpose = form.purpose.value.trim();
      const s = addisMoment(form.date.value, form.start.value), en = addisMoment(form.date.value, form.end.value);
      if (purpose.length < 3) return fail("Say what it's for.");
      if (!form.date.value || isNaN(s) || isNaN(en)) return fail("Choose the day and time.");
      if (!(en > s)) return fail("The end time must be after the start time.");
      if (en - s > 12 * 3600e3) return fail("A request can be up to 12 hours.");
      const items = kind === "equipment" ? $$("[data-qty]", form).map((i) => ({ id: Number(i.dataset.qty), qty: Number(i.value) })).filter((i) => i.qty > 0) : [];
      if (kind === "equipment" && !items.length) return fail("Choose how many of each thing you need.");
      await busy(e.submitter, async () => {
        const { error } = await sb.from("sport_requests").insert({ club_id: club.id, kind, purpose, starts_at: s.toISOString(), ends_at: en.toISOString(), items });
        if (error) return fail(/Limit reached/.test(error.message) ? "Limit reached. 10 requests were already sent today. Try again tomorrow." : /Daily limit/.test(error.message) ? "You can send 5 requests a day." : /passed|60 days/.test(error.message) ? error.message : "Could not send. Please try again.");
        toast("Request sent. You'll get a notification when the Sport Club decides.");
        showRequests(body, { club, profile });
      });
    });
  };
  draw();
  body.onclick = async (e) => {
    const c = e.target.closest("[data-cancel-req]");
    if (!c) return;
    if (!confirm("Cancel this request?")) return;
    const { error } = await sb.rpc("sport_request_cancel", { rid: Number(c.dataset.cancelReq) });
    if (error) return showError(error);
    toast("Request cancelled");
    showRequests(body, { club, profile });
  };
}
