// Sport Club, team managers: a normal student account the sport admin chose
// for a team. Only the manager sends the line-up (until kick-off) and marks
// who is injured. The rules are in supabase/sql/19_adjustments.sql.
import { sb, $, $$, esc, toast, busy, showError, emptyHTML } from "./core.js";
import { must, act, dbMessage, headHTML, formDialog } from "./kit.js";
import { loadFootball, crest, dayLabel, timeLabel, matchPhase, PHASE_TEXT, FORMATION_PRESETS, parseFormation, pitchHTML, toScreen, fromScreen } from "./sport.js";

let teamId = null, matchId = null;
export async function showMyTeam(box, { club }) {
  box.innerHTML = `<div class="skel" style="height:260px"></div>`;
  let data, mine;
  try { [data, mine] = await Promise.all([loadFootball(club.id), must(sb.rpc("my_teams", { cid: club.id }))]); }
  catch (err) { return showError(err, "Could not load your team."); }
  const teams = (mine ?? []).map((x) => data.teamById.get(Number(x?.my_teams ?? x))).filter(Boolean);
  if (!teams.length) { box.innerHTML = `${headHTML("My team", "For the manager of a team.")}<div class="panel">${emptyHTML("You don't manage a team. The sport admin chooses each team's manager.")}</div>`; return; }
  if (!teams.some((t) => t.id === teamId)) { teamId = teams[0].id; matchId = null; }
  const S = { sent: [], players: new Map(), formation: "4-4-2", from: "" };      // the line-up on the screen

  const team = () => data.teamById.get(teamId);
  const squad = () => data.players.filter((p) => p.team_id === teamId).sort((a, b) => (a.number ?? 99) - (b.number ?? 99));
  const games = () => data.matches.filter((m) => (m.home_team_id === teamId || m.away_team_id === teamId) && ["before", "playing", "waiting"].includes(matchPhase(m)) && m.kickoff)
    .sort((a, b) => (a.kickoff < b.kickoff ? -1 : 1));
  const match = () => games().find((m) => m.id === matchId);
  const other = (m) => data.teamById.get(m.home_team_id === teamId ? m.away_team_id : m.home_team_id);

  // Opens the line-up that was sent; without one it starts from the last match.
  const loadLineup = async () => {
    S.players = new Map(); S.formation = "4-4-2"; S.from = "";
    const { data: sent } = await sb.from("sport_lineups_sent").select("*").eq("team_id", teamId).order("sent_at", { ascending: false });
    S.sent = sent ?? [];
    if (!matchId) return;
    const row = S.sent.find((s) => s.match_id === matchId) ?? S.sent.find((s) => s.match_id !== matchId);
    if (!row) return;
    const { data: rows } = await sb.from("sport_lineups").select("player_id, starter, captain, x, y").eq("match_id", row.match_id).eq("team_id", teamId);
    const here = new Set(squad().map((p) => p.id));
    S.players = new Map((rows ?? []).filter((r) => here.has(r.player_id)).map((r) => [r.player_id, { starter: r.starter, captain: r.captain, x: r.x == null ? null : Number(r.x), y: r.y == null ? null : Number(r.y) }]));
    S.formation = row.formation;
    if (row.match_id !== matchId) S.from = "This is your last line-up. Change what you need, then send it.";
  };
  const pickMatch = async (id) => { matchId = id ?? (games().find((m) => matchPhase(m) === "before") ?? games()[0])?.id ?? null; await loadLineup(); };

  const lineupHTML = () => {
    const m = match(), t = team();
    if (!m) return `<section class="panel"><h3 style="margin-top:0">Line-up</h3>${emptyHTML("No match is planned for your team yet. You get a notification a day before kick-off if the line-up is missing.")}</section>`;
    const sent = S.sent.find((s) => s.match_id === m.id), locked = matchPhase(m) !== "before";
    if (locked) return `<section class="panel"><h3 style="margin-top:0">${esc(other(m)?.name ?? "To be decided")}</h3><p class="mh-now">${PHASE_TEXT[matchPhase(m)]}</p>
      <p class="muted">${sent ? "Your line-up is locked and everyone can see it." : "You didn't send a line-up. The match page says “Line-up not available”."}</p></section>`;
    const sq = squad(), starters = [...S.players.values()].filter((x) => x.starter).length, needed = parseFormation(S.formation).reduce((a, b) => a + b, 1);
    const rows = [...S.players].map(([player_id, s]) => ({ match_id: m.id, player_id, team_id: t.id, ...s, injured: data.playerById.get(player_id)?.status === "injured" }));
    return `<section class="panel" id="lu-panel">
      <div class="panel-head"><h3 style="margin:0">Line-up for ${esc(other(m)?.name ?? "To be decided")}</h3><span class="chip ${sent ? "ok" : "pending"}">${sent ? "Sent" : "Not sent"}</span></div>
      <p class="muted small">Only you can make this line-up. You can change it until kick-off (${dayLabel(m.kickoff)}, ${timeLabel(m.kickoff)}). Then it locks and everyone sees it.</p>
      ${S.from ? `<p class="hint">${S.from}</p>` : ""}
      <div class="lu-grid"><div>
        <div class="field"><label for="lu-form">Formation</label><input id="lu-form" value="${esc(S.formation)}" maxlength="12" placeholder="4-4-2">
          <div class="qa-suggest">${FORMATION_PRESETS.map((f) => `<button type="button" class="chip-btn" data-formation="${f}">${f}</button>`).join("")}</div></div>
        <p class="hint">${starters} starting${starters !== needed ? ` · this formation needs ${needed}` : ""}. Drag players on the pitch to place them.</p>
        <ul class="lu-list">${sq.length ? sq.map((p) => {
          const s = S.players.get(p.id), v = s ? (s.starter ? "start" : "bench") : "";
          return `<li class="${v}"><span class="bench-no" style="--c1:${esc(t.color)};--c2:${esc(t.color2)}">${p.number ?? ""}</span>
            <span class="lu-name"><b>${esc(p.name)}</b><small>${p.position}${p.status === "injured" ? ` · <span class="st-chip bad">Injured</span>` : ""}</small></span>
            <span class="lu-pick" role="radiogroup" aria-label="${esc(p.name)}">${[["start", "Start"], ["bench", "Bench"], ["", "—"]].map(([k, l]) => `<button type="button" data-lu="${p.id}" data-v="${k}" class="${v === k ? "on" : ""}" ${k ? "" : `aria-label="Not playing"`}>${l}</button>`).join("")}</span>
            <button type="button" class="lu-cap ${s?.captain ? "on" : ""}" data-cap="${p.id}" title="Captain" aria-label="Captain" ${s ? "" : "disabled"}>C</button></li>`;
        }).join("") : `<li class="muted">This team has no players yet. The sport admin adds them.</li>`}</ul></div>
        <div>${pitchHTML({ match: { ...m, home_formation: S.formation, away_formation: S.formation, motm_player_id: null }, home: t, away: t, lineups: rows, players: sq, editSide: "home", only: "home" })}</div></div>
      <div class="form-error hidden" role="alert"></div>
      <div class="form-actions"><button type="button" class="btn primary" data-send ${sq.length ? "" : "disabled"}>${sent ? "Send the change" : "Send line-up"}</button><button type="button" class="btn" data-reset-pos>Reset positions</button></div></section>`;
  };
  const draw = () => {
    const t = team(), gs = games();
    box.innerHTML = `${headHTML("My team", `You are the manager of ${esc(t.name)}.`)}
      ${teams.length > 1 ? `<div class="tabs-pill k-pills" role="tablist" aria-label="Team">${teams.map((x) => `<button type="button" data-team="${x.id}" class="${x.id === teamId ? "active" : ""}">${esc(x.name)}</button>`).join("")}</div>` : ""}
      ${gs.length ? `<div class="mgr-games">${gs.map((m) => `<button type="button" class="${m.id === matchId ? "on" : ""}" data-game="${m.id}">${crest(other(m), 30)}<span><b>${esc(other(m)?.name ?? "To be decided")}</b><small>${dayLabel(m.kickoff)}, ${timeLabel(m.kickoff)}</small></span>
        <span class="chip ${S.sent.some((s) => s.match_id === m.id) ? "ok" : matchPhase(m) === "before" ? "pending" : "off"}">${S.sent.some((s) => s.match_id === m.id) ? "Sent" : matchPhase(m) === "before" ? "Not sent" : "Not available"}</span></button>`).join("")}</div>` : ""}
      ${lineupHTML()}
      <section class="panel"><h3 style="margin-top:0">Injured or fit</h3><p class="muted small">You can still pick an injured player. Everyone sees the injured mark in the line-up.</p>
        <div class="list">${squad().map((p) => `<div class="row-item"><span class="bench-no" style="--c1:${esc(t.color)};--c2:${esc(t.color2)}">${p.number ?? ""}</span>
          <div class="who-col"><strong>${esc(p.name)}</strong><span>${p.status === "injured" ? `<span class="st-chip bad">Injured</span>${p.status_note ? ` ${esc(p.status_note)}` : ""}` : "Fit"}</span></div>
          <div class="actions"><button type="button" class="btn small ${p.status === "injured" ? "primary" : ""}" data-fit="${p.id}">${p.status === "injured" ? "Fit again" : "Injured"}</button></div></div>`).join("") || emptyHTML("No players yet.")}</div></section>`;
    wireDrag();
  };

  // Drag players on the pitch (finger, mouse, or arrow keys when focused).
  const wireDrag = () => {
    const pitch = $("[data-pitch]", box); if (!pitch) return;
    const place = (el, x, y) => {
      const s = S.players.get(Number(el.dataset.pl));
      s.x = Math.round(x * 10) / 10; s.y = Math.round(y * 10) / 10;
      const p = toScreen("home", s.x, s.y); el.style.left = `${p.sx}%`; el.style.top = `${p.sy}%`;
    };
    $$(".pl.drag", pitch).forEach((el) => {
      el.addEventListener("pointerdown", (e) => {
        e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add("dragging");
        const move = (ev) => { const r = pitch.getBoundingClientRect(), t = fromScreen("home", ((ev.clientX - r.left) / r.width) * 100, ((ev.clientY - r.top) / r.height) * 100); place(el, t.x, t.y); };
        const up = () => { el.classList.remove("dragging"); el.removeEventListener("pointermove", move); };
        el.addEventListener("pointermove", move); el.addEventListener("pointerup", up, { once: true }); el.addEventListener("pointercancel", up, { once: true });
      });
      el.addEventListener("keydown", (e) => {
        const d = { ArrowLeft: [-2, 0], ArrowRight: [2, 0], ArrowUp: [0, -1.5], ArrowDown: [0, 1.5] }[e.key]; if (!d) return;
        e.preventDefault();
        const t = fromScreen("home", parseFloat(el.style.left) + d[0], parseFloat(el.style.top) + d[1]); place(el, t.x, t.y);
      });
    });
  };
  const clearSpots = () => S.players.forEach((s) => { s.x = null; s.y = null; });

  box.onclick = async (e) => {
    const t = (s) => e.target.closest(s);
    if (t("[data-team]")) { teamId = Number(t("[data-team]").dataset.team); await pickMatch(); return draw(); }
    if (t("[data-game]")) { await pickMatch(Number(t("[data-game]").dataset.game)); draw(); $("#lu-panel", box)?.scrollIntoView({ block: "start", behavior: "smooth" }); return; }
    if (t("[data-lu]")) {
      const id = Number(t("[data-lu]").dataset.lu), v = t("[data-lu]").dataset.v;
      if (!v) S.players.delete(id); else S.players.set(id, { captain: false, ...(S.players.get(id) ?? {}), starter: v === "start", x: null, y: null });
      return draw();
    }
    if (t("[data-cap]")) { const s = S.players.get(Number(t("[data-cap]").dataset.cap)), was = s?.captain; S.players.forEach((x) => { x.captain = false; }); if (s) s.captain = !was; return draw(); }
    if (t("[data-formation]")) { S.formation = t("[data-formation]").dataset.formation; clearSpots(); return draw(); }
    if (t("[data-reset-pos]")) { clearSpots(); return draw(); }
    if (t("[data-send]")) {
      const err = $("#lu-panel .form-error", box), say = (m) => { err.textContent = m; err.classList.toggle("hidden", !m); };
      const f = $("#lu-form", box).value.trim(); say("");
      if (!/^\d(-\d){1,4}$/.test(f)) return say("Write the formation like 4-4-2.");
      if (![...S.players.values()].some((s) => s.starter)) return say("Choose the players who start.");
      return busy(t("[data-send]"), async () => {
        const { error } = await sb.rpc("lineup_send", { mid: matchId, tid: teamId, p_formation: f, p_players: [...S.players].map(([id, s]) => ({ id, starter: !!s.starter, captain: !!s.captain, x: s.starter ? s.x ?? null : null, y: s.starter ? s.y ?? null : null })) });
        if (error) return say(dbMessage(error, "Could not send the line-up."));
        await loadLineup(); draw(); toast("Line-up sent. Others see it from kick-off.");
      });
    }
    if (t("[data-fit]")) {
      const p = data.playerById.get(Number(t("[data-fit]").dataset.fit)), hurt = p.status !== "injured";
      const save = async (note) => { await must(sb.rpc("player_fit", { pid: p.id, p_injured: hurt, p_note: note })); p.status = hurt ? "injured" : "available"; p.status_note = note; toast(hurt ? `${p.name} is marked injured` : `${p.name} is fit again`); draw(); };
      if (!hurt) return act(t("[data-fit]"), () => save(""));
      return formDialog({ title: `${p.name} is injured`, submitLabel: "Mark injured", fields: [{ name: "note", label: "What happened?", max: 120, placeholder: "Ankle, back next week", hint: "Everyone sees this on the team page." }], onSubmit: (v) => save(v.note) });
    }
  };
  box.onchange = (e) => { if (e.target.id === "lu-form" && /^\d(-\d){1,4}$/.test(e.target.value.trim())) { S.formation = e.target.value.trim(); clearSpots(); draw(); } };
  await pickMatch(match() ? matchId : null);
  draw();
}
