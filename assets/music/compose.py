#!/usr/bin/env python3
"""Writes the High Noon Showdown score as LMMS projects (.mmp).

All melodies here are original. Instruments are LMMS built-ins: AudioFileProcessor with LMMS's bundled
samples (steel guitar, flute, cello, pizzicato, strings, bells, soft drums) and the native ReverbSC/Delay
effects. Render with render.sh. Loops are written twice so the renderer captures the reverb tail; render.sh
keeps the second pass, which makes a seamless loop.
"""
from pathlib import Path

OUT = Path(__file__).resolve().parent
BAR = 192  # LMMS ticks per 4/4 bar
Q = 48     # quarter note
E = 24     # eighth

# MIDI-style keys in LMMS numbering (A4 = 57, C4 = 48)
def n(name: str) -> int:
    names = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}
    base = names[name[0]]; rest = name[1:]
    if rest.startswith("#"): base += 1; rest = rest[1:]
    elif rest.startswith("b"): base -= 1; rest = rest[1:]
    return base + 12 * int(rest)

# sample -> measured root key (measured fundamental of each bundled sample)
SAMPLES = {
    "guitar": ("instruments/steel_guitar01.ogg", 48),
    "flute": ("instruments/flute01.ogg", 69),
    "cello": ("instruments/cello01.ogg", 38),
    "pizz": ("instruments/violin_pizzicato01.ogg", 55),
    "strings": ("stringsnpads/strings01.ogg", 48),
    "bell": ("misc/dong01.ogg", 50),
    "lowbell": ("misc/dong02.ogg", 38),
    "kick": ("drums/kick_soft01.ogg", 57),
    "shaker": ("drums/shaker01.ogg", 57),
    "wood": ("drums/wood01.ogg", 57),
    "rim": ("drums/sidestick01.ogg", 57),
    "crash": ("drums/ride02.ogg", 57),
}

ENV = ('lspd="0.1" amt="{amt}" pdel="0" hold="0" lspd_denominator="4" latt="0" lpdel="0" lamt="0" lshp="0" '
       'rel="{rel}" syncmode="0" x100="0" ctlenvamt="0" dec="0.5" sustain="1" att="{att}" userwavefile="" lspd_numerator="4"')

def reverb(size=.82, color=9000, wet=1.0):
    return (f'<effect name="reverbsc" on="1" wet="{wet}" gate="0" autoquit="1" autoquit_numerator="4" autoquit_denominator="4" syncmode="0">'
            f'<reverbsc input_gain="0" size="{size}" color="{color}" output_gain="0"/><key/></effect>')

def delay(seconds=.36, feedback=.3, wet=.35):
    return (f'<effect name="delay" on="1" wet="{wet}" gate="0" autoquit="1" autoquit_numerator="4" autoquit_denominator="4" syncmode="0">'
            f'<Delay DelayTimeSamples="{seconds}" FeebackAmount="{feedback}" LfoFrequency="2" LfoAmount="0" OutGain="0"/><key/></effect>')

