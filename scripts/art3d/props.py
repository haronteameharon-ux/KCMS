# The KCMS 3D objects, modelled with code in Blender (bpy).
# Every function builds one object around the origin, about 2 units tall,
# z up and facing the camera (-y), and returns its parent empty.
import math
import bpy, bmesh
import numpy as np
from mathutils import Vector

FONTS = "scripts/art3d/fonts/"
PAL = dict(red="#b3142a", deep="#8f0f21", gold="#e9b957", brown="#5a3022", dark="#3d1f16", rose="#f0c9cb",
           white="#fff8f2", ink="#2f221d", leaf="#7fa05a", soil="#4a2a1d", ball="#c4622f", cream="#f6e7d3")


def lin(h, a=1.0):
    h = PAL.get(h, h).lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (a,)


_mats = {}


def mat(color, rough=0.42, metal=0.0, coat=0.25, name=None, **kw):
    key = (color, rough, metal, coat, tuple(sorted(kw.items())))
    if key in _mats:
        try:
            _mats[key].name; return _mats[key]
        except ReferenceError:
            pass
    m = bpy.data.materials.new(name or f"{color}")
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = lin(color)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Coat Roughness"].default_value = 0.18
    for k, v in kw.items():
        b.inputs[k].default_value = v
    _mats[key] = m
    return m


red = lambda: mat("red", 0.36, 0, 0.4)
deep = lambda: mat("deep", 0.4, 0, 0.35)
gold = lambda: mat("gold", 0.27, 0.88, 0.15)
softgold = lambda: mat("gold", 0.42, 0.0, 0.35)
brown = lambda: mat("brown", 0.45, 0, 0.3)
dark = lambda: mat("dark", 0.45, 0, 0.3)
white = lambda: mat("white", 0.5, 0, 0.25)
rose = lambda: mat("rose", 0.5, 0, 0.25)
cream = lambda: mat("cream", 0.6, 0, 0.1)


def glass(tint="white", strength=0.12, rough=0.03):
    """Thin clear glass without refraction, so it stays clean on any background."""
    key = ("glass", tint, strength)
    if key in _mats:
        try:
            _mats[key].name; return _mats[key]
        except ReferenceError:
            pass
    m = bpy.data.materials.new("glass"); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial"); mix = nt.nodes.new("ShaderNodeMixShader"); mix2 = nt.nodes.new("ShaderNodeMixShader")
    tr = nt.nodes.new("ShaderNodeBsdfTransparent"); gl = nt.nodes.new("ShaderNodeBsdfGlossy"); df = nt.nodes.new("ShaderNodeBsdfDiffuse"); lw = nt.nodes.new("ShaderNodeLayerWeight")
    tr.inputs[0].default_value = (1, 1, 1, 1); gl.inputs[0].default_value = (1, 1, 1, 1); gl.inputs["Roughness"].default_value = rough; df.inputs[0].default_value = lin(tint); lw.inputs[0].default_value = 0.28
    mix2.inputs[0].default_value = strength
    nt.links.new(tr.outputs[0], mix2.inputs[1]); nt.links.new(df.outputs[0], mix2.inputs[2])
    nt.links.new(lw.outputs["Fresnel"], mix.inputs[0]); nt.links.new(mix2.outputs[0], mix.inputs[1]); nt.links.new(gl.outputs[0], mix.inputs[2]); nt.links.new(mix.outputs[0], out.inputs[0])
    _mats[key] = m
    return m


# ------------------------------------------------------------------ helpers
def link(o, m=None):
    bpy.context.scene.collection.objects.link(o)
    if m is not None:
        o.data.materials.clear(); o.data.materials.append(m)
    return o


def put(o, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    o.location = loc; o.rotation_euler = [math.radians(a) for a in rot]; o.scale = scale
    return o


def mesh(verts, faces, m, smooth=True, name="mesh"):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces]); me.update()
    if smooth: me.shade_smooth()
    return link(bpy.data.objects.new(name, me), m)


def bevel(o, r, seg=5, angle=30):
    b = o.modifiers.new("bevel", "BEVEL"); b.width = r; b.segments = seg; b.limit_method = "ANGLE"; b.angle_limit = math.radians(angle); b.harden_normals = True
    o.data.shade_smooth()
    return o


def box(w, d, h, m, r=0.08, loc=(0, 0, 0), rot=(0, 0, 0), seg=5):
    x, y, z = w / 2, d / 2, h / 2
    v = [(-x, -y, -z), (x, -y, -z), (x, y, -z), (-x, y, -z), (-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)]
    f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    o = mesh(v, f, m, name="box")
    if r: bevel(o, r, seg)
    return put(o, loc, rot)


def smooth_line(pts, per=10, closed=False):
    """Catmull-Rom through the points."""
    P = [np.array(p, float) for p in pts]; n = len(P); out = []
    rng = range(n if closed else n - 1)
    for i in rng:
        p0 = P[(i - 1) % n] if closed or i > 0 else P[0]; p1 = P[i]; p2 = P[(i + 1) % n]; p3 = P[(i + 2) % n] if closed or i + 2 < n else P[-1]
        for k in range(per):
            t = k / per
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    if not closed: out.append(P[-1])
    return [tuple(p) for p in out]


def lathe(profile, m, seg=96, loc=(0, 0, 0), rot=(0, 0, 0), smooth=True, auto=35):
    """Turn a list of (radius, height) round the z axis."""
    pts = [(max(r, 0.0), z) for r, z in profile]; verts = []; faces = []; rings = []
    for r, z in pts:
        if r < 1e-5: rings.append([len(verts)]); verts.append((0, 0, z))
        else:
            rings.append(list(range(len(verts), len(verts) + seg)))
            verts += [(r * math.cos(2 * math.pi * k / seg), r * math.sin(2 * math.pi * k / seg), z) for k in range(seg)]
    for a, b in zip(rings, rings[1:]):
        if len(a) == 1 and len(b) == 1: continue
        for k in range(seg):
            j = (k + 1) % seg
            if len(a) == 1: faces.append((a[0], b[j], b[k]))
            elif len(b) == 1: faces.append((a[k], a[j], b[0]))
            else: faces.append((a[k], a[j], b[j], b[k]))
    o = mesh(verts, faces, m, smooth, "lathe")
    # make normals agree and keep hard edges hard
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if auto:
        for e in bm.edges:
            if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(auto): e.smooth = False
    bm.to_mesh(o.data); bm.free()
    return put(o, loc, rot)


def outline(loops, depth, m, bev=0.03, res=4, loc=(0, 0, 0), rot=(90, 0, 0), smooth=False):
    """Extrude 2D loops (x, y). With the default turn, y becomes up and it faces the camera."""
    if not isinstance(loops[0][0], (tuple, list)): loops = [loops]
    cu = bpy.data.curves.new("outline", "CURVE"); cu.dimensions = "2D"; cu.fill_mode = "BOTH"; cu.extrude = max(depth / 2 - bev, 0); cu.bevel_depth = bev; cu.bevel_resolution = res; cu.offset = -bev
    for lp in loops:
        sp = cu.splines.new("POLY"); sp.points.add(len(lp) - 1); sp.use_cyclic_u = True
        for p, (x, y) in zip(sp.points, lp): p.co = (x, y, 0, 1)
        sp.use_smooth = smooth
    return put(link(bpy.data.objects.new("outline", cu), m), loc, rot)


def tube(pts, r, m, closed=False, res=8, per=10, smooth=True, loc=(0, 0, 0), rot=(0, 0, 0), taper=None):
    cu = bpy.data.curves.new("tube", "CURVE"); cu.dimensions = "3D"; cu.bevel_depth = r; cu.bevel_resolution = res; cu.use_fill_caps = True
    P = smooth_line(pts, per, closed) if smooth else pts
    sp = cu.splines.new("POLY"); sp.points.add(len(P) - 1); sp.use_cyclic_u = closed
    for i, (p, c) in enumerate(zip(sp.points, P)):
        p.co = (*c, 1)
        if taper: p.radius = taper(i / (len(P) - 1))
    return put(link(bpy.data.objects.new("tube", cu), m), loc, rot)


