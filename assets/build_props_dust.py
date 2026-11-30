"""Sandstone (dust-style town) props: cars, plank doors, awning, pots, wooden barrels, crate stack. Original models.

Run:  flatpak run --filesystem=home --command=blender org.blender.Blender -b --python /ABS/assets/build_props_dust.py -- [names]
"""
import bpy, bmesh, math, os, sys
from mathutils import Vector, Matrix

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "models")
PREV = os.path.join(ROOT, "assets", "preview")
os.makedirs(OUT, exist_ok=True); os.makedirs(PREV, exist_ok=True)
ONLY = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []

# ── helpers ──────────────────────────────────────────────────────────────────────────────────

MATS = {}
def mat(name, rgb, rough=.6, metal=0., emit=None, strength=0.):
    if name in MATS: return MATS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1); b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1); b.inputs["Emission Strength"].default_value = strength
    MATS[name] = m; return m

def srgb(h):
    h = h.lstrip("#"); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c)

GUNMETAL = lambda: mat("gunmetal", srgb("#2b2f33"), .42, .85)
STEEL    = lambda: mat("steel", srgb("#5a6066"), .35, .9)
BLACKPOLY= lambda: mat("polymer", srgb("#1d2023"), .7, 0)
TAN      = lambda: mat("tan_poly", srgb("#8a7556"), .75, 0)
WOOD     = lambda: mat("walnut", srgb("#6b3d22"), .5, 0)
GLOVE    = lambda: mat("glove", srgb("#2a2622"), .85, 0)
SLEEVE   = lambda: mat("sleeve", srgb("#4a4f3a"), .9, 0)
SKIN     = lambda: mat("skin", srgb("#b07a5b"), .7, 0)
GLASS    = lambda: mat("lens", srgb("#1b3240"), .05, .2)
BRASS    = lambda: mat("brass", srgb("#b08d3c"), .3, 1)

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True); MATS.clear()

def finish(o, m, bevel=0.0, smooth=False, segs=2):
    o.data.materials.clear(); o.data.materials.append(m)
    if bevel:
        b = o.modifiers.new("bevel", "BEVEL"); b.width = bevel; b.segments = segs; b.limit_method = "ANGLE"
        b.angle_limit = math.radians(35); b.harden_normals = False
    if smooth:
        bpy.context.view_layer.objects.active = o; o.select_set(True)
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40)); o.select_set(False)
    return o

def box(name, m, loc, size, bevel=.004, rot=(0, 0, 0), parent=None):
    bpy.ops.mesh.primitive_cube_add(location=loc, rotation=rot); o = bpy.context.object
    o.name = name; o.scale = (size[0] / 2, size[1] / 2, size[2] / 2)
    bpy.ops.object.transform_apply(scale=True)
    finish(o, m, bevel, smooth=True)
    if parent: o.parent = parent
    return o

def cyl(name, m, loc, r, depth, axis="Y", verts=16, bevel=.002, r2=None, parent=None):
    rot = {"X": (0, math.pi / 2, 0), "Y": (math.pi / 2, 0, 0), "Z": (0, 0, 0)}[axis]
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=loc, rotation=rot)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r2, depth=depth, location=loc, rotation=rot)
    o = bpy.context.object; o.name = name; bpy.ops.object.transform_apply(rotation=True)
    finish(o, m, bevel, smooth=True)
    if parent: o.parent = parent
    return o

def wedge(name, m, pts_xz, y0, y1, bevel=.003, parent=None):
    """Extrude a 2-D outline (in the XZ plane, Blender Z up) along Y — good for grips, stocks, magazines."""
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    a = [bm.verts.new((x, y0, z)) for x, z in pts_xz]; b = [bm.verts.new((x, y1, z)) for x, z in pts_xz]
    bm.faces.new(a); bm.faces.new(list(reversed(b)))
    n = len(pts_xz)
    for i in range(n):
        bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    finish(o, m, bevel, smooth=True)
    if parent: o.parent = parent
    return o

def profile(name, m, pts_yz, width, bevel=.003, parent=None, x=0.):
    """Side outline (Y forward, Z up) extruded across X: the usual way to model a gun's silhouette."""
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    a = [bm.verts.new((x - width / 2, y, z)) for y, z in pts_yz]; b = [bm.verts.new((x + width / 2, y, z)) for y, z in pts_yz]
    bm.faces.new(a); bm.faces.new(list(reversed(b)))
    n = len(pts_yz)
    for i in range(n):
        bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    finish(o, m, bevel, smooth=True)
    if parent: o.parent = parent
    return o

