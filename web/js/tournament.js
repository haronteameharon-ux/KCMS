// Tournament logic shared by the student and admin pages: the draw (with
// pots), fixtures and brackets (two legs, third-place match), ties on
// aggregate, awards, team of the round, highlights, fair play, the draw
// reveal and the poster.
import { esc, icon } from "./core.js";
import { computeStandings, playerStats, isPlayed, matchWinner, crest, pitchHTML, shortNames, teamRecord } from "./sport.js";

const shuffle = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
export const GROUP_LETTERS = "ABCDEFGH".split("");

// ---------------------------------------------------------------------
// The draw
// ---------------------------------------------------------------------
// Groups: seeded teams (pot 1) go one per group, the rest are shuffled in.
export function drawGroups(teamIds, groupCount, seeded = []) {
  const groups = Array.from({ length: groupCount }, () => []);
  const pot1 = shuffle(seeded.filter((id) => teamIds.includes(id))).slice(0, groupCount);
  pot1.forEach((id, i) => groups[i].push(id));
  const rest = shuffle(teamIds.filter((id) => !pot1.includes(id)));
  rest.forEach((id) => { const g = groups.reduce((best, cur, i) => (cur.length < groups[best].length ? i : best), 0); groups[g].push(id); });
  const order = [];
  pot1.forEach((id, i) => order.push({ team_id: id, label: GROUP_LETTERS[i] }));
  rest.forEach((id) => order.push({ team_id: id, label: GROUP_LETTERS[groups.findIndex((g) => g.includes(id))] }));
  return order.map((d, i) => ({ ...d, order: i + 1 }));
}
// Knockout: seeded teams are spread so they can't meet early (they take the
// top seed places of the bracket); the rest are shuffled.
export function drawKnockout(teamIds, seeded = []) {
  const top = shuffle(seeded.filter((id) => teamIds.includes(id)));
  const rest = shuffle(teamIds.filter((id) => !top.includes(id)));
  return [...top, ...rest].map((team_id, i) => ({ team_id, label: `Seed ${i + 1}`, order: i + 1, seeded: i < top.length }));
}
export const drawLeague = (teamIds) => shuffle(teamIds).map((team_id, i) => ({ team_id, label: `${i + 1}`, order: i + 1 }));

// ---------------------------------------------------------------------
// Fixtures and brackets
// ---------------------------------------------------------------------
export function roundRobin(ids, legs = 1) {
  const list = [...ids];
  if (list.length % 2) list.push(null);
  const n = list.length, rounds = [];
  for (let r = 0; r < n - 1; r++) {
    const pairs = [];
    for (let i = 0; i < n / 2; i++) {
      const a = list[i], b = list[n - 1 - i];
      if (a != null && b != null) pairs.push(r % 2 === 0 ? [a, b] : [b, a]);
    }
    rounds.push(pairs);
    list.splice(1, 0, list.pop());
  }
  return legs === 2 ? [...rounds, ...rounds.map((ps) => ps.map(([a, b]) => [b, a]))] : rounds;
}
export const koStageName = (ties) => (ties === 1 ? "Final" : ties === 2 ? "Semi-final" : ties === 4 ? "Quarter-final" : ties === 8 ? "Round of 16" : `Round of ${ties * 2}`);

// League or group matches with kick-off times (a matchday every `days`
// days; with `perDay` set, a matchday is spread over several days).
export function leagueRows({ clubId, compId, groups, legs = 1, start, days = 7, perDay = 0, venue = "", kind = "league" }) {
  const rows = [];
  for (const [g, ids] of groups) {
    roundRobin(ids, legs).forEach((pairs, r) => pairs.forEach(([h, a], i) => {
      const dayOffset = r * days + (perDay ? Math.floor(i / perDay) : 0), inDay = perDay ? i % perDay : 0;
      rows.push({ club_id: clubId, competition_id: compId, stage_kind: kind, round_no: Math.min(99, r + 1), slot: null, leg: 1,
        stage: g ? `Group ${g} · Matchday ${r + 1}` : `Matchday ${r + 1}`, home_team_id: h, away_team_id: a, venue,
        kickoff: start ? new Date(start.getTime() + dayOffset * 864e5 + inDay * 90 * 60e3).toISOString() : null });
    }));
  }
  return rows;
}

