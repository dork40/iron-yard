"""Iron Yard assets: weapons (with first-person arms) and map props, exported as .glb for three.js.

Run:  flatpak run --filesystem=home --command=blender org.blender.Blender -b --python $PWD/assets/build_assets.py
Out:  public/models/*.glb  +  assets/preview/*.png

Conventions
  * meters, Y-up after export (Blender Z-up is converted by the glTF exporter)
  * weapons point down -Y in Blender (= -Z in three.js, the camera's forward); grip at the origin
  * named nodes the game animates: "slide" (kicks back), "mag" (drops on reload), "muzzle" (empty: flash point),
    "sight" (empty: where the eye goes when aiming down sights), "arms"
  * props sit on the ground at the origin; their footprint is exported as custom props bx/by/bz (half sizes)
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

def limb(name, m, a, b, r1, r2, verts=12):
    """Tapered cylinder from point a to point b (a forearm, a sleeve)."""
    a, b = Vector(a), Vector(b); d = b - a
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=d.length, location=(a + b) / 2)
    o = bpy.context.object; o.name = name
    o.rotation_euler = Vector((0, 0, 1)).rotation_difference(d).to_euler()
    bpy.ops.object.transform_apply(rotation=True)
    return finish(o, m, .004, smooth=True)

def arms(gun_root, grip, fore, sleeve_len=.34):
    """Gloved hands wrapped around the grip and the handguard, forearms running back to the camera.
    Camera sits at about (-0.1, +0.5, +0.15) from the grip in gun space, so forearms aim there, a bit down/out."""
    root = empty("arms", (0, 0, 0), gun_root)
    parts = []
    def hand(at, side, support):
        x, y, z = Vector(at)
        # palm wraps the grip: a rounded block hugging the side, knuckle row in front, thumb on top/side
        parts.append(box(f"palm_{side}", GLOVE(), (x + side * .024, y + .005, z), (.026, .075, .085), .01))
        parts.append(box(f"palm2_{side}", GLOVE(), (x - side * .024, y + .005, z), (.022, .07, .08), .01))
        parts.append(box(f"knuckles_{side}", GLOVE(), (x, y - .035, z - .005), (.07, .03, .075), .012))
        parts.append(box(f"thumb_{side}", GLOVE(), (x - side * .03, y + .01, z + .045), (.02, .06, .02), .008))
        if not support:  # trigger finger along the frame
            parts.append(box(f"index_{side}", GLOVE(), (x + side * .022, y - .06, z + .035), (.016, .06, .016), .006))
        wrist = Vector((x + side * .03, y + .055, z - .025))
        elbow = wrist + Vector((side * (.16 if support else .1), sleeve_len, -.17 if support else -.12))
        parts.append(limb(f"wrist_{side}", GLOVE(), wrist + Vector((0, -.02, .0)), wrist + Vector((0, .03, -.01)), .038, .04))
        parts.append(limb(f"forearm_{side}", SLEEVE(), wrist + Vector((0, .02, -.005)), elbow, .043, .058))
        parts.append(limb(f"cuffroll_{side}", SLEEVE(), wrist + Vector((0, .02, -.005)), wrist + Vector((0, .05, -.012)), .05, .05))
    hand(grip, 1, False); hand(fore, -1, True)
    join_into("arms_mesh", parts, root)
    return root

def viewmodel_preview(name, g):
    """Render the gun from the player's eye, like the game does."""
    sc = bpy.context.scene
    bpy.ops.object.camera_add(location=(-.12, .52, .16)); cam = bpy.context.object; sc.camera = cam
    cam.rotation_euler = (math.radians(90 - 8), 0, math.pi); cam.data.lens = 22
    sc.render.filepath = os.path.join(PREV, name + "_fp.png"); bpy.ops.render.render(write_still=True)

# ── weapons ──────────────────────────────────────────────────────────────────────────────────

