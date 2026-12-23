// Kallamino campus: the 3D site model (geometry only, no page UI).
// Everything is in metres. x = east on the map screenshots, z = down on them,
// 0,0 = middle of the main school building. Traced from satellite screenshots,
// so positions are close (about 5-15 m), not surveyed.
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/+esm";

export { THREE };

const S = 0.327, OX = 395, OY = 1580;
const ov = (x, y) => [(x - OX) * S, (y - OY) * S];          // wide screenshot pixel -> metres
const f9 = (x, y) => [(0.8 * x - 502) * S, (0.8 * y - 85) * S]; // farm-plots screenshot pixel -> metres
const rad = (d) => (d * Math.PI) / 180;

export const BOARD = { x0: -178, x1: 236, z0: -458, z1: 428 };
// North, from the compass on the screenshots (left and a little down).
export const NORTH = { x: -0.95, z: 0.3 };

const C = {
  ground: 0xe7e0d1, board: 0xcdbd9c, wall: "#f3eee5", win: "#6c7581",
  roof: 0xc77b5d, roofMain: 0xcc6f4f, roofPink: 0xc49c99, roofMetal: 0xd0d4d7, roofGrey: 0xaba69f, roofBrown: 0xa97c61,
  pave: 0xdcd5c8, asphalt: 0xc9c6c0, road: 0xd2cdc3, track: 0xd8c7a6, grass: 0xd6d9ba, garden: 0xb9cba3, lawn: 0x9fbf8a,
  gravel: 0xe3d3ad, redfield: 0xe0bfb2, field: 0xd5c4a0, water: 0x8eb7c3, canopy: 0x8ea77a, palm: 0x7b9866, wind: 0x6f8b5d,
  trunk: 0x86705e, thatch: 0xc8ad6e, tap: 0x2f7fd8, rust: 0x9c6b4a,
};