def empty(name, loc, parent=None):
    o = bpy.data.objects.new(name, None); o.location = loc; bpy.context.collection.objects.link(o)
    o.empty_display_size = .02
    if parent: o.parent = parent
    return o

def group(name, loc=(0, 0, 0)):
    return empty(name, loc)

def join_into(name, objs, parent=None):
    """Merge static pieces into one mesh (fewer draw calls in the browser); keeps materials per face."""
    objs = [o for o in objs if o.type == "MESH"]
    for o in objs:
        bpy.context.view_layer.objects.active = o
        for mod in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    keep = objs[0].parent
    for o in objs: o.parent = None
    bpy.ops.object.join(); j = bpy.context.object; j.name = name
    if parent or keep: j.parent = parent or keep
    return j

def footprint(o, hx, hy, hz):
    o["bx"], o["by"], o["bz"] = hx, hz, hy  # exported as three.js x/y/z half sizes


# ── Sandstone (dust-style town) props ───────────────────────────────────────────────────────

def car(name, burnt=False):
    """Boxy old sedan, length along Blender Y. ~4.4 x 1.8 x 1.4 m."""
    g = group(name)
    if burnt:
        paint = mat("wreck_paint", srgb("#3a2a22"), .95, .3); trim = mat("wreck_soot", srgb("#1a1714"), 1, .1)
        glass = mat("wreck_hole", srgb("#0c0b0a"), 1, 0); tyre = mat("wreck_rim", srgb("#4a3a30"), .9, .6)
        rust = mat("wreck_rust", srgb("#6e3518"), .95, .2)
    else:
        paint = mat("sedan_paint", srgb("#5f8384"), .7, .2); trim = mat("sedan_trim", srgb("#3a3631"), .5, .7)
        glass = mat("sedan_glass", srgb("#2a3a40"), .1, .3); tyre = mat("sedan_tyre", srgb("#1c1b1a"), .9, 0)
        rust = mat("sedan_rust", srgb("#7a4020"), .95, .2)
    L, W = 4.4, 1.8
    parts = []
    # lower body: side profile (Y forward, Z up) extruded across X
    body = [(-2.2, .32), (2.2, .32), (2.2, .62), (2.12, .8), (1.0, .86), (-1.6, .86), (-2.2, .82)]
    parts.append(profile("body", paint, body, W, .03))
    # cabin (greenhouse) with sloped glass
    cab = [(-1.3, .84), (.85, .84), (.45, 1.36), (-.95, 1.36)]
    parts.append(profile("cabin", paint, cab, W - .14, .02))
    # windows inset on each side and front/back
    for s in (1, -1):
        parts.append(profile(f"side_win{s}", glass, [(-1.15, .9), (.7, .9), (.38, 1.3), (-.9, 1.3)], .02, 0, x=s * (W - .14) / 2 + s * .005))
        parts.append(box(f"pillar{s}", paint, (s * (W - .14) / 2 + s * .012, -.25, 1.1), (.03, .1, .46), 0))
    parts.append(box("windshield", glass, (0, .665, 1.1), (W - .34, .03, .62), 0, rot=(math.radians(37.6), 0, 0)))
    parts.append(box("rear_win", glass, (0, -1.135, 1.1), (W - .34, .03, .6), 0, rot=(math.radians(-34), 0, 0)))
    # bumpers, grille, lights
    for y in (2.24, -2.24):
        parts.append(box("bumper", trim, (0, y, .4), (W + .04, .1, .14), .02))
    parts.append(box("grille", trim, (0, 2.205, .64), (.9, .02, .22), 0))
    for x in (.65, -.65):
        parts.append(cyl("headlight", trim if burnt else mat("lamp", srgb("#e8e0c0"), .2, .1), (x, 2.2, .66), .1, .04, "Y", 14, 0))
        parts.append(box("taillight", trim if burnt else mat("tail", srgb("#7a1a12"), .3), (x, -2.205, .7), (.3, .02, .12), 0))
    # rust patches / soot streaks
    for (y, z, sx, sz) in ((1.4, .5, .6, .2), (-1.7, .6, .5, .25), (.2, .4, .9, .12)):
        for s in (1, -1):
            parts.append(box("rust", rust, (s * (W / 2 + .004), y, z), (.01, sx, sz), 0))
    parts.append(box("hood_rust", rust, (.3, 1.6, .865), (.7, .5, .01), 0))
    # wheels (burnt: bare rims, sitting lower)
    wz = .3 if not burnt else .24
    for y in (1.35, -1.35):
        for s in (1, -1):
            parts.append(cyl("tyre", tyre, (s * (W / 2 - .12), y, wz), .32 if not burnt else .26, .24, "X", 18, .02))
            parts.append(cyl("hub", trim, (s * (W / 2 - .0), y, wz), .14, .03, "X", 12, 0))
    parts.append(box("under", trim, (0, 0, .25), (W - .3, L - .9, .1), 0))
    join_into(f"{name}_mesh", parts, g); footprint(g, W / 2, L / 2 + .04, .7)
    return g