def pistol():
    g = group("pistol")
    frame = profile("frame", BLACKPOLY(), [(-.09, -.005), (.08, -.005), (.085, -.03), (.03, -.032), (.02, -.04),
                                             (-.01, -.04), (-.015, -.03), (-.06, -.03), (-.09, -.02)], .028, .003, g)
    grip = profile("grip", BLACKPOLY(), [(.03, -.03), (-.005, -.03), (-.035, -.135), (.012, -.14), (.045, -.03)], .03, .004, g)
    guard = profile("guard", BLACKPOLY(), [(-.005, -.032), (-.045, -.032), (-.05, -.06), (-.01, -.07), (-.004, -.06), (-.035, -.058), (-.032, -.04), (-.005, -.04)], .012, .002, g)
    slide = profile("slide", GUNMETAL(), [(-.105, -.004), (.085, -.004), (.088, .03), (-.1, .03), (-.108, .02)], .03, .003, g)
    slide.name = "slide"
    for i in range(6):  # rear cocking serrations
        box(f"serr{i}", STEEL(), (.0155, .05 + i * .006, .013), (.002, .0025, .026), 0, parent=slide)
    cyl("barrel_tip", STEEL(), (0, -.104, .013), .006, .006, "Y", 12, 0, parent=slide)
    box("rear_sight", BLACKPOLY(), (0, .078, .034), (.022, .008, .008), .001, parent=slide)
    box("front_sight", BLACKPOLY(), (0, -.095, .034), (.006, .006, .008), .001, parent=slide)
    mag = profile("mag", GUNMETAL(), [(.022, -.035), (-.004, -.035), (-.03, -.14), (-.012, -.15), (.012, -.15), (.03, -.135)], .022, .002, g)
    mag.name = "mag"
    box("trigger", STEEL(), (0, -.025, -.05), (.006, .006, .02), .001, parent=g)
    empty("muzzle", (0, -.112, .013), g); empty("sight", (0, .02, .045), g)
    arms(g, grip=(.0, .0, -.075), fore=(.0, .01, -.09), sleeve_len=.36)
    return g

