"""Iron Yard: rigged + animated low-poly tactical soldier for third-person / enemy display in three.js.

Run:  flatpak run --filesystem=home --command=blender org.blender.Blender -b --python $PWD/assets/build_soldier.py
Out:  public/models/soldier.glb  +  assets/preview/soldier_*.png

Conventions
  * meters, ~1.8 m tall, feet at origin; faces -Y in Blender  ==  faces +Z in three.js (glTF Y-up)
  * materials 'team_primary' (vest) and 'team_secondary' (shirt/pants) are meant to be recolored at runtime
  * rigid skinning: every part is weighted 100% to one bone
  * 'weapon_socket' empty is a child of bone 'hand.R' (attach the third-person rifle there)
  * clips (in-place, 30 fps): idle walk run strafe_left strafe_right crouch_idle shoot reload hit death
"""
import bpy, bmesh, math, os, sys
from mathutils import Vector, Matrix, Euler, Quaternion

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "models")
PREV = os.path.join(ROOT, "assets", "preview")
os.makedirs(OUT, exist_ok=True); os.makedirs(PREV, exist_ok=True)
FPS = 30

# ── helpers ──────────────────────────────────────────────────────────────────────────────────
MATS = {}
def mat(name, rgb, rough=.6, metal=0.):
    if name in MATS: return MATS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1); b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    MATS[name] = m; return m

def srgb(h):
    h = h.lstrip("#"); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c)

bpy.ops.wm.read_factory_settings(use_empty=True)
PRIMARY = mat("team_primary", srgb("#5b6142"), .85)
SECOND  = mat("team_secondary", srgb("#6e6a55"), .9)
SKIN    = mat("skin", srgb("#a8765a"), .7)
BOOTS   = mat("boots", srgb("#2e261e"), .75)
GLOVES  = mat("gloves", srgb("#24221f"), .8)
HELMET  = mat("helmet", srgb("#4d5139"), .6)
GEAR    = mat("gear", srgb("#1f2124"), .7)
LENS    = mat("lens", srgb("#2a4a5a"), .1, .3)

PARTS = []
def _obj(name, bm, m, bone, smooth=True):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    me.materials.append(m); o["bone"] = bone
    if smooth:
        for p in me.polygons: p.use_smooth = True
    PARTS.append(o); return o