// Knockout bracket for teams in seed order. Byes go to the top seeds.
// legs = 2 → two matches per tie except the final; thirdPlace adds a match.
// ordered = true: the list is already in bracket order (pairs 1-2, 3-4 …).
export function bracketRows(teamIds, { clubId, compId, start, days = 7, venue = "", round0 = 1, legs = 1, thirdPlace = false, labels = null, ordered = false }) {
  let size = 1;
  while (size < teamIds.length) size *= 2;
  const rounds = Math.log2(size);
  const seeds = [...teamIds, ...Array(size - teamIds.length).fill(null)];
  let order = [0];
  while (order.length < size) { const m = order.length * 2; order.splice(0, order.length, ...order.flatMap((s) => [s, m - 1 - s])); }
  if (ordered && size === teamIds.length) order = seeds.map((_, i) => i);
  const rows = [], byeWinners = new Map();
  let dayOffset = 0;
  for (let r = 1; r <= rounds; r++) {
    const ties = size / 2 ** r, isFinal = ties === 1, twoLegs = legs === 2 && !isFinal;
    const tieRows = [];
    for (let s = 0; s < ties; s++) {
      const base = { club_id: clubId, competition_id: compId, stage_kind: "knockout", round_no: round0 + r - 1, slot: s, stage: koStageName(ties), venue,
        home_team_id: null, away_team_id: null, home_label: "", away_label: "", leg: 1 };
      if (r === 1) {
        const h = seeds[order[s * 2]], a = seeds[order[s * 2 + 1]];
        if (h == null || a == null) { byeWinners.set(s, h ?? a); continue; }
        base.home_team_id = h; base.away_team_id = a;
      } else {
        const prev = koStageName(ties * 2);
        for (const [side, from] of [["home", s * 2], ["away", s * 2 + 1]]) {
          if (r === 2 && byeWinners.has(from)) base[`${side}_team_id`] = byeWinners.get(from);
          else base[`${side}_label`] = labels?.(r, from) ?? `Winner ${prev} ${from + 1}`;
        }
      }
      tieRows.push(base);
    }
    const at = (off) => (start ? new Date(start.getTime() + off * 864e5).toISOString() : null);
    tieRows.forEach((t) => rows.push({ ...t, kickoff: at(dayOffset) }));
    if (twoLegs) {
      dayOffset += Math.max(1, Math.round(days / 2));
      tieRows.forEach((t) => rows.push({ ...t, leg: 2, kickoff: at(dayOffset), home_team_id: t.away_team_id, away_team_id: t.home_team_id, home_label: t.away_label, away_label: t.home_label }));
    }
    if (isFinal && thirdPlace && ties * 2 >= 2 && rounds >= 2) {
      rows.push({ club_id: clubId, competition_id: compId, stage_kind: "knockout", round_no: round0 + r - 1, slot: 1, stage: "Third place", venue, leg: 1,
        home_team_id: null, away_team_id: null, home_label: "Loser Semi-final 1", away_label: "Loser Semi-final 2", kickoff: at(Math.max(0, dayOffset - 1)) });
    }
    dayOffset += days;
  }
  return rows;
}

// The knockout stage from the group tables. With an even number of groups
// and the top 2 going through, each group winner meets the runner-up of
// the group half-way round the list (A1 v C2, B1 v D2, C1 v A2, D1 v B2),
// and the two teams of a group land in opposite halves of the bracket.
// Returns teams in bracket order (use bracketRows(..., { ordered })).
export function seedsFromGroups(tables, perGroup) {
  const G = tables.length;
  const at = (g, p) => (tables[g]?.rows[p] ? { team_id: tables[g].rows[p].team_id, label: `${tables[g].group}${p + 1}` } : null);
  const pow2 = (n) => n > 0 && (n & (n - 1)) === 0;
  if (perGroup === 2 && G % 2 === 0 && pow2(G * 2) && tables.every((t) => t.rows.length >= 2)) {
    const list = [];
    for (let i = 0; i < G; i++) list.push(at(i, 0), at((i + G / 2) % G, 1));
    list.ordered = true;
    return list;
  }
  const list = [];
  for (let p = 0; p < perGroup; p++) {
    const order = p % 2 === 0 ? [...tables.keys()] : [...tables.keys()].reverse();
    order.forEach((g) => { const x = at(g, p); if (x) list.push(x); });
  }
  list.ordered = perGroup === 1 && pow2(list.length);
  return list;
}

// ---------------------------------------------------------------------
// Ties and progress
// ---------------------------------------------------------------------
// The result of a knockout tie (one or two legs).
export function tieResult(matches, comp, round, slot) {
  const legs = matches.filter((m) => m.competition_id === comp.id && m.stage_kind === "knockout" && m.round_no === round && m.slot === slot).sort((a, b) => a.leg - b.leg);
  const first = legs[0], second = legs.find((m) => m.leg === 2);
  if (!first) return null;
  if (!second) return { legs, home: first.home_team_id, away: first.away_team_id, done: isPlayed(first), winner: isPlayed(first) ? matchWinner(first) : null, aggH: first.home_score, aggA: first.away_score };
  const aggH = (isPlayed(first) || first.status === "live" ? first.home_score : 0) + (isPlayed(second) || second.status === "live" ? second.away_score : 0);
  const aggA = (isPlayed(first) || first.status === "live" ? first.away_score : 0) + (isPlayed(second) || second.status === "live" ? second.home_score : 0);
  let winner = null;
  if (isPlayed(first) && isPlayed(second)) {
    winner = second.winner_team_id ?? (aggH > aggA ? first.home_team_id : aggA > aggH ? first.away_team_id
      : (second.home_pens ?? 0) > (second.away_pens ?? 0) ? second.home_team_id : (second.away_pens ?? 0) > (second.home_pens ?? 0) ? second.away_team_id : null);
  }
  return { legs, home: first.home_team_id, away: first.away_team_id, done: isPlayed(first) && isPlayed(second), winner, aggH, aggA, twoLegs: true };
}

export function compMatches(data, comp) { return data.matches.filter((m) => m.competition_id === comp.id); }
export const isComplete = (data, comp) => {
  const ms = compMatches(data, comp);
  if (!ms.length) return false;
  if (!ms.every((m) => m.status === "finished" || m.status === "cancelled")) return false;
  if (comp.format === "groups" && !ms.some((m) => m.stage_kind === "knockout")) return false;
  return true;
};
export const groupsDone = (data, comp) => {
  const gs = compMatches(data, comp).filter((m) => m.stage_kind === "group");
  return gs.length > 0 && gs.every((m) => m.status === "finished" || m.status === "cancelled");
};

