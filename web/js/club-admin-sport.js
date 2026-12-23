// Sport Club admin tools.
//   Football (login runs "football"): teams and squads, competitions with
//   automatic fixtures or a knockout bracket, and a match editor with full
//   control: details and score, line-ups dragged on the pitch, events,
//   ratings and man of the match.
//   Field & equipment (login runs "facilities"): approve requests, keep
//   the equipment list.
import { sb, $, $$, esc, icon, toast, busy, showError, emptyHTML, openDialog, canRun } from "./core.js";
import {
  loadFootball, crest, teamName, matchStatusChip, hasScore, POSITIONS, PLAYER_STATUS, MATCH_STATUS, GENDERS, FORMATS, EVENT_KINDS,
  FORMATION_PRESETS, parseFormation, pitchHTML, toScreen, fromScreen, computeStandings, ratingBadge, dayLabel, timeLabel, REQ_STATUS, addisMoment,
} from "./sport.js";
import {
  bracketRows, leagueRows, seedsFromGroups, drawGroups, drawKnockout, drawLeague, playDraw, computeAwards, isComplete, groupsDone, podium, compMatches, GROUP_LETTERS,
} from "./tournament.js";

let club, profile, data;
const runs = (k) => canRun(profile, club, k);
const ADDIS = "Africa/Addis_Ababa";
const isoDate = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: ADDIS, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const isoTime = (d) => new Intl.DateTimeFormat("en-GB", { timeZone: ADDIS, hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
const opt = (v, label, sel) => `<option value="${esc(String(v))}" ${String(v) === String(sel ?? "") ? "selected" : ""}>${label}</option>`;
const fail = (form, err, fallback = "Could not save. Please try again.") => {
  const m = err?.message ?? "";
  form.showError(/not in this|must play|already|unique|Not enough|cannot play|team/i.test(m) && !/permission|policy/i.test(m)
    ? m.replace(/^.*?ERROR:\s*/, "").replace(/duplicate key.*number.*/i, "That shirt number is already taken in this team.")
    : /duplicate key/.test(m) ? "That shirt number is already taken in this team." : fallback);
};

export async function initSportAdmin(theClub, theProfile, mount) {
  club = theClub; profile = theProfile;
  const panels = [];
  if (runs("football")) panels.push(`<section class="panel" id="football-admin"><p class="loading">Loading…</p></section>`);
  if (runs("facilities")) panels.push(`<section class="panel" id="facilities-admin"><p class="loading">Loading…</p></section>`);
  if (!panels.length) return;
  mount.innerHTML = panels.join("");
  await Promise.all([runs("football") ? loadFootballAdmin() : null, runs("facilities") ? loadFacilities() : null]);
  const target = location.hash && $(location.hash);
  if (target && mount.contains(target)) target.scrollIntoView();
}

// =====================================================================
// Football
// =====================================================================
let fbTab = "matches", matchFilter = "all";
async function loadFootballAdmin() {
  try { data = await loadFootball(club.id); } catch (err) { return showError(err, "Could not load football."); }
  drawFootball();
}

function drawFootball() {
  const el = $("#football-admin");
  el.innerHTML = `
    <div class="panel-head"><h2>Football</h2>
      <div class="tabs-pill" role="tablist">
        ${[["matches", "Matches"], ["comps", "Competitions"], ["teams", "Teams"]].map(([k, l]) => `<button type="button" data-fbtab="${k}" class="${fbTab === k ? "active" : ""}">${l}</button>`).join("")}
      </div></div>
    <div id="fb-body"></div>`;
  ({ matches: drawMatchesAdmin, comps: drawCompsAdmin, teams: drawTeamsAdmin })[fbTab]();
  el.onclick = (e) => {
    const t = e.target.closest("[data-fbtab]");
    if (t) { fbTab = t.dataset.fbtab; drawFootball(); }
  };
}

// ---------------------------------------------------------------------
// Teams and players
// ---------------------------------------------------------------------
function drawTeamsAdmin() {
  const box = $("#fb-body");
  box.innerHTML = `
    <div class="fb-bar"><p class="muted small" style="margin:0">Add every team that plays, with its kit colours, then its players.</p>
      <button class="btn small primary" data-new-team>${icon("plus", 15)} New team</button></div>
    <div class="list">${data.teams.length ? data.teams.map((t) => {
      const n = data.players.filter((p) => p.team_id === t.id).length;
      return `<div class="row-item">${crest(t, 36)}
        <div class="who-col"><strong>${esc(t.name)}</strong><span>${GENDERS[t.gender]} · ${n} player${n === 1 ? "" : "s"}</span></div>
        <div class="actions">
          <button class="btn small" data-squad="${t.id}">${icon("shirt", 15)} Squad</button>
          <button class="icon-btn" data-edit-team="${t.id}" title="Edit" aria-label="Edit ${esc(t.name)}">${icon("edit", 17)}</button>
          <button class="icon-btn danger" data-del-team="${t.id}" title="Delete" aria-label="Delete ${esc(t.name)}">${icon("trash", 17)}</button>
        </div></div>`;
    }).join("") : emptyHTML("No teams yet. Start with the teams of your first competition.")}</div>`;
  box.onclick = async (e) => {
    if (e.target.closest("[data-new-team]")) return teamDialog();
    const ed = e.target.closest("[data-edit-team]");
    if (ed) return teamDialog(data.teamById.get(Number(ed.dataset.editTeam)));
    const sq = e.target.closest("[data-squad]");
    if (sq) return squadDialog(Number(sq.dataset.squad));
    const del = e.target.closest("[data-del-team]");
    if (del) {
      const t = data.teamById.get(Number(del.dataset.delTeam));
      if (!confirm(`Delete ${t.name}, its players and their line-ups? Matches stay, with the team left empty.`)) return;
      const { error } = await sb.from("sport_teams").delete().eq("id", t.id);
      if (error) return showError(error);
      toast("Team deleted"); loadFootballAdmin();
    }
  };
}

const KIT = ["#d6342c", "#2f5bea", "#1f8a70", "#f0a020", "#6a3fd6", "#16143a", "#ffffff", "#e0457b", "#2aa5d8", "#7a4a2a"];
function teamDialog(t = null) {
  const v = t ?? { name: "", short_name: "", gender: "boys", color: KIT[data.teams.length % KIT.length], color2: "#ffffff", note: "" };
  const form = openDialog({
    title: t ? "Edit team" : "New team",
    body: `
      <div class="row two"><div class="field"><label for="tm-name">Team name</label><input id="tm-name" name="name" maxlength="60" value="${esc(v.name)}" placeholder="10A Boys" required></div>
        <div class="field"><label for="tm-short">Short name (up to 5)</label><input id="tm-short" name="short_name" maxlength="5" value="${esc(v.short_name)}" placeholder="10A" required></div></div>
      <div class="field" style="margin-top:.9rem"><label>Plays in</label><div class="tabs-pill" role="radiogroup">${Object.entries(GENDERS).map(([k, l]) => `<label class="pill-radio"><input type="radio" name="gender" value="${k}" ${v.gender === k ? "checked" : ""}><span>${l}</span></label>`).join("")}</div></div>
      <div class="row two" style="margin-top:.9rem">
        <div class="field"><label for="tm-c1">Shirt colour</label><input id="tm-c1" name="color" type="color" value="${esc(v.color)}"></div>
        <div class="field"><label for="tm-c2">Number colour</label><input id="tm-c2" name="color2" type="color" value="${esc(v.color2)}"></div></div>
      <div class="kit-preview">${crest(v, 56)}<span class="pl-shirt" style="--c1:${esc(v.color)};--c2:${esc(v.color2)}">9</span></div>
      <div class="field" style="margin-top:.9rem"><label for="tm-note">Note (optional)</label><input id="tm-note" name="note" maxlength="200" value="${esc(v.note)}" placeholder="Coach: Mr. Hagos"></div>`,
  });
  const preview = () => {
    const tmp = { short_name: form.short_name.value || "?", color: form.color.value, color2: form.color2.value };
    $(".kit-preview", form).innerHTML = `${crest(tmp, 56)}<span class="pl-shirt" style="--c1:${tmp.color};--c2:${tmp.color2}">9</span>`;
  };
  form.addEventListener("input", preview);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const values = { name: form.name.value.trim(), short_name: form.short_name.value.trim().toUpperCase(), gender: form.gender.value, color: form.color.value, color2: form.color2.value, note: form.note.value.trim() };
    if (values.name.length < 2) return form.showError("Give the team a name.");
    if (!values.short_name) return form.showError("Add a short name, like 10A.");
    await busy(e.submitter, async () => {
      const { error } = t ? await sb.from("sport_teams").update(values).eq("id", t.id) : await sb.from("sport_teams").insert({ ...values, club_id: club.id });
      if (error) return fail(form, error);
      form.close(); toast(t ? "Saved" : "Team added"); loadFootballAdmin();
    });
  });
}

function squadDialog(teamId) {
  const t = data.teamById.get(teamId);
  const form = openDialog({ title: `Squad: ${t.name}`, submitLabel: "Done", body: `<div id="sq-body"></div>` });
  form.querySelector(".btn.ghost")?.remove();
  form.closest("dialog").classList.add("wide");
  const draw = () => {
    const squad = data.players.filter((p) => p.team_id === teamId).sort((a, b) => (a.number ?? 99) - (b.number ?? 99));
    $("#sq-body", form).innerHTML = `
      <div class="fb-bar" style="margin-top:0"><span class="muted small">${squad.length} player${squad.length === 1 ? "" : "s"}</span>
        <div class="tools"><button type="button" class="btn small" data-bulk>Add several</button><button type="button" class="btn small primary" data-new-player>${icon("plus", 15)} Add player</button></div></div>
      <div class="list">${squad.length ? squad.map((p) => `
        <div class="row-item">
          <span class="bench-no" style="--c1:${esc(t.color)};--c2:${esc(t.color2)}">${p.number ?? ""}</span>
          <div class="who-col"><strong>${esc(p.name)}${p.role !== "player" ? ` <span class="role-chip">${p.role === "captain" ? "C" : "VC"}</span>` : ""}</strong>
            <span>${POSITIONS.find((x) => x.key === p.position)?.label}${p.detail ? ` (${esc(p.detail)})` : ""}${p.grade ? ` · ${esc(p.grade)}` : ""}${p.status !== "available" ? ` · <span class="st-chip ${PLAYER_STATUS[p.status].cls}">${PLAYER_STATUS[p.status].label}</span>` : ""}</span></div>
          <div class="actions">
            <button type="button" class="icon-btn" data-edit-player="${p.id}" title="Edit" aria-label="Edit ${esc(p.name)}">${icon("edit", 17)}</button>
            <button type="button" class="icon-btn danger" data-del-player="${p.id}" title="Delete" aria-label="Delete ${esc(p.name)}">${icon("trash", 17)}</button>
          </div></div>`).join("") : emptyHTML("No players yet.")}</div>`;
  };
  draw();
  const reload = async () => { await loadFootballAdmin(); draw(); };
  form.addEventListener("click", async (e) => {
    if (e.target.closest("[data-new-player]")) return playerDialog(teamId, null, reload);
    if (e.target.closest("[data-bulk]")) return bulkPlayersDialog(teamId, reload);
    const ed = e.target.closest("[data-edit-player]");
    if (ed) return playerDialog(teamId, data.playerById.get(Number(ed.dataset.editPlayer)), reload);
    const del = e.target.closest("[data-del-player]");
    if (del) {
      const p = data.playerById.get(Number(del.dataset.delPlayer));
      if (!confirm(`Delete ${p.name}? Their line-ups and ratings go too. Goals stay in the match, without a name.`)) return;
      const { error } = await sb.from("sport_players").delete().eq("id", p.id);
      if (error) return showError(error);
      reload();
    }
  });
  form.addEventListener("submit", (e) => { e.preventDefault(); form.close(); });
}