def wood_door_open(name="wood_door_open"):
    """One heavy plank door leaf (1.6 x 3.2 m, 0.16 thick) with iron straps and studs; hinge edge at x=-0.8."""
    g = group(name)
    wood = mat("door_wood", srgb("#6e4a2a"), .85); dark = mat("door_wood_dark", srgb("#4d321c"), .9)
    iron = mat("door_iron", srgb("#2d2a27"), .55, .8)
    W, H, T = 1.6, 3.2, .16
    parts = []
    n = 7
    for i in range(n):
        x = -W / 2 + (i + .5) * W / n
        parts.append(box(f"plank{i}", wood if i % 2 else dark, (x, 0, H / 2), (W / n - .012, T, H - .02), .008))
    for z in (.45, H / 2, H - .45):
        for s in (1, -1):
            parts.append(box("strap", iron, (0, s * (T / 2 + .01), z), (W - .06, .02, .1), .004))
            for k in range(6):
                parts.append(cyl("stud", iron, (-W / 2 + .15 + k * (W - .3) / 5, s * (T / 2 + .022), z), .022, .015, "Y", 8, 0))
    for s in (1, -1):
        parts.append(box("brace", dark, (0, s * (T / 2 + .012), H * .48), (.12, .025, 2.4), .004, rot=(0, math.radians(30), 0)))
    parts.append(cyl("ring", iron, (W / 2 - .25, T / 2 + .06, 1.15), .07, .02, "Y", 14, 0))
    join_into(f"{name}_mesh", parts, g); footprint(g, W / 2, T / 2 + .03, H / 2)
    return g

def awning(name="awning"):
    """Striped cloth market awning on two poles; sits on top of its origin (place it with y ~ 2.4)."""
    g = group(name)
    a = mat("awning_red", srgb("#a8452c"), .95); b = mat("awning_cream", srgb("#e0cfa6"), .95)
    pole = mat("awning_pole", srgb("#5a4028"), .8)
    W, D = 3.0, 1.8
    parts = []
    n = 8
    for i in range(n):
        x = -W / 2 + (i + .5) * W / n
        parts.append(box(f"stripe{i}", a if i % 2 else b, (x, 0, .3), (W / n + .002, D + .08, .025), 0, rot=(math.radians(-16), 0, 0)))
        parts.append(box(f"valance{i}", a if i % 2 else b, (x, D / 2 + .03, .02), (W / n + .002, .02, .26), 0))
    parts.append(cyl("front", pole, (0, D / 2 * math.cos(math.radians(16)), .3 - D / 2 * math.sin(math.radians(16))), .035, W + .1, "X", 8, 0))
    parts.append(cyl("back", pole, (0, -D / 2, .55), .035, W + .1, "X", 8, 0))
    join_into(f"{name}_mesh", parts, g); footprint(g, W / 2, D / 2 + .05, .3)
    return g

def pot_large(name="pot_large"):
    g = group(name)
    clay = mat("pot_clay", srgb("#a8603a"), .9); rim = mat("pot_rim", srgb("#8a4a2a"), .9)
    parts = [cyl("base", clay, (0, 0, .08), .2, .16, "Z", 20, .01, r2=.3),
             cyl("belly", clay, (0, 0, .4), .3, .48, "Z", 24, .01, r2=.38),
             cyl("shoulder", clay, (0, 0, .76), .38, .22, "Z", 24, .01, r2=.2),
             cyl("neck", rim, (0, 0, .92), .2, .1, "Z", 20, .01),
             cyl("lip", rim, (0, 0, .985), .25, .05, "Z", 20, .01)]
    for z in (.5, .62):
        parts.append(cyl("band", rim, (0, 0, z), .375 if z < .6 else .39, .025, "Z", 24, 0))
    join_into(f"{name}_mesh", parts, g); footprint(g, .38, .38, .5)
    return g

