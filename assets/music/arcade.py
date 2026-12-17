#!/usr/bin/env python3
"""Scores for the three small arcade games on gobbagoosh.com (site/arcade/). Original melodies,
LMMS built-in samples only, same helpers and loop trick as compose.py. Render with arcade-render.sh."""
import json
from pathlib import Path
import compose as C
from compose import n, BAR, Q, E, track, project, twice, reverb, delay

C.SAMPLES["piano"] = ("instruments/piano01.ogg", 48)
C.SAMPLES["banjo"] = ("instruments/steel_guitar01.ogg", 48)
C.SAMPLES["bass"] = ("instruments/bassslap01.ogg", 36)

OUT = Path(__file__).resolve().parent


def L(notes, bars):
    return twice(notes, bars)


# ---------------------------------------------------------------- Stagecoach run: "Hell for Leather"
def stage():
    bpm, bars = 132, 16
    # D major gallop: D | D | G | D | A | A | D | A  x2, second half lifts to Bm/G
    prog = ["D", "D", "G", "D", "A", "A", "D", "A", "Bm", "G", "D", "A", "G", "A", "D", "D"]
    tri = {"D": ("D2", "D3", "F#3", "A3"), "G": ("G2", "G3", "B3", "D4"), "A": ("A2", "A3", "C#4", "E4"),
           "Bm": ("B2", "B3", "D4", "F#4")}
    gtr, bass, kick, wood, shaker = [], [], [], [], []
    for b, c in enumerate(prog):
        r, *up = [n(x) for x in tri[c]]
        t0 = b * BAR
        # boom-chicka strum, the gallop rhythm (long-short-short)
        for beat in range(4):
            t = t0 + beat * Q
            bass.append((t, r if beat % 2 == 0 else r + 7, E + 8, 84, 0))
            for k in up: gtr.append((t + E, k, E, 52, -12))
            for k in up: gtr.append((t + E + 12, k, 10, 38, -12))
        kick += [(t0, 57, E, 72, 0), (t0 + 2 * Q, 57, E, 64, 0)]
        for i in range(16):
            if i % 4 != 2: wood.append((t0 + i * 12, 57, 12, 44 if i % 4 == 0 else 26, -30))
        for i in range(8): shaker.append((t0 + i * E, 57, E, 30 if i % 2 else 20, 25))
    mel = [  # bar, eighth, note, eighths
        (0, 0, "A4", 2), (0, 2, "D5", 2), (0, 4, "F#5", 3), (0, 7, "E5", 1), (1, 0, "D5", 4), (1, 4, "A4", 4),
        (2, 0, "B4", 2), (2, 2, "D5", 2), (2, 4, "G5", 3), (2, 7, "F#5", 1), (3, 0, "E5", 6), (3, 6, "D5", 2),
        (4, 0, "C#5", 2), (4, 2, "E5", 2), (4, 4, "A5", 4), (5, 0, "G5", 2), (5, 2, "F#5", 2), (5, 4, "E5", 4),
        (6, 0, "F#5", 3), (6, 3, "E5", 1), (6, 4, "D5", 4), (7, 0, "E5", 8),
        (8, 0, "F#5", 2), (8, 2, "D5", 2), (8, 4, "B4", 4), (9, 0, "D5", 2), (9, 2, "B4", 2), (9, 4, "G4", 4),
        (10, 0, "A4", 2), (10, 2, "D5", 2), (10, 4, "F#5", 2), (10, 6, "A5", 2), (11, 0, "G5", 4), (11, 4, "E5", 4),
        (12, 0, "D5", 2), (12, 2, "E5", 2), (12, 4, "G5", 4), (13, 0, "F#5", 2), (13, 2, "E5", 2), (13, 4, "C#5", 4),
        (14, 0, "D5", 8), (15, 0, "A4", 2), (15, 2, "B4", 2), (15, 4, "C#5", 4),
    ]
    flute = [(b * BAR + o * E, n(k), l * E, 66, 6) for b, o, k, l in mel]
    ln = 2 * bars * BAR
    t = [
        track("Strum", "guitar", L(gtr, bars), 60, -12, [reverb(.6, 8000, .5)], length=ln),
        track("Slap bass", "bass", L(bass, bars), 64, 0, length=ln),
        track("Whistle", "flute", L(flute, bars), 50, 6, [delay(.227, .22, .25), reverb(.75, 9000, .6)], env=True, att=.04, rel=.2, length=ln),
        track("Kick", "kick", L(kick, bars), 40, 0, length=ln),
        track("Hooves", "wood", L(wood, bars), 46, -30, [reverb(.5, 6000, .4)], length=ln),
        track("Shaker", "shaker", L(shaker, bars), 30, 25, length=ln),
    ]
    return bpm, bars, project(bpm, t)


