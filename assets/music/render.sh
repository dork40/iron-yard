#!/usr/bin/env bash
# Renders the LMMS projects and encodes small Opus files into public/audio/.
# Loops: the project plays the loop twice; we keep the second pass, which already carries the
# first pass's reverb tail, so the loop point is seamless. Levels are matched to a LUFS target.
set -euo pipefail
cd "$(dirname "$0")"
python3 compose.py >/dev/null
mkdir -p build ../../public/audio
declare -A cap=([victory]=6 [defeat]=7.5)
declare -A target=([title]=-17 [menu]=-21 [duel]=-20 [bottles]=-20 [victory]=-16 [defeat]=-18)
for name in ${ONLY:-title duel menu bottles victory defeat}; do
  lmms render "$name.mmp" -f wav -s 48000 -i sincbest -o "build/$name.wav" >/dev/null 2>&1
  loop=$(python3 -c "import json;print(json.load(open('meta.json'))['$name']['loopSeconds'] or '')")
  if [ -n "$loop" ]; then trim="atrim=start=$loop:duration=$loop,asetpts=N/SR/TB"
  else end=$(python3 tail_end.py "build/$name.wav" "${cap[$name]}"); trim="atrim=end=$end,afade=t=out:st=$(python3 -c "print($end-1.2)"):d=1.2"; fi
  ffmpeg -v error -y -i "build/$name.wav" -af "$trim" "build/$name.trim.wav"
  i=$(ffmpeg -nostats -i "build/$name.trim.wav" -af ebur128 -f null - 2>&1 | awk '/^ +I:/{v=$2} END{print v}')
  gain=$(python3 -c "print(${target[$name]} - ($i))")
  ffmpeg -v error -y -i "build/$name.trim.wav" -af "volume=${gain}dB,alimiter=limit=0.84:attack=2:release=60:level=false" "build/$name.cut.wav"
  ffmpeg -v error -y -i "build/$name.cut.wav" -c:a libopus -b:a 80k -vbr on "../../public/audio/$name.ogg"
done
ls -l ../../public/audio