// Final standing: champion, runner-up, third.
export function podium(data, comp) {
  const ms = compMatches(data, comp);
  if (comp.format === "league") {
    const t = computeStandings(comp, data.compTeams, data.matches)[0]?.rows ?? [];
    return { champion: t[0]?.team_id ?? null, runnerUp: t[1]?.team_id ?? null, third: t[2]?.team_id ?? null };
  }
  const ko = ms.filter((m) => m.stage_kind === "knockout");
  if (!ko.length) return { champion: null, runnerUp: null, third: null };
  const lastRound = Math.max(...ko.map((m) => m.round_no));
  const fin = tieResult(data.matches, comp, lastRound, 0);
  const champion = fin?.winner ?? null;
  const runnerUp = champion ? (champion === fin.home ? fin.away : fin.home) : null;
  const tp = tieResult(data.matches, comp, lastRound, 1);
  return { champion, runnerUp, third: tp?.winner ?? null };
}

// ---------------------------------------------------------------------
// Awards (worked out from the results when a tournament ends)
// ---------------------------------------------------------------------
export const AWARD_INFO = {
  champion: { label: "Champions", icon: "🏆" }, runner_up: { label: "Runners-up", icon: "🥈" }, third: { label: "Third place", icon: "🥉" },
  golden_boot: { label: "Golden Boot", icon: "👟", hint: "Top scorer" }, golden_glove: { label: "Golden Glove", icon: "🧤", hint: "Best goalkeeper" },
  best_player: { label: "Best Player", icon: "⭐", hint: "Highest average rating" }, playmaker: { label: "Playmaker", icon: "🎯", hint: "Most assists" },
  fair_play: { label: "Fair Play", icon: "🤝", hint: "Fewest cards" }, top_predictor: { label: "Top Predictor", icon: "🔮", hint: "Predictions game winner" },
  fans_favourite: { label: "Fans' Favourite", icon: "📣", hint: "Most fan votes" }, best_xi: { label: "Team of the Tournament", icon: "🧩" },
};

export function compStats(data, comp) {
  const ids = new Set(compMatches(data, comp).map((m) => m.id));
  return playerStats(data.lineups.filter((l) => ids.has(l.match_id)), data.events.filter((e) => ids.has(e.match_id)), compMatches(data, comp));
}

export function fairPlay(data, comp) {
  const ids = new Set(compMatches(data, comp).filter(isPlayed).map((m) => m.id));
  const teams = data.compTeams.filter((ct) => ct.competition_id === comp.id).map((ct) => ct.team_id);
  const rows = teams.map((id) => ({ team_id: id, yellow: 0, red: 0, points: 0, played: compMatches(data, comp).filter((m) => isPlayed(m) && (m.home_team_id === id || m.away_team_id === id)).length }));
  const by = new Map(rows.map((r) => [r.team_id, r]));
  for (const e of data.events) {
    if (!ids.has(e.match_id) || !by.has(e.team_id)) continue;
    const r = by.get(e.team_id);
    if (e.kind === "yellow") { r.yellow++; r.points += 1; }
    if (e.kind === "second_yellow") { r.yellow++; r.red++; r.points += 3; }
    if (e.kind === "red") { r.red++; r.points += 3; }
  }
  return rows.filter((r) => r.played).sort((a, b) => a.points - b.points || b.played - a.played);
}

// The best XI: 1 goalkeeper, 4 defenders, 3 midfielders, 3 forwards by
// average rating (gaps filled by the best players left).
export function bestXI(data, statsMap, minRated = 1) {
  const rated = [...statsMap].map(([id, s]) => ({ p: data.playerById.get(id), s })).filter((r) => r.p && r.s.avg != null && r.s.ratings.length >= minRated)
    .sort((a, b) => b.s.avg - a.s.avg || b.s.goals - a.s.goals);
  const need = { GK: 1, DF: 4, MF: 3, FW: 3 }, picked = [];
  for (const pos of ["GK", "DF", "MF", "FW"]) rated.filter((r) => r.p.position === pos).slice(0, need[pos]).forEach((r) => picked.push({ ...r, slotPos: pos }));
  for (const pos of ["DF", "MF", "FW"]) {
    while (picked.filter((x) => x.slotPos === pos).length < need[pos]) {
      const next = rated.find((r) => r.p.position !== "GK" && !picked.some((x) => x.p.id === r.p.id));
      if (!next) break;
      picked.push({ ...next, slotPos: pos });
    }
  }
  return picked;
}

export function teamOfRound(data, comp, roundKey) {
  const ms = compMatches(data, comp).filter((m) => isPlayed(m) && roundOf(m) === roundKey);
  const ids = new Set(ms.map((m) => m.id));
  return bestXI(data, playerStats(data.lineups.filter((l) => ids.has(l.match_id)), data.events.filter((e) => ids.has(e.match_id)), ms));
}
export const roundOf = (m) => (m.stage_kind === "knockout" ? m.stage || `Round ${m.round_no}` : `Matchday ${m.round_no}`);
export function playedRounds(data, comp) {
  const seen = [];
  compMatches(data, comp).filter(isPlayed).sort((a, b) => (a.round_no - b.round_no) || ((a.kickoff ?? "") < (b.kickoff ?? "") ? -1 : 1))
    .forEach((m) => { const k = roundOf(m); if (!seen.includes(k)) seen.push(k); });
  return seen;
}