def rifle(kind):
    """kind: 'ak' (wood furniture, curved mag) | 'm4' (black, rail, straight mag)"""
    g = group(kind)
    wood = WOOD() if kind == "ak" else BLACKPOLY()
    body = GUNMETAL() if kind == "ak" else mat("m4_receiver", srgb("#33373b"), .5, .7)
    # receiver
    if kind == "ak":
        profile("receiver", body, [(-.18, -.02), (.12, -.02), (.13, .035), (-.17, .045), (-.19, .03)], .045, .003, g)
        profile("dustcover", STEEL(), [(-.15, .045), (.11, .035), (.12, .05), (-.14, .062)], .04, .004, g)
    else:
        profile("lower", body, [(-.1, -.03), (.1, -.03), (.11, .0), (-.11, .0)], .042, .003, g)
        profile("upper", body, [(-.18, .0), (.12, .0), (.12, .05), (-.18, .05)], .044, .003, g)
        for i in range(14):  # picatinny rail
            box(f"rail{i}", BLACKPOLY(), (0, -.15 + i * .02, .056), (.024, .01, .008), .0008, parent=g)
        box("carry", BLACKPOLY(), (0, .05, .07), (.03, .05, .03), .003, parent=g)
    # barrel + gas tube
    cyl("barrel", STEEL(), (0, -.42, .02), .011, .5, "Y", 14, .001, parent=g)
    if kind == "ak":
        cyl("gas", STEEL(), (0, -.33, .045), .011, .26, "Y", 12, .001, parent=g)
        cyl("brake", GUNMETAL(), (0, -.68, .02), .016, .05, "Y", 12, .002, parent=g)
        box("front_post", GUNMETAL(), (0, -.62, .05), (.012, .02, .05), .002, parent=g)
        box("rear_leaf", GUNMETAL(), (0, -.12, .06), (.03, .04, .015), .002, parent=g)
        profile("handguard_lo", wood, [(-.19, -.03), (-.43, -.02), (-.43, .03), (-.19, .03)], .05, .006, g)
        profile("handguard_hi", wood, [(-.19, .036), (-.36, .036), (-.36, .06), (-.19, .062)], .036, .006, g)
        profile("stock", wood, [(.13, -.02), (.42, -.09), (.44, -.07), (.44, .04), (.4, .045), (.13, .04)], .042, .008, g)
        box("buttplate", BLACKPOLY(), (0, .445, -.02), (.044, .01, .13), .002, parent=g)
    else:
        cyl("flash_hider", GUNMETAL(), (0, -.69, .02), .014, .06, "Y", 10, .002, parent=g)
        box("front_sight", BLACKPOLY(), (0, -.5, .07), (.016, .025, .07), .003, parent=g)
        cyl("handguard", BLACKPOLY(), (0, -.3, .02), .028, .26, "Y", 18, .002, parent=g)
        for i in range(8):
            box(f"vent{i}", mat("vent", srgb("#0f1112"), .9), (0, -.19 - i * .028, .046), (.03, .01, .004), 0, parent=g)
        cyl("buffer", BLACKPOLY(), (0, .18, .01), .016, .14, "Y", 12, .001, parent=g)
        profile("stock", BLACKPOLY(), [(.2, -.06), (.36, -.07), (.37, .05), (.22, .04), (.2, .02)], .04, .006, g)
    # grip, trigger guard, magazine, charging handle
    profile("grip", wood if kind == "ak" else BLACKPOLY(), [(.03, -.02), (.065, -.02), (.09, -.13), (.06, -.135), (.035, -.04)], .032, .004, g)
    profile("guard", body, [(-.02, -.03), (.035, -.03), (.035, -.07), (-.02, -.07), (-.02, -.064), (.03, -.064), (.03, -.036), (-.02, -.036)], .012, .001, g)
    if kind == "ak":
        mag = profile("mag", mat("ak_mag", srgb("#6e3e1d"), .55), [(-.07, -.02), (-.01, -.02), (.0, -.09), (-.03, -.2), (-.075, -.22), (-.085, -.19), (-.065, -.09)], .036, .004, g)
        box("handle", STEEL(), (.03, -.08, .05), (.03, .015, .015), .003, parent=g)
    else:
        mag = profile("mag", mat("m4_mag", srgb("#3a3d40"), .55, .5), [(-.07, -.03), (-.02, -.03), (-.02, -.17), (-.035, -.21), (-.085, -.205), (-.07, -.16)], .03, .003, g)
        box("handle", BLACKPOLY(), (0, .12, .05), (.04, .02, .012), .002, parent=g)
    mag.name = "mag"
    # the bolt carrier / charging handle is the moving "slide"
    sl = box("slide", STEEL(), (.026, -.06, .03), (.01, .07, .02), .002, parent=g)
    empty("muzzle", (0, -.72, .02), g)
    empty("sight", (0, .0, .085 if kind == "ak" else .11), g)
    arms(g, grip=(.0, .06, -.07), fore=(.0, -.32, -.01), sleeve_len=.4)
    return g

def smg():
    g = group("smg")
    profile("receiver", BLACKPOLY(), [(-.16, -.02), (.12, -.02), (.12, .045), (-.16, .045)], .046, .006, g)
    box("top", GUNMETAL(), (0, -.02, .05), (.03, .26, .012), .002, parent=g)
    cyl("barrel", STEEL(), (0, -.21, .015), .01, .12, "Y", 12, .001, parent=g)
    cyl("shroud", BLACKPOLY(), (0, -.19, .015), .022, .07, "Y", 14, .003, parent=g)
    profile("grip", BLACKPOLY(), [(.02, -.02), (.06, -.02), (.08, -.12), (.05, -.125), (.03, -.03)], .03, .004, g)
    profile("fore", BLACKPOLY(), [(-.07, -.02), (-.11, -.02), (-.115, -.1), (-.09, -.105), (-.075, -.03)], .028, .004, g)
    mag = profile("mag", GUNMETAL(), [(-.03, -.02), (.0, -.02), (.0, -.18), (-.03, -.18)], .026, .002, g); mag.name = "mag"
    profile("stock_arm", GUNMETAL(), [(.12, .0), (.3, -.02), (.3, -.005), (.12, .02)], .012, .002, g, x=.018)
    profile("stock_arm2", GUNMETAL(), [(.12, .0), (.3, -.02), (.3, -.005), (.12, .02)], .012, .002, g, x=-.018)
    box("butt", BLACKPOLY(), (0, .31, -.03), (.05, .02, .09), .004, parent=g)
    box("rear_sight", BLACKPOLY(), (0, .09, .07), (.03, .015, .03), .002, parent=g)
    box("front_sight", BLACKPOLY(), (0, -.15, .07), (.012, .012, .03), .002, parent=g)
    sl = box("slide", STEEL(), (-.026, -.07, .03), (.01, .03, .014), .002, parent=g)
    empty("muzzle", (0, -.27, .015), g); empty("sight", (0, .02, .088), g)
    arms(g, grip=(.0, .05, -.07), fore=(.0, -.095, -.065), sleeve_len=.36)
    return g