def barrel_wood(name="barrel_wood"):
    g = group(name)
    w = mat("bw_wood", srgb("#7a5532"), .85); hoop = mat("bw_hoop", srgb("#2e2b28"), .6, .8)
    parts = [cyl("lower", w, (0, 0, .22), .27, .44, "Z", 20, .006, r2=.32),
             cyl("upper", w, (0, 0, .66), .32, .44, "Z", 20, .006, r2=.27),
             cyl("lid", mat("bw_lid", srgb("#5e3f22"), .9), (0, 0, .885), .25, .01, "Z", 20, 0)]
    for z, r in ((.06, .28), (.3, .315), (.6, .315), (.84, .28)):
        parts.append(cyl("hoop", hoop, (0, 0, z), r, .035, "Z", 20, 0))
    join_into(f"{name}_mesh", parts, g); footprint(g, .32, .32, .45)
    return g

def crate_stack(name="crate_stack"):
    """Two big plank boxes with a small one on top (the classic site cover), 2.2 x 1.1 x 1.9 m."""
    g = group(name)
    w = mat("cs_wood", srgb("#9a7444"), .85); d = mat("cs_frame", srgb("#634626"), .85)
    parts = []
    def wcrate(cx, cy, cz, s):
        parts.append(box("core", w, (cx, cy, cz + s / 2), (s * .97, s * .97, s * .97), .01))
        t = .08
        for x in (cx + s / 2 - t / 2, cx - s / 2 + t / 2):
            for y in (cy + s / 2 - t / 2, cy - s / 2 + t / 2):
                parts.append(box("post", d, (x, y, cz + s / 2), (t, t, s), .006))
        for z in (cz + t / 2, cz + s - t / 2):
            for y in (cy + s / 2 - t / 2, cy - s / 2 + t / 2):
                parts.append(box("bx", d, (cx, y, z), (s, t, t), .006))
            for x in (cx + s / 2 - t / 2, cx - s / 2 + t / 2):
                parts.append(box("by", d, (x, cy, z), (t, s, t), .006))
        for y in (cy + s / 2 + .004, cy - s / 2 - .004):
            parts.append(box("diag", d, (cx, y, cz + s / 2), (s * 1.2, .04, .09), .006, rot=(0, math.radians(45), 0)))
    wcrate(-.55, 0, 0, 1.1); wcrate(.55, 0, 0, 1.1); wcrate(-.4, 0, 1.1, .8)
    join_into(f"{name}_mesh", parts, g); footprint(g, 1.1, .55, .95)
    return g

BUILDS = {
    "car_sedan": lambda: car("car_sedan"), "car_wreck": lambda: car("car_wreck", True), "wood_door_open": wood_door_open,
    "awning": awning, "pot_large": pot_large, "barrel_wood": barrel_wood, "crate_stack": crate_stack,
}

def preview(name, is_weapon):
    sc = bpy.context.scene
    for o in list(bpy.data.objects):
        if o.type in ("CAMERA", "LIGHT"): bpy.data.objects.remove(o)
    objs = [o for o in bpy.data.objects if o.type == "MESH"]
    lo = Vector((min(v[i] for o in objs for v in (o.matrix_world @ Vector(c) for c in o.bound_box)) for i in range(3)))
    hi = Vector((max(v[i] for o in objs for v in (o.matrix_world @ Vector(c) for c in o.bound_box)) for i in range(3)))
    c = (lo + hi) / 2; r = (hi - lo).length
    bpy.ops.object.camera_add(location=c + Vector((r * 1.1, -r * .9, r * .55)) if not is_weapon else c + Vector((r * 1.25, r * .05, r * .3)))
    cam = bpy.context.object; sc.camera = cam
    cam.rotation_euler = (c - cam.location).to_track_quat("-Z", "Y").to_euler(); cam.data.lens = 50
    bpy.ops.object.light_add(type="SUN", rotation=(math.radians(50), math.radians(10), math.radians(-40))); bpy.context.object.data.energy = 3.5
    bpy.ops.object.light_add(type="AREA", location=c + Vector((-r, r, r))); a = bpy.context.object; a.data.energy = 120 * r * r; a.data.size = r
    w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
    w.node_tree.nodes["Background"].inputs["Color"].default_value = (.08, .085, .09, 1)
    sc.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items] else "BLENDER_EEVEE"
    sc.render.resolution_x, sc.render.resolution_y = 900, 560
    sc.render.filepath = os.path.join(PREV, name + ".png"); bpy.ops.render.render(write_still=True)

for name, fn in BUILDS.items():
    if ONLY and name not in ONLY: continue
    reset(); root = fn()
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, name + ".glb"), export_format="GLB", export_apply=True,
                              export_extras=True, export_yup=True, export_lights=False, export_cameras=False)
    is_w = False
    preview(name, is_w)

    print("BUILT", name)
print("DONE")