// A pitch with an XI (from bestXI) laid out 4-3-3.
export function xiPitchHTML(data, xi) {
  // y runs past 100 on purpose: the XI uses the whole pitch, not one half.
  const slots = { GK: [[50, 8]], DF: [[14, 62], [38, 56], [62, 56], [86, 62]], MF: [[24, 120], [50, 112], [76, 120]], FW: [[20, 176], [50, 184], [80, 176]] };
  const used = { GK: 0, DF: 0, MF: 0, FW: 0 };
  const fake = { id: 0, home_formation: "4-3-3", away_formation: "", motm_player_id: null };
  const lineups = xi.map((r) => { const [x, y] = slots[r.slotPos][used[r.slotPos]++] ?? [50, 50]; return { match_id: 0, player_id: r.p.id, team_id: -1, starter: true, x, y, rating: Math.round(r.s.avg * 10) / 10, captain: false }; });
  const players = xi.map((r) => ({ ...r.p, team_id: -1 }));
  const allStar = { id: -1, short_name: "XI", color: "#681d2d", color2: "#d4ad62" };
  return pitchHTML({ match: fake, home: allStar, away: null, lineups, players, only: "home" }).replace("pitch\"", "pitch xi-pitch\"");
}

export function computeAwards(data, comp, { predictors = [], fanVotes = new Map() } = {}) {
  const out = [];
  const pod = podium(data, comp);
  if (pod.champion) out.push({ award: "champion", team_id: pod.champion });
  if (pod.runnerUp) out.push({ award: "runner_up", team_id: pod.runnerUp });
  if (pod.third) out.push({ award: "third", team_id: pod.third });
  const st = compStats(data, comp);
  const rows = [...st].map(([id, s]) => ({ p: data.playerById.get(id), s })).filter((r) => r.p);
  const top = (list, key, ...ties) => list.filter((r) => r.s[key] > 0).sort((a, b) => b.s[key] - a.s[key] || ties.reduce((acc, f) => acc || f(a, b), 0))[0];
  const boot = top(rows, "goals", (a, b) => a.s.apps - b.s.apps, (a, b) => b.s.assists - a.s.assists);
  if (boot) out.push({ award: "golden_boot", player_id: boot.p.id, team_id: boot.p.team_id, value: `${boot.s.goals} goal${boot.s.goals === 1 ? "" : "s"}` });
  const glove = top(rows.filter((r) => r.p.position === "GK"), "clean", (a, b) => (b.s.avg ?? 0) - (a.s.avg ?? 0));
  if (glove) out.push({ award: "golden_glove", player_id: glove.p.id, team_id: glove.p.team_id, value: `${glove.s.clean} clean sheet${glove.s.clean === 1 ? "" : "s"}` });
  const maxApps = Math.max(0, ...rows.map((r) => r.s.apps));
  const best = rows.filter((r) => r.s.avg != null && r.s.ratings.length >= Math.max(1, Math.ceil(maxApps / 2))).sort((a, b) => b.s.avg - a.s.avg || b.s.motm - a.s.motm)[0];
  if (best) out.push({ award: "best_player", player_id: best.p.id, team_id: best.p.team_id, value: `${best.s.avg.toFixed(2)} average` });
  const pm = top(rows, "assists", (a, b) => b.s.goals - a.s.goals);
  if (pm) out.push({ award: "playmaker", player_id: pm.p.id, team_id: pm.p.team_id, value: `${pm.s.assists} assist${pm.s.assists === 1 ? "" : "s"}` });
  const fp = fairPlay(data, comp)[0];
  if (fp) out.push({ award: "fair_play", team_id: fp.team_id, value: fp.points ? `${fp.yellow} yellow, ${fp.red} red` : "No cards" });
  if (predictors[0]?.points > 0) out.push({ award: "top_predictor", value: `${predictors[0].full_name}${predictors[0].grade ? `, ${predictors[0].grade}` : ""} · ${predictors[0].points} pts`.slice(0, 80) });
  const fav = [...fanVotes].sort((a, b) => b[1] - a[1])[0];
  if (fav && data.playerById.get(fav[0])) out.push({ award: "fans_favourite", player_id: fav[0], team_id: data.playerById.get(fav[0]).team_id, value: `${fav[1]} vote${fav[1] === 1 ? "" : "s"}` });
  const xi = bestXI(data, st);
  if (xi.length >= 7) out.push({ award: "best_xi", value: "4-3-3", extra: { players: xi.map((r) => ({ id: r.p.id, pos: r.slotPos, avg: Math.round(r.s.avg * 100) / 100 })) } });
  return out;
}