def ball(r, m, loc=(0, 0, 0), scale=(1, 1, 1), rot=(0, 0, 0), sub=5):
    me = bpy.data.meshes.new("ball"); bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r); bm.to_mesh(me); bm.free(); me.shade_smooth()
    return put(link(bpy.data.objects.new("ball", me), m), loc, rot, scale)


def cyl(r, h, m, loc=(0, 0, 0), rot=(0, 0, 0), bev=0.02, seg=96, r2=None):
    r2 = r if r2 is None else r2; b = min(bev, h / 2.01, r * 0.9)
    q = [i / 5 * math.pi / 2 for i in range(6)]
    prof = [(0, -h / 2)] + [(r - b + b * math.sin(a), -h / 2 + b - b * math.cos(a)) for a in q] + [(r2 - b + b * math.cos(a), h / 2 - b + b * math.sin(a)) for a in q] + [(0, h / 2)]
    return lathe(prof, m, seg, loc, rot, auto=0)


def text(s, size, m, depth=0.05, bev=0.008, font="fraunces700.ttf", loc=(0, 0, 0), rot=(90, 0, 0), align="CENTER"):
    cu = bpy.data.curves.new("text", "FONT"); cu.body = s; cu.size = size; cu.extrude = depth / 2; cu.bevel_depth = bev; cu.bevel_resolution = 3
    cu.font = bpy.data.fonts.load(FONTS + font, check_existing=True); cu.align_x = align; cu.align_y = "CENTER"
    return put(link(bpy.data.objects.new("text", cu), m), loc, rot)


def group(name, objs, rot=(0, 0, 0), loc=(0, 0, 0), scale=1.0):
    e = bpy.data.objects.new(name, None); bpy.context.scene.collection.objects.link(e)
    for o in objs:
        if o.parent is None: o.parent = e
    e.rotation_euler = [math.radians(a) for a in rot]; e.location = loc; e.scale = (scale,) * 3
    return e


def rrect(w, h, r, n=8):
    out = []
    for cx, cy, a0 in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)):
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n); out.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return out


circle = lambda r, n=48, cx=0, cy=0: [(cx + r * math.cos(2 * math.pi * i / n), cy + r * math.sin(2 * math.pi * i / n)) for i in range(n)]
diamond_pts = lambda w, h: [(0, h / 2), (w / 2, 0), (0, -h / 2), (-w / 2, 0)]


def panel_ball(face_of, colors, seam=0.035, width=0.02, puff=0.0, sub=7, rough=0.45):
    """A ball whose panels are given by face_of(points) -> (panel id, distance to the seam)."""
    me = bpy.data.meshes.new("panels"); bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1); bm.to_mesh(me); bm.free()
    n = len(me.vertices); P = np.empty(n * 3); me.vertices.foreach_get("co", P); P = P.reshape(-1, 3); P /= np.linalg.norm(P, axis=1)[:, None]
    _, gap = face_of(P)
    R = 1 - seam * np.exp(-(gap / width) ** 2) + puff * (1 - np.exp(-gap / 0.12))
    me.vertices.foreach_set("co", (P * R[:, None]).ravel())
    nf = len(me.polygons); idx = np.empty(nf * 3, int); me.polygons.foreach_get("vertices", idx); C = P[idx.reshape(-1, 3)].mean(1); C /= np.linalg.norm(C, axis=1)[:, None]
    fid, _ = face_of(C)
    o = bpy.data.objects.new("panels", me); bpy.context.scene.collection.objects.link(o)
    for c in colors: me.materials.append(mat(c, rough, 0, 0.35))
    me.polygons.foreach_set("material_index", fid.astype(int)); me.update(); me.shade_smooth()
    return o


# ------------------------------------------------------------------ balls
def football():
    g = (1 + 5 ** 0.5) / 2
    V = np.array([(0, s, t * g) for s in (1, -1) for t in (1, -1)] + [(s, t * g, 0) for s in (1, -1) for t in (1, -1)] + [(t * g, 0, s) for s in (1, -1) for t in (1, -1)], float)
    V /= np.linalg.norm(V[0])
    D = V @ V.T; near = np.sort(np.unique(np.round(D, 5)))[-2]; H = []
    for i in range(12):
        for j in range(i + 1, 12):
            for k in range(j + 1, 12):
                if D[i, j] > near - 1e-3 and D[j, k] > near - 1e-3 and D[i, k] > near - 1e-3: c = V[i] + V[j] + V[k]; H.append(c / np.linalg.norm(c))
    N = np.vstack([V / 2.3274, np.array(H) / 2.2673])

    def face(P):
        S = P @ N.T; o = np.argsort(-S, axis=1)[:, :2]; a = np.take_along_axis(S, o, 1); return (o[:, 0] < 12).astype(int), (a[:, 0] - a[:, 1]) * 2.6
    return group("football", [panel_ball(face, ["white", "red"], 0.05, 0.035, 0.012)], rot=(14, 22, 18))


def basketball():
    def face(P):
        x, y, z = P.T
        k = np.arcsin(np.clip(np.abs(x), 0, 1)) - (0.86 - 0.42 * z * z)
        d = np.minimum(np.minimum(np.abs(x), np.abs(z)), np.abs(k)); return (d < 0.022).astype(int), d
    return group("basketball", [panel_ball(face, ["ball", "dark"], 0.03, 0.03, 0, 7, 0.62)], rot=(20, 18, 28))


def volleyball():
    def face(P):
        A = np.abs(P); f = A.argmax(1); u = np.empty(len(P)); w = np.empty(len(P)); n = np.arange(len(P)); m = A[n, f]
        a = P[n, (f + 1) % 3] / m; b = P[n, (f + 2) % 3] / m
        u = np.arctan(a) / (math.pi / 4); w = np.arctan(b) / (math.pi / 4)
        s = np.clip(np.floor((u + 1) * 1.5), 0, 2)
        e = np.minimum(1 - np.abs(u), 1 - np.abs(w)); e = np.minimum(e, np.minimum(np.abs(u - 1 / 3), np.abs(u + 1 / 3)))
        return np.where(s == 1, 0, np.where(s == 0, 1, 2)), e * 0.8
    return group("volleyball", [panel_ball(face, ["white", "red", "gold"], 0.045, 0.045, 0.02)], rot=(24, -18, 30))


# ------------------------------------------------------------------ clubs
def palette():
    pts = smooth_line([(-1.05, -0.1), (-0.95, 0.5), (-0.4, 0.86), (0.35, 0.86), (0.95, 0.5), (1.08, -0.05), (0.8, -0.5), (0.42, -0.5), (0.2, -0.72), (-0.3, -0.82), (-0.85, -0.6)], 10, True)
    hole = [(0.52 + 0.17 * math.cos(-a), -0.16 + 0.14 * math.sin(-a)) for a in np.linspace(0, 2 * math.pi, 32, endpoint=False)]
    o = [outline([pts, hole], 0.16, mat("#c98f5a", 0.5, 0, 0.35), 0.05)]
    for (x, y), c in zip([(-0.62, 0.22), (-0.2, 0.52), (0.32, 0.5), (-0.68, -0.28), (-0.2, -0.42)], ["red", "gold", "white", "brown", "rose"]):
        o.append(ball(0.2, mat(c, 0.25, 0, 0.6), (x, -0.1, y), (1, 0.42, 1), sub=4)); o.append(ball(0.09, mat(c, 0.25, 0, 0.6), (x + 0.05, -0.18, y + 0.05), (1, 0.6, 1), sub=4))
    b = [lathe([(0, -1.15), (0.05, -1.13), (0.085, -0.8), (0.075, -0.1), (0.1, 0.2)], red()), lathe([(0.1, 0.2), (0.118, 0.22), (0.118, 0.5), (0.105, 0.52)], gold()),
         lathe(smooth_line([(0.1, 0.52), (0.15, 0.68), (0.11, 0.9), (0.0, 1.12)], 8), cream()), lathe(smooth_line([(0.137, 0.75), (0.112, 0.9), (0.0, 1.125)], 8), mat("red", 0.25, 0, 0.6))]
    br = group("brush", b, rot=(0, 38, 0), loc=(0.42, -0.42, 0.1))
    return group("palette", o + [br], rot=(-12, 0, 8), scale=1.02)


