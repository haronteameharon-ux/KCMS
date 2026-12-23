// Interactive viewer for the campus model, mounted inside any element.
// Used by the Campus map page, the Trace it tab and the standalone model page.
import { THREE, buildCampus, BOARD, NORTH, nearestPlace } from "./campus-model.js";
import { MapControls } from "https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/controls/MapControls.js/+esm";

const CSS = `
.cv { position: relative; overflow: hidden; width: 100%; height: 100%; background: var(--cv-bg, #eef0f5); border-radius: inherit;
  --cv-card: var(--panel, rgba(255,255,255,.92)); --cv-ink: var(--text, #16143a); --cv-muted: var(--muted, #5d5b78); --cv-accent: var(--accent, #2f5bea);
  font-family: var(--cv-font, inherit); color: var(--cv-ink); -webkit-user-select: none; user-select: none; }
.cv canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; touch-action: none; outline: none; }
.cv-card { background: var(--cv-card); border-radius: 16px; box-shadow: 0 1px 2px rgba(22,20,58,.08), 0 8px 24px rgba(22,20,58,.1); }
.cv-labels { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
.cv-label, .cv-mark { position: absolute; left: 0; top: 0; pointer-events: auto; cursor: pointer; font-family: inherit; border: 0; }
.cv-label { white-space: nowrap; font-size: 12px; font-weight: 650; color: #16143a; background: rgba(255,255,255,.94);
  padding: 3px 8px; border-radius: 8px; box-shadow: 0 1px 3px rgba(22,20,58,.18); }
.cv-label::after { content: ""; position: absolute; left: 50%; bottom: -4px; width: 7px; height: 7px; background: inherit; transform: translateX(-50%) rotate(45deg); }
.cv-label.minor { font-size: 11px; font-weight: 600; }
.cv-label.icon { padding: 2px 6px; background: #e6f0fd; }
.cv-label.icon.far span { display: none; }
.cv-label.on { background: #16143a; color: #fff; }
.cv.no-labels .cv-label:not(.on) { display: none; }
.cv-mark { width: 38px; height: 38px; border-radius: 50%; background: #fff; font-size: 19px; line-height: 38px; text-align: center; padding: 0;
  box-shadow: 0 0 0 3px var(--mk, #e0457b), 0 4px 12px rgba(22,20,58,.3); }
.cv-mark::after { content: ""; position: absolute; left: 50%; bottom: -9px; transform: translateX(-50%); border-left: 6px solid transparent; border-right: 6px solid transparent; border-top: 8px solid var(--mk, #e0457b); }
.cv-mark b { position: absolute; right: -6px; top: -6px; min-width: 19px; height: 19px; border-radius: 10px; background: #16143a; color: #fff; font-size: 11px; line-height: 19px; padding: 0 5px; font-weight: 700; }
.cv-mark.pending { --mk: #2f5bea; animation: cv-bob 1s ease-in-out infinite alternate; }
.cv-mark.on { transform-origin: 50% 100%; box-shadow: 0 0 0 4px #16143a, 0 6px 16px rgba(22,20,58,.35); }
@keyframes cv-bob { to { margin-top: -6px; } }
.cv-tools { position: absolute; right: 10px; top: 10px; display: flex; gap: 4px; padding: 5px; }
.cv-tools button { font: inherit; font-size: 13px; font-weight: 650; border: 0; background: transparent; color: var(--cv-ink); padding: 8px 11px; border-radius: 11px; cursor: pointer; white-space: nowrap; min-height: 36px; }
.cv-tools button[aria-pressed="true"] { background: #16143a; color: #fff; }
.cv button:focus-visible { outline: 2px solid var(--cv-accent); outline-offset: 2px; }
.cv-hud { position: absolute; left: 10px; bottom: 10px; display: flex; align-items: center; gap: 10px; padding: 7px 11px; font-size: 12px; font-weight: 650; color: var(--cv-muted); pointer-events: none; }
.cv-compass { width: 36px; height: 36px; border-radius: 50%; border: 1.5px solid rgba(22,20,58,.12); position: relative; }
.cv-needle { position: absolute; inset: 0; }
.cv-needle::before { content: ""; position: absolute; left: 50%; top: 11px; transform: translateX(-50%); border-left: 4px solid transparent; border-right: 4px solid transparent; border-bottom: 9px solid #d24b3c; }
.cv-needle::after { content: ""; position: absolute; left: 50%; bottom: 3px; transform: translateX(-50%); border-left: 4px solid transparent; border-right: 4px solid transparent; border-top: 9px solid #c9c6d6; }
.cv-needle i { position: absolute; left: 50%; top: 1px; transform: translateX(-50%); font-size: 9px; font-style: normal; line-height: 1; color: #d24b3c; }
.cv-hint { position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); padding: .45rem .8rem; border-radius: 999px; background: rgba(22,20,58,.78); color: #fff; font-size: .78rem; white-space: nowrap; pointer-events: none; transition: opacity .4s; }
.cv-hint.gone { opacity: 0; }
.cv-scale span { display: block; height: 6px; border: 1.5px solid currentColor; border-top: 0; width: 60px; margin-bottom: 3px; }
.cv-info { position: absolute; left: 10px; bottom: 66px; width: min(340px, calc(100% - 20px)); padding: 14px 15px; }
.cv-info[hidden] { display: none; }
.cv-info h3 { font-family: var(--display, inherit); font-size: 17px; margin: 0 30px 0 0; font-weight: 700; }
.cv-info p { margin: 6px 0 0; font-size: 14px; line-height: 1.5; }
.cv-info small { display: block; margin-top: 6px; font-size: 12px; color: var(--cv-muted); }
.cv-info .cv-x { position: absolute; right: 6px; top: 6px; width: 34px; height: 34px; border: 0; background: none; font-size: 20px; color: var(--cv-muted); cursor: pointer; border-radius: 10px; }
.cv-places { position: absolute; right: 10px; top: 62px; bottom: 10px; width: 220px; padding: 6px; overflow-y: auto; }
.cv-chip { display: flex; align-items: center; gap: 8px; width: 100%; text-align: left; font: inherit; font-size: 13px; color: var(--cv-ink); background: none; border: 0; padding: 7px 9px; border-radius: 10px; cursor: pointer; }
.cv-chip i { width: 9px; height: 9px; border-radius: 3px; flex-shrink: 0; background: var(--sw); }
.cv-chip.on { background: #16143a; color: #fff; }
.cv.narrow .cv-places { top: auto; left: 10px; right: 10px; width: auto; height: 46px; display: flex; gap: 4px; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; padding: 5px; }
.cv.narrow .cv-places::-webkit-scrollbar { display: none; }
.cv.narrow .cv-chip { width: auto; flex-shrink: 0; white-space: nowrap; }
.cv.narrow.has-places .cv-hud { bottom: 64px; }
.cv.narrow.has-places .cv-info { bottom: 118px; }
.cv.narrow .cv-tools { left: 10px; right: auto; }
.cv-banner { position: absolute; left: 50%; top: 10px; transform: translateX(-50%); display: flex; align-items: center; gap: 10px; padding: 8px 8px 8px 15px; font-size: 14px; font-weight: 650; z-index: 2; max-width: calc(100% - 20px); }
.cv-banner[hidden] { display: none; }
.cv-banner button { font: inherit; font-size: 13px; border: 0; border-radius: 10px; padding: 8px 12px; background: rgba(22,20,58,.08); color: var(--cv-ink); cursor: pointer; }
.cv.placing canvas { cursor: crosshair; }
.cv.placing .cv-tools { display: none; }
.cv-loading { position: absolute; inset: 0; display: grid; place-items: center; font-size: 15px; color: var(--cv-muted); }
@media (prefers-reduced-motion: reduce) { .cv-mark.pending { animation: none; } }
`;

