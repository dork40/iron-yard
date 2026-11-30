"""Debug view of tools/check_map.mjs output (.cache/reach.json): floor height tint, blocked cells dark, T-unreachable open cells red.
python3 tools/reach_view.py out.png [reference.png]  (reference is drawn side by side, scaled to the same meters)"""
import json, sys
from PIL import Image
d = json.load(open(".cache/reach.json")); cols, rows = d["cols"], d["rows"]
img = Image.new("RGB", (cols, rows)); px = img.load()
for r in range(rows):
    for c in range(cols):
        i = r * cols + c; f = d["fl"][i]
        if d["bad"][i]: px[c, r] = (40, 40, 40)
        elif not d["reach"][i]: px[c, r] = (230, 40, 40)
        else: v = int(min(f, 4.4) / 4.4 * 200); px[c, r] = (40 + v, 90 + v // 2, 200 - v)
S = 2; img = img.resize((cols * S, rows * S), Image.NEAREST)
if len(sys.argv) > 2:
    ref = Image.open(sys.argv[2]).convert("RGBA"); W = cols * d["C"]
    m_per_px = 4.4 * .0254; size = int(1024 * m_per_px / d["C"] * S)
    ref = ref.resize((size, size)); bg = Image.new("RGBA", (cols * S, rows * S), (255, 255, 255, 255))
    off = int(cols * S / 2 - size / 2); bg.alpha_composite(ref, (off, off)) if off >= 0 else bg.alpha_composite(ref.crop((-off, -off, -off + cols * S, -off + rows * S)))
    out = Image.new("RGB", (cols * S * 2 + 10, rows * S), (255, 255, 255)); out.paste(img, (0, 0)); out.paste(bg.convert("RGB"), (cols * S + 10, 0)); img = out
img.save(sys.argv[1]); print(sys.argv[1])