def leafmesh(L, W, m, curl=0.35, fold=0.25, loc=(0, 0, 0), rot=(0, 0, 0)):
    nu, nv = 24, 10; V = []; F = []
    for i in range(nu + 1):
        t = i / nu; w = W * math.sin(math.pi * t ** 0.8) ** 0.9
        for j in range(-nv, nv + 1):
            s = j / nv; V.append((s * w, -curl * L * math.sin(t * 1.7) ** 2 * 0.6 + abs(s) * w * fold * -1, L * t))
    k = 2 * nv + 1
    for i in range(nu):
        for j in range(2 * nv): a = i * k + j; F.append((a, a + 1, a + k + 1, a + k))
    o = mesh(V, F, m, True, "leaf"); s = o.modifiers.new("s", "SOLIDIFY"); s.thickness = 0.03; s.offset = 0
    return put(o, loc, rot)


def sprout():
    pot = lathe([(0, -1.05), (0.5, -1.05), (0.56, -1.0), (0.7, -0.3), (0.78, -0.3), (0.82, -0.26), (0.82, -0.06), (0.78, -0.02), (0.68, -0.02), (0.66, -0.12)], red())
    band = lathe([(0.625, -0.7), (0.65, -0.72), (0.675, -0.55), (0.655, -0.53)], softgold())
    soil = lathe([(0.67, -0.12), (0.4, -0.06), (0, -0.03)], mat("soil", 0.95, 0, 0))
    g1, g2 = mat("leaf", 0.42, 0, 0.35), mat("#94b46c", 0.42, 0, 0.35)
    stem = tube([(0, 0, -0.1), (0.02, 0, 0.25), (-0.01, 0, 0.55)], 0.05, g1, taper=lambda t: 1.15 - 0.4 * t)
    a = leafmesh(0.95, 0.34, g1, 0.5, 0.3, (0, 0, 0.45), (0, 52, 8)); b = leafmesh(0.85, 0.31, g2, 0.5, 0.3, (0, 0, 0.5), (0, -48, -10)); c = leafmesh(0.5, 0.17, g2, 0.3, 0.3, (0, 0, 0.52), (-8, 4, 0))
    return group("sprout", [pot, band, soil, stem, a, b, c], rot=(0, 0, 12))


def heartmesh(m, s=1.0, thick=0.42, loc=(0, 0, 0), rot=(0, 0, 0)):
    n, rn = 120, 26
    a = np.linspace(0, 2 * math.pi, n, endpoint=False)
    X = 16 * np.sin(a) ** 3 / 17; Y = (13 * np.cos(a) - 5 * np.cos(2 * a) - 2 * np.cos(3 * a) - np.cos(4 * a)) / 17 + 0.12
    V = []; F = []
    for side in (1, -1):
        base = len(V)
        for i in range(rn):
            t = math.sin((i + 1) / rn * math.pi / 2); y = side * thick * math.cos((i + 1) / rn * math.pi / 2) ** 0.85 if i < rn - 1 else 0
            V += [(x * t * s, -y * s, z * t * s) for x, z in zip(X, Y)]
        V.append((0, -side * thick * s, 0)); c = len(V) - 1
        for k in range(n):
            j = (k + 1) % n; F.append((c, base + k, base + j) if side > 0 else (c, base + j, base + k))
            for i in range(rn - 1): q = (base + i * n + k, base + (i + 1) * n + k, base + (i + 1) * n + j, base + i * n + j); F.append(q if side > 0 else q[::-1])
    o = mesh(V, F, m, True, "heart"); w = o.modifiers.new("w", "WELD"); w.merge_threshold = 0.001
    return put(o, loc, rot)


def charity():
    b = mat("#c98f5a", 0.6, 0, 0.15); w, d, h, t = 1.5, 1.15, 0.85, 0.07
    o = [box(w, t, h, b, 0.03, (0, -d / 2, -0.6)), box(w, t, h, b, 0.03, (0, d / 2, -0.6)), box(t, d, h, b, 0.03, (-w / 2, 0, -0.6)), box(t, d, h, b, 0.03, (w / 2, 0, -0.6)), box(w, d, t, b, 0.02, (0, 0, -1.0)),
         box(w, 0.5, 0.05, b, 0.02, (0, -d / 2 - 0.2, -0.3), (48, 0, 0)), box(w, 0.5, 0.05, b, 0.02, (0, d / 2 + 0.2, -0.3), (-48, 0, 0)),
         box(0.5, d, 0.05, b, 0.02, (-w / 2 - 0.2, 0, -0.3), (0, 48, 0)), box(0.5, d, 0.05, b, 0.02, (w / 2 + 0.2, 0, -0.3), (0, -48, 0)),
         outline(diamond_pts(0.34, 0.34), 0.05, red(), 0.015, loc=(0, -d / 2 - 0.045, -0.62)), heartmesh(red(), 0.72, 0.42, (0, -0.02, 0.36), (6, -8, 0))]
    return group("charity", o, rot=(0, 0, 24))


def gradcap():
    cap = lathe([(0, -0.62), (0.62, -0.62), (0.68, -0.58), (0.64, -0.1), (0, -0.02)], mat("dark", 0.55, 0, 0.2))
    trim = lathe([(0.655, -0.62), (0.7, -0.62), (0.7, -0.5), (0.66, -0.5)], gold())
    board = box(1.75, 1.75, 0.1, mat("red", 0.5, 0, 0.25), 0.035, (0, 0, 0.06), (0, 0, 45))
    btn = ball(0.1, gold(), (0, 0, 0.13), (1, 1, 0.6), sub=4)
    cord = tube([(0, 0, 0.17), (0.35, -0.38, 0.16), (0.7, -0.78, 0.14), (0.79, -0.9, 0.0), (0.8, -0.92, -0.35)], 0.03, gold())
    knot = ball(0.085, gold(), (0.8, -0.92, -0.4), sub=4)
    fr = [tube([(0.8 + 0.055 * math.cos(a), -0.92 + 0.055 * math.sin(a), -0.42), (0.8 + 0.085 * math.cos(a), -0.92 + 0.085 * math.sin(a), -0.62), (0.8 + 0.1 * math.cos(a), -0.92 + 0.1 * math.sin(a), -0.88)], 0.022, gold(), res=3) for a in np.linspace(0, 2 * math.pi, 14, endpoint=False)]
    fr.append(cyl(0.05, 0.42, gold(), (0.8, -0.92, -0.64)))
    return group("gradcap", [cap, trim, board, btn, cord, knot] + fr, rot=(24, -10, 0), loc=(0, 0, 0.1), scale=1.0)


