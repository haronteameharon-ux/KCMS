// What moves on the 3D campus: students walking between lessons, small groups
// talking, birds, the fountain, and a football match when one is live.
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/+esm";
import { mergeGeometries } from "https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/utils/BufferGeometryUtils.js/+esm";
import { seeded } from "./campus-trees.js";
import { WALKS } from "./campus-walks.js";

const SHIRTS = [0xf7f1e8, 0xf4ead9, 0xf7f1e8, 0xb3142a, 0xf0dcc0, 0xe9edf0, 0xf7f1e8, 0xd4ad62, 0x9a4a3a];

// One person, 1.7 m tall, facing +z. aPart: 0 fixed colour, 1 shirt. aLeg: which way a limb swings.
function person() {
  const parts = [], add = (g, hex, part, leg) => {
    const n = g.index ? g.toNonIndexed() : g, c = new THREE.Color(hex), k = n.attributes.position.count; n.deleteAttribute("uv");
    n.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: k * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3)); n.setAttribute("aPart", new THREE.Float32BufferAttribute(new Array(k).fill(part), 1)); n.setAttribute("aLeg", new THREE.Float32BufferAttribute(new Array(k).fill(leg), 1)); parts.push(n);
  };
  const limb = (r0, r1, h, x, y) => new THREE.CylinderGeometry(r0, r1, h, 5).translate(x, y, 0);
  add(limb(0.085, 0.07, 0.8, -0.1, 0.4), 0x6b4a3b, 0, 1); add(limb(0.085, 0.07, 0.8, 0.1, 0.4), 0x6b4a3b, 0, -1);
  add(new THREE.CylinderGeometry(0.17, 0.19, 0.6, 7).scale(1, 1, 0.72).translate(0, 1.08, 0), 0xffffff, 1, 0);
  add(limb(0.055, 0.045, 0.55, -0.235, 1.07), 0xffffff, 1, -0.7); add(limb(0.055, 0.045, 0.55, 0.235, 1.07), 0xffffff, 1, 0.7);
  add(new THREE.SphereGeometry(0.125, 8, 6).scale(0.92, 1.1, 1).translate(0, 1.55, 0.01), 0x8f5b3f, 0, 0); add(new THREE.SphereGeometry(0.135, 8, 5, 0, 6.283, 0, 1.5).translate(0, 1.585, -0.015), 0x241a18, 0, 0);
  add(new THREE.BoxGeometry(0.26, 0.36, 0.14).translate(0, 1.12, -0.19), 0x5a3022, 0, 0);
  return mergeGeometries(parts, false);
}

