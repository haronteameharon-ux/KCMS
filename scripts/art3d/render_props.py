import sys, time, bpy
sys.path.insert(0, "scripts/art3d")
import props
out, res, spp = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]); names = sys.argv[4:] or list(props.PROPS)
for n in names:
    t = time.time(); s = props.studio(spp, res)
    try: props.PROPS[n]()
    except Exception as e:
        import traceback; print("FAIL", n); traceback.print_exc(); continue
    s.render.filepath = f"{out}/{n}.png"; bpy.ops.render.render(write_still=True); print("OK", n, round(time.time() - t, 1), flush=True)