def flask():
    gl = glass("white", 0.03)
    out = smooth_line([(0.86, -0.98), (0.93, -0.86), (0.8, -0.55), (0.42, 0.12), (0.3, 0.42), (0.29, 0.78)], 8)
    body = lathe([(0, -1.02), (0.78, -1.02)] + out + [(0.29, 0.82), (0.38, 0.86), (0.38, 0.93), (0.29, 0.95)], gl)
    r = lambda z: float(np.interp(z, [p[1] for p in out], [p[0] for p in out])) - 0.05
    zs = np.linspace(-0.9, -0.18, 14); liq = lathe([(0, -0.965), (0.74, -0.965), (0.83, -0.93)] + [(r(z), z) for z in zs] + [(0, -0.18)], mat("#d11a33", 0.12, 0, 0.8))
    bub = [ball(s, mat("rose", 0.15, 0, 0.8), p, sub=3) for s, p in [(0.075, (-0.12, -0.2, -0.1)), (0.05, (0.1, -0.15, 0.02)), (0.09, (0.08, 0.1, -0.12)), (0.04, (-0.03, -0.1, 0.25)), (0.055, (0.02, -0.05, 1.12)), (0.035, (-0.1, 0, 1.28))]]
    marks = [box(0.2, 0.02, 0.025, white(), 0.006, (0.0, -r(z) - 0.06, z), (18, 0, 0)) for z in (-0.72, -0.52, -0.32)]
    rim = lathe([(0.3, 0.84), (0.39, 0.86), (0.4, 0.9), (0.39, 0.94), (0.3, 0.96), (0.28, 0.9), (0.3, 0.84)], mat("white", 0.12, 0, 0.8))
    return group("flask", [liq, body, rim] + bub + marks, rot=(0, -9, 0), scale=0.98)


def ballot():
    b = [box(1.6, 1.2, 1.15, red(), 0.09, (0, 0, -0.5)), box(1.72, 1.32, 0.16, deep(), 0.06, (0, 0, 0.12)), box(0.95, 0.14, 0.03, mat("ink", 0.9, 0, 0), 0.01, (0, 0, 0.2))]
    b.append(outline(rrect(0.8, 0.6, 0.08), 0.03, white(), 0.01, loc=(0, -0.61, -0.52)))
    chk = [(-0.2, 0.0), (-0.06, -0.14), (0.2, 0.15)]
    b.append(tube([(x, -0.645, z - 0.52) for x, z in chk], 0.04, gold(), smooth=False))
    paper = [outline(rrect(0.74, 0.95, 0.04), 0.03, white(), 0.008, loc=(0, 0, 0)), tube([(x * 0.85, -0.035, z * 0.85 + 0.12) for x, z in chk], 0.034, red(), smooth=False)] + [box(0.4, 0.012, 0.035, rose(), 0.004, (0, -0.02, -0.12 - i * 0.1)) for i in range(2)]
    return group("ballot", b + [group("paper", paper, rot=(0, 7, 0), loc=(0.02, 0, 0.62))], rot=(0, 0, 26), scale=0.98)


def compass():
    o = [lathe([(0, -0.16), (0.9, -0.16), (0.98, -0.1), (1.0, 0.06), (0.96, 0.14), (0.86, 0.15), (0.84, 0.06), (0, 0.06)], gold()), lathe([(0, 0.065), (0.83, 0.065)], white(), auto=0)]
    for i in range(24):
        a = 2 * math.pi * i / 24; L = 0.16 if i % 6 == 0 else 0.09
        o.append(box(0.03 if i % 6 else 0.05, L, 0.015, brown() if i % 6 else red(), 0.004, (math.sin(a) * (0.76 - L / 2), math.cos(a) * (0.76 - L / 2), 0.075), (0, 0, -math.degrees(a))))
    for s, m in ((1, red()), (-1, brown())):
        V = [(0, 0.62 * s, 0.12), (0.13, 0, 0.12), (-0.13, 0, 0.12), (0, 0, 0.19)]; o.append(mesh(V, [(0, 1, 3), (3, 2, 0), (0, 2, 1)] if s > 0 else [(0, 3, 1), (3, 0, 2), (0, 1, 2)], m, False, "needle"))
    o.append(ball(0.07, gold(), (0, 0, 0.18), sub=4)); o.append(tube([(0.13 * math.cos(a), 1.12 + 0.13 * math.sin(a), 0) for a in np.linspace(0, 2 * math.pi, 28, endpoint=False)], 0.035, gold(), closed=True, per=2)); o.append(cyl(0.07, 0.14, gold(), (0, 1.0, 0), (90, 0, 0)))
    for k in o[-2:]: pass
    needle = [x for x in o if x.name.startswith("needle")]; n = group("needles", needle, rot=(0, 0, 34))
    return group("compass", o + [n], rot=(56, 0, -14), loc=(0, 0, -0.05), scale=0.98)


def openbook():
    o = []; W, H, n = 0.98, 1.36, 22
    arc = lambda t: 0.26 * math.sin(math.pi * min(1, t * 1.12) ** 0.62) * (1 - 0.35 * t)
    for s in (1, -1):
        for lay, (mt, lift, sh) in enumerate([(white(), 0.10, 1.0), (cream(), 0.05, 1.015)]):
            V = []; F = []
            for i in range(n + 1):
                t = i / n
                for z in (-H / 2, H / 2): V.append((s * W * t * sh, z, arc(t) + lift)); V.append((s * W * t * sh, z, 0.02 + 0.0 * lay))
            for i in range(n):
                a, b = i * 4, (i + 1) * 4; F += [(a, b, b + 2, a + 2), (a + 1, a + 3, b + 3, b + 1), (a, a + 1, b + 1, b), (a + 2, b + 2, b + 3, a + 3)]
            e = n * 4; F.append((e, e + 1, e + 3, e + 2)); ob = mesh(V, F, mt, True, "page"); bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            for ed in bm.edges:
                if len(ed.link_faces) == 2 and ed.calc_face_angle(0) > 0.6: ed.smooth = False
            bm.to_mesh(ob.data); bm.free(); o.append(ob)
        o.append(box(W + 0.1, H + 0.14, 0.05, red(), 0.02, (s * (W + 0.1) / 2, 0, 0.0)))
    o.append(cyl(0.05, H + 0.14, deep(), (0, 0, 0), (90, 0, 0)))
    for i in range(6):
        for s in (1,):
            y = 0.44 - i * 0.17; L = 0.62 if i % 3 != 2 else 0.4; pts = [(s * (0.17 + L * t), y, arc((0.17 + L * t) / W) + 0.112) for t in np.linspace(0, 1, 12)]; o.append(tube(pts, 0.018, brown() if i else red(), smooth=False, res=2))
    A = text("Aa", 0.62, red(), 0.03, 0.004, "fraunces900.ttf", (0, 0, 0), (0, 0, 0)); A.location = (-0.52, 0.06, 0.375); A.rotation_euler = (0, math.radians(9), 0); o.append(A)
    mark = outline([(-0.07, 0), (0.07, 0), (0.07, -0.5), (0, -0.42), (-0.07, -0.5)], 0.02, gold(), 0.005, loc=(0.1, -H / 2 + 0.02, 0.2), rot=(24, 0, 0)); o.append(mark)
    return group("openbook", o, rot=(50, 0, 10), loc=(0, 0, -0.1), scale=1.02)


# ------------------------------------------------------------------ sports
def bat():
    pts = [(0.72 * math.cos(a), 0.36 + 0.76 * math.sin(a)) for a in np.linspace(-0.92, math.pi + 0.92, 60)]
    o = [outline(pts, 0.1, red(), 0.03, loc=(0, -0.055, 0)), outline(pts, 0.1, dark(), 0.03, loc=(0, 0.055, 0)), outline([(x * 1.02, y * 1.005 + 0.0) for x, y in pts], 0.09, mat("#c98f5a", 0.5, 0, 0.3), 0.01)]
    o.append(box(0.24, 0.2, 0.86, mat("#c98f5a", 0.5, 0, 0.3), 0.08, (0, 0, -0.62))); o.append(box(0.25, 0.21, 0.16, softgold(), 0.05, (0, 0, -0.98)))
    g = group("b", o, rot=(0, 30, -14)); return group("bat", [g, ball(0.27, white(), (0.66, -0.35, 0.66), sub=5)], scale=0.98)


