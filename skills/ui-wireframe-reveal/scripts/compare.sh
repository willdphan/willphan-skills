#!/bin/sh
# Sets a clip beside a reference clip: a side-by-side video (reference left, clip right), and a sheet of the two at the clip's four moments
# (the drawing, the glass in the air, the UI just in, the last frame), each row reference | clip.
# usage: compare.sh <reference.mp4> <clip.mp4> <out folder>
set -e
ref="$1"; clip="$2"; out="$3"
[ -n "$out" ] || { echo "usage: compare.sh <reference.mp4> <clip.mp4> <out folder>"; exit 1; }
mkdir -p "$out"
ffmpeg -loglevel error -y -i "$ref" -i "$clip" -filter_complex \
  "[0]scale=960:-1[a];[1]scale=960:-1[b];[a][b]hstack" \
  -c:v libx264 -crf 18 -pix_fmt yuv420p "$out/side-by-side.mp4"
i=0
for t in 3.17 3.97 5.47 7.95; do
  i=$((i + 1))
  ffmpeg -loglevel error -y -ss "$t" -i "$ref" -frames:v 1 -vf scale=960:-1 "$out/r$i.png"
  ffmpeg -loglevel error -y -ss "$t" -i "$clip" -frames:v 1 -vf scale=960:-1 "$out/c$i.png"
  ffmpeg -loglevel error -y -i "$out/r$i.png" -i "$out/c$i.png" -filter_complex hstack "$out/row$i.png"
done
ffmpeg -loglevel error -y -i "$out/row1.png" -i "$out/row2.png" -i "$out/row3.png" -i "$out/row4.png" -filter_complex "vstack=inputs=4" "$out/sheet.png"
rm -f "$out"/r?.png "$out"/c?.png "$out"/row?.png
# how far apart the two are, frame by frame (PSNR in dB: above about 30 the two read as the same picture)
ffmpeg -i "$ref" -i "$clip" -lavfi "[0][1]psnr" -f null - 2>&1 | grep -o "average:[0-9.inf]*" | sed 's/^/PSNR /'
ls -1 "$out"