def sniper():
    g = group("sniper")
    stock_mat = mat("od_stock", srgb("#4b5137"), .8)
    profile("stock", stock_mat, [(-.3, -.03), (.06, -.03), (.08, -.12), (.12, -.13), (.17, -.04), (.42, -.08), (.44, .04), (.18, .035), (-.3, .03)], .05, .008, g)
    profile("receiver", GUNMETAL(), [(-.16, .03), (.15, .03), (.15, .07), (-.16, .07)], .036, .004, g)
    cyl("barrel", GUNMETAL(), (0, -.6, .05), .013, .62, "Y", 16, .001, r2=.011, parent=g)
    cyl("brake", GUNMETAL(), (0, -.93, .05), .018, .07, "Y", 12, .002, parent=g)
    for i in range(3): box(f"port{i}", mat("vent", srgb("#0f1112"), .9), (0, -.91 - i * .02, .05), (.04, .008, .012), 0, parent=g)
    # scope
    cyl("scope", BLACKPOLY(), (0, -.02, .135), .022, .3, "Y", 20, .002, parent=g)
    cyl("bell_f", BLACKPOLY(), (0, -.2, .135), .03, .08, "Y", 20, .002, r2=.022, parent=g)
    cyl("bell_r", BLACKPOLY(), (0, .15, .135), .027, .05, "Y", 20, .002, parent=g)
    cyl("turret", BLACKPOLY(), (0, -.02, .165), .013, .03, "Z", 14, .002, parent=g)
    cyl("lens", GLASS(), (0, -.241, .135), .027, .003, "Y", 20, 0, parent=g)
    for y in (-.08, .06): box(f"ring{y}", GUNMETAL(), (0, y, .1), (.03, .02, .05), .003, parent=g)
    bolt = cyl("slide", STEEL(), (.03, .1, .055), .007, .05, "X", 10, .001, parent=g)
    cyl("knob", STEEL(), (.06, .1, .055), .012, .012, "X", 12, .002, parent=bolt)
    mag = box("mag", GUNMETAL(), (0, -.06, -.05), (.03, .08, .06), .003, parent=g); mag.name = "mag"
    profile("guard", GUNMETAL(), [(.0, -.03), (.06, -.03), (.06, -.07), (.0, -.07), (.0, -.064), (.055, -.064), (.055, -.036), (.0, -.036)], .012, .001, g)
    for s in (1, -1):  # folded bipod legs
        cyl(f"bipod{s}", GUNMETAL(), (s * .012, -.42, .0), .006, .2, "Y", 8, .001, parent=g)
    empty("muzzle", (0, -.97, .05), g); empty("sight", (0, .2, .135), g)
    arms(g, grip=(.0, .1, -.08), fore=(.0, -.25, -.03), sleeve_len=.4)
    return g

# ── props ────────────────────────────────────────────────────────────────────────────────────

def footprint(o, hx, hy, hz):
    o["bx"], o["by"], o["bz"] = hx, hz, hy  # exported as three.js x/y/z half sizes