def king():
    p = smooth_line([(0.52, -0.66), (0.4, -0.5), (0.24, -0.2), (0.2, 0.15), (0.26, 0.38)], 8)
    body = lathe([(0, -1.05), (0.62, -1.05), (0.68, -1.0), (0.68, -0.88), (0.6, -0.82), (0.6, -0.76), (0.52, -0.7)] + p + [(0.36, 0.42), (0.38, 0.47), (0.36, 0.52), (0.22, 0.55), (0.26, 0.62), (0.38, 0.88), (0.36, 0.92), (0.2, 0.98), (0, 1.0)], mat("white", 0.3, 0, 0.6), 128)
    c = [box(0.11, 0.1, 0.34, gold(), 0.03, (0, 0, 1.14)), box(0.28, 0.1, 0.11, gold(), 0.03, (0, 0, 1.17))]
    ring = lathe([(0.6, -0.86), (0.7, -0.92), (0.7, -0.97), (0.62, -1.0)], gold())
    pawn = lathe([(0, -1.05), (0.42, -1.05), (0.46, -1.0), (0.46, -0.9), (0.4, -0.85)] + smooth_line([(0.36, -0.82), (0.2, -0.6), (0.14, -0.3), (0.16, -0.18)], 6) + [(0.26, -0.15), (0.26, -0.09), (0.14, -0.06)] + [(0.25 * math.cos(a), 0.12 + 0.25 * math.sin(a)) for a in np.linspace(-0.9, math.pi / 2, 14)], mat("red", 0.3, 0, 0.6), 96, (0.72, -0.5, 0))
    return group("king", [group("k", [body, ring] + c, loc=(-0.25, 0.1, 0)), pawn], rot=(8, 0, 0), scale=0.92, loc=(-0.05, 0, -0.05))


def stopwatch():
    o = [cyl(0.92, 0.3, gold(), (0, 0, 0), (90, 0, 0), 0.1), cyl(0.77, 0.04, white(), (0, -0.145, 0), (90, 0, 0), 0.01), cyl(0.12, 0.26, gold(), (0, 0, 1.0), bev=0.03), cyl(0.2, 0.15, red(), (0, 0, 1.16), bev=0.05)]
    for a in (40, -40): o.append(cyl(0.09, 0.2, red(), (math.sin(math.radians(a)) * 1.0, 0, math.cos(math.radians(a)) * 1.0), (0, a, 0), 0.03))
    for i in range(12):
        a = 2 * math.pi * i / 12; o.append(box(0.035, 0.02, 0.13 if i % 3 == 0 else 0.07, brown(), 0.006, (math.sin(a) * 0.64, -0.172, math.cos(a) * 0.64), (0, math.degrees(a), 0)))
    o += [box(0.05, 0.03, 0.62, red(), 0.012, (0.2, -0.19, 0.2), (0, 45, 0)), cyl(0.07, 0.06, gold(), (0, -0.2, 0), (90, 0, 0), 0.02)]
    return group("stopwatch", o, rot=(0, 0, -22), loc=(0, 0, -0.12), scale=0.98)


# ------------------------------------------------------------------ system
def trophy():
    cup = lathe([(0, -0.38), (0.12, -0.38)] + smooth_line([(0.14, -0.3), (0.3, -0.16), (0.52, 0.08), (0.62, 0.45), (0.65, 0.86)], 8) + [(0.7, 0.88), (0.71, 0.94), (0.66, 0.96), (0.6, 0.94), (0.56, 0.5), (0.44, 0.12), (0, -0.05)], gold(), 128)
    stem = lathe([(0, -0.78), (0.36, -0.78), (0.36, -0.72)] + smooth_line([(0.22, -0.66), (0.11, -0.56), (0.1, -0.42), (0.18, -0.36)], 6) + [(0, -0.34)], gold())
    base = [cyl(0.5, 0.26, brown(), (0, 0, -0.92), bev=0.04), cyl(0.42, 0.06, gold(), (0, 0, -0.77), bev=0.02)]
    h = [tube([(s * 0.6, 0, 0.68), (s * 0.92, 0, 0.72), (s * 1.0, 0, 0.42), (s * 0.78, 0, 0.12), (s * 0.44, 0, 0.0)], 0.06, gold()) for s in (1, -1)]
    st = outline(diamond_pts(0.44, 0.44), 0.08, red(), 0.025, loc=(0, -0.63, 0.42), rot=(96, 0, 0))
    pl = box(0.46, 0.03, 0.12, gold(), 0.012, (0, -0.5, -0.93))
    return group("trophy", [cup, stem, st, pl] + base + h, rot=(0, 0, 14), scale=1.03)


def medal(face="gold", ribbon="red"):
    f = mat("gold", 0.27, 0.88, 0.15) if face == "gold" else mat(face, 0.32, 0.15, 0.5)
    d = [cyl(0.66, 0.16, f, (0, 0, -0.35), (90, 0, 0), 0.05), lathe([(0.52, 0), (0.56, 0.035), (0.6, 0)], f, 96, (0, -0.08, -0.35), (90, 0, 0)), outline(diamond_pts(0.56, 0.56), 0.1, mat("white", 0.35, 0, 0.5) if face != "white" else red(), 0.03, loc=(0, -0.09, -0.35))]
    rb = []
    for s in (1, -1):
        rb.append(outline([(s * 0.05 - 0.02 * s, 0.22), (s * 0.34, 0.22), (s * 0.74, 1.12), (s * 0.38, 1.12)][::s], 0.05, mat(ribbon, 0.6, 0, 0.1), 0.012, loc=(0, 0.02 if s > 0 else -0.03, 0)))
        rb.append(outline([(s * 0.15, 0.22), (s * 0.225, 0.22), (s * 0.60, 1.121), (s * 0.52, 1.121)][::s], 0.056, white(), 0.006, loc=(0, 0.02 if s > 0 else -0.03, 0)))
    ring = tube([(0.13 * math.cos(a), 0, 0.3 + 0.1 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 24, endpoint=False)], 0.035, gold(), closed=True, per=2)
    return group("medal", d + rb + [ring], rot=(0, 0, 16), scale=0.98)


def bell():
    b = lathe([(0, 0.86), (0.12, 0.85)] + smooth_line([(0.3, 0.78), (0.46, 0.5), (0.54, 0.0), (0.68, -0.38), (0.86, -0.58)], 8) + [(0.88, -0.66), (0.84, -0.72), (0.72, -0.7), (0.5, -0.3), (0, 0.4)], gold(), 128)
    o = [b, ball(0.2, red(), (0, 0, -0.8), sub=5), tube([(0.13 * math.cos(a), 0, 0.96 + 0.13 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 24, endpoint=False)], 0.05, gold(), closed=True, per=2), lathe([(0.557, -0.06), (0.6, -0.1), (0.63, -0.2), (0.61, -0.24)], red())]
    return group("bell", o, rot=(0, 14, 0))


def calendar():
    o = [box(1.6, 0.24, 1.6, white(), 0.1, (0, 0, -0.1)), box(1.6, 0.26, 0.46, red(), 0.1, (0, 0, 0.56))]
    for x in (-0.42, 0.42): o += [tube([(x, -0.17, 0.72), (x, -0.2, 0.92), (x, 0, 1.02), (x, 0.17, 0.92)], 0.05, gold())]
    for r in range(3):
        for c in range(4):
            on = (r, c) == (1, 2); x, z = -0.5 + c * 0.335, 0.12 - r * 0.33
            o.append(outline(diamond_pts(0.36, 0.36), 0.08, red(), 0.02, loc=(x, -0.14, z)) if on else box(0.19, 0.05, 0.19, rose() if (r + c) % 5 else softgold(), 0.02, (x, -0.125, z)))
    return group("calendar", o, rot=(0, 0, 22), scale=1.02)


