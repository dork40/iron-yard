#!/usr/bin/env python3
"""Scores for the online arcade party games (site/arcade/brawl, site/arcade/derby). Original melodies, LMMS
built-in samples only, same helpers and loop trick as compose.py / arcade.py. Render with mp-render.sh."""
import json
from pathlib import Path
import compose as C
from compose import n, BAR, Q, E, track, project, twice, reverb, delay

C.SAMPLES["piano"] = ("instruments/piano01.ogg", 48)
C.SAMPLES["bass"] = ("instruments/bassslap01.ogg", 36)
OUT = Path(__file__).resolve().parent
S = 12  # sixteenth in ticks (BAR = 192)


# ---------------------------------------------------------------- Bottle Brawl: "Somebody Owes the Piano Man"
def brawl():
    """Fast ragtime two-step in C: oom-pah left hand, syncopated right hand, slap bass, rim on the backbeat."""
    bpm, bars = 156, 16
    prog = [("C2", ["E3", "G3", "C4"]), ("C2", ["E3", "G3", "C4"]), ("A1", ["E3", "A3", "C#4"]), ("A1", ["E3", "G3", "C#4"]),
            ("D2", ["F3", "A3", "D4"]), ("G1", ["F3", "B3", "D4"]), ("C2", ["E3", "G3", "C4"]), ("G1", ["F3", "G3", "B3"]),
            ("F2", ["F3", "A3", "C4"]), ("F#2", ["F#3", "A3", "C4"]), ("C2", ["E3", "G3", "C4"]), ("A1", ["E3", "G3", "C#4"]),
            ("D2", ["F3", "A3", "D4"]), ("G1", ["F3", "B3", "D4"]), ("C2", ["E3", "G3", "C4"]), ("G1", ["D3", "F3", "B3"])]
    lh, bass, rim, kick, shaker, rh = [], [], [], [], [], []
    for b, (root, ch) in enumerate(prog):
        t0, r = b * BAR, n(root)
        lh += [(t0, r + 12, Q - 8, 72, -12), (t0 + 2 * Q, r + 19, Q - 8, 64, -12)]
        for beat in (1, 3):
            for k in ch: lh.append((t0 + beat * Q, n(k), E, 46, -8))
        bass += [(t0, r, E + 6, 80, 0), (t0 + Q + E, r + 7, E, 56, 0), (t0 + 2 * Q, r + 7, E + 6, 72, 0), (t0 + 3 * Q + E, r + 12, E, 52, 0)]
        rim += [(t0 + Q, 57, E, 40, 12), (t0 + 3 * Q, 57, E, 40, 12)]
        kick += [(t0, 57, E, 60, 0), (t0 + 2 * Q, 57, E, 52, 0)]
        for i in range(8): shaker.append((t0 + i * E, 57, E, 24 if i % 2 else 14, 28))
    # syncopated ragtime hook: (bar, sixteenth, note, sixteenths)
    mel = [(0, 0, "E5", 2), (0, 2, "G5", 1), (0, 3, "C6", 3), (0, 6, "G5", 2), (0, 8, "E5", 1), (0, 9, "D#5", 1), (0, 10, "E5", 2), (0, 12, "G5", 4),
           (1, 0, "A5", 2), (1, 3, "G5", 3), (1, 6, "E5", 2), (1, 8, "C5", 6),
           (2, 0, "C#5", 2), (2, 2, "E5", 1), (2, 3, "A5", 3), (2, 6, "E5", 2), (2, 8, "G5", 3), (2, 11, "F5", 1), (2, 12, "E5", 4),
           (3, 0, "C#5", 2), (3, 3, "E5", 3), (3, 6, "A5", 2), (3, 8, "G5", 8),
           (4, 0, "F5", 2), (4, 2, "A5", 1), (4, 3, "D6", 3), (4, 6, "A5", 2), (4, 8, "F5", 2), (4, 10, "D5", 2), (4, 12, "F5", 4),
           (5, 0, "G5", 2), (5, 3, "F5", 3), (5, 6, "D5", 2), (5, 8, "B4", 4), (5, 12, "D5", 4),
           (6, 0, "C5", 2), (6, 2, "E5", 2), (6, 4, "G5", 2), (6, 6, "C6", 2), (6, 8, "B5", 1), (6, 9, "C6", 1), (6, 10, "B5", 2), (6, 12, "G5", 4),
           (7, 0, "F5", 3), (7, 3, "E5", 3), (7, 6, "D5", 2), (7, 8, "B4", 4), (7, 12, "G4", 4),
           (8, 0, "A5", 2), (8, 2, "C6", 1), (8, 3, "F5", 3), (8, 6, "A5", 2), (8, 8, "C6", 4), (8, 12, "A5", 4),
           (9, 0, "A5", 2), (9, 2, "C6", 1), (9, 3, "F#5", 3), (9, 6, "A5", 2), (9, 8, "D#6", 4), (9, 12, "C6", 4),
           (10, 0, "G5", 2), (10, 3, "E5", 3), (10, 6, "C5", 2), (10, 8, "E5", 2), (10, 10, "G5", 2), (10, 12, "C6", 4),
           (11, 0, "A5", 2), (11, 3, "G5", 3), (11, 6, "E5", 2), (11, 8, "C#5", 8),
           (12, 0, "D5", 2), (12, 2, "F5", 2), (12, 4, "A5", 2), (12, 6, "D6", 2), (12, 8, "C6", 2), (12, 10, "A5", 2), (12, 12, "F5", 4),
           (13, 0, "G5", 3), (13, 3, "F5", 1), (13, 4, "D5", 2), (13, 6, "B4", 2), (13, 8, "D5", 4), (13, 12, "F5", 4),
           (14, 0, "E5", 2), (14, 2, "G5", 2), (14, 4, "C6", 4), (14, 8, "G5", 2), (14, 10, "E5", 2), (14, 12, "C5", 4),
           (15, 0, "D5", 4), (15, 4, "G4", 4), (15, 8, "B4", 4), (15, 12, "D5", 4)]
    for b, o, k, l in mel:
        rh.append((b * BAR + o * S, n(k), l * S, 64, 8)); rh.append((b * BAR + o * S, n(k) - 12, l * S, 34, 8))
    ln = 2 * bars * BAR
    t = [
        track("Left hand", "piano", twice(lh, bars), 70, -12, [reverb(.5, 7000, .3)], length=ln),
        track("Rag hook", "piano", twice(rh, bars), 68, 8, [reverb(.5, 7000, .3)], length=ln),
        track("Slap bass", "bass", twice(bass, bars), 50, 0, length=ln),
        track("Rim", "rim", twice(rim, bars), 36, 12, [reverb(.45, 5000, .35)], length=ln),
        track("Kick", "kick", twice(kick, bars), 38, 0, length=ln),
        track("Brush", "shaker", twice(shaker, bars), 28, 28, length=ln),
    ]
    return bpm, bars, project(bpm, t)


