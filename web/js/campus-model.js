// Kallamino campus: the 3D site model (geometry only, no page UI).
// Everything is in metres. x = east on the map screenshots, z = down on them,
// 0,0 = middle of the main school building. Traced from satellite screenshots,
// so positions are close (about 5-15 m), not surveyed.
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/+esm";
import { mergeGeometries } from "https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/utils/BufferGeometryUtils.js/+esm";
import { C, PLACES } from "./campus-places.js";
import { buildPlants, leafTexture, seeded } from "./campus-trees.js";
import { buildSky, buildHills, applyTime } from "./campus-light.js";

export { THREE };

const S = 0.327, OX = 395, OY = 1580;
const ov = (x, y) => [(x - OX) * S, (y - OY) * S];          // wide screenshot pixel -> metres
const f9 = (x, y) => [(0.8 * x - 502) * S, (0.8 * y - 85) * S]; // farm-plots screenshot pixel -> metres
const rad = (d) => (d * Math.PI) / 180;

export const BOARD = { x0: -178, x1: 236, z0: -458, z1: 428 };

// ---------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------
export function buildCampus({ shadowSize = 4096, lite = false } = {}) {
  const scene = new THREE.Scene();
  const circles = [], segs = [], rects = [], pickables = [], trees = [], hedges = [], bcircles = [];
  // For the painted ground: building outlines, walls, roads.
  const prints = [], walls = [], roads = [], paved = [];
  const random = seeded(20261);
  const BW = BOARD.x1 - BOARD.x0, BD = BOARD.z1 - BOARD.z0;
  // Shared by every material: time, the build-up effect, soft ground shadows, night.
  const U = { uTime: { value: 0 }, uRise: { value: 9 }, uAO: { value: null }, uDet: { value: null }, uGlow: { value: null }, uBoard: { value: new THREE.Vector4(BOARD.x0, BOARD.z0, BW, BD) }, uNight: { value: 0 }, uCloudy: { value: lite ? 0 : 0.13 } };
  const sway = { uTime: U.uTime };

  // light
  const hemi = new THREE.HemisphereLight(0xffffff, 0xd6cab6, 1.05);
  const sun = new THREE.DirectionalLight(0xfff3e2, 2.1);
  sun.position.set(-300, 430, 260);
  sun.target.position.set(30, 0, -20);
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  Object.assign(sun.shadow.camera, { left: -470, right: 470, top: 470, bottom: -470, near: 10, far: 1500 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 940 / shadowSize * 2.2;
  scene.add(hemi, sun, sun.target);
  scene.fog = new THREE.Fog(0xf1ece2, 700, 2700);

  // ---- shader add-ons ------------------------------------------------------
  // ground: soft shadows painted under trees and round walls, drifting cloud shade.
  // rise:   the campus grows out of the ground when the map opens.
  // plant:  wind, and growing from the root.
  const patch = (mat, { ground = false, rise = false, plant = false, earth = false } = {}) => {
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      let vs = "uniform float uTime, uRise;\nvarying vec2 vWXZ;\n" + sh.vertexShader, fs = "uniform float uTime, uNight, uCloudy; uniform sampler2D uAO, uDet, uGlow; uniform vec4 uBoard;\nvarying vec2 vWXZ;\n" + sh.fragmentShader;
      const grow = "float rk(vec2 p){ float k = clamp((uRise * 1000. - distance(p, vec2(15., -70.))) / 170., 0., 1.); return k * k * (3. - 2. * k) + sin(k * 3.14159) * .16; }\n";
      if (rise || plant) vs = grow + vs.replace("varying vec2 vWXZ;", "varying vec2 vWXZ;");
      if (rise || plant) vs = vs.replace(/^float rk[^\n]*\n/, "").replace("void main() {", `${grow}void main() {`);
      let add = "";
      if (plant) add = `
        #ifdef USE_INSTANCING
          vec2 ip = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
          float ph = ip.x * .13 + ip.y * .07, kh = max(position.y, 0.) * .045;
          transformed.x += sin(uTime * 1.5 + ph) * kh * (.6 + .4 * sin(uTime * .37 + ph * .3)); transformed.z += cos(uTime * 1.2 + ph * 1.3) * kh * .8;
          transformed *= rk(ip);
          vWXZ = ip;
        #endif`;
      else if (rise) add = "\n        { vec4 w0 = modelMatrix * vec4(transformed, 1.); vWXZ = w0.xz; transformed.y *= rk(w0.xz); }";
      else add = "\n        vWXZ = (modelMatrix * vec4(transformed, 1.)).xz;";
      vs = vs.replace("#include <begin_vertex>", `#include <begin_vertex>${add}`);
      if (ground) fs = fs.replace("#include <map_fragment>", `#include <map_fragment>
        { vec2 uvB = vec2((vWXZ.x - uBoard.x) / uBoard.z, 1. - (vWXZ.y - uBoard.y) / uBoard.w);
          if (uvB.x > 0. && uvB.x < 1. && uvB.y > 0. && uvB.y < 1.) diffuseColor.rgb *= texture2D(uAO, uvB).rgb;
          ${earth ? "float dt = texture2D(uDet, vWXZ * .085).r * .5 + texture2D(uDet, vWXZ * .31 + .37).r * .5; diffuseColor.rgb *= .84 + .32 * dt;" : "diffuseColor.rgb *= .93 + .14 * texture2D(uDet, vWXZ * .23).r;"}
          if (uCloudy > 0.) { float cl = texture2D(uDet, vWXZ * .0011 + uTime * .0016).r; diffuseColor.rgb *= 1. - uCloudy * smoothstep(.46, .66, cl) * (1. - uNight); } }`);
      if (ground) fs = fs.replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        if (uNight > 0.) { vec2 uvG = vec2((vWXZ.x - uBoard.x) / uBoard.z, 1. - (vWXZ.y - uBoard.y) / uBoard.w); if (uvG.x > 0. && uvG.x < 1. && uvG.y > 0. && uvG.y < 1.) totalEmissiveRadiance += uNight * texture2D(uGlow, uvG).r * vec3(1., .56, .22) * .3; }`);
      sh.vertexShader = vs; sh.fragmentShader = fs;
    };
    mat.customProgramCacheKey = () => `k${+ground}${+rise}${+plant}${+earth}`;
    return mat;
  };
  const depthFor = (opt) => patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), opt);
  const riseDepth = depthFor({ rise: true }), plantDepth = depthFor({ plant: true });

  // ---- textures ------------------------------------------------------------
  const canvasTex = (w, h, draw, srgb = true) => {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    draw(c.getContext("2d"), w, h);
    const t = new THREE.CanvasTexture(c);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = lite ? 2 : 8;
    return t;
  };
  // Four windows side by side, so a lit classroom sits next to a dark one at night.
  const Q = lite ? 0.5 : 1, WT = 1024 * Q, HT = 256 * Q;
  const eachWindow = (x, fn) => { for (let i = 0; i < 4; i++) { x.save(); x.scale(Q, Q); x.translate(i * 256, 0); fn(i); x.restore(); } };
  const windowTex = canvasTex(WT, HT, (x) => {
    x.fillStyle = C.wall; x.fillRect(0, 0, WT, HT);
    for (let i = 0; i < 900 * Q; i++) { x.fillStyle = `rgba(${random() < 0.5 ? "120,95,70" : "255,255,255"},${random() * 0.05})`; x.fillRect(random() * WT, random() * HT, 2 + random() * 26, 1 + random() * 3); }
    const g = x.createLinearGradient(0, 0, 0, HT); g.addColorStop(0, "rgba(84,58,40,.42)"); g.addColorStop(0.16, "rgba(84,58,40,.1)"); g.addColorStop(0.3, "rgba(84,58,40,0)"); g.addColorStop(0.84, "rgba(84,58,40,0)"); g.addColorStop(1, "rgba(84,58,40,.2)"); x.fillStyle = g; x.fillRect(0, 0, WT, HT);
    eachWindow(x, () => {
      x.fillStyle = "#b79a83"; x.fillRect(0, 222, 256, 34); x.fillStyle = "rgba(60,35,25,.25)"; x.fillRect(0, 220, 256, 3);       // painted base
      x.fillStyle = "rgba(70,48,34,.28)"; x.fillRect(56, 66, 150, 106); x.fillStyle = "#e9e0d2"; x.fillRect(50, 58, 156, 108);        // frame and its shadow
      const s = x.createLinearGradient(58, 66, 150, 158); s.addColorStop(0, "#9fb6c6"); s.addColorStop(0.45, "#5f7382"); s.addColorStop(1, "#3f4d59"); x.fillStyle = s; x.fillRect(58, 66, 140, 92);
      x.fillStyle = "rgba(255,255,255,.2)"; x.beginPath(); x.moveTo(70, 66); x.lineTo(98, 66); x.lineTo(66, 158); x.lineTo(58, 158); x.lineTo(58, 108); x.fill();
      x.fillStyle = "#e9e0d2"; for (const px of [102, 148]) x.fillRect(px, 66, 5, 92); x.fillRect(58, 96, 140, 5);
      x.fillStyle = "#d9cdbb"; x.fillRect(44, 166, 168, 9); x.fillStyle = "rgba(60,40,28,.3)"; x.fillRect(44, 175, 168, 5);
    });
  });
  windowTex.wrapT = THREE.ClampToEdgeWrapping;
  const litTex = canvasTex(WT / 2, HT / 2, (x) => {
    x.fillStyle = "#000"; x.fillRect(0, 0, WT, HT); x.scale(0.5, 0.5);
    eachWindow(x, (i) => { const c = ["#ffca78", "#3a2412", "#ffdba0", "#d98a3c"][i]; const g = x.createLinearGradient(0, 66, 0, 158); g.addColorStop(0, c); g.addColorStop(1, i === 1 ? "#1d1008" : "#b8702c"); x.fillStyle = g; x.fillRect(58, 66, 140, 92); x.fillStyle = "#000"; for (const px of [102, 148]) x.fillRect(px, 66, 5, 92); x.fillRect(58, 96, 140, 5); });
  });
  litTex.wrapT = THREE.ClampToEdgeWrapping;
  // Corrugated iron: narrow waves, sheet joints, a little weather.
  const roofTex = canvasTex(256, 256, (x) => {
    for (let i = 0; i < 256; i++) { const v = 214 + 34 * Math.sin((i / 256) * Math.PI * 2 * 12); x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(i, 0, 1, 256); }
    for (let i = 0; i < 70; i++) { const w = 6 + random() * 30, v = random() < 0.6 ? 90 : 255; x.fillStyle = `rgba(${v},${v * 0.86},${v * 0.72},${random() * 0.09})`; x.fillRect(random() * 256, random() * 256, w, 30 + random() * 120); }
    x.fillStyle = "rgba(50,30,20,.34)"; x.fillRect(0, 0, 256, 3); x.fillStyle = "rgba(255,255,255,.2)"; x.fillRect(0, 3, 256, 2);
  });
  const fieldTex = canvasTex(128, 128, (x) => {
    x.fillStyle = "#f7f2ea"; x.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 128; i += 16) { x.fillStyle = "rgba(110,80,48,.26)"; x.fillRect(i, 0, 6, 128); x.fillStyle = "rgba(255,255,255,.3)"; x.fillRect(i + 7, 0, 3, 128); }
    for (let i = 0; i < 500; i++) { x.fillStyle = random() < 0.5 ? "rgba(112,132,70,.3)" : "rgba(90,62,38,.2)"; x.fillRect(random() * 128, random() * 128, 1.5, 3); }
  });
  const flowerTex = canvasTex(256, 256, (x, w, h) => {
    x.fillStyle = "#7f9f5f"; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 1500; i++) { x.fillStyle = `rgba(${random() < 0.5 ? "58,92,44" : "150,184,112"},${random() * 0.5})`; x.beginPath(); x.ellipse(random() * w, random() * h, 5, 2, random() * 6, 0, 7); x.fill(); }
    const cols = ["#f2c14e", "#e0567f", "#fbf5ea", "#cda3e8", "#e8604f", "#ffd6e0", "#c2274a"];
    for (let i = 0; i < 620; i++) { const px = random() * w, py = random() * h, r = 1.8 + random() * 2.4; x.fillStyle = "rgba(40,60,30,.35)"; x.beginPath(); x.arc(px + 1, py + 1.6, r, 0, 7); x.fill(); x.fillStyle = cols[i % cols.length]; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill(); x.fillStyle = "rgba(255,255,255,.5)"; x.beginPath(); x.arc(px - r * 0.3, py - r * 0.3, r * 0.35, 0, 7); x.fill(); }
  });
  // Soft grey noise that tiles: earth grain, and (very large) cloud shade.
  U.uDet.value = canvasTex(256, 256, (x) => {
    x.fillStyle = "#808080"; x.fillRect(0, 0, 256, 256);
    for (const [n, r, a] of [[90, 46, 0.16], [260, 20, 0.14], [900, 7, 0.16], [2600, 2, 0.2]]) for (let i = 0; i < n; i++) {
      const px = random() * 256, py = random() * 256, v = random() < 0.5 ? 0 : 255, rr = r * (0.5 + random());
      for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) { if (px + ox < -rr || px + ox > 256 + rr || py + oy < -rr || py + oy > 256 + rr) continue; if (r > 6) { const g = x.createRadialGradient(px + ox, py + oy, 0, px + ox, py + oy, rr); g.addColorStop(0, `rgba(${v},${v},${v},${a})`); g.addColorStop(1, `rgba(${v},${v},${v},0)`); x.fillStyle = g; } else x.fillStyle = `rgba(${v},${v},${v},${a})`; x.beginPath(); x.arc(px + ox, py + oy, rr, 0, 7); x.fill(); }
    }
  }, false);
  const tiled = (tex, rx, ry) => { const t = tex.clone(); t.repeat.set(rx, ry); t.needsUpdate = true; return t; };

  // ---- materials -----------------------------------------------------------
  const std = (o, p = { rise: true }) => patch(new THREE.MeshStandardMaterial({ roughness: 0.92, ...o }), p);
  const M = {
    wall: std({ map: windowTex, emissiveMap: litTex, emissive: 0xffffff, emissiveIntensity: 0 }),
    wallPlain: std({ color: C.wall }),
    white: std({ color: 0xf6f3ee }),
    concrete: std({ color: 0xd3ccc0 }),
    trim: std({ color: 0xece4d7, roughness: 0.8 }),
    door: std({ color: 0x6d4330, roughness: 0.6 }),
    tap: std({ color: C.tap, roughness: 0.4, metalness: 0.3 }),
    glass: std({ color: 0x2f3b46, roughness: 0.12, metalness: 0.2 }),
    tyre: std({ color: 0x2b2624 }),
  };
  const roofMats = new Map();
  // Walls of tall buildings repeat the window row on every floor; some walls have their own colour.
  const wallKinds = new Map(), plains = new Map();
  const wallMat = (tall, tint) => {
    if (!tall && !tint) return M.wall;
    const key = `${tall}|${tint}`; if (wallKinds.has(key)) return wallKinds.get(key);
    const up = (t) => { if (!tall) return t; const c = t.clone(); c.wrapT = THREE.RepeatWrapping; c.needsUpdate = true; return c; };
    const m = std({ map: up(windowTex), emissiveMap: up(litTex), emissive: 0xffffff, emissiveIntensity: 0, color: tint ?? 0xffffff });
    wallKinds.set(key, m); return m;
  };
  const plainMat = (tint) => { if (!tint) return M.wallPlain; if (!plains.has(tint)) plains.set(tint, std({ color: tint })); return plains.get(tint); };
  const roofMat = (color, plain = false) => {
    const key = `${color}-${plain}`;
    if (!roofMats.has(key)) { const metal = color === C.roofMetal; roofMats.set(key, std({ color: metal ? 0xb4babf : color, map: plain ? null : roofTex, roughness: metal ? 0.55 : 0.72, metalness: metal ? 0.12 : 0.02, side: THREE.DoubleSide })); }
    return roofMats.get(key);
  };
  const flatMats = new Map();
  const flatMat = (color, layer, map) => {
    const key = `${color}-${layer}-${map ? map.uuid : ""}`;
    if (!flatMats.has(key)) flatMats.set(key, patch(new THREE.MeshStandardMaterial({
      color, map: map ?? null, roughness: 0.96, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -layer, polygonOffsetUnits: -layer * 4,
    }), { ground: true }));
    return flatMats.get(key);
  };
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x6fa9bb, roughness: 0.08, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -16 });
  const layerY = (l) => 0.03 + l * 0.05;
  const remember = (mesh, place) => { if (place) { mesh.userData.place = place; pickables.push(mesh); } };
  const toWorld = (lx, lz, x, z, rot) => {
    const t = -rad(rot), c = Math.cos(t), s = Math.sin(t);
    return [x + lx * c + lz * s, z - lx * s + lz * c];
  };
  // Obstacles are bucketed into a grid so "is this spot free?" stays fast.
  const CELL = 24, PADMAX = 2.5, grid = new Map();
  let gridCount = -1;
  const cellKey = (cx, cz) => (cx + 500) * 1000 + (cz + 500);
  const addToGrid = (o, x0, z0, x1, z1) => {
    for (let cx = Math.floor((x0 - PADMAX) / CELL); cx <= Math.floor((x1 + PADMAX) / CELL); cx++)
      for (let cz = Math.floor((z0 - PADMAX) / CELL); cz <= Math.floor((z1 + PADMAX) / CELL); cz++) {
        const k = cellKey(cx, cz); let l = grid.get(k); if (!l) grid.set(k, (l = { c: [], r: [], s: [] })); l[o.t].push(o.o);
      }
  };
  const buildGrid = () => {
    grid.clear();
    for (const c of circles) addToGrid({ t: "c", o: c }, c.x - c.r, c.z - c.r, c.x + c.r, c.z + c.r);
    for (const r of rects) addToGrid({ t: "r", o: r }, r.x0, r.z0, r.x1, r.z1);
    for (const g of segs) addToGrid({ t: "s", o: g }, Math.min(g.ax, g.bx) - g.r, Math.min(g.az, g.bz) - g.r, Math.max(g.ax, g.bx) + g.r, Math.max(g.az, g.bz) + g.r);
    gridCount = circles.length + rects.length + segs.length;
  };
  const blocked = (x, z, pad = 1) => {
    if (x < BOARD.x0 + 3 || x > BOARD.x1 - 3 || z < BOARD.z0 + 3 || z > BOARD.z1 - 3) return true;
    if (gridCount !== circles.length + rects.length + segs.length) buildGrid();
    const cell = grid.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!cell) return false;
    return blockedBy(cell.c, cell.r, cell.s, x, z, Math.min(pad, PADMAX));
  };
  const blockedBy = (circles, rects, segs, x, z, pad) => {
    for (const c of circles) { const dx = x - c.x, dz = z - c.z; if (dx * dx + dz * dz < (c.r + pad) ** 2) return true; }
    for (const r of rects) if (x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad) return true;
    for (const s of segs) {
      const vx = s.bx - s.ax, vz = s.bz - s.az, L = vx * vx + vz * vz || 1;
      let t = ((x - s.ax) * vx + (z - s.az) * vz) / L; t = Math.max(0, Math.min(1, t));
      const dx = x - (s.ax + t * vx), dz = z - (s.az + t * vz);
      if (dx * dx + dz * dz < (s.r + pad) ** 2) return true;
    }
    return false;
  };

  // ---- ground pieces -------------------------------------------------------
  const flatMesh = (geo, color, layer, { x = 0, z = 0, rot = 0, place, map } = {}) => {
    const m = new THREE.Mesh(geo, color === C.water ? waterMat : flatMat(color, layer, map));
    m.rotation.x = -Math.PI / 2; m.receiveShadow = true;
    const g = new THREE.Group(); g.add(m); g.position.set(x, layerY(layer), z); g.rotation.y = -rad(rot);
    remember(m, place); scene.add(g);
    return g;
  };
  const rectFlat = (x, z, w, d, color, layer, { rot = 0, place, block = true, map } = {}) => {
    const geo = new THREE.PlaneGeometry(w, d);
    if (map) { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 7, uv.getY(i) * d / 7); }
    const g = flatMesh(geo, color, layer, { x, z, rot, place, map });
    if ([C.pave, C.asphalt, C.gravel, C.redfield].includes(color) && !rot) paved.push([x - w / 2, z - d / 2, x + w / 2, z + d / 2]);
    if (block) {
      if (rot === 0) rects.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
      else circles.push({ x, z, r: Math.hypot(w, d) / 2 });
    }
    return g;
  };
  const ellipseFlat = (x, z, rx, rz, color, layer, opts = {}) => {
    const g = flatMesh(new THREE.CircleGeometry(1, 40).scale(rx, rz, 1), color, layer, { x, z, ...opts });
    if (opts.block !== false) circles.push({ x, z, r: Math.max(rx, rz) });
    return g;
  };
  const circleFlat = (x, z, r, color, layer, opts = {}) => ellipseFlat(x, z, r, r, color, layer, opts);
  const ringFlat = (x, z, r0, r1, color, layer, opts = {}) => flatMesh(new THREE.RingGeometry(r0, r1, 56), color, layer, { x, z, ...opts });
  const polyFlat = (points, color, layer, opts = {}) =>
    flatMesh(new THREE.ShapeGeometry(new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)))), color, layer, opts);
  const strip = (P, width, color, layer) => {
    const pos = [], idx = [], uv = [];
    for (let i = 0; i < P.length; i++) {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
      const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1;
      const nx = (-dz / L) * width / 2, nz = (dx / L) * width / 2;
      pos.push(P[i].x + nx, 0, P[i].z + nz, P[i].x - nx, 0, P[i].z - nz); uv.push(0, i, 1, i);
      if (i < P.length - 1) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, flatMat(color, layer));
    m.position.y = layerY(layer); m.receiveShadow = true;
    scene.add(m);
  };
  const ribbon = (points, width, color, layer, { closed = false, block = true } = {}) => {
    const curve = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)), closed, "centripetal");
    const n = Math.max(6, Math.round(curve.getLength() / 1.5));
    const P = curve.getSpacedPoints(n);
    if (width >= 5) strip(P, width + 0.9, new THREE.Color(color).multiplyScalar(0.8).getHex(), layer - 1);   // kerb
    strip(P, width, color, layer);
    if (width > 1) roads.push({ P: P.map((p) => [p.x, p.z]), width });
    if (block) for (let i = 0; i < P.length - 1; i += 3) {
      const b = P[Math.min(P.length - 1, i + 3)];
      segs.push({ ax: P[i].x, az: P[i].z, bx: b.x, bz: b.z, r: width / 2 + 0.5 });
    }
  };
  const OV = (list) => list.map(([x, y]) => ov(x, y));

  // ---- buildings -----------------------------------------------------------
  const wallGeo = (w, h, d, floors = 1, shift = null) => {
    const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, mod = 3.6, off = shift ?? Math.floor(random() * 4) / 4;
    for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) {
      const k = f * 4 + i; let u = uv.getX(k), v = uv.getY(k);
      if (f < 2) u = off + u * Math.max(1, Math.round(d / mod)) / 4; else if (f > 3) u = off + u * Math.max(1, Math.round(w / mod)) / 4; else { u = 0.004; v = 0.6; }
      if (f < 2 || f > 3) v *= floors;
      uv.setXY(k, u, v);
    }
    return g;
  };
  // A bar between two points (ridges, eaves, gutters).
  const beam = (g, p, q, thick, high, mat, place) => {
    const X = new THREE.Vector3(q[0] - p[0], q[1] - p[1], q[2] - p[2]), L = X.length(); if (L < 0.05) return; X.normalize();
    const Z = new THREE.Vector3().crossVectors(X, new THREE.Vector3(0, 1, 0)).normalize(), Y = new THREE.Vector3().crossVectors(Z, X);
    const m = new THREE.Mesh(new THREE.BoxGeometry(L + thick * 0.8, high, thick), mat);
    m.matrixAutoUpdate = false; m.matrix.makeBasis(X, Y, Z).setPosition((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2);
    m.castShadow = m.receiveShadow = true; remember(m, place); g.add(m);
  };
  const roofFaces = (type, w, d, rh, o = 0.6, alongX = w >= d) => {
    const W = w + 2 * o, D = d + 2 * o, hx = W / 2, hz = D / 2;
    const a = [-hx, 0, -hz], b = [hx, 0, -hz], c = [hx, 0, hz], e = [-hx, 0, hz];
    let p, r0, r1, bars;
    if (type === "hip") {
      if (W >= D) { const r = (W - D) / 2; r0 = [-r, rh, 0]; r1 = [r, rh, 0]; p = [[a, r0, r1, b], [c, r1, r0, e], [b, r1, c], [e, r0, a]]; bars = [[a, r0], [e, r0], [b, r1], [c, r1]]; }
      else { const r = (D - W) / 2; r0 = [0, rh, -r]; r1 = [0, rh, r]; p = [[b, r0, r1, c], [e, r1, r0, a], [a, r0, b], [c, r1, e]]; bars = [[a, r0], [b, r0], [e, r1], [c, r1]]; }
      return { p, ridge: [r0, r1], bars, eaves: [[a, b], [b, c], [c, e], [e, a]], gables: [] };
    }
    if (alongX) { r0 = [-hx, rh, 0]; r1 = [hx, rh, 0]; p = [[a, r0, r1, b], [c, r1, r0, e]]; return { p, ridge: [r0, r1], bars: [], eaves: [[a, b], [c, e]], rakes: [[a, r0], [e, r0], [b, r1], [c, r1]], gables: [[[-hx + o, 0, -hz + o], [-hx + o, rh * (1 - o / hz), 0], [-hx + o, 0, hz - o]], [[hx - o, 0, hz - o], [hx - o, rh * (1 - o / hz), 0], [hx - o, 0, -hz + o]]] }; }
    r0 = [0, rh, -hz]; r1 = [0, rh, hz]; p = [[b, r0, r1, c], [e, r1, r0, a]];
    return { p, ridge: [r0, r1], bars: [], eaves: [[b, c], [e, a]], rakes: [[a, r0], [b, r0], [e, r1], [c, r1]], gables: [[[hx - o, 0, -hz + o], [0, rh * (1 - o / hx), -hz + o], [-hx + o, 0, -hz + o]], [[-hx + o, 0, hz - o], [0, rh * (1 - o / hx), hz - o], [hx - o, 0, hz - o]]] };
  };
  // Triangles with the iron sheets running down the slope.
  const facesGeo = (faces, su = 3, sv = 3.4) => {
    const pos = [], uv = [], A = new THREE.Vector3(), B = new THREE.Vector3(), N = new THREE.Vector3(), E = new THREE.Vector3(), Sl = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (const f of faces) {
      A.set(f[1][0] - f[0][0], f[1][1] - f[0][1], f[1][2] - f[0][2]); B.set(f[2][0] - f[0][0], f[2][1] - f[0][1], f[2][2] - f[0][2]); N.crossVectors(A, B).normalize(); if (N.y < 0) N.negate();
      E.crossVectors(up, N); if (E.lengthSq() < 1e-6) E.set(1, 0, 0); E.normalize(); Sl.crossVectors(N, E).normalize();
      for (let k = 1; k < f.length - 1; k++) for (const v of [f[0], f[k], f[k + 1]]) { pos.push(...v); uv.push((v[0] * E.x + v[2] * E.z) / su, (v[0] * Sl.x + v[1] * Sl.y + v[2] * Sl.z) / sv); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals();
    return g;
  };
  const roofGeo = (...a) => facesGeo(roofFaces(...a).p);
  const door = (g, x, z, side, h, place) => {          // side: 0 -z, 1 +z, 2 -x, 3 +x
    const along = side < 2, s = side % 2 ? 1 : -1, hd = Math.min(2.3, h - 0.7), add = (w, hh, t, off, y, mat, dx = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(along ? w : t, hh, along ? t : w), mat); m.position.set(x + (along ? dx : s * off), y, z + (along ? s * off : dx)); m.castShadow = mat === M.concrete; m.receiveShadow = true; remember(m, place); g.add(m); };
    add(1.7, hd + 0.2, 0.1, 0.03, hd / 2 + 0.1, M.trim); add(1.34, hd, 0.12, 0.06, hd / 2, M.door); add(0.3, 0.05, 0.16, 0.08, hd * 0.48, M.trim, 0.42); add(2.5, 0.16, 1.3, 0.62, 0.08, M.concrete);
  };
  const building = ({ x, z, rot = 0, place, parts }) => {
    const g = new THREE.Group();
    g.position.set(x, 0, z); g.rotation.y = -rad(rot);
    const inside = (lx, lz, self) => parts.some((p) => p !== self && Math.abs(lx - (p.x ?? 0)) < p.w / 2 && Math.abs(lz - (p.z ?? 0)) < p.d / 2);
    for (const p of parts) {
      const h = p.h ?? 4.2, px = p.x ?? 0, pz = p.z ?? 0, pl = p.place ?? place;
      const wall = new THREE.Mesh(wallGeo(p.w, h, p.d, p.floors, p.shift), p.windows === false ? plainMat(p.tint) : wallMat(p.floors > 1, p.tint));
      wall.position.set(px, h / 2, pz);
      wall.castShadow = wall.receiveShadow = true;
      remember(wall, pl); g.add(wall);
      const type = p.roof ?? "hip", color = p.color ?? C.roof, trim = roofMat(new THREE.Color(color).multiplyScalar(0.8).getHex(), true), at = (q) => [q[0] + px, q[1] + h, q[2] + pz];
      const rmesh = (geo, mat, y = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(px, h + y, pz); m.castShadow = m.receiveShadow = true; remember(m, pl); g.add(m); };
      if (type === "flat") rmesh(new THREE.BoxGeometry(p.w + 0.5, 0.45, p.d + 0.5), roofMat(color, true), 0.22);
      else {
        const o = p.o ?? 0.6, rh = p.rh ?? Math.min(p.w, p.d) * (type === "gable" ? 0.22 : 0.3), R = roofFaces(type, p.w, p.d, rh, o, p.alongX ?? p.w >= p.d);
        rmesh(facesGeo(R.p), roofMat(color));
        if (R.gables.length) rmesh(facesGeo(R.gables, 50, 50), M.wallPlain);
        if (!lite) {
          beam(g, at(R.ridge[0]), at(R.ridge[1]), 0.42, 0.16, trim, pl); for (const b of R.bars) beam(g, at(b[0]), at(b[1]), 0.34, 0.13, trim, pl);
          for (const b of [...R.eaves, ...(R.rakes ?? [])]) beam(g, at([b[0][0], b[0][1] - 0.1, b[0][2]]), at([b[1][0], b[1][1] - 0.1, b[1][2]]), 0.09, 0.3, M.trim, pl);
        }
      }
      // doors: one for about every classroom, on the long sides
      if (p.windows !== false && !lite) {
        const alongX = p.w >= p.d, L = alongX ? p.w : p.d, n = Math.max(1, Math.round(L / 3.6)), mod = L / n, doors = Math.max(1, Math.round(L / 9.5));
        for (const side of alongX ? [0, 1] : [2, 3]) for (let i = 0; i < doors; i++) {
          const k = Math.max(1, Math.min(n - 1, Math.round((i + 0.5) * n / doors))), o = -L / 2 + k * mod, s = side % 2 ? 1 : -1;
          const lx = alongX ? px + o : px + s * p.w / 2, lz = alongX ? pz + s * p.d / 2 : pz + o;
          if (n > 1 && !inside(lx, lz, p)) door(g, lx, lz, side, h, pl);
        }
      }
      const [wx, wz] = toWorld(px, pz, x, z, rot);
      circles.push({ x: wx, z: wz, r: Math.hypot(p.w, p.d) / 2 + 1.2 });
      bcircles.push({ x: wx, z: wz, r: Math.hypot(p.w, p.d) / 2 });
      prints.push({ x: wx, z: wz, w: p.w, d: p.d, rot, h, place: pl });
    }
    scene.add(g);
    return g;
  };
  const box = (x, z, w, h, d, mat, { rot = 0, y = 0, place, block = true } = {}) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y + h / 2, z); m.rotation.y = -rad(rot);
    m.castShadow = m.receiveShadow = true;
    remember(m, place); scene.add(m);
    if (block) { circles.push({ x, z, r: Math.hypot(w, d) / 2 + 0.5 }); if (y === 0 && h > 0.6) prints.push({ x, z, w, d, rot, h, place }); }
    return m;
  };
  const cylinder = (x, z, r, h, mat, { y = 0, seg = 18, place } = {}) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), mat);
    m.position.set(x, y + h / 2, z); m.castShadow = m.receiveShadow = true;
    remember(m, place); scene.add(m);
    return m;
  };
  const wallLine = (points, h, t = 0.35, mat = M.white, y = 0) => {
    for (let i = 0; i < points.length - 1; i++) {
      const [ax, az] = points[i], [bx, bz] = points[i + 1];
      const L = Math.hypot(bx - ax, bz - az), m = new THREE.Mesh(new THREE.BoxGeometry(L, h, t), mat);
      m.position.set((ax + bx) / 2, y + h / 2, (az + bz) / 2);
      m.rotation.y = -Math.atan2(bz - az, bx - ax);
      m.castShadow = m.receiveShadow = true; scene.add(m);
      if (h >= 1 && y === 0) {
        walls.push([ax, az, bx, bz]);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(L + 0.12, 0.12, t + 0.16), M.trim); cap.position.set(m.position.x, y + h + 0.05, m.position.z); cap.rotation.y = m.rotation.y; cap.castShadow = true; scene.add(cap);
      }
    }
  };
  // A small car: body, dark windows, wheels.
  const carMats = [0xe9e3da, 0x8e1a2b, 0x5b6670, 0xd8c9a6, 0x3f3a38, 0xf4f1ec].map((c) => std({ color: c, roughness: 0.35, metalness: 0.15 }));
  const car = (x, z, rot, k, place) => {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = -rad(rot);
    const put = (geo, mat, px, py, pz, cast = true) => { const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); m.castShadow = cast; m.receiveShadow = true; remember(m, place); g.add(m); };
    put(new THREE.BoxGeometry(1.76, 0.62, 4.3), carMats[k % carMats.length], 0, 0.62, 0);
    const cab = new THREE.CylinderGeometry(0.86, 1.12, 0.62, 4, 1); cab.rotateY(Math.PI / 4); cab.scale(1.02, 1, 1.75); put(cab, M.glass, 0, 1.22, 0.12);
    put(new THREE.BoxGeometry(1.2, 0.05, 1.7), carMats[k % carMats.length], 0, 1.55, 0.12);
    for (const [a, b] of [[-0.86, -1.35], [0.86, -1.35], [-0.86, 1.35], [0.86, 1.35]]) { const w = new THREE.CylinderGeometry(0.34, 0.34, 0.22, lite ? 8 : 14); w.rotateZ(Math.PI / 2); put(w, M.tyre, a, 0.34, b, false); }
    for (const a of [-0.6, 0.6]) { put(new THREE.BoxGeometry(0.32, 0.14, 0.06), M.trim, a, 0.7, -2.16, false); put(new THREE.BoxGeometry(0.3, 0.12, 0.06), roofMat(0xb3142a, true), a, 0.72, 2.16, false); }
    scene.add(g); prints.push({ x, z, w: 1.9, d: 4.4, rot, h: 1.5 });
  };
  const tree = (x, z, s = 3, kind = "tree") => trees.push({ x, z, s, kind });
  const hedge = (a, b) => { hedges.push([a, b]); walls.push([a[0], a[1], b[0], b[1]]); };
  const flowerBed = (x, z, w, d, opts = {}) => rectFlat(x, z, w, d, 0xffffff, 2, { block: false, ...opts, map: flowerTex });
  const tapStand = (x, z, n, place, alongZ = true) => {
    const L = 0.9 + n * 1.1;
    box(x, z, alongZ ? 0.4 : L, 1.0, alongZ ? L : 0.4, M.concrete, { place });
    rectFlat(x + (alongZ ? 0.9 : 0), z + (alongZ ? 0 : 0.9), alongZ ? 1.2 : L + 0.4, alongZ ? L + 0.4 : 1.2, 0xbfc9cc, 2, { block: false });
    for (let i = 0; i < n; i++) {
      const o = -L / 2 + 1 + i * 1.1;
      const t = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.45, 8), M.tap);
      t.rotation.z = alongZ ? Math.PI / 2 : 0; t.rotation.x = alongZ ? 0 : Math.PI / 2;
      t.position.set(x + (alongZ ? 0.3 : o), 0.8, z + (alongZ ? o : 0.3));
      remember(t, place); scene.add(t);
    }
  };

  // =========================================================================
  // THE CAMPUS
  // =========================================================================
  // ---- Roads ---------------------------------------------------------------
  ribbon([[-30, -36], [-5, -33], [17, -33]], 6, C.road, 2);                              // along the main building
  ribbon([[-10, -94], [-14, -110], [-20, -140], [-22, -166]], 8.5, C.road, 2);         // north road
  ribbon([[-20, -140], [-40, -137], [-57, -128], [-66, -124]], 6, C.road, 2);          // into the stores
  ribbon([[-17, -152], [8, -157], [32, -161], [50, -163]], 5, C.road, 2);              // along the park edge
  ribbon([[-30, -38], [-40.5, -23], [-47, -2.6], [-47.7, 31.7], [-42.2, 66], [-36.3, 100.4], [-32.7, 135], [-28.4, 166], [-21, 186]], 7, C.road, 2);
  ribbon([[40, 10], [37.5, 18], [34, 40], [28, 62], [20, 84], [9.5, 118], [1.6, 152], [-6, 172], [-21, 186]], 7, C.road, 2);
  ribbon([[-21, 186], [-33, 215], [-38, 300], [-41, 392]], 7.5, C.road, 2);            // avenue to the gate
  ribbon([f9(-60, 1644), f9(1140, 1576)], 11, 0xc9c4ba, 2);                            // main road

  // ---- Main school building ------------------------------------------------
  building({ x: 0, z: 0, place: "main", parts: [
    { x: -10.5, z: 0, w: 14, d: 52, h: 4.6, color: C.roofMain },
    { x: 10.5, z: 1, w: 14, d: 50, h: 4.6, color: C.roofMain },
    { x: 19.5, z: -5, w: 4.5, d: 8, h: 4.4, roof: "gable", alongX: true, color: C.roofMain },
    { x: 0, z: -22, w: 7.5, d: 8, h: 4.4, roof: "gable", alongX: true, color: C.roofMain },
    { x: 0, z: -5, w: 7.5, d: 3.5, h: 3.3, roof: "flat", color: 0x8f8b85, windows: false },
    { x: 0, z: 23, w: 7.5, d: 6, h: 3.3, roof: "flat", color: 0x9a968f, windows: false },
  ] });
  // The two south ends: a grey-green panel with the school's round sign.
  for (const [px, zf] of [[-10.5, 26.05], [10.5, 26.05]]) {
    const sign = (geo, color, y, z) => { const m = new THREE.Mesh(geo, std({ color })); m.position.set(px, y, z); m.receiveShadow = true; remember(m, "main"); scene.add(m); };
    sign(new THREE.PlaneGeometry(8.6, 3.9), 0xc7d4cb, 2.15, zf); sign(new THREE.CircleGeometry(1.05, 40), 0xfbfaf6, 2.6, zf + 0.03); sign(new THREE.RingGeometry(0.5, 0.66, 40), 0x8fa39a, 2.6, zf + 0.05); sign(new THREE.CircleGeometry(0.24, 24), 0x8fa39a, 2.6, zf + 0.05);
  }
  rectFlat(0, 1, 7, 44, C.pave, 1, { block: false });
  flowerBed(0, -13.5, 4.4, 10); flowerBed(0, 9, 4.4, 11);
  flowerBed(-3.2, 37, 2.2, 14); flowerBed(3.2, 37, 2.2, 14);
  hedge([-20.2, -24], [-20.2, 24]); hedge([-16, -28.6], [-4, -28.6]); hedge([4, -28.6], [16, -28.6]);
  hedge([-22.4, -92], [-22.4, -42]); hedge([-20, -38.6], [-12, -38.6]); hedge([1, -38.6], [8, -38.6]);

  // ---- Parking with tree islands --------------------------------------------
  rectFlat(-6, -67, 30, 54, C.asphalt, 1, { place: "parking" });
  [[-11, -82, 3.2, 6], [-9.5, -66, 3.4, 6.5], [-5, -52.5, 4, 5.5]].forEach(([x, z, rx, rz]) => {
    ellipseFlat(x, z, rx, rz, C.garden, 2, { place: "parking", block: false });
    tree(x, z - rz * 0.45, 2.4); tree(x, z + rz * 0.45, 2.2);
  });
  [[-17, -76, 88], [-17, -71, 92], [-17, -60, 90], [4.5, -88, 270], [4.5, -84, 268], [4.5, -58, 271], [4.5, -54, 269], [-2, -77, 4], [4.5, -71, 270]].forEach(([x, z, r], i) => car(x, z, r, i, "parking"));
  for (let i = 0; i < 4; i++) {                                                        // lined garden beds
    rectFlat(-27 - (i % 2) * 6, -72 - Math.floor(i / 2) * 15, 4, 11, C.garden, 2, { block: false });
    wallLine([[-29 - (i % 2) * 6, -77.5 - Math.floor(i / 2) * 15], [-25 - (i % 2) * 6, -77.5 - Math.floor(i / 2) * 15]], 0.35, 0.3);
  }

  // ---- Hall, its forecourt, stage, red field --------------------------------
  const HX = 35, HZ = -80, HR = 2;
  building({ x: HX, z: HZ, rot: HR, place: "hall", parts: [
    { x: -13, z: 0, w: 16, d: 16, h: 5.4, color: C.roofRed },
    { x: 2, z: -1, w: 15, d: 14, h: 5.8, roof: "gable", alongX: false, rh: 4, color: C.roofRed },
    { x: 16, z: 0, w: 18, d: 10, h: 5, color: C.roofRed },
    { x: -23, z: -1, w: 4, d: 7, h: 3, roof: "flat", color: 0xb8a99a, windows: false },
  ] });
  rectFlat(29.5, -66, 44, 7, C.pave, 1);                                               // paved band
  rectFlat(27.5, -53.5, 34, 15, C.gravel, 1, { place: "hall" });                       // gravel square
  rectFlat(27.5, -53.5, 9, 12, C.lawn, 2, { block: false });
  flowerBed(18.5, -53.5, 4, 12); flowerBed(36.5, -53.5, 4, 12);
  hedge([10.8, -61], [10.8, -46.5]); hedge([44.2, -61], [44.2, -46.5]);
  tree(27.5, -55, 2.6);
  // Alula's cafe on the north side of the hall's east wing
  {
    const at = (lx, lz) => toWorld(lx, lz, HX, HZ, HR);
    rectFlat(...at(13, -10.5), 15, 7, C.pave, 1, { rot: HR, place: "alula" });
    rectFlat(...at(13, -10.2), 3.2, 2, C.lawn, 2, { rot: HR, place: "alula", block: false });
    [[9.5, -9.2], [9.5, -11.6], [16.5, -9.2], [16.5, -11.6], [11.5, -13.2], [14.5, -13.2]].forEach(([a, b]) =>
      box(...at(a, b), 0.55, 0.5, 0.55, M.white, { rot: HR, place: "alula", block: false }));
    const [sx, sz] = at(13, -13.4);
    for (const [a, b] of [[-2.4, -1], [2.4, -1], [-2.4, 1], [2.4, 1]]) { const [px, pz] = toWorld(a, b, sx, sz, HR); cylinder(px, pz, 0.08, 2.3, M.white, { seg: 6 }); }
    const thatch = new THREE.Mesh(roofGeo("gable", 5.2, 2.4, 1.0, 0.35, true), roofMat(C.thatch));
    thatch.position.set(sx, 2.3, sz); thatch.rotation.y = -rad(HR); thatch.castShadow = true;
    remember(thatch, "alula"); scene.add(thatch);
  }
  // stage: three steps up from the south, a white-framed top with planters
  [[0, 13], [1.75, 9.5], [3.5, 6]].forEach(([dz, d], i) =>
    box(30.5, -40.5 - dz, 29, 0.32, d, M.concrete, { y: i * 0.32, place: "stage", block: i === 0 }));
  {
    const y = 0.96, x0 = 23.5, x1 = 35.5, z0 = -46.5, z1 = -41;
    wallLine([[x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0]], 0.5, 0.3, M.white, y);
    rectFlat(26, (z0 + z1) / 2, 4, 4.4, C.lawn, 1, { block: false }).position.y = y + 0.05;
    rectFlat(33, (z0 + z1) / 2, 4, 4.4, C.lawn, 1, { block: false }).position.y = y + 0.05;
    for (let i = 0; i < 4; i++) box(29.5, z0 + 0.8 + i * 1.2, 2.6, 0.18 + i * 0.12, 0.9, M.white, { y, block: false, place: "stage" });
  }
  rectFlat(29.7, -23, 26.5, 20, C.redfield, 1, { place: "redfield" });
  box(34, -14, 0.6, 0.8, 0.6, M.white, { block: false });
  rectFlat(40.5, -1.5, 31, 25, C.asphalt, 1);                                          // paved yard
  tapStand(49, 3, 4, "tap2");

  // ---- Library and STEM: one long metal-roofed building, 6 bays + lean-to ----
  building({ x: 0, z: 0, place: "library", parts: [
    { x: 62, z: -33.3, w: 17, d: 4.4, h: 3.2, roof: "flat", color: C.roofGrey, windows: false },
    ...[0, 1].map((i) => ({ x: 67 + i * 0.8, z: -27 + i * 7.7, w: 26 + i * 0.4, d: 7.7, h: 5.2, roof: "gable", alongX: true, color: C.roofMetal, o: 0.25 })),
  ] });
  building({ x: 0, z: 0, place: "stem", parts: [2, 3, 4, 5].map((i) => (
    { x: 67 + i * 0.8, z: -27 + i * 7.7, w: 26 + i * 0.4, d: 7.7, h: 5.2, roof: "gable", alongX: true, color: C.roofMetal, o: 0.25, tint: 0xf3dba6 }
  )) });
  building({ x: 90, z: 6, parts: [{ w: 6, d: 6, h: 3, roof: "flat", color: C.roofMetal, windows: false }] });
  building({ x: 71, z: -53.5, rot: -25, parts: [{ w: 14, d: 9, h: 3.6, roof: "gable", color: C.roofGrey }] });
  building({ x: 91, z: 40, rot: -5, parts: [{ w: 8, d: 6, h: 3.4, color: C.roofPink }] });

  // greenhouse tunnel and shade-net nursery
  {
    const g = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 42, 20, 1, true, 0, Math.PI),
      new THREE.MeshStandardMaterial({ color: 0xf4f6f4, roughness: 0.4, transparent: true, opacity: 0.82, side: THREE.DoubleSide }));
    g.rotation.order = "YXZ"; g.rotation.set(0, -rad(-15), Math.PI / 2);
    g.position.set(60.2, 0, 84); g.castShadow = true; remember(g, "greenhouse"); scene.add(g);
    circles.push({ x: 60.2, z: 84, r: 22 });
  }
  box(19.9, 128.5, 11, 2.8, 21, new THREE.MeshStandardMaterial({ color: 0x4f6550, roughness: 0.9, transparent: true, opacity: 0.88 }), { place: "shadenet" });

  // ---- Round garden, park strip, bus ruin, gate -----------------------------
  {
    const [gx, gz] = [2, 62];
    circleFlat(gx, gz, 14.5, 0xffffff, 1, { place: "roundgarden", map: tiled(flowerTex, 4, 4) });
    ringFlat(gx, gz, 12.4, 14.2, C.pave, 2, { place: "roundgarden" });
    ringFlat(gx, gz, 2.2, 4, C.pave, 2, { place: "roundgarden" });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      rectFlat(gx + Math.sin(a) * 8.2, gz + Math.cos(a) * 8.2, 1.4, 8.6, C.pave, 3, { rot: (a * 180) / Math.PI, block: false });
    }
    cylinder(gx, gz, 1.6, 0.9, M.concrete, { place: "roundgarden" });
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; tree(gx + Math.sin(a) * 17.5, gz + Math.cos(a) * 17.5, 1, "palm"); }
    ribbon([[0, 26.5], [0, 47.5]], 3, C.pave, 2, { block: false });
    ribbon([[1, 76.5], [-6, 95], [-19, 115]], 3.4, C.pave, 2);
    circleFlat(-21.6, 123.3, 8.5, C.garden, 1, { place: "avenue" });
    ringFlat(-21.6, 123.3, 6.8, 8.4, C.pave, 2, { place: "avenue" });
    cylinder(-21.6, 123.3, 1.4, 0.8, M.concrete, { place: "avenue" });
    ribbon([[-21.6, 131.7], [-21, 150], [-20.5, 170]], 3.4, C.pave, 2);
    polyFlat([[-38, 78], [-18, 80], [12, 80], [24, 74], [16, 100], [6, 135], [-4, 166], [-18, 178], [-29, 166], [-33, 135], [-37, 100]], C.grass, 0, { place: "avenue" });
    for (let t = 0; t <= 1.0001; t += 1 / 16) {
      const lerp = (A, B) => [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t];
      const [wx, wz] = lerp([-41, 82], [-27, 166]); tree(wx + 5, wz, 1, "palm");
      const [ex, ez] = lerp([24, 82], [-2, 166]); tree(ex - 5.5, ez, 1, "palm");
    }
    for (let z = 14; z <= 56; z += 6) tree(36 - (z - 14) * 0.12 - 5, z, 1, "palm");  // palms along the east road
  }
  { // bus ruin in the avenue
    const bus = box(-31.5, 299, 2.5, 2.7, 10, new THREE.MeshStandardMaterial({ color: C.rust, roughness: 0.95 }), { rot: 3, place: "busruin" });
    bus.rotation.z = 0.04;
    box(-31.5, 299, 2.56, 0.8, 8.6, new THREE.MeshStandardMaterial({ color: 0x3e3a37, roughness: 1 }), { rot: 3, y: 1.4, place: "busruin", block: false });
  }
  { // gate on the main road
    for (const x of [-46.5, -35.5]) box(x, 388, 1.2, 3.8, 1.2, M.white, { place: "gate" });
    box(-41, 388, 12.2, 0.7, 0.9, M.white, { y: 3.6, place: "gate", block: false });
    building({ x: -51, z: 382, place: "gate", parts: [{ w: 3.4, d: 3.4, h: 2.8, roof: "flat", color: C.roofGrey }] });
    wallLine([[-47, 388], [-90, 389]], 1.6); wallLine([[-35, 388], [10, 387]], 1.6);
  }

  // ---- Garden building, girls dormitories ----------------------------------
  building({ x: 8.8, z: -119.4, rot: -15, place: "garden", parts: [
    { x: -2, z: -6, w: 12, d: 11, h: 4 },
    { x: 1.2, z: 5, w: 12, d: 12, h: 4 },
  ] });
  {
    const pts = [[-12, -16], [12, -16], [12, 16], [-12, 16], [-12, -16]].map(([a, b]) => toWorld(a, b, 8.8, -119.4, -15));
    wallLine(pts, 1.1, 0.3);
    rectFlat(...toWorld(0, 0, 8.8, -119.4, -15), 23.5, 31.5, C.garden, 1, { rot: -15, block: false });
    [[-8, -12], [8, -12], [-8, 12], [8, 12]].forEach(([a, b]) => tree(...toWorld(a, b, 8.8, -119.4, -15), 2.2));
  }
  tapStand(-14.4, -87.6, 1, "tap1", false);
  building({ x: -33, z: -104.6, place: "dorm1", parts: [
    { x: 0, z: -2, w: 21, d: 21, h: 11.6, floors: 4, tint: 0xe3ebe3, color: C.roofPink, rh: 2.4, o: 0.2 },
    { x: -3.5, z: 9.4, w: 4.4, d: 2.4, h: 12.8, roof: "flat", color: 0xcfd8d0, tint: 0xd5dfd7, windows: false },
    { x: 1, z: 11.6, w: 13, d: 3.2, h: 3, roof: "flat", color: 0xb59a96 },
  ] });
  building({ x: -48, z: -160.6, rot: 35, place: "dorm2", parts: [
    { x: 0, z: 0, w: 28, d: 12, h: 4.4, color: C.roofGrey },
    { x: 4, z: 9, w: 14, d: 7, h: 3.6, color: C.roofGrey },
  ] });

  // ---- Gym, stores, court, reservoir ----------------------------------------
  [[88, 1140, 16], [133, 1206, 16], [200, 1256, 16], [150, 1288, 16], [77, 1281, 11], [45, 1090, 14]]
    .forEach(([px, py, s]) => { const [bx, bz] = ov(px, py); building({ x: bx, z: bz, rot: 35, place: "stores", parts: [{ w: s, d: s, h: 4 }] }); });
  building({ x: -58.5, z: -81.4, rot: 35, place: "gym", parts: [{ w: 16, d: 16, h: 5 }] });
  building({ x: -65.7, z: -185.4, rot: 35, parts: [{ w: 9, d: 7, h: 3.4, color: C.roofGrey }] });
  building({ x: -58.9, z: -40.9, place: "southwest", parts: [
    { w: 19, d: 23, h: 11.4, floors: 4, tint: 0xeef0e8, color: C.roofPink, rh: 2.4, o: 0.2 },
    { x: -2, z: 12.2, w: 4.4, d: 2.2, h: 12.6, roof: "flat", color: 0xdcded6, tint: 0xe4e6de, windows: false },
  ] });
  rectFlat(-90, -64, 28, 18, 0xe5e1d8, 1, { rot: 35, place: "court" });
  {
    const L = (a, b, c, d) => ribbon([toWorld(a, b, -90, -64, 35), toWorld(c, d, -90, -64, 35)], 0.3, 0xffffff, 3, { block: false });
    L(-12.5, -7.5, 12.5, -7.5); L(12.5, -7.5, 12.5, 7.5); L(12.5, 7.5, -12.5, 7.5); L(-12.5, 7.5, -12.5, -7.5); L(0, -7.5, 0, 7.5);
    ringFlat(-90, -64, 1.6, 1.9, 0xffffff, 3, { block: false });
  }
  box(-118, -48, 12, 1.3, 18, M.concrete, { rot: 35, place: "reservoir" });
  rectFlat(-118, -48, 10.6, 16.6, C.water, 1, { rot: 35, block: false }).position.y = 1.32;

  // ---- Cafeteria with horseshoe steps ---------------------------------------
  {
    const GX = -11.4, GZ = -304;
    building({ x: GX, z: GZ, place: "greathall", parts: [
      { x: 0, z: 6, w: 37, d: 30, h: 5.2, color: C.roofRed },
      { x: -1, z: -14, w: 25, d: 13, h: 5, color: C.roofRed },
      { x: 0, z: 3, w: 24, d: 16, h: 7.4, windows: false, color: C.roofRed },
    ] });
    wallLine([[GX - 7, GZ + 26.5], [GX - 24.5, GZ + 26.5], [GX - 24.5, GZ - 22.5], [GX + 24.5, GZ - 22.5], [GX + 24.5, GZ + 26.5], [GX + 7, GZ + 26.5]], 1.6);
    rectFlat(GX, GZ + 2, 49, 49, C.pave, 1);
    box(GX, GZ + 23.5, 12.5, 3.2, 4, new THREE.MeshStandardMaterial({ color: 0x86b294, roughness: 0.8 }), { place: "greathall" });
    [[-13, -19, 5, 4], [4, -19, 5, 4], [14, -17, 4, 7], [-20, -8, 3, 5]].forEach(([a, b, w, d]) =>
      building({ x: GX + a, z: GZ + b, parts: [{ w, d, h: 2.8, color: C.roofGrey, windows: false }] }));
    const SX = GX + 1, SZ = GZ + 36, gap = rad(76);
    for (let k = 0; k < 3; k++) {
      const r0 = 10.6 + k * 1.25, r1 = 14.6, s0 = Math.PI / 2 + gap / 2, s1 = Math.PI / 2 + Math.PI * 2 - gap / 2;
      const shape = new THREE.Shape();
      shape.moveTo(Math.cos(s0) * r1, Math.sin(s0) * r1);
      shape.absarc(0, 0, r1, s0, s1, false);
      shape.lineTo(Math.cos(s1) * r0, Math.sin(s1) * r0);
      shape.absarc(0, 0, r0, s1, s0, true);
      const m = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.4 * (k + 1), bevelEnabled: false, curveSegments: 40 }), M.concrete);
      m.rotation.x = -Math.PI / 2; m.position.set(SX, 0, SZ);
      m.castShadow = m.receiveShadow = true; remember(m, "greathall"); scene.add(m);
    }
    circles.push({ x: SX, z: SZ, r: 15 });
    circleFlat(SX, SZ, 10.5, 0xffffff, 1, { block: false, map: tiled(flowerTex, 3, 3) });
    ribbon([[SX - 1.8, GZ + 26], [SX - 1.8, SZ + 8]], 1.4, C.pave, 2, { block: false });
    ribbon([[SX + 1.8, GZ + 26], [SX + 1.8, SZ + 8]], 1.4, C.pave, 2, { block: false });
    cylinder(SX, SZ + 10.4, 3.6, 0.7, M.concrete, { place: "greathall" });
    circleFlat(SX, SZ + 10.4, 3, C.water, 1, { block: false }).position.y = 0.72;
    building({ x: -18.4, z: -347, rot: -18, place: "northlong", parts: [{ w: 27, d: 9, h: 4, color: 0xb88c7a }] });
    building({ x: 18.6, z: -325, parts: [{ w: 7, d: 7, h: 3.4, color: C.roofGrey }] });
  }

  // ---- Park and the house ----------------------------------------------------
  polyFlat(OV([[270, 830], [360, 790], [470, 750], [520, 770], [520, 1000], [500, 1080], [360, 1090], [285, 1000]]), C.grass, 0, { place: "park" });
  [
    [[369, 788], [408, 841], [437, 865]],
    [[408, 841], [393, 915], [369, 968], [361, 1026], [364, 1085]],
    [[419, 865], [396, 918]],
    [[449, 885], [440, 924], [437, 976], [466, 1026], [502, 1071]],
    [[296, 844], [322, 906], [352, 968], [372, 985]],
    [[278, 850], [293, 924], [322, 997], [361, 1026]],
  ].forEach((p) => ribbon(OV(p), 2.4, C.pave, 1));
  {
    const [gx, gz] = ov(445, 890);
    cylinder(gx, gz, 5.6, 0.45, M.concrete, { seg: 8, place: "house" });
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + Math.PI / 8; cylinder(gx + Math.cos(a) * 4.8, gz + Math.sin(a) * 4.8, 0.18, 2.8, M.white, { y: 0.45 }); }
    const roof = new THREE.Mesh(new THREE.ConeGeometry(6.6, 2.8, 8), roofMat(C.roofPink));
    roof.position.set(gx, 4.6, gz); roof.rotation.y = Math.PI / 8; roof.castShadow = true; remember(roof, "house"); scene.add(roof);
    circles.push({ x: gx, z: gz, r: 7 });
  }

  // ---- Row houses and the clinic --------------------------------------------
  {
    const row = (cx, cz, offs, place) => building({ x: cx, z: cz, rot: -4, place, parts: offs.map((o, i) => (
      { x: o, z: (i - (offs.length - 1) / 2) * 9, w: 13, d: 8.6, h: 3.6, color: 0xc98a6c }
    )) });
    const [lx, lz] = ov(555, 945), [rx, rz] = ov(690, 990);
    row(lx, lz, [0, 0.5, 1.5, 2.5, 3, 2, 0.5], "rows");
    row(rx, rz, [0, -0.5, 0, 0.5, 1, 1.5], "clinic");
    building({ x: 110, z: -152, rot: 25, parts: [{ w: 14, d: 12, h: 3.8, color: C.roofBrown }] });
    building({ x: 81.5, z: -141, parts: [{ w: 12, d: 8, h: 3.4, color: C.roofGrey }] });
    rectFlat(60.2, -163.2, 27, 18, C.pave, 1);
    for (let i = 0; i < 4; i++) rectFlat(75, -222 + i * 13, 8, 2.6, C.garden, 1, { block: false });
    tapStand(84, -236, 1, "tap3", false);
  }

  // ---- North-east blocks and football field ---------------------------------
  // The two boys dormitories: four floors with a stair tower and an entrance, like
  // the girls dormitory, in slate blue. "shift" keeps the later random numbers (the
  // trees) as they were.
  building({ x: 100, z: -310, rot: 5, place: "metal", parts: [
    { w: 22, d: 28, h: 11.6, floors: 4, tint: 0xe4e9ec, color: C.roofSlate, rh: 2.8, o: 0.2 },
    { x: -5.5, z: 15, w: 4.6, d: 2.6, h: 13, roof: "flat", color: 0x4c6072, tint: 0x8ea2b2, windows: false, shift: 0 },
    { x: 2.6, z: 15.6, w: 11, d: 3.6, h: 3, roof: "flat", color: 0x5a6f81, shift: 0.25 },
  ] });
  cylinder(...toWorld(-4, -17.5, 100, -310, 5), 1.3, 2.6, M.white);
  cylinder(...toWorld(1, -17.5, 100, -310, 5), 1.3, 2.6, M.white);
  building({ x: 68, z: -281, rot: -5, place: "pinkblock", parts: [
    { w: 26, d: 19, h: 11.6, floors: 4, tint: 0xe4e9ec, color: C.roofSlate, rh: 2.6, o: 0.2 },
    { x: 14.3, z: -2, w: 2.6, d: 4.6, h: 13, roof: "flat", color: 0x4c6072, tint: 0x8ea2b2, windows: false },
    { x: -2, z: 11, w: 14, d: 3.4, h: 3, roof: "flat", color: 0x5a6f81, shift: 0.25 },
  ] });
  building({ x: 123, z: -322, rot: 5, parts: [{ w: 4, d: 13, h: 3, roof: "flat", color: C.roofGrey, windows: false }] });
  {
    const FX = 150, FZ = -410, FR = -5;
    rectFlat(FX, FZ, 96, 62, 0xd9c7a1, 1, { rot: FR, place: "football" });
    const L = (pts) => ribbon(pts.map(([a, b]) => toWorld(a, b, FX, FZ, FR)), 0.35, 0xffffff, 3, { block: false });
    L([[-45, -28], [45, -28]]); L([[45, -28], [45, 28]]); L([[45, 28], [-45, 28]]); L([[-45, 28], [-45, -28]]); L([[0, -28], [0, 28]]);
    ringFlat(FX, FZ, 8.6, 8.95, 0xffffff, 3, { block: false });
    for (const sx of [-45, 45]) {
      const [gx, gz] = toWorld(sx, 0, FX, FZ, FR);
      for (const dz of [-3.6, 3.6]) { const [px, pz] = toWorld(sx, dz, FX, FZ, FR); cylinder(px, pz, 0.12, 2.4, M.white, { seg: 6 }); }
      box(gx, gz, 0.2, 0.2, 7.4, M.white, { y: 2.3, rot: FR, block: false });
    }
  }

  // ---- Dirt tracks ------------------------------------------------------------
  [
    [[44.5, -282], [52, -285], [56, -286]],
    [[44.5, -282], [80, -320], [119, -353], [140, -376]],
    [[100, -293], [112, -343], [125, -378]],
    OV([[300, 560], [250, 450], [200, 350]]),
    OV([[194, 1013], [150, 900], [120, 780]]),
    OV([[760, 760], [900, 850], [1050, 900]]),
    OV([[720, 1100], [850, 1180], [1000, 1200]]),
    OV([[502, 1071], [540, 1110]]),
    OV([[364, 1085], [345, 1150]]),
    [[62, 30], [90, 55], [118, 62]],
  ].forEach((p) => ribbon(p, 2.2, C.track, 0));

  // ---- Farm plots and windbreaks --------------------------------------------
  [
    [-164, 22, -56, 72],
    [...f9(20, 410), ...f9(440, 720)], [...f9(0, 760), ...f9(440, 1060)], [...f9(0, 1110), ...f9(430, 1310)], [...f9(0, 1360), ...f9(440, 1500)],
    [24, 100, 118, 168], [-12, 179, 118, 236], [-12, 247, 118, 333], [-14, 344, 118, 375],
  ].forEach(([x0, z0, x1, z1]) => rectFlat((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, C.field, 0, { place: "farms", map: fieldTex }));
  const windbreak = (a, b, step = 4.2) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.round(L / step);
    for (let i = 0; i <= n; i++) tree(a[0] + (b[0] - a[0]) * i / n + (random() - .5), a[1] + (b[1] - a[1]) * i / n + (random() - .5), 2.4 + random() * 0.8, "wind");
  };
  windbreak(f9(60, 740), f9(460, 740)); windbreak(f9(0, 1085), f9(440, 1085)); windbreak(f9(0, 1335), f9(430, 1335)); windbreak(f9(100, 1522), f9(460, 1522));
  windbreak(f9(560, 772), f9(1080, 772)); windbreak(f9(650, 1031), f9(1080, 1031)); windbreak(f9(520, 1400), f9(1080, 1400));
  windbreak(f9(455, 740), [-45, 290]); windbreak([-45, 308], f9(455, 1570));            // gap for the bus
  windbreak(f9(560, 760), f9(560, 1570));
  windbreak([-164, 76], [-50, 76]);

  // ---- Hand-placed and scattered trees ----------------------------------------
  for (let z = -20; z <= 26; z += 5.5) { tree(-26 + Math.sin(z) * 1.5, z, 2.6); tree(-36, z + 2.5, 1, "palm"); }
  for (let x = 30; x <= 72; x += 6) tree(x, -97 + Math.sin(x) * 2, 2.8);
  [[18, -30], [44, -38], [46, -16], [18, -60], [44, -60], [56, -70]].forEach(([x, z]) => tree(x, z, 3));
  for (let i = 0; i < 34; i++) tree(24 + random() * 19, -236 + random() * 64, 2.4 + random() * 1.4);
  for (let i = 0; i < 16; i++) tree(64 + random() * 20, -236 + random() * 68, 2.2 + random() * 1.2);
  for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; tree(-11.4 + Math.cos(a) * 34, -302 + Math.sin(a) * 34, 2.6); }
  [[80, -246], [88, -244], [78, -230]].forEach(([x, z]) => tree(x, z, 2.8));
  {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    // flowering shrubs and small cypresses along building walls
    for (const b of bcircles) {
      if (b.r > 40) continue;
      for (let k = 0; k < (lite ? 3 : 7); k++) {
        const a = rnd() * Math.PI * 2, d = b.r + 1.6 + rnd() * 2.5;
        const x = b.x + Math.cos(a) * d, z = b.z + Math.sin(a) * d;
        if (blocked(x, z, 0.4)) continue;
        tree(x, z, 0.6 + rnd() * 0.5, rnd() < 0.15 ? "cypress" : "flower");
      }
    }
    // the hillside
    for (let i = 0; i < (lite ? 7000 : 15000); i++) {
      const x = BOARD.x0 + rnd() * (BOARD.x1 - BOARD.x0), z = BOARD.z0 + rnd() * (BOARD.z1 - BOARD.z0);
      const core = x > -80 && x < 140 && z > -360 && z < 100;
      const edge = Math.min(x - BOARD.x0, BOARD.x1 - x, z - BOARD.z0, BOARD.z1 - z), keep = (core ? 0.62 : z < -150 ? 0.6 : z > 180 ? 0.22 : 0.58) * Math.min(1, 0.55 + edge / 110);
      if (rnd() > keep || blocked(x, z, 1.2)) continue;
      const r = rnd();
      if (r < 0.1) tree(x, z, 2.2 + rnd() * 1.4, "acacia");
      else if (r < 0.32) tree(x, z, 2.2 + rnd() * 1.6, "tree");
      else if (r < 0.37 && core) tree(x, z, 0.7 + rnd() * 0.4, "flower");
      else tree(x, z, 0.8 + rnd() * 1.2, "bush");
    }
  }
  // ---- Hedges ----------------------------------------------------------------
  const leafTex = leafTexture(); leafTex.repeat.set(3, 2);
  const plantMat = patch(new THREE.MeshStandardMaterial({ map: leafTex, vertexColors: true, roughness: 0.88, side: THREE.DoubleSide }), { plant: true });
  if (hedges.length) {
    const parts = [];
    for (const [a, b] of hedges) {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / 1.1));
      for (let i = 0; i < n; i++) parts.push([a[0] + (b[0] - a[0]) * (i + 0.5) / n, a[1] + (b[1] - a[1]) * (i + 0.5) / n, Math.atan2(b[1] - a[1], b[0] - a[0]), L / n]);
    }
    const geo = new THREE.IcosahedronGeometry(0.72, 1), col = new Float32Array(geo.attributes.position.count * 3), base = new THREE.Color(0x6f9459);
    for (let i = 0; i < col.length / 3; i++) { const y = geo.attributes.position.getY(i), k = 0.66 + 0.34 * (y / 0.72 * 0.5 + 0.5); col.set([base.r * k, base.g * k, base.b * k], i * 3); }
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const hm = new THREE.InstancedMesh(geo, plantMat, parts.length), mm = new THREE.Matrix4(), qq = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    parts.forEach(([x, z, ang, len], i) => { qq.setFromAxisAngle(up, -ang); mm.compose(new THREE.Vector3(x, 0.55, z), qq, new THREE.Vector3(len * 0.98, 0.86 + random() * 0.1, 0.8 + random() * 0.12)); hm.setMatrixAt(i, mm); });
    hm.castShadow = hm.receiveShadow = true; hm.customDepthMaterial = plantDepth; hm.frustumCulled = false;
    scene.add(hm);
  }

  // ---- The painted ground ----------------------------------------------------
  // Grass, worn earth and soft shadows, painted once into a picture.
  const K = lite ? 1.5 : shadowSize < 4096 ? 2.2 : 3, soft = (css) => { const c = document.createElement("canvas"); c.width = c.height = 64; const x = c.getContext("2d"), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, `rgba(${css},1)`); g.addColorStop(0.55, `rgba(${css},.5)`); g.addColorStop(1, `rgba(${css},0)`); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return c; };
  const crown = (t) => t.s * ({ tree: 1.15, acacia: 1.6, wind: 0.95, palm: 2.9, cypress: 0.6 }[t.kind] ?? 0.95);
  const groundHex = "#dccdb2";
  const paint = (px, fill, fn) => canvasTex(Math.round(BW * px), Math.round(BD * px), (x, w, h) => { x.fillStyle = fill; x.fillRect(0, 0, w, h); x.setTransform(px, 0, 0, px, -BOARD.x0 * px, -BOARD.z0 * px); fn(x, px); });
  const lines = (x, list, close) => { x.beginPath(); list.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); if (close) x.closePath(); };
  const groundTex = paint(K, groundHex, (x) => {
    const green = soft("150,172,104"), dry = soft("196,184,124"), clay = soft("203,164,124"), pale = soft("240,229,208"), dark = soft("118,122,74");
    const dab = (sp, px, pz, r, a) => { x.globalAlpha = a; x.drawImage(sp, px - r, pz - r, r * 2, r * 2); };
    for (let i = 0; i < 620; i++) dab([dry, clay, pale, dry][i % 4], BOARD.x0 + random() * BW, BOARD.z0 + random() * BD, 12 + random() * 34, 0.16 + random() * 0.2);
    for (let i = 0; i < 1500; i++) {
      const px = BOARD.x0 + random() * BW, pz = BOARD.z0 + random() * BD, core = px > -80 && px < 140 && pz > -360 && pz < 178;
      if (random() < (core ? 0.9 : pz < -150 ? 0.6 : 0.34)) dab(random() < 0.72 ? green : dry, px, pz, 5 + random() * 17, core ? 0.2 + random() * 0.3 : 0.12 + random() * 0.2);
    }
    for (const t of trees) if (t.kind !== "flower") dab(random() < 0.6 ? dark : green, t.x + (random() - 0.5) * 2, t.z + (random() - 0.5) * 2, crown(t) * 1.7, 0.3);
    x.globalAlpha = 1; x.lineCap = x.lineJoin = "round";
    for (const r of roads) for (const [e, a] of [[5, 0.1], [3, 0.14], [1.4, 0.2]]) { x.strokeStyle = `rgba(226,208,178,${a})`; x.lineWidth = r.width + e; lines(x, r.P); x.stroke(); }
    // melt into the land around the campus
    x.globalCompositeOperation = "destination-out";
    for (const [x0, z0, x1, z1, w, h] of [[BOARD.x0, 0, BOARD.x0 + 40, 0, 40, BD], [BOARD.x1, 0, BOARD.x1 - 40, 0, 40, BD], [0, BOARD.z0, 0, BOARD.z0 + 40, BW, 40], [0, BOARD.z1, 0, BOARD.z1 - 40, BW, 40]]) {
      const g = x.createLinearGradient(x0, z0, x1, z1); g.addColorStop(0, "rgba(0,0,0,1)"); g.addColorStop(0.12, "rgba(0,0,0,.94)"); g.addColorStop(0.55, "rgba(0,0,0,.4)"); g.addColorStop(1, "rgba(0,0,0,0)"); x.fillStyle = g; x.fillRect(Math.min(x0 || BOARD.x0, x1 || BOARD.x0), Math.min(z0 || BOARD.z0, z1 || BOARD.z0), w, h);
    }
    x.globalCompositeOperation = "source-over";
  });
  U.uAO.value = paint(K * 0.7, "#ffffff", (x, px) => {
    const shade = soft("74,52,40");
    x.shadowColor = "rgba(70,48,36,.95)"; x.fillStyle = "#6f5b4e";
    const slab = (p, blur, grow = 0) => { x.save(); x.shadowBlur = blur * px; x.translate(p.x, p.z); x.rotate(rad(p.rot ?? 0)); x.fillRect(-p.w / 2 - grow, -p.d / 2 - grow, p.w + grow * 2, p.d + grow * 2); x.restore(); };
    for (const p of prints) { slab(p, Math.min(7, 1.2 + p.h * 1.2)); if (p.h > 2.5) slab(p, 1.6, 0.2); }
    x.strokeStyle = "#6f5b4e"; x.shadowBlur = 1.5 * px; x.lineWidth = 0.5; for (const w of walls) { lines(x, [[w[0], w[1]], [w[2], w[3]]]); x.stroke(); }
    x.shadowBlur = 0; x.shadowColor = "transparent";
    for (const t of trees) { const r = crown(t) * 1.25; x.globalAlpha = t.kind === "palm" ? 0.2 : t.kind === "bush" || t.kind === "flower" ? 0.42 : 0.4; x.drawImage(shade, t.x - r, t.z - r, r * 2, r * 2); }
    x.globalAlpha = 1;
  });
  U.uAO.value.wrapS = U.uAO.value.wrapT = groundTex.wrapS = groundTex.wrapT = THREE.ClampToEdgeWrapping;
  const earth = (map) => patch(new THREE.MeshStandardMaterial({ map, roughness: 1 }), { ground: true, earth: true });
  // Warm light from the windows on the ground at night.
  U.uGlow.value = paint(0.6, "#000000", (x, px) => { x.shadowColor = "#fff"; x.fillStyle = "#fff"; for (const p of prints) if (p.h > 2.6) { x.save(); x.shadowBlur = 11 * px; x.translate(p.x, p.z); x.rotate(rad(p.rot ?? 0)); x.globalAlpha = 0.8; x.fillRect(-p.w / 2 - 0.5, -p.d / 2 - 0.5, p.w + 1, p.d + 1); x.restore(); } });
  U.uGlow.value.wrapS = U.uGlow.value.wrapT = THREE.ClampToEdgeWrapping;
  const groundMat = earth(groundTex); groundMat.transparent = true; groundMat.depthWrite = false; groundMat.polygonOffset = true; groundMat.polygonOffsetFactor = 3; groundMat.polygonOffsetUnits = 14;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(BW, BD), groundMat); ground.renderOrder = -5;
  ground.rotation.x = -Math.PI / 2;
  ground.position.set((BOARD.x0 + BOARD.x1) / 2, 0, (BOARD.z0 + BOARD.z1) / 2);
  ground.receiveShadow = true; ground.userData.keep = true;
  scene.add(ground);

  // ---- The land around: fields and bush, fading into haze ----------------------
  const smoothPath = (l) => new THREE.CatmullRomCurve3(l.map(([a, b]) => new THREE.Vector3(a, 0, b))).getPoints(40).map((v) => [v.x, v.z]);
  const FAR = 3600, landTex = canvasTex(1024, 1024, (x) => {
    const k = 1024 / FAR; x.fillStyle = groundHex; x.fillRect(0, 0, 1024, 1024); x.setTransform(k, 0, 0, k, 512, 512);
    const wash = ["#c9b78f", "#b9b583", "#d6c5a1", "#a9ad78", "#d9c39b"];
    for (let i = 0; i < 760; i++) { const q = i < 300 ? 1500 : FAR, px = (random() - 0.5) * q, pz = (random() - 0.5) * q, r = 60 + random() * 190, g = x.createRadialGradient(px, pz, 0, px, pz, r), c = wash[i % wash.length]; g.addColorStop(0, c + "b0"); g.addColorStop(1, c + "00"); x.fillStyle = g; x.fillRect(px - r, pz - r, r * 2, r * 2); }
    const cols = ["#cdb98f", "#d8c49c", "#bcb483", "#c4a97e", "#b0b07c", "#d3c096", "#c0a67a"];
    for (let f = 0; f < 46; f++) {
      const a = random() * 6.283, r = 560 + Math.sqrt(random()) * 1250, turn = random() * 3.14, nx = 3 + Math.floor(random() * 4), nz = 2 + Math.floor(random() * 3), w = 56 + random() * 40, h = 40 + random() * 24;
      x.save(); x.translate(Math.cos(a) * r, Math.sin(a) * r); x.rotate(turn);
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { if (random() < 0.16) continue; x.globalAlpha = 0.5 + random() * 0.3; x.fillStyle = cols[Math.floor(random() * cols.length)]; x.fillRect((i - nx / 2) * w, (j - nz / 2) * h, w - 4, h - 4); }
      x.restore();
    }
    for (let i = 0; i < 7600; i++) { const px = (random() - 0.5) * FAR, pz = (random() - 0.5) * FAR; if (Math.sin(px * 0.006) + Math.cos(pz * 0.007 + 1) + random() * 1.6 < 0.7 || Math.hypot(px - 30, (pz + 15) * 0.62) < 420) continue; x.globalAlpha = 0.55; x.fillStyle = random() < 0.5 ? "#7f8f58" : "#6f8150"; x.beginPath(); x.arc(px, pz, 2.4 + random() * 4.2, 0, 7); x.fill(); }
    x.globalAlpha = 1;
    // the main road and two tracks go on past the campus
    const ra = f9(-60, 1644), rb = f9(1140, 1576), rx = (rb[0] - ra[0]) / 392, rz = (rb[1] - ra[1]) / 392;
    x.lineCap = "round"; for (const [c, w] of [["#c9b793", 19], ["#b9b2a6", 11]]) { x.strokeStyle = c; x.lineWidth = w; x.beginPath(); x.moveTo(ra[0] - rx * 1500, ra[1] - rz * 1500 + 160); x.quadraticCurveTo(ra[0] - rx * 420, ra[1] - rz * 420, ra[0], ra[1]); x.lineTo(rb[0], rb[1]); x.quadraticCurveTo(rb[0] + rx * 460, rb[1] + rz * 460, rb[0] + rx * 1500, rb[1] + rz * 1500 - 260); x.stroke(); }
    x.strokeStyle = "#c3ad85"; x.lineWidth = 5; for (const l of [[[236, -200], [420, -260], [700, -190], [1100, -300]], [[-178, -300], [-330, -360], [-620, -330], [-900, -470]]]) { x.beginPath(); smoothPath(l).forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.stroke(); }
  });
  const land = new THREE.Mesh(new THREE.PlaneGeometry(FAR, FAR), earth(landTex)); land.rotation.x = -Math.PI / 2; land.position.y = -0.35; land.userData.keep = true; scene.add(land);
  const beyond = new THREE.Mesh(new THREE.CircleGeometry(9000, 48), new THREE.MeshStandardMaterial({ color: groundHex, roughness: 1 })); beyond.rotation.x = -Math.PI / 2; beyond.position.y = -3; beyond.userData.keep = true; scene.add(beyond);
  for (let i = 0; i < (lite ? 1500 : 5200); i++) {
    const px = BOARD.x0 - 330 + random() * (BW + 660), pz = BOARD.z0 - 330 + random() * (BD + 660), out = Math.max(BOARD.x0 - px, px - BOARD.x1, BOARD.z0 - pz, pz - BOARD.z1);
    if (out < 1 || random() > 0.6 * Math.exp(-out / 135) + 0.05) continue;
    const r = random(); tree(px, pz, r < 0.6 ? 0.8 + random() * 1.2 : 2 + random() * 1.5, r < 0.6 ? "bush" : r < 0.86 ? "tree" : "acacia");
  }

  // ---- Merge the static meshes (hundreds of draw calls -> a few dozen) -----
  // Picking uses one box per mesh, worked out before the merge.
  scene.updateMatrixWorld(true);
  const pickBoxes = pickables.map((mesh) => {
    const box = new THREE.Box3().setFromObject(mesh);
    box.min.y -= 0.2; box.max.y += 0.2;
    return { place: mesh.userData.place, box };
  });
  {
    const groups = new Map();
    scene.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.userData.keep) return;
      const attrs = Object.keys(o.geometry.attributes).filter((a) => ["position", "normal", "uv"].includes(a)).sort().join(",");
      const key = `${o.material.uuid}|${o.castShadow ? 1 : 0}${o.receiveShadow ? 1 : 0}|${attrs}`;
      let g = groups.get(key); if (!g) groups.set(key, (g = { material: o.material, cast: o.castShadow, receive: o.receiveShadow, attrs: attrs.split(","), meshes: [] }));
      g.meshes.push(o);
    });
    for (const g of groups.values()) {
      const geoms = g.meshes.map((o) => {
        const src = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
        for (const a of Object.keys(src.attributes)) if (!g.attrs.includes(a)) src.deleteAttribute(a);
        src.clearGroups();
        return src.applyMatrix4(o.matrixWorld);
      });
      const merged = geoms.length > 1 ? mergeGeometries(geoms, false) : geoms[0];
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, g.material);
      mesh.castShadow = g.cast; mesh.receiveShadow = g.receive; mesh.customDepthMaterial = riseDepth;
      for (const o of g.meshes) o.parent.remove(o);
      if (geoms.length > 1) geoms.forEach((x) => x.dispose());
      scene.add(mesh);
    }
  }
  const plants = buildPlants(scene, trees, { lite, material: plantMat });
  plants.meshes.forEach((m) => { m.customDepthMaterial = plantDepth; });
  const sky = buildSky(scene, U), hills = buildHills(scene, seeded);
  sun.shadow.autoUpdate = false;
  sun.shadow.needsUpdate = true;

  const ctx = { scene, sun, hemi, sky, hills, wallMats: [M.wall, ...wallKinds.values()], U };
  return {
    scene, sun, pickBoxes, places: PLACES, sway, U, plants, sky, waterMat,
    // Time of day; returns the exposure for the renderer. t blends from one to the other.
    setTime: (from, to, t) => { const e = applyTime(ctx, from, to, t); sun.shadow.needsUpdate = true; return e; },
  };
}