def magnifier():
    o = [tube([(0.62 * math.cos(a), 0, 0.62 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 40, endpoint=False)], 0.1, gold(), closed=True, per=2, res=12), cyl(0.58, 0.05, glass("rose", 0.35, 0.02), (0, 0, 0), (90, 0, 0), 0.02)]
    h = [cyl(0.1, 0.2, gold(), (0, 0, -0.78), bev=0.02), cyl(0.14, 0.72, red(), (0, 0, -1.2), bev=0.07), cyl(0.145, 0.06, gold(), (0, 0, -1.42), bev=0.02)]
    return group("magnifier", o + h, rot=(0, -40, 14), loc=(-0.27, 0, 0.32), scale=0.92)


def lock():
    o = [box(1.35, 0.62, 1.1, red(), 0.18, (0, 0, -0.42), seg=8), tube([(-0.42, 0, 0.0), (-0.42, 0, 0.45), (-0.3, 0, 0.78), (0, 0, 0.93), (0.3, 0, 0.78), (0.42, 0, 0.45), (0.42, 0, 0.0)], 0.12, gold(), res=12),
         cyl(0.17, 0.08, gold(), (0, -0.31, -0.32), (90, 0, 0), 0.02), outline([(-0.06, 0), (0.06, 0), (0.1, -0.34), (-0.1, -0.34)], 0.08, gold(), 0.015, loc=(0, -0.31, -0.36))]
    return group("lock", o, rot=(0, 0, 22))


def pin():
    prof = [(0, -1.1), (0.03, -1.08)] + smooth_line([(0.12, -0.82), (0.36, -0.35), (0.62, 0.05), (0.72, 0.42), (0.6, 0.86), (0.32, 1.08), (0, 1.14)], 9)
    o = [lathe(prof, red(), 128), cyl(0.36, 0.3, white(), (0, -0.6, 0.42), (90, 0, 0), 0.05), outline(diamond_pts(0.36, 0.36), 0.08, gold(), 0.02, loc=(0, -0.76, 0.42)), lathe([(0.3, 0), (0.46, 0.02), (0.46, 0.05), (0.3, 0.05)], softgold(), 64, (0, 0, -1.12))]
    return group("pin", o, rot=(0, 0, 18), scale=0.98)


def chat():
    def bubble(w, h, m, side):
        p = rrect(w, h, h * 0.32, 10); tail = [(side * w * 0.16, -h / 2 + 0.02), (side * w * 0.36, -h / 2 - 0.26), (side * w * 0.38, -h / 2 + 0.02)]
        return [outline(p, 0.32, m, 0.1, 6), outline(tail if side < 0 else tail[::-1], 0.26, m, 0.05, 4)]
    a = group("a", bubble(1.5, 1.0, red(), -1) + [ball(0.11, white(), (x, -0.18, 0), (1, 0.55, 1), sub=4) for x in (-0.36, 0, 0.36)], loc=(-0.24, -0.15, 0.3), rot=(0, 0, 0))
    b = group("b", bubble(1.2, 0.8, white(), 1) + [outline(diamond_pts(0.36, 0.36), 0.08, gold(), 0.02, loc=(0, -0.17, 0))], loc=(0.42, 0.25, -0.42))
    return group("chat", [a, b], rot=(0, 0, 20), scale=0.98)


def megaphone():
    c = lathe([(0.2, -0.75), (0.24, -0.72)] + smooth_line([(0.28, -0.4), (0.4, 0.1), (0.7, 0.62)], 8) + [(0.82, 0.72), (0.84, 0.78), (0.78, 0.8), (0.62, 0.66), (0.3, 0.1), (0.1, -0.2)], white(), 128)
    o = [c, lathe([(0.71, 0.6), (0.84, 0.7), (0.87, 0.78), (0.82, 0.82), (0.79, 0.79)], red(), 128), lathe([(0, -0.98), (0.2, -0.97), (0.27, -0.9), (0.27, -0.6), (0.255, -0.56)], red()), lathe([(0.26, -0.58), (0.29, -0.58), (0.295, -0.48), (0.27, -0.46)], gold())]
    g = group("m", o, rot=(0, 66, 0)); hd = box(0.2, 0.2, 0.66, brown(), 0.08, (-0.28, 0, -0.5), (0, 12, 0))
    cx, cz, up = 0.62, 0.28, math.radians(24)                      # middle of the mouth and where it points
    waves = [tube([(cx + k * math.cos(up + a), -0.05, cz + k * math.sin(up + a)) for a in np.linspace(-0.62, 0.62, 12)], 0.04, gold()) for k in (0.46, 0.68)]
    return group("megaphone", [g, hd] + waves, rot=(0, 0, -12), loc=(-0.3, 0, 0.02), scale=0.92)


def camera():
    o = [box(1.8, 0.62, 1.15, brown(), 0.16, (0, 0, -0.1), seg=8), box(0.62, 0.5, 0.26, brown(), 0.08, (0, 0, 0.55)), box(1.82, 0.64, 0.24, softgold(), 0.05, (0, 0, 0.26)), cyl(0.14, 0.12, red(), (0.6, 0, 0.52), bev=0.03), cyl(0.46, 0.4, dark(), (0, -0.42, -0.12), (90, 0, 0), 0.05), lathe([(0.36, 0), (0.46, 0.03), (0.47, 0.08), (0.38, 0.1)], gold(), 96, (0, -0.56, -0.12), (90, 0, 0)), ball(0.36, mat("#7a1220", 0.05, 0, 1.0), (0, -0.5, -0.12), (1, 0.42, 1)), box(0.22, 0.04, 0.12, white(), 0.02, (-0.6, -0.31, 0.27))]
    return group("camera", o, rot=(0, 0, 24))


def clock():
    o = [cyl(0.98, 0.26, red(), (0, 0, 0), (90, 0, 0), 0.09), cyl(0.82, 0.04, white(), (0, -0.125, 0), (90, 0, 0), 0.01)]
    for i in range(12):
        a = 2 * math.pi * i / 12; o.append(outline(diamond_pts(0.13, 0.13), 0.03, brown() if i % 3 else red(), 0.006, loc=(math.sin(a) * 0.68, -0.15, math.cos(a) * 0.68)))
    o += [box(0.08, 0.04, 0.46, brown(), 0.02, (0.12, -0.17, 0.16), (0, 38, 0)), box(0.06, 0.04, 0.62, brown(), 0.02, (-0.17, -0.2, 0.22), (0, -38, 0)), cyl(0.09, 0.08, gold(), (0, -0.2, 0), (90, 0, 0), 0.03)]
    return group("clock", o, rot=(0, 0, 18))


def microphone():
    head = ball(0.52, mat("#cfc3bb", 0.35, 0.85, 0), (0, 0, 0.55), sub=5); g = []
    for k in range(9):
        z = -0.42 + k * 0.105; r = math.sqrt(max(0.52 ** 2 - z ** 2, 0.001)) + 0.004; g.append(tube([(r * math.cos(a), r * math.sin(a), 0.55 + z) for a in np.linspace(0, 2 * math.pi, 48, endpoint=False)], 0.013, mat("#a89a92", 0.3, 0.9, 0), closed=True, per=1, res=2))
    for k in range(12):
        a = math.pi * k / 12; g.append(tube([(0.525 * math.cos(a) * math.cos(b), 0.525 * math.sin(a) * math.cos(b), 0.55 + 0.525 * math.sin(b)) for b in np.linspace(0, 2 * math.pi, 48, endpoint=False)], 0.013, mat("#a89a92", 0.3, 0.9, 0), closed=True, per=1, res=2))
    o = [head, lathe([(0.46, 0.18), (0.54, 0.2), (0.55, 0.28), (0.52, 0.32), (0.46, 0.32)], gold()), lathe([(0, 0.2), (0.44, 0.2), (0.43, 0.1), (0.3, -0.9), (0.27, -1.02), (0, -1.05)], red()), box(0.13, 0.08, 0.24, softgold(), 0.03, (0, -0.37, -0.22), (8, 0, 0)), lathe([(0.29, -0.86), (0.325, -0.87), (0.315, -0.96), (0.28, -0.97)], gold())]
    return group("microphone", o + g, rot=(8, 32, 0), loc=(-0.12, 0, 0.0), scale=0.98)