# ---------------------------------------------------------------- Dust Devil Derby: "Dry Wash Handicap"
def derby():
    """Driving A-minor gallop: pizzicato ostinato in triplet-feel sixteenths, cello roots, flute call over the top."""
    bpm, bars = 144, 16
    prog = [("A1", ["A3", "C4", "E4"]), ("A1", ["A3", "C4", "E4"]), ("F1", ["A3", "C4", "F4"]), ("G1", ["B3", "D4", "G4"]),
            ("A1", ["A3", "C4", "E4"]), ("A1", ["A3", "C4", "E4"]), ("D2", ["A3", "D4", "F4"]), ("E1", ["G#3", "B3", "E4"]),
            ("F1", ["A3", "C4", "F4"]), ("G1", ["B3", "D4", "G4"]), ("C2", ["G3", "C4", "E4"]), ("A1", ["A3", "C4", "E4"]),
            ("D2", ["A3", "D4", "F4"]), ("F1", ["A3", "C4", "F4"]), ("E1", ["G#3", "B3", "E4"]), ("E1", ["G#3", "B3", "D4"])]
    pizz, cello, kick, wood, shaker, gtr = [], [], [], [], [], []
    for b, (root, ch) in enumerate(prog):
        t0, r = b * BAR, n(root)
        cello += [(t0, r + 12, Q + E, 66, 0), (t0 + 2 * Q, r + 12, Q, 58, 0), (t0 + 3 * Q, r + 19, Q, 54, 0)]
        notes = [n(k) for k in ch]
        for beat in range(4):  # gallop: long-short-short on each beat
            t = t0 + beat * Q
            pizz += [(t, notes[0], E, 60, -15), (t + E, notes[1], S, 44, -15), (t + E + S, notes[2], S, 44, -15)]
            wood += [(t, 57, S, 40, -25), (t + E, 57, S, 24, -25), (t + E + S, 57, S, 28, -25)]
        for beat in (1, 3):
            for k in notes: gtr.append((t0 + beat * Q, k - 12, E, 40, 18))
        kick += [(t0, 57, E, 66, 0), (t0 + Q + E, 57, E, 40, 0), (t0 + 2 * Q, 57, E, 60, 0)]
        for i in range(8): shaker.append((t0 + i * E, 57, E, 22 if i % 2 else 12, 30))
    mel = [(0, 0, "E5", 6), (0, 6, "A5", 2), (1, 0, "C6", 4), (1, 4, "B5", 2), (1, 6, "A5", 2),
           (2, 0, "C6", 3), (2, 3, "A5", 1), (2, 4, "F5", 4), (3, 0, "G5", 2), (3, 2, "B5", 2), (3, 4, "D6", 4),
           (4, 0, "E6", 6), (4, 6, "D6", 2), (5, 0, "C6", 2), (5, 2, "B5", 2), (5, 4, "A5", 4),
           (6, 0, "F5", 2), (6, 2, "A5", 2), (6, 4, "D6", 4), (7, 0, "B5", 4), (7, 4, "G#5", 4),
           (8, 0, "A5", 2), (8, 2, "C6", 2), (8, 4, "F6", 4), (9, 0, "D6", 2), (9, 2, "B5", 2), (9, 4, "G5", 4),
           (10, 0, "E6", 3), (10, 3, "D6", 1), (10, 4, "C6", 2), (10, 6, "G5", 2), (11, 0, "A5", 8),
           (12, 0, "F5", 2), (12, 2, "A5", 2), (12, 4, "D6", 2), (12, 6, "F6", 2), (13, 0, "E6", 2), (13, 2, "C6", 2), (13, 4, "A5", 4),
           (14, 0, "G#5", 2), (14, 2, "B5", 2), (14, 4, "E6", 4), (15, 0, "D6", 4), (15, 4, "B5", 4)]
    flute = [(b * BAR + o * E, n(k), l * E, 62, 6) for b, o, k, l in mel]
    ln = 2 * bars * BAR
    t = [
        track("Gallop pizz", "pizz", twice(pizz, bars), 58, -15, [reverb(.6, 8000, .4)], length=ln),
        track("Cello", "cello", twice(cello, bars), 48, 0, [reverb(.6, 4000, .4)], env=True, att=.02, rel=.2, length=ln),
        track("Flute call", "flute", twice(flute, bars), 48, 6, [delay(.208, .2, .22), reverb(.75, 9000, .6)], env=True, att=.04, rel=.2, length=ln),
        track("Guitar chop", "guitar", twice(gtr, bars), 46, 18, [reverb(.5, 7000, .35)], length=ln),
        track("Kick", "kick", twice(kick, bars), 42, 0, length=ln),
        track("Hooves", "wood", twice(wood, bars), 44, -25, [reverb(.5, 6000, .4)], length=ln),
        track("Shaker", "shaker", twice(shaker, bars), 26, 30, length=ln),
    ]
    return bpm, bars, project(bpm, t)


if __name__ == "__main__":
    meta = {}
    for name, fn in [("brawl", brawl), ("derby", derby)]:
        bpm, bars, xml = fn()
        (OUT / f"{name}.mmp").write_text(xml)
        meta[name] = {"bpm": bpm, "bars": bars, "loopSeconds": round(bars * 4 * 60 / bpm, 6)}
    (OUT / "mp-meta.json").write_text(json.dumps(meta, indent=1))
    print(json.dumps(meta))