// ---------------------------------------------------------------------
// Highlights: underdog wins, streaks, big wins, hat-tricks
// ---------------------------------------------------------------------
export function highlights(data, { comp = null, limit = 6 } = {}) {
  const ms = data.matches.filter((m) => isPlayed(m) && (!comp || m.competition_id === comp.id) && m.home_team_id && m.away_team_id)
    .sort((a, b) => new Date(a.kickoff ?? a.created_at) - new Date(b.kickoff ?? b.created_at));
  const out = [];
  const record = new Map();      // team → { pts, p } before each match
  const streak = new Map();
  const tn = (id) => data.teamById.get(id)?.name ?? "?";
  for (const m of ms) {
    const w = matchWinner(m);
    const loser = w === m.home_team_id ? m.away_team_id : w === m.away_team_id ? m.home_team_id : null;
    const ppg = (id) => { const r = record.get(id); return r && r.p >= 2 ? r.pts / r.p : null; };
    if (w && loser && ppg(w) != null && ppg(loser) != null && ppg(loser) - ppg(w) >= 1) {
      out.push({ kind: "upset", match: m, icon: "😮", title: "Underdog win", text: `${tn(w)} beat ${tn(loser)} ${Math.max(m.home_score, m.away_score)}–${Math.min(m.home_score, m.away_score)}` });
    }
    const margin = Math.abs(m.home_score - m.away_score);
    if (margin >= 4) out.push({ kind: "big", match: m, icon: "💥", title: "Big win", text: `${tn(w)} won by ${margin} goals` });
    for (const id of [m.home_team_id, m.away_team_id]) {
      const r = record.get(id) ?? { pts: 0, p: 0 };
      r.p++; r.pts += w === id ? 3 : w ? 0 : 1; record.set(id, r);
      const s = w === id ? (streak.get(id) ?? 0) + 1 : 0;
      streak.set(id, s);
      if (s === 3 || s === 5) out.push({ kind: "streak", match: m, icon: "🔥", title: "On fire", text: `${tn(id)}: ${s} wins in a row` });
    }
    const goals = new Map();
    data.events.filter((e) => e.match_id === m.id && ["goal", "pen_goal"].includes(e.kind) && e.player_id).forEach((e) => goals.set(e.player_id, (goals.get(e.player_id) ?? 0) + 1));
    for (const [pid, n] of goals) if (n >= 3) out.push({ kind: "hattrick", match: m, icon: "🎩", title: "Hat-trick", text: `${data.playerById.get(pid)?.name ?? "?"} scored ${n}` });
  }
  return out.reverse().slice(0, limit);
}
// Current winning streak of a team (all competitions).
export function winStreak(data, teamId) {
  const ms = data.matches.filter((m) => isPlayed(m) && (m.home_team_id === teamId || m.away_team_id === teamId)).sort((a, b) => new Date(b.kickoff ?? b.created_at) - new Date(a.kickoff ?? a.created_at));
  let n = 0;
  for (const m of ms) { if (matchWinner(m) === teamId) n++; else break; }
  return n;
}
export const highlightsHTML = (items) => (items.length ? `<div class="hl-strip">${items.map((h) => `
  <button type="button" class="hl-card k-${h.kind}" data-match="${h.match.id}"><span class="hl-ico">${h.icon}</span><span><b>${esc(h.title)}</b><small>${esc(h.text)}</small></span></button>`).join("")}</div>` : "");

// ---------------------------------------------------------------------
// Awards display
// ---------------------------------------------------------------------
export function awardsHTML(data, awards) {
  if (!awards.length) return "";
  const get = (k) => awards.find((a) => a.award === k);
  const champ = get("champion");
  const cards = ["golden_boot", "golden_glove", "best_player", "playmaker", "fans_favourite", "fair_play", "top_predictor"].map(get).filter(Boolean);
  const xi = get("best_xi");
  const who = (a) => {
    const p = a.player_id ? data.playerById.get(a.player_id) : null, t = a.team_id ? data.teamById.get(a.team_id) : null;
    return { name: p ? p.name : t ? t.name : a.value, sub: p ? `${t?.name ?? ""}${a.value ? ` · ${a.value}` : ""}` : t ? a.value : "" , team: t };
  };
  const podium = ["champion", "runner_up", "third"].map(get).filter(Boolean);
  return `<section class="awards">
    ${champ ? `<div class="aw-champ" style="--c1:${esc(data.teamById.get(champ.team_id)?.color ?? "#e8a800")}">
      <span class="aw-trophy" aria-hidden="true">🏆</span>${crest(data.teamById.get(champ.team_id), 64)}<div><small>Champions</small><b>${esc(data.teamById.get(champ.team_id)?.name ?? "")}</b></div></div>` : ""}
    ${podium.length > 1 ? `<div class="aw-podium">${podium.slice(1).map((a) => `<span>${AWARD_INFO[a.award].icon} ${AWARD_INFO[a.award].label}: <b>${esc(data.teamById.get(a.team_id)?.name ?? "")}</b></span>`).join("")}</div>` : ""}
    ${cards.length ? `<div class="aw-grid">${cards.map((a) => { const w = who(a); return `
      <div class="aw-card"><span class="aw-ico" aria-hidden="true">${AWARD_INFO[a.award].icon}</span><div><small>${AWARD_INFO[a.award].label}</small><b>${esc(w.name)}</b><span>${esc(w.sub)}</span></div>${w.team ? crest(w.team, 30) : ""}</div>`; }).join("")}</div>` : ""}
    ${xi?.extra?.players?.length ? `<h4 class="aw-xi-h">${AWARD_INFO.best_xi.icon} Team of the Tournament</h4>${xiPitchHTML(data, xi.extra.players.map((x) => ({ p: data.playerById.get(x.id), s: { avg: x.avg }, slotPos: x.pos })).filter((x) => x.p))}` : ""}
  </section>`;
}