# ---------------------------------------------------------------- Saloon dice: "Last Chair at the Copper Pot"
def saloon():
    bpm, bars = 104, 16
    # honky-tonk stride in G: G G7 C C#dim G E7 A7 D7, then turnaround
    prog = [("G2", ["B3", "D4", "G4"]), ("D2", ["B3", "F4", "G4"]), ("C2", ["C4", "E4", "G4"]), ("C#2", ["C#4", "E4", "A#4"]),
            ("D2", ["B3", "D4", "G4"]), ("E2", ["B3", "D4", "G#4"]), ("A2", ["C#4", "E4", "G4"]), ("D2", ["C4", "F#4", "A4"])] * 2
    prog[15] = ("D2", ["C4", "D4", "F#4"])
    lh, rh, bass, rim, shaker = [], [], [], [], []
    for b, (root, ch) in enumerate(prog):
        t0, r = b * BAR, n(root)
        sw = lambda i: i * E + (6 if i % 2 else 0)
        # stride left hand: bass - chord - bass(fifth) - chord
        lh += [(t0, r + 12, Q - 6, 70, -10), (t0 + 2 * Q, r + 19, Q - 6, 64, -10)]
        for beat in (1, 3):
            for k in ch: lh.append((t0 + beat * Q, n(k) - 12, Q - 10, 44, -6))
        bass += [(t0, r, Q, 70, 0), (t0 + 2 * Q, r + 7, Q, 62, 0)]
        rim += [(t0 + Q, 57, E, 34, 15), (t0 + 3 * Q, 57, E, 34, 15)]
        for i in range(8): shaker.append((t0 + sw(i), 57, E, 22 if i % 2 else 14, 30))
    mel = [
        (0, 0, "D5", 1), (0, 1, "E5", 1), (0, 2, "G5", 3), (0, 5, "E5", 1), (0, 6, "D5", 2), (1, 0, "B4", 4), (1, 5, "A4", 1), (1, 6, "B4", 2),
        (2, 0, "C5", 2), (2, 2, "E5", 2), (2, 4, "G5", 2), (2, 6, "A5", 2), (3, 0, "A#5", 1), (3, 1, "A5", 1), (3, 2, "G5", 2), (3, 4, "E5", 4),
        (4, 0, "D5", 3), (4, 3, "B4", 1), (4, 4, "G4", 4), (5, 0, "G#4", 2), (5, 2, "B4", 2), (5, 4, "D5", 2), (5, 6, "E5", 2),
        (6, 0, "C#5", 2), (6, 2, "E5", 2), (6, 4, "G5", 2), (6, 6, "E5", 2), (7, 0, "F#5", 2), (7, 2, "A5", 2), (7, 4, "D5", 4),
        (10, 0, "G5", 2), (10, 2, "E5", 2), (10, 4, "C5", 4), (11, 0, "A#4", 2), (11, 2, "C#5", 2), (11, 4, "E5", 4),
        (12, 0, "D5", 2), (12, 2, "G5", 2), (12, 4, "B5", 4), (13, 0, "G#5", 3), (13, 3, "E5", 1), (13, 4, "D5", 4),
        (14, 0, "C#5", 2), (14, 2, "E5", 2), (14, 4, "A5", 2), (14, 6, "G5", 2), (15, 0, "F#5", 2), (15, 2, "D5", 2), (15, 4, "A4", 4),
    ]
    for b, o, k, l in mel:
        t = b * BAR + o * E + (6 if o % 2 else 0)
        rh.append((t, n(k), l * E, 62, 10)); rh.append((t, n(k) - 12, l * E, 36, 10))  # octave doubling, saloon style
    ln = 2 * bars * BAR
    t = [
        track("Stride left hand", "piano", L(lh, bars), 70, -10, [reverb(.55, 7000, .35)], length=ln),
        track("Right hand", "piano", L(rh, bars), 66, 10, [reverb(.55, 7000, .35)], length=ln),
        track("Upright bass", "bass", L(bass, bars), 46, 0, length=ln),
        track("Rim", "rim", L(rim, bars), 34, 15, [reverb(.5, 5000, .4)], length=ln),
        track("Brush", "shaker", L(shaker, bars), 30, 30, length=ln),
    ]
    return bpm, bars, project(bpm, t)