def bulb():
    prof = smooth_line([(0.3, -0.42), (0.34, -0.22), (0.58, 0.1), (0.7, 0.45), (0.6, 0.86), (0.32, 1.08), (0.0, 1.14)], 9)
    o = [lathe(prof, mat("#ffd98a", 0.18, 0, 0.9, **{"Emission Color": lin("#ffcf70"), "Emission Strength": 0.55}), 128)]
    for i in range(3): o.append(lathe([(0.2, -0.46 - i * 0.14), (0.31, -0.46 - i * 0.14), (0.335, -0.51 - i * 0.14), (0.31, -0.57 - i * 0.14), (0.2, -0.57 - i * 0.14)], brown()))
    o += [lathe([(0, -0.86), (0.2, -0.86), (0.12, -1.0), (0, -1.02)], gold())]
    rays = [box(0.09, 0.09, 0.26, gold(), 0.04, (math.sin(math.radians(a)) * 1.02, 0, 0.42 + math.cos(math.radians(a)) * 1.02), (0, a, 0)) for a in (-72, 72)]
    return group("bulb", o + rays, rot=(0, 12, 0), loc=(0, 0, -0.05), scale=0.98)


def pencil():
    h = lambda r, z0, z1, m: lathe([(0, z0), (r, z0), (r, z1), (0, z1)], m, 6)
    o = [bevel(h(0.27, -0.55, 0.72, red()), 0.03, 3, 20), lathe([(0.0, -1.12), (0.04, -1.08), (0.075, -0.95)], dark(), 48), lathe([(0.075, -0.95), (0.25, -0.55), (0.0, -0.55)], cream(), 48), lathe([(0.2, 0.7), (0.275, 0.7), (0.275, 0.78), (0.255, 0.8), (0.275, 0.82), (0.275, 0.92), (0.2, 0.92)], gold()), lathe([(0, 0.9), (0.25, 0.9), (0.26, 1.08), (0.18, 1.18), (0, 1.2)], rose())]
    line = tube([(-1.0, -0.1, -0.98), (-0.7, -0.1, -0.86), (-0.45, -0.1, -1.02), (-0.2, -0.1, -0.88), (0.1, -0.1, -1.0)], 0.035, gold())
    return group("pencil", [group("p", o, rot=(0, 36, 0), loc=(0.22, 0, 0.08)), line], scale=0.96)


def gear():
    n = 9; pts = []
    for i in range(n):
        a = 2 * math.pi * i / n
        for da, r in ((-0.2, 0.74), (-0.13, 0.98), (0.13, 0.98), (0.2, 0.74)): pts.append((r * math.cos(a + da), r * math.sin(a + da)))
    o = [outline([pts, circle(0.3)[::-1]], 0.36, red(), 0.05, 5), lathe([(0.3, -0.2), (0.44, -0.21), (0.44, 0.21), (0.3, 0.2), (0.3, -0.2)], gold(), 96, rot=(90, 0, 0))]
    w = [box(0.2, 0.14, 1.1, brown(), 0.06, (0, 0, -0.35)), outline([(0.36 * math.cos(a), 0.36 * math.sin(a)) for a in np.linspace(math.radians(118), math.radians(422), 30)] + [(0.1, 0.06), (0, -0.04), (-0.1, 0.06)], 0.18, brown(), 0.04, 4, (0, 0, 0.42))]
    return group("gear", [group("g", o, rot=(0, 10, 0), loc=(-0.1, 0.12, 0.05)), group("w", w, rot=(0, -40, 0), loc=(0.3, -0.42, -0.3), scale=0.98)], rot=(0, 0, 16), scale=0.96)


def flame():
    def drop(m, sc, y):
        p = smooth_line([(0, -0.95), (0.42, -0.82), (0.66, -0.4), (0.58, 0.02), (0.36, 0.36), (0.16, 0.72), (0.06, 1.08), (0.0, 1.16)], 9); ob = lathe(p, m, 96)
        for v in ob.data.vertices: t = (v.co.z + 0.95) / 2.1; v.co.x += 0.26 * math.sin(t * 5.2) * t * t; v.co.y *= 0.62
        return put(ob, (0, y, -0.95 * (1 - sc)), (0, 0, 0), (sc,) * 3)
    return group("flame", [drop(red(), 1.0, 0), drop(softgold(), 0.66, -0.26), drop(mat("#fff0d0", 0.4, 0, 0.3), 0.34, -0.4)], rot=(0, -4, 8), scale=0.98)


def newspaper():
    o = [outline(rrect(1.6, 1.95, 0.05), 0.09, cream(), 0.02, loc=(0.08, 0.08, -0.02), rot=(90, 4, 0)), outline(rrect(1.6, 1.95, 0.05), 0.09, white(), 0.02)]
    o += [text("News", 0.5, brown(), 0.03, 0.004, "fraunces900.ttf", (0, -0.06, 0.68)), box(1.34, 0.02, 0.03, gold(), 0.005, (0, -0.055, 0.42)), box(0.66, 0.05, 0.62, red(), 0.03, (-0.34, -0.05, 0.02)), outline(diamond_pts(0.32, 0.32), 0.04, gold(), 0.01, loc=(-0.34, -0.09, 0.02))]
    o += [box(0.54 if i % 3 != 2 else 0.36, 0.02, 0.05, rose(), 0.008, (0.4 - (0 if i % 3 != 2 else 0.09), -0.055, 0.28 - i * 0.12)) for i in range(5)] + [box(1.34 if i != 3 else 0.8, 0.02, 0.05, rose(), 0.008, (0 if i != 3 else -0.27, -0.055, -0.44 - i * 0.12)) for i in range(4)]
    return group("newspaper", o, rot=(0, 0, 22), scale=0.98)


def scroll():
    """Papers: a list with ticks (used for 'nothing waiting' and forms)."""
    o = [outline(rrect(1.35, 1.8, 0.12), 0.1, rose(), 0.03, loc=(0.12, 0.1, -0.05), rot=(90, 8, 0)), outline(rrect(1.35, 1.8, 0.12), 0.1, white(), 0.03)]
    for i in range(3):
        z = 0.48 - i * 0.5; o.append(tube([(-0.44, -0.07, z), (-0.36, -0.07, z - 0.09), (-0.2, -0.07, z + 0.11)], 0.04, red() if i < 2 else gold(), smooth=False)); o.append(box(0.56, 0.03, 0.09, brown() if i == 0 else rose(), 0.03, (0.22, -0.06, z)))
    o.append(box(0.5, 0.16, 0.16, gold(), 0.05, (0, -0.02, 0.9)))
    return group("scroll", o, rot=(0, 0, 22))