let cssAdded = false;

export function mountCampus(el, opts = {}) {
  const { tools = true, placesList = true, onMarker, onPlace } = opts;
  if (!cssAdded) { const s = document.createElement("style"); s.textContent = CSS; document.head.appendChild(s); cssAdded = true; }

  el.innerHTML = `
    <div class="cv ${placesList ? "has-places" : ""}">
      <div class="cv-loading">Building the campus…</div>
      <canvas tabindex="0" aria-label="3D map of the campus. Drag to move, pinch or scroll to zoom, two fingers or right-drag to turn. Arrow keys move the map."></canvas>
      <div class="cv-labels"></div>
      ${tools ? `<div class="cv-card cv-tools" role="toolbar" aria-label="Map view">
        <button type="button" data-v="home">Overview</button>
        <button type="button" data-v="top" aria-pressed="false">Top view</button>
        <button type="button" data-v="labels" aria-pressed="true">Labels</button>
      </div>` : ""}
      ${placesList ? `<nav class="cv-card cv-places" aria-label="Places"></nav>` : ""}
      <section class="cv-card cv-info" hidden aria-live="polite"><button type="button" class="cv-x" aria-label="Close">×</button><h3></h3><p></p><small></small></section>
      <div class="cv-card cv-hud" aria-hidden="true">
        <div class="cv-compass" title="North"><div class="cv-needle"><i>N</i></div></div>
        <div class="cv-scale"><span></span><em style="font-style:normal">50 m</em></div>
      </div>
      <div class="cv-hint" aria-hidden="true">Drag to move · Pinch to zoom · Two fingers to turn</div>
      <div class="cv-card cv-banner" hidden><span></span><button type="button">Cancel</button></div>
    </div>`;
  const root = el.querySelector(".cv"), canvas = root.querySelector("canvas"), labelBox = root.querySelector(".cv-labels");
  const q = (s) => root.querySelector(s);

  const small = () => root.clientWidth < 760;
  // Lighter model on weaker phones so it stays smooth.
  const lite = opts.lite ?? ((navigator.deviceMemory && navigator.deviceMemory <= 3) || ((navigator.hardwareConcurrency || 8) <= 4 && innerWidth < 760));
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !lite, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, lite ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;   // the campus doesn't move: draw shadows once
  renderer.shadowMap.needsUpdate = true;

  const t0 = performance.now();
  const { scene, pickBoxes, places, sway } = buildCampus({ shadowSize: lite ? 1024 : innerWidth < 760 ? 2048 : 4096, lite });
  const dark = document.documentElement.dataset.theme === "dark";
  const [skyTop, skyLow] = dark ? ["#121131", "#2a2852"] : ["#c9d8f0", "#f2eee6"];
  {
    const c = document.createElement("canvas"); c.width = 2; c.height = 256;
    const g = c.getContext("2d"), gr = g.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, skyTop); gr.addColorStop(0.75, skyLow); gr.addColorStop(1, skyLow);
    g.fillStyle = gr; g.fillRect(0, 0, 2, 256);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    scene.background = t;
  }
  scene.fog = new THREE.Fog(new THREE.Color(skyLow), 1200, 2600);
  root.style.setProperty("--cv-bg", skyLow);

  const buildMs = Math.round(performance.now() - t0);
  const camera = new THREE.PerspectiveCamera(38, 1, 6, 5000);
  // Moves like a photo or map: drag to move, pinch or scroll to zoom,
  // two fingers or right-drag to turn and tilt, within limits so the
  // view never goes under the ground, round the back or off the board.
  const controls = new MapControls(camera, canvas);
  const deg = (d) => (d * Math.PI) / 180;
  Object.assign(controls, {
    enableDamping: true, dampingFactor: 0.12, screenSpacePanning: false, zoomToCursor: true,
    rotateSpeed: 0.5, panSpeed: 1, keyPanSpeed: 18,
    minPolarAngle: 0, maxPolarAngle: deg(62), minAzimuthAngle: deg(-40), maxAzimuthAngle: deg(115),
    minDistance: 22, maxDistance: 1050,
  });
  controls.listenToKeyEvents(canvas);
  // Keep the view on the board. The further out you are, the closer to the
  // middle it is held, so zooming out re-centres like a photo viewer.
  const BX = (BOARD.x0 + BOARD.x1) / 2, BZ = (BOARD.z0 + BOARD.z1) / 2, HX = (BOARD.x1 - BOARD.x0) / 2, HZ = (BOARD.z1 - BOARD.z0) / 2;
  const clampTarget = () => {
    const t = controls.target, d = camera.position.distanceTo(t);
    const m = 15 + d * 0.32, mx = Math.min(HX, m), mz = Math.min(HZ, m);
    const cx = Math.min(BX + HX - mx, Math.max(BX - HX + mx, t.x)), cz = Math.min(BZ + HZ - mz, Math.max(BZ - HZ + mz, t.z));
    if (cx !== t.x || cz !== t.z || t.y !== 0) {
      camera.position.x += cx - t.x; camera.position.z += cz - t.z; camera.position.y -= t.y;
      t.set(cx, 0, cz);
    }
  };
  let dirty = true, raf = 0, visible = true;
  let inFrame = false;
  const wake = () => { if (!raf && !inFrame && visible) raf = requestAnimationFrame(frame); };
  const redraw = () => { dirty = true; wake(); };
  controls.addEventListener("change", wake);
  const hintEl = q(".cv-hint");
  if (window.matchMedia("(pointer: fine)").matches) hintEl.textContent = "Drag to move · Scroll to zoom · Right-drag to turn";
  let hintSeen = false;
  try { hintSeen = localStorage.getItem("kcms-map-hint") === "1"; } catch {}
  const hideHint = () => { hintEl.classList.add("gone"); try { localStorage.setItem("kcms-map-hint", "1"); } catch {} };
  if (hintSeen) hintEl.hidden = true;
  else { controls.addEventListener("start", hideHint); setTimeout(hideHint, 7000); }
  const lastCam = new THREE.Vector3(Infinity, 0, 0), lastTgt = new THREE.Vector3(), lastQ = new THREE.Quaternion();

  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const home = () => small()
    ? { t: new THREE.Vector3(15, 0, -120), p: new THREE.Vector3(250, 640, 330) }
    : { t: new THREE.Vector3(placesList ? 75 : 30, 0, -150), p: new THREE.Vector3(placesList ? 430 : 385, 410, 220) };
  let fly = null;
  const flyTo = (t, p, ms = 1100) => { redraw(); fly = { t0: performance.now(), ms: still ? 1 : ms, fromT: controls.target.clone(), toT: t, fromP: camera.position.clone(), toP: p }; };

  // ---- labels and list ----------------------------------------------------
  const byId = Object.fromEntries(places.map((p) => [p.id, p]));
  for (const p of places) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "cv-label" + (p.major ? "" : " minor") + (p.icon ? " icon" : "");
    b.innerHTML = p.icon ? `${p.icon} <span></span>` : "";
    (p.icon ? b.querySelector("span") : b).textContent = p.name;
    b.addEventListener("click", () => select(p.id));
    labelBox.appendChild(b); p.el = b;
  }
  const list = q(".cv-places");
  if (list) for (const p of places) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "cv-chip";
    b.innerHTML = `<i style="--sw:#${new THREE.Color(p.sw).getHexString()}"></i><span></span>`;
    b.querySelector("span").textContent = p.name;
    b.addEventListener("click", () => select(p.id));
    list.appendChild(b); p.chip = b;
  }

  const ring = new THREE.Mesh(new THREE.RingGeometry(0.975, 1, 96), new THREE.MeshBasicMaterial({ color: 0x2f5bea, transparent: true, opacity: 0.7, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.visible = false; scene.add(ring);

  const info = q(".cv-info");
  let current = null;
  function focus(x, z, dist) {
    const dir = camera.position.clone().sub(controls.target).normalize();
    if (dir.y < 0.55) { dir.y = 0.55; dir.normalize(); }
    const t = new THREE.Vector3(x, 0, z);
    flyTo(t, t.clone().add(dir.multiplyScalar(dist * (small() ? 1.45 : 1))));
    setPressed("top", false);
  }
  function select(id, { fly = true } = {}) {
    const p = byId[id]; if (!p) return;
    redraw();
    current = id;
    places.forEach((o) => { o.el.classList.toggle("on", o.id === id); o.chip?.classList.toggle("on", o.id === id); });
    p.chip?.scrollIntoView({ block: "nearest", inline: "center", behavior: still ? "auto" : "smooth" });
    info.hidden = false;
    info.querySelector("h3").textContent = p.name;
    info.querySelector("p").textContent = p.note;
    info.querySelector("p").hidden = !p.note;
    info.querySelector("small").textContent = p.size;
    ring.visible = true; ring.position.set(p.x, 0.5, p.z); ring.userData.r = Math.max(6, p.dist * 0.28);
    if (fly) focus(p.x, p.z, p.dist);
    onPlace?.(p);
  }
  function clearSel() {
    redraw();
    current = null; info.hidden = true; ring.visible = false;
    places.forEach((o) => { o.el.classList.remove("on"); o.chip?.classList.remove("on"); });
  }
  info.querySelector(".cv-x").addEventListener("click", clearSel);

  // ---- tools --------------------------------------------------------------
  const setPressed = (v, on) => q(`[data-v="${v}"]`)?.setAttribute("aria-pressed", String(on));
  q(".cv-tools")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-v]"); if (!b) return;
    const v = b.dataset.v;
    if (v === "home") { clearSel(); setPressed("top", false); const h = home(); flyTo(h.t, h.p, 1100); }
    if (v === "top") {
      const on = b.getAttribute("aria-pressed") !== "true"; setPressed("top", on);
      const p = current && byId[current];
      const t = p ? new THREE.Vector3(p.x, 0, p.z) : new THREE.Vector3(30, 0, -15);
      if (on) flyTo(t, t.clone().add(new THREE.Vector3(0, p ? p.dist * 1.3 : (small() ? 1250 : 980), 0.01)));
      else { const h = home(); flyTo(h.t, h.p, 1100); }
    }
    if (v === "labels") { const on = b.getAttribute("aria-pressed") !== "true"; setPressed("labels", on); root.classList.toggle("no-labels", !on); }
  });

  // ---- markers (Trace it tags) -------------------------------------------
  let markers = [];
  function setMarkers(list) {
    redraw();
    markers.forEach((m) => m.el.remove());
    markers = (list ?? []).map((m) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "cv-mark" + (m.pending ? " pending" : "") + (m.on ? " on" : "");
      if (m.color) b.style.setProperty("--mk", m.color);
      b.textContent = m.emoji ?? "📍";
      if (m.count > 1) { const c = document.createElement("b"); c.textContent = m.count; b.appendChild(c); }
      b.setAttribute("aria-label", m.title ?? "Tag");
      b.title = m.title ?? "";
      b.addEventListener("click", (e) => { e.stopPropagation(); onMarker?.(m); });
      labelBox.appendChild(b);
      return { ...m, el: b };
    });
  }

  // ---- placing a tag -------------------------------------------------------
  const banner = q(".cv-banner");
  let placing = null;
  function startPlacing(text, cb) {
    placing = cb; root.classList.add("placing");
    banner.querySelector("span").textContent = text; banner.hidden = false;
    clearSel();
  }
  function stopPlacing() { placing = null; root.classList.remove("placing"); banner.hidden = true; }
  banner.querySelector("button").addEventListener("click", () => { stopPlacing(); opts.onCancelPlacing?.(); });

  // ---- picking -------------------------------------------------------------
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hitP = new THREE.Vector3();
  let zoomV = 0; const zoomPt = new THREE.Vector3(); let hasZoomPt = false;
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault(); e.stopImmediatePropagation();
    fly = null;
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    hasZoomPt = !!ray.ray.intersectPlane(plane, zoomPt);
    const d = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    zoomV += Math.max(-0.6, Math.min(0.6, d * 0.0016));
    redraw();
  }, { capture: true, passive: false });
  let down = null;
  canvas.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; fly = null; });
  canvas.addEventListener("pointerup", (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    if (placing) {
      if (!ray.ray.intersectPlane(plane, hitP)) return;
      if (hitP.x < BOARD.x0 || hitP.x > BOARD.x1 || hitP.z < BOARD.z0 || hitP.z > BOARD.z1) return;
      const cb = placing; stopPlacing();
      const near = nearestPlace(hitP.x, hitP.z);
      cb({ x: Math.round(hitP.x * 10) / 10, z: Math.round(hitP.z * 10) / 10, near: near.place, distance: near.distance });
      return;
    }
    let best = null, bestD = Infinity;
    for (const pb of pickBoxes) {
      if (ray.ray.intersectBox(pb.box, hitP)) { const d = hitP.distanceTo(ray.ray.origin); if (d < bestD) { bestD = d; best = pb.place; } }
    }
    if (best) select(best); else clearSel();
  });

  // ---- loop ------------------------------------------------------------------
  const scaleEl = q(".cv-scale span"), scaleTxt = q(".cv-scale em"), needle = q(".cv-needle");
  const v3 = new THREE.Vector3(), right = new THREE.Vector3(), tA = new THREE.Vector3(), tB = new THREE.Vector3();
  const north = new THREE.Vector2(NORTH.x, NORTH.z).normalize();
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  function resize() {
    const w = root.clientWidth, h = root.clientHeight;
    if (!w || !h) return;
    root.classList.toggle("narrow", w < 760);
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    redraw();
  }
  const ro = new ResizeObserver(resize); ro.observe(root); resize();
  const h0 = home(); camera.position.copy(h0.p); controls.target.copy(h0.t); controls.update();

  const io = new IntersectionObserver((en) => { visible = en[0].isIntersecting; if (visible) redraw(); });
  io.observe(root);
  const place2d = (el, x, y, z, w, h) => {
    v3.set(x, y, z).project(camera);
    const vis = v3.z < 1 && Math.abs(v3.x) < 1.05 && Math.abs(v3.y) < 1.05;
    el.style.display = vis ? "" : "none";
    if (vis) el.style.transform = `translate(${(v3.x * 0.5 + 0.5) * w}px, ${(-v3.y * 0.5 + 0.5) * h}px) translate(-50%, -100%)`;
    return vis;
  };
  let lastDraw = 0;
  const animate = !still && !lite;   // swaying trees on capable devices
  function frame(now) {
    raf = 0;
    if (!visible) return;
    inFrame = true;
    if (fly) {
      const k = Math.min(1, (now - fly.t0) / fly.ms), e = ease(k);
      controls.target.lerpVectors(fly.fromT, fly.toT, e);
      camera.position.lerpVectors(fly.fromP, fly.toP, e);
      if (k === 1) fly = null;
    }
    if (Math.abs(zoomV) > 0.0005) {
      const step = zoomV * 0.16; zoomV -= step;
      const dist = camera.position.distanceTo(controls.target);
      const next = Math.min(controls.maxDistance, Math.max(controls.minDistance, dist * (1 + step)));
      const k = next / dist - 1;
      const pivot = hasZoomPt ? zoomPt : controls.target;
      tA.copy(camera.position).sub(pivot); camera.position.addScaledVector(tA, k);
      tB.copy(controls.target).sub(pivot); controls.target.addScaledVector(tB, k);
    }
    controls.update();
    clampTarget();
    // Only draw when the view really changed (the controls' glide never quite stops).
    const camMoved = camera.position.distanceToSquared(lastCam) > 1e-6 || controls.target.distanceToSquared(lastTgt) > 1e-6
      || 1 - Math.abs(camera.quaternion.dot(lastQ)) > 1e-9;
    const moving = camMoved || !!fly || Math.abs(zoomV) > 0.0005;
    const swayDue = animate && now - lastDraw > 33;
    if (!dirty && !moving && !swayDue) { inFrame = false; if (animate) raf = requestAnimationFrame(frame); return; }
    lastCam.copy(camera.position); lastTgt.copy(controls.target); lastQ.copy(camera.quaternion);
    dirty = false; lastDraw = now;
    if (animate) sway.uTime.value = now / 1000;
    if (ring.visible) { const s = ring.userData.r * (1 + 0.04 * Math.sin(now / 300)); ring.scale.set(s, s, 1); }
    const w = root.clientWidth, h = root.clientHeight, dist = camera.position.distanceTo(controls.target);
    for (const p of places) {
      const show = p.major || p.icon || dist < 420 || p.id === current;
      if (!show) { p.el.style.display = "none"; continue; }
      place2d(p.el, p.x, p.h, p.z, w, h);
      if (p.icon) p.el.classList.toggle("far", dist > 260 && p.id !== current);
    }
    for (const m of markers) place2d(m.el, m.x, 3, m.z, w, h);
    const az = controls.getAzimuthalAngle();
    const up = new THREE.Vector2(-Math.sin(az), -Math.cos(az)), rt = new THREE.Vector2(Math.cos(az), -Math.sin(az));
    needle.style.transform = `rotate(${Math.atan2(north.dot(rt), north.dot(up))}rad)`;
    right.setFromMatrixColumn(camera.matrixWorld, 0); right.y = 0; right.normalize();
    tA.copy(controls.target).project(camera);
    tB.copy(controls.target).addScaledVector(right, 10).project(camera);
    const pxPerM = (Math.abs(tB.x - tA.x) * 0.5 * w) / 10;
    const step = [5, 10, 20, 50, 100, 200, 500].find((s) => s * pxPerM >= 46) ?? 500;
    scaleEl.style.width = `${Math.round(step * pxPerM)}px`; scaleTxt.textContent = `${step} m`;
    renderer.render(scene, camera);
    inFrame = false;
    if (!raf && (dirty || moving || animate)) raf = requestAnimationFrame(frame);
  }
  q(".cv-loading").remove();
  raf = requestAnimationFrame(frame);
  window.__frames = () => renderer.info.render.frame;
  window.__campusInfo = () => ({ buildMs, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, lite,
    polarDeg: Math.round(controls.getPolarAngle() * 180 / Math.PI), azimuthDeg: Math.round(controls.getAzimuthalAngle() * 180 / Math.PI),
    target: [Math.round(controls.target.x), Math.round(controls.target.z)], distance: Math.round(camera.position.distanceTo(controls.target)) });

  return {
    places, select, clear: clearSel, setMarkers, startPlacing, stopPlacing, lite,
    focusOn: (x, z, dist = 70) => focus(x, z, dist),
    home: () => { clearSel(); const h = home(); flyTo(h.t, h.p, 1100); },

    destroy() { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); controls.dispose(); renderer.dispose(); el.innerHTML = ""; },
  };
}