def loft(name, m, bone, cx, cy, rings, segs=10, cap=True):
    """rings: list of (z, rx, ry, dy) -> stacked elliptical rings (shaped limbs/torso)."""
    bm = bmesh.new(); loops = []
    for z, rx, ry, dy in rings:
        loops.append([bm.verts.new((cx + rx * math.cos(2 * math.pi * i / segs),
                                    cy + dy + ry * math.sin(2 * math.pi * i / segs), z)) for i in range(segs)])
    for a, b in zip(loops, loops[1:]):
        for i in range(segs):
            j = (i + 1) % segs; bm.faces.new((a[i], a[j], b[j], b[i]))
    if cap:
        bm.faces.new(list(reversed(loops[0]))); bm.faces.new(loops[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _obj(name, bm, m, bone)

def rbox(name, m, bone, loc, size, bevel=.012, rot=(0, 0, 0)):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=1, affect="EDGES")
    bmesh.ops.rotate(bm, matrix=Euler([math.radians(a) for a in rot]).to_matrix(), verts=bm.verts)
    bmesh.ops.translate(bm, vec=loc, verts=bm.verts)
    return _obj(name, bm, m, bone, smooth=False)

def sphere(name, m, bone, loc, scale, segs=12, rings=8, cut=None):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1)
    if cut is not None:   # keep only the top part (helmet shell)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < cut - 1e-4], context="VERTS")
        edge = [e for e in bm.edges if e.is_boundary]
        if edge: bmesh.ops.holes_fill(bm, edges=edge)
    bmesh.ops.scale(bm, vec=scale, verts=bm.verts); bmesh.ops.translate(bm, vec=loc, verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _obj(name, bm, m, bone)

def ring(name, m, bone, loc, r, minor, scale=(1, 1, 1), segs=14):
    """flat strap band (goggle strap) around Z."""
    return loft(name, m, bone, loc[0], loc[1], [(loc[2] - minor, r * scale[0], r * scale[1], 0),
                                                (loc[2] + minor, r * scale[0], r * scale[1], 0)], segs, cap=False)

# ── skeleton (rest pose: arms down, facing -Y; +X = character's left) ───────────────────────
SX, AZ = .235, 1.43        # shoulder x, shoulder z
BONES = [  # name, head, tail, parent
    ("hips",  (0, 0, .95), (0, 0, 1.06), None),
    ("spine", (0, 0, 1.06), (0, 0, 1.25), "hips"),
    ("chest", (0, 0, 1.25), (0, 0, 1.47), "spine"),
    ("neck",  (0, 0, 1.47), (0, 0, 1.56), "chest"),
    ("head",  (0, 0, 1.56), (0, 0, 1.78), "neck"),
]
for s, x in (("L", 1), ("R", -1)):
    BONES += [
        (f"upperarm.{s}", (x * SX, .01, AZ), (x * SX, .01, 1.15), "chest"),
        (f"forearm.{s}",  (x * SX, .01, 1.15), (x * SX, .01, .89), f"upperarm.{s}"),
        (f"hand.{s}",     (x * SX, .01, .89), (x * SX, .01, .79), f"forearm.{s}"),
        (f"thigh.{s}",    (x * .1, 0, .93), (x * .1, 0, .51), "hips"),
        (f"shin.{s}",     (x * .1, 0, .51), (x * .1, .01, .1), f"thigh.{s}"),
        (f"foot.{s}",     (x * .1, .01, .1), (x * .1, -.15, .03), f"shin.{s}"),
    ]
ad = bpy.data.armatures.new("rig"); rig = bpy.data.objects.new("soldier_rig", ad)
bpy.context.collection.objects.link(rig); bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
for n, h, t, p in BONES:
    b = ad.edit_bones.new(n); b.head, b.tail = h, t; b.roll = 0
    if p: b.parent = ad.edit_bones[p]; b.use_connect = False
bpy.ops.object.mode_set(mode="OBJECT")

# ── body parts ───────────────────────────────────────────────────────────────────────────────
for s, x in (("L", 1), ("R", -1)):
    lx = x * .1
    # boots (sole + upper + toe cap)
    rbox(f"sole.{s}", GEAR, f"foot.{s}", (lx, -.045, .018), (.12, .3, .036), .008)
    rbox(f"boot.{s}", BOOTS, f"foot.{s}", (lx, -.03, .075), (.11, .24, .08), .02)
    rbox(f"toe.{s}", BOOTS, f"foot.{s}", (lx, -.15, .055), (.105, .07, .06), .02)
    loft(f"bootcuff.{s}", BOOTS, f"shin.{s}", lx, .01, [(.06, .06, .065, 0), (.2, .058, .06, 0), (.23, .062, .064, 0)])
    # pants lower leg + knee pad
    loft(f"shinleg.{s}", SECOND, f"shin.{s}", lx, .005, [(.19, .055, .058, 0), (.32, .062, .066, .005),
                                                       (.45, .064, .066, 0), (.54, .068, .07, 0)])
    rbox(f"kneepad.{s}", GEAR, f"shin.{s}", (lx, -.065, .5), (.1, .045, .13), .02, rot=(-8, 0, 0))
    # thigh
    loft(f"thighleg.{s}", SECOND, f"thigh.{s}", lx, 0, [(.5, .066, .068, 0), (.62, .075, .078, 0),
                                                      (.78, .088, .09, 0), (.95, .095, .1, .005)])
    rbox(f"thighpouch.{s}", GEAR, f"thigh.{s}", (lx + x * .09, 0, .7), (.04, .11, .13), .012)
    # arms: sleeve, elbow, forearm (rolled), glove
    ax = x * SX
    loft(f"sleeve.{s}", SECOND, f"upperarm.{s}", ax, .01, [(1.13, .046, .048, 0), (1.25, .052, .054, 0),
                                                         (1.37, .058, .06, 0), (1.45, .05, .055, 0)])
    sphere(f"shoulder.{s}", SECOND, f"upperarm.{s}", (ax - x * .01, .01, 1.42), (.068, .07, .06), 10, 6)
    rbox(f"armpatch.{s}", PRIMARY, f"upperarm.{s}", (ax + x * .045, .01, 1.3), (.02, .07, .08), .008)
    loft(f"forearm.{s}", SECOND, f"forearm.{s}", ax, .01, [(.92, .036, .038, 0), (1.02, .043, .046, 0),
                                                         (1.15, .046, .048, 0)])
    loft(f"glove.{s}", GLOVES, f"hand.{s}", ax, .01, [(.77, .026, .042, -.005), (.83, .03, .048, 0),
                                                    (.9, .034, .04, 0)], segs=8)
    rbox(f"thumb.{s}", GLOVES, f"hand.{s}", (ax - x * .005, -.035, .845), (.025, .03, .05), .008)

# pelvis, belt, abdomen, torso
loft("pelvis", SECOND, "hips", 0, 0, [(.86, .16, .1, 0), (.95, .175, .11, 0), (1.06, .165, .105, 0)], 12)
loft("belt", GEAR, "hips", 0, 0, [(1.0, .178, .118, 0), (1.06, .178, .118, 0)], 12)
for i, (bx, by) in enumerate(((.12, -.09), (-.12, -.09), (.17, .03), (-.17, .03), (0, .12))):
    rbox(f"beltpouch{i}", GEAR, "hips", (bx, by, .99), (.07 if by != .12 else .12, .05, .08), .01,
         rot=(0, 0, math.degrees(math.atan2(by, bx)) + 90))
loft("abdomen", SECOND, "spine", 0, 0, [(1.05, .16, .1, 0), (1.15, .155, .1, 0), (1.27, .17, .11, 0)], 12)
loft("torso", SECOND, "chest", 0, 0, [(1.25, .17, .11, 0), (1.38, .19, .12, 0), (1.46, .17, .1, 0),
                                       (1.5, .07, .06, 0)], 12)
# plate carrier (team_primary): front + back plates, side cummerbund, shoulder straps
rbox("plate_front", PRIMARY, "chest", (0, -.115, 1.31), (.31, .05, .32), .02)
rbox("plate_back", PRIMARY, "chest", (0, .115, 1.32), (.31, .05, .34), .02)
loft("cummerbund", PRIMARY, "spine", 0, 0, [(1.13, .175, .115, 0), (1.24, .19, .125, 0)], 12, cap=False)
for x in (1, -1):
    rbox(f"strap{x}", PRIMARY, "chest", (x * .11, 0, 1.47), (.07, .25, .03), .01)
# chest rig: 3 mag pouches + admin pouch + radio
for i in range(3):
    rbox(f"magpouch{i}", GEAR, "chest", ((i - 1) * .085, -.155, 1.24), (.075, .045, .12), .01)
rbox("admin", GEAR, "chest", (0, -.15, 1.39), (.16, .03, .08), .01)
rbox("radio", GEAR, "chest", (.12, .155, 1.3), (.06, .04, .14), .01)
cy = loft("antenna", GEAR, "chest", .12, .155, [(1.37, .006, .006, 0), (1.62, .004, .004, 0)], 5)
rbox("hydration", PRIMARY, "chest", (0, .155, 1.26), (.2, .04, .22), .02)
# neck + head (balaclava, eye slit skin, helmet, goggles)
loft("neck", GEAR, "neck", 0, .005, [(1.45, .06, .065, 0), (1.58, .055, .06, 0)], 10)
sphere("head", GEAR, "head", (0, -.005, 1.655), (.095, .105, .12), 12, 9)
rbox("eyes", SKIN, "head", (0, -.093, 1.675), (.13, .035, .04), .012)
rbox("nose", GEAR, "head", (0, -.11, 1.64), (.03, .03, .045), .01)
sphere("helmet", HELMET, "head", (0, .0, 1.68), (.122, .13, .12), 14, 10, cut=-.05)
loft("helmet_rim", HELMET, "head", 0, 0, [(1.67, .124, .132, 0), (1.69, .124, .132, 0)], 14, cap=False)
ring("goggle_strap", GEAR, "head", (0, 0, 1.735), .126, .012, (1, 1.04))
rbox("goggles", GEAR, "head", (0, -.13, 1.74), (.16, .03, .05), .012, rot=(-15, 0, 0))
rbox("goggle_lens", LENS, "head", (0, -.145, 1.742), (.13, .012, .035), .008, rot=(-15, 0, 0))
rbox("nvg_mount", GEAR, "head", (0, -.115, 1.79), (.05, .03, .04), .008, rot=(-30, 0, 0))
for x in (1, -1):
    rbox(f"rail{x}", GEAR, "head", (x * .12, 0, 1.7), (.012, .1, .025), .005)

# join into one rigidly-skinned mesh
for o in PARTS:
    vg = o.vertex_groups.new(name=o["bone"]); vg.add(list(range(len(o.data.vertices))), 1.0, "REPLACE")
bpy.ops.object.select_all(action="DESELECT")
for o in PARTS: o.select_set(True)
body = PARTS[0]; bpy.context.view_layer.objects.active = body
bpy.ops.object.join(); body.name = "soldier"; body.data.name = "soldier"
body.parent = rig; mod = body.modifiers.new("rig", "ARMATURE"); mod.object = rig
tris = sum(len(p.vertices) - 2 for p in body.data.polygons)

# weapon socket: empty under hand.R, at the palm, +Y of the bone (pointing down) -> socket -Y forward
sock = bpy.data.objects.new("weapon_socket", None); bpy.context.collection.objects.link(sock)
sock.empty_display_size = .08; sock.parent = rig; sock.parent_type = "BONE"; sock.parent_bone = "hand.R"
bpy.context.view_layer.update()
sock.matrix_world = Matrix.Translation((-SX, -.01, .83))
bpy.context.view_layer.update()

# ── animation ────────────────────────────────────────────────────────────────────────────────
# Poses are authored as armature-space eulers (degrees, XYZ) applied in the parent's frame.
# Sign guide: limbs swing forward with -X, torso leans forward with +X, arm/leg out to char's left -Y(L).
REST = {b.name: b.matrix_local.to_3x3() for b in ad.bones}
def to_local(name, eul):
    R = Euler([math.radians(a) for a in eul]).to_matrix()
    B = REST[name]; return (B.inverted() @ R @ B).to_quaternion()

AIM = {  # two-handed rifle ready pose (right hand at shoulder/chest, left hand forward)
    "upperarm.R": (-32, 38, 0), "forearm.R": (-100, 0, 45), "hand.R": (0, 0, 0),
    "upperarm.L": (-68, 0, -22), "forearm.L": (-25, 0, -18), "hand.L": (0, 20, 0),
    "chest": (4, 0, 8), "head": (0, 0, -10), "spine": (2, 0, 0),
}
def pose(extra=None, hips=(0, 0, 0), base=AIM):
    p = dict(base); 
    for k, v in (extra or {}).items():
        p[k] = tuple(a + b for a, b in zip(p.get(k, (0, 0, 0)), v))
    return p, hips

ACTIONS = {}
def clip(name, keys, loop=True):
    act = bpy.data.actions.new(name); act.use_fake_user = True
    rig.animation_data_create(); rig.animation_data.action = act
    pbs = rig.pose.bones
    for f, (p, hips) in keys:
        for pb in pbs:
            pb.rotation_mode = "QUATERNION"
            pb.rotation_quaternion = to_local(pb.name, p.get(pb.name, (0, 0, 0)))
            pb.location = (REST[pb.name].inverted() @ Vector(hips)) if pb.name == "hips" else (0, 0, 0)
            pb.keyframe_insert("rotation_quaternion", frame=f)
            pb.keyframe_insert("location", frame=f)
    ACTIONS[name] = act
    tr = rig.animation_data.nla_tracks.new(); tr.name = name
    tr.strips.new(name, int(keys[0][0]), act); tr.mute = True
    rig.animation_data.action = None

S = lambda t: math.sin(2 * math.pi * t)
C = lambda t: math.cos(2 * math.pi * t)

# idle: 2 s breathing
clip("idle", [(f, pose({"chest": (1.5 * S(f / 60), 0, 0), "upperarm.R": (1 * S(f / 60), 0, 0),
                        "upperarm.L": (1 * S(f / 60), 0, 0), "head": (0, 0, 2 * S(f / 120))},
                       (0, 0, -.005 + .005 * C(f / 60)))) for f in range(0, 61, 10)])

def gait(name, frames, stride, knee, bob, lean, side=0):
    keys = []
    for i in range(9):
        t = i / 8; f = frames * t; s, c = S(t), C(t)
        if side:   # strafe: legs swing sideways (about Y) plus small step
            e = {"thigh.L": (-8 * max(0, s), side * -14 * s, 0), "thigh.R": (-8 * max(0, -s), side * -14 * s, 0),
                 "shin.L": (20 * max(0, s), 0, 0), "shin.R": (20 * max(0, -s), 0, 0),
                 "hips": (0, side * -3 * s, 0)}
            h = (side * .02 * s, 0, -.02 - bob * abs(c))
        else:
            e = {"thigh.L": (-stride * s, 0, 0), "thigh.R": (stride * s, 0, 0),
                 "shin.L": (knee * max(0, -c) + 8, 0, 0), "shin.R": (knee * max(0, c) + 8, 0, 0),
                 "foot.L": (-6 * s, 0, 0), "foot.R": (6 * s, 0, 0),
                 "hips": (lean * .5, 0, 4 * s), "spine": (lean * .5, 0, -3 * s),
                 "chest": (0, 2 * s, -2 * s)}
            h = (0, 0, -.02 - bob * abs(s))
        keys.append((f, pose(e, h)))
    clip(name, keys)

gait("walk", 30, 26, 45, .03, 4)
gait("run", 21, 42, 85, .06, 14)
gait("strafe_left", 24, 0, 0, .025, 0, side=1)
gait("strafe_right", 24, 0, 0, .025, 0, side=-1)

CROUCH = {"thigh.L": (-85, 0, -6), "thigh.R": (-40, 0, 6), "shin.L": (105, 0, 0), "shin.R": (115, 0, 0),
          "foot.L": (-20, 0, 0), "foot.R": (15, 0, 0), "hips": (10, 0, 0), "spine": (8, 0, 0)}
clip("crouch_idle", [(f, pose({**CROUCH, "chest": (1.5 * S(f / 60), 0, 0)}, (0, 0, -.38 + .004 * C(f / 60))))
                     for f in range(0, 61, 15)])

# shoot: 0.15 s recoil from the aim pose
kick = {"chest": (-4, 0, 2), "upperarm.R": (6, 0, 0), "forearm.R": (4, 0, 0), "upperarm.L": (6, 0, 0),
        "head": (-2, 0, 0)}
clip("shoot", [(0, pose()), (1, pose(kick, (0, .01, 0))), (4, pose())], loop=False)

# reload: 1.5 s - tilt rifle, left hand to vest mags and back
mag = {"upperarm.L": (40, 0, 30), "forearm.L": (-70, 0, 20), "chest": (6, 0, -6), "head": (12, 0, 8),
       "upperarm.R": (0, 0, 10), "forearm.R": (10, 0, 15)}
seat = {"upperarm.L": (25, 0, 22), "forearm.L": (-40, 0, 10), "head": (10, 0, 6), "chest": (4, 0, -4),
        "upperarm.R": (0, 0, 10), "forearm.R": (10, 0, 15)}
clip("reload", [(0, pose()), (8, pose(seat)), (18, pose(mag)), (28, pose(mag)), (36, pose(seat)),
                (45, pose())], loop=False)

# hit: 0.3 s flinch
fl = {"chest": (-10, 6, -8), "spine": (-5, 0, 0), "head": (-15, 0, 10), "upperarm.L": (10, 0, 0)}
clip("hit", [(0, pose()), (3, pose(fl, (0, .04, -.02))), (9, pose())], loop=False)

# death: 1.2 s, falls backward (+Y) onto the back
DEAD = {"hips": (-88, 0, 0), "thigh.L": (-10, 0, -10), "thigh.R": (-25, 0, 8), "shin.L": (15, 0, 0),
        "shin.R": (35, 0, 0), "chest": (-6, 0, 0), "head": (-15, 0, 20),
        "upperarm.L": (-60, 0, 50), "forearm.L": (-20, 0, 0), "upperarm.R": (-60, 0, -40),
        "forearm.R": (-30, 0, 0), "foot.L": (30, 0, 0), "foot.R": (30, 0, 0)}
KNEE = {"hips": (-15, 0, 0), "thigh.L": (-40, 0, 0), "thigh.R": (-20, 0, 0), "shin.L": (70, 0, 0),
        "shin.R": (50, 0, 0), "chest": (-15, 0, 5), "head": (-20, 0, 0), "upperarm.L": (-20, 0, 20),
        "upperarm.R": (-10, 0, -10)}
clip("death", [(0, pose()), (6, pose({"chest": (-14, 0, 6), "head": (-20, 0, 0)}, (0, .05, -.02))),
               (16, pose(KNEE, (0, .25, -.3))), (30, pose(DEAD, (0, .55, -.8))),
               (36, pose(DEAD, (0, .58, -.82)))], loop=False)

for a in ACTIONS.values():   # linear-ish feel for loops, constant ends
    pass

# orient the socket so that in the aim pose its axes are world-aligned (three.js: +Z = muzzle forward, +Y up)
rig.animation_data.action = ACTIONS["idle"]; bpy.context.scene.frame_set(0); bpy.context.view_layer.update()
Pm = rig.pose.bones["hand.R"].matrix.to_3x3(); Bl = ad.bones["hand.R"].matrix_local.to_3x3()
rig.animation_data.action = None
for pb in rig.pose.bones: pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0)
bpy.context.view_layer.update()
sock.matrix_world = Matrix.Translation((-SX, -.01, .83)) @ (Bl @ Pm.inverted()).to_4x4()
bpy.context.view_layer.update()