export function buildLife(scene, { U, lite, patch, waterMat }) {
  const R = seeded(777), group = new THREE.Group(); scene.add(group);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, vertexColors: true });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = U.uTime;
    sh.vertexShader = "attribute float aPart, aLeg, aStep;\nuniform float uTime;\n" + sh.vertexShader
      .replace("#include <color_vertex>", "vColor = mix(color, instanceColor, aPart);")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n float sw = sin(uTime * 7.2 * aStep + instanceMatrix[3][0] * .0 + aStep * 40.) * min(1., aStep); float hip = aLeg * aLeg > .6 ? .8 : 1.34; transformed.z += aLeg * sw * (hip - position.y) * .62; transformed.y += abs(sw) * .025;");
  };
  mat.customProgramCacheKey = () => "person";
  const walkers = lite ? 24 : 64, spots = [[31, -58, 4], [24, -59, 3], [49, -89, 4], [44, -94, 3], [2, 57, 3], [6, 66, 4], [28, -24, 5], [47, -5, 3], [-12, -262, 4], [-7, -252, 3], [4, 33, 3], [-20, 118, 3], [58, -48, 3], [38, 6, 4]];
  const standing = spots.slice(0, lite ? 6 : spots.length).flatMap(([x, z, n]) => { const a0 = R() * 6.283; return Array.from({ length: n }, (_, i) => { const a = a0 + (i / n) * 6.283, r = 0.62 + n * 0.07; return { x: x + Math.cos(a) * r, z: z + Math.sin(a) * r, rot: Math.atan2(-Math.cos(a), -Math.sin(a)) }; }); });
  const N = walkers + standing.length, geo = person(), steps = new Float32Array(N), col = new THREE.Color();
  const people = new THREE.InstancedMesh(geo, mat, N); people.castShadow = false; people.receiveShadow = true; people.frustumCulled = false; group.add(people);
  const paths = WALKS.map((w) => { const P = w.map(([x, z]) => [x, z]), L = [0]; for (let i = 1; i < P.length; i++) L.push(L[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); return { P, L, len: L[L.length - 1] }; });
  const who = Array.from({ length: walkers }, () => { const path = paths[Math.floor(R() * paths.length)]; return { path, at: R() * path.len * 2, v: 1.05 + R() * 0.55, side: (R() - 0.5) * 2.2, tall: 0.93 + R() * 0.13 }; });
  for (let i = 0; i < N; i++) { people.setColorAt(i, col.setHex(SHIRTS[Math.floor(R() * SHIRTS.length)])); steps[i] = i < walkers ? 0.86 + R() * 0.28 : 0; }
  geo.setAttribute("aStep", new THREE.InstancedBufferAttribute(steps, 1));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
  standing.forEach((o, i) => { q.setFromAxisAngle(up, o.rot); const t = 0.93 + R() * 0.12; m.compose(p.set(o.x, 0.12, o.z), q, s.set(t, t, t)); people.setMatrixAt(walkers + i, m); });
  const point = (path, d) => { const L = path.L; let i = 1; while (i < L.length - 1 && L[i] < d) i++; const k = (d - L[i - 1]) / (L[i] - L[i - 1] || 1), a = path.P[i - 1], b = path.P[i]; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, b[0] - a[0], b[1] - a[1]]; };
  const walk = (t) => {
    who.forEach((w, i) => {
      let d = (w.at + t * w.v) % (w.path.len * 2), back = d > w.path.len; if (back) d = w.path.len * 2 - d;
      // look a little ahead so corners are walked round, not turned on the spot
      const A = point(w.path, Math.max(0, d - 1.6)), B = point(w.path, Math.min(w.path.len, d + 1.6)); let dx = B[0] - A[0], dz = B[1] - A[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; if (back) { dx = -dx; dz = -dz; }
      q.setFromAxisAngle(up, Math.atan2(dx, dz)); m.compose(p.set((A[0] + B[0]) / 2 - dz * w.side, 0.14, (A[1] + B[1]) / 2 + dx * w.side), q, s.set(w.tall, w.tall, w.tall)); people.setMatrixAt(i, m);
    });
    people.instanceMatrix.needsUpdate = true;
  };

  // ---- birds ---------------------------------------------------------------
  const birds = lite ? 0 : 16, bg = new THREE.BufferGeometry(); bg.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0.5, -1, 0, -0.25, 0, 0, -0.15, 0, 0, 0.5, 0, 0, -0.15, 1, 0, -0.25, 0, 0, 0.55, 0.12, 0, -0.7, -0.12, 0, -0.7], 3));
  const bmat = new THREE.MeshBasicMaterial({ color: 0x4a3a34, side: THREE.DoubleSide });
  bmat.onBeforeCompile = (sh) => { sh.uniforms.uTime = U.uTime; sh.vertexShader = "uniform float uTime;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n transformed.y += abs(position.x) * sin(uTime * 9. + instanceMatrix[3][0]*.02 + float(gl_InstanceID) * 1.7) * .62;"); };
  const flock = birds ? new THREE.InstancedMesh(bg, bmat, birds) : null; if (flock) { flock.frustumCulled = false; group.add(flock); }
  const fly = (t) => { for (let i = 0; i < birds; i++) { const g = i < 9 ? 0 : 1, a = t * (g ? 0.11 : -0.085) + (g ? 2 : 0) + (i % 9) * 0.045, r = (g ? 130 : 175) + Math.sin(t * 0.3 + i) * 5 + (i % 3) * 5, cx = g ? 40 : -10, cz = g ? -60 : -190, dir = g ? 1 : -1; q.setFromAxisAngle(up, Math.atan2(-Math.sin(a) * dir, Math.cos(a) * dir)); m.compose(p.set(cx + Math.cos(a) * r, 46 + (i % 4) * 2.4 + Math.sin(t * 0.5 + i * 0.7) * 2, cz + Math.sin(a) * r), q, s.setScalar(1.25)); flock.setMatrixAt(i, m); } if (flock) flock.instanceMatrix.needsUpdate = true; };

  // ---- fountain in front of the cafeteria -------------------------------------
  const drops = lite ? 0 : 90, fg = new THREE.BufferGeometry(), fp = new Float32Array(drops * 3), fd = Array.from({ length: drops }, (_, i) => ({ a: R() * 6.283, o: R(), v: 0.55 + R() * 0.5, h: i % 3 ? 2.2 + R() * 0.7 : 3.4 + R() * 0.8 }));
  if (drops) { fg.setAttribute("position", new THREE.BufferAttribute(fp, 3)); const pts = new THREE.Points(fg, new THREE.PointsMaterial({ color: 0xf4fbff, size: 0.2, transparent: true, opacity: 0.85, depthWrite: false })); pts.frustumCulled = false; group.add(pts); }
  const spray = (t) => { fd.forEach((d, i) => { const k = (t * 0.62 + d.o) % 1, r = d.v * k * 2.3; fp[i * 3] = -10.4 + Math.cos(d.a) * r; fp[i * 3 + 1] = 0.85 + d.h * 4 * k * (1 - k) * 0.55; fp[i * 3 + 2] = -257.6 + Math.sin(d.a) * r; }); if (drops) fg.attributes.position.needsUpdate = true; };

  // ---- a football match (only while one is live) -------------------------------
  let match = null;
  const FIELD = { x: 150, z: -410, c: Math.cos(-5 * Math.PI / 180), s: Math.sin(-5 * Math.PI / 180) }, FORM = [[-42, 0], [-28, -16], [-30, -5], [-30, 5], [-28, 16], [-12, -15], [-14, 0], [-12, 15], [2, -12], [6, 0], [2, 12]];
  const startMatch = (home = 0xb3142a, away = 0xf7f1e8) => {
    if (match) return;
    const g2 = person(), st = new Float32Array(22), im = new THREE.InstancedMesh(g2, mat, 22); im.frustumCulled = false;
    for (let i = 0; i < 22; i++) { im.setColorAt(i, col.setHex(i < 11 ? home : away)); st[i] = 1.25 + R() * 0.3; }
    g2.setAttribute("aStep", new THREE.InstancedBufferAttribute(st, 1));
    const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.32, 2), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 })); group.add(im, ball); match = { im, ball };
  };
  const stopMatch = () => { if (match) { group.remove(match.im, match.ball); match.im.geometry.dispose(); match = null; } };
  const at = (t) => [Math.sin(t * 0.31) * 30 + Math.sin(t * 0.83 + 1) * 9, Math.sin(t * 0.47 + 2) * 17 + Math.sin(t * 1.13) * 5];
  const play = (t) => {
    if (!match) return;
    const [bx, bz] = at(t), world = (a, b) => [FIELD.x + a * FIELD.c - b * FIELD.s, FIELD.z + a * FIELD.s + b * FIELD.c], pos = (i, T) => { const f = FORM[i % 11], sd = i < 11 ? 1 : -1, [ux, uz] = at(T - 0.35), hx = f[0] * sd + ux * (i % 11 ? 0.42 : 0.05), hz = f[1] * sd + uz * (i % 11 ? 0.3 : 0.12), d = Math.hypot(ux - hx, uz - hz), pull = i % 11 ? Math.max(0, 1 - d / 17) * 0.86 : 0; return [hx + (ux - hx) * pull + Math.sin(T * 0.9 + i * 2.1) * 1.4, hz + (uz - hz) * pull + Math.cos(T * 0.8 + i * 1.7) * 1.4]; };
    for (let i = 0; i < 22; i++) { const [ax, az] = pos(i, t), [cx, cz] = pos(i, t + 0.12), [wx, wz] = world(ax, az), [ex, ez] = world(cx, cz); q.setFromAxisAngle(up, Math.atan2(ex - wx, ez - wz)); m.compose(p.set(wx, 0.1, wz), q, s.setScalar(1.12)); match.im.setMatrixAt(i, m); }
    match.im.instanceMatrix.needsUpdate = true; const [wx, wz] = world(bx, bz); match.ball.position.set(wx, 0.42 + Math.abs(Math.sin(t * 1.7)) ** 3 * 1.6, wz); match.ball.rotation.x = t * 6;
  };
  const update = (t) => { walk(t); fly(t); spray(t); play(t); };
  update(0);
  void patch; void waterMat;
  return { group, update, startMatch, stopMatch, people, flock };
}