def container(color, name):
    g = group(name)
    m = mat(f"container_{name}", srgb(color), .55, .35)
    dark = mat(f"container_{name}_dark", tuple(c * .55 for c in srgb(color)), .6, .3)
    L, W, H = 6.06, 2.44, 2.59
    parts = [box("shell", m, (0, 0, H / 2), (W, L, H), .02)]
    # corrugation: vertical ribs on the long sides, roof ribs
    for i in range(30):
        y = -L / 2 + .15 + i * (L - .3) / 29
        for s in (1, -1):
            parts.append(box(f"rib{i}{s}", m, (s * (W / 2 + .02), y, H / 2), (.04, .08, H - .25), .01))
    for i in range(12):
        parts.append(box(f"roof{i}", m, (0, -L / 2 + .3 + i * .5, H + .015), (W - .2, .2, .03), .01))
    # corner castings, rails, doors with locking bars
    for x in (W / 2 - .09, -W / 2 + .09):
        for y in (L / 2 - .09, -L / 2 + .09):
            for z in (.09, H - .09):
                parts.append(box("corner", dark, (x, y, z), (.2, .2, .2), .01))
    for z in (.06, H - .06):
        for x in (W / 2, -W / 2):
            parts.append(box("rail", dark, (x, 0, z), (.08, L - .2, .12), .01))
    for x in (-.55, -.2, .2, .55):
        parts.append(cyl("lockbar", STEEL(), (x, L / 2 + .04, H / 2), .022, H - .3, "Z", 8, .002))
        for z in (.7, H - .7):
            parts.append(box("cam", STEEL(), (x, L / 2 + .06, z), (.08, .04, .1), .006))
    parts.append(box("door_seam", dark, (0, L / 2 + .012, H / 2), (.03, .02, H - .2), .002))
    j = join_into(f"{name}_mesh", parts, g); footprint(g, W / 2, L / 2, H / 2)
    return g

def crate(name="crate", size=1.2):
    g = group(name); s = size
    w = mat("crate_wood", srgb("#8a6a3f"), .85); d = mat("crate_frame", srgb("#5e4527"), .85)
    parts = [box("core", w, (0, 0, s / 2), (s * .96, s * .96, s * .96), .01)]
    # planks hint: grooves via thin dark strips
    for i in range(1, 5):
        z = s * i / 5
        for (x, y, sx, sy) in ((0, s / 2 - .005, s * .9, .02), (0, -s / 2 + .005, s * .9, .02), (s / 2 - .005, 0, .02, s * .9), (-s / 2 + .005, 0, .02, s * .9)):
            parts.append(box("groove", d, (x, y, z), (sx, sy, .012), 0))
    # frame edges + diagonal braces
    t = .09
    for x in (s / 2 - t / 2, -s / 2 + t / 2):
        for y in (s / 2 - t / 2, -s / 2 + t / 2):
            parts.append(box("post", d, (x, y, s / 2), (t, t, s), .01))
    for z in (t / 2, s - t / 2):
        for x in (s / 2 - t / 2, -s / 2 + t / 2):
            parts.append(box("beamy", d, (x, 0, z), (t, s, t), .01))
        for y in (s / 2 - t / 2, -s / 2 + t / 2):
            parts.append(box("beamx", d, (0, y, z), (s, t, t), .01))
    for y in (s / 2 + .005, -s / 2 - .005):
        parts.append(box("brace", d, (0, y, s / 2), (s * 1.18, .05, .1), .008, rot=(0, math.radians(45), 0)))
    for x in (s / 2 + .005, -s / 2 - .005):
        parts.append(box("brace", d, (x, 0, s / 2), (.05, s * 1.18, .1), .008, rot=(math.radians(-45), 0, 0)))
    join_into(f"{name}_mesh", parts, g); footprint(g, s / 2, s / 2, s / 2)
    return g