function playerDialog(teamId, p, after) {
  const v = p ?? { name: "", number: "", position: "MF", detail: "", role: "player", status: "available", status_note: "", grade: "", team_id: teamId };
  const form = openDialog({
    title: p ? "Edit player" : "Add player",
    body: `
      <div class="row two"><div class="field"><label for="py-name">Name</label><input id="py-name" name="name" maxlength="60" value="${esc(v.name)}" placeholder="Dawit Hagos" required></div>
        <div class="field"><label for="py-no">Shirt number</label><input id="py-no" name="number" type="number" min="0" max="99" value="${v.number ?? ""}"></div></div>
      <div class="field" style="margin-top:.9rem"><label>Position</label><div class="tabs-pill" role="radiogroup">${POSITIONS.map((x) => `<label class="pill-radio"><input type="radio" name="position" value="${x.key}" ${v.position === x.key ? "checked" : ""}><span>${x.label}</span></label>`).join("")}</div></div>
      <div class="row two" style="margin-top:.9rem">
        <div class="field"><label for="py-detail">Exact position (optional)</label><input id="py-detail" name="detail" maxlength="4" value="${esc(v.detail)}" placeholder="CB, LW, CAM…" list="pos-list">
          <datalist id="pos-list">${["GK", "RB", "CB", "LB", "RWB", "LWB", "CDM", "CM", "CAM", "RM", "LM", "RW", "LW", "CF", "ST"].map((x) => `<option value="${x}">`).join("")}</datalist></div>
        <div class="field"><label for="py-role">Role</label><select id="py-role" name="role">${opt("player", "Player", v.role)}${opt("captain", "Captain", v.role)}${opt("vice", "Vice-captain", v.role)}</select></div></div>
      <div class="row two" style="margin-top:.9rem">
        <div class="field"><label for="py-status">Status</label><select id="py-status" name="status">${Object.entries(PLAYER_STATUS).map(([k, x]) => opt(k, x.label, v.status)).join("")}</select></div>
        <div class="field"><label for="py-grade">Grade (optional)</label><input id="py-grade" name="grade" maxlength="10" value="${esc(v.grade)}" placeholder="10A"></div></div>
      <div class="field" style="margin-top:.9rem"><label for="py-snote">Status note (optional)</label><input id="py-snote" name="status_note" maxlength="120" value="${esc(v.status_note)}" placeholder="Ankle injury, back next week"></div>
      ${p ? `<div class="field" style="margin-top:.9rem"><label for="py-team">Team</label><select id="py-team" name="team_id">${data.teams.map((t) => opt(t.id, esc(t.name), v.team_id)).join("")}</select></div>` : ""}`,
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const values = { name: form.name.value.trim(), number: form.number.value === "" ? null : Number(form.number.value), position: form.position.value, detail: form.detail.value.trim(),
      role: form.role.value, status: form.status.value, status_note: form.status_note.value.trim(), grade: form.grade.value.trim() };
    if (p) values.team_id = Number(form.team_id.value);
    if (values.name.length < 2) return form.showError("Write the player's name.");
    await busy(e.submitter, async () => {
      const { error } = p ? await sb.from("sport_players").update(values).eq("id", p.id) : await sb.from("sport_players").insert({ ...values, team_id: teamId, club_id: club.id });
      if (error) return fail(form, error);
      form.close(); toast(p ? "Saved" : "Player added"); after();
    });
  });
}

function bulkPlayersDialog(teamId, after) {
  const form = openDialog({
    title: "Add several players", submitLabel: "Add players",
    body: `<p class="muted small" style="margin-top:0">One player per line: <b>number, name, position</b>. Position is GK, DF, MF or FW (optional).</p>
      <div class="field"><label for="bk" class="sr-only">Players</label><textarea id="bk" name="lines" style="min-height:200px;font-family:ui-monospace,monospace" placeholder="1, Yonas Haile, GK&#10;4, Dawit Hagos, DF&#10;10, Abel Tesfay, MF&#10;9, Kidus Berhe, FW"></textarea></div>`,
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const rows = [];
    for (const [i, line] of form.lines.value.split("\n").map((l) => l.trim()).filter(Boolean).entries()) {
      const parts = line.split(/[,\t;]/).map((x) => x.trim());
      let number = null, name, pos = "MF";
      if (/^\d{1,2}$/.test(parts[0])) { number = Number(parts.shift()); }
      name = parts.shift() ?? "";
      if (parts[0] && /^(GK|DF|MF|FW)$/i.test(parts[0])) pos = parts[0].toUpperCase();
      if (name.length < 2) return form.showError(`Line ${i + 1}: write a name.`);
      rows.push({ club_id: club.id, team_id: teamId, number, name, position: pos });
    }
    if (!rows.length) return form.showError("Write at least one player.");
    await busy(e.submitter, async () => {
      const { error } = await sb.from("sport_players").insert(rows);
      if (error) return fail(form, error);
      form.close(); toast(`${rows.length} players added`); after();
    });
  });
}

// ---------------------------------------------------------------------
// Competitions, fixtures and brackets
// ---------------------------------------------------------------------
function drawCompsAdmin() {
  const box = $("#fb-body");
  box.innerHTML = `
    <div class="wiz-cta">
      <div><b>New tournament</b><span>Choose girls or boys, the format and how many teams. The system makes a random draw and every match. Results are ranked, the knockout stage is made and awards are given automatically.</span></div>
      <button class="btn primary" data-wizard>🏆 New tournament</button></div>
    <div class="fb-bar"><p class="muted small" style="margin:0">Or set everything up yourself:</p>
      <button class="btn small" data-new-comp>${icon("plus", 15)} Custom competition</button></div>
    <div class="list">${data.comps.length ? data.comps.map((c) => {
      const nT = data.compTeams.filter((x) => x.competition_id === c.id).length, nM = data.matches.filter((m) => m.competition_id === c.id).length;
      return `<div class="row-item"><span class="avatar admin">${icon("trophy", 16)}</span>
        <div class="who-col"><strong>${esc(c.name)}${c.season ? ` <small class="muted">${esc(c.season)}</small>` : ""}</strong>
          <span>${GENDERS[c.gender]} · ${FORMATS[c.format]} · ${nT} teams · ${nM} matches · ${{ upcoming: "Starting soon", running: "In progress", finished: "Finished" }[c.status]}</span></div>
        <div class="actions">
          <button class="btn small" data-fixtures="${c.id}">${c.format === "league" ? "Make fixtures" : c.format === "knockout" ? "Make bracket" : "Make fixtures"}</button>
          ${c.format === "groups" ? `<button class="btn small" data-ko-from-groups="${c.id}">Knockout from groups</button>` : ""}
          ${c.status === "finished" ? `<button class="btn small" data-awards="${c.id}">🏅 Give awards again</button>` : ""}
          <button class="icon-btn" data-edit-comp="${c.id}" title="Edit" aria-label="Edit ${esc(c.name)}">${icon("edit", 17)}</button>
          <button class="icon-btn danger" data-del-comp="${c.id}" title="Delete" aria-label="Delete ${esc(c.name)}">${icon("trash", 17)}</button>
        </div></div>`;
    }).join("") : emptyHTML("No competitions yet. Add teams first, then create a competition.")}</div>`;
  box.onclick = async (e) => {
    if (e.target.closest("[data-new-comp]")) return compDialog();
    if (e.target.closest("[data-wizard]")) return tournamentWizard();
    const aw = e.target.closest("[data-awards]");
    if (aw) return busy(aw, () => finishTournament(Number(aw.dataset.awards), { manual: true }));
    const ed = e.target.closest("[data-edit-comp]");
    if (ed) return compDialog(data.compById.get(Number(ed.dataset.editComp)));
    const fx = e.target.closest("[data-fixtures]");
    if (fx) return fixturesDialog(data.compById.get(Number(fx.dataset.fixtures)));
    const kg = e.target.closest("[data-ko-from-groups]");
    if (kg) return koFromGroupsDialog(data.compById.get(Number(kg.dataset.koFromGroups)));
    const del = e.target.closest("[data-del-comp]");
    if (del) {
      const c = data.compById.get(Number(del.dataset.delComp));
      if (!confirm(`Delete ${c.name} and all its matches, line-ups and events? Teams and players stay.`)) return;
      const { error } = await sb.from("sport_competitions").delete().eq("id", c.id);
      if (error) return showError(error);
      toast("Competition deleted"); loadFootballAdmin();
    }
  };
}

function compDialog(c = null) {
  const v = c ?? { name: "", season: "", gender: "boys", format: "knockout", points_win: 3, points_draw: 1, points_loss: 0, tiebreak: "goal_difference", status: "upcoming", winner_team_id: null, description: "" };
  const entries = new Map(data.compTeams.filter((x) => c && x.competition_id === c.id).map((x) => [x.team_id, x]));
  const form = openDialog({
    title: c ? "Edit competition" : "New competition", submitLabel: c ? "Save" : "Create",
    body: `
      <div class="row two"><div class="field"><label for="cp-name">Name</label><input id="cp-name" name="name" maxlength="80" value="${esc(v.name)}" placeholder="Inter-class Cup" required></div>
        <div class="field"><label for="cp-season">Season (optional)</label><input id="cp-season" name="season" maxlength="20" value="${esc(v.season)}" placeholder="2026/27"></div></div>
      <div class="field" style="margin-top:.9rem"><label>For</label><div class="tabs-pill" role="radiogroup">${Object.entries(GENDERS).map(([k, l]) => `<label class="pill-radio"><input type="radio" name="gender" value="${k}" ${v.gender === k ? "checked" : ""}><span>${l}</span></label>`).join("")}</div></div>
      <div class="field" style="margin-top:.9rem"><label>Format</label><div class="tabs-pill fmt-pick" role="radiogroup">${Object.entries(FORMATS).map(([k, l]) => `<label class="pill-radio"><input type="radio" name="format" value="${k}" ${v.format === k ? "checked" : ""}><span>${l}</span></label>`).join("")}</div></div>
      <div class="row three" style="margin-top:.9rem">
        <div class="field"><label for="cp-w">Points for a win</label><input id="cp-w" name="points_win" type="number" min="0" max="10" value="${v.points_win}"></div>
        <div class="field"><label for="cp-d">Draw</label><input id="cp-d" name="points_draw" type="number" min="0" max="10" value="${v.points_draw}"></div>
        <div class="field"><label for="cp-l">Loss</label><input id="cp-l" name="points_loss" type="number" min="0" max="10" value="${v.points_loss}"></div></div>
      <div class="row two ko-opts" style="margin-top:.9rem">
        <div class="field"><label for="cp-legs">Knockout ties</label><select id="cp-legs" name="ko_legs">${opt(1, "One match", v.ko_legs ?? 1)}${opt(2, "Two legs (home and away), final is one match", v.ko_legs ?? 1)}</select></div>
        <div class="field"><label>&nbsp;</label><label class="check"><input type="checkbox" name="third_place" ${v.third_place ? "checked" : ""}> Third-place match</label></div></div>
      <div class="row two" style="margin-top:.9rem">
        <div class="field"><label for="cp-tb">Level on points</label><select id="cp-tb" name="tiebreak">${opt("goal_difference", "Goal difference first", v.tiebreak)}${opt("head_to_head", "Head-to-head first", v.tiebreak)}</select></div>
        <div class="field"><label for="cp-st">Status</label><select id="cp-st" name="status">${opt("upcoming", "Starting soon", v.status)}${opt("running", "In progress", v.status)}${opt("finished", "Finished", v.status)}</select></div></div>
      <div class="field" style="margin-top:.9rem"><label for="cp-desc">About (optional)</label><textarea id="cp-desc" name="description" maxlength="500" style="min-height:60px" placeholder="Every Friday after lunch on the main field.">${esc(v.description)}</textarea></div>
      <h3 style="margin:1.1rem 0 .3rem;font-size:1rem">Teams</h3>
      <p class="hint" style="margin:0 0 .5rem" data-team-hint></p>
      <ul class="ct-pick">${data.teams.map((t) => {
        const en = entries.get(t.id);
        return `<li data-ct-team="${t.id}" data-gender="${t.gender}"><label class="check"><input type="checkbox" name="team" value="${t.id}" ${en ? "checked" : ""}> ${crest(t, 24)} ${esc(t.name)}</label>
          <input class="ct-group" name="group_${t.id}" maxlength="20" value="${esc(en?.group_name ?? "")}" placeholder="Group" aria-label="Group for ${esc(t.name)}">
          <input class="ct-adj" name="adj_${t.id}" type="number" min="-99" max="99" value="${en?.adjust_points ?? 0}" aria-label="Point adjustment for ${esc(t.name)}" title="Add or take away points"></li>`;
      }).join("") || `<li class="muted small">Add teams first (Teams tab).</li>`}</ul>
      ${c ? `<div class="field" style="margin-top:.9rem"><label for="cp-win">Winner</label><select id="cp-win" name="winner_team_id"><option value="">Not decided</option>${[...entries.keys()].map((id) => opt(id, esc(data.teamById.get(id)?.name ?? ""), v.winner_team_id)).join("")}</select></div>` : ""}`,
  });
  form.closest("dialog").classList.add("wide");
  const sync = () => {
    const f = form.format.value, g = form.gender.value;
    form.querySelectorAll(".ct-group").forEach((i) => { i.hidden = f !== "groups"; });
    form.querySelectorAll(".ct-adj").forEach((i) => { i.hidden = f === "knockout"; });
    $(".ko-opts", form).hidden = f === "league";
    form.querySelectorAll("[data-ct-team]").forEach((li) => li.classList.toggle("other-gender", g !== "mixed" && li.dataset.gender !== g));
    $("[data-team-hint]", form).textContent = f === "groups" ? "Tick the teams and type a group letter (A, B…) for each. The number box adds or takes away points."
      : f === "league" ? "Tick the teams. The number box adds or takes away points (for example −3 for a forfeit)." : "Tick the teams that enter the cup.";
  };
  sync();
  form.addEventListener("change", sync);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const values = { name: form.name.value.trim(), season: form.season.value.trim(), gender: form.gender.value, format: form.format.value,
      points_win: Number(form.points_win.value), points_draw: Number(form.points_draw.value), points_loss: Number(form.points_loss.value),
      tiebreak: form.tiebreak.value, status: form.status.value, description: form.description.value.trim(),
      ko_legs: Number(form.ko_legs.value), third_place: form.third_place.checked };
    if (c) values.winner_team_id = form.winner_team_id.value ? Number(form.winner_team_id.value) : null;
    if (values.name.length < 2) return form.showError("Give the competition a name.");
    const picked = $$("input[name=team]:checked", form).map((i) => Number(i.value));
    if (values.format === "groups" && picked.some((id) => !form[`group_${id}`].value.trim())) return form.showError("Type a group for every ticked team.");
    await busy(e.submitter, async () => {
      let id = c?.id;
      if (c) { const { error } = await sb.from("sport_competitions").update(values).eq("id", c.id); if (error) return fail(form, error); }
      else {
        const { data: row, error } = await sb.from("sport_competitions").insert({ ...values, club_id: club.id }).select("id").single();
        if (error) return fail(form, error);
        id = row.id;
      }
      const removed = [...entries.keys()].filter((tid) => !picked.includes(tid));
      if (removed.length) await sb.from("sport_competition_teams").delete().eq("competition_id", id).in("team_id", removed);
      if (picked.length) {
        const { error } = await sb.from("sport_competition_teams").upsert(picked.map((tid) => ({
          competition_id: id, team_id: tid, group_name: values.format === "groups" ? form[`group_${tid}`].value.trim().toUpperCase() : "",
          adjust_points: values.format === "knockout" ? 0 : Number(form[`adj_${tid}`].value) || 0 })), { onConflict: "competition_id,team_id" });
        if (error) return fail(form, error);
      }
      form.close(); toast(c ? "Saved" : "Competition created");
      if (c && values.status === "finished" && c.status !== "finished") { await loadFootballAdmin(); return finishTournament(id, { manual: true }); }
      loadFootballAdmin();
    });
  });
}