# ---------------------------------------------------------------- Roping: "Dust in the Corral"
def corral():
    bpm, bars = 116, 8
    # E minor two-step with pizzicato: Em | Em | C | D | Em | Em | Am | B
    prog = [("E2", ["E3", "G3", "B3"]), ("E2", ["E3", "G3", "B3"]), ("C2", ["E3", "G3", "C4"]), ("D2", ["D3", "F#3", "A3"]),
            ("E2", ["E3", "G3", "B3"]), ("E2", ["G3", "B3", "E4"]), ("A2", ["A3", "C4", "E4"]), ("B1", ["B2", "D#3", "F#3"])]
    pizz, gtr, kick, wood, cello = [], [], [], [], []
    for b, (root, ch) in enumerate(prog):
        t0, r = b * BAR, n(root)
        cello += [(t0, r + 12, Q, 60, 0), (t0 + 2 * Q, r + 19, Q, 54, 0)]
        for beat in (1, 3):
            for k in ch: gtr.append((t0 + beat * Q, n(k), E, 50, -15))
        kick += [(t0, 57, E, 66, 0), (t0 + 2 * Q, 57, E, 56, 0)]
        wood += [(t0 + Q + E, 57, E, 34, -25), (t0 + 3 * Q + E, 57, E, 30, -25)]
    mel = [(0, 0, "B4", 2), (0, 2, "E5", 2), (0, 4, "G5", 2), (0, 6, "F#5", 2), (1, 0, "E5", 3), (1, 3, "B4", 1), (1, 4, "G4", 4),
           (2, 0, "C5", 2), (2, 2, "E5", 2), (2, 4, "G5", 2), (2, 6, "E5", 2), (3, 0, "F#5", 2), (3, 2, "A5", 2), (3, 4, "D5", 4),
           (4, 0, "E5", 1), (4, 1, "F#5", 1), (4, 2, "G5", 2), (4, 4, "B5", 4), (5, 0, "A5", 2), (5, 2, "G5", 2), (5, 4, "E5", 4),
           (6, 0, "C5", 2), (6, 2, "E5", 2), (6, 4, "A5", 2), (6, 6, "G5", 2), (7, 0, "F#5", 4), (7, 4, "D#5", 4)]
    for b, o, k, l in mel: pizz.append((b * BAR + o * E, n(k), l * E, 72, 8))
    ln = 2 * bars * BAR
    t = [
        track("Pizzicato tune", "pizz", L(pizz, bars), 64, 8, [reverb(.7, 8000, .5)], length=ln),
        track("Guitar chop", "guitar", L(gtr, bars), 58, -15, [reverb(.6, 7000, .4)], length=ln),
        track("Cello bass", "cello", L(cello, bars), 44, 0, [reverb(.6, 4000, .4)], env=True, att=.02, rel=.2, length=ln),
        track("Kick", "kick", L(kick, bars), 40, 0, length=ln),
        track("Wood", "wood", L(wood, bars), 36, -25, length=ln),
    ]
    return bpm, bars, project(bpm, t)


if __name__ == "__main__":
    meta = {}
    for name, fn in [("stage", stage), ("saloon", saloon), ("corral", corral)]:
        bpm, bars, xml = fn()
        (OUT / f"{name}.mmp").write_text(xml)
        meta[name] = {"bpm": bpm, "bars": bars, "loopSeconds": round(bars * 4 * 60 / bpm, 6)}
    (OUT / "arcade-meta.json").write_text(json.dumps(meta, indent=1))
    print(json.dumps(meta))
