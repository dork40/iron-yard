"""Iron Yard CS-mode assets (original designs): deagle, shotgun, scout, knife, grenades, bomb, defuse kit.

Run:  flatpak run --filesystem=home --command=blender org.blender.Blender -b --python $PWD/assets/build_assets_cs.py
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

def footprint(o, hx, hy, hz):
    o["bx"], o["by"], o["bz"] = hx, hz, hy  # exported as three.js x/y/z half sizes

def right_hand(parent, at, index=True, sleeve_len=.34):
    """Right gloved fist + forearm only (knife / grenade viewmodels)."""
    root = empty("arms", (0, 0, 0), parent); parts = []
    x, y, z = Vector(at); side = 1
    parts.append(box("palm_r", GLOVE(), (x + .024, y + .005, z), (.026, .075, .085), .01))
    parts.append(box("palm2_r", GLOVE(), (x - .024, y + .005, z), (.022, .07, .08), .01))
    parts.append(box("knuckles_r", GLOVE(), (x, y - .035, z - .005), (.07, .03, .075), .012))
    parts.append(box("thumb_r", GLOVE(), (x - .03, y + .01, z + .045), (.02, .06, .02), .008))
    if index: parts.append(box("index_r", GLOVE(), (x + .022, y - .06, z + .035), (.016, .06, .016), .006))
    wrist = Vector((x + .03, y + .055, z - .025)); elbow = wrist + Vector((.1, sleeve_len, -.12))
    parts.append(limb("wrist_r", GLOVE(), wrist + Vector((0, -.02, 0)), wrist + Vector((0, .03, -.01)), .038, .04))
    parts.append(limb("forearm_r", SLEEVE(), wrist + Vector((0, .02, -.005)), elbow, .043, .058))
    parts.append(limb("cuffroll_r", SLEEVE(), wrist + Vector((0, .02, -.005)), wrist + Vector((0, .05, -.012)), .05, .05))
    join_into("arms_mesh", parts, root); return root

# ── weapons ──────────────────────────────────────────────────────────────────────────────────

def deagle():
    g = group("deagle")
    SS = mat("deagle_steel", srgb("#4a4e52"), .35, .9)
    profile("frame", GUNMETAL(), [(-.16, -.004), (.09, -.004), (.095, -.035), (.035, -.038), (.025, -.046),
                                   (-.015, -.046), (-.02, -.035), (-.13, -.032), (-.16, -.02)], .032, .003, g)
    profile("grip", BLACKPOLY(), [(.035, -.034), (-.008, -.034), (-.04, -.15), (.02, -.158), (.055, -.034)], .038, .005, g)
    profile("guard", GUNMETAL(), [(-.005, -.036), (-.055, -.036), (-.06, -.07), (-.012, -.08), (-.006, -.07), (-.045, -.068),
                                  (-.042, -.044), (-.005, -.044)], .014, .002, g)
    # long slide with triangular top (two angled cheeks + flat rib)
    sl = profile("slide", SS, [(-.175, -.004), (.1, -.004), (.103, .028), (-.17, .028), (-.178, .018)], .036, .003, g); sl.name = "slide"
    wedge("tri_top", SS, [(-.018, .0), (.018, .0), (.006, .016), (-.006, .016)], -.172, .098, .002, sl).location.z = .028
    box("rib", GUNMETAL(), (0, -.04, .046), (.008, .26, .004), .001, parent=sl)
    for i in range(7):
        box(f"serr{i}", STEEL(), (.0185, .045 + i * .007, .014), (.002, .003, .028), 0, parent=sl)
        box(f"serrl{i}", STEEL(), (-.0185, .045 + i * .007, .014), (.002, .003, .028), 0, parent=sl)
    cyl("bore", mat("vent", srgb("#0f1112"), .9), (0, -.177, .012), .007, .006, "Y", 12, 0, parent=sl)
    box("rear_sight", BLACKPOLY(), (0, .09, .05), (.026, .008, .01), .001, parent=sl)
    box("front_sight", BLACKPOLY(), (0, -.165, .05), (.006, .008, .012), .001, parent=sl)
    box("hammer", GUNMETAL(), (0, .1, .03), (.01, .014, .02), .002, parent=g)
    mag = profile("mag", GUNMETAL(), [(.026, -.04), (-.006, -.04), (-.036, -.15), (-.016, -.162), (.018, -.162), (.036, -.15)], .028, .002, g); mag.name = "mag"
    box("trigger", STEEL(), (0, -.03, -.058), (.007, .007, .024), .001, parent=g)
    empty("muzzle", (0, -.182, .012), g); empty("sight", (0, .02, .062), g)
    arms(g, grip=(.0, .0, -.085), fore=(.0, .012, -.1), sleeve_len=.36)
    return g

def shotgun():
    g = group("shotgun")
    profile("receiver", GUNMETAL(), [(-.14, -.03), (.1, -.03), (.11, .03), (-.14, .04)], .044, .004, g)
    cyl("barrel", STEEL(), (0, -.42, .022), .013, .56, "Y", 16, .001, parent=g)
    cyl("tube", GUNMETAL(), (0, -.36, -.012), .013, .44, "Y", 14, .001, parent=g)
    cyl("tube_cap", GUNMETAL(), (0, -.585, -.012), .015, .018, "Y", 14, .002, parent=g)
    box("barrel_clamp", GUNMETAL(), (0, -.55, .005), (.02, .016, .05), .003, parent=g)
    box("bead", BRASS(), (0, -.68, .038), (.005, .005, .006), .001, parent=g)
    box("rib", GUNMETAL(), (0, -.4, .037), (.008, .54, .004), .001, parent=g)
    # pump forend (= "slide"): ribbed polymer sleeve around the tube
    pump = profile("slide", BLACKPOLY(), [(-.2, -.042), (-.36, -.042), (-.37, -.02), (-.36, .012), (-.2, .012), (-.19, -.02)], .05, .006, g)
    pump.name = "slide"
    for i in range(7): box(f"groove{i}", mat("vent", srgb("#0f1112"), .9), (0, -.22 - i * .02, -.043), (.052, .006, .006), 0, parent=pump)
    profile("grip", BLACKPOLY(), [(.09, -.02), (.12, -.03), (.16, -.12), (.125, -.13), (.09, -.04)], .034, .005, g)
    profile("stock", BLACKPOLY(), [(.1, .0), (.12, -.04), (.17, -.04), (.43, -.09), (.45, -.08), (.45, .04), (.4, .04), (.12, .035)], .042, .008, g)
    box("pad", mat("rubber", srgb("#111214"), .95), (0, .455, -.025), (.045, .012, .135), .004, parent=g)
    profile("guard", GUNMETAL(), [(.0, -.03), (.07, -.03), (.07, -.068), (.0, -.068), (.0, -.062), (.064, -.062), (.064, -.036), (.0, -.036)], .012, .001, g)
    box("trigger", STEEL(), (0, .035, -.05), (.006, .006, .02), .001, parent=g)
    box("port", mat("vent", srgb("#0f1112"), .9), (.023, -.03, .012), (.002, .07, .025), 0, parent=g)
    empty("muzzle", (0, -.7, .022), g); empty("sight", (0, .1, .055), g)
    arms(g, grip=(.0, .115, -.075), fore=(.0, -.28, -.025), sleeve_len=.4)
    return g

def scout():
    g = group("scout")
    tan = TAN()
    profile("stock", tan, [(-.34, -.02), (.04, -.025), (.065, -.105), (.1, -.115), (.14, -.035), (.24, -.03), (.38, -.065), (.4, -.065),
                           (.4, .035), (.16, .03), (-.34, .025)], .04, .007, g)
    box("pad", mat("rubber", srgb("#111214"), .95), (0, .405, -.015), (.042, .012, .1), .004, parent=g)
    cyl("receiver", GUNMETAL(), (0, -.02, .045), .016, .26, "Y", 16, .002, parent=g)
    cyl("barrel", GUNMETAL(), (0, -.52, .045), .01, .54, "Y", 14, .001, r2=.008, parent=g)
    cyl("crown", GUNMETAL(), (0, -.795, .045), .012, .02, "Y", 12, .002, parent=g)
    cyl("scope", BLACKPOLY(), (0, -.02, .1), .015, .22, "Y", 18, .002, parent=g)
    cyl("bell_f", BLACKPOLY(), (0, -.15, .1), .021, .05, "Y", 18, .002, r2=.015, parent=g)
    cyl("bell_r", BLACKPOLY(), (0, .11, .1), .019, .04, "Y", 18, .002, parent=g)
    cyl("turret", BLACKPOLY(), (0, -.02, .12), .009, .02, "Z", 12, .002, parent=g)
    cyl("lens", GLASS(), (0, -.176, .1), .019, .003, "Y", 18, 0, parent=g)
    for y in (-.07, .04): box(f"ring{y}", GUNMETAL(), (0, y, .075), (.024, .014, .04), .002, parent=g)
    bolt = cyl("slide", STEEL(), (.025, .08, .045), .006, .04, "X", 10, .001, parent=g)
    cyl("knob", STEEL(), (.05, .08, .045), .01, .01, "X", 12, .002, parent=bolt)
    cyl("shroud", STEEL(), (0, .11, .045), .014, .03, "Y", 12, .002, parent=bolt)
    mag = box("mag", BLACKPOLY(), (0, -.04, -.04), (.026, .06, .05), .003, parent=g); mag.name = "mag"
    profile("guard", GUNMETAL(), [(.0, -.03), (.055, -.03), (.055, -.065), (.0, -.065), (.0, -.059), (.05, -.059), (.05, -.036), (.0, -.036)], .011, .001, g)
    box("trigger", STEEL(), (0, .03, -.048), (.005, .005, .018), .001, parent=g)
    empty("muzzle", (0, -.81, .045), g); empty("sight", (0, .17, .1), g)
    arms(g, grip=(.0, .095, -.075), fore=(.0, -.22, -.02), sleeve_len=.4)
    return g

def knife():
    g = group("knife")
    BLADE = mat("blade", srgb("#8a9097"), .25, 1)
    # handle runs along Y (blade forward -Y), hand at origin
    k = group("blade"); k.parent = g
    cyl("handle", BLACKPOLY(), (0, .0, 0), .015, .11, "Y", 10, .003, parent=k)
    for i in range(5): cyl(f"rib{i}", mat("rubber", srgb("#111214"), .95), (0, -.04 + i * .02, 0), .0165, .008, "Y", 10, .002, parent=k)
    cyl("pommel", GUNMETAL(), (0, .062, 0), .017, .014, "Y", 10, .003, r2=.012, parent=k)
    box("guard", GUNMETAL(), (0, -.06, .0), (.012, .008, .055), .002, parent=k)
    # blade: side profile in YZ, thin across X, clip point tilted slightly up
    profile("edge", BLADE, [(-.064, -.016), (-.17, -.012), (-.215, .008), (-.19, .016), (-.15, .014), (-.064, .016)], .005, .0015, k)
    box("spine", GUNMETAL(), (0, -.11, .0145), (.0055, .09, .003), .0008, parent=k)
    k.rotation_euler = (math.radians(-35), math.radians(-55), 0)  # blade tipped up, flat rolled toward the camera
    right_hand(g, (0, 0, 0), index=False)
    empty("muzzle", (0, -.2, .03), g)  # stab/hit point
    return g

def nade_body(kind, parent):
    n = group("nade"); n.parent = parent
    OD = mat("nade_od", srgb("#4b5137"), .7, .1); GREY = mat("nade_grey", srgb("#6b7075"), .5, .6)
    if kind == "he":
        bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=.032, location=(0, 0, 0))
        b = bpy.context.object; b.name = "body"; b.scale.z = 1.12; bpy.ops.object.transform_apply(scale=True); finish(b, OD, 0, True); b.parent = n
        for i in range(3): cyl(f"band{i}", OD, (0, 0, -.018 + i * .018), .0335 - abs(i - 1) * .005, .004, "Z", 14, .001, parent=n)
        top = .036
    elif kind == "flash":
        cyl("body", mat("nade_white", srgb("#c9cbc6"), .5, .2), (0, 0, 0), .025, .085, "Z", 16, .003, parent=n)
        cyl("band", GREY, (0, 0, .015), .0255, .016, "Z", 16, .001, parent=n)
        top = .0425
    else:
        cyl("body", GREY, (0, 0, .006), .026, .11, "Z", 16, .003, parent=n)
        cyl("band", mat("nade_green", srgb("#3f8a3a"), .6), (0, 0, .025), .0265, .018, "Z", 16, .001, parent=n)
        for i in range(6):
            a = i * math.pi / 3
            cyl(f"vent{i}", mat("vent", srgb("#0f1112"), .9), (math.cos(a) * .025, math.sin(a) * .025, -.03), .004, .004, "X", 8, 0, parent=n).rotation_euler.z = a
        top = .061
    cyl("fuze", GREY, (0, 0, top + .008), .011, .016, "Z", 12, .002, parent=n)
    # spoon runs down the side facing +Y (toward the palm), ring on -X side (left hand pulls it)
    profile("spoon", GREY, [(.012, top + .014), (.012, top + .004), (.03, top - .02), (.032, top - .06), (.036, top - .06), (.034, top - .018), (.016, top + .016)], .012, .001, n)
    ring = bpy.ops.mesh.primitive_torus_add(major_radius=.011, minor_radius=.0018, major_segments=14, minor_segments=6,
                                            location=(-.022, 0, top + .008), rotation=(0, math.pi / 2, 0))
    r = bpy.context.object; r.name = "pin_ring"; bpy.ops.object.transform_apply(rotation=True); finish(r, STEEL(), 0, True); r.parent = n
    cyl("pin", STEEL(), (-.008, 0, top + .008), .002, .02, "X", 6, 0, parent=n)
    empty("pin", (-.022, 0, top + .008), n)
    return n

def grenade(kind, held=True):
    g = group("grenade_" + kind)
    n = nade_body(kind, g)
    if held:
        n.location = (0, -.03, .045)  # sits in the fingers, above/in front of the fist
        right_hand(g, (0, 0, 0), index=False)
    else:
        n.location = (0, 0, .04 if kind == "he" else .045 if kind == "flash" else .05)
        footprint(g, .035, .035, .06)
    return g

def bomb(name="bomb"):
    g = group(name)
    BRICK = mat("charge", srgb("#b8a77a"), .85); STRAP = mat("strap", srgb("#2a2a26"), .9)
    LED = mat("led", srgb("#ff2010"), .4, 0, emit=srgb("#ff2010"), strength=6.)
    parts = []
    for i, x in enumerate((-.055, 0, .055)):
        parts.append(box(f"brick{i}", BRICK, (x, 0, .035), (.052, .22, .065), .006))
    for y in (-.07, .07): parts.append(box(f"strap{y}", STRAP, (0, y, .036), (.172, .025, .072), .003))
    parts.append(box("case", BLACKPOLY(), (0, -.02, .082), (.11, .09, .03), .005))
    parts.append(box("screen", mat("screen", srgb("#202a20"), .2, 0, emit=srgb("#3a6a3a"), strength=1.), (0, -.05, .0975), (.07, .022, .002), 0))
    for r in range(3):
        for c in range(3):
            parts.append(box(f"key{r}{c}", mat("key", srgb("#8a8d90"), .6), (-.02 + c * .02, -.02 + r * .016, .0985), (.014, .011, .004), .001))
    parts.append(box("antenna", STEEL(), (.045, .02, .11), (.004, .004, .03), .001))
    for i, (col, x) in enumerate((("#b02020", -.03), ("#2050b0", .0), ("#d0b020", .03))):
        parts.append(limb(f"wire{i}", mat(f"wire{i}", srgb(col), .5), (x, .025, .085), (x * 1.6, .1, .06), .003, .003, 6))
    join_into(f"{name}_mesh", parts, g)
    box("led", LED, (.04, -.05, .099), (.008, .008, .004), .001, parent=g)
    empty("plant_light", (.04, -.05, .11), g)
    footprint(g, .086, .11, .06)
    return g

def defuse_kit(name="defuse_kit"):
    g = group(name)
    POUCH = mat("pouch", srgb("#3c4130"), .95); RED = mat("handle_red", srgb("#a22a1e"), .6)
    parts = [box("pouch", POUCH, (0, 0, .03), (.12, .17, .06), .012), box("flap", POUCH, (0, .03, .061), (.124, .11, .008), .004),
             box("buckle", BLACKPOLY(), (0, -.025, .063), (.03, .014, .008), .002)]
    for s in (1, -1):  # wire cutters lying on top: red handles, steel jaws
        parts.append(limb(f"handle{s}", RED, (s * .005, -.012, .074), (s * .028, .09, .07), .007, .006, 8))
        parts.append(box(f"jaw{s}", STEEL(), (s * .004, -.04, .072), (.008, .05, .007), .002))
    parts.append(cyl("pivot", STEEL(), (0, -.012, .074), .006, .012, "Z", 10, .001))
    join_into(f"{name}_mesh", parts, g); footprint(g, .062, .085, .045)
    return g

# ── export ───────────────────────────────────────────────────────────────────────────────────

WEAPONS = {"deagle": deagle, "shotgun": shotgun, "scout": scout, "knife": knife,
           "grenade_he": lambda: grenade("he"), "grenade_flash": lambda: grenade("flash"), "grenade_smoke": lambda: grenade("smoke")}
BUILDS = dict(WEAPONS, **{"grenade_he_world": lambda: grenade("he", False), "grenade_flash_world": lambda: grenade("flash", False),
                         "grenade_smoke_world": lambda: grenade("smoke", False), "bomb": bomb, "defuse_kit": defuse_kit})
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
    is_w = name in WEAPONS
    preview(name, is_w)
    if is_w: viewmodel_preview(name, root)
    print("BUILT", name)
print("DONE")
