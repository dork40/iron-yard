#!/usr/bin/env bash
# Renders the online party-game scores (arcade_mp.py) to seamless Opus loops in site/arcade/audio/.
set -euo pipefail
cd "$(dirname "$0")"
python3 arcade_mp.py >/dev/null
mkdir -p build ../../site/arcade/audio
for name in ${ONLY:-brawl derby}; do
  lmms render "$name.mmp" -f wav -s 48000 -i sincbest -o "build/$name.wav" >/dev/null 2>&1
  loop=$(python3 -c "import json;print(json.load(open('mp-meta.json'))['$name']['loopSeconds'])")
  ffmpeg -v error -y -i "build/$name.wav" -af "atrim=start=$loop:duration=$loop,asetpts=N/SR/TB" "build/$name.trim.wav"
  i=$(ffmpeg -nostats -i "build/$name.trim.wav" -af ebur128 -f null - 2>&1 | awk '/^ +I:/{v=$2} END{print v}')
  gain=$(python3 -c "print(-19 - ($i))")
  ffmpeg -v error -y -i "build/$name.trim.wav" -af "volume=${gain}dB,alimiter=limit=0.84:attack=2:release=60:level=false" "build/$name.cut.wav"
  ffmpeg -v error -y -i "build/$name.cut.wav" -c:a libopus -b:a 72k -vbr on "../../site/arcade/audio/$name.ogg"
  echo "$name: input ${i} LUFS -> -19"
done
ls -l ../../site/arcade/audio
