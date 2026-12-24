// Trees, palms, acacias, bushes and flowers for the 3D campus.
// Every kind has three versions: full detail close by, simpler further away.
// Each frame only the plants the camera can see are sent to the graphics chip,
// so thousands of them stay smooth on a phone.
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/+esm";
import { mergeGeometries } from "https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/utils/BufferGeometryUtils.js/+esm";

export const seeded = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const bump = (x, y, z) => Math.sin(x * 2.1 + z * 1.3) * Math.cos(y * 2.4 - x) * 0.5 + Math.sin(z * 3.7 + y * 2.9) * 0.3 + Math.cos(x * 5.1 - y * 4.3 + z) * 0.2;
const C3 = (hex) => new THREE.Color(hex);

function paint(g, fn) {
  const p = g.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) { fn(c, p.getX(i), p.getY(i), p.getZ(i), i); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}
const clean = (g) => { const n = g.index ? g.toNonIndexed() : g; for (const a of Object.keys(n.attributes)) if (!["position", "normal", "color", "uv"].includes(a)) n.deleteAttribute(a); return n; };

// One leafy clump. `mid` and `top` describe the whole crown, so the lower and
// inner leaves come out darker, as they are in real trees.
function clump({ x = 0, y = 0, z = 0, rx = 1, ry = 1, rz = rx, detail = 1, seed = 0, rough = 0.16, color, mid, low, high }) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, n = g.attributes.normal, v = new THREE.Vector3(), o = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const r = 1 + rough * bump(v.x * 1.6 + seed, v.y * 1.6 - seed * 0.7, v.z * 1.6 + seed * 1.9);
    p.setXYZ(i, x + v.x * rx * r, y + v.y * ry * r, z + v.z * rz * r);
    o.set(p.getX(i) - mid[0], (p.getY(i) - mid[1]) * 1.15, p.getZ(i) - mid[2]).normalize();
    v.set(v.x / rx, v.y / ry, v.z / rz).normalize().lerp(o, 0.45).normalize(); n.setXYZ(i, v.x, v.y, v.z);
  }
  const base = C3(color), w = Math.max(rx, rz) * 1.4;
  return paint(clean(g), (c, px, py, pz, i) => {
    const h = Math.max(0, Math.min(1, (py - low) / (high - low)));
    const inner = Math.min(1, Math.hypot(px - mid[0], (py - mid[1]) * 1.2, pz - mid[2]) / w);
    const f = Math.floor(i / 3), leaf = 0.94 + 0.12 * (((Math.sin(f * 12.9898 + seed * 78.233) * 43758.5453) % 1 + 1) % 1);
    c.copy(base).multiplyScalar((0.5 + 0.38 * h + 0.2 * inner) * leaf);
    c.r += 0.028 * h; c.g += 0.03 * h;                     // sunlit tops are a little warmer
  });
}
// A bent, tapering stick between points.
function stick(points, r0, r1, seg, color) {
  const rows = points.length, pos = [], nor = [], idx = [];
  for (let i = 0; i < rows; i++) {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(rows - 1, i + 1)], t = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    const u = new THREE.Vector3(Math.abs(t.y) > 0.9 ? 1 : 0, Math.abs(t.y) > 0.9 ? 0 : 1, 0).cross(t).normalize(), w = new THREE.Vector3().crossVectors(t, u), r = r0 + (r1 - r0) * i / (rows - 1);
    for (let k = 0; k < seg; k++) { const an = (k / seg) * Math.PI * 2, cx = Math.cos(an), sx = Math.sin(an), nx = u.x * cx + w.x * sx, ny = u.y * cx + w.y * sx, nz = u.z * cx + w.z * sx; pos.push(points[i][0] + nx * r, points[i][1] + ny * r, points[i][2] + nz * r); nor.push(nx, ny, nz); }
    if (i) for (let k = 0; k < seg; k++) { const A = (i - 1) * seg + k, B = (i - 1) * seg + (k + 1) % seg, D = i * seg + k, E = i * seg + (k + 1) % seg; idx.push(A, B, D, B, E, D); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(new Array(pos.length / 3 * 2).fill(0), 2)); g.setIndex(idx);
  const base = C3(color); return paint(clean(g), (c, x, y) => c.copy(base).multiplyScalar(0.72 + 0.28 * Math.min(1, y / 2)));
}
const join = (list) => { const m = mergeGeometries(list, false); list.forEach((g) => g.dispose()); return m; };

