#!/usr/bin/env bash
# Levels the sound to -15 LUFS and joins it to the picture: writes pause.mp4.
set -euo pipefail
cd "$(dirname "$0")"
limit="alimiter=limit=0.80:attack=2:release=60:level=0"
norm="loudnorm=I=-15:TP=-1.5:LRA=14"
measured=$(ffmpeg -hide_banner -i sound.wav -af "$limit,$norm:print_format=json" -f null - 2>&1 | sed -n '/^{/,/^}/p')
get() { python3 -c "import json, sys; print(json.load(sys.stdin)['$1'])" <<<"$measured"; }
norm+=":linear=true:measured_I=$(get input_i):measured_TP=$(get input_tp):measured_LRA=$(get input_lra)"
norm+=":measured_thresh=$(get input_thresh):offset=$(get target_offset)"
ffmpeg -y -loglevel error -i picture.mp4 -i sound.wav -map 0:v -map 1:a -af "$limit,$norm,aresample=48000" \
  -c:v copy -c:a aac -b:a 192k -movflags +faststart -shortest pause.mp4