// ---------------------------------------------------------------------------
// Places: names and notes shown on labels and cards.
// ---------------------------------------------------------------------------
export const PLACES = [
  { id: "main", name: "Main school building", x: 0, z: 0, h: 9, dist: 120, major: true, sw: C.roofMain,
    note: "Two long classroom wings around an open inner courtyard, joined at the north end and by a covered walkway in the middle.", size: "About 35 × 52 m" },
  { id: "parking", name: "Parking", x: -6, z: -67, h: 2, dist: 120, sw: C.asphalt,
    note: "Car park north of the main building, with planted tree islands.", size: "About 30 × 54 m" },
  { id: "hall", name: "Hall", x: 35, z: -80, h: 10, dist: 130, major: true, sw: C.roof,
    note: "The hall, with a square west block, a cross wing in the middle and a long east wing. A paved band and a lawn square lie between it and the stage.", size: "About 50 × 16 m" },
  { id: "alula", name: "Alula's cafe", x: 48, z: -91, h: 4, dist: 70, sw: C.thatch,
    note: "Paved corner on the north side of the hall: a very small lawn in the middle, small chairs and a grass-roofed shelter parallel to the hall.", size: "About 15 × 7 m" },
  { id: "stage", name: "Stage", x: 30.5, z: -40.5, h: 3, dist: 90, sw: 0xd9d4ca,
    note: "Raised stage with steps on its south side, facing the red field.", size: "About 29 × 13 m" },
  { id: "redfield", name: "Red field", x: 29.7, z: -23, h: 2, dist: 90, sw: C.redfield,
    note: "Paved red field between the stage and the main building's east wing.", size: "About 27 × 20 m" },
  { id: "library", name: "Library", x: 66, z: -28, h: 8, dist: 100, major: true, sw: C.roofMetal,
    note: "The top bays of the long metal-roofed building east of the red field.", size: "About 27 × 20 m" },
  { id: "stem", name: "STEM", x: 69, z: 0, h: 8, dist: 110, major: true, sw: C.roofMetal,
    note: "STEM rooms in the lower bays of the long metal-roofed building.", size: "About 28 × 31 m" },
  { id: "garden", name: "Garden building", x: 8.8, z: -119.4, h: 7, dist: 100, sw: C.garden,
    note: "Small two-part building inside its own walled garden, beside the north road.", size: "Garden about 24 × 32 m" },
  { id: "dorm1", name: "Girls dormitory", x: -33, z: -104.6, h: 9, dist: 110, major: true, sw: C.roofPink,
    note: "Square pink-roofed building with a low porch on its south side.", size: "About 22 × 26 m" },
  { id: "dorm2", name: "Girls dormitory", x: -48, z: -160.6, h: 8, dist: 110, sw: C.roofGrey,
    note: "Long grey-roofed building with a lower wing, north of the stores.", size: "About 28 × 12 m" },
  { id: "gym", name: "Gym", x: -58.5, z: -81.4, h: 8, dist: 90, major: true, sw: C.roof,
    note: "The first of the angled square blocks, nearest the road.", size: "About 16 × 16 m" },
  { id: "stores", name: "Stores", x: -88, z: -120, h: 8, dist: 160, sw: C.roof,
    note: "The other angled square blocks, used as stores.", size: "Each about 16 × 16 m" },
  { id: "court", name: "Sports court", x: -90, z: -64, h: 2, dist: 100, sw: 0xe5e1d8,
    note: "Concrete court among the west blocks.", size: "About 28 × 18 m" },
  { id: "reservoir", name: "Water reservoir", x: -118, z: -48, h: 3, dist: 90, sw: C.water,
    note: "Open concrete water tank at the west edge of the campus.", size: "About 12 × 18 m" },
  { id: "southwest", name: "South-west block", x: -58.9, z: -40.9, h: 9, dist: 110, sw: C.roofPink,
    note: "Pink-roofed building just west of the west road.", size: "About 20 × 24 m" },
  { id: "roundgarden", name: "Round garden", x: 2, z: 62, h: 2, dist: 110, major: true, sw: C.garden,
    note: "Circular garden with eight paths meeting at a centre circle, ringed by palms, south of the main building.", size: "About 29 m across" },
  { id: "avenue", name: "South park strip", x: -14, z: 122, h: 2, dist: 190, sw: C.grass,
    note: "Palm-lined park between the two roads that run south from the main building, with a second, smaller circle.", size: "About 110 m long" },
  { id: "greenhouse", name: "Greenhouse", x: 60.2, z: 84, h: 6, dist: 100, sw: 0xf4f6f4,
    note: "Long greenhouse tunnel east of the park strip.", size: "About 42 × 8 m" },
  { id: "shadenet", name: "Shade-net nursery", x: 20, z: 128.5, h: 5, dist: 90, sw: 0x4f6550,
    note: "Dark shade-net structure beside the east road.", size: "About 11 × 21 m" },
  { id: "busruin", name: "Bus ruin", x: -31.5, z: 299, h: 5, dist: 80, sw: C.rust,
    note: "An old bus left in the tree-lined avenue that leads to the gate.", size: "About 10 m long" },
  { id: "gate", name: "Gate", x: -41, z: 388, h: 6, dist: 110, major: true, sw: 0xd9d4ca,
    note: "The school gate, where the avenue meets the main road.", size: "" },
  { id: "farms", name: "Farm plots", x: -95, z: 255, h: 2, dist: 330, major: true, sw: C.field,
    note: "Ploughed plots split by rows of trees, either side of the avenue to the gate.", size: "Each about 100 × 60 m" },
  { id: "park", name: "Park", x: 4, z: -205, h: 3, dist: 160, major: true, sw: C.grass,
    note: "Open park with crossing footpaths between the cafeteria and the row houses.", size: "About 80 × 100 m" },
  { id: "house", name: "House", x: 16.4, z: -225.6, h: 8, dist: 70, sw: C.roofPink, note: "", size: "" },
  { id: "rows", name: "Row houses", x: 54, z: -207.6, h: 7, dist: 120, major: true, sw: 0xc98a6c,
    note: "A row of small joined houses with garden beds beside it.", size: "About 63 m long" },
  { id: "clinic", name: "Clinic", x: 97.5, z: -192.9, h: 7, dist: 110, major: true, sw: 0xc98a6c,
    note: "The clinic: the east row of small joined buildings.", size: "About 54 m long" },
  { id: "greathall", name: "Cafeteria", x: -11.4, z: -300, h: 12, dist: 170, major: true, sw: C.roof,
    note: "Cafeteria in a walled yard. In front: horseshoe-shaped stepped seating and a round fountain.", size: "About 42 × 43 m, yard 49 × 49 m" },
  { id: "northlong", name: "North block", x: -18.4, z: -347, h: 7, dist: 100, sw: 0xb88c7a,
    note: "Long, narrow building just north of the cafeteria's yard.", size: "About 27 × 9 m" },
  { id: "pinkblock", name: "Pink-roof block", x: 68, z: -281, h: 8, dist: 110, sw: C.roofPink,
    note: "Building with a pink roof and a small east wing.", size: "About 26 × 21 m" },
  { id: "metal", name: "Metal-roof block", x: 100, z: -310, h: 9, dist: 110, sw: C.roofMetal,
    note: "Large building under a light metal roof, with two water tanks at its north end.", size: "About 23 × 30 m" },
  { id: "football", name: "Football field", x: 150, z: -410, h: 2, dist: 220, major: true, sw: 0xd9c7a1,
    note: "Dirt football pitch at the top of the campus.", size: "About 96 × 62 m" },
  { id: "tap1", name: "Water tap", x: -14.4, z: -87.6, h: 2.6, dist: 60, icon: "🚰", sw: C.tap,
    note: "Water tap at the north-west side of the parking, between the girls dormitory and the garden building.", size: "" },
  { id: "tap2", name: "Water taps (4)", x: 49, z: 3, h: 2.6, dist: 60, icon: "🚰", sw: C.tap,
    note: "A line of four taps on the paved yard between the main building and STEM, by the palms.", size: "" },
  { id: "tap3", name: "Water tap", x: 84, z: -236, h: 2.6, dist: 60, icon: "🚰", sw: C.tap,
    note: "Water tap among the trees between the pink-roof block and the clinic.", size: "" },
];