def track(name, inst, notes, vol=80, pan=0, fx=(), att=0.0, rel=0.1, env=False, length=None):
    src, root = SAMPLES[inst]
    fxs = "".join(fx)
    body = "".join(f'<note pan="{p}" len="{l}" key="{k}" vol="{v}" pos="{t}"/>' for t, k, l, v, p in sorted(notes))
    plen = length or (max((t + l for t, k, l, v, p in notes), default=BAR) // BAR + 1) * BAR
    e = ENV.format(amt=1 if env else 0, att=att, rel=rel)
    return f'''
      <track type="0" name="{name}" muted="0" solo="0">
        <instrumenttrack vol="{vol}" pan="{pan}" fxch="0" basenote="{root}" pitchrange="1" pitch="0" usemasterpitch="1">
          <instrument name="audiofileprocessor"><audiofileprocessor src="{src}" amp="100" interp="1" looped="0" reversed="0" stutter="0" sframe="0" eframe="1" lframe="0"/></instrument>
          <eldata fcut="14000" fres="0.5" ftype="0" fwet="0"><elvol {e}/><elcut {ENV.format(amt=0, att=0, rel=0.1)}/><elres {ENV.format(amt=0, att=0, rel=0.1)}/></eldata>
          <chordcreator chord="0" chord-enabled="0" chordrange="1"/>
          <arpeggiator arpgate="100" arp-enabled="0" arptime_denominator="4" syncmode="0" arprange="1" arpdir="0" arpmode="0" arptime="100" arptime_numerator="4" arp="0"/>
          <fxchain numofeffects="{len(fx)}" enabled="{1 if fx else 0}">{fxs}</fxchain>
        </instrumenttrack>
        <pattern steps="16" len="{plen}" name="{name}" pos="0" muted="0" type="1">{body}</pattern>
      </track>'''

def project(bpm, tracks, master=60):
    return f'''<?xml version="1.0"?>
<!DOCTYPE lmms-project>
<lmms-project version="1.0" creatorversion="1.2.2" creator="LMMS" type="song">
  <head timesig_numerator="4" masterpitch="0" timesig_denominator="4" bpm="{bpm}" mastervol="{master}"/>
  <song>
    <trackcontainer type="song">{"".join(tracks)}
    </trackcontainer>
    <fxmixer><fxchannel soloed="0" muted="0" num="0" name="Master" volume="1"><fxchain numofeffects="0" enabled="0"/></fxchannel></fxmixer>
  </song>
</lmms-project>
'''

def twice(notes, bars):
    """Loops are rendered twice; the second pass carries the first pass's reverb tail -> seamless loop."""
    return notes + [(t + bars * BAR, k, l, v, p) for t, k, l, v, p in notes]

# ---------------------------------------------------------------- Title theme: "Dust on the Main Street"
def title():
    bpm, bars = 84, 16
    # A minor: Am | Am | G | Em | F | F | E | E, then a variation ending on Am
    chords = [("A2", "A3", "C4", "E4"), ("A2", "A3", "C4", "E4"), ("G2", "G3", "B3", "D4"), ("E2", "G3", "B3", "E4"),
              ("F2", "F3", "A3", "C4"), ("F2", "F3", "A3", "C4"), ("E2", "G#3", "B3", "E4"), ("E2", "G#3", "B3", "D4")] * 2
    chords[14] = ("D2", "F3", "A3", "D4"); chords[15] = ("E2", "G#3", "B3", "E4")
    guitar, cello, kick, shaker, wood = [], [], [], [], []
    pick = [0, 2, 1, 3, 2, 1, 3, 2]  # travis-ish fingerpicking order over [bass, 3 strings]
    for b, ch in enumerate(chords):
        keys = [n(x) for x in ch]
        for i, idx in enumerate(pick):
            t = b * BAR + i * E + (4 if i % 2 else 0)  # lazy swing
            k = keys[0] if i == 0 else keys[1 + idx % 3]
            if i == 4: k = keys[0] + 7 if keys[0] + 7 < keys[1] + 12 else keys[0]
            guitar.append((t, k, BAR if i == 0 else Q * 2, 86 if i == 0 else 64 + (i % 3) * 6, -10 if i % 2 else 10))
        cello.append((b * BAR, keys[0] + 0, BAR, 46, 0))
        kick.append((b * BAR, 57, E, 70, 0)); kick.append((b * BAR + 2 * Q + E + 4, 57, E, 40, 0))
        for i in range(8): shaker.append((b * BAR + i * E + (4 if i % 2 else 0), 57, E, 26 if i % 2 else 38, 20))
        wood.append((b * BAR + Q, 57, E, 34, -25)); wood.append((b * BAR + 3 * Q, 57, E, 30, -25))
    # Flute lead enters in the second half: an original phrase built around chord tones.
    mel = [  # (bar, beat offset in eighths, key, length in eighths)
        (8, 0, "E5", 3), (8, 3, "D5", 1), (8, 4, "C5", 4), (9, 0, "A4", 6), (9, 6, "C5", 2),
        (10, 0, "D5", 3), (10, 3, "E5", 1), (10, 4, "D5", 4), (11, 0, "B4", 8),
        (12, 0, "C5", 3), (12, 3, "D5", 1), (12, 4, "E5", 2), (12, 6, "F5", 2), (13, 0, "E5", 6), (13, 6, "C5", 2),
        (14, 0, "D5", 4), (14, 4, "C5", 2), (14, 6, "B4", 2), (15, 0, "A4", 8),
    ]
    flute = [(b * BAR + o * E, n(k), l * E, 70, 0) for b, o, k, l in mel]
    bell = [(0, n("A3"), BAR * 2, 40, 30)]
    t = [
        track("Fingerpicked guitar", "guitar", twice(guitar, bars), 78, 0, [reverb(.78, 8000, .9)], length=2 * bars * BAR),
        track("Low cello drone", "cello", twice(cello, bars), 38, 0, [reverb(.85, 5000)], env=True, att=.25, rel=.6, length=2 * bars * BAR),
        track("Flute whistle", "flute", twice(flute, bars), 52, 8, [delay(.357, .28, .35), reverb(.88, 9000)], env=True, att=.08, rel=.35, length=2 * bars * BAR),
        track("Soft kick", "kick", twice(kick, bars), 36, 0, length=2 * bars * BAR),
        track("Shaker", "shaker", twice(shaker, bars), 30, 20, length=2 * bars * BAR),
        track("Hoof wood", "wood", twice(wood, bars), 34, -25, [reverb(.6, 6000, .5)], length=2 * bars * BAR),
        track("Distant bell", "bell", twice(bell, bars), 30, 30, [reverb(.92, 4000)], length=2 * bars * BAR),
    ]
    return bpm, bars, project(bpm, t)

# ---------------------------------------------------------------- Duel wait loop: "Shadows Shorten"
def duel():
    bpm, bars = 72, 8
    pizz, cello, strings, rim, kick = [], [], [], [], []
    for b in range(bars):
        root = n("D3") if b < 6 else n("C#3")
        for i, step in enumerate([0, 0, 1, 0]):  # D D Eb D ostinato, uneasy semitone
            pizz.append((b * BAR + i * Q, root + step, Q, 60 + (8 if i == 0 else 0), -15))
        for i in range(4): rim.append((b * BAR + i * Q, 57, E, 44 if i % 2 == 0 else 30, 25))  # clock
        kick.append((b * BAR, 57, E, 62, 0)); kick.append((b * BAR + E + 8, 57, E, 44, 0))   # heartbeat
    for b in range(0, bars, 2):
        cello.append((b * BAR, n("D2"), 2 * BAR, 58, 0))
        strings.append((b * BAR, n("D3"), 2 * BAR, 40, -20)); strings.append((b * BAR, n("Eb3") + 12, 2 * BAR, 26, 20))
    t = [
        track("Pizzicato ostinato", "pizz", twice(pizz, bars), 62, -15, [reverb(.7, 7000, .7)], length=2 * bars * BAR),
        track("Cello pedal", "cello", twice(cello, bars), 58, 0, [reverb(.8, 4000)], env=True, att=.6, rel=.8, length=2 * bars * BAR),
        track("Tension strings", "strings", twice(strings, bars), 46, 0, [reverb(.85, 6000)], env=True, att=1.2, rel=1.0, length=2 * bars * BAR),
        track("Clock", "rim", twice(rim, bars), 40, 25, [reverb(.5, 8000, .4)], length=2 * bars * BAR),
        track("Heartbeat", "kick", twice(kick, bars), 42, 0, length=2 * bars * BAR),
    ]
    return bpm, bars, project(bpm, t)

# ---------------------------------------------------------------- Menu ambience loop: "Porch at Dusk"
def menu():
    bpm, bars = 64, 16
    prog = [("D2", "A3", "D4", "F#4"), ("G2", "B3", "D4", "G4"), ("D2", "A3", "D4", "F#4"), ("A2", "C#4", "E4", "A4")] * 4
    prog[12] = ("B2", "B3", "D4", "F#4"); prog[13] = ("G2", "B3", "D4", "G4")
    guitar, strings, bell = [], [], []
    for b, ch in enumerate(prog):
        keys = [n(x) for x in ch]
        guitar.append((b * BAR, keys[0] + 12, BAR, 60, -10))
        for j, k in enumerate(keys[1:]):  # slow rolled chord on beat 3
            guitar.append((b * BAR + 2 * Q + j * 9, k, BAR, 42, 15))
        if b % 4 == 0: strings.append((b * BAR, keys[1], 4 * BAR, 30, 0)); strings.append((b * BAR, keys[3], 4 * BAR, 22, 0))
    for b in (3, 11): bell.append((b * BAR + 3 * Q, n("D4"), 2 * BAR, 34, 40))
    t = [
        track("Porch guitar", "guitar", twice(guitar, bars), 66, 0, [reverb(.86, 7000)], length=2 * bars * BAR),
        track("Evening strings", "strings", twice(strings, bars), 40, 0, [reverb(.9, 5000)], env=True, att=1.5, rel=1.5, length=2 * bars * BAR),
        track("Church bell far off", "bell", twice(bell, bars), 26, 40, [reverb(.95, 3500)], length=2 * bars * BAR),
    ]
    return bpm, bars, project(bpm, t)

# ---------------------------------------------------------------- Bottle Shot loop: "Tin Cups on the Rail"
def bottles():
    """Up-tempo saloon shuffle in G: boom-chick guitar, walking pizzicato bass, woodblock + shaker, flute hook."""
    bpm, bars = 120, 8
    prog = [("G2", "B3", "D4", "G4"), ("G2", "B3", "D4", "G4"), ("C3", "C4", "E4", "G4"), ("G2", "B3", "D4", "G4"),
            ("D3", "A3", "D4", "F#4"), ("C3", "C4", "E4", "G4"), ("D3", "A3", "C4", "F#4"), ("G2", "B3", "D4", "G4")]
    guitar, bass, wood, shaker, kick, flute = [], [], [], [], [], []
    for b, ch in enumerate(prog):
        keys = [n(x) for x in ch]
        root, fifth = keys[0], keys[0] + 7
        for beat in range(4):
            t = b * BAR + beat * Q
            if beat % 2 == 0:  # boom: alternating bass
                guitar.append((t, root if beat == 0 else fifth - 12, Q, 84, -12))
                kick.append((t, 57, E, 58 if beat == 0 else 44, 0))
            else:  # chick: short strum, swung upstroke
                for j, k in enumerate(keys[1:]): guitar.append((t + j * 2, k, E, 60, 12))
                guitar.append((t + E + 6, keys[3], E // 2, 40, 12))
                wood.append((t, 57, E, 38, -25))
            # walking pizz bass one octave up for clarity
            walk = [root, root + 4, fifth, root + 9][beat] if b % 2 else [root, root + 2, root + 4, fifth][beat]
            bass.append((t, walk + 12, Q - 6, 62, -5))
        for i in range(8): shaker.append((b * BAR + i * E + (6 if i % 2 else 0), 57, E, 22 if i % 2 else 32, 25))
    # original flute hook, two phrases (question / answer)
    mel = [(0, 0, "D5", 2), (0, 2, "B4", 1), (0, 3, "D5", 1), (0, 4, "G5", 3), (1, 0, "E5", 2), (1, 2, "D5", 2), (1, 4, "B4", 4),
           (2, 0, "C5", 2), (2, 2, "E5", 2), (2, 4, "G5", 2), (2, 6, "E5", 2), (3, 0, "D5", 6),
           (4, 0, "F#5", 2), (4, 2, "E5", 1), (4, 3, "D5", 1), (4, 4, "A4", 4), (5, 0, "E5", 2), (5, 2, "G5", 2), (5, 4, "E5", 2), (5, 6, "C5", 2),
           (6, 0, "D5", 2), (6, 2, "C5", 2), (6, 4, "A4", 2), (6, 6, "F#4", 2), (7, 0, "G4", 6)]
    for bar, off, k, l in mel:
        t = bar * BAR + off * E + (6 if off % 2 else 0)
        flute.append((t, n(k), l * E - 4, 66, 6))
    t = [
        track("Boom-chick guitar", "guitar", twice(guitar, bars), 72, 0, [reverb(.6, 8000, .6)], length=2 * bars * BAR),
        track("Walking pizz bass", "pizz", twice(bass, bars), 60, -5, [reverb(.5, 6000, .4)], length=2 * bars * BAR),
        track("Flute hook", "flute", twice(flute, bars), 48, 6, [delay(.25, .2, .25), reverb(.75, 9000, .7)], env=True, att=.03, rel=.25, length=2 * bars * BAR),
        track("Woodblock", "wood", twice(wood, bars), 34, -25, [reverb(.5, 7000, .4)], length=2 * bars * BAR),
        track("Shaker", "shaker", twice(shaker, bars), 30, 25, length=2 * bars * BAR),
        track("Soft kick", "kick", twice(kick, bars), 38, 0, length=2 * bars * BAR),
    ]
    return bpm, bars, project(bpm, t)

# ---------------------------------------------------------------- Stings
def victory():
    bpm = 96
    strum = [(i * 3, n(k), 2 * BAR, 90, 0) for i, k in enumerate(["A2", "E3", "A3", "C#4", "E4", "A4"])]
    strum += [(Q + E + i * 3, n(k), 2 * BAR, 80, 0) for i, k in enumerate(["D3", "A3", "D4", "F#4"])]
    strum += [(2 * Q + i * 3, n(k), 3 * BAR, 100, 0) for i, k in enumerate(["A2", "E3", "A3", "C#4", "E4", "A4"])]
    flute = [(Q + E, n("E5"), E, 80, 0), (2 * Q, n("A5"), 6 * Q, 86, 0)]
    perc = [(0, 57, E, 80, 0), (2 * Q, 57, E, 90, 0)]
    crash = [(2 * Q, 57, 2 * BAR, 40, 0)]
    t = [track("Strum", "guitar", strum, 82, 0, [reverb(.8, 9000)]),
         track("Flute call", "flute", flute, 58, 0, [reverb(.85, 9000)], env=True, att=.05, rel=.8),
         track("Kick", "kick", perc, 62), track("Ride", "crash", crash, 32, 0, [reverb(.7, 8000)])]
    return bpm, 0, project(bpm, t)

def defeat():
    bpm = 60
    gtr = [(i * Q, n(k), 2 * BAR, 74 - i * 6, 0) for i, k in enumerate(["E4", "D4", "C4", "B3"])]
    gtr += [(4 * Q + i * 5, n(k), 2 * BAR, 70, 0) for i, k in enumerate(["A2", "E3", "A3", "C4"])]
    cello = [(3 * Q, n("A2"), 2 * BAR, 60, 0)]
    bell = [(4 * Q, n("A2"), 2 * BAR, 44, 0)]
    t = [track("Falling guitar", "guitar", gtr, 76, 0, [reverb(.85, 6000)]),
         track("Cello", "cello", cello, 56, 0, [reverb(.85, 4000)], env=True, att=.4, rel=1.5),
         track("Low bell", "lowbell", bell, 40, 0, [reverb(.92, 3000)])]
    return bpm, 0, project(bpm, t)

if __name__ == "__main__":
    import json
    meta = {}
    for name, fn in [("title", title), ("duel", duel), ("menu", menu), ("bottles", bottles), ("victory", victory), ("defeat", defeat)]:
        bpm, bars, xml = fn()
        (OUT / f"{name}.mmp").write_text(xml)
        meta[name] = {"bpm": bpm, "bars": bars, "loopSeconds": round(bars * 4 * 60 / bpm, 6) if bars else None}
    (OUT / "meta.json").write_text(json.dumps(meta, indent=1))
    print(json.dumps(meta))