def barrel(name, color):
    g = group(name); m = mat(f"barrel_{name}", srgb(color), .5, .45)
    r, h = .3, .88
    parts = [cyl("body", m, (0, 0, h / 2), r, h, "Z", 24, .01)]
    for z in (.03, h * .33, h * .66, h - .03):
        parts.append(cyl("hoop", m, (0, 0, z), r + .012, .03, "Z", 24, .004))
    parts.append(cyl("lid", mat("barrel_lid", srgb("#3b3f42"), .6, .6), (0, 0, h - .004), r - .02, .01, "Z", 24, 0))
    parts.append(cyl("bung", STEEL(), (.15, 0, h + .006), .03, .02, "Z", 10, .002))
    join_into(f"{name}_mesh", parts, g); footprint(g, r, r, h / 2)
    return g

def barrier(name="barrier"):
    """Concrete jersey barrier."""
    g = group(name); c = mat("concrete_barrier", srgb("#9a968c"), .95)
    stripe = mat("hazard", srgb("#d9a521"), .7)
    L = 3.0
    pts = [(-.3, 0), (.3, 0), (.3, .08), (.14, .3), (.1, .81), (-.1, .81), (-.14, .3), (-.3, .08)]
    body = wedge("body", c, pts, -L / 2, L / 2, .015, g)
    parts = [body]
    for i, y in enumerate((-1.1, -.4, .3, 1.0)):
        parts.append(box("stripe", stripe, (0, y, .66), (.21, .28, .12), .004, rot=(math.radians(25), 0, 0)))
    for y in (-L / 2 + .4, L / 2 - .4):
        parts.append(box("slot", mat("slot_dark", srgb("#3c3a36"), 1), (0, y, .05), (.62, .25, .1), 0))
    join_into(f"{name}_mesh", parts, g); footprint(g, .3, L / 2, .405)
    return g

def sandbags(name="sandbags"):
    g = group(name); m = mat("burlap", srgb("#9c8a62"), 1)
    parts = []
    L = 2.4
    for row in range(3):
        n = 5 - (row == 2)
        for i in range(n):
            y = -L / 2 + .28 + i * .47 + (.23 if row % 2 else 0)
            if row == 2: y += .0
            bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=1, location=(0, y, .12 + row * .21))
            o = bpy.context.object; o.scale = (.34, .26, .125); bpy.ops.object.transform_apply(scale=True)
            o.rotation_euler.z = math.radians((i * 37 + row * 11) % 9 - 4)
            finish(o, m, 0, smooth=True); parts.append(o)
    join_into(f"{name}_mesh", parts, g); footprint(g, .36, L / 2, .36)
    return g

def pallet_stack(name="pallets"):
    g = group(name); w = mat("pallet", srgb("#a88a5c"), .9); f = mat("film", srgb("#cfd6da"), .35)
    parts = []
    for p in range(3):
        z0 = p * .16
        for i in range(7): parts.append(box("slat", w, (0, -.5 + i * .166, z0 + .14), (1.2, .1, .022), .003))
        for x in (-.55, 0, .55): parts.append(box("block", w, (x, 0, z0 + .07), (.1, 1.0, .1), .005))
    parts.append(box("load", f, (0, 0, .48 + .45), (1.1, .95, .9), .03))
    for x in (-.25, .25): parts.append(box("strap", mat("strap", srgb("#2d4f8a"), .6), (x, 0, .93), (.03, .97, .92), .002))
    join_into(f"{name}_mesh", parts, g); footprint(g, .6, .5, .7)
    return g

def light_pole(name="lightpole"):
    g = group(name); m = mat("pole", srgb("#4a4e52"), .5, .7)
    lamp = mat("lamp_glow", (1, .85, .6), .3, 0, (1, .82, .55), 8)
    parts = [cyl("pole", m, (0, 0, 3.5), .09, 7, "Z", 12, .004, r2=.065),
             box("base", mat("plinth", srgb("#7d7a73"), .95), (0, 0, .2), (.5, .5, .4), .02),
             box("arm", m, (0, -.7, 6.95), (.08, 1.5, .08), .01),
             box("head", m, (0, -1.4, 6.9), (.35, .6, .14), .02),
             box("lamp", lamp, (0, -1.4, 6.82), (.28, .5, .02), 0)]
    j = join_into(f"{name}_mesh", parts, g); empty("light", (0, -1.4, 6.7), g); footprint(g, .25, .25, 3.5)
    return g