// ---------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------
export function buildCampus({ shadowSize = 4096 } = {}) {
  const scene = new THREE.Scene();
  const circles = [], segs = [], rects = [], pickables = [], trees = [];

  // light
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd6cab6, 1.05));
  const sun = new THREE.DirectionalLight(0xfff3e2, 2.1);
  sun.position.set(-300, 430, 260);
  sun.target.position.set(30, 0, -20);
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  Object.assign(sun.shadow.camera, { left: -560, right: 560, top: 560, bottom: -560, near: 50, far: 1600 });
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.5;
  scene.add(sun, sun.target);

  // textures and materials
  const canvasTex = (w, h, draw) => {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    draw(c.getContext("2d"), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
    return t;
  };
  const windowTex = canvasTex(128, 128, (x) => {
    x.fillStyle = C.wall; x.fillRect(0, 0, 128, 128);
    x.fillStyle = "#e2dbcf"; x.fillRect(0, 114, 128, 14);
    x.fillStyle = "#d8d1c5"; x.fillRect(28, 30, 72, 54);
    x.fillStyle = C.win; x.fillRect(32, 34, 64, 46);
    x.fillStyle = "#97a0aa"; x.fillRect(63, 34, 2, 46); x.fillRect(32, 56, 64, 2);
  });
  windowTex.wrapT = THREE.ClampToEdgeWrapping;
  const groundTex = canvasTex(256, 256, (x, w, h) => {
    x.fillStyle = "#ffffff"; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) {
      const v = 225 + Math.random() * 30;
      x.fillStyle = `rgba(${v - 12},${v - 18},${v - 30},${Math.random() * 0.35})`;
      x.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2.5, 1 + Math.random() * 2.5);
    }
  });
  groundTex.repeat.set(42, 90);
  const fieldTex = canvasTex(64, 64, (x) => {
    x.fillStyle = "#ffffff"; x.fillRect(0, 0, 64, 64);
    x.fillStyle = "rgba(120, 95, 60, .16)";
    for (let i = 0; i < 64; i += 8) x.fillRect(i, 0, 3, 64);
  });
  const M = {
    wall: new THREE.MeshStandardMaterial({ map: windowTex, roughness: 0.95 }),
    wallPlain: new THREE.MeshStandardMaterial({ color: C.wall, roughness: 0.95 }),
    white: new THREE.MeshStandardMaterial({ color: 0xf6f3ee, roughness: 0.9 }),
    concrete: new THREE.MeshStandardMaterial({ color: 0xd9d4ca, roughness: 0.95 }),
    tap: new THREE.MeshStandardMaterial({ color: C.tap, roughness: 0.5, metalness: 0.2 }),
  };
  const roofMats = new Map();
  const roofMat = (color) => {
    if (!roofMats.has(color)) roofMats.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.82, flatShading: true, side: THREE.DoubleSide }));
    return roofMats.get(color);
  };
  const flatMats = new Map();
  const flatMat = (color, layer, map) => {
    const key = `${color}-${layer}-${map ? map.uuid : ""}`;
    if (!flatMats.has(key)) flatMats.set(key, new THREE.MeshStandardMaterial({
      color, map: map ?? null, roughness: 1, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -layer, polygonOffsetUnits: -layer * 4,
    }));
    return flatMats.get(key);
  };
  const layerY = (l) => 0.03 + l * 0.05;
  const remember = (mesh, place) => { if (place) { mesh.userData.place = place; pickables.push(mesh); } };
  const toWorld = (lx, lz, x, z, rot) => {
    const t = -rad(rot), c = Math.cos(t), s = Math.sin(t);
    return [x + lx * c + lz * s, z - lx * s + lz * c];
  };
  const blocked = (x, z, pad = 1) => {
    if (x < BOARD.x0 + 3 || x > BOARD.x1 - 3 || z < BOARD.z0 + 3 || z > BOARD.z1 - 3) return true;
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

  // ground pieces
  const flatMesh = (geo, color, layer, { x = 0, z = 0, rot = 0, place, map } = {}) => {
    const m = new THREE.Mesh(geo, flatMat(color, layer, map));
    m.rotation.x = -Math.PI / 2; m.receiveShadow = true;
    const g = new THREE.Group(); g.add(m); g.position.set(x, layerY(layer), z); g.rotation.y = -rad(rot);
    remember(m, place); scene.add(g);
    return g;
  };
  const rectFlat = (x, z, w, d, color, layer, { rot = 0, place, block = true, map } = {}) => {
    const geo = new THREE.PlaneGeometry(w, d);
    if (map) { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 7, uv.getY(i) * d / 7); }
    const g = flatMesh(geo, color, layer, { x, z, rot, place, map });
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
  const ribbon = (points, width, color, layer, { closed = false, block = true } = {}) => {
    const curve = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)), closed, "centripetal");
    const n = Math.max(6, Math.round(curve.getLength() / 1.5));
    const P = curve.getSpacedPoints(n);
    const pos = [], idx = [];
    for (let i = 0; i < P.length; i++) {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
      const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1;
      const nx = (-dz / L) * width / 2, nz = (dx / L) * width / 2;
      pos.push(P[i].x + nx, 0, P[i].z + nz, P[i].x - nx, 0, P[i].z - nz);
      if (i < P.length - 1) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, flatMat(color, layer));
    m.position.y = layerY(layer); m.receiveShadow = true;
    scene.add(m);
    if (block) for (let i = 0; i < P.length - 1; i += 3) {
      const b = P[Math.min(P.length - 1, i + 3)];
      segs.push({ ax: P[i].x, az: P[i].z, bx: b.x, bz: b.z, r: width / 2 + 0.5 });
    }
  };
  const OV = (list) => list.map(([x, y]) => ov(x, y));

  // buildings
  const wallGeo = (w, h, d) => {
    const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, mod = 3.6;
    for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) {
      const k = f * 4 + i; let u = uv.getX(k), v = uv.getY(k);
      if (f < 2) u *= Math.max(1, Math.round(d / mod)); else if (f > 3) u *= Math.max(1, Math.round(w / mod)); else { u = 0.01; v = 0.01; }
      uv.setXY(k, u, v);
    }
    return g;
  };
  const roofGeo = (type, w, d, rh, o = 0.6, alongX = w >= d) => {
    const W = w + 2 * o, D = d + 2 * o, hx = W / 2, hz = D / 2;
    const a = [-hx, 0, -hz], b = [hx, 0, -hz], c = [hx, 0, hz], e = [-hx, 0, hz];
    let p;
    if (type === "hip") {
      if (W >= D) { const r = (W - D) / 2, r0 = [-r, rh, 0], r1 = [r, rh, 0]; p = [a, b, r1, a, r1, r0, c, e, r0, c, r0, r1, b, c, r1, e, a, r0]; }
      else { const r = (D - W) / 2, r0 = [0, rh, -r], r1 = [0, rh, r]; p = [b, c, r1, b, r1, r0, e, a, r0, e, r0, r1, a, b, r0, c, e, r1]; }
    } else if (alongX) { const r0 = [-hx, rh, 0], r1 = [hx, rh, 0]; p = [a, b, r1, a, r1, r0, c, e, r0, c, r0, r1, b, c, r1, e, a, r0]; }
    else { const r0 = [0, rh, -hz], r1 = [0, rh, hz]; p = [b, c, r1, b, r1, r0, e, a, r0, e, r0, r1, a, b, r0, c, e, r1]; }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(p.flat(), 3));
    g.computeVertexNormals();
    return g;
  };
  const building = ({ x, z, rot = 0, place, parts }) => {
    const g = new THREE.Group();
    g.position.set(x, 0, z); g.rotation.y = -rad(rot);
    for (const p of parts) {
      const h = p.h ?? 4.2, px = p.x ?? 0, pz = p.z ?? 0, pl = p.place ?? place;
      const wall = new THREE.Mesh(wallGeo(p.w, h, p.d), p.windows === false ? M.wallPlain : M.wall);
      wall.position.set(px, h / 2, pz);
      wall.castShadow = wall.receiveShadow = true;
      remember(wall, pl); g.add(wall);
      const type = p.roof ?? "hip", color = p.color ?? C.roof;
      let roof;
      if (type === "flat") {
        roof = new THREE.Mesh(new THREE.BoxGeometry(p.w + 0.5, 0.45, p.d + 0.5), roofMat(color));
        roof.position.set(px, h + 0.22, pz);
      } else {
        const rh = p.rh ?? Math.min(p.w, p.d) * (type === "gable" ? 0.22 : 0.3);
        roof = new THREE.Mesh(roofGeo(type, p.w, p.d, rh, p.o ?? 0.6, p.alongX ?? p.w >= p.d), roofMat(color));
        roof.position.set(px, h, pz);
      }
      roof.castShadow = roof.receiveShadow = true;
      remember(roof, pl); g.add(roof);
      const [wx, wz] = toWorld(px, pz, x, z, rot);
      circles.push({ x: wx, z: wz, r: Math.hypot(p.w, p.d) / 2 + 1.2 });
    }
    scene.add(g);
    return g;
  };
  const box = (x, z, w, h, d, mat, { rot = 0, y = 0, place, block = true } = {}) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y + h / 2, z); m.rotation.y = -rad(rot);
    m.castShadow = m.receiveShadow = true;
    remember(m, place); scene.add(m);
    if (block) circles.push({ x, z, r: Math.hypot(w, d) / 2 + 0.5 });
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
      const m = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(bx - ax, bz - az), h, t), mat);
      m.position.set((ax + bx) / 2, y + h / 2, (az + bz) / 2);
      m.rotation.y = -Math.atan2(bz - az, bx - ax);
      m.castShadow = m.receiveShadow = true; scene.add(m);
    }
  };
  const tree = (x, z, s = 3, kind = "tree") => trees.push({ x, z, s, kind });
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
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(BOARD.x1 - BOARD.x0, BOARD.z1 - BOARD.z0),
    new THREE.MeshStandardMaterial({ color: C.ground, map: groundTex, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set((BOARD.x0 + BOARD.x1) / 2, 0, (BOARD.z0 + BOARD.z1) / 2);
  ground.receiveShadow = true;
  scene.add(ground);
  const slab = new THREE.Mesh(new THREE.BoxGeometry(BOARD.x1 - BOARD.x0 + 0.2, 9, BOARD.z1 - BOARD.z0 + 0.2),
    new THREE.MeshStandardMaterial({ color: C.board, roughness: 0.85 }));
  slab.position.set((BOARD.x0 + BOARD.x1) / 2, -4.9, (BOARD.z0 + BOARD.z1) / 2);
  scene.add(slab);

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
  rectFlat(0, 1, 7, 44, C.pave, 1, { block: false });

  // ---- Parking with tree islands --------------------------------------------
  rectFlat(-6, -67, 30, 54, C.asphalt, 1, { place: "parking" });
  [[-11, -82, 3.2, 6], [-9.5, -66, 3.4, 6.5], [-5, -52.5, 4, 5.5]].forEach(([x, z, rx, rz]) => {
    ellipseFlat(x, z, rx, rz, C.garden, 2, { place: "parking", block: false });
    tree(x, z - rz * 0.45, 2.4); tree(x, z + rz * 0.45, 2.2);
  });
  [[-17, -72], [-17, -60], [4, -86], [3, -58], [-2, -77]].forEach(([x, z], i) =>
    box(x, z, 1.8, 1.5, 4.3, i % 2 ? M.white : M.concrete, { place: "parking", block: false }));
  for (let i = 0; i < 4; i++) {                                                        // lined garden beds
    rectFlat(-27 - (i % 2) * 6, -72 - Math.floor(i / 2) * 15, 4, 11, C.garden, 2, { block: false });
    wallLine([[-29 - (i % 2) * 6, -77.5 - Math.floor(i / 2) * 15], [-25 - (i % 2) * 6, -77.5 - Math.floor(i / 2) * 15]], 0.35, 0.3);
  }

  // ---- Hall, its forecourt, stage, red field --------------------------------
  const HX = 35, HZ = -80, HR = 2;
  building({ x: HX, z: HZ, rot: HR, place: "hall", parts: [
    { x: -13, z: 0, w: 16, d: 16, h: 5.4 },
    { x: 2, z: -1, w: 15, d: 14, h: 5.8, roof: "gable", alongX: false, rh: 4 },
    { x: 16, z: 0, w: 18, d: 10, h: 5 },
    { x: -23, z: -1, w: 4, d: 7, h: 3, roof: "flat", color: 0xb8a99a, windows: false },
  ] });
  rectFlat(29.5, -66, 44, 7, C.pave, 1);                                               // paved band
  rectFlat(27.5, -53.5, 34, 15, C.gravel, 1, { place: "hall" });                       // gravel square
  rectFlat(27.5, -53.5, 9, 12, C.lawn, 2, { block: false });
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
    { x: 67 + i * 0.8, z: -27 + i * 7.7, w: 26 + i * 0.4, d: 7.7, h: 5.2, roof: "gable", alongX: true, color: C.roofMetal, o: 0.25 }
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
    circleFlat(gx, gz, 14.5, C.garden, 1, { place: "roundgarden" });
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
    { x: 0, z: -2, w: 22, d: 22, h: 4.8, color: C.roofPink },
    { x: 0, z: 11, w: 14, d: 4, h: 3.6, roof: "flat", color: 0xb59a96 },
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
  building({ x: -58.9, z: -40.9, place: "southwest", parts: [{ w: 20, d: 24, h: 4.4, color: C.roofPink }] });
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
      { x: 0, z: 6, w: 37, d: 30, h: 5.2 },
      { x: -1, z: -14, w: 25, d: 13, h: 5 },
      { x: 0, z: 3, w: 24, d: 16, h: 7.4, windows: false },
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
    circleFlat(SX, SZ, 10.5, C.grass, 1, { block: false });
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
  building({ x: 100, z: -310, rot: 5, place: "metal", parts: [{ w: 23, d: 30, h: 5, roof: "gable", alongX: false, color: C.roofMetal }] });
  cylinder(...toWorld(-4, -17.5, 100, -310, 5), 1.3, 2.6, M.white);
  cylinder(...toWorld(1, -17.5, 100, -310, 5), 1.3, 2.6, M.white);
  building({ x: 68, z: -281, rot: -5, place: "pinkblock", parts: [
    { w: 26, d: 21, h: 4.4, color: C.roofPink },
    { x: 15.5, z: -2, w: 5, d: 8, h: 3.4, color: C.roofPink },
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
    for (let i = 0; i <= n; i++) tree(a[0] + (b[0] - a[0]) * i / n + (Math.random() - .5), a[1] + (b[1] - a[1]) * i / n + (Math.random() - .5), 2.4 + Math.random() * 0.8, "wind");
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
  for (let i = 0; i < 34; i++) tree(24 + Math.random() * 19, -236 + Math.random() * 64, 2.4 + Math.random() * 1.4);
  for (let i = 0; i < 16; i++) tree(64 + Math.random() * 20, -236 + Math.random() * 68, 2.2 + Math.random() * 1.2);
  for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; tree(-11.4 + Math.cos(a) * 34, -302 + Math.sin(a) * 34, 2.6); }
  [[80, -246], [88, -244], [78, -230]].forEach(([x, z]) => tree(x, z, 2.8));
  {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 5200; i++) {
      const x = BOARD.x0 + rnd() * (BOARD.x1 - BOARD.x0), z = BOARD.z0 + rnd() * (BOARD.z1 - BOARD.z0);
      const keep = z < -150 ? 0.45 : z > 180 ? 0.18 : 0.55;
      if (rnd() > keep || blocked(x, z, 1.2)) continue;
      const big = rnd() < 0.3;
      tree(x, z, big ? 2.2 + rnd() * 1.6 : 0.9 + rnd() * 1.1, big ? "tree" : "bush");
    }
  }
  {
    const canopyGeo = new THREE.IcosahedronGeometry(1, 1);
    const trunkGeo = new THREE.CylinderGeometry(0.12, 0.2, 1, 5); trunkGeo.translate(0, 0.5, 0);
    const canopy = new THREE.InstancedMesh(canopyGeo, new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), trees.length);
    const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: C.trunk, roughness: 1 }), trees.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
    let nt = 0;
    trees.forEach((t, i) => {
      const s = t.s, j = 0.9 + Math.random() * 0.2;
      let th = 0, cy, sx, sy, base;
      if (t.kind === "palm") { th = 6 + Math.random() * 2.5; cy = th + 0.4; sx = 2.5; sy = 0.75; base = C.palm; }
      else if (t.kind === "bush") { cy = s * 0.45; sx = s; sy = s * 0.62; base = C.canopy; }
      else if (t.kind === "wind") { th = s * 0.9; cy = th + s * 0.9; sx = s * 0.85; sy = s * 1.25; base = C.wind; }
      else { th = s * 0.75; cy = th + s * 0.75; sx = s; sy = s * 0.85; base = C.canopy; }
      q.setFromAxisAngle(up, Math.random() * 6.28);
      m.compose(new THREE.Vector3(t.x, cy, t.z), q, new THREE.Vector3(sx * j, sy * j, sx * j));
      canopy.setMatrixAt(i, m);
      col.setHex(base).offsetHSL((Math.random() - 0.5) * 0.03, (Math.random() - 0.5) * 0.08, (Math.random() - 0.5) * 0.08);
      canopy.setColorAt(i, col);
      if (th > 0) {
        const tw = t.kind === "palm" ? 1.3 : 1 + s * 0.15;
        m.compose(new THREE.Vector3(t.x, 0, t.z), q, new THREE.Vector3(tw, th + 0.2, tw));
        trunks.setMatrixAt(nt++, m);
      }
    });
    trunks.count = nt;
    canopy.castShadow = trunks.castShadow = true;
    canopy.receiveShadow = true;
    scene.add(canopy, trunks);
  }

  return { scene, sun, pickables, places: PLACES };
}

// Name of the closest place to a point, for "near ..." text.
export function nearestPlace(x, z) {
  let best = null, bd = Infinity;
  for (const p of PLACES) {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < bd) { bd = d; best = p; }
  }
  return { place: best, distance: bd };
}
