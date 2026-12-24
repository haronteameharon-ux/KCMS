// The 3D campus, used to say WHERE a problem is. You tap a place, a pin drops
// there, and "Report a problem here" opens the form (see trace.js).
// Used by the Trace it tab, the Trace it page and the Health admin.
import { THREE, buildCampus, BOARD } from "./campus-model.js";
import { MapControls } from "https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/controls/MapControls.js/+esm";

const SVG = (d, w = 20) => `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICO = {
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  top: '<path d="m3.5 8 8.5-4 8.5 4-8.5 4zM3.5 12.5 12 16.5l8.5-4M3.5 16.5 12 20.5l8.5-4"/>',
  names: '<path d="M4 5.5h7l9 9-6.5 6-9.5-9z"/><circle cx="8.5" cy="9.5" r="1.2" fill="currentColor"/>',
  home: '<path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/>',
};
const PIN = `<svg width="40" height="50" viewBox="0 0 40 50" aria-hidden="true"><path d="M20 1.5C9.8 1.5 2 9.2 2 19c0 12.4 18 29 18 29s18-16.6 18-29C38 9.2 30.2 1.5 20 1.5z" fill="#b3142a" stroke="#fffaf9" stroke-width="3"/><circle cx="20" cy="19" r="6.4" fill="#fffaf9"/></svg>`;

const CSS = `
.cv { position: relative; overflow: hidden; width: 100%; height: 100%; background: #f1ece2; border-radius: inherit; isolation: isolate;
  --cv-card: rgba(255,253,251,.95); --cv-ink: var(--text, #2f221d); --cv-muted: var(--muted, #7f6a61); --cv-accent: var(--crimson, #b3142a); --cv-dark: #3d1f16;
  color: var(--cv-ink); -webkit-user-select: none; user-select: none; }
.cv canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; touch-action: none; outline: none; }
.cv.can-pin canvas { cursor: crosshair; }
.cv-card { background: var(--cv-card); border-radius: 18px; box-shadow: 0 1px 2px rgba(61,31,22,.08), 0 10px 28px -8px rgba(61,31,22,.28); }
.cv [hidden] { display: none !important; }
.cv button:focus-visible, .cv input:focus-visible, .cv canvas:focus-visible { outline: 2px solid var(--cv-accent); outline-offset: 2px; } .cv canvas:focus-visible { outline-offset: -3px; }

