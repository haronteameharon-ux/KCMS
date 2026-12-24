// Sky, sun and the time of day for the 3D campus.
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/+esm";

// sun: where the light comes from. low/mid/top: sky colours from the horizon up.
export const TIMES = {
  morning: { label: "Morning", sun: [-420, 250, -60], light: "#ffdcae", power: 2.7, skyL: "#dbe6f4", groundL: "#c9a57c", fill: 0.6, low: "#ffe9d2", mid: "#cfe0ef", top: "#86aedb", glow: "#ffd9a0", fog: "#f6e8da", near: 520, far: 2300, windows: 0, stars: 0, cloud: "#fffaf3", exposure: 1.08 },
  day: { label: "Day", sun: [-300, 430, 260], light: "#ffefd8", power: 2.75, skyL: "#dfe8f3", groundL: "#cdaf84", fill: 0.66, low: "#f1ece2", mid: "#cfe0f1", top: "#8db6e4", glow: "#fff3dc", fog: "#f1ece2", near: 700, far: 2700, windows: 0, stars: 0, cloud: "#ffffff", exposure: 1.12 },
  sunset: { label: "Sunset", sun: [-430, 150, 230], light: "#ffae66", power: 3.3, skyL: "#cbb5ba", groundL: "#b3764e", fill: 0.62, low: "#f9d0a0", mid: "#f3a98a", top: "#7d86b8", glow: "#ffb45e", fog: "#f5cda6", near: 420, far: 2100, windows: 0.55, stars: 0, cloud: "#ffd9bd", exposure: 1.02 },
  night: { label: "Night", sun: [-260, 420, 180], light: "#a9bcff", power: 0.85, skyL: "#6577b2", groundL: "#332a38", fill: 0.8, low: "#3c4a80", mid: "#232e5c", top: "#0e1533", glow: "#8fa4e8", fog: "#27315d", near: 420, far: 2000, windows: 1.7, stars: 1, cloud: "#46548a", exposure: 1.12 },
};

export function buildSky(scene, U) {
  const u = { low: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, top: { value: new THREE.Color() }, glow: { value: new THREE.Color() }, cloud: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, stars: { value: 0 }, uTime: U.uTime };
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false, uniforms: u,
    vertexShader: "varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }",
    fragmentShader: `varying vec3 vD; uniform vec3 low, mid, top, glow, cloud, sunDir; uniform float stars, uTime;
      float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * n(p); p = p * 2.03 + 11.7; a *= .5; } return s; }
      void main(){
        vec3 d = normalize(vD); float y = max(d.y, 0.);
        vec3 c = mix(low, mid, smoothstep(0., .22, y)); c = mix(c, top, smoothstep(.16, .75, y));
        float s = max(dot(d, normalize(sunDir)), 0.);
        c += glow * (pow(s, 6.) * .16 + pow(s, 60.) * .35) ; c = mix(c, vec3(1., .98, .92), smoothstep(.9994, .9997, s) * (1. - stars * .25));
        if (d.y > .03) { vec2 q = d.xz / (d.y + .16) * 1.35 + uTime * .004; float f = fbm(q + fbm(q * .7) * .6); float k = smoothstep(.5, .82, f) * smoothstep(.03, .2, d.y); c = mix(c, cloud * (.93 + .1 * f), k * .72); }
        if (stars > 0. && d.y > .06) { vec2 g = d.xz / (d.y + .35) * 95.; float r = h(floor(g)); vec2 o = fract(g) - .5; c += stars * step(.985, r) * smoothstep(.16, .0, length(o)) * (.45 + .55 * sin(uTime * 2. + r * 400.)) * smoothstep(.06, .3, d.y); }
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  mat.toneMapped = false;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), mat); dome.frustumCulled = false; dome.renderOrder = -10; scene.add(dome);
  return { dome, u };
}

// Low hills far away, one behind the other, as on the drone photo of the school.
export function buildHills(scene, seedFn) {
  const R = seedFn(99), rows = [], group = new THREE.Group();
  for (let k = 0; k < 3; k++) {
    const rad = 1500 + k * 560, H = 58 + k * 44, seg = 150, pos = [], col = [], idx = [], off = R() * 100;
    const nz = (a) => { let s = 0; for (const [f, w] of [[3, 0.5], [7, 0.3], [15, 0.14], [31, 0.06]]) s += w * (0.5 + 0.5 * Math.sin(a * f + off * f + Math.sin(a * 2 + off))); return s; };
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2, n = nz(a), flat = Math.min(1, Math.max(0, (n - 0.36) / 0.2)), h = H * (0.2 + 0.3 * flat * flat * (3 - 2 * flat) + 0.5 * n * n);
      pos.push(Math.cos(a) * rad, -30, Math.sin(a) * rad, Math.cos(a) * (rad + H * 0.9), h * 0.55, Math.sin(a) * (rad + H * 0.9), Math.cos(a) * (rad + H * 1.25), h, Math.sin(a) * (rad + H * 1.25));
      col.push(0, 0.62 + 0.1 * Math.sin(a * 41), 1);
      if (i) { const p = i * 3; idx.push(p - 3, p - 2, p, p, p - 2, p + 1, p - 2, p - 1, p + 1, p + 1, p - 1, p + 2); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("aUp", new THREE.Float32BufferAttribute(col, 1)); g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { haze: { value: new THREE.Color() }, hill: { value: new THREE.Color() } },
      vertexShader: "attribute float aUp; varying float vU; void main(){ vU = aUp; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
      fragmentShader: "varying float vU; uniform vec3 haze, hill; void main(){ gl_FragColor = vec4(mix(haze, hill, smoothstep(.06, 1., vU)), 1.);\n#include <colorspace_fragment>\n}" })); m.renderOrder = -9 + (2 - k) * -0.1; group.add(m); rows.push(m);
  }
  scene.add(group);
  return { group, rows };
}

const lerp = (a, b, t) => a + (b - a) * t;
// Blend between two times of day (t = 0..1) and set every light.
export function applyTime(ctx, from, to = from, t = 1) {
  const A = TIMES[from], B = TIMES[to], mixC = (k) => new THREE.Color(A[k]).lerp(new THREE.Color(B[k]), t), mixN = (k) => lerp(A[k], B[k], t);
  const { scene, sun, hemi, sky, hills, wallMats, U } = ctx;
  sun.position.set(...A.sun.map((v, i) => lerp(v, B.sun[i], t))); sun.color.copy(mixC("light")); sun.intensity = mixN("power");
  hemi.color.copy(mixC("skyL")); hemi.groundColor.copy(mixC("groundL")); hemi.intensity = mixN("fill");
  for (const k of ["low", "mid", "top", "glow", "cloud"]) sky.u[k].value.copy(mixC(k));
  sky.u.sunDir.value.copy(sun.position).normalize(); sky.u.stars.value = mixN("stars");
  scene.fog.color.copy(mixC("fog")); scene.fog.near = mixN("near"); scene.fog.far = mixN("far");
  wallMats.forEach((m) => { m.emissiveIntensity = mixN("windows"); });
  const day = 1 - mixN("stars");
  hills.rows.forEach((m, k) => { m.material.uniforms.haze.value.copy(mixC("fog")); m.material.uniforms.hill.value.copy(mixC("low")).lerp(mixC("mid"), 0.35).lerp(new THREE.Color(day > 0.5 ? "#7d8a86" : "#151b3d"), 0.62 - k * 0.17); });
  U.uNight.value = mixN("stars");
  return mixN("exposure");
}