# ── export ───────────────────────────────────────────────────────────────────────────────────
sc = bpy.context.scene; sc.render.fps = FPS
bpy.ops.object.select_all(action="DESELECT")
for o in (rig, body, sock): o.select_set(True)
glb = os.path.join(OUT, "soldier.glb")
bpy.ops.export_scene.gltf(filepath=glb, export_format="GLB", use_selection=True, export_animations=True,
                          export_animation_mode="NLA_TRACKS", export_skins=True, export_yup=True,
                          export_lights=False, export_cameras=False, export_force_sampling=True,
                          export_frame_range=False, export_def_bones=False)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "assets", "soldier.blend"))

# ── previews ─────────────────────────────────────────────────────────────────────────────────
eng = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
sc.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in eng else "BLENDER_EEVEE"
sc.render.resolution_x, sc.render.resolution_y = 520, 640
w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
w.node_tree.nodes["Background"].inputs[0].default_value = (.32, .35, .4, 1)
bpy.ops.mesh.primitive_plane_add(size=8); bpy.context.object.data.materials.append(mat("floor", srgb("#55524c"), .9))
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN")); sc.collection.objects.link(sun)
sun.data.energy = 3.5; sun.rotation_euler = (math.radians(50), 0, math.radians(-30))
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); sc.collection.objects.link(cam); sc.camera = cam
def shoot_png(fn, pos, tgt=(0, 0, .9), lens=50):
    cam.location = pos; cam.data.lens = lens
    cam.rotation_euler = (Vector(tgt) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = os.path.join(PREV, fn); bpy.ops.render.render(write_still=True)
FRONT, TQ = (0, -4.6, 1.1), (2.6, -3.6, 1.3)
for pb in rig.pose.bones: pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0)
shoot_png("soldier_rest.png", FRONT)
for name, frames, view in (("idle", [0], [FRONT, TQ]), ("walk", [0, 8], [TQ]), ("run", [5], [(4.4, -.6, 1.0)]),
                           ("crouch_idle", [0], [TQ]), ("reload", [18], [TQ]), ("death", [16, 36], [(4.5, 1, 1.2)])):
    rig.animation_data.action = ACTIONS[name]
    for f in frames:
        sc.frame_set(int(f))
        for i, v in enumerate(view):
            shoot_png(f"soldier_{name}_{f}_{i}.png", v)
rig.animation_data.action = None
rig.animation_data.action = ACTIONS["idle"]; sc.frame_set(0)
print("HANDS", [tuple(round(c, 2) for c in rig.matrix_world @ rig.pose.bones[n].tail) for n in ("hand.R", "hand.L")])
print("DONE tris", tris, "bones", [b.name for b in ad.bones])