def map3d():
    """A folded map with a pin."""
    o = []; w, H, amp = 0.56, 1.45, 0.17
    zf = lambda x: amp * (1 - abs(((x + 2 * w) / w) % 2 - 1) * 2) if True else 0
    def sheet(x0, x1, y0, y1, m, up=0.0, th=0.035):
        xs = sorted({x0, x1} | {k * w for k in range(-2, 3) if x0 < k * w < x1}); V = []; F = []
        for x in xs: V += [(x, y0, zf(x) + up), (x, y1, zf(x) + up), (x, y1, zf(x) + up - th), (x, y0, zf(x) + up - th)]
        for i in range(len(xs) - 1):
            a, b = i * 4, i * 4 + 4; F += [(a, b, b + 1, a + 1), (a + 3, a + 2, b + 2, b + 3), (a, a + 3, b + 3, b), (a + 1, b + 1, b + 2, a + 2)]
        n = (len(xs) - 1) * 4; F += [(0, 1, 2, 3), (n, n + 3, n + 2, n + 1)]; o.append(mesh(V, F, m, False, "sheet"))
    sheet(-2 * w, 2 * w, -H / 2, H / 2, cream(), 0, 0.05)
    sheet(-2 * w, -0.35, 0.12, H / 2, mat("#a9c08a", 0.6, 0, 0.1), 0.012, 0.012); sheet(0.25, 2 * w, -H / 2, -0.28, mat("#a9c08a", 0.6, 0, 0.1), 0.012, 0.012); sheet(-0.2, 0.18, 0.2, 0.5, mat("#c77b5d", 0.55, 0, 0.1), 0.05, 0.05); sheet(-0.95, -0.62, -0.5, -0.2, mat("#c77b5d", 0.55, 0, 0.1), 0.05, 0.05)
    o.append(tube([(x, y, zf(x) + 0.03) for x, y in smooth_line([(-1.05, -0.02), (-0.6, 0.02), (-0.2, -0.12), (0.2, 0.05), (0.62, 0.22)], 14)], 0.03, red(), smooth=False))
    p = pin(); p.scale = (0.56,) * 3; p.location = (0.62, 0.22, zf(0.62) + 0.64); p.rotation_euler = (math.radians(-56), 0, 0)
    return group("map3d", o + [p], rot=(56, 0, 12), loc=(0, 0, -0.3), scale=0.98)


def mark():
    """The KCMS K: a red tile, white strokes, the gold diamond."""
    P = lambda pts: [((x - 60.5) * 0.73 / 60, -(y - 60) * 0.73 / 60) for x, y in pts]
    o = [outline(rrect(2, 2, 26 / 60, 14), 0.34, red(), 0.09, 6)]
    for p in ([(14, 10), (39, 10), (39, 110), (14, 110)], [(74, 10), (107, 10), (79.5, 41), (63, 24.5)], [(74, 110), (107, 110), (79.5, 79), (63, 95.5)]): o.append(outline(P(p), 0.16, white(), 0.025, loc=(0, -0.2, 0)))
    o.append(outline(P([(63, 37.5), (85.5, 60), (63, 82.5), (44, 63.5), (44, 56.5)]), 0.22, gold(), 0.03, loc=(0, -0.23, 0)))
    return group("mark", o, rot=(0, 0, 20), scale=0.94)


def gem():
    """The gold diamond on its own."""
    a, h, t = 0.95, 0.95, 0.34; V = [(0, 0, h), (a, 0, 0), (0, 0, -h), (-a, 0, 0), (0, -t, 0), (0, t, 0)]
    k = 0.42; F = [(0, 4, 1), (1, 4, 2), (2, 4, 3), (3, 4, 0), (1, 5, 0), (2, 5, 1), (3, 5, 2), (0, 5, 3)]
    V2 = [(0, -t, h * k), (a * k, -t, 0), (0, -t, -h * k), (-a * k, -t, 0), (0, t, h * k), (a * k, t, 0), (0, t, -h * k), (-a * k, t, 0)] + V[:4]
    F2 = [(0, 3, 2, 1), (4, 5, 6, 7), (8, 0, 1, 9), (9, 1, 2, 10), (10, 2, 3, 11), (11, 3, 0, 8), (9, 5, 4, 8), (10, 6, 5, 9), (11, 7, 6, 10), (8, 4, 7, 11)]
    o = mesh(V2, F2, gold(), False, "gem"); bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free(); bevel(o, 0.025, 3, 10)
    return group("gem", [o], rot=(0, 0, 22))


PROPS = dict(art=palette, charity=charity, health=sprout, girls=gradcap, sport=football, science=flask, civics=ballot, explorer=compass, english=openbook,
             basketball=basketball, volleyball=volleyball, tabletennis=bat, chess=king, athletics=stopwatch,
             trophy=trophy, medal=medal, bell=bell, calendar=calendar, search=magnifier, lock=lock, pin=pin, chat=chat, megaphone=megaphone, camera=camera, clock=clock, list=scroll, map=map3d, mark=mark, gem=gem,
             mic=microphone, bulb=bulb, pencil=pencil, gear=gear, flame=flame, news=newspaper, heart=lambda: group("heart", [heartmesh(red(), 1.08, 0.46)], rot=(4, 0, 20)))


# ------------------------------------------------------------------ studio
def studio(samples=64, res=640, transparent=True, exposure=0.0):
    bpy.ops.wm.read_factory_settings(use_empty=True); _mats.clear()
    s = bpy.context.scene; s.render.engine = "CYCLES"; s.cycles.device = "CPU"; s.cycles.samples = samples; s.cycles.use_denoising = True; s.cycles.use_adaptive_sampling = True; s.cycles.adaptive_threshold = 0.02
    s.cycles.max_bounces = 6; s.cycles.diffuse_bounces = 3; s.cycles.glossy_bounces = 3; s.cycles.transparent_max_bounces = 10; s.cycles.caustics_reflective = s.cycles.caustics_refractive = False
    s.render.film_transparent = transparent; s.render.resolution_x = s.render.resolution_y = res; s.render.image_settings.file_format = "PNG"; s.render.image_settings.color_mode = "RGBA"
    s.view_settings.view_transform = "Khronos PBR Neutral"; s.view_settings.exposure = exposure; s.render.use_persistent_data = True
    w = bpy.data.worlds.new("w"); s.world = w; w.use_nodes = True; nt = w.node_tree; bg = nt.nodes["Background"]
    # soft light from above, darker from below: gives the gold something to reflect
    tc = nt.nodes.new("ShaderNodeTexCoord"); sep = nt.nodes.new("ShaderNodeSeparateXYZ"); ramp = nt.nodes.new("ShaderNodeValToRGB"); mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs[1].default_value = -1; mr.inputs[2].default_value = 1
    ramp.color_ramp.elements[0].color = (0.42, 0.24, 0.17, 1); ramp.color_ramp.elements[0].position = 0.12; ramp.color_ramp.elements[1].color = (1, 0.93, 0.86, 1); ramp.color_ramp.elements[1].position = 0.62
    nt.links.new(tc.outputs["Generated"], sep.inputs[0]); nt.links.new(sep.outputs[2], mr.inputs[0]); nt.links.new(mr.outputs[0], ramp.inputs[0]); nt.links.new(ramp.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = 0.62

    def area(loc, size, energy, color, target=(0, 0, 0)):
        L = bpy.data.lights.new("a", "AREA"); L.shape = "DISK"; L.size = size; L.energy = energy; L.color = color; o = bpy.data.objects.new("a", L); s.collection.objects.link(o); o.location = loc
        o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler(); return o
    area((-4.2, -4.8, 6), 3.6, 620, (1, 0.965, 0.92)); area((5.5, -4, 1.6), 4.5, 190, (1, 0.86, 0.84)); area((3.4, 4.6, 4.4), 2.6, 520, (1, 0.86, 0.66)); area((-4.5, 3.5, 1), 2.4, 160, (1, 0.7, 0.68))
    cam = bpy.data.cameras.new("c"); cam.lens = 85; cam.sensor_width = 36; o = bpy.data.objects.new("c", cam); s.collection.objects.link(o); o.location = (0, -7.4, 2.15); o.rotation_euler = (Vector((0, 0, 0)) - o.location).to_track_quat("-Z", "Y").to_euler(); s.camera = o
    return s
