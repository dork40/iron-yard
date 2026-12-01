#!/usr/bin/env python3
"""Prints the time (s) where a rendered sting has decayed below -60 dBFS, plus a short margin."""
import subprocess, sys, numpy as np
raw = subprocess.run(["ffmpeg", "-v", "quiet", "-i", sys.argv[1], "-ac", "1", "-ar", "8000", "-f", "f32le", "-"], capture_output=True).stdout
x = np.abs(np.frombuffer(raw, np.float32)); loud = np.nonzero(x > 10 ** (-60 / 20))[0]
cap = float(sys.argv[2]) * 8000 if len(sys.argv) > 2 else len(x)
print(round(min(len(x), cap, (loud[-1] if len(loud) else 0) + 2400) / 8000, 3))