const BARK = "#7d6653", LEAF = { tree: "#86a56c", acacia: "#7f9f58", wind: "#6b8f5c", cypress: "#557a50", bush: "#8aa672", palm: "#749a5c" };

function treeGeo(lod, v = 0) {
  const mid = [0, 1.5, 0], low = 0.62, high = 2.45, c = (x, y, z, rx, ry, d, s) => clump({ x, y, z, rx, ry, detail: d, seed: s + v * 9, color: LEAF.tree, mid, low, high });
  if (lod === 2) return join([c(0, 1.5, 0, 1, 0.86, 1, 1), stick([[0, 0, 0], [0, 0.95, 0]], 0.13, 0.08, 4, BARK)]);
  if (lod === 1) return join([c(0.12, 1.55, 0.05, 0.86, 0.8, 1, 2), c(-0.55, 1.25, 0.2, 0.52, 0.46, 0, 3), c(0.5, 1.2, -0.38, 0.5, 0.44, 0, 5), c(0.15, 2.05, -0.3, 0.5, 0.42, 0, 8), stick([[0, 0, 0], [0.03, 0.95, 0]], 0.14, 0.08, 4, BARK)]);
  return join([c(0, 1.6, 0, 0.74, 0.66, 1, 2), c(-0.58, 1.32, 0.22, 0.52, 0.45, 1, 3), c(0.56, 1.28, 0.24, 0.5, 0.42, 1, 5), c(0.1, 1.24, -0.6, 0.5, 0.42, 1, 7), c(-0.24, 2.0, -0.2, 0.52, 0.44, 1, 8), c(0.36, 1.9, 0.06, 0.48, 0.42, 1, 11),
    stick([[0, 0, 0], [0.02, 0.45, 0.01], [-0.02, 0.95, 0], [0, 1.45, 0]], 0.13, 0.05, 6, BARK), stick([[0, 0.72, 0], [-0.3, 1.05, 0.12], [-0.5, 1.3, 0.2]], 0.055, 0.025, 4, BARK), stick([[0, 0.8, 0], [0.28, 1.08, 0.1], [0.5, 1.28, 0.2]], 0.05, 0.025, 4, BARK)]);
}
function acaciaGeo(lod) {
  const mid = [0, 1.62, 0], low = 1.35, high = 2.05, c = (x, y, z, rx, ry, d, s) => clump({ x, y, z, rx, ry, detail: d, seed: s, rough: 0.2, color: LEAF.acacia, mid, low, high });
  if (lod === 2) return join([c(0, 1.7, 0, 1.52, 0.34, 1, 1), stick([[0, 0, 0], [0.04, 1.6, 0]], 0.11, 0.07, 4, BARK)]);
  const arms = [[-0.85, 0.2], [0.75, 0.45], [0.35, -0.85], [-0.3, 0.75]].map(([x, z]) => stick([[0.02, 0.72, 0], [x * 0.5, 1.18, z * 0.5], [x, 1.58, z]], 0.065, 0.025, lod ? 3 : 4, BARK));
  const trunk = stick([[0, 0, 0], [0.05, 0.4, 0.02], [0.02, 0.8, 0]], 0.13, 0.08, lod ? 4 : 6, BARK);
  if (lod === 1) return join([c(0.05, 1.76, 0, 1.12, 0.27, 1, 1), c(-0.75, 1.62, 0.25, 0.75, 0.2, 0, 4), c(0.72, 1.6, 0.35, 0.72, 0.2, 0, 6), c(0.25, 1.62, -0.75, 0.75, 0.2, 0, 9), trunk, arms[0], arms[1]]);
  return join([c(0, 1.84, 0, 0.92, 0.22, 1, 1), c(-0.88, 1.66, 0.22, 0.66, 0.18, 1, 4), c(0.8, 1.68, 0.44, 0.64, 0.18, 1, 6), c(0.36, 1.64, -0.88, 0.66, 0.18, 1, 9), c(-0.36, 1.7, 0.86, 0.6, 0.17, 1, 12), c(-0.5, 1.72, -0.66, 0.6, 0.17, 1, 15), trunk, ...arms]);
}
function windGeo(lod) {
  const mid = [0, 1.9, 0], low = 0.7, high = 3.1, c = (x, y, z, rx, ry, d, s) => clump({ x, y, z, rx, ry, detail: d, seed: s, rough: 0.22, color: LEAF.wind, mid, low, high });
  if (lod === 2) return join([c(0, 1.85, 0, 0.84, 1.24, 1, 1), stick([[0, 0, 0], [0, 0.9, 0]], 0.12, 0.09, 4, BARK)]);
  if (lod === 1) return join([c(0, 1.55, 0, 0.82, 0.8, 1, 1), c(0.08, 2.5, 0, 0.56, 0.68, 0, 5), c(-0.35, 1.15, 0.3, 0.5, 0.42, 0, 8), stick([[0, 0, 0], [0, 0.9, 0]], 0.12, 0.08, 4, BARK)]);
  return join([c(0.02, 1.25, 0.05, 0.72, 0.52, 1, 1), c(-0.22, 1.75, 0.16, 0.58, 0.5, 1, 3), c(0.26, 1.95, -0.14, 0.54, 0.52, 1, 5), c(0, 2.5, 0.04, 0.46, 0.5, 1, 7), c(0.05, 2.95, 0, 0.28, 0.34, 0, 9), stick([[0, 0, 0], [0.02, 0.8, 0], [0, 1.6, 0.02], [0.02, 2.4, 0]], 0.12, 0.04, 6, "#a08c78")]);
}
const cypressGeo = (lod) => join([clump({ y: 2, rx: 0.52, ry: 1.9, detail: lod ? 1 : 2, seed: 3, rough: 0.1, color: LEAF.cypress, mid: [0, 1.6, 0], low: 0.1, high: 3.8 }), stick([[0, 0, 0], [0, 0.4, 0]], 0.09, 0.08, 4, BARK)]);
function bushGeo(lod) {
  const mid = [0, 0.32, 0], c = (x, y, z, rx, ry, d, s) => clump({ x, y, z, rx, ry, detail: d, seed: s, rough: 0.2, color: LEAF.bush, mid, low: -0.1, high: 1 });
  if (lod === 2) return c(0, 0.42, 0, 0.95, 0.58, 0, 1);
  if (lod === 1) return join([c(0.1, 0.45, 0, 0.82, 0.55, 0, 1), c(-0.5, 0.3, 0.3, 0.5, 0.36, 0, 4)]);
  return join([c(0.08, 0.46, 0, 0.7, 0.5, 1, 1), c(-0.48, 0.3, 0.26, 0.5, 0.36, 1, 4), c(0.4, 0.28, -0.4, 0.46, 0.34, 1, 7)]);
}
// Small flowers sitting on a bush. The colour comes from the plant itself.
function blossomGeo(lod) {
  const R = seeded(5), parts = [], n = lod ? 9 : 26;
  for (let i = 0; i < n; i++) {
    const a = R() * 6.283, h = 0.15 + R() * 0.85, r = Math.sqrt(1 - (h * 0.9) ** 2), s = lod ? 0.17 : 0.085 + R() * 0.05;
    const g = new THREE.OctahedronGeometry(s, 0); g.scale(1, 0.6, 1); g.translate(Math.cos(a) * r * 0.86, 0.12 + h * 0.8, Math.sin(a) * r * 0.86); parts.push(paint(clean(g), (c) => c.setScalar(0.86 + R() * 0.14)));
  }
  return join(parts);
}
function palmGeo(lod) {
  const H = 7.2, lean = 0.32, top = [lean, H, 0.1], parts = [], leaf = C3(LEAF.palm);
  parts.push(stick(lod === 2 ? [[0, 0, 0], top] : [[0, 0, 0], [0.04, H * 0.25, 0], [0.12, H * 0.5, 0.03], [0.22, H * 0.76, 0.07], top], 0.24, 0.13, lod === 2 ? 4 : lod ? 5 : 7, "#94806a"));
  const R = seeded(11), n = lod === 2 ? 8 : lod ? 11 : 15, L = 3.1;
  const pos = [], nor = [], col = [], uv = [], c = new THREE.Color();
  const tri = (a, b, d, shade, up) => { for (const p of [a, b, d]) { pos.push(...p); nor.push(up[0], up[1], up[2]); uv.push(0, 0); c.copy(leaf).multiplyScalar(shade); col.push(c.r, c.g, c.b); } };
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.283 + R() * 0.3, lift = i % 3 === 0 ? 1.15 : i % 3 === 1 ? 0.62 : 0.12, len = L * (0.86 + R() * 0.24), dx = Math.cos(a), dz = Math.sin(a);
    const at = (t) => { const out = len * (t - 0.12 * t * t), y = lift * len * 0.52 * t - len * 0.72 * t * t; return [top[0] + dx * out, top[1] + y, top[2] + dz * out]; };
    const steps = lod === 2 ? 2 : lod ? 5 : 11, wide = lod === 2 ? 0.55 : 0.62;
    for (let k = 0; k < steps; k++) {
      const t0 = 0.08 + 0.92 * k / steps, t1 = 0.08 + 0.92 * (k + 1) / steps, tm = (t0 + t1) / 2, A = at(t0), B = at(t1), w = wide * Math.sin(Math.PI * Math.min(0.97, 0.16 + tm * 0.84)) ** 0.75, shade = 0.72 + 0.36 * tm;
      for (const s of [1, -1]) {
        // each leaflet is one long triangle, swept towards the tip and hanging a little
        const tip = at(Math.min(1.04, t1 + 0.09)), E = [tip[0] - dz * s * w, tip[1] - 0.2 * w - 0.05, tip[2] + dx * s * w];
        tri(A, B, E, shade * (s > 0 ? 1 : 0.9), [-dz * s * 0.35, 0.9, dx * s * 0.35]);
      }
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return join([...parts, g]);
}

const FLOWERS = [0xe0567f, 0xf2c14e, 0xe8604f, 0xd9b0ea, 0xfaf3ea, 0xc2274a];
const SIZE = { tree: 2.5, acacia: 2.1, wind: 3.2, cypress: 3.9, bush: 1, flower: 1, palm: 10.5 };   // height at scale 1, for culling

// plants: [{x, z, s, kind}] -> meshes that follow the camera
export function buildPlants(scene, plants, { lite, material }) {
  const R = seeded(4711), geo = { tree: treeGeo, acacia: acaciaGeo, wind: windGeo, cypress: cypressGeo, bush: bushGeo, palm: palmGeo };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
  const sets = [];
  const make = (kind, list, lods, tint) => {
    if (!list.length) return;
    const n = list.length, mats = new Float32Array(n * 16), cols = new Float32Array(n * 3), at = new Float32Array(n * 4);
    list.forEach((t, i) => {
      const j = t.s * (0.9 + R() * 0.2) * (kind === "palm" ? 0.92 + R() * 0.22 : 1);
      q.setFromAxisAngle(up, R() * 6.283); m4.compose(v.set(t.x, 0, t.z), q, sc.set(j, j * (0.92 + R() * 0.18), j)); m4.toArray(mats, i * 16);
      tint(col, t); cols[i * 3] = col.r; cols[i * 3 + 1] = col.g; cols[i * 3 + 2] = col.b;
      const h = (SIZE[kind] ?? 1) * j; at.set([t.x, h * 0.5, t.z, Math.max(h * 0.62, j * 1.6)], i * 4);
    });
    const meshes = lods.map((g) => { const im = new THREE.InstancedMesh(g, material, n); im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); im.frustumCulled = false; im.castShadow = kind !== "blossom"; im.receiveShadow = true; im.count = 0; scene.add(im); return im; });
    sets.push({ kind, n, mats, cols, at, meshes });
  };
  const soft = (c) => { const k = 0.84 + R() * 0.28, w = R(); c.setRGB(k * (0.92 + w * 0.26), k * (0.97 + w * 0.06), k * (1.04 - w * 0.3)); };   // some greener, some drier
  const of = (k) => plants.filter((t) => t.kind === k);
  const lodsOf = (k) => (lite ? [geo[k](1), geo[k](2)] : [geo[k](0), geo[k](1), geo[k](2)]);
  for (const k of ["tree", "acacia", "wind", "cypress", "palm"]) make(k, of(k), lodsOf(k), soft);
  make("bush", [...of("bush"), ...of("flower")], lodsOf("bush"), soft);
  make("blossom", of("flower"), [blossomGeo(lite ? 1 : 0), blossomGeo(1), blossomGeo(1)].slice(lite ? 1 : 0), (c) => c.setHex(FLOWERS[Math.floor(R() * FLOWERS.length)]));

  const near = lite ? [0, 90] : [85, 260], frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), ball = new THREE.Sphere();
  // Show what the camera sees. everything: for the one-time shadow picture.
  function update(camera, everything = false) {
    pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(pv);
    const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z, d1 = near[0] ** 2, d2 = near[1] ** 2, zoom = (camera.fov / 38) ** 2;
    for (const s of sets) {
      const count = s.meshes.map(() => 0), last = s.meshes.length - 1;
      for (let i = 0; i < s.n; i++) {
        const o = i * 4, x = s.at[o], y = s.at[o + 1], z = s.at[o + 2];
        let l = last;
        if (!everything) {
          ball.center.set(x, y, z); ball.radius = s.at[o + 3];
          if (!frustum.intersectsSphere(ball)) continue;
          const d = ((x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2) * zoom;
          l = lite ? (d < d2 ? 0 : 1) : d < d1 ? 0 : d < d2 ? 1 : 2;
        }
        const im = s.meshes[l], k = count[l]++, a = im.instanceMatrix.array, c = im.instanceColor.array;
        for (let e = 0; e < 16; e++) a[k * 16 + e] = s.mats[i * 16 + e];
        c[k * 3] = s.cols[i * 3]; c[k * 3 + 1] = s.cols[i * 3 + 1]; c[k * 3 + 2] = s.cols[i * 3 + 2];
      }
      s.meshes.forEach((im, l) => { im.count = count[l]; im.visible = count[l] > 0; if (count[l]) { im.instanceMatrix.needsUpdate = im.instanceColor.needsUpdate = true; } });
    }
  }
  return { update, meshes: sets.flatMap((s) => s.meshes), total: sets.reduce((a, s) => a + s.n, 0) };
}

// A tile of small leaf marks, light on dark, for all the leaves.
export function leafTexture() {
  const c = document.createElement("canvas"), R = seeded(3); c.width = c.height = 128; const x = c.getContext("2d");
  x.fillStyle = "#e9e9e9"; x.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 620; i++) {
    const v = 178 + R() * 77, px = 8 + R() * 120, py = R() * 128, a = R() * 6.283, l = 3 + R() * 5; x.fillStyle = `rgba(${v},${v},${v * 0.97},.55)`;
    for (const [ox, oy] of [[0, 0], [-120, 0], [0, 128], [0, -128]]) { x.save(); x.translate(px + ox, py + oy); x.rotate(a); x.beginPath(); x.ellipse(0, 0, l, l * 0.42, 0, 0, 7); x.fill(); x.restore(); }
  }
  x.fillStyle = "#ffffff"; for (const [a, b] of [[0, 0], [121, 0], [0, 121], [121, 121]]) x.fillRect(a, b, 7, 7);   // plain corner for trunks and palm leaves
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 2;
  return t;
}