def crane(name="crane"):
    """Gantry crane spanning a lane: two legs, a box girder, a hoist with hook. Legs are solid, beam is overhead."""
    g = group(name); y_ = mat("crane_yellow", srgb("#d49a1f"), .55, .3); d = mat("crane_dark", srgb("#2b2d2f"), .6, .5)
    span, h = 14, 8
    parts = []
    for x in (-span / 2, span / 2):
        parts += [box("leg", y_, (x, -1.2, h / 2), (.5, .5, h), .02), box("leg", y_, (x, 1.2, h / 2), (.5, .5, h), .02),
                  box("brace", y_, (x, 0, h * .55), (.3, 2.6, .3), .02), box("foot", d, (x, 0, .25), (.9, 3.2, .5), .03)]
        parts.append(box("diag", y_, (x, 0, h * .3), (.2, 3.4, .2), .01, rot=(math.radians(52), 0, 0)))
    parts += [box("girder", y_, (0, 0, h + .5), (span + .6, 1.2, 1.0), .03),
              box("walk", d, (0, .8, h + .1), (span, .5, .06), .005)]
    for i in range(int(span / .9)):  # hazard stripes on the girder ends
        pass
    hoist = box("hoist", d, (2.0, 0, h - .2), (1.2, 1.0, .7), .03); parts.append(hoist)
    for s in (-.15, .15): parts.append(cyl("cable", STEEL(), (2.0 + s, 0, h - 2.2), .015, 3.4, "Z", 6, 0))
    parts.append(box("block", y_, (2.0, 0, h - 4.0), (.6, .3, .5), .03))
    parts.append(cyl("hook", STEEL(), (2.0, 0, h - 4.45), .08, .4, "Z", 10, .01))
    join_into(f"{name}_mesh", parts, g); footprint(g, span / 2 + .3, 1.6, h / 2)
    return g

def catwalk(name="catwalk"):
    """Raised walkway with a ramp: playable high ground. Footprint covers deck + ramp."""
    g = group(name); m = mat("grate", srgb("#3c4146"), .5, .7); rail = mat("rail_yellow", srgb("#d6a92a"), .5, .3)
    L, W, H = 8, 2.2, 2.2
    parts = [box("deck", m, (0, 0, H), (W, L, .12), .01)]
    for x in (-W / 2 + .12, W / 2 - .12):
        for y in (-L / 2 + .2, 0, L / 2 - .2):
            parts.append(box("post", m, (x, y, H / 2), (.16, .16, H), .01))
    for x in (W / 2 - .03,):
        for z in (H + .55, H + 1.05):
            parts.append(box("hand", rail, (x, 0, z), (.05, L, .05), .006))
        for y in range(9):
            parts.append(box("stanchion", rail, (x, -L / 2 + y * L / 8, H + .55), (.05, .05, 1.1), .004))
    join_into(f"{name}_mesh", parts, g); footprint(g, W / 2, L / 2, H / 2)
    return g

def stairs(name="stairs"):
    g = group(name); m = mat("grate", srgb("#3c4146"), .5, .7); rail = mat("rail_yellow", srgb("#d6a92a"), .5, .3)
    W, run, rise = 1.4, 3.6, 2.2; n = 10
    parts = []
    for i in range(n):
        parts.append(box("step", m, (0, -run / 2 + (i + .5) * run / n, (i + 1) * rise / n - .04), (W, run / n + .02, .08), .004))
    ang = math.atan2(rise, run)
    for x in (-W / 2, W / 2):
        parts.append(box("stringer", m, (x, 0, rise / 2), (.06, math.hypot(run, rise) + .1, .25), .005, rot=(ang, 0, 0)))
        parts.append(box("rail", rail, (x, 0, rise / 2 + 1.0), (.05, math.hypot(run, rise), .05), .005, rot=(ang, 0, 0)))
    join_into(f"{name}_mesh", parts, g); g["ramp"] = 1; g["rise"] = rise; footprint(g, W / 2, run / 2, rise / 2)
    return g