// ---------------------------------------------------------------------
// The draw reveal: teams come out one by one into their groups or places
// ---------------------------------------------------------------------
export function drawRevealHTML(data, comp, draw, revealed) {
  const shown = draw.slice(0, revealed);
  if (comp.format === "groups") {
    const letters = [...new Set(draw.map((d) => d.label))].sort();
    return `<div class="dr-groups">${letters.map((g) => `<div class="dr-group"><h4>Group ${esc(g)}</h4><ul>${shown.filter((d) => d.label === g).map((d) => {
      const t = data.teamById.get(d.team_id); return `<li class="dr-in">${crest(t, 26)}<span>${esc(t?.name ?? "")}</span></li>`; }).join("")}</ul></div>`).join("")}</div>`;
  }
  if (comp.format === "knockout") {
    // pairings in bracket order
    let size = 1; while (size < draw.length) size *= 2;
    const order = [0]; while (order.length < size) { const m = order.length * 2; order.splice(0, order.length, ...order.flatMap((s) => [s, m - 1 - s])); }
    const pairs = [];
    for (let s = 0; s < size / 2; s++) pairs.push([order[s * 2], order[s * 2 + 1]]);
    const cell = (i) => { const d = draw[i]; if (!d) return `<span class="dr-bye">Bye</span>`; const t = data.teamById.get(d.team_id);
      return d.order <= revealed ? `<span class="dr-in">${crest(t, 24)}<span>${esc(t?.name ?? "")}</span></span>` : `<span class="dr-wait">?</span>`; };
    return `<div class="dr-pairs">${pairs.map(([a, b], i) => `<div class="dr-pair"><small>Match ${i + 1}</small>${cell(a)}<i>v</i>${cell(b)}</div>`).join("")}</div>`;
  }
  return `<ol class="dr-league">${shown.map((d) => { const t = data.teamById.get(d.team_id); return `<li class="dr-in">${crest(t, 26)}<span>${esc(t?.name ?? "")}</span></li>`; }).join("")}</ol>`;
}

export function playDraw(container, data, comp, draw, { speed = 900, onDone } = {}) {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let n = reduce ? draw.length : 0, timer = 0;
  const render = () => {
    container.innerHTML = `<div class="dr-ball-row">${n < draw.length ? `<span class="dr-ball" key="${n}">${crest(data.teamById.get(draw[n]?.team_id), 56)}</span><span class="muted small">Drawing ${n + 1} of ${draw.length}…</span>` : `<span class="dr-done">${icon("check", 18)} The draw is complete</span>`}</div>
      ${drawRevealHTML(data, comp, draw, n)}`;
  };
  const step = () => { n++; render(); if (n < draw.length) timer = setTimeout(step, speed); else onDone?.(); };
  render();
  if (!reduce) timer = setTimeout(step, 500); else onDone?.();
  return { skip: () => { clearTimeout(timer); n = draw.length; render(); onDone?.(); }, stop: () => clearTimeout(timer) };
}

