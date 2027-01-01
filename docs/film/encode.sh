#!/usr/bin/env bash
# Run from the repository root after rendering with take.mjs.
set -euo pipefail
dir=out/film/cut01
shopt -s nullglob
score=("$dir"/score/*.wav)
if (( $# == 1 )); then score=("$1"); fi
if (( $# > 1 || ${#score[@]} != 1 )); then
  echo 'Supply one 30-second WAV as an argument or put it in out/film/cut01/score/' >&2
  exit 1
fi
node docs/film/finish.mjs | "${FFMPEG:-ffmpeg}" -v error -y \
  -f rawvideo -pix_fmt rgba -s 480x270 -framerate 24 -i - -i "${score[0]}" \
  -map 0:v -map 1:a -vf 'scale=1920:1080:flags=neighbor:out_color_matrix=bt709,format=yuv420p' \
  -color_primaries bt709 -color_trc bt709 -colorspace bt709 \
  -c:v libx264 -preset fast -crf 13 -threads 5 -c:a aac -b:a 256k -ar 48000 \
  -t 30 -movflags +faststart -metadata title='ASH — 窗边那盏灯' "$dir/print.mp4"
mv "$dir/print.mp4" out/film/Ash-01.mp4
