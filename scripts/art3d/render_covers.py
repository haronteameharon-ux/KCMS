# One picture for each club: its objects on a sweep of the club's own colour.
import sys, time, math, bpy
sys.path.insert(0, "scripts/art3d")
import props
from props import *
W, H, SPP = int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]); OUT = sys.argv[1]; only = sys.argv[5:]

def stage(color, light=1.0):
    s = studio(SPP, 512, transparent=False); s.render.resolution_x, s.render.resolution_y = W, H
    m = bpy.data.materials.new("sweep"); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value = lin(color); b.inputs["Roughness"].default_value = 0.85
    prof = [(-30, 0), (4, 0)] + [(4 + 4 * math.sin(a), 4 - 4 * math.cos(a)) for a in np.linspace(0, math.pi / 2, 24)] + [(8, 30)]
    V = []; F = []
    for y, z in prof: V += [(-40, y, z), (40, y, z)]
    for i in range(len(prof) - 1): F.append((i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2))
    mesh(V, F, m, True, "sweep").location.z = -1.05
    c = s.camera; c.data.lens = 62; c.location = (0, -10.2, 2.7); c.rotation_euler = (Vector((0, 0.2, 0.05)) - c.location).to_track_quat("-Z", "Y").to_euler(); c.data.dof.use_dof = True; c.data.dof.focus_distance = 10.1; c.data.dof.aperture_fstop = 1.1
    s.world.node_tree.nodes["Background"].inputs[1].default_value = 0.5 * light
    return s
def add(fn, x, y, scale=1.0, z=None, rot=None, floor=True):
    e = fn(); e.scale = tuple(v * scale for v in e.scale); e.location = (x, y, e.location.z * scale if z is None else z)
    if rot is not None: e.rotation_euler = [math.radians(a) for a in rot]
    if floor:
        bpy.context.view_layer.update(); lo = min((o.matrix_world @ Vector(c)).z for o in e.children_recursive for c in o.bound_box if o.type != "EMPTY"); e.location.z += -1.05 - lo + (0 if z is None else z)
    return e
ruby = lambda: gem()
def dots(m, spots):
    for x, y, r in spots: ball(r, m(), (x, y, -1.05 + r))
def sport():
    s = stage("#8a4a33"); add(football, 0.1, -0.9, 1.0); add(basketball, -2.05, 0.7, 1.05); add(volleyball, 2.15, 0.5, 0.95); add(trophy, 0.55, 2.0, 1.45); add(bat, -3.9, 1.6, 1.0, rot=(0, 14, 10)); add(stopwatch, 3.9, 1.5, 0.95); return s
def art():
    s = stage("#b3142a"); add(palette, -0.2, -0.4, 1.35, rot=(-12, 0, 4)); add(camera, 2.45, 0.6, 1.0); add(microphone, -2.6, 0.5, 1.1); add(newspaper, 0.9, 2.3, 1.3); add(pencil, -1.4, 2.2, 1.35); dots(gold, [(1.4, -1.6, 0.16), (-1.8, -1.5, 0.12)]); dots(white, [(3.4, -0.8, 0.13)]); return s
def charity_():
    s = stage("#d4ad62"); add(charity, 0, -0.3, 1.35); add(sprout, 2.5, 0.8, 0.95); add(openbook, -2.6, 0.5, 1.05); add(heartobj, 1.3, 1.9, 0.8, z=1.2, floor=False); add(heartobj, -1.2, 2.2, 0.55, z=1.7, floor=False); dots(red, [(-1.5, -1.6, 0.13), (1.7, -1.5, 0.16)]); return s
heartobj = PROPS["heart"]
def health():
    s = stage("#e8cdb5"); add(sprout, 0, -0.5, 1.35); add(sprout, 2.35, 0.8, 0.95, rot=(0, 0, 50)); add(sprout, -2.3, 0.9, 0.85, rot=(0, 0, -30)); add(gear, -3.7, 2.0, 1.1); add(pin, 3.9, 1.9, 1.15); dots(red, [(1.3, -1.6, 0.13)]); dots(gold, [(-1.4, -1.5, 0.16)]); return s
def girls():
    s = stage("#e9b9bd"); add(openbook, -0.1, -0.5, 1.2, rot=(16, 0, 6)); add(gradcap, 0.15, 0.4, 1.35, z=0.95, floor=False); add(medal, 2.5, 0.6, 1.15); add(bulb, -2.5, 0.8, 1.1); add(heartobj, 3.7, 1.9, 0.8); dots(gold, [(1.5, -1.6, 0.14), (-1.6, -1.5, 0.12)]); return s
def science():
    s = stage("#7a1220"); add(flask, -0.1, -0.5, 1.35); add(gear, 2.35, 0.5, 1.15); add(bulb, -2.35, 0.6, 1.15); add(magnifier, 3.9, 1.8, 1.1); add(flask, -4.0, 1.9, 0.8); dots(gold, [(1.3, -1.6, 0.15)]); dots(rose, [(-1.4, -1.5, 0.12)]); return s
def civics():
    s = stage("#e2c48e"); add(ballot, 0, -0.4, 1.35); add(megaphone, -2.7, 0.6, 1.2); add(microphone, 2.6, 0.7, 1.1); add(newspaper, 1.7, 2.4, 1.3); add(chat, -1.6, 2.3, 1.15, z=0.6); dots(red, [(1.6, -1.6, 0.14)]); dots(brown, [(-1.5, -1.5, 0.12)]); return s
def explorer():
    s = stage("#8f5f3f"); add(map3d, -0.1, -0.2, 1.5, rot=(22, 0, 8)); add(compass, 2.7, 0.2, 1.05); add(magnifier, -2.75, 0.4, 1.1); add(camera, 1.2, 2.3, 1.05); add(sprout, -1.5, 2.3, 0.95); dots(gold, [(1.5, -1.7, 0.15)]); return s
def english():
    s = stage("#d98088"); add(openbook, 0, -0.4, 1.5, rot=(30, 0, 8)); add(pencil, 2.7, 0.4, 1.15); add(chat, -2.6, 0.6, 1.15, z=0.35); add(microphone, 1.4, 2.2, 1.0); add(bulb, -1.3, 2.2, 1.05); dots(white, [(1.6, -1.6, 0.14)]); dots(red, [(-1.7, -1.5, 0.13)]); return s
S = dict(sport=sport, art=art, charity=charity_, health=health, girls=girls, science=science, civics=civics, explorer=explorer, english=english)
for n, f in S.items():
    if only and n not in only: continue
    t = time.time(); s = f(); s.render.image_settings.color_mode = "RGB"; s.render.filepath = f"{OUT}/{n}.png"; bpy.ops.render.render(write_still=True); print("OK", n, round(time.time() - t, 1), flush=True)