// ---------------------------------------------------------------------
// Poster (1080 × 1350, for Telegram)
// ---------------------------------------------------------------------
export async function makePoster(data, comp, awards = []) {
  await document.fonts?.ready;
  const W = 1080, H = 1350, c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  const champ = awards.find((a) => a.award === "champion");
  const accent = "#d4ad62";
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#681d2d"); bg.addColorStop(.55, "#4a1420"); bg.addColorStop(1, "#2a0c13");
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  // pitch lines watermark
  g.strokeStyle = "rgba(255,255,255,.06)"; g.lineWidth = 6;
  g.beginPath(); g.arc(W / 2, H / 2, 260, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.stroke();
  g.fillStyle = accent; g.fillRect(0, 0, W, 14);
  // tibeb band: ivory diamonds and gold dots under the gold bar
  for (let x = 0; x < W; x += 32) {
    g.fillStyle = "rgba(247,243,235,.55)"; g.beginPath(); g.moveTo(x, 26); g.lineTo(x + 6, 20); g.lineTo(x + 12, 26); g.lineTo(x + 6, 32); g.fill();
    g.fillStyle = accent; g.beginPath(); g.arc(x + 22, 26, 2.2, 0, Math.PI * 2); g.fill();
  }
  const font = (w, s, fam = "Fraunces") => `${w} ${s}px "${fam}", "Figtree", system-ui, sans-serif`;
  // the school crest: crimson shield, gold ring, gold K
  const shield = (x, y, k) => {
    g.beginPath(); g.moveTo(x + 24 * k, y + 1.5 * k); g.lineTo(x + 45 * k, y + 7.5 * k); g.lineTo(x + 45 * k, y + 25.5 * k);
    g.bezierCurveTo(x + 45 * k, y + 39.7 * k, x + 36.4 * k, y + 48.9 * k, x + 24 * k, y + 54.5 * k);
    g.bezierCurveTo(x + 11.6 * k, y + 48.9 * k, x + 3 * k, y + 39.7 * k, x + 3 * k, y + 25.5 * k);
    g.lineTo(x + 3 * k, y + 7.5 * k); g.closePath();
  };
  shield(70, 54, 1.25); g.fillStyle = "#a6192e"; g.fill();
  g.save(); g.translate(70 + 24 * 1.25, 54 + 28 * 1.25); g.scale(.86, .86); g.translate(-(70 + 24 * 1.25), -(54 + 28 * 1.25));
  shield(70, 54, 1.25); g.restore(); g.strokeStyle = accent; g.lineWidth = 2; g.stroke();
  g.fillStyle = accent; g.textAlign = "center"; g.font = font(700, 34); g.fillText("K", 70 + 24 * 1.25, 54 + 38 * 1.25);
  const fit = (text, max, w, s, fam) => { let size = s; do { g.font = font(w, size, fam); size -= 2; } while (g.measureText(text).width > max && size > 18); return text; };
  g.fillStyle = "#ffffff"; g.textAlign = "left"; g.textBaseline = "alphabetic";
  g.font = font(700, 30, "Figtree"); g.fillStyle = "rgba(255,255,255,.75)";
  g.fillText(`KALLAMINO SPORT CLUB${comp.season ? ` · ${comp.season}` : ""}`.toUpperCase(), 150, 104);
  g.fillStyle = "#ffffff"; fit(comp.name, W - 140, 800, 92); g.fillText(comp.name, 70, 196);
  const crestAt = (t, x, y, r) => {
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = t?.color ?? "#555"; g.fill();
    g.lineWidth = Math.max(2, r * .1); g.strokeStyle = "rgba(255,255,255,.8)"; g.stroke();
    g.fillStyle = t?.color2 ?? "#fff"; g.textAlign = "center"; g.textBaseline = "middle"; g.font = font(800, Math.round(r * .62)); g.fillText(t?.short_name ?? "?", x, y + 2);
    g.textAlign = "left"; g.textBaseline = "alphabetic";
  };
  let y = 250;
  if (champ) {
    const t = data.teamById.get(champ.team_id);
    g.fillStyle = "rgba(212,173,98,.16)"; roundRect(g, 60, y, W - 120, 190, 28); g.fill();
    crestAt(t, 160, y + 95, 62);
    g.fillStyle = "#d4ad62"; g.font = font(800, 34, "Figtree"); g.fillText("🏆 CHAMPIONS", 250, y + 75);
    g.fillStyle = "#fff"; fit(t?.name ?? "", W - 330, 800, 64); g.fillText(t?.name ?? "", 250, y + 140);
    y += 230;
  }
  // Bottom block: the awards when finished, otherwise the top scorers so far.
  const awardList = ["golden_boot", "golden_glove", "best_player"].map((k) => awards.find((a) => a.award === k)).filter(Boolean);
  let scorers = [];
  if (!awardList.length && data.lineups) {
    const st = compStats(data, comp);
    scorers = [...st].map(([id, x]) => ({ p: data.playerById.get(id), x })).filter((r) => r.p && r.x.goals > 0).sort((a, b) => b.x.goals - a.x.goals).slice(0, 3);
  }
  const bottomBlock = awardList.length || scorers.length ? 210 : 0;
  const bottom = H - 120 - bottomBlock;
  const name = (t, label, max) => { const n = t ? t.short_name : (label || "TBD"); return n.length > max ? n.slice(0, max - 1) + "…" : n; };

  if (comp.format !== "league") {
    const ko = compMatches(data, comp).filter((m) => m.stage_kind === "knockout" && m.leg === 1 && m.slot != null && m.stage !== "Third place");
    const rounds = [...new Set(ko.map((m) => m.round_no))].sort((a, b) => a - b);
    if (rounds.length) {
      const koTop = comp.format === "groups" ? y + Math.min(260, (bottom - y) * 0.45) : y;
      const colW = (W - 140) / rounds.length, gapX = 22;
      rounds.forEach((r, ci) => {
        const ties = ko.filter((m) => m.round_no === r).sort((a, b) => a.slot - b.slot);
        const x = 70 + ci * colW, bw = colW - gapX;
        g.fillStyle = "rgba(255,255,255,.6)"; g.font = font(700, 24, "Figtree"); g.fillText((ties[0]?.stage ?? `Round ${r}`).toUpperCase(), x, koTop + 10);
        const area = bottom - koTop - 40, slotH = area / Math.max(1, ties.length);
        const bh = Math.min(140, slotH - 18), fs = Math.round(Math.max(22, Math.min(34, bh / 3.6))), cr = Math.round(fs * .62);
        ties.forEach((m, i) => {
          const res = tieResult(data.matches, comp, r, m.slot);
          const cy = koTop + 40 + slotH * i + (slotH - bh) / 2;
          g.fillStyle = "rgba(255,255,255,.09)"; roundRect(g, x, cy, bw, bh, 16); g.fill();
          const show = res && (res.done || res.legs.some((l) => l.status === "live" || l.status === "finished"));
          const last = res?.legs.at(-1);
          const pens = !res?.twoLegs ? [m.home_pens, m.away_pens] : [last?.away_pens, last?.home_pens];
          [[res?.home, res?.aggH, m.home_label, pens[0]], [res?.away, res?.aggA, m.away_label, pens[1]]].forEach(([tid, sc, label, pen], k) => {
            const t = data.teamById.get(tid), ty = cy + bh * (k === 0 ? .32 : .72), won = res?.winner && res.winner === tid;
            if (t) crestAt(t, x + 18 + cr, ty, cr);
            g.fillStyle = won ? "#ffffff" : res?.winner ? "rgba(255,255,255,.5)" : "rgba(255,255,255,.9)";
            g.font = font(won ? 800 : 600, fs, "Figtree"); g.textBaseline = "middle";
            g.fillText(name(t, label, bw > 300 ? 14 : 8), x + 30 + cr * 2, ty + 1);
            if (show) { g.textAlign = "right"; g.fillText(`${sc ?? ""}${pen != null && res.done ? ` (${pen})` : ""}`, x + bw - 16, ty + 1); g.textAlign = "left"; }
            g.textBaseline = "alphabetic";
          });
        });
      });
      if (comp.format === "groups") { /* tables drawn above the bracket */ }
    }
  }
  if (comp.format !== "knockout") {
    const tables = computeStandings(comp, data.compTeams, data.matches).filter((t) => t.rows.length);
    const tBottom = comp.format === "groups" && compMatches(data, comp).some((m) => m.stage_kind === "knockout") ? y + Math.min(260, (bottom - y) * 0.45) - 20 : bottom;
    const cols = tables.length > 1 ? 2 : 1, colW = (W - 140 - (cols - 1) * 30) / cols;
    const perCol = Math.ceil(tables.length / cols);
    tables.slice(0, 8).forEach((tb, ti) => {
      const col = ti % cols, rowIdx = Math.floor(ti / cols);
      const blockH = (tBottom - y) / perCol;
      const x = 70 + col * (colW + 30), ty0 = y + rowIdx * blockH + 28;
      const rowH = Math.max(38, Math.min(120, (blockH - 50) / tb.rows.length)), fs = Math.round(Math.max(20, Math.min(40, rowH * .4))), cr = Math.round(rowH * .3);
      g.fillStyle = "rgba(255,255,255,.6)"; g.font = font(700, 24, "Figtree"); g.fillText(tb.group ? `GROUP ${tb.group}` : "TABLE", x, ty0);
      const cP = x + colW - (cols > 1 ? 120 : 190), cGD = x + colW - (cols > 1 ? 66 : 100);
      g.textAlign = "right"; g.fillText("P", cP, ty0); g.fillText("GD", cGD, ty0); g.fillText("PTS", x + colW - 12, ty0); g.textAlign = "left";
      tb.rows.forEach((r, i) => {
        const t = data.teamById.get(r.team_id), ry = ty0 + 14 + i * rowH, mid = ry + (rowH - 6) / 2;
        g.fillStyle = i === 0 ? "rgba(212,173,98,.18)" : i % 2 ? "rgba(255,255,255,.04)" : "rgba(255,255,255,.09)"; roundRect(g, x, ry, colW, rowH - 6, 12); g.fill();
        g.textBaseline = "middle";
        g.fillStyle = "#fff"; g.font = font(800, fs, "Figtree"); g.fillText(String(r.pos), x + 16, mid);
        crestAt(t, x + 34 + fs * .6 + cr, mid, cr);
        g.textBaseline = "middle"; g.fillStyle = "#fff"; g.font = font(650, fs, "Figtree");
        const nm = (cols > 1 ? t?.short_name : t?.name) ?? "", maxC = cols > 1 ? 8 : 18;
        g.fillText(nm.length > maxC ? nm.slice(0, maxC - 1) + "…" : nm, x + 48 + fs * .6 + cr * 2, mid);
        g.textAlign = "right"; g.fillText(String(r.p), cP, mid); g.fillText(`${r.gd > 0 ? "+" : ""}${r.gd}`, cGD, mid);
        g.font = font(800, fs, "Figtree"); g.fillText(String(r.pts), x + colW - 14, mid); g.textAlign = "left"; g.textBaseline = "alphabetic";
      });
    });
  }
  const cardsRow = (items, top) => {
    const w = (W - 140 - (items.length - 1) * 20) / items.length;
    items.forEach((it, i) => {
      const x = 70 + i * (w + 20);
      g.fillStyle = "rgba(255,255,255,.09)"; roundRect(g, x, top, w, 160, 20); g.fill();
      g.font = font(400, 42); g.fillStyle = "#fff"; g.fillText(it.icon, x + 20, top + 58);
      g.fillStyle = "#d4ad62"; g.font = font(800, 22, "Figtree"); g.fillText(it.label.toUpperCase(), x + 78, top + 48);
      g.fillStyle = "#fff"; g.font = font(700, 27, "Figtree"); const nm = it.name ?? ""; g.fillText(nm.length > 17 ? nm.slice(0, 16) + "…" : nm, x + 20, top + 104);
      g.fillStyle = "rgba(255,255,255,.72)"; g.font = font(500, 21, "Figtree"); g.fillText(it.sub || "", x + 20, top + 136);
    });
  };
  if (awardList.length) cardsRow(awardList.map((a) => ({ icon: AWARD_INFO[a.award].icon, label: AWARD_INFO[a.award].label, name: data.playerById.get(a.player_id)?.name, sub: a.value })), H - 120 - 180);
  else if (scorers.length) {
    g.fillStyle = "rgba(255,255,255,.6)"; g.font = font(700, 24, "Figtree"); g.fillText("TOP SCORERS", 70, H - 120 - 196);
    cardsRow(scorers.map((r, i) => ({ icon: ["🥇", "🥈", "🥉"][i], label: `${r.x.goals} goal${r.x.goals === 1 ? "" : "s"}`, name: r.p.name, sub: data.teamById.get(r.p.team_id)?.name ?? "" })), H - 120 - 180);
  }
  g.fillStyle = "rgba(255,255,255,.55)"; g.font = font(600, 22, "Figtree"); g.fillText("Kallamino Special High School · KCMS", 70, H - 50);
  g.textAlign = "right"; g.fillText(new Date().toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }), W - 70, H - 50); g.textAlign = "left";
  return new Promise((res) => c.toBlob(res, "image/png"));
}
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