.cv-labels { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
.cv-label, .cv-mark, .cv-pin { position: absolute; left: 0; top: 0; pointer-events: auto; cursor: pointer; font-family: inherit; border: 0; will-change: transform; }
.cv-label { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; font-size: 12.5px; font-weight: 650; line-height: 1.2; color: var(--cv-ink); background: rgba(255,253,251,.95); padding: 5px 10px 5px 8px; border-radius: 99px; box-shadow: 0 1px 2px rgba(61,31,22,.14), 0 5px 14px -5px rgba(61,31,22,.45); transition: opacity .18s; }
.cv-label i { width: 8px; height: 8px; border-radius: 50%; background: var(--sw, #b3142a); flex: none; }
.cv-label::after { content: ""; position: absolute; left: 50%; top: 100%; width: 2px; height: 9px; margin-left: -1px; background: linear-gradient(rgba(255,253,251,.95), rgba(255,253,251,.25)); }
.cv-label.minor { font-size: 11.5px; font-weight: 600; padding: 4px 9px 4px 7px; }
.cv-label.icon { padding: 3px 8px; background: #e8f1f4; } .cv-label.icon i { display: none; } .cv-label.icon.far span { display: none; }
.cv-label.hide, .cv.no-labels .cv-label { opacity: 0; pointer-events: none; }
.cv-mark { width: 38px; height: 38px; border-radius: 50%; background: #fff; font-size: 19px; line-height: 38px; text-align: center; padding: 0; box-shadow: 0 0 0 3px var(--mk, #b3142a), 0 4px 12px rgba(61,31,22,.3); }
.cv-mark::after { content: ""; position: absolute; left: 50%; bottom: -9px; transform: translateX(-50%); border-left: 6px solid transparent; border-right: 6px solid transparent; border-top: 8px solid var(--mk, #b3142a); }
.cv-mark b { position: absolute; right: -6px; top: -6px; min-width: 19px; height: 19px; border-radius: 10px; background: var(--cv-dark); color: #fff; font-size: 11px; line-height: 19px; padding: 0 5px; font-weight: 700; } .cv-mark b:empty { display: none; }
.cv-mark.on { box-shadow: 0 0 0 4px var(--cv-dark), 0 6px 16px rgba(61,31,22,.35); z-index: 1; animation: cv-hop .5s ease-in-out 3 alternate; }
.cv-pin { pointer-events: none; z-index: 2; width: 40px; height: 50px; filter: drop-shadow(0 7px 6px rgba(47,21,14,.4)); } .cv-pin svg { display: block; } .cv-pin.drop svg { animation: cv-drop .38s cubic-bezier(.3,1.5,.5,1); }
@keyframes cv-hop { to { margin-top: -9px; } } @keyframes cv-drop { from { transform: translateY(-46px); opacity: 0; } }

.cv-tools { position: absolute; left: 12px; top: 12px; display: flex; gap: 2px; padding: 5px; }
.cv-tools button { display: inline-flex; align-items: center; gap: 7px; font: inherit; font-size: 13px; font-weight: 650; border: 0; background: transparent; color: var(--cv-ink); padding: 0 12px; border-radius: 13px; cursor: pointer; white-space: nowrap; min-height: 40px; transition: background .18s, color .18s, transform .12s; }
.cv-tools button:hover { background: rgba(61,31,22,.07); } .cv-tools button:active { transform: scale(.95); } .cv-tools svg { flex: none; }
.cv-tools button[aria-pressed="true"] { background: var(--cv-dark); color: #fff; }

.cv-side { position: absolute; right: 12px; top: 12px; bottom: 12px; width: 236px; display: flex; flex-direction: column; overflow: hidden; }
.cv-find { display: flex; align-items: center; gap: 9px; padding: 0 14px; min-height: 48px; color: var(--cv-accent); border-bottom: 1px solid rgba(61,31,22,.1); flex: none; }
.cv-find input { flex: 1; min-width: 0; border: 0; background: none; font: inherit; font-size: 14.5px; color: var(--cv-ink); min-height: 44px; padding: 0; outline: none; box-shadow: none !important; } .cv-find input::placeholder { color: var(--cv-muted); opacity: 1; }
.cv-places { overflow-y: auto; padding: 6px; flex: 1; scrollbar-width: thin; }
.cv-chip { display: flex; align-items: center; gap: 10px; width: 100%; text-align: left; font: inherit; font-size: 13.5px; font-weight: 550; color: var(--cv-ink); background: none; border: 0; padding: 9px 10px; border-radius: 12px; cursor: pointer; transition: background .15s; }
.cv-chip:hover { background: rgba(61,31,22,.06); } .cv-chip i { width: 9px; height: 9px; border-radius: 50%; flex-shrink: 0; background: var(--sw); }
.cv-chip.on { background: var(--cv-dark); color: #fff; } .cv-none { padding: 10px; font-size: 13px; color: var(--cv-muted); }

.cv-spot { position: absolute; left: 12px; bottom: 12px; width: min(340px, calc(100% - 24px)); padding: 15px 16px 16px; animation: cv-up .28s cubic-bezier(.2,.8,.2,1); z-index: 3; }
@keyframes cv-up { from { transform: translateY(18px); opacity: 0; } }
.cv-spot h3 { font-family: var(--display, inherit); font-size: 20px; line-height: 1.15; margin: 0 38px 0 0; font-weight: 650; letter-spacing: -.01em; }
.cv-spot p { margin: 5px 0 0; font-size: 13.5px; line-height: 1.4; color: var(--cv-muted); }
.cv-spot .cv-x { position: absolute; right: 7px; top: 7px; width: 42px; height: 42px; border: 0; background: none; font-size: 23px; line-height: 1; color: var(--cv-muted); cursor: pointer; border-radius: 12px; }
.cv-go { width: 100%; margin-top: 12px; min-height: 48px; border: 0; border-radius: 99px; background: var(--cv-accent); color: #fff; font: inherit; font-size: 15px; font-weight: 700; cursor: pointer; transition: background .18s, transform .12s; } .cv-go:hover { background: #8f0f21; } .cv-go:active { transform: scale(.975); }
.cv-hint { position: absolute; left: 50%; bottom: 18px; transform: translateX(-50%); padding: 11px 18px; border-radius: 999px; background: rgba(61,31,22,.9); color: #fff; font-size: 14px; font-weight: 650; white-space: nowrap; pointer-events: none; }

.cv-loading { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 14px; font-size: 15px; font-weight: 600; color: var(--cv-muted); z-index: 4; background: #f1ece2; transition: opacity .4s; } .cv-loading.gone { opacity: 0; pointer-events: none; }
.cv-loading i { width: 30px; height: 30px; border-radius: 50%; border: 3px solid #f0d5d3; border-top-color: var(--cv-accent); animation: cv-spin .8s linear infinite; } @keyframes cv-spin { to { transform: rotate(360deg); } }

.cv.narrow .cv-tools { left: auto; right: 10px; top: 10px; flex-direction: column; } .cv.narrow .cv-tools button { width: 44px; min-height: 44px; padding: 0; justify-content: center; } .cv.narrow .cv-tools span { display: none; }
.cv.narrow .cv-side { left: 10px; right: 66px; top: 10px; bottom: auto; width: auto; } .cv.narrow .cv-find { border-bottom: 0; } .cv.narrow .cv-places { display: none; } .cv.narrow.finding .cv-places { display: block; max-height: min(46vh, 300px); border-top: 1px solid rgba(61,31,22,.1); } .cv.narrow.finding .cv-side { z-index: 5; }
.cv.narrow .cv-spot { left: 10px; right: 10px; bottom: 10px; width: auto; }
@media (prefers-reduced-motion: reduce) { .cv *, .cv *::before, .cv *::after { animation: none !important; transition: none !important; } }
`;
let cssAdded = false;

// opts.onSpot(spot)     someone pressed "Report a problem here". Leave it out for
//                       people who can only look.
// opts.onMarker(marks)  someone tapped a pin (several when they sit on one spot).
export function mountCampus(el, opts = {}) {
  const { onSpot = null, onMarker = null } = opts;
  if (!cssAdded) { const s = document.createElement("style"); s.textContent = CSS; document.head.appendChild(s); cssAdded = true; }

  el.innerHTML = `
    <div class="cv ${onSpot ? "can-pin" : ""}">
      <canvas tabindex="0" aria-label="3D model of the campus. ${onSpot ? "Tap a place to report a problem there, or press Enter to choose the middle of the map. " : ""}Drag to move, pinch or scroll to zoom, arrow keys move the map."></canvas>
      <div class="cv-labels"></div>
      <div class="cv-card cv-tools" role="toolbar" aria-label="Map view">
        <button type="button" data-v="top" aria-pressed="false" title="Straight from above">${SVG(ICO.top)}<span>Top view</span></button>
        <button type="button" data-v="labels" aria-pressed="true" title="Show or hide the names">${SVG(ICO.names)}<span>Names</span></button>
        <button type="button" data-v="home" title="Back to the whole campus">${SVG(ICO.home)}<span>Whole campus</span></button>
      </div>
      <aside class="cv-card cv-side"><label class="cv-find">${SVG(ICO.search, 19)}<input type="search" placeholder="Find a place" aria-label="Find a place" autocomplete="off" enterkeyhint="search"></label><nav class="cv-places" aria-label="Places"></nav></aside>
      <section class="cv-card cv-spot" hidden aria-live="polite"><button type="button" class="cv-x" aria-label="Take the pin away">×</button><h3></h3><p>Not the right place? Tap the map again.</p><button type="button" class="cv-go">Report a problem here</button></section>
      <div class="cv-hint" aria-hidden="true" ${onSpot ? "" : "hidden"}>Tap the place with the problem</div>
      <div class="cv-loading"><i></i>Loading the map…</div>
    </div>`;
  const root = el.querySelector(".cv"), canvas = root.querySelector("canvas"), labelBox = root.querySelector(".cv-labels");
  const q = (s) => root.querySelector(s);
  const small = () => root.clientWidth < 760;

  // Lighter model on weaker phones so it stays smooth.
  const lite = opts.lite ?? ((navigator.deviceMemory && navigator.deviceMemory <= 3) || ((navigator.hardwareConcurrency || 8) <= 4 && innerWidth < 760));
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !lite, powerPreference: "high-performance" });
  const fullRes = Math.min(devicePixelRatio, lite ? 1.5 : 2);
  let res = fullRes;
  renderer.setPixelRatio(res);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;   // the campus doesn't move: draw shadows once
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const t0 = performance.now();
  const model = buildCampus({ shadowSize: lite ? 1024 : innerWidth < 760 ? 2048 : 4096, lite });
  const { scene, pickBoxes, places, U, plants } = model;
  const buildMs = Math.round(performance.now() - t0);
  const camera = new THREE.PerspectiveCamera(38, 1, 2, 12000);
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  renderer.toneMappingExposure = model.setTime("day", "day", 1);
  if (!lite) {                                         // the sky gives the roofs and windows something to reflect
    const pm = new THREE.PMREMGenerator(renderer), sky = new THREE.Scene(); sky.add(model.sky.dome.clone());
    scene.environment = pm.fromScene(sky, 0, 0.1, 50).texture; pm.dispose();
  }
  scene.traverse((o) => { if (o.material?.isMeshStandardMaterial) o.material.envMapIntensity = 0.22; });

  // Moves like a photo or map: drag to move, pinch or scroll to zoom,
  // two fingers or right-drag to turn and tilt, within limits so the
  // view never goes under the ground, round the back or off the board.
  const controls = new MapControls(camera, canvas);
  const deg = (d) => (d * Math.PI) / 180;
  Object.assign(controls, {
    enableDamping: true, dampingFactor: 0.12, screenSpacePanning: false, zoomToCursor: true,
    rotateSpeed: 0.5, panSpeed: 1, keyPanSpeed: 18,
    minPolarAngle: 0, maxPolarAngle: deg(72), minAzimuthAngle: deg(-60), maxAzimuthAngle: deg(135),
    minDistance: 22, maxDistance: 1050,
  });
  controls.listenToKeyEvents(canvas);
  // Keep the view on the board. The further out you are, the closer to the
  // middle it is held, so zooming out re-centres like a photo viewer.
  const BX = (BOARD.x0 + BOARD.x1) / 2, BZ = (BOARD.z0 + BOARD.z1) / 2, HX = (BOARD.x1 - BOARD.x0) / 2, HZ = (BOARD.z1 - BOARD.z0) / 2;
  const clampTarget = () => {
    const t = controls.target, m = 15 + camera.position.distanceTo(t) * 0.32, mx = Math.min(HX, m), mz = Math.min(HZ, m);
    const cx = Math.min(BX + HX - mx, Math.max(BX - HX + mx, t.x)), cz = Math.min(BZ + HZ - mz, Math.max(BZ - HZ + mz, t.z));
    if (cx !== t.x || cz !== t.z || t.y !== 0) {
      camera.position.x += cx - t.x; camera.position.z += cz - t.z; camera.position.y -= t.y;
      t.set(cx, 0, cz);
    }
  };
  let dirty = true, raf = 0, visible = true, inFrame = false;
  const wake = () => { if (!raf && !inFrame && visible) raf = requestAnimationFrame(frame); };
  const redraw = () => { dirty = true; wake(); };
  controls.addEventListener("change", wake);

  const home = () => (small() ? { t: V(22, 0, -118), p: V(226, 520, 262) } : { t: V(32, 0, -146), p: V(374, 372, 216) });
  let fly = null;
  const flyTo = (t, p, ms = 900) => { fly = { t0: performance.now(), ms: still ? 1 : ms, fromT: controls.target.clone(), toT: t, fromP: camera.position.clone(), toP: p }; redraw(); };
  function focus(x, z, dist) {
    const dir = camera.position.clone().sub(controls.target).normalize();
    if (dir.y < 0.5) { dir.y = 0.5; dir.normalize(); }
    const t = V(x, 0, z);
    flyTo(t, t.clone().addScaledVector(dir, dist));
  }
  const card = q(".cv-spot"), hint = q(".cv-hint");
  // Keep the pin in the clear part of the picture, beside the list and above the card.
  const off = { x: 0, y: 0 };
  function clearOfPanels() {
    const gx = small() ? 0 : 124, gy = small() && !card.hidden ? Math.min(root.clientHeight * 0.3, card.offsetHeight / 2) - 18 : 0;
    if (off.x === gx && off.y === gy) return false;
    if (still || Math.abs(gx - off.x) + Math.abs(gy - off.y) < 1) { off.x = gx; off.y = gy; } else { off.x += (gx - off.x) * 0.18; off.y += (gy - off.y) * 0.18; }
    camera.setViewOffset(root.clientWidth, root.clientHeight, off.x, off.y, root.clientWidth, root.clientHeight); return true;
  }

  // ---- places: names on the map, and the list ------------------------------
  const byId = Object.fromEntries(places.map((p) => [p.id, p])), hex = (c) => `#${new THREE.Color(c).getHexString()}`;
  const pick = (id) => { const p = byId[id]; if (p) choose({ x: p.x, z: p.z, y: roofAt(p.x, p.z), place: p, distance: 0 }); };
  for (const p of places) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "cv-label" + (p.major ? "" : " minor") + (p.icon ? " icon" : "");
    b.style.setProperty("--sw", hex(p.sw));
    b.innerHTML = p.icon ? `${p.icon} <span></span>` : "<i></i><span></span>";
    b.querySelector("span").textContent = p.name;
    b.addEventListener("click", () => pick(p.id));
    labelBox.appendChild(b); p.el = b; p.box = null;
  }
  const list = q(".cv-places"), find = q(".cv-find input");
  for (const p of [...places].sort((a, b) => (b.major ? 1 : 0) - (a.major ? 1 : 0) || a.name.localeCompare(b.name))) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "cv-chip";
    b.innerHTML = `<i style="--sw:${hex(p.sw)}"></i><span></span>`;
    b.querySelector("span").textContent = p.name;
    b.addEventListener("click", () => { root.classList.remove("finding"); find.blur(); pick(p.id); });
    list.appendChild(b); p.chip = b;
  }
  const none = document.createElement("p"); none.className = "cv-none"; none.textContent = "No place with that name. Tap it on the map."; none.hidden = true; list.appendChild(none);
  find.addEventListener("focus", () => root.classList.add("finding"));
  find.addEventListener("input", () => {
    root.classList.add("finding"); const w = find.value.trim().toLowerCase(); let n = 0;
    for (const p of places) { const hit = !w || `${p.name} ${p.note}`.toLowerCase().includes(w); p.chip.hidden = !hit; n += hit; }
    none.hidden = n > 0;
  });
  find.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); [...list.querySelectorAll(".cv-chip")].find((c) => !c.hidden)?.click(); } if (e.key === "Escape") { root.classList.remove("finding"); find.blur(); } });
  canvas.addEventListener("pointerdown", () => { root.classList.remove("finding"); find.blur(); });

  // ---- the pin ---------------------------------------------------------------
  let spot = null;
  const pin = document.createElement("div"); pin.className = "cv-pin"; pin.innerHTML = PIN; pin.hidden = true; labelBox.appendChild(pin);
  const inBox = (b, x, z, m = 0) => x > b.min.x - m && x < b.max.x + m && z > b.min.z - m && z < b.max.z + m;
  const roofAt = (x, z) => pickBoxes.reduce((h, p) => (inBox(p.box, x, z, 0.6) ? Math.max(h, p.box.max.y) : h), 0);
  function nearest(x, z) {                              // measured to the walls, not to the middle of a building
    let best = null, d = Infinity;
    for (const p of pickBoxes) { const k = Math.hypot(Math.max(p.box.min.x - x, 0, x - p.box.max.x), Math.max(p.box.min.z - z, 0, z - p.box.max.z)); if (k < d) { d = k; best = p.place; } }
    return { place: byId[best], distance: d };
  }
  const label = (s) => (s.distance < 1 ? s.place.name : s.distance <= 25 ? `Next to ${s.place.name}` : `About ${Math.round(s.distance / 10) * 10} m from ${s.place.name}`);
  function choose(s) {
    places.forEach((p) => p.chip.classList.toggle("on", s.distance === 0 && p === s.place));
    const dist = camera.position.distanceTo(controls.target), close = small() ? 150 : 120;
    if (!onSpot) return focus(s.x, s.z, Math.min(dist, close));
    spot = { ...s, x: Math.round(s.x * 10) / 10, z: Math.round(s.z * 10) / 10 }; spot.label = label(spot);
    card.querySelector("h3").textContent = spot.label;
    if (card.hidden) { card.hidden = false; hint.hidden = true; }
    pin.hidden = false; pin.classList.remove("drop"); void pin.offsetWidth; pin.classList.add("drop");
    // From far away: come closer, so the pin can be put on the right spot.
    focus(s.x, s.z, Math.min(dist, close));
  }
  function clearSpot() { spot = null; pin.hidden = true; card.hidden = true; hint.hidden = !onSpot; places.forEach((p) => p.chip.classList.remove("on")); redraw(); }
  card.querySelector(".cv-x").addEventListener("click", clearSpot);
  card.querySelector(".cv-go").addEventListener("click", () => spot && onSpot(spot));

  // ---- tools --------------------------------------------------------------
  const pressed = (v, on) => q(`[data-v="${v}"]`).setAttribute("aria-pressed", String(on));
  const goHome = () => { const h = home(); pressed("top", false); flyTo(h.t, h.p, 1000); };
  q(".cv-tools").addEventListener("click", (e) => {
    const b = e.target.closest("[data-v]"); if (!b) return;
    const v = b.dataset.v, on = b.getAttribute("aria-pressed") !== "true";
    if (v === "home") goHome();
    if (v === "labels") { pressed(v, on); root.classList.toggle("no-labels", !on); }
    if (v === "top") {
      if (!on && !spot) return goHome();
      pressed(v, on);
      const t = spot ? V(spot.x, 0, spot.z) : V(30, 0, -15), d = spot ? 130 : small() ? 1040 : 980;
      flyTo(t, t.clone().add(on ? V(0, d, 0.01) : V(d * 0.45, d * 0.75, d * 0.48)));
    }
  });

  // ---- pins of the reports ---------------------------------------------------
  let markers = [];
  // [{ x, z, emoji, title, color, count, ... }]
  function setMarkers(marks) {
    markers.forEach((m) => m.el.remove());
    markers = (marks ?? []).map((m) => {
      const b = document.createElement("button"), n = document.createElement("b");
      b.type = "button"; b.className = "cv-mark"; b.style.setProperty("--mk", m.color ?? "#b3142a");
      b.append(m.emoji ?? "📍", n); b.setAttribute("aria-label", m.title ?? "Report"); b.title = m.title ?? "";
      labelBox.insertBefore(b, pin);
      const o = { ...m, y: roofAt(m.x, m.z) + 1, el: b, num: n, group: [] };
      b.addEventListener("click", (e) => {
        e.stopPropagation(); const dist = camera.position.distanceTo(controls.target);
        // Several pins close together: come closer until they come apart.
        if (o.group.length > 1 && dist > 60) return focus(o.x, o.z, Math.max(45, dist * 0.35));
        onMarker?.(o.group.length ? o.group : [o]);
      });
      return o;
    });
    redraw();
  }

  // ---- tapping ---------------------------------------------------------------
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hitP = new THREE.Vector3();
  let zoomV = 0, hasZoomPt = false; const zoomPt = new THREE.Vector3();
  const aim = (e) => { const r = canvas.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera); };
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault(); e.stopImmediatePropagation();
    fly = null; aim(e); hasZoomPt = !!ray.ray.intersectPlane(ground, zoomPt);
    zoomV += Math.max(-0.6, Math.min(0.6, (e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY) * 0.0016));
    redraw();
  }, { capture: true, passive: false });
  // What is under the finger: a building (also a tall one), or the ground beside it.
  function spotUnder() {
    let best = null, bestD = Infinity, at = null;
    for (const p of pickBoxes) if (ray.ray.intersectBox(p.box, hitP)) { const d = hitP.distanceTo(ray.ray.origin); if (d < bestD) { bestD = d; best = p.place; at = hitP.clone(); } }
    if (best) return { x: at.x, z: at.z, y: at.y, place: byId[best], distance: 0.5 };
    if (!ray.ray.intersectPlane(ground, hitP) || hitP.x < BOARD.x0 || hitP.x > BOARD.x1 || hitP.z < BOARD.z0 || hitP.z > BOARD.z1) return null;
    return { x: hitP.x, z: hitP.z, y: 0, ...nearest(hitP.x, hitP.z) };
  }
  let down = null, fingers = 0;
  canvas.addEventListener("pointerdown", (e) => { fingers++; down = fingers === 1 && e.button === 0 ? [e.clientX, e.clientY] : null; fly = null; wake(); });
  const up = (e) => {
    fingers = Math.max(0, fingers - 1);
    if (e.type === "pointercancel" || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 7) { down = null; return; }
    down = null; aim(e); const s = spotUnder(); if (s) choose(s);
  };
  canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("keydown", (e) => { if (e.key !== "Enter") return; e.preventDefault(); const t = controls.target; choose({ x: t.x, z: t.z, y: roofAt(t.x, t.z), ...nearest(t.x, t.z) }); });

  // ---- drawing ---------------------------------------------------------------
  const v3 = new THREE.Vector3(), tA = new THREE.Vector3(), tB = new THREE.Vector3();
  const lastCam = new THREE.Vector3(Infinity, 0, 0), lastTgt = new THREE.Vector3(), lastQ = new THREE.Quaternion();
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  function resize() {
    const w = root.clientWidth, h = root.clientHeight;
    if (!w || !h) return;
    root.classList.toggle("narrow", w < 760);
    renderer.setSize(w, h, false); camera.aspect = w / h; off.x = off.y = -1; camera.updateProjectionMatrix();
    places.forEach((p) => { p.box = null; });
    redraw();
  }
  const ro = new ResizeObserver(resize); ro.observe(root); resize();
  { const h = home(); controls.target.copy(h.t); camera.position.copy(h.p); controls.update(); }
  U.uRise.value = 9;
  const io = new IntersectionObserver((en) => { visible = en[0].isIntersecting; if (visible) redraw(); });
  io.observe(root);

  // Names: the most important first; one that would cover another is hidden.
  let ui = [], uiAt = 0;
  const size = (o) => (o.box ??= [o.el.offsetWidth || 60, o.el.offsetHeight || 24]);
  const onScreen = (x, y, z, w, h, m) => { v3.set(x, y, z).project(camera); return v3.z < 1 && Math.abs(v3.x) < m && Math.abs(v3.y) < m ? [(v3.x * 0.5 + 0.5) * w, (-v3.y * 0.5 + 0.5) * h] : null; };
  function layout(w, h, dist) {
    const boxes = [], free = (x0, y0, x1, y1) => boxes.every((b) => x1 < b[0] || x0 > b[2] || y1 < b[1] || y0 > b[3]);
    if (!ui.length || performance.now() - uiAt > 400) { uiAt = performance.now(); const R = root.getBoundingClientRect(); ui = [".cv-tools", ".cv-side", ".cv-spot"].map(q).filter((e) => !e.hidden).map((e) => e.getBoundingClientRect()).filter((r) => r.width).map((r) => [r.left - R.left, r.top - R.top, r.right - R.left, r.bottom - R.top]); }
    boxes.push(...ui);
    if (spot) { const p = onScreen(spot.x, spot.y, spot.z, w, h, 1.1); pin.style.visibility = p ? "" : "hidden"; if (p) { pin.style.transform = `translate(${p[0]}px, ${p[1]}px) translate(-50%, -100%)`; boxes.push([p[0] - 24, p[1] - 54, p[0] + 24, p[1] + 2]); } }
    // Pins that would sit on top of each other become one pin with a number.
    const shown = [];
    for (const m of markers) {
      const p = onScreen(m.x, m.y, m.z, w, h, 1.05); m.group = [];
      const same = p && shown.find((s) => Math.abs(s.p[0] - p[0]) < 30 && Math.abs(s.p[1] - p[1]) < 34);
      if (same) same.all.push(m); else if (p) shown.push({ m, p, all: [m] });
      m.el.style.display = p && !same ? "" : "none";
    }
    for (const { m, p, all } of shown) {
      m.group = all; const n = all.length > 1 ? all.length : m.count > 1 ? m.count : ""; if (m.num.textContent !== String(n)) m.num.textContent = n;
      m.el.style.transform = `translate(${p[0]}px, ${p[1]}px) translate(-50%, calc(-100% - 9px))`; boxes.push([p[0] - 22, p[1] - 50, p[0] + 22, p[1]]);
    }
    for (const p of places) {
      const at = (p.major || p.icon || dist < 430) && !(spot && spot.place === p && spot.distance < 1) ? onScreen(p.x, p.h, p.z, w, h, 1.08) : null;
      if (!at) { p.el.style.visibility = "hidden"; continue; }
      if (p.icon) { const far = dist > 260; if (p.far !== far) { p.far = far; p.box = null; p.el.classList.toggle("far", far); } }
      const [bw, bh] = size(p), X = at[0] > 0 && at[0] < w ? Math.max(bw / 2 + 6, Math.min(w - bw / 2 - 6, at[0])) : at[0], Y = at[1], r = [X - bw / 2 - 3, Y - bh - 14, X + bw / 2 + 3, Y - 6], ok = free(...r);
      if (ok) boxes.push(r);
      p.el.style.visibility = ""; p.el.classList.toggle("hide", !ok);
      p.el.style.transform = `translate(${X.toFixed(1)}px, ${Y.toFixed(1)}px) translate(-50%, calc(-100% - 9px))`;
    }
  }

  let slow = 0, lastFrame = 0, clock = 0, sharpen = 0, shadowDue = true;
  const setRes = (r) => { res = r; renderer.setPixelRatio(r); renderer.setSize(root.clientWidth, root.clientHeight, false); };
  function frame(now) {
    raf = 0;
    if (!visible) return;
    inFrame = true;
    if (fly) {
      const k = Math.min(1, (now - fly.t0) / fly.ms), e = ease(Math.max(0, k));
      controls.target.lerpVectors(fly.fromT, fly.toT, e); camera.position.lerpVectors(fly.fromP, fly.toP, e);
      if (k === 1) fly = null;
    }
    if (Math.abs(zoomV) > 0.0005) {
      const step = zoomV * 0.16; zoomV -= step;
      const dist = camera.position.distanceTo(controls.target), next = Math.min(controls.maxDistance, Math.max(controls.minDistance, dist * (1 + step))), k = next / dist - 1, pivot = hasZoomPt ? zoomPt : controls.target;
      tA.copy(camera.position).sub(pivot); camera.position.addScaledVector(tA, k);
      tB.copy(controls.target).sub(pivot); controls.target.addScaledVector(tB, k);
    }
    controls.update(); clampTarget();
    const shift = clearOfPanels(); if (shift) dirty = true;
    const moving = !!fly || Math.abs(zoomV) > 0.0005 || camera.position.distanceToSquared(lastCam) > 1e-6 || controls.target.distanceToSquared(lastTgt) > 1e-6 || 1 - Math.abs(camera.quaternion.dot(lastQ)) > 1e-9;
    // Nothing changed: stop drawing, so an open map costs no battery.
    if (!dirty && !moving) { inFrame = false; lastFrame = 0; return; }
    // Weak phone? Draw a little less sharply while moving, and sharply again when still.
    if (moving) {
      if (lastFrame && now - lastFrame < 250 && now - lastFrame > 34) { if (++slow > 9 && res > 0.9) { slow = 0; setRes(Math.max(0.85, res * 0.82)); } } else slow = Math.max(0, slow - 0.25);
      if (res < fullRes) { clearTimeout(sharpen); sharpen = setTimeout(() => { if (visible) { setRes(fullRes); redraw(); } }, 260); }
    }
    if (!still) { clock += lastFrame ? Math.min(50, now - lastFrame) / 1000 : 0; U.uTime.value = clock; }     // leaves move a little while the map moves
    lastFrame = now;
    lastCam.copy(camera.position); lastTgt.copy(controls.target); lastQ.copy(camera.quaternion); dirty = false;
    camera.updateMatrixWorld();
    layout(root.clientWidth, root.clientHeight, camera.position.distanceTo(controls.target));
    if (shadowDue) { shadowDue = false; renderer.shadowMap.needsUpdate = true; plants.update(camera, true); renderer.render(scene, camera); }
    plants.update(camera);
    renderer.render(scene, camera);
    inFrame = false;
    if (!raf && (moving || shift || dirty)) raf = requestAnimationFrame(frame);
  }
  q(".cv-loading").classList.add("gone"); setTimeout(() => q(".cv-loading")?.remove(), 500);
  raf = requestAnimationFrame(frame);
  window.__frames = () => renderer.info.render.frame;
  window.__campusInfo = () => ({ buildMs, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, lite, res, plants: plants.total,
    target: [Math.round(controls.target.x), Math.round(controls.target.z)], distance: Math.round(camera.position.distanceTo(controls.target)), spot: spot && { x: spot.x, z: spot.z, label: spot.label } });

  return {
    places, setMarkers, pick, clearSpot, lite,
    // Show one report: come closer and let its pin hop.
    focusOn(x, z, dist = 90) { const m = markers.find((o) => o.x === x && o.z === z); focus(x, z, dist); if (m) { markers.forEach((o) => o.el.classList.remove("on")); void m.el.offsetWidth; m.el.classList.add("on"); } },
    destroy() { cancelAnimationFrame(raf); clearTimeout(sharpen); visible = false; ro.disconnect(); io.disconnect(); controls.dispose(); scene.traverse((o) => { o.geometry?.dispose?.(); }); renderer.dispose(); renderer.forceContextLoss?.(); el.innerHTML = ""; },
  };
}