def forklift(name="forklift"):
    g = group(name); y_ = mat("fork_orange", srgb("#d8681f"), .5, .2); d = mat("fork_dark", srgb("#222426"), .6, .4)
    t = mat("tire", srgb("#141414"), .9)
    parts = [box("body", y_, (0, .2, .55), (1.1, 1.8, .7), .06),
             box("counter", y_, (0, .95, .65), (1.1, .5, .9), .08),
             box("seat", d, (0, .45, 1.05), (.5, .45, .2), .04),
             box("mast_l", d, (-.35, -.8, 1.3), (.1, .1, 2.6), .01), box("mast_r", d, (.35, -.8, 1.3), (.1, .1, 2.6), .01),
             box("carriage", d, (0, -.88, .5), (.9, .06, .5), .01),
             box("fork_l", STEEL(), (-.25, -1.4, .12), (.12, 1.1, .05), .005), box("fork_r", STEEL(), (.25, -1.4, .12), (.12, 1.1, .05), .005)]
    for x in (-.5, .5):
        for y in (-.4, .8):
            parts.append(cyl("wheel", t, (x, y, .28), .28, .22, "X", 16, .02))
    for x in (-.45, .45):
        for y in (-.2, .95):
            parts.append(box("cage", d, (x, y, 1.6), (.06, .06, 1.4), .006))
    parts.append(box("roof", d, (0, .38, 2.3), (1.0, 1.3, .06), .01))
    join_into(f"{name}_mesh", parts, g); footprint(g, .6, 1.1, .6)
    return g

def wall_panel(name="wall"):
    """Corrugated perimeter wall section, 6 m long, 5 m tall, with posts."""
    g = group(name); m = mat("wall_metal", srgb("#6d7275"), .7, .4); p = mat("wall_post", srgb("#3d4246"), .6, .5)
    L, H = 6, 5
    parts = [box("sheet", m, (0, 0, H / 2), (.12, L, H), .005)]
    for i in range(24): parts.append(box("rib", m, (.07, -L / 2 + .12 + i * .25, H / 2), (.05, .1, H), .005))
    parts += [box("post", p, (.12, L / 2, H / 2), (.3, .3, H + .2), .01), box("cap", p, (.06, 0, H + .05), (.2, L, .1), .01),
              box("kick", mat("kick", srgb("#8f8b80"), .95), (.05, 0, .35), (.3, L, .7), .01)]
    join_into(f"{name}_mesh", parts, g); footprint(g, .2, L / 2, H / 2)
    return g

# ── export ───────────────────────────────────────────────────────────────────────────────────

BUILDS = {
    "pistol": pistol, "rifle_ak": lambda: rifle("ak"), "rifle_m4": lambda: rifle("m4"), "smg": smg, "sniper": sniper,
    "container_blue": lambda: container("#2f5d7c", "container_blue"), "container_red": lambda: container("#8c2f22", "container_red"),
    "container_green": lambda: container("#3b5e3a", "container_green"), "container_orange": lambda: container("#c8661c", "container_orange"),
    "crate": crate, "crate_small": lambda: crate("crate_small", .8), "barrel_red": lambda: barrel("barrel_red", "#8f2a1d"),
    "barrel_blue": lambda: barrel("barrel_blue", "#2a4f78"), "barrier": barrier, "sandbags": sandbags, "pallets": pallet_stack,
    "lightpole": light_pole, "crane": crane, "catwalk": catwalk, "stairs": stairs, "forklift": forklift, "wall": wall_panel,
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
    is_w = name in ("pistol", "rifle_ak", "rifle_m4", "smg", "sniper")
    preview(name, is_w)
    if is_w: viewmodel_preview(name, root)
    print("BUILT", name)
print("DONE")
