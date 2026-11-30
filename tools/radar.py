"""Top-down radar PNG of a map from map-data.ts: python3 tools/radar.py sandstone out.png"""
import json, subprocess, sys
from PIL import Image, ImageDraw
mid, out = sys.argv[1], sys.argv[2]
js = subprocess.run(["npx", "esbuild", "src/game/map-data.ts", "--bundle", "--format=esm", "--platform=node", "--log-level=error"], capture_output=True, text=True, check=True).stdout
code = js + f"\nconst m = maps[{json.dumps(mid)}]; console.log(JSON.stringify({{m, boxes: solidBoxes(m)}}));"
d = json.loads(subprocess.run(["node", "--input-type=module", "-e", code], capture_output=True, text=True, check=True).stdout)
m = d["m"]; W, D = m["size"]; S = 8
img = Image.new("RGB", (int(W * S), int(D * S)), (214, 190, 150)); g = ImageDraw.Draw(img)
P = lambda x, z: ((x + W / 2) * S, (z + D / 2) * S)
for name, col in (("attack", (230, 200, 120)), ("defend", (150, 180, 220))):
    r = m["buyZones"][name]; g.rectangle([*P(r[0], r[2]), *P(r[1], r[3])], fill=col)
for s in m["sites"]:
    r = s["rect"]; g.rectangle([*P(r[0], r[2]), *P(r[1], r[3])], fill=(225, 150, 130))
for b in sorted(m["blocks"], key=lambda b: (b.get("y", 0) + b["h"]) if not b.get("walk") else -1):
    top = b.get("y", 0) + b["h"]
    if b.get("walk"): col = (int(200 - top * 25), int(176 - top * 25), int(130 - top * 20))
    elif b.get("y", 0) > 1.6: col = None
    else: v = int(60 + min(top, 9) * 6); col = (v, v - 8, v - 20)
    if b["m"] == "wood" and not b.get("walk"): col = (120, 70, 30)
    if col: g.rectangle([*P(b["x0"], b["z0"]), *P(b["x1"], b["z1"])], fill=col)
    else: g.rectangle([*P(b["x0"], b["z0"]), *P(b["x1"], b["z1"])], outline=(90, 90, 160))
for o in m["props"]:
    pass
for bx in d["boxes"][len(m["blocks"]):]:
    g.rectangle([*P(bx["minX"], bx["minZ"]), *P(bx["maxX"], bx["maxZ"])], fill=(60, 120, 60) if bx["minY"] < 1.6 else None, outline=(30, 80, 30))
for s in m["sites"]:
    r = s["rect"]; x, y = P((r[0] + r[1]) / 2, (r[2] + r[3]) / 2); g.text((x - 4, y - 6), s["name"], fill=(150, 0, 0))
for sp, col in ((m["playerSpawns"], (200, 120, 0)), (m["botSpawns"], (0, 60, 200))):
    for x, _, z in sp: X, Y = P(x, z); g.ellipse([X - 5, Y - 5, X + 5, Y + 5], fill=col)
img.save(out); print(out)
