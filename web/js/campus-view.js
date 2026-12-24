// Interactive viewer for the campus model, mounted inside any element.
// Used by the Campus map page, the Trace it tab and the standalone model page.
import { THREE, buildCampus, BOARD, NORTH, TIMES, nearestPlace } from "./campus-model.js";
import { MapControls } from "https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/controls/MapControls.js/+esm";
import { findRoute } from "./campus-route.js";

const SVG = (d, w = 20) => `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICO = {
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>', tour: '<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>', stop: '<rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor"/>',
  day: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>', sunset: '<path d="M7 16a5 5 0 0 1 10 0M3 16h2M19 16h2M5.6 9.6 7 11M17 11l1.4-1.4M12 7V4M3 20h18"/>', night: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>',
  top: '<path d="m3.5 8 8.5-4 8.5 4-8.5 4zM3.5 12.5 12 16.5l8.5-4M3.5 16.5 12 20.5l8.5-4"/>', names: '<path d="M4 5.5h7l9 9-6.5 6-9.5-9z"/><circle cx="8.5" cy="9.5" r="1.2" fill="currentColor"/>', home: '<path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/>',
  walk: '<circle cx="13" cy="4.5" r="1.8"/><path d="m8.5 21 2.5-6-2-2.5 1-5 3 1.5 2 2.5 2.5.5M11 15l3 2 1 4M10 7.5 7 10v3"/>', cal: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
};

const CSS = `
.cv { position: relative; overflow: hidden; width: 100%; height: 100%; background: var(--cv-bg, #f1ece2); border-radius: inherit; isolation: isolate;
  --cv-card: rgba(255,253,251,.94); --cv-ink: var(--text, #2f221d); --cv-muted: var(--muted, #7f6a61); --cv-accent: var(--accent, #b3142a); --cv-dark: #3d1f16;
  font-family: var(--cv-font, inherit); color: var(--cv-ink); -webkit-user-select: none; user-select: none; }
.cv canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; touch-action: none; outline: none; }
.cv-card { background: var(--cv-card); border-radius: 18px; box-shadow: 0 1px 2px rgba(61,31,22,.08), 0 10px 28px -8px rgba(61,31,22,.28); }
.cv [hidden] { display: none !important; }
.cv button:focus-visible, .cv input:focus-visible, .cv select:focus-visible, .cv a:focus-visible { outline: 2px solid var(--cv-accent); outline-offset: 2px; }

.cv-labels { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
.cv-label, .cv-mark, .cv-event { position: absolute; left: 0; top: 0; pointer-events: auto; cursor: pointer; font-family: inherit; border: 0; transition: opacity .18s; will-change: transform; }
.cv-label { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; font-size: 12.5px; font-weight: 650; line-height: 1.2; color: var(--cv-ink); background: rgba(255,253,251,.95); padding: 5px 10px 5px 8px; border-radius: 99px; box-shadow: 0 1px 2px rgba(61,31,22,.14), 0 5px 14px -5px rgba(61,31,22,.45); }
.cv-label i { width: 8px; height: 8px; border-radius: 3px; background: var(--sw, #b3142a); flex: none; rotate: 45deg; }
.cv-label::after { content: ""; position: absolute; left: 50%; top: 100%; width: 2px; height: 9px; margin-left: -1px; background: linear-gradient(rgba(255,253,251,.95), rgba(255,253,251,.25)); }
.cv-label.minor { font-size: 11.5px; font-weight: 600; padding: 4px 9px 4px 7px; }
.cv-label.icon { padding: 3px 8px; background: #e8f1f4; } .cv-label.icon i { display: none; }
.cv-label.icon.far span { display: none; }
.cv-label.on { background: var(--cv-dark); color: #fff; } .cv-label.on::after { background: linear-gradient(var(--cv-dark), transparent); }
.cv-label.hide, .cv-event.hide { opacity: 0; pointer-events: none; }
.cv.no-labels .cv-label:not(.on), .cv.touring .cv-label, .cv.touring .cv-event, .cv.touring .cv-mark { opacity: 0; pointer-events: none; }
.cv-event { display: inline-flex; align-items: center; gap: 7px; white-space: nowrap; font-size: 12.5px; font-weight: 650; color: #fff; background: var(--cv-accent); padding: 6px 12px 6px 9px; border-radius: 99px; box-shadow: 0 0 0 3px rgba(255,253,251,.9), 0 8px 18px -5px rgba(143,15,33,.8); text-align: left; line-height: 1.15; }
.cv-event small { display: block; font-size: 10.5px; font-weight: 600; opacity: .88; } .cv-event.live { background: var(--cv-dark); } .cv-event.live u { width: 9px; height: 9px; border-radius: 50%; background: #ff5468; animation: cv-blip 1.5s ease-out infinite; }
@keyframes cv-blip { 0% { box-shadow: 0 0 0 0 rgba(255,84,104,.75); } 70%, 100% { box-shadow: 0 0 0 8px rgba(255,84,104,0); } }
.cv-event::after { content: ""; position: absolute; left: 50%; top: 100%; width: 2px; height: 14px; margin-left: -1px; background: linear-gradient(#fffdfb, rgba(255,253,251,.2)); }
.cv-mark { width: 38px; height: 38px; border-radius: 50%; background: #fff; font-size: 19px; line-height: 38px; text-align: center; padding: 0; box-shadow: 0 0 0 3px var(--mk, #b3142a), 0 4px 12px rgba(61,31,22,.3); }
.cv-mark::after { content: ""; position: absolute; left: 50%; bottom: -9px; transform: translateX(-50%); border-left: 6px solid transparent; border-right: 6px solid transparent; border-top: 8px solid var(--mk, #b3142a); }
.cv-mark b { position: absolute; right: -6px; top: -6px; min-width: 19px; height: 19px; border-radius: 10px; background: var(--cv-dark); color: #fff; font-size: 11px; line-height: 19px; padding: 0 5px; font-weight: 700; }
.cv-mark.pending { --mk: #b3142a; animation: cv-bob 1s ease-in-out infinite alternate; }
.cv-mark.on { transform-origin: 50% 100%; box-shadow: 0 0 0 4px var(--cv-dark), 0 6px 16px rgba(61,31,22,.35); }
@keyframes cv-bob { to { margin-top: -6px; } }

.cv-tools { position: absolute; left: 12px; top: 12px; display: flex; gap: 2px; padding: 5px; }
.cv-tools button { display: inline-flex; align-items: center; gap: 7px; font: inherit; font-size: 13px; font-weight: 650; border: 0; background: transparent; color: var(--cv-ink); padding: 0 12px; border-radius: 13px; cursor: pointer; white-space: nowrap; min-height: 40px; transition: background .18s, color .18s, transform .12s; }
.cv-tools button:hover { background: rgba(61,31,22,.07); } .cv-tools button:active { transform: scale(.95); } .cv-tools svg { flex: none; }
.cv-tools button[aria-pressed="true"] { background: var(--cv-dark); color: #fff; } .cv-tools [data-v="tour"] { color: var(--cv-accent); }
.cv-hud { position: absolute; left: 12px; bottom: 12px; display: flex; align-items: center; gap: 11px; padding: 7px 13px 7px 7px; font-size: 12px; font-weight: 650; color: var(--cv-muted); }
.cv-compass { width: 38px; height: 38px; border-radius: 50%; border: 1.5px solid rgba(61,31,22,.14); position: relative; background: #fff; padding: 0; cursor: pointer; }
.cv-needle { position: absolute; inset: 0; }
.cv-needle::before { content: ""; position: absolute; left: 50%; top: 11px; transform: translateX(-50%); border-left: 4px solid transparent; border-right: 4px solid transparent; border-bottom: 8px solid var(--cv-accent); }
.cv-needle::after { content: ""; position: absolute; left: 50%; bottom: 5px; transform: translateX(-50%); border-left: 4px solid transparent; border-right: 4px solid transparent; border-top: 11px solid #cbbdb5; }
.cv-needle i { position: absolute; left: 50%; top: 1px; transform: translateX(-50%); font-size: 9px; font-style: normal; font-weight: 800; line-height: 1; color: var(--cv-accent); }
.cv-scale span { display: block; height: 6px; border: 1.5px solid currentColor; border-top: 0; width: 60px; margin-bottom: 3px; } .cv-scale em { font-style: normal; }
.cv-hint { position: absolute; left: 50%; bottom: 18px; transform: translateX(-50%); padding: .5rem .9rem; border-radius: 999px; background: rgba(61,31,22,.86); color: #fff; font-size: .8rem; font-weight: 600; white-space: nowrap; pointer-events: none; transition: opacity .4s; }
.cv-hint.gone { opacity: 0; }

.cv-side { position: absolute; right: 12px; top: 12px; bottom: 12px; width: 248px; display: flex; flex-direction: column; overflow: hidden; }
.cv-find { display: flex; align-items: center; gap: 9px; padding: 0 14px; min-height: 48px; color: var(--cv-accent); border-bottom: 1px solid rgba(61,31,22,.1); flex: none; }
.cv-find input { flex: 1; min-width: 0; border: 0; background: none; font: inherit; font-size: 14.5px; color: var(--cv-ink); min-height: 44px; padding: 0; outline: none; box-shadow: none !important; } .cv-find input::placeholder { color: var(--cv-muted); opacity: 1; }
.cv-places { overflow-y: auto; padding: 6px; flex: 1; scrollbar-width: thin; }
.cv-chip { display: flex; align-items: center; gap: 10px; width: 100%; text-align: left; font: inherit; font-size: 13.5px; font-weight: 550; color: var(--cv-ink); background: none; border: 0; padding: 9px 10px; border-radius: 12px; cursor: pointer; transition: background .15s; }
.cv-chip:hover { background: rgba(61,31,22,.06); } .cv-chip i { width: 9px; height: 9px; border-radius: 3px; rotate: 45deg; flex-shrink: 0; background: var(--sw); }
.cv-chip.on { background: var(--cv-dark); color: #fff; } .cv-none { padding: 10px; font-size: 13px; color: var(--cv-muted); }

.cv-info { position: absolute; left: 12px; bottom: 74px; width: min(360px, calc(100% - 24px)); padding: 16px 17px; animation: cv-up .32s cubic-bezier(.2,.8,.2,1); }
@keyframes cv-up { from { transform: translateY(18px); opacity: 0; } }
.cv-photo { display: block; width: calc(100% + 34px); height: 148px; object-fit: cover; object-position: 50% 62%; margin: -16px -17px 13px; border-radius: 18px 18px 0 0; } .cv-photo[hidden] { display: none; } .cv.narrow .cv-photo { height: 118px; } .cv-info.photo .cv-x { background: rgba(255,253,251,.92); color: var(--cv-ink); }
.cv-info h3 { font-family: var(--display, inherit); font-size: 20px; line-height: 1.15; margin: 0 34px 0 0; font-weight: 650; letter-spacing: -.01em; }
.cv-info p { margin: 7px 0 0; font-size: 14px; line-height: 1.5; color: var(--text-2, #5d4a42); }
.cv-info small { display: block; margin-top: 7px; font-size: 12.5px; color: var(--cv-muted); }
.cv-info .cv-x { position: absolute; right: 9px; top: 9px; width: 38px; height: 38px; border: 0; background: none; font-size: 22px; line-height: 1; color: var(--cv-muted); cursor: pointer; border-radius: 12px; }
.cv-evs { display: grid; gap: 6px; margin-top: 11px; } .cv-evs a, .cv-evs div { display: flex; gap: 9px; align-items: center; padding: 9px 11px; border-radius: 13px; background: #fbecec; color: inherit; text-decoration: none; font-size: 13.5px; font-weight: 650; line-height: 1.25; } .cv-evs svg { color: var(--cv-accent); flex: none; } .cv-evs span span { display: block; font-weight: 500; font-size: 12.5px; color: var(--cv-muted); }
.cv-go { display: flex; align-items: center; gap: 8px; margin-top: 13px; font-size: 13.5px; font-weight: 600; } .cv-go svg { color: var(--cv-accent); flex: none; }
.cv-go select { flex: 1; min-width: 0; font: inherit; font-size: 13.5px; font-weight: 600; min-height: 42px; padding: 0 10px; border-radius: 12px; border: 1px solid rgba(61,31,22,.18); background: #fff; color: var(--cv-ink); }
.cv-way { margin-top: 10px; padding: 10px 12px; border-radius: 13px; background: var(--cv-dark); color: #fff; font-size: 13.5px; display: flex; justify-content: space-between; align-items: center; gap: 10px; } .cv-way b { font-family: var(--display, inherit); font-size: 18px; } .cv-way button { border: 0; background: rgba(255,255,255,.16); color: #fff; font: inherit; font-size: 12.5px; font-weight: 650; border-radius: 10px; padding: 8px 11px; cursor: pointer; }

.cv-banner { position: absolute; left: 50%; top: 12px; transform: translateX(-50%); display: flex; align-items: center; gap: 10px; padding: 8px 8px 8px 16px; font-size: 14px; font-weight: 650; z-index: 3; max-width: calc(100% - 20px); }
.cv-banner button { font: inherit; font-size: 13px; font-weight: 650; border: 0; border-radius: 12px; padding: 10px 13px; background: rgba(61,31,22,.08); color: var(--cv-ink); cursor: pointer; }
.cv.placing canvas { cursor: crosshair; } .cv.placing .cv-tools, .cv.placing .cv-side { display: none; }

.cv-tour { position: absolute; left: 50%; bottom: 22px; transform: translateX(-50%); width: min(520px, calc(100% - 24px)); color: #fff; padding: 16px 18px 18px; border-radius: 22px; background: rgba(47,21,14,.78); backdrop-filter: blur(10px); z-index: 2; animation: cv-up-c .4s cubic-bezier(.2,.8,.2,1); }
@keyframes cv-up-c { from { transform: translate(-50%, 24px); opacity: 0; } }
.cv-tour h3 { font-family: var(--display, inherit); font-size: 25px; font-weight: 650; line-height: 1.1; margin: 0 92px 9px 0; min-height: 34px; display: flex; align-items: center; letter-spacing: -.015em; } .cv-tour p { margin: 0; font-size: 14px; line-height: 1.45; opacity: .9; min-height: 2.9em; }
.cv-tour button { position: absolute; right: 13px; top: 13px; display: inline-flex; gap: 6px; align-items: center; border: 0; border-radius: 99px; min-height: 40px; padding: 0 15px 0 11px; font: inherit; font-size: 13px; font-weight: 650; background: #fff; color: var(--cv-dark); cursor: pointer; }
.cv-tour i { display: block; height: 4px; border-radius: 9px; margin-top: 13px; background: rgba(255,255,255,.22); overflow: hidden; } .cv-tour i::after { content: ""; display: block; height: 100%; width: calc(var(--k, 0) * 100%); background: #e9b957; border-radius: inherit; }
.cv.touring .cv-tools, .cv.touring .cv-side, .cv.touring .cv-hud, .cv.touring .cv-info { opacity: 0; pointer-events: none; }
.cv-tools, .cv-side, .cv-hud { transition: opacity .3s; }

.cv-loading { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 14px; font-size: 15px; font-weight: 600; color: var(--cv-muted); z-index: 4; background: var(--cv-bg, #f1ece2); transition: opacity .5s; } .cv-loading.gone { opacity: 0; pointer-events: none; }
.cv-loading i { width: 34px; height: 34px; background: linear-gradient(135deg, #f0cd86, #d4ad62 50%, #b98a3c); clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%); animation: cv-spin 1.3s ease-in-out infinite; } @keyframes cv-spin { 0% { transform: rotateY(0); } 100% { transform: rotateY(360deg); } }

.cv.narrow .cv-tools { left: auto; right: 10px; top: 10px; flex-direction: column; } .cv.narrow .cv-tools button { width: 44px; min-height: 44px; padding: 0; justify-content: center; } .cv.narrow .cv-tools span { display: none; }
.cv.narrow .cv-side { left: 10px; right: 66px; top: 10px; bottom: auto; width: auto; max-height: none; } .cv.narrow .cv-find { border-bottom: 0; } .cv.narrow .cv-places { display: none; } .cv.narrow.finding .cv-places { display: block; max-height: min(46vh, 330px); border-top: 1px solid rgba(61,31,22,.1); } .cv.narrow.finding .cv-side { z-index: 3; }
.cv.narrow .cv-info { left: 10px; right: 10px; bottom: 10px; width: auto; } .cv.narrow.card .cv-hud, .cv.narrow.card .cv-hint { opacity: 0; pointer-events: none; } .cv.narrow .cv-hud { left: 10px; bottom: 10px; }
@media (prefers-reduced-motion: reduce) { .cv *, .cv *::before, .cv *::after { animation: none !important; } }
`;

let cssAdded = false, introDone = false;

// The guided flight: where the camera is, what it looks at, what to say.
const TOUR = [
  [[-58, 30, 432], [-40, 2, 340], "The gate", "Everything starts here, where the avenue meets the main road."],
  [[-39, 17, 262], [-24, 6, 170], "The avenue", "Tree-lined all the way, past the farm plots and the old bus."],
  [[38, 27, 116], [-2, 1, 56], "Round garden", "Eight paths, one circle, and a ring of palms."],
  [[58, 25, 58], [0, 3, -4], "Main school building", "Two long wings of classrooms round an open courtyard."],
  [[74, 21, 8], [26, 2, -50], "Red field and stage", "Assemblies, performances, and the hall just behind."],
  [[14, 29, 16], [70, 3, -14], "Library and STEM", "Under one long metal roof: books at one end, labs at the other."],
  [[84, 19, -122], [34, 3, -82], "Hall and Alula's cafe", "A grass roof, small chairs, and a good place to wait for a friend."],
  [[-4, 38, -64], [-66, 2, -112], "Dormitory, gym and stores", "The gym is the first of the square blocks beside the road."],
  [[30, 27, -240], [-12, 3, -294], "Cafeteria", "Stepped seats like a horseshoe, and a round fountain in front."],
  [[84, 32, -346], [150, 0, -412], "Football field", "The top of the campus. When a match is live, you see it here."],
  [[330, 250, 150], [40, 0, -150], "The whole campus", "Tap any building to see what it is, or how to walk there."],
];

export function mountCampus(el, opts = {}) {
  const { tools = true, placesList = true, onMarker, onPlace } = opts;
  if (!cssAdded) { const s = document.createElement("style"); s.textContent = CSS; document.head.appendChild(s); cssAdded = true; }

  el.innerHTML = `
    <div class="cv ${placesList ? "has-places" : ""}">
      <canvas tabindex="0" aria-label="3D map of the campus. Drag to move, pinch or scroll to zoom, two fingers or right-drag to turn. Arrow keys move the map."></canvas>
      <div class="cv-labels"></div>
      ${tools ? `<div class="cv-card cv-tools" role="toolbar" aria-label="Map view">
        <button type="button" data-v="tour" title="Fly round the campus">${SVG(ICO.tour)}<span>Tour</span></button>
        <button type="button" data-v="time" title="Day, sunset or night">${SVG(ICO.day)}<span>Day</span></button>
        <button type="button" data-v="top" aria-pressed="false" title="Straight from above">${SVG(ICO.top)}<span>Top view</span></button>
        <button type="button" data-v="labels" aria-pressed="true" title="Show or hide the names">${SVG(ICO.names)}<span>Names</span></button>
        <button type="button" data-v="home" title="Back to the whole campus">${SVG(ICO.home)}<span>Whole campus</span></button>
      </div>` : ""}
      ${placesList ? `<aside class="cv-card cv-side"><label class="cv-find">${SVG(ICO.search, 19)}<input type="search" placeholder="Find a place" aria-label="Find a place" autocomplete="off" enterkeyhint="search"></label><nav class="cv-places" aria-label="Places"></nav></aside>` : ""}
      <div class="cv-card cv-hud">
        <button type="button" class="cv-compass" title="Turn north to the top left again" aria-label="Turn the map back"><span class="cv-needle"><i>N</i></span></button>
        <div class="cv-scale" aria-hidden="true"><span></span><em>50 m</em></div>
      </div>
      <section class="cv-card cv-info" hidden aria-live="polite"><button type="button" class="cv-x" aria-label="Close">×</button><img class="cv-photo" alt="" hidden><h3></h3><p></p><small></small><div class="cv-evs"></div>
        <div class="cv-go">${SVG(ICO.walk, 22)}<select aria-label="Walk here from"></select></div><div class="cv-way" hidden></div></section>
      <div class="cv-hint" aria-hidden="true">Drag to move, pinch to zoom, two fingers to turn</div>
      <div class="cv-card cv-banner" hidden><span></span><button type="button">Cancel</button></div>
      <section class="cv-tour" hidden aria-live="polite"><h3></h3><p></p><button type="button">${SVG(ICO.stop, 18)} Stop</button><i></i></section>
      <div class="cv-loading"><i></i>Building the campus…</div>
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
  const { scene, pickBoxes, places, U, plants, life, nav } = model;
  const buildMs = Math.round(performance.now() - t0);
  const camera = new THREE.PerspectiveCamera(38, 1, 2, 12000);

  // ---- light ----------------------------------------------------------------
  let time = "day", shadowDue = true, blend = null;
  const reflect = () => {                              // the sky gives the roofs and windows something to reflect
    if (lite) return;
    const pm = new THREE.PMREMGenerator(renderer), s2 = new THREE.Scene(); s2.add(model.sky.dome.clone());
    scene.environment?.dispose(); scene.environment = pm.fromScene(s2, 0, 0.1, 50).texture; pm.dispose();
  };
  const light = (a, b = a, t = 1) => { renderer.toneMappingExposure = model.setTime(a, b, t); shadowDue = true; };
  light(time); reflect();
  scene.traverse((o) => { if (o.material?.isMeshStandardMaterial) o.material.envMapIntensity = 0.22; });
  function setTime(next, ms = 1400) {
    if (!TIMES[next] || next === time && !blend) return;
    blend = { from: time, to: next, t0: performance.now(), ms: still ? 1 : ms }; time = next; redraw();
    const b = q('[data-v="time"]'); if (b) { b.innerHTML = `${SVG(ICO[next === "morning" ? "day" : next])}<span>${TIMES[next].label}</span>`; b.setAttribute("aria-label", `Light: ${TIMES[next].label}. Tap to change.`); }
  }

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
    const t = controls.target, d = camera.position.distanceTo(t);
    const m = 15 + d * 0.32, mx = Math.min(HX, m), mz = Math.min(HZ, m);
    const cx = Math.min(BX + HX - mx, Math.max(BX - HX + mx, t.x)), cz = Math.min(BZ + HZ - mz, Math.max(BZ - HZ + mz, t.z));
    if (cx !== t.x || cz !== t.z || t.y !== 0) {
      camera.position.x += cx - t.x; camera.position.z += cz - t.z; camera.position.y -= t.y;
      t.set(cx, 0, cz);
    }
  };
  let dirty = true, raf = 0, visible = true, inFrame = false, touched = performance.now();
  const wake = () => { if (!raf && !inFrame && visible) raf = requestAnimationFrame(frame); };
  const redraw = () => { dirty = true; wake(); };
  controls.addEventListener("change", wake);
  const hintEl = q(".cv-hint");
  if (matchMedia("(pointer: fine)").matches) hintEl.textContent = "Drag to move, scroll to zoom, right-drag to turn";
  let hintSeen = false;
  try { hintSeen = localStorage.getItem("kcms-map-hint") === "1"; } catch { /* ignore */ }
  const hideHint = () => { hintEl.classList.add("gone"); try { localStorage.setItem("kcms-map-hint", "1"); } catch { /* ignore */ } };
  if (hintSeen) hintEl.hidden = true;
  else { controls.addEventListener("start", hideHint); setTimeout(hideHint, 7000); }
  const lastCam = new THREE.Vector3(Infinity, 0, 0), lastTgt = new THREE.Vector3(), lastQ = new THREE.Quaternion();

  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const home = () => small()
    ? { t: V(14, 0, -132), p: V(262, 590, 316) }
    : { t: V(32, 0, -146), p: V(374, 372, 216) };
  // Keep the middle of the picture clear of the side list and the card.
  const off = { x: 0, y: 0 };
  function clearOfPanels() {
    const gx = !small() && placesList && !tour ? 130 : 0, gy = tour ? 34 : small() && !info.hidden ? Math.min(root.clientHeight * 0.3, (info.offsetHeight + 10) / 2) - 26 : 0;
    if (Math.abs(gx - off.x) < 0.5 && Math.abs(gy - off.y) < 0.5) { if (off.x === gx && off.y === gy) return false; off.x = gx; off.y = gy; } else { const k = still ? 1 : 0.16; off.x += (gx - off.x) * k; off.y += (gy - off.y) * k; }
    camera.setViewOffset(root.clientWidth, root.clientHeight, off.x, off.y, root.clientWidth, root.clientHeight); return true;
  }
  let fly = null;
  const flyTo = (t, p, ms = 1100) => { redraw(); fly = { t0: performance.now(), ms: still ? 1 : ms, fromT: controls.target.clone(), toT: t, fromP: camera.position.clone(), toP: p }; };

  // ---- labels and list ----------------------------------------------------
  const byId = Object.fromEntries(places.map((p) => [p.id, p])), hex = (c) => `#${new THREE.Color(c).getHexString()}`;
  for (const p of places) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "cv-label" + (p.major ? "" : " minor") + (p.icon ? " icon" : "");
    b.style.setProperty("--sw", hex(p.sw));
    b.innerHTML = p.icon ? `${p.icon} <span></span>` : "<i></i><span></span>";
    b.querySelector("span").textContent = p.name;
    b.addEventListener("click", () => select(p.id));
    labelBox.appendChild(b); p.el = b;
  }
  const list = q(".cv-places"), find = q(".cv-find input");
  if (list) {
    for (const p of [...places].sort((a, b) => (b.major ? 1 : 0) - (a.major ? 1 : 0) || a.name.localeCompare(b.name))) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "cv-chip";
      b.innerHTML = `<i style="--sw:${hex(p.sw)}"></i><span></span>`;
      b.querySelector("span").textContent = p.name;
      b.addEventListener("click", () => { root.classList.remove("finding"); find.blur(); select(p.id); });
      list.appendChild(b); p.chip = b;
    }
    const none = document.createElement("p"); none.className = "cv-none"; none.textContent = "No place with that name."; none.hidden = true; list.appendChild(none);
    const sift = () => { const w = find.value.trim().toLowerCase(); let n = 0; for (const p of places) { const hit = !w || `${p.name} ${p.note}`.toLowerCase().includes(w); p.chip.hidden = !hit; n += hit; } none.hidden = n > 0; };
    find.addEventListener("focus", () => root.classList.add("finding"));
    find.addEventListener("input", () => { root.classList.add("finding"); sift(); });
    find.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); [...list.querySelectorAll(".cv-chip")].find((c) => !c.hidden)?.click(); } if (e.key === "Escape") { root.classList.remove("finding"); find.blur(); } });
    canvas.addEventListener("pointerdown", () => { root.classList.remove("finding"); find.blur(); });
  }

  const ring = new THREE.Mesh(new THREE.RingGeometry(0.955, 1, 96), new THREE.MeshBasicMaterial({ color: 0xb3142a, transparent: true, opacity: 0.85, depthWrite: false, fog: false }));
  ring.rotation.x = -Math.PI / 2; ring.visible = false; scene.add(ring);

  const info = q(".cv-info"), pick = q(".cv-go select"), way = q(".cv-way");
  pick.innerHTML = `<option value="">Walk here from…</option>` + [...places].filter((p) => !p.icon).sort((a, b) => a.name.localeCompare(b.name)).map((p, i, all) => `<option value="${p.id}">${p.name}${all.filter((o) => o.name === p.name).length > 1 ? ` (${p.size.toLowerCase()})` : ""}</option>`).join("");
  let current = null, events = [];
  function focus(x, z, dist) {
    const dir = camera.position.clone().sub(controls.target).normalize();
    if (dir.y < 0.5) { dir.y = 0.5; dir.normalize(); }
    if (dir.y > 0.82) { const f = Math.sqrt((1 - 0.64) / Math.max(0.001, dir.x * dir.x + dir.z * dir.z)); dir.set(dir.x * f, 0.8, dir.z * f); if (Math.hypot(dir.x, dir.z) < 0.1) dir.set(0.42, 0.8, 0.43); dir.normalize(); }
    const t = V(x, 0, z), k = dist * (small() ? 1.3 : 1);
    flyTo(t, t.clone().add(dir.multiplyScalar(k)));
    setPressed("top", false);
  }
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  function select(id, { fly: go = true } = {}) {
    const p = byId[id]; if (!p) return;
    stopTour(); redraw(); clearRoute();
    current = id;
    places.forEach((o) => { o.el.classList.toggle("on", o.id === id); o.chip?.classList.toggle("on", o.id === id); });
    p.chip?.scrollIntoView?.({ block: "nearest", behavior: still ? "auto" : "smooth" });
    info.hidden = false; info.style.animation = "none"; void info.offsetWidth; info.style.animation = ""; root.classList.add("card");
    info.querySelector("h3").textContent = p.name;
    const ph = q(".cv-photo"); ph.hidden = true; info.classList.remove("photo");
    if (p.photo) { ph.onload = () => { if (current === id) { ph.hidden = false; info.classList.add("photo"); } }; ph.alt = `Photo: ${p.name}`; ph.src = `img/photos/${p.photo}.webp`; }
    info.querySelector("p").textContent = p.note;
    info.querySelector("p").hidden = !p.note;
    info.querySelector("small").textContent = p.size;
    info.querySelector("small").hidden = !p.size;
    q(".cv-evs").innerHTML = events.filter((e) => e.place === id).map((e) => { const inner = `${SVG(ICO.cal, 19)}<span>${esc(e.title)}<span>${esc(e.when)}</span></span>`; return e.link ? `<a href="${esc(e.link)}">${inner}</a>` : `<div>${inner}</div>`; }).join("");
    pick.value = ""; way.hidden = true;
    ring.visible = true; ring.position.set(p.x, 0.5, p.z); ring.userData.r = Math.max(6, p.dist * 0.28);
    if (go) focus(p.x, p.z, p.dist);
    onPlace?.(p);
  }
  function clearSel() {
    redraw(); clearRoute(); root.classList.remove("card");
    current = null; info.hidden = true; ring.visible = false;
    places.forEach((o) => { o.el.classList.remove("on"); o.chip?.classList.remove("on"); });
  }
  info.querySelector(".cv-x").addEventListener("click", clearSel);

  // ---- a walking route -------------------------------------------------------
  let route = null;
  const clearRoute = () => { if (route) { scene.remove(route.mesh, route.ghost); route.mesh.geometry.dispose(); route.a.remove(); route = null; redraw(); } way.hidden = true; };
  const routeMat = (ghost, W) => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: !ghost, side: THREE.DoubleSide, uniforms: { uTime: U.uTime, uGo: { value: 0 }, uA: { value: ghost ? 0.3 : 1 }, uW: { value: W } },
    vertexShader: "attribute vec2 aS; varying vec2 vS; void main(){ vS = aS; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: "varying vec2 vS; uniform float uTime, uGo, uA, uW; void main(){ if (vS.x > uGo) discard; float e = smoothstep(1., .82, abs(vS.y)); float c = fract((vS.x - uTime * 5. * uW + abs(vS.y) * uW) / (4.2 * uW)); float k = smoothstep(.0, .06, c) * smoothstep(.34, .28, c) * step(abs(vS.y), .62); gl_FragColor = vec4(mix(vec3(.703, .0785, .165), vec3(1., .97, .93), k), e * uA); }",
  });
  function showRoute(fromId, toId) {
    clearRoute();
    const a = byId[fromId], b = byId[toId]; if (!a || !b || a === b) return null;
    const r = findRoute(nav, a, b); if (!r) return null;
    const P = r.points, pos = [], s = [], idx = []; let d = 0;
    const xs = P.map((p) => p[0]), zs = P.map((p) => p[1]), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2, span = Math.max(60, Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)));
    const dist = span * (small() ? 2.3 : 1.55), W = Math.max(1.5, dist * 0.0062);
    P.forEach((p, i) => { const n = P[Math.min(P.length - 1, i + 1)], o = P[Math.max(0, i - 1)], dx = n[0] - o[0], dz = n[1] - o[1], l = Math.hypot(dx, dz) || 1; if (i) d += Math.hypot(p[0] - o[0], p[1] - o[1]); pos.push(p[0] - dz / l * W, 0.62, p[1] + dx / l * W, p[0] + dz / l * W, 0.62, p[1] - dx / l * W); s.push(d, 1, d, -1); if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k, k - 1, k + 1); } });
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("aS", new THREE.Float32BufferAttribute(s, 2)); g.setIndex(idx);
    const mesh = new THREE.Mesh(g, routeMat(false, W)), ghost = new THREE.Mesh(g, routeMat(true, W)); mesh.renderOrder = 6; ghost.renderOrder = 5; scene.add(ghost, mesh);
    const dot = document.createElement("button"); dot.type = "button"; dot.className = "cv-label on"; dot.innerHTML = "<i></i><span></span>"; dot.querySelector("span").textContent = `Start: ${a.name}`; dot.addEventListener("click", () => {}); labelBox.appendChild(dot);
    route = { mesh, ghost, len: d, t0: performance.now(), a: dot, x: P[0][0], z: P[0][1] };
    const dir = V(0.36, 0.86, 0.36).normalize(), t = V(cx, 0, cz);
    flyTo(t, t.clone().addScaledVector(dir, dist), 1300);
    way.hidden = false; way.innerHTML = `<span><b>${r.minutes} min</b> on foot, ${r.metres} m</span><button type="button">Clear</button>`; way.querySelector("button").addEventListener("click", () => { pick.value = ""; clearRoute(); });
    return r;
  }
  pick.addEventListener("change", () => { if (!pick.value) return clearRoute(); if (!showRoute(pick.value, current)) { way.hidden = false; way.textContent = pick.value === current ? "You're already there." : "No walking route found."; } });

  // ---- tools --------------------------------------------------------------
  const setPressed = (v, on) => q(`[data-v="${v}"]`)?.setAttribute("aria-pressed", String(on));
  q(".cv-tools")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-v]"); if (!b) return;
    const v = b.dataset.v; touched = performance.now();
    if (v === "tour") startTour();
    if (v === "time") setTime(time === "day" ? "sunset" : time === "sunset" ? "night" : "day");
    if (v === "home") { clearSel(); setPressed("top", false); const h = home(); flyTo(h.t, h.p, 1100); }
    if (v === "top") {
      const on = b.getAttribute("aria-pressed") !== "true"; setPressed("top", on);
      const p = current && byId[current];
      const t = p ? V(p.x, 0, p.z) : V(30, 0, -15);
      if (on) flyTo(t, t.clone().add(V(0, p ? p.dist * 1.3 : (small() ? 1040 : 980), 0.01)));
      else { const h = home(); flyTo(h.t, h.p, 1100); }
    }
    if (v === "labels") { const on = b.getAttribute("aria-pressed") !== "true"; setPressed("labels", on); root.classList.toggle("no-labels", !on); }
  });
  q(".cv-compass").addEventListener("click", () => { const h = home(), d = camera.position.distanceTo(controls.target), t = controls.target.clone(); flyTo(t, t.clone().add(h.p.clone().sub(h.t).setLength(d)), 700); setPressed("top", false); });

  // ---- the tour ---------------------------------------------------------------
  const tourBox = q(".cv-tour"), STEP = 4600;
  const pathP = new THREE.CatmullRomCurve3(TOUR.map((s) => V(...s[0])), false, "centripetal"), pathT = new THREE.CatmullRomCurve3(TOUR.map((s) => V(...s[1])), false, "centripetal");
  let tour = null;
  function startTour() {
    if (tour) return; clearSel(); root.classList.add("touring"); tourBox.hidden = false; controls.enabled = false; fly = null;
    tour = { t0: performance.now() - (still ? 0 : 0), stop: -1, from: { p: camera.position.clone(), t: controls.target.clone() }, back: time, shade: 0 }; redraw();
  }
  function stopTour(done = false) {
    if (!tour) return; const back = tour.back; tour = null; tourBox.hidden = true; root.classList.remove("touring"); controls.enabled = true;
    camera.fov = 38; camera.updateProjectionMatrix();
    blend = null; time = back; light(back); reflect(); const h = home(); if (!done) controls.target.y = 0; flyTo(h.t, h.p, 1600);
  }
  tourBox.querySelector("button").addEventListener("click", () => stopTour());
  canvas.addEventListener("pointerdown", () => { if (tour) stopTour(); });
  const smooth = (k) => k * k * k * (k * (k * 6 - 15) + 10);
  function tourAt(now) {
    const n = TOUR.length - 1, lead = 1800, t = now - tour.t0, u = Math.min(n, Math.max(0, (t - lead) / STEP)), i = Math.min(n - 1, Math.floor(u)), f = u - i;
    if (t > lead + n * STEP + 2600) return stopTour(true);
    const e = still ? i + Math.round(f) : i + smooth(f) * 0.86 + f * 0.14, p = pathP.getPoint(e / n), l = pathT.getPoint(e / n);
    if (t < lead && !still) { const k = smooth(t / lead); p.lerpVectors(tour.from.p, p, k); l.lerpVectors(tour.from.t, l, k); }
    camera.position.copy(p); controls.target.copy(l); camera.lookAt(l); camera.fov = 38 + 8 * Math.min(1, t / lead) * (1 - Math.max(0, (e - (n - 1)))); camera.updateProjectionMatrix();
    const s = Math.round(e); if (s !== tour.stop) { tour.stop = s; tourBox.querySelector("h3").textContent = TOUR[s][2]; tourBox.querySelector("p").textContent = TOUR[s][3]; }
    tourBox.style.setProperty("--k", (e / n).toFixed(4));
    // A whole day passes on the way: morning at the gate, evening at the top.
    if (!lite && now - tour.shade > 220) { tour.shade = now; const d = e / n; if (d < 0.3) light("morning", "day", d / 0.3); else if (d < 0.55) light("day"); else if (d < 0.8) light("day", "sunset", (d - 0.55) / 0.25); else light("sunset", "night", Math.min(1, (d - 0.8) / 0.18)); }
  }

  // ---- markers (Trace it tags) -------------------------------------------
  let markers = [];
  function setMarkers(marks) {
    redraw();
    markers.forEach((m) => m.el.remove());
    markers = (marks ?? []).map((m) => {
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
  // What's on, and where: [{ place: place id, title, when, link, live }]
  function setEvents(listOf) {
    events.forEach((e) => e.el?.remove()); redraw(); life.stopMatch();
    events = (listOf ?? []).filter((e) => byId[e.place]);
    const seen = new Map();
    for (const e of events) {
      if (e.live) { life.startMatch(); life.update(3); }
      if (seen.has(e.place)) { seen.get(e.place).n++; continue; }
      const b = document.createElement("button"); b.type = "button"; b.className = `cv-event${e.live ? " live" : ""}`; e.n = 1; e.el = b; seen.set(e.place, e);
      b.innerHTML = `${e.live ? "<u></u>" : SVG(ICO.cal, 16)}<span>${esc(e.title)}<small>${esc(e.when)}</small></span>`;
      b.addEventListener("click", () => select(e.place)); labelBox.appendChild(b);
    }
    for (const e of seen.values()) if (e.n > 1) e.el.querySelector("small").textContent = `${e.when}, and ${e.n - 1} more`;
    if (current) select(current, { fly: false });
  }

  // ---- placing a tag -------------------------------------------------------
  const banner = q(".cv-banner");
  let placing = null;
  function startPlacing(text, cb) {
    stopTour(); placing = cb; root.classList.add("placing");
    banner.querySelector("span").textContent = text; banner.hidden = false;
    clearSel();
  }
  function stopPlacing() { placing = null; root.classList.remove("placing"); banner.hidden = true; }
  banner.querySelector("button").addEventListener("click", () => { stopPlacing(); opts.onCancelPlacing?.(); });

  // ---- picking -------------------------------------------------------------
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hitP = new THREE.Vector3();
  let zoomV = 0; const zoomPt = new THREE.Vector3(); let hasZoomPt = false;
  const aim = (e) => { const r = canvas.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera); };
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault(); e.stopImmediatePropagation();
    if (tour) return;
    fly = null; touched = performance.now();
    aim(e); hasZoomPt = !!ray.ray.intersectPlane(plane, zoomPt);
    const d = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    zoomV += Math.max(-0.6, Math.min(0.6, d * 0.0016));
    redraw();
  }, { capture: true, passive: false });
  const hit = () => {
    let best = null, bestD = Infinity;
    for (const pb of pickBoxes) if (ray.ray.intersectBox(pb.box, hitP)) { const d = hitP.distanceTo(ray.ray.origin); if (d < bestD) { bestD = d; best = pb.place; } }
    return best;
  };
  let down = null, tapAt = 0;
  canvas.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; fly = null; touched = performance.now(); wake(); });
  canvas.addEventListener("pointerup", (e) => {
    touched = performance.now();
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    aim(e);
    if (placing) {
      if (!ray.ray.intersectPlane(plane, hitP)) return;
      if (hitP.x < BOARD.x0 || hitP.x > BOARD.x1 || hitP.z < BOARD.z0 || hitP.z > BOARD.z1) return;
      const cb = placing; stopPlacing();
      const near = nearestPlace(hitP.x, hitP.z);
      cb({ x: Math.round(hitP.x * 10) / 10, z: Math.round(hitP.z * 10) / 10, near: near.place, distance: near.distance });
      return;
    }
    // Two quick taps zoom in on that spot, as in other map apps.
    if (performance.now() - tapAt < 320 && ray.ray.intersectPlane(plane, hitP)) { tapAt = 0; const d = Math.max(controls.minDistance, camera.position.distanceTo(controls.target) * 0.5), t = V(hitP.x, 0, hitP.z); flyTo(t, t.clone().add(camera.position.clone().sub(controls.target).setLength(d)), 500); return; }
    tapAt = performance.now();
    const best = hit(); if (best) select(best); else clearSel();
  });
  if (matchMedia("(pointer: fine)").matches) canvas.addEventListener("pointermove", (e) => { if (e.buttons || placing || tour) return; aim(e); canvas.style.cursor = hit() ? "pointer" : ""; });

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
    places.forEach((p) => { p.box = null; });
    redraw();
  }
  const ro = new ResizeObserver(resize); ro.observe(root); resize();
  const h0 = home(); controls.target.copy(h0.t);
  // The campus grows out of the ground the first time it opens.
  let intro = !still && !introDone && opts.intro !== false ? { t0: 0 } : null; introDone = true;
  camera.position.copy(intro ? h0.t.clone().add(h0.p.clone().sub(h0.t).applyAxisAngle(V(0, 1, 0), -0.42).multiplyScalar(1.22)) : h0.p); controls.update();
  if (intro) U.uRise.value = 0;

  const io = new IntersectionObserver((en) => { visible = en[0].isIntersecting; if (visible) redraw(); });
  io.observe(root);

  // Names: the most important first; one that would cover another is hidden.
  let ui = [], uiAt = 0;
  const size = (o) => (o.box ??= [o.el.offsetWidth || 60, o.el.offsetHeight || 24]);
  function layoutNames(w, h, dist) {
    const boxes = [], free = (x0, y0, x1, y1) => boxes.every((b) => x1 < b[0] || x0 > b[2] || y1 < b[1] || y0 > b[3]);
    const put = (o, x, y, z, must) => {
      v3.set(x, y, z).project(camera);
      if (v3.z >= 1 || Math.abs(v3.x) > 1.08 || Math.abs(v3.y) > 1.08) { o.el.style.visibility = "hidden"; return; }
      const [bw, bh] = size(o), ax = (v3.x * 0.5 + 0.5) * w, X = ax > 0 && ax < w ? Math.max(bw / 2 + 6, Math.min(w - bw / 2 - 6, ax)) : ax, Y = (-v3.y * 0.5 + 0.5) * h, r = [X - bw / 2 - 3, Y - bh - 14, X + bw / 2 + 3, Y - 6], ok = must || free(...r);
      if (ok) boxes.push(r);
      o.el.style.visibility = ""; o.el.classList.toggle("hide", !ok);
      o.el.style.transform = `translate(${X.toFixed(1)}px, ${Y.toFixed(1)}px) translate(-50%, calc(-100% - 9px))`;
    };
    if (!ui.length || performance.now() - uiAt > 400) { uiAt = performance.now(); const R = root.getBoundingClientRect(); ui = [".cv-tools", ".cv-side", ".cv-info", ".cv-hud"].map(q).filter((e) => e && !e.hidden).map((e) => e.getBoundingClientRect()).filter((r) => r.width).map((r) => [r.left - R.left, r.top - R.top, r.right - R.left, r.bottom - R.top]); }
    boxes.push(...ui);
    if (current) put(byId[current], byId[current].x, byId[current].h, byId[current].z, true);
    if (route) put(route.labelled ??= { el: route.a }, route.x, 2, route.z, true);
    for (const m of markers) { v3.set(m.x, 3, m.z).project(camera); const on = v3.z < 1 && Math.abs(v3.x) < 1.05 && Math.abs(v3.y) < 1.05; m.el.style.display = on ? "" : "none"; if (on) { const X = (v3.x * 0.5 + 0.5) * w, Y = (-v3.y * 0.5 + 0.5) * h; m.el.style.transform = `translate(${X}px, ${Y}px) translate(-50%, -100%)`; boxes.push([X - 20, Y - 46, X + 20, Y]); } }
    for (const e of events) if (e.el) { const p = byId[e.place]; put(e, p.x, p.h + (p.id === current ? 7 : 3), p.z, false); }
    for (const p of places) {
      if (p.id === current) continue;
      if (!(p.major || p.icon || dist < 430)) { p.el.style.visibility = "hidden"; continue; }
      if (p.icon) { const far = dist > 260; if (p.far !== far) { p.far = far; p.box = null; p.el.classList.toggle("far", far); } }
      put(p, p.x, p.h, p.z, false);
    }
  }

  let lastDraw = 0, slow = 0, quick = 0, lastFrame = 0;
  const animate = !still;
  function frame(now) {
    raf = 0;
    if (!visible) return;
    inFrame = true;
    if (intro) {
      if (!intro.t0) { intro.t0 = now; q(".cv-loading").classList.add("gone"); setTimeout(() => q(".cv-loading")?.remove(), 600); }
      const k = Math.min(1, (now - intro.t0) / 2300); U.uRise.value = 0.05 + 0.75 * (1 - (1 - k) ** 2); if (!intro.fly) { intro.fly = true; flyTo(h0.t, h0.p, 2500); } if (k === 1) { intro = null; U.uRise.value = 9; } dirty = true;
      if (!lite) shadowDue = true;
    }
    if (blend) { const k = Math.min(1, (now - blend.t0) / blend.ms); if (!lite || k === 1) light(blend.from, blend.to, smooth(k)); dirty = true; if (k === 1) { blend = null; reflect(); } }
    if (tour) { tourAt(now); dirty = true; }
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
    if (!tour) { controls.update(); clampTarget(); }
    if (clearOfPanels()) dirty = true;
    // Only draw when the view really changed (the controls' glide never quite stops).
    const camMoved = camera.position.distanceToSquared(lastCam) > 1e-6 || controls.target.distanceToSquared(lastTgt) > 1e-6
      || 1 - Math.abs(camera.quaternion.dot(lastQ)) > 1e-9;
    const moving = camMoved || !!fly || !!tour || Math.abs(zoomV) > 0.0005, dist = camera.position.distanceTo(controls.target);
    // People, birds and leaves keep moving, a little slower from far away; after
    // a minute and a half without a touch everything rests to save the battery.
    const alive = animate && now - touched < 90000, due = alive && now - lastDraw > (dist < 260 ? 32 : lite ? 90 : 48);
    if (!dirty && !moving && !due) { inFrame = false; if (alive) raf = requestAnimationFrame(frame); return; }
    // Weak phone? Draw a little less sharply while moving, and sharply again when still.
    if (moving && lastFrame && now - lastFrame < 250) { if (now - lastFrame > 34) { slow++; quick = 0; } else if (++quick > 40) { slow = 0; quick = 0; } if (slow > 9 && res > 0.9) { slow = 0; res = Math.max(0.85, res * 0.82); renderer.setPixelRatio(res); renderer.setSize(root.clientWidth, root.clientHeight, false); } }
    else if (!moving && res < fullRes && now - touched > 700) { res = fullRes; renderer.setPixelRatio(res); renderer.setSize(root.clientWidth, root.clientHeight, false); setTimeout(() => { res = Math.min(res, fullRes); }, 0); }
    lastFrame = moving ? now : 0;
    lastCam.copy(camera.position); lastTgt.copy(controls.target); lastQ.copy(camera.quaternion);
    dirty = false; lastDraw = now;
    if (animate) { U.uTime.value = now / 1000; life.people.visible = dist < 520 || !!tour; if (life.people.visible || life.flock) life.update(now / 1000); }
    if (ring.visible) { const s = ring.userData.r * (1 + 0.04 * Math.sin(now / 300)); ring.scale.set(s, s, 1); }
    if (route) { const k = still ? 1 : Math.min(1, (now - route.t0 - 500) / 1500); route.mesh.material.uniforms.uGo.value = route.ghost.material.uniforms.uGo.value = Math.max(0, k) * route.len + (k >= 1 ? 1 : 0); if (k < 1) dirty = true; }
    const w = root.clientWidth, h = root.clientHeight;
    camera.updateMatrixWorld();
    if (!tour) layoutNames(w, h, dist);
    const az = controls.getAzimuthalAngle();
    const up = new THREE.Vector2(-Math.sin(az), -Math.cos(az)), rt = new THREE.Vector2(Math.cos(az), -Math.sin(az));
    needle.style.transform = `rotate(${Math.atan2(north.dot(rt), north.dot(up))}rad)`;
    right.setFromMatrixColumn(camera.matrixWorld, 0); right.y = 0; right.normalize();
    tA.copy(controls.target).project(camera);
    tB.copy(controls.target).addScaledVector(right, 10).project(camera);
    const pxPerM = (Math.abs(tB.x - tA.x) * 0.5 * w) / 10;
    const step = [5, 10, 20, 50, 100, 200, 500].find((s) => s * pxPerM >= 46) ?? 500;
    scaleEl.style.width = `${Math.round(step * pxPerM)}px`; scaleTxt.textContent = `${step} m`;
    if (shadowDue) { shadowDue = false; renderer.shadowMap.needsUpdate = true; plants.update(camera, true); renderer.render(scene, camera); }
    plants.update(camera);
    renderer.render(scene, camera);
    inFrame = false;
    if (!raf && (dirty || moving || alive || intro || blend)) raf = requestAnimationFrame(frame);
  }
  if (!intro) { q(".cv-loading").classList.add("gone"); setTimeout(() => q(".cv-loading")?.remove(), 600); }
  raf = requestAnimationFrame(frame);
  window.__frames = () => renderer.info.render.frame;
  window.__campusInfo = () => ({ buildMs, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, lite, time, res, plants: plants.total,
    polarDeg: Math.round(controls.getPolarAngle() * 180 / Math.PI), azimuthDeg: Math.round(controls.getAzimuthalAngle() * 180 / Math.PI),
    target: [Math.round(controls.target.x), Math.round(controls.target.z)], distance: Math.round(camera.position.distanceTo(controls.target)) });

  return {
    places, select, clear: clearSel, setMarkers, setEvents, startPlacing, stopPlacing, lite, setTime, showRoute, startTour, stopTour,
    focusOn: (x, z, dist = 70) => { stopTour(); focus(x, z, dist); },
    home: () => { clearSel(); const h = home(); flyTo(h.t, h.p, 1100); },

    destroy() { cancelAnimationFrame(raf); visible = false; ro.disconnect(); io.disconnect(); controls.dispose(); scene.traverse((o) => { o.geometry?.dispose?.(); }); renderer.dispose(); renderer.forceContextLoss?.(); el.innerHTML = ""; },
  };
}