function fixturesDialog(c) {
  const teams = data.compTeams.filter((x) => x.competition_id === c.id);
  if (teams.length < 2) return toast("Tick at least 2 teams in the competition first (edit it).", "error");
  const existing = data.matches.filter((m) => m.competition_id === c.id).length;
  const ko = c.format === "knockout";
  let seedOrder = teams.map((x) => x.team_id);
  const groups = [...new Set(teams.map((x) => x.group_name))].sort();
  const form = openDialog({
    title: ko ? "Make the bracket" : "Make fixtures", submitLabel: ko ? "Make bracket" : "Make fixtures",
    body: `
      ${existing ? `<p class="ask-quote">This competition already has ${existing} matches. New ones are added; old ones stay (delete them in Matches if you want to start again).</p>` : ""}
      ${ko ? `<p class="muted small" style="margin-top:0">Put the teams in seed order (best first) or make a random draw. If the number isn't 2, 4, 8 or 16, the top seeds go straight to round 2.</p>
        <div class="tools" style="margin-bottom:.5rem"><button type="button" class="btn small" data-draw>Random draw</button></div>
        <ol class="seed-list"></ol>`
      : `<p class="muted small" style="margin-top:0">${c.format === "groups" ? `Every team plays every other team in its group (${groups.map((g) => `Group ${esc(g)}`).join(", ")}).` : "Every team plays every other team."} You can change any match afterwards.</p>
        <div class="field"><label>Each pair plays</label><div class="tabs-pill" role="radiogroup">
          <label class="pill-radio"><input type="radio" name="legs" value="1" checked><span>Once</span></label>
          <label class="pill-radio"><input type="radio" name="legs" value="2"><span>Twice (home and away)</span></label></div></div>`}
      <div class="row three" style="margin-top:.9rem">
        <div class="field"><label for="fx-date">First day</label><input id="fx-date" name="date" type="date" value="${isoDate(new Date(Date.now() + 864e5))}"></div>
        <div class="field"><label for="fx-time">Kick-off</label><input id="fx-time" name="time" type="time" value="15:30"></div>
        <div class="field"><label for="fx-days">Days between ${ko ? "rounds" : "matchdays"}</label><input id="fx-days" name="days" type="number" min="0" max="30" value="7"></div></div>
      ${!ko ? `<div class="field" style="margin-top:.9rem"><label for="fx-per">Matches per day (0 = all on the same day)</label><input id="fx-per" name="per" type="number" min="0" max="20" value="0">
        <small class="hint">Spread a matchday over several days when there's one field. Matches on the same day start ${"1 h 30 min"} apart.</small></div>` : ""}
      <div class="field" style="margin-top:.9rem"><label for="fx-venue">Field (optional)</label><input id="fx-venue" name="venue" maxlength="80" placeholder="Main field"></div>`,
  });
  const drawSeeds = () => {
    const ol = $(".seed-list", form);
    if (!ol) return;
    ol.innerHTML = seedOrder.map((id, i) => { const t = data.teamById.get(id); return `<li>${crest(t, 22)} <span>${esc(t?.name ?? "")}</span>
      <button type="button" class="icon-btn" data-up="${i}" aria-label="Move up" ${i === 0 ? "disabled" : ""}>↑</button><button type="button" class="icon-btn" data-down="${i}" aria-label="Move down" ${i === seedOrder.length - 1 ? "disabled" : ""}>↓</button></li>`; }).join("");
  };
  drawSeeds();
  form.addEventListener("click", (e) => {
    if (e.target.closest("[data-draw]")) { seedOrder = seedOrder.map((x) => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]); drawSeeds(); }
    const up = e.target.closest("[data-up]"), dn = e.target.closest("[data-down]");
    if (up) { const i = Number(up.dataset.up); [seedOrder[i - 1], seedOrder[i]] = [seedOrder[i], seedOrder[i - 1]]; drawSeeds(); }
    if (dn) { const i = Number(dn.dataset.down); [seedOrder[i + 1], seedOrder[i]] = [seedOrder[i], seedOrder[i + 1]]; drawSeeds(); }
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!form.date.value || !form.time.value) return form.showError("Choose the first day and kick-off time.");
    const start = addisMoment(form.date.value, form.time.value), days = Number(form.days.value) || 0, venue = form.venue.value.trim();
    let rows = [];
    if (ko) rows = bracketRows(seedOrder, { clubId: club.id, compId: c.id, start, days, venue, legs: c.ko_legs, thirdPlace: c.third_place });
    else {
      const legs = Number(form.legs.value), per = Number(form.per.value) || 0;
      const gs = (c.format === "groups" ? groups : [""]).map((g) => [g, teams.filter((x) => c.format !== "groups" || x.group_name === g).map((x) => x.team_id)]);
      rows = leagueRows({ clubId: club.id, compId: c.id, groups: gs, legs, start, days, perDay: per, venue, kind: c.format === "groups" ? "group" : "league" });
      await sb.from("sport_competitions").update({ settings: { ...(c.settings ?? {}), days, time: form.time.value, perDay: per, venue } }).eq("id", c.id);
    }
    await busy(e.submitter, async () => {
      const { error } = await sb.from("sport_matches").insert(rows);
      if (error) return fail(form, error);
      if (c.status === "upcoming") await sb.from("sport_competitions").update({ status: "running" }).eq("id", c.id);
      form.close(); toast(`${rows.length} matches made`); fbTab = "matches"; matchFilter = String(c.id); loadFootballAdmin();
    });
  });
}

function koFromGroupsDialog(c) {
  const tables = computeStandings(c, data.compTeams, data.matches).filter((g) => g.rows.length);
  if (tables.length < 1) return toast("Add groups and play some group matches first.", "error");
  const form = openDialog({
    title: "Knockout from the groups", submitLabel: "Make bracket",
    body: `
      <p class="muted small" style="margin-top:0">Takes the top teams of each group from the current tables. Group winners play runners-up from another group. Check the tables are final first.</p>
      <div class="field"><label>Teams that go through from each group</label><div class="tabs-pill" role="radiogroup">
        ${[1, 2, 4].map((n) => `<label class="pill-radio"><input type="radio" name="n" value="${n}" ${n === 2 ? "checked" : ""}><span>Top ${n}</span></label>`).join("")}</div></div>
      <div class="ko-preview muted small"></div>
      <div class="row three" style="margin-top:.9rem">
        <div class="field"><label for="kg-date">First day</label><input id="kg-date" name="date" type="date" value="${isoDate(new Date(Date.now() + 7 * 864e5))}"></div>
        <div class="field"><label for="kg-time">Kick-off</label><input id="kg-time" name="time" type="time" value="15:30"></div>
        <div class="field"><label for="kg-days">Days between rounds</label><input id="kg-days" name="days" type="number" min="0" max="30" value="7"></div></div>
      <div class="field" style="margin-top:.9rem"><label for="kg-venue">Field (optional)</label><input id="kg-venue" name="venue" maxlength="80" placeholder="Main field"></div>`,
  });
  const seeds = () => { const l = seedsFromGroups(tables, Number(form.n.value)); const out = l.map((x) => ({ id: x.team_id, label: x.label })); out.ordered = l.ordered; return out; };
  const preview = () => {
    const l = seeds();
    $(".ko-preview", form).textContent = l.ordered ? "First matches: " + l.reduce((acc, x, i) => (i % 2 ? [...acc.slice(0, -1), `${acc.at(-1)} v ${x.label}`] : [...acc, x.label]), []).join(", ")
      : "Through: " + l.map((s) => `${s.label} ${data.teamById.get(s.id)?.short_name ?? ""}`).join(", ");
  };
  preview();
  form.addEventListener("change", preview);
  const lastRound = Math.max(0, ...data.matches.filter((m) => m.competition_id === c.id && m.stage_kind === "knockout").map((m) => m.round_no));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const s = seeds();
    if (s.length < 2) return form.showError("At least 2 teams must go through.");
    const rows = bracketRows(s.map((x) => x.id), { clubId: club.id, compId: c.id, start: addisMoment(form.date.value, form.time.value), days: Number(form.days.value) || 0,
      venue: form.venue.value.trim(), round0: lastRound + 1, legs: c.ko_legs, thirdPlace: c.third_place, ordered: !!s.ordered });
    await busy(e.submitter, async () => {
      const { error } = await sb.from("sport_matches").insert(rows);
      if (error) return fail(form, error);
      form.close(); toast(`${rows.length} knockout matches made`); fbTab = "matches"; matchFilter = String(c.id); loadFootballAdmin();
    });
  });
}

// ---------------------------------------------------------------------
// Matches list and the match editor
// ---------------------------------------------------------------------
function drawMatchesAdmin() {
  const box = $("#fb-body");
  if (matchFilter !== "all" && matchFilter !== "friendly" && !data.compById.has(Number(matchFilter))) matchFilter = "all";
  const list = data.matches.filter((m) => matchFilter === "all" || (matchFilter === "friendly" ? !m.competition_id : String(m.competition_id) === matchFilter))
    .sort((a, b) => ((a.status === "live" || a.status === "half_time") ? -1 : 0) - ((b.status === "live" || b.status === "half_time") ? -1 : 0) || (a.round_no - b.round_no) || ((a.kickoff ?? "9") < (b.kickoff ?? "9") ? -1 : 1));
  const groups = new Map();
  list.forEach((m) => { const k = m.stage || "Matches"; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(m); });
  box.innerHTML = `
    <div class="fb-bar">
      <label class="sp-select"><span class="sr-only">Competition</span><select data-mfilter>
        ${opt("all", "All matches", matchFilter)}${data.comps.map((c) => opt(c.id, esc(c.name), matchFilter)).join("")}${opt("friendly", "Friendlies", matchFilter)}</select></label>
      <button class="btn small primary" data-new-match>${icon("plus", 15)} New match</button></div>
    ${list.length ? [...groups].map(([stage, ms]) => `<h4 class="m-day">${esc(stage)}</h4><div class="list">${ms.map((m) => {
      const h = data.teamById.get(m.home_team_id), a = data.teamById.get(m.away_team_id);
      return `<div class="row-item adm-match">
        <span class="adm-when">${matchStatusChip(m)}<small>${m.kickoff ? dayLabel(m.kickoff) : ""}</small></span>
        <div class="who-col"><strong>${crest(h, 20)} ${teamName(h, m.home_label)} ${hasScore(m) ? `<b class="adm-score">${m.home_score}–${m.away_score}</b>` : `<span class="muted">v</span>`} ${teamName(a, m.away_label)} ${crest(a, 20)}</strong>
          <span>${m.competition_id ? esc(data.compById.get(m.competition_id)?.name ?? "") : "Friendly"}${m.venue ? ` · ${esc(m.venue)}` : ""}${m.home_pens != null && m.away_pens != null ? ` · pens ${m.home_pens}–${m.away_pens}` : ""}</span></div>
        <div class="actions"><button class="btn small ${m.status === "finished" ? "" : "primary"}" data-edit-match="${m.id}">${icon("edit", 15)} Edit</button></div></div>`;
    }).join("")}</div>`).join("") : emptyHTML("No matches. Make fixtures from a competition, or add a single match.")}`;
  box.onclick = (e) => {
    if (e.target.closest("[data-new-match]")) return newMatchDialog();
    const ed = e.target.closest("[data-edit-match]");
    if (ed) matchEditor(Number(ed.dataset.editMatch));
  };
  box.onchange = (e) => { if (e.target.matches("[data-mfilter]")) { matchFilter = e.target.value; drawMatchesAdmin(); } };
}

async function newMatchDialog() {
  if (data.teams.length < 2) return toast("Add at least 2 teams first.", "error");
  const comp = matchFilter !== "all" && matchFilter !== "friendly" ? Number(matchFilter) : null;
  const { data: row, error } = await sb.from("sport_matches").insert({
    club_id: club.id, competition_id: comp, stage_kind: comp ? (data.compById.get(comp).format === "league" ? "league" : data.compById.get(comp).format === "groups" ? "group" : "knockout") : "friendly",
    stage: comp ? "" : "Friendly", home_team_id: data.teams[0].id, away_team_id: data.teams[1].id, kickoff: addisMoment(isoDate(new Date(Date.now() + 864e5)), "15:30").toISOString(),
  }).select("*").single();
  if (error) return showError(error, "Could not add the match.");
  data.matches.push(row);
  matchEditor(row.id, "details");
}

let edTab = "details";
async function matchEditor(matchId, startTab) {
  if (startTab) edTab = startTab;
  let m = { ...data.matches.find((x) => x.id === matchId) };
  let lineups = [], events = [];
  const loadDetail = async () => {
    const [mR, lR, eR] = await Promise.all([
      sb.from("sport_matches").select("*").eq("id", matchId).single(),
      sb.from("sport_lineups").select("*").eq("match_id", matchId),
      sb.from("sport_events").select("*").eq("match_id", matchId).order("minute"),
    ]);
    if (mR.data) m = mR.data;
    lineups = lR.data ?? []; events = (eR.data ?? []).sort((a, b) => a.minute - b.minute || a.added - b.added || a.id - b.id);
  };
  await loadDetail();
  const dlg = document.createElement("dialog");
  dlg.className = "dialog match-editor";
  document.body.appendChild(dlg);
  dlg.addEventListener("close", async () => { dlg.remove(); await autoProgress(m.competition_id); loadFootballAdmin(); });
  dlg.showModal();
  let lineSide = "home", lineState = null;
  const team = (side) => data.teamById.get(side === "home" ? m.home_team_id : m.away_team_id);
  const squad = (side) => data.players.filter((p) => p.team_id === team(side)?.id).sort((a, b) => (a.number ?? 99) - (b.number ?? 99));

  const head = () => {
    const h = team("home"), a = team("away");
    return `<div class="dialog-head ed-head"><h2>${crest(h, 26)} ${teamName(h, m.home_label)} <span class="ed-score">${m.home_score}–${m.away_score}</span> ${teamName(a, m.away_label)} ${crest(a, 26)}</h2>
      <button type="button" class="icon-btn" data-close aria-label="Close">${icon("x")}</button></div>
      <div class="tabs-pill ed-tabs" role="tablist">${[["details", "Details"], ["lineups", "Line-ups"], ["events", "Events"], ["ratings", "Ratings"]].map(([k, l]) => `<button type="button" data-edtab="${k}" class="${edTab === k ? "active" : ""}">${l}</button>`).join("")}</div>`;
  };

  // --- Details ------------------------------------------------------
  const detailsHTML = () => {
    const comps = data.comps;
    const ko = new Date(m.kickoff ?? Date.now());
    return `<form class="ed-form" data-form="details" novalidate>
      <div class="row two"><div class="field"><label for="ed-comp">Competition</label><select id="ed-comp" name="competition_id"><option value="">Friendly (no competition)</option>${comps.map((c) => opt(c.id, esc(c.name), m.competition_id)).join("")}</select></div>
        <div class="field"><label for="ed-kind">Counts as</label><select id="ed-kind" name="stage_kind">${opt("league", "League match (counts in the table)", m.stage_kind)}${opt("group", "Group match (counts in the group table)", m.stage_kind)}${opt("knockout", "Knockout match", m.stage_kind)}${opt("friendly", "Friendly", m.stage_kind)}</select></div></div>
      <div class="row three" style="margin-top:.8rem"><div class="field"><label for="ed-stage">Stage name</label><input id="ed-stage" name="stage" maxlength="40" value="${esc(m.stage)}" placeholder="Semi-final, Matchday 3…" list="stage-list">
          <datalist id="stage-list">${["Final", "Semi-final", "Quarter-final", "Round of 16", "Third place", "Matchday 1", "Friendly"].map((x) => `<option value="${x}">`).join("")}</datalist></div>
        <div class="field"><label for="ed-round">Round number</label><input id="ed-round" name="round_no" type="number" min="1" max="99" value="${m.round_no}"></div>
        <div class="field"><label for="ed-slot">Bracket position</label><input id="ed-slot" name="slot" type="number" min="0" max="255" value="${m.slot ?? ""}" placeholder="—"></div></div>
      <div class="row two" style="margin-top:.8rem">
        <div class="field"><label for="ed-home">Home team</label><select id="ed-home" name="home_team_id"><option value="">To be decided</option>${data.teams.map((t) => opt(t.id, esc(t.name), m.home_team_id)).join("")}</select>
          <input name="home_label" maxlength="40" value="${esc(m.home_label)}" placeholder="Label while not decided (Winner QF 1)" style="margin-top:.4rem"></div>
        <div class="field"><label for="ed-away">Away team</label><select id="ed-away" name="away_team_id"><option value="">To be decided</option>${data.teams.map((t) => opt(t.id, esc(t.name), m.away_team_id)).join("")}</select>
          <input name="away_label" maxlength="40" value="${esc(m.away_label)}" placeholder="Label while not decided" style="margin-top:.4rem"></div></div>
      <div class="row three" style="margin-top:.8rem"><div class="field"><label for="ed-date">Day</label><input id="ed-date" name="date" type="date" value="${m.kickoff ? isoDate(ko) : ""}"></div>
        <div class="field"><label for="ed-time">Kick-off</label><input id="ed-time" name="time" type="time" value="${m.kickoff ? isoTime(ko) : ""}"></div>
        <div class="field"><label for="ed-venue">Field</label><input id="ed-venue" name="venue" maxlength="80" value="${esc(m.venue)}" placeholder="Main field"></div></div>
      <h3 class="ed-h">Status and score</h3>
      <div class="row two"><div class="field"><label for="ed-status">Status</label><select id="ed-status" name="status">${Object.entries(MATCH_STATUS).map(([k, l]) => opt(k, l, m.status)).join("")}</select></div>
        <div class="field"><label for="ed-min">Minute (while live)</label><input id="ed-min" name="minute" type="number" min="0" max="150" value="${m.minute ?? ""}"></div></div>
      <div class="score-edit">
        <label>${esc(team("home")?.short_name ?? "Home")}<input name="home_score" type="number" min="0" max="99" value="${m.home_score}"></label><span>–</span>
        <label>${esc(team("away")?.short_name ?? "Away")}<input name="away_score" type="number" min="0" max="99" value="${m.away_score}"></label>
      </div>
      <label class="check"><input type="checkbox" name="auto_score" ${m.auto_score ? "checked" : ""}> Count the score from the goals in Events</label>
      <div class="row three" style="margin-top:.8rem">
        <div class="field"><label for="ed-hp">Penalties ${esc(team("home")?.short_name ?? "home")}</label><input id="ed-hp" name="home_pens" type="number" min="0" max="50" value="${m.home_pens ?? ""}" placeholder="—"></div>
        <div class="field"><label for="ed-ap">Penalties ${esc(team("away")?.short_name ?? "away")}</label><input id="ed-ap" name="away_pens" type="number" min="0" max="50" value="${m.away_pens ?? ""}" placeholder="—"></div>
        <div class="field"><label for="ed-dec">Decided</label><select id="ed-dec" name="decided">${opt("normal", "In normal time", m.decided)}${opt("extra_time", "After extra time", m.decided)}${opt("penalties", "On penalties", m.decided)}${opt("walkover", "Walkover", m.decided)}</select></div></div>
      <div class="row two" style="margin-top:.8rem">
        <div class="field"><label for="ed-win">Winner</label><select id="ed-win" name="winner_team_id"><option value="">From the score (and penalties)</option>
          ${[m.home_team_id, m.away_team_id].filter(Boolean).map((id) => opt(id, `${esc(data.teamById.get(id)?.name ?? "")} (set by hand)`, m.winner_team_id)).join("")}</select>
          <small class="hint">Knockout winners go into the next round automatically.</small></div>
        <div class="field"><label for="ed-ref">Referee (optional)</label><input id="ed-ref" name="referee" maxlength="60" value="${esc(m.referee)}"></div></div>
      <div class="field" style="margin-top:.8rem"><label for="ed-notes">Match report (optional)</label><textarea id="ed-notes" name="notes" maxlength="1000" style="min-height:70px">${esc(m.notes)}</textarea></div>
      <div class="form-error hidden" role="alert"></div>
      <div class="form-actions"><button class="btn primary" type="submit">Save details</button><button type="button" class="btn danger" data-del-match>Delete match</button></div>
    </form>`;
  };

  // --- Line-ups -----------------------------------------------------
  const initLineState = () => {
    const t = team(lineSide);
    lineState = new Map(lineups.filter((l) => l.team_id === t?.id).map((l) => [l.player_id, { starter: l.starter, captain: l.captain, x: l.x, y: l.y }]));
  };
  const lineupsHTML = () => {
    const t = team(lineSide);
    if (!t) return `<p class="muted">Choose both teams in Details first.</p>`;
    const sq = squad(lineSide);
    const formation = lineSide === "home" ? m.home_formation : m.away_formation;
    const starters = [...lineState.values()].filter((x) => x.starter).length;
    const needed = parseFormation(formation).reduce((a, b) => a + b, 1);
    const tmpLineups = [...lineState].map(([player_id, s]) => ({ match_id: m.id, player_id, team_id: t.id, starter: s.starter, captain: s.captain, x: s.x, y: s.y }));
    return `<div class="tabs-pill" role="tablist" style="margin-bottom:.8rem">
        <button type="button" data-side="home" class="${lineSide === "home" ? "active" : ""}">${esc(team("home")?.name ?? "Home")}</button>
        <button type="button" data-side="away" class="${lineSide === "away" ? "active" : ""}">${esc(team("away")?.name ?? "Away")}</button></div>
      <div class="lu-grid">
        <div>
          <div class="field"><label for="lu-form">Formation</label><input id="lu-form" name="formation" value="${esc(formation)}" maxlength="12" placeholder="4-4-2">
            <div class="qa-suggest">${FORMATION_PRESETS.map((f) => `<button type="button" class="chip-btn" data-formation="${f}">${f}</button>`).join("")}</div></div>
          <p class="hint">${starters} starting${starters !== needed ? ` · this formation needs ${needed}` : ""}. Drag players on the pitch to place them exactly.</p>
          <ul class="lu-list">${sq.length ? sq.map((p) => {
            const s = lineState.get(p.id), v = s ? (s.starter ? "start" : "bench") : "";
            return `<li class="${v}"><span class="bench-no" style="--c1:${esc(t.color)};--c2:${esc(t.color2)}">${p.number ?? ""}</span>
              <span class="lu-name"><b>${esc(p.name)}</b><small>${p.position}${p.status !== "available" ? ` · ${PLAYER_STATUS[p.status].label}` : ""}</small></span>
              <span class="lu-pick" role="radiogroup" aria-label="${esc(p.name)}">
                <button type="button" data-lu="${p.id}" data-v="start" class="${v === "start" ? "on" : ""}">Start</button>
                <button type="button" data-lu="${p.id}" data-v="bench" class="${v === "bench" ? "on" : ""}">Bench</button>
                <button type="button" data-lu="${p.id}" data-v="" class="${v === "" ? "on" : ""}" aria-label="Not playing">—</button></span>
              <button type="button" class="lu-cap ${s?.captain ? "on" : ""}" data-cap="${p.id}" title="Captain" aria-label="Captain" ${s ? "" : "disabled"}>C</button></li>`;
          }).join("") : `<li class="muted">This team has no players yet.</li>`}</ul>
          <div class="form-actions"><button type="button" class="btn primary" data-save-lineup>Save line-up</button><button type="button" class="btn" data-reset-pos>Reset positions</button></div>
        </div>
        <div>${pitchHTML({ match: m, home: team("home"), away: team("away"), lineups: tmpLineups, players: sq, editSide: lineSide, only: lineSide })}</div>
      </div>`;
  };

  // --- Events -------------------------------------------------------
  const eventsHTML = () => {
    const h = team("home"), a = team("away");
    if (!h || !a) return `<p class="muted">Choose both teams in Details first.</p>`;
    const name = (id) => esc(data.playerById.get(id)?.name ?? "—");
    return `<ol class="ed-events">${events.length ? events.map((e) => `
        <li><span class="ev-min">${e.minute}'${e.added ? `+${e.added}` : ""}</span>${crest(data.teamById.get(e.team_id), 20)}
          <span class="ed-ev-text"><b>${EVENT_KINDS[e.kind]}</b> ${e.player_id ? name(e.player_id) : ""}${e.player2_id ? ` <small>${e.kind === "sub" ? "for" : "assist"} ${name(e.player2_id)}</small>` : ""}${e.note ? ` <small>· ${esc(e.note)}</small>` : ""}</span>
          <button type="button" class="icon-btn danger" data-del-ev="${e.id}" aria-label="Delete event">${icon("trash", 16)}</button></li>`).join("") : `<li class="muted">No events yet.</li>`}</ol>
      <form class="ed-form ev-form" data-form="event" novalidate>
        <h3 class="ed-h">Add an event</h3>
        <div class="row three">
          <div class="field"><label for="ev-team">Team</label><select id="ev-team" name="team_id">${opt(h.id, esc(h.name), "")}${opt(a.id, esc(a.name), "")}</select></div>
          <div class="field"><label for="ev-kind">What</label><select id="ev-kind" name="kind">${Object.entries(EVENT_KINDS).map(([k, l]) => opt(k, l, "goal")).join("")}</select></div>
          <div class="field"><label for="ev-min">Minute</label><div class="rq-time-pair"><input id="ev-min" name="minute" type="number" min="0" max="150" value="${m.minute ?? ""}" placeholder="23"><span>+</span><input name="added" type="number" min="0" max="30" value="0" aria-label="Added time"></div></div></div>
        <div class="row two" style="margin-top:.8rem">
          <div class="field"><label for="ev-p1" data-p1-label>Player</label><select id="ev-p1" name="player_id"></select></div>
          <div class="field"><label for="ev-p2" data-p2-label>Assist (optional)</label><select id="ev-p2" name="player2_id"></select></div></div>
        <div class="field" style="margin-top:.8rem"><label for="ev-note">Note (optional)</label><input id="ev-note" name="note" maxlength="140" placeholder="Header from a corner"></div>
        <div class="form-error hidden" role="alert"></div>
        <div class="form-actions"><button class="btn primary" type="submit">Add event</button></div>
      </form>`;
  };
  const fillEventPlayers = (form) => {
    const tid = Number(form.team_id.value), kind = form.kind.value;
    const inLineup = new Set(lineups.filter((l) => l.team_id === tid).map((l) => l.player_id));
    const ps = data.players.filter((p) => p.team_id === tid).sort((a, b) => (inLineup.has(b.id) - inLineup.has(a.id)) || (a.number ?? 99) - (b.number ?? 99));
    const options = (blank) => `<option value="">${blank}</option>` + ps.map((p) => `<option value="${p.id}">${p.number ?? ""} ${esc(p.name)}${inLineup.has(p.id) ? "" : " (not in line-up)"}</option>`).join("");
    form.player_id.innerHTML = options(kind === "note" || kind === "injury" ? "—" : "Choose…");
    form.player2_id.innerHTML = options("—");
    $("[data-p1-label]", form).textContent = kind === "sub" ? "Coming on" : kind === "own_goal" ? "Who scored the own goal" : "Player";
    $("[data-p2-label]", form).textContent = kind === "sub" ? "Going off" : kind === "goal" ? "Assist (optional)" : "Second player (optional)";
    form.player2_id.closest(".field").hidden = !["sub", "goal"].includes(kind);
  };

  // --- Ratings ------------------------------------------------------
  const ratingsHTML = () => {
    if (!lineups.length) return `<p class="muted">Save the line-ups first; ratings are given to the players who played.</p>`;
    const side = (s) => {
      const t = team(s);
      if (!t) return "";
      const rows = lineups.filter((l) => l.team_id === t.id).sort((a, b) => (b.starter - a.starter) || ((data.playerById.get(a.player_id)?.number ?? 99) - (data.playerById.get(b.player_id)?.number ?? 99)));
      return `<div><h4>${crest(t, 20)} ${esc(t.name)}</h4><ul class="rt-list">${rows.map((l) => {
        const p = data.playerById.get(l.player_id);
        return `<li><span class="bench-no" style="--c1:${esc(t.color)};--c2:${esc(t.color2)}">${p?.number ?? ""}</span><span class="lu-name"><b>${esc(p?.name ?? "")}</b><small>${l.starter ? "Started" : "Bench"}</small></span>
          <input type="number" name="r_${l.player_id}" min="1" max="10" step="0.1" value="${l.rating ?? ""}" placeholder="—" aria-label="Rating for ${esc(p?.name ?? "")}">
          <input type="number" name="min_${l.player_id}" min="0" max="150" value="${l.minutes ?? ""}" placeholder="min" aria-label="Minutes played by ${esc(p?.name ?? "")}"></li>`;
      }).join("")}</ul></div>`;
    };
    return `<form class="ed-form" data-form="ratings" novalidate>
      <p class="muted small" style="margin-top:0">Ratings from 1.0 to 10.0. Around 6.5 is an ordinary game, 7 to 8 a good one, 9 and above outstanding. Leave empty for players who didn't play.</p>
      <div class="field"><label for="rt-motm">Man of the match</label><select id="rt-motm" name="motm"><option value="">None</option>
        ${lineups.map((l) => opt(l.player_id, `${esc(data.playerById.get(l.player_id)?.name ?? "")} (${esc(data.teamById.get(l.team_id)?.short_name ?? "")})`, m.motm_player_id)).join("")}</select></div>
      <div class="rt-grid">${side("home")}${side("away")}</div>
      <div class="form-error hidden" role="alert"></div>
      <div class="form-actions"><button class="btn primary" type="submit">Save ratings</button><button type="button" class="btn" data-suggest-motm>Pick highest rated</button></div>
    </form>`;
  };

  const draw = () => {
    if (edTab === "lineups" && !lineState) initLineState();
    dlg.innerHTML = `<div class="ed-wrap">${head()}<div class="ed-body">${{ details: detailsHTML, lineups: lineupsHTML, events: eventsHTML, ratings: ratingsHTML }[edTab]()}</div></div>`;
    const evf = $("[data-form=event]", dlg);
    if (evf) { fillEventPlayers(evf); evf.addEventListener("change", (e) => { if (["team_id", "kind"].includes(e.target.name)) fillEventPlayers(evf); }); }
    if (edTab === "lineups") wireDrag();
    $(".ed-tabs .active", dlg)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  const formError = (form, msg) => { const b = $(".form-error", form); b.textContent = msg; b.classList.toggle("hidden", !msg); };

  // Drag players on the pitch (pointer, or arrow keys when focused).
  const wireDrag = () => {
    const pitch = $("[data-pitch]", dlg);
    if (!pitch) return;
    const place = (el, x, y) => {
      const s = lineState.get(Number(el.dataset.pl));
      s.x = Math.round(x * 10) / 10; s.y = Math.round(y * 10) / 10;
      const p = toScreen(lineSide, s.x, s.y);
      el.style.left = `${p.sx}%`; el.style.top = `${p.sy}%`;
    };
    $$(".pl.drag", pitch).forEach((el) => {
      el.addEventListener("pointerdown", (e) => {
        e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add("dragging");
        const move = (ev) => {
          const r = pitch.getBoundingClientRect();
          const t = fromScreen(lineSide, ((ev.clientX - r.left) / r.width) * 100, ((ev.clientY - r.top) / r.height) * 100);
          place(el, t.x, t.y);
        };
        const up = () => { el.classList.remove("dragging"); el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); };
        el.addEventListener("pointermove", move); el.addEventListener("pointerup", up);
      });
      el.addEventListener("keydown", (e) => {
        const d = { ArrowLeft: [-2, 0], ArrowRight: [2, 0], ArrowUp: [0, -1.5], ArrowDown: [0, 1.5] }[e.key];
        if (!d) return;
        e.preventDefault();
        const sx = parseFloat(el.style.left) + d[0], sy = parseFloat(el.style.top) + d[1];
        const t = fromScreen(lineSide, sx, sy);
        place(el, t.x, t.y);
      });
    });
  };

  draw();
  dlg.addEventListener("click", async (e) => {
    if (e.target.closest("[data-close]")) return dlg.close();
    const t = e.target.closest("[data-edtab]");
    if (t) { edTab = t.dataset.edtab; lineState = null; return draw(); }
    // line-ups
    const sd = e.target.closest("[data-side]");
    if (sd) { lineSide = sd.dataset.side; initLineState(); return draw(); }
    const lu = e.target.closest("[data-lu]");
    if (lu) {
      const id = Number(lu.dataset.lu), v = lu.dataset.v;
      if (!v) lineState.delete(id);
      else lineState.set(id, { ...(lineState.get(id) ?? { captain: false, x: null, y: null }), starter: v === "start" });
      if (v === "start") { const s = lineState.get(id); s.x = null; s.y = null; }
      return draw();
    }
    const cap = e.target.closest("[data-cap]");
    if (cap) { const id = Number(cap.dataset.cap); const was = lineState.get(id)?.captain; lineState.forEach((s) => { s.captain = false; }); if (lineState.has(id)) lineState.get(id).captain = !was; return draw(); }
    const fm = e.target.closest("[data-formation]");
    if (fm) {
      m[lineSide === "home" ? "home_formation" : "away_formation"] = fm.dataset.formation;
      lineState.forEach((s) => { s.x = null; s.y = null; });
      return draw();
    }
    if (e.target.closest("[data-reset-pos]")) { lineState.forEach((s) => { s.x = null; s.y = null; }); return draw(); }
    if (e.target.closest("[data-save-lineup]")) {
      const btn = e.target.closest("[data-save-lineup]");
      const tm = team(lineSide);
      const formation = ($("#lu-form", dlg)?.value || "").trim() || "4-4-2";
      if (!/^\d(-\d){1,4}$/.test(formation)) return toast("Write the formation like 4-4-2.", "error");
      await busy(btn, async () => {
        const keep = [...lineState.keys()];
        const old = lineups.filter((l) => l.team_id === tm.id).map((l) => l.player_id).filter((id) => !keep.includes(id));
        if (old.length) await sb.from("sport_lineups").delete().eq("match_id", m.id).in("player_id", old);
        if (keep.length) {
          const prev = new Map(lineups.map((l) => [l.player_id, l]));
          const { error } = await sb.from("sport_lineups").upsert([...lineState].map(([player_id, s]) => ({
            match_id: m.id, player_id, team_id: tm.id, starter: s.starter, captain: !!s.captain, x: s.starter ? s.x : null, y: s.starter ? s.y : null,
            rating: prev.get(player_id)?.rating ?? null, minutes: prev.get(player_id)?.minutes ?? null })), { onConflict: "match_id,player_id" });
          if (error) return showError(error, "Could not save the line-up.");
        }
        await sb.from("sport_matches").update({ [lineSide === "home" ? "home_formation" : "away_formation"]: formation }).eq("id", m.id);
        await loadDetail(); initLineState(); draw();
        toast("Line-up saved");
      });
      return;
    }
    // events
    const de = e.target.closest("[data-del-ev]");
    if (de) {
      const { error } = await sb.from("sport_events").delete().eq("id", Number(de.dataset.delEv));
      if (error) return showError(error);
      await loadDetail(); return draw();
    }
    // ratings
    if (e.target.closest("[data-suggest-motm]")) {
      const f = $("[data-form=ratings]", dlg);
      let best = null, bestR = -1;
      lineups.forEach((l) => { const r = Number(f[`r_${l.player_id}`].value); if (r > bestR) { bestR = r; best = l.player_id; } });
      if (best) f.motm.value = String(best);
      return;
    }
    if (e.target.closest("[data-del-match]")) {
      if (!confirm("Delete this match with its line-ups and events?")) return;
      const { error } = await sb.from("sport_matches").delete().eq("id", m.id);
      if (error) return showError(error);
      toast("Match deleted"); dlg.close();
    }
  });
  dlg.addEventListener("input", (e) => {
    if (e.target.id === "lu-form") { m[lineSide === "home" ? "home_formation" : "away_formation"] = e.target.value; }
    const f = e.target.closest("form"); if (f && $(".form-error", f)) formError(f, "");
    if (e.target.name === "home_score" || e.target.name === "away_score") { const a = $("[name=auto_score]", dlg); if (a) a.checked = false; }
  });
  dlg.addEventListener("change", (e) => {
    if (e.target.id === "lu-form" && /^\d(-\d){1,4}$/.test(e.target.value.trim())) { lineState.forEach((s) => { s.x = null; s.y = null; }); draw(); }
  });
  dlg.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.dataset.form === "details") {
      const v = {
        competition_id: f.competition_id.value ? Number(f.competition_id.value) : null, stage_kind: f.stage_kind.value, stage: f.stage.value.trim(),
        round_no: Math.max(1, Number(f.round_no.value) || 1), slot: f.slot.value === "" ? null : Number(f.slot.value),
        home_team_id: f.home_team_id.value ? Number(f.home_team_id.value) : null, away_team_id: f.away_team_id.value ? Number(f.away_team_id.value) : null,
        home_label: f.home_label.value.trim(), away_label: f.away_label.value.trim(),
        kickoff: f.date.value && f.time.value ? addisMoment(f.date.value, f.time.value).toISOString() : null, venue: f.venue.value.trim(),
        status: f.status.value, minute: f.minute.value === "" ? null : Number(f.minute.value),
        auto_score: f.auto_score.checked, home_score: Number(f.home_score.value) || 0, away_score: Number(f.away_score.value) || 0,
        home_pens: f.home_pens.value === "" ? null : Number(f.home_pens.value), away_pens: f.away_pens.value === "" ? null : Number(f.away_pens.value),
        decided: f.decided.value, winner_team_id: f.winner_team_id.value ? Number(f.winner_team_id.value) : null, referee: f.referee.value.trim(), notes: f.notes.value.trim(),
      };
      if (v.home_team_id && v.home_team_id === v.away_team_id) return formError(f, "A team can't play itself.");
      if ((v.home_pens == null) !== (v.away_pens == null)) return formError(f, "Fill in both penalty scores, or neither.");
      const teamsChanged = v.home_team_id !== m.home_team_id || v.away_team_id !== m.away_team_id;
      if (teamsChanged && (lineups.length || events.length) && !confirm("Changing a team removes that team's line-up and events from this match. Go on?")) return;
      await busy(e.submitter, async () => {
        if (teamsChanged) {
          const gone = [m.home_team_id, m.away_team_id].filter((id) => id && id !== v.home_team_id && id !== v.away_team_id);
          if (gone.length) { await sb.from("sport_lineups").delete().eq("match_id", m.id).in("team_id", gone); await sb.from("sport_events").delete().eq("match_id", m.id).in("team_id", gone); }
          if (m.motm_player_id && !data.players.some((p) => p.id === m.motm_player_id && [v.home_team_id, v.away_team_id].includes(p.team_id))) v.motm_player_id = null;
        }
        const { error } = await sb.from("sport_matches").update(v).eq("id", m.id);
        if (error) return formError(f, /must play|not in this/.test(error.message) ? error.message : "Could not save. Please try again.");
        await loadDetail(); draw(); toast("Saved");
        if (v.status === "finished" && m.competition_id) autoProgress(m.competition_id);
      });
    }
    if (f.dataset.form === "event") {
      const v = { match_id: m.id, team_id: Number(f.team_id.value), kind: f.kind.value, minute: Number(f.minute.value), added: Number(f.added.value) || 0,
        player_id: f.player_id.value ? Number(f.player_id.value) : null, player2_id: f.player2_id.value && !f.player2_id.closest(".field").hidden ? Number(f.player2_id.value) : null, note: f.note.value.trim() };
      if (f.minute.value === "" || v.minute < 0) return formError(f, "Write the minute.");
      if (!v.player_id && !["note", "injury"].includes(v.kind)) return formError(f, "Choose the player.");
      if (v.kind === "sub" && !v.player2_id) return formError(f, "Choose who goes off.");
      if (v.player2_id && v.player2_id === v.player_id) return formError(f, "Choose two different players.");
      await busy(e.submitter, async () => {
        const { error } = await sb.from("sport_events").insert(v);
        if (error) return formError(f, "Could not add the event.");
        // A substitute coming on is added to the bench if missing.
        if (v.kind === "sub" && !lineups.some((l) => l.player_id === v.player_id)) {
          await sb.from("sport_lineups").upsert({ match_id: m.id, player_id: v.player_id, team_id: v.team_id, starter: false }, { onConflict: "match_id,player_id" });
        }
        await loadDetail(); draw();
        toast(`${EVENT_KINDS[v.kind]} added`);
      });
    }
    if (f.dataset.form === "ratings") {
      const bad = lineups.find((l) => { const r = f[`r_${l.player_id}`].value; return r !== "" && (Number(r) < 1 || Number(r) > 10); });
      if (bad) return formError(f, "Ratings go from 1 to 10.");
      await busy(e.submitter, async () => {
        const changed = lineups.filter((l) => {
          const r = f[`r_${l.player_id}`].value, mi = f[`min_${l.player_id}`].value;
          return (r === "" ? null : Math.round(Number(r) * 10) / 10) !== (l.rating == null ? null : Number(l.rating)) || (mi === "" ? null : Number(mi)) !== l.minutes;
        });
        for (const l of changed) {
          const r = f[`r_${l.player_id}`].value, mi = f[`min_${l.player_id}`].value;
          const { error } = await sb.from("sport_lineups").update({ rating: r === "" ? null : Math.round(Number(r) * 10) / 10, minutes: mi === "" ? null : Number(mi) }).eq("match_id", m.id).eq("player_id", l.player_id);
          if (error) return formError(f, "Could not save the ratings.");
        }
        const motm = f.motm.value ? Number(f.motm.value) : null;
        if (motm !== m.motm_player_id) {
          const { error } = await sb.from("sport_matches").update({ motm_player_id: motm }).eq("id", m.id);
          if (error) return formError(f, "Could not save the man of the match.");
        }
        await loadDetail(); draw(); toast("Ratings saved");
      });
    }
  });
}

// =====================================================================
// Field & equipment
// =====================================================================
let reqFilter = "pending", requests = [], equipment = [];
async function loadFacilities() {
  const [rRes, eRes] = await Promise.all([sb.rpc("sport_requests_admin", { cid: club.id }), sb.from("sport_equipment").select("*").eq("club_id", club.id).order("name")]);
  if (rRes.error) return showError(rRes.error, "Could not load requests.");
  requests = rRes.data ?? []; equipment = eRes.data ?? [];
  drawFacilities();
}

function drawFacilities() {
  const el = $("#facilities-admin");
  const eqById = new Map(equipment.map((x) => [x.id, x]));
  const now = new Date();
  const lists = {
    pending: requests.filter((r) => r.status === "pending"),
    upcoming: requests.filter((r) => r.status === "approved" && new Date(r.ends_at) > now),
    out: requests.filter((r) => r.status === "approved" && r.kind === "equipment" && new Date(r.ends_at) <= now),
    all: requests,
  };
  const list = lists[reqFilter];
  el.innerHTML = `
    <div class="panel-head"><h2>Field & equipment</h2><span class="chip">${lists.pending.length} waiting</span></div>
    <div class="tabs-pill" role="tablist" style="margin:.4rem 0 .8rem">
      ${[["pending", "Waiting"], ["upcoming", "Approved"], ["out", "Not returned"], ["all", "All"]].map(([k, l]) => `<button type="button" data-rf="${k}" class="${reqFilter === k ? "active" : ""}">${l} (${lists[k].length})</button>`).join("")}</div>
    <div class="list">${list.length ? list.map((r) => `
      <div class="row-item fac-row">
        <span class="avatar admin">${icon(r.kind === "field" ? "map" : "gift", 16)}</span>
        <div class="who-col"><strong>${esc(r.purpose)}</strong>
          <span>${esc(r.full_name)}${r.grade ? `, ${esc(r.grade)}` : ""} · ${dayLabel(r.starts_at)}, ${timeLabel(r.starts_at)}–${timeLabel(r.ends_at)}</span>
          ${r.kind === "equipment" ? `<span>${r.items.map((i) => `${i.qty}× ${esc(eqById.get(Number(i.id))?.name ?? "item")}`).join(", ")}</span>` : ""}
          ${r.admin_note ? `<span class="req-note">${esc(r.admin_note)}</span>` : ""}</div>
        <span class="st-chip ${REQ_STATUS[r.status].cls}">${REQ_STATUS[r.status].label}</span>
        <div class="actions">
          ${r.status === "pending" ? `<button class="btn small primary" data-decide="${r.id}" data-to="approved">Approve</button><button class="btn small" data-decide="${r.id}" data-to="declined">Decline</button>` : ""}
          ${r.status === "approved" && r.kind === "equipment" ? `<button class="btn small" data-decide="${r.id}" data-to="returned">Returned</button>` : ""}
          ${r.status === "approved" ? `<button class="btn small" data-decide="${r.id}" data-to="declined">Cancel booking</button>` : ""}
        </div>
      </div>`).join("") : emptyHTML(reqFilter === "pending" ? "No requests waiting." : "Nothing here.")}</div>
    <div class="panel-head" style="margin-top:1.4rem"><h3 style="margin:0">Equipment</h3>
      <div class="tools"><button class="btn small" data-new-eq>${icon("plus", 15)} Add item</button></div></div>
    <p class="muted small">What students can borrow, and how many you have. Approving checks there are enough free at that time.</p>
    <div class="list">${equipment.length ? equipment.map((x) => `
      <div class="row-item"><span class="avatar admin">${icon("gift", 16)}</span>
        <div class="who-col"><strong>${esc(x.name)}</strong><span>${x.total} in total${x.note ? ` · ${esc(x.note)}` : ""}</span></div>
        <div class="actions"><button class="icon-btn" data-edit-eq="${x.id}" aria-label="Edit ${esc(x.name)}">${icon("edit", 17)}</button>
          <button class="icon-btn danger" data-del-eq="${x.id}" aria-label="Delete ${esc(x.name)}">${icon("trash", 17)}</button></div></div>`).join("") : emptyHTML("No equipment listed yet.")}</div>`;
  el.onclick = async (e) => {
    const f = e.target.closest("[data-rf]");
    if (f) { reqFilter = f.dataset.rf; return drawFacilities(); }
    const d = e.target.closest("[data-decide]");
    if (d) return decideDialog(requests.find((r) => r.id === Number(d.dataset.decide)), d.dataset.to);
    if (e.target.closest("[data-new-eq]")) return equipmentDialog();
    const ee = e.target.closest("[data-edit-eq]");
    if (ee) return equipmentDialog(equipment.find((x) => x.id === Number(ee.dataset.editEq)));
    const de = e.target.closest("[data-del-eq]");
    if (de) {
      if (!confirm("Remove this item from the list?")) return;
      const { error } = await sb.from("sport_equipment").delete().eq("id", Number(de.dataset.delEq));
      if (error) return showError(error);
      loadFacilities();
    }
  };
}

function decideDialog(r, to) {
  const label = { approved: "Approve", declined: r.status === "approved" ? "Cancel booking" : "Decline", returned: "Mark returned" }[to];
  const form = openDialog({
    title: `${label}: ${r.purpose}`, submitLabel: label, danger: to === "declined",
    body: `<p class="muted small" style="margin-top:0">${esc(r.full_name)} · ${dayLabel(r.starts_at)}, ${timeLabel(r.starts_at)}–${timeLabel(r.ends_at)}</p>
      ${to === "returned" ? `<p>Everything was brought back?</p>` : `<div class="field"><label for="dc-note">Message to the student (optional)</label>
        <textarea id="dc-note" name="note" maxlength="300" style="min-height:70px" placeholder="${to === "approved" ? "Collect the balls from the sports store at 3 pm." : "The field is booked then. Try 4:30 pm."}"></textarea></div>`}`,
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    await busy(e.submitter, async () => {
      const { error } = await sb.rpc("sport_request_decide", { rid: r.id, p_status: to, p_note: form.note?.value.trim() ?? r.admin_note ?? "" });
      if (error) return form.showError(/booked|Not enough|returned/.test(error.message) ? error.message.replace(/^.*?ERROR:\s*/, "") : "Could not save. Please try again.");
      form.close(); toast({ approved: "Approved. The student gets a notification.", declined: "Done. The student gets a notification.", returned: "Marked as returned" }[to]);
      loadFacilities();
    });
  });
}

function equipmentDialog(x = null) {
  const form = openDialog({
    title: x ? "Edit item" : "Add item",
    body: `<div class="row two"><div class="field"><label for="eq-name">Item</label><input id="eq-name" name="name" maxlength="60" value="${esc(x?.name ?? "")}" placeholder="Football (size 5)" required></div>
      <div class="field"><label for="eq-total">How many</label><input id="eq-total" name="total" type="number" min="0" max="999" value="${x?.total ?? 1}"></div></div>
      <div class="field" style="margin-top:.9rem"><label for="eq-note">Note (optional)</label><input id="eq-note" name="note" maxlength="120" value="${esc(x?.note ?? "")}" placeholder="Kept in the sports store"></div>`,
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const v = { name: form.name.value.trim(), total: Number(form.total.value) || 0, note: form.note.value.trim() };
    if (v.name.length < 2) return form.showError("Name the item.");
    await busy(e.submitter, async () => {
      const { error } = x ? await sb.from("sport_equipment").update(v).eq("id", x.id) : await sb.from("sport_equipment").insert({ ...v, club_id: club.id });
      if (error) return form.showError("Could not save. Please try again.");
      form.close(); toast("Saved"); loadFacilities();
    });
  });
}

// =====================================================================
// Automation: runs after a result is saved
//   • groups finished → the knockout stage is made from the tables
//   • every match finished → champion, podium and awards, tournament closed
// =====================================================================
// One run at a time, so two saves in a row can't make the knockout twice.
let progressQueue = Promise.resolve();
function autoProgress(compId) {
  progressQueue = progressQueue.then(() => runAutoProgress(compId)).catch(() => {});
  return progressQueue;
}
async function runAutoProgress(compId) {
  if (!compId) return;
  let d;
  try { d = await loadFootball(club.id, { withDetail: true }); } catch { return; }
  const comp = d.compById.get(compId);
  if (!comp || comp.status === "finished") return;
  const ms = compMatches(d, comp);
  if (comp.format === "groups" && groupsDone(d, comp) && !ms.some((m) => m.stage_kind === "knockout")) {
    const tables = computeStandings(comp, d.compTeams, d.matches).filter((g) => g.rows.length);
    const per = Number(comp.settings?.advance ?? 2);
    const seeds = seedsFromGroups(tables, per);
    if (seeds.length >= 2) {
      const st = comp.settings ?? {};
      const last = ms.filter((m) => m.kickoff).map((m) => new Date(m.kickoff)).sort((a, b) => b - a)[0] ?? new Date();
      const days = Number(st.days ?? 7);
      const start = addisMoment(isoDate(new Date(last.getTime() + Math.max(1, days) * 864e5)), st.time || "15:30");
      const rows = bracketRows(seeds.map((x) => x.team_id), { clubId: club.id, compId: comp.id, start, days, venue: st.venue ?? "", legs: comp.ko_legs, thirdPlace: comp.third_place,
        round0: Math.max(...ms.map((m) => m.round_no)) + 1, ordered: !!seeds.ordered });
      const { error } = await sb.from("sport_matches").insert(rows);
      if (!error) toast(`The groups are finished: ${seeds.map((x) => x.label).join(", ")} go through. The knockout stage is ready!`);
    }
    return;
  }
  if (isComplete(d, comp)) await finishTournament(comp.id, { data: d });
}

async function finishTournament(compId, { data: d = null, manual = false } = {}) {
  if (!d) d = await loadFootball(club.id, { withDetail: true });
  const comp = d.compById.get(compId);
  if (!comp) return;
  if (manual && !isComplete(d, comp) && !confirm("Not every match is finished. Give the awards from the results so far and close the tournament?")) return;
  const finished = compMatches(d, comp).filter((m) => m.status === "finished");
  const [lb, ...fans] = await Promise.all([
    sb.rpc("prediction_leaderboard", { cid: club.id, comp: comp.id }),
    ...finished.map((m) => sb.rpc("fan_vote_results", { mid: m.id })),
  ]);
  const fanVotes = new Map();
  fans.forEach((r) => (r.data ?? []).forEach((v) => fanVotes.set(v.player_id, (fanVotes.get(v.player_id) ?? 0) + Number(v.votes))));
  const awards = computeAwards(d, comp, { predictors: lb.data ?? [], fanVotes });
  await sb.from("sport_awards").delete().eq("competition_id", comp.id);
  if (awards.length) {
    const { error } = await sb.from("sport_awards").insert(awards.map((a) => ({ competition_id: comp.id, position: 0, team_id: null, player_id: null, value: "", extra: {}, ...a })));
    if (error) return showError(error, "Could not save the awards.");
  }
  const champ = podium(d, comp).champion;
  const { error } = await sb.from("sport_competitions").update({ status: "finished", winner_team_id: champ ?? comp.winner_team_id, finished_at: new Date().toISOString() }).eq("id", comp.id);
  if (error) return showError(error);
  toast(champ ? `🏆 ${d.teamById.get(champ)?.name} win the ${comp.name}! The awards are out.` : `${comp.name} is finished. The awards are out.`);
}

// =====================================================================
// New tournament wizard
// =====================================================================
const autoShort = (name) => {
  const w = name.trim().split(/\s+/);
  const g = w.find((x) => /^\d{1,2}[A-Za-z]?$/.test(x));
  return (g ?? (w.length > 1 ? w.map((x) => x[0]).join("") : w[0])).slice(0, 5).toUpperCase();
};

function tournamentWizard() {
  const now = new Date(), yr = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1;
  const st = { step: 1, gender: "boys", name: "", season: `${yr}/${String(yr + 1).slice(2)}`, format: "knockout", legs: 1, koLegs: 1, thirdPlace: true,
    groups: 2, advance: 2, pw: 3, pd: 1, pl: 0, tiebreak: "goal_difference", count: 8, teamIds: [], seeded: [], draw: null,
    date: isoDate(new Date(Date.now() + 2 * 864e5)), time: "15:30", days: 7, perDay: 2, venue: "Main field" };
  const dlg = document.createElement("dialog");
  dlg.className = "dialog wizard";
  document.body.appendChild(dlg);
  let player = null;
  dlg.addEventListener("close", () => { player?.stop(); dlg.remove(); });
  dlg.showModal();
  const STEPS = ["Who", "Format", "Teams", "Draw", "Schedule"];
  const pool = () => data.teams.filter((t) => st.gender === "mixed" || t.gender === st.gender);
  const minTeams = () => (st.format === "groups" ? st.groups * 2 : 2);
  const groupOptions = () => [2, 3, 4, 6, 8].filter((g) => g * 2 <= Math.max(st.count, 4));
  const maxSeeded = () => (st.format === "groups" ? st.groups : st.format === "knockout" ? (st.count >= 8 ? 4 : 2) : 0);
  const matchesCount = () => {
    const n = st.count;
    if (st.format === "league") return (n * (n - 1)) / 2 * st.legs;
    if (st.format === "knockout") { let size = 1; while (size < n) size *= 2; return (n - 1) * (st.koLegs === 2 ? 2 : 1) - (st.koLegs === 2 ? 1 : 0) + (st.thirdPlace && n >= 4 ? 1 : 0); }
    const per = Math.ceil(n / st.groups), base = Math.floor(n / st.groups), extra = n % st.groups;
    const gm = (extra * (per * (per - 1)) / 2 + (st.groups - extra) * (base * (base - 1)) / 2) * st.legs;
    const q = st.groups * st.advance;
    return gm + (q - 1) * (st.koLegs === 2 ? 2 : 1) - (st.koLegs === 2 ? 1 : 0) + (st.thirdPlace && q >= 4 ? 1 : 0);
  };
  const card = (name, value, cur, title, sub, ico) => `<label class="wz-card ${String(cur) === String(value) ? "on" : ""}"><input type="radio" name="${name}" value="${value}" ${String(cur) === String(value) ? "checked" : ""}>
    <span class="wz-ico" aria-hidden="true">${ico}</span><b>${title}</b><small>${sub}</small></label>`;

  const stepHTML = () => {
    if (st.step === 1) return `
      <h3>Who plays?</h3>
      <div class="wz-cards three">${card("gender", "boys", st.gender, "Boys", "Boys' teams", "⚽")}${card("gender", "girls", st.gender, "Girls", "Girls' teams", "⚽")}${card("gender", "mixed", st.gender, "Mixed", "Any team", "🤝")}</div>
      <div class="row two" style="margin-top:1rem"><div class="field"><label for="wz-name">Tournament name</label><input id="wz-name" name="name" maxlength="80" value="${esc(st.name)}" placeholder="${st.gender === "girls" ? "Girls Inter-class Cup" : "Inter-class Cup"}"></div>
        <div class="field"><label for="wz-season">Season</label><input id="wz-season" name="season" maxlength="20" value="${esc(st.season)}"></div></div>`;
    if (st.step === 2) return `
      <h3>How is it played?</h3>
      <div class="wz-cards three">
        ${card("format", "knockout", st.format, "Knockout", "Lose and you're out. Ends with a final.", "🏆")}
        ${card("format", "league", st.format, "League", "Everyone plays everyone. Most points wins.", "📊")}
        ${card("format", "groups", st.format, "Groups + knockout", "World Cup style: groups, then knockouts.", "🌍")}</div>
      <div class="wz-opts">
        ${st.format !== "knockout" ? `<div class="field"><label>${st.format === "groups" ? "In the groups, each pair plays" : "Each pair plays"}</label><div class="tabs-pill" role="radiogroup">
          <label class="pill-radio"><input type="radio" name="legs" value="1" ${st.legs === 1 ? "checked" : ""}><span>Once</span></label>
          <label class="pill-radio"><input type="radio" name="legs" value="2" ${st.legs === 2 ? "checked" : ""}><span>Twice (home and away)</span></label></div></div>` : ""}
        ${st.format !== "league" ? `<div class="field"><label>Knockout ties</label><div class="tabs-pill" role="radiogroup">
          <label class="pill-radio"><input type="radio" name="koLegs" value="1" ${st.koLegs === 1 ? "checked" : ""}><span>One match</span></label>
          <label class="pill-radio"><input type="radio" name="koLegs" value="2" ${st.koLegs === 2 ? "checked" : ""}><span>Two legs (final is one match)</span></label></div></div>
          <label class="check"><input type="checkbox" name="thirdPlace" ${st.thirdPlace ? "checked" : ""}> Third-place match for the two losing semi-finalists</label>` : ""}
        ${st.format !== "knockout" ? `<div class="row three"><div class="field"><label for="wz-pw">Points for a win</label><input id="wz-pw" name="pw" type="number" min="0" max="10" value="${st.pw}"></div>
          <div class="field"><label for="wz-pd">Draw</label><input id="wz-pd" name="pd" type="number" min="0" max="10" value="${st.pd}"></div>
          <div class="field"><label for="wz-tb">Level on points</label><select id="wz-tb" name="tiebreak">${opt("goal_difference", "Goal difference first", st.tiebreak)}${opt("head_to_head", "Head-to-head first", st.tiebreak)}</select></div></div>` : ""}
      </div>`;
    if (st.step === 3) {
      const teams = pool();
      return `
      <h3>How many teams?</h3>
      <div class="wz-count"><button type="button" class="round-btn" data-count="-1" aria-label="One team fewer">−</button><b>${st.count}</b><button type="button" class="round-btn" data-count="1" aria-label="One more team">+</button>
        <span class="muted small">${matchesCount()} matches in total</span></div>
      ${st.format === "groups" ? `<div class="row two" style="margin:.6rem 0"><div class="field"><label for="wz-groups">Groups</label><select id="wz-groups" name="groups">${groupOptions().map((g) => opt(g, `${g} groups (${GROUP_LETTERS.slice(0, g).join(", ")})`, st.groups)).join("")}</select></div>
        <div class="field"><label for="wz-adv">Go through from each group</label><select id="wz-adv" name="advance">${opt(1, "The winner", st.advance)}${opt(2, "Top 2", st.advance)}</select></div></div>` : ""}
      <div class="wz-picked"><span>Picked <b>${st.teamIds.length}</b> of ${st.count}</span>
        <span class="tools"><button type="button" class="btn small" data-pick-random>Pick at random</button><button type="button" class="btn small" data-pick-none>Clear</button></span></div>
      ${teams.length ? `<ul class="wz-teams">${teams.map((t) => `<li><label class="check"><input type="checkbox" data-team-pick="${t.id}" ${st.teamIds.includes(t.id) ? "checked" : ""}> ${crest(t, 26)} ${esc(t.name)}</label></li>`).join("")}</ul>`
        : `<p class="muted">No ${st.gender === "mixed" ? "" : GENDERS[st.gender].toLowerCase() + "'s "}teams yet. Add them below.</p>`}
      <details class="fold" ${teams.length < st.count ? "open" : ""}><summary>Need more teams? Add them here</summary>
        <div class="field"><label for="wz-new" class="sr-only">New teams</label><textarea id="wz-new" style="min-height:90px" placeholder="One team per line&#10;9A ${st.gender === "girls" ? "Girls" : "Boys"}&#10;9B ${st.gender === "girls" ? "Girls" : "Boys"}"></textarea></div>
        <button type="button" class="btn small" data-create-teams>Add teams</button><p class="hint">They get a colour each; you can add players later in Teams.</p></details>`;
    }
    if (st.step === 4) {
      const max = maxSeeded();
      return `
      <h3>The draw</h3>
      ${max ? `<details class="fold" ${st.seeded.length ? "open" : ""}><summary>Keep the strongest teams apart (pots)</summary>
        <p class="muted small" style="margin:.2rem 0 .5rem">Tick up to ${max} strong team${max === 1 ? "" : "s"}. ${st.format === "groups" ? "Each goes into a different group." : "They're placed so they can't meet until late in the knockout."}</p>
        <ul class="wz-teams small">${st.teamIds.map((id) => { const t = data.teamById.get(id); return `<li><label class="check"><input type="checkbox" data-seed="${id}" ${st.seeded.includes(id) ? "checked" : ""}> ${crest(t, 22)} ${esc(t?.name ?? "")}</label></li>`; }).join("")}</ul></details>` : ""}
      <div class="wz-draw">${st.draw ? "" : `<p class="muted">Press the button to draw the teams at random.</p>`}</div>
      <div class="form-actions" style="margin-top:.6rem"><button type="button" class="btn ${st.draw ? "" : "primary"}" data-do-draw>🎲 ${st.draw ? "Draw again" : "Do the draw"}</button></div>`;
    }
    const n = matchesCount();
    return `
      <h3>When do they play?</h3>
      <div class="row three"><div class="field"><label for="wz-date">First match day</label><input id="wz-date" name="date" type="date" value="${st.date}"></div>
        <div class="field"><label for="wz-time">First kick-off</label><input id="wz-time" name="time" type="time" value="${st.time}"></div>
        <div class="field"><label for="wz-days">Days between rounds</label><input id="wz-days" name="days" type="number" min="1" max="30" value="${st.days}"></div></div>
      <div class="row two" style="margin-top:.8rem">${st.format !== "knockout" ? `<div class="field"><label for="wz-per">Matches per day</label><input id="wz-per" name="perDay" type="number" min="1" max="20" value="${st.perDay}">
          <small class="hint">With one field, 2 a day (1 h 30 min apart) spreads a matchday over several days.</small></div>` : ""}
        <div class="field"><label for="wz-venue">Field</label><input id="wz-venue" name="venue" maxlength="80" value="${esc(st.venue)}"></div></div>
      <div class="wz-summary">
        <b>${esc(st.name || (st.gender === "girls" ? "Girls Inter-class Cup" : "Inter-class Cup"))}</b>
        <span>${GENDERS[st.gender]} · ${FORMATS[st.format]} · ${st.count} teams · about ${n} matches</span>
        <span>${st.format === "groups" ? `${st.groups} groups, ${st.advance === 1 ? "winners" : "top 2"} go through · ` : ""}${st.format !== "league" ? `${st.koLegs === 2 ? "two-leg" : "one-match"} knockouts${st.thirdPlace ? " · third-place match" : ""}` : `${st.legs === 2 ? "home and away" : "everyone once"}`}</span>
        <span class="muted small">Members get a notification that the draw is out. Everything can still be changed match by match.</span>
      </div>`;
  };

  const draw = () => {
    player?.stop();
    dlg.innerHTML = `<form class="wz-form" novalidate>
      <div class="dialog-head"><h2>🏆 New tournament</h2><button type="button" class="icon-btn" data-close aria-label="Close">${icon("x")}</button></div>
      <ol class="wz-steps">${STEPS.map((x, i) => `<li class="${i + 1 === st.step ? "now" : i + 1 < st.step ? "done" : ""}"><i>${i + 1 < st.step ? "✓" : i + 1}</i><span>${x}</span></li>`).join("")}</ol>
      <div class="wz-body">${stepHTML()}</div>
      <div class="form-error hidden" role="alert"></div>
      <div class="form-actions wz-nav">${st.step > 1 ? `<button type="button" class="btn" data-back>Back</button>` : ""}<span></span>
        <button type="submit" class="btn primary">${st.step === 5 ? "Create tournament" : "Next"}</button></div></form>`;
    if (st.step === 4 && st.draw) {
      const fake = { id: 0, format: st.format };
      player = playDraw($(".wz-draw", dlg), data, fake, st.draw, { speed: st.drawAnimated ? 0 : 450 });
      if (st.drawAnimated) player.skip();
      st.drawAnimated = true;
    }
  };
  const err = (m) => { const b = $(".form-error", dlg); b.textContent = m; b.classList.toggle("hidden", !m); };
  const readStep = () => {
    const f = $(".wz-form", dlg);
    const val = (n) => f.elements[n]?.value;
    if (st.step === 1) { st.gender = val("gender") ?? st.gender; st.name = val("name")?.trim() ?? ""; st.season = val("season")?.trim() ?? ""; }
    if (st.step === 2) {
      st.format = val("format") ?? st.format; if (val("legs")) st.legs = Number(val("legs")); if (val("koLegs")) st.koLegs = Number(val("koLegs"));
      if (f.elements.thirdPlace) st.thirdPlace = f.elements.thirdPlace.checked;
      if (val("pw") != null) { st.pw = Number(val("pw")); st.pd = Number(val("pd")); st.tiebreak = val("tiebreak"); }
    }
    if (st.step === 3 && val("groups")) { st.groups = Number(val("groups")); st.advance = Number(val("advance")); }
    if (st.step === 5) { st.date = val("date"); st.time = val("time"); st.days = Number(val("days")) || 7; st.perDay = Number(val("perDay") ?? 0) || 0; st.venue = val("venue")?.trim() ?? ""; }
  };
  draw();

  dlg.addEventListener("change", (e) => {
    if (["gender", "format", "legs", "koLegs", "groups", "advance"].includes(e.target.name) || e.target.name === "thirdPlace") {
      const before = st.gender;
      readStep();
      if (st.gender !== before) { st.teamIds = []; st.seeded = []; st.draw = null; }
      if (e.target.name === "format" || e.target.name === "groups" || e.target.name === "advance") { st.draw = null; st.count = Math.max(st.count, minTeams()); if (st.format === "groups" && !groupOptions().includes(st.groups)) st.groups = 2; }
      draw();
    }
    const tp = e.target.closest("[data-team-pick]");
    if (tp) {
      const id = Number(tp.dataset.teamPick);
      if (tp.checked) { if (st.teamIds.length >= st.count) { tp.checked = false; return err(`You chose ${st.count} teams. Raise the number to add more.`); } st.teamIds.push(id); }
      else st.teamIds = st.teamIds.filter((x) => x !== id);
      st.seeded = st.seeded.filter((x) => st.teamIds.includes(x)); st.draw = null; err(""); draw();
    }
    const sd = e.target.closest("[data-seed]");
    if (sd) {
      const id = Number(sd.dataset.seed);
      if (sd.checked) { if (st.seeded.length >= maxSeeded()) { sd.checked = false; return err(`Up to ${maxSeeded()} strong teams.`); } st.seeded.push(id); }
      else st.seeded = st.seeded.filter((x) => x !== id);
      st.draw = null; err(""); draw();
    }
  });
  dlg.addEventListener("click", async (e) => {
    if (e.target.closest("[data-close]")) return dlg.close();
    if (e.target.closest("[data-back]")) { readStep(); st.step--; err(""); return draw(); }
    const c = e.target.closest("[data-count]");
    if (c) {
      st.count = Math.max(minTeams(), Math.min(32, st.count + Number(c.dataset.count)));
      if (st.teamIds.length > st.count) st.teamIds = st.teamIds.slice(0, st.count);
      if (st.format === "groups" && !groupOptions().includes(st.groups)) st.groups = groupOptions().at(-1) ?? 2;
      st.draw = null; return draw();
    }
    if (e.target.closest("[data-pick-random]")) {
      const ids = pool().map((t) => t.id).sort(() => Math.random() - 0.5).slice(0, st.count);
      st.teamIds = ids; st.draw = null; return draw();
    }
    if (e.target.closest("[data-pick-none]")) { st.teamIds = []; st.seeded = []; st.draw = null; return draw(); }
    const ct = e.target.closest("[data-create-teams]");
    if (ct) {
      const names = $("#wz-new", dlg).value.split("\n").map((x) => x.trim()).filter((x) => x.length >= 2);
      if (!names.length) return err("Write at least one team name.");
      const used = new Set(data.teams.map((t) => t.color));
      const rows = names.map((name, i) => ({ club_id: club.id, name, short_name: autoShort(name), gender: st.gender === "mixed" ? "mixed" : st.gender,
        color: KIT.find((k) => !used.has(k) && (used.add(k) || true)) ?? KIT[i % KIT.length], color2: "#ffffff" }));
      await busy(ct, async () => {
        const { data: made, error } = await sb.from("sport_teams").insert(rows).select("*");
        if (error) return err("Could not add the teams.");
        await loadFootballAdmin();
        (made ?? []).forEach((t) => { if (st.teamIds.length < st.count) st.teamIds.push(t.id); });
        if (st.teamIds.length > st.count) st.count = st.teamIds.length;
        toast(`${rows.length} team${rows.length === 1 ? "" : "s"} added`); draw();
      });
    }
    if (e.target.closest("[data-do-draw]")) {
      st.draw = st.format === "groups" ? drawGroups(st.teamIds, st.groups, st.seeded) : st.format === "knockout" ? drawKnockout(st.teamIds, st.seeded) : drawLeague(st.teamIds);
      st.drawAnimated = false; err(""); draw();
    }
  });
  dlg.addEventListener("submit", async (e) => {
    e.preventDefault();
    readStep(); err("");
    if (st.step === 3) {
      if (st.count < minTeams()) return err(`This format needs at least ${minTeams()} teams.`);
      if (st.teamIds.length !== st.count) return err(`Pick ${st.count} teams (you have ${st.teamIds.length}), or change the number.`);
      if (st.format === "groups" && st.groups * st.advance < 2) return err("At least 2 teams must go through to the knockout.");
    }
    if (st.step === 4 && !st.draw) return err("Do the draw first.");
    if (st.step < 5) { st.step++; return draw(); }
    if (!st.date || !st.time) return err("Choose the first day and kick-off time.");
    await busy(e.submitter, async () => {
      const name = st.name || (st.gender === "girls" ? "Girls Inter-class Cup" : "Inter-class Cup");
      const settings = { advance: st.advance, groups: st.groups, days: st.days, time: st.time, perDay: st.perDay, venue: st.venue, legs: st.legs };
      const { data: comp, error } = await sb.from("sport_competitions").insert({
        club_id: club.id, name, season: st.season, gender: st.gender, format: st.format, points_win: st.pw, points_draw: st.pd, points_loss: st.pl, tiebreak: st.tiebreak,
        status: "running", ko_legs: st.format === "league" ? 1 : st.koLegs, third_place: st.format !== "league" && st.thirdPlace, settings, draw: st.draw, draw_at: new Date().toISOString(),
      }).select("*").single();
      if (error) return err("Could not create the tournament.");
      const groupOf = new Map(st.draw.map((d) => [d.team_id, st.format === "groups" ? d.label : ""]));
      const { error: e2 } = await sb.from("sport_competition_teams").insert(st.teamIds.map((id) => ({ competition_id: comp.id, team_id: id, group_name: groupOf.get(id) ?? "", adjust_points: 0 })));
      if (e2) return err("Could not add the teams.");
      const start = addisMoment(st.date, st.time), order = [...st.draw].sort((a, b) => a.order - b.order).map((d) => d.team_id);
      let rows;
      if (st.format === "knockout") rows = bracketRows(order, { clubId: club.id, compId: comp.id, start, days: st.days, venue: st.venue, legs: st.koLegs, thirdPlace: st.thirdPlace });
      else if (st.format === "league") rows = leagueRows({ clubId: club.id, compId: comp.id, groups: [["", order]], legs: st.legs, start, days: st.days, perDay: st.perDay, venue: st.venue });
      else {
        const gs = GROUP_LETTERS.slice(0, st.groups).map((g) => [g, st.draw.filter((d) => d.label === g).sort((a, b) => a.order - b.order).map((d) => d.team_id)]);
        rows = leagueRows({ clubId: club.id, compId: comp.id, groups: gs, legs: st.legs, start, days: st.days, perDay: st.perDay, venue: st.venue, kind: "group" });
      }
      const { error: e3 } = await sb.from("sport_matches").insert(rows);
      if (e3) return err("The tournament was created, but the matches could not be made. Use Make fixtures.");
      dlg.close();
      toast(`🏆 ${name} is ready: ${rows.length} matches. Members can watch the draw.`);
      fbTab = "matches"; matchFilter = String(comp.id); loadFootballAdmin();
    });
  });
}
