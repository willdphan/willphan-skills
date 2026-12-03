#!/bin/sh
# Renders stills of the clip at the moments that matter and lays them out as one sheet, without rendering the film.
# usage: stills.sh <project folder> <out folder> [<query>] [<times>]
#   <query>  page parameters to try without building (e.g. "walltone=.8&bevel=5"); "" for none
#   <times>  film seconds, comma separated. By default the four moments are read off the clip's own beats (INFO.beats),
#            so they follow the dial panel's timeline: the drawing just complete, the glass in the air, the UI a second
#            after it is in, and the last frame. As built (the demo) that is 3.6, 4.05, 5.9 and 8.3. The clip shows film
#            time minus its start (INFO.clip.start, .433 as built: the film's frame 26).
# Writes <out>/landscape-s-t<time>.png for each and <out>/sheet.png (2 x 2 of the first four in the order given, half size).
set -e
proj="$1"; out="$2"; query="${3:-}"; times="${4:-}"
[ -n "$proj" ] && [ -n "$out" ] || { echo "usage: stills.sh <project folder> <out folder> [<query>] [<times>]"; exit 1; }
mkdir -p "$out"; out=$(cd "$out" && pwd)
cd "$proj/film-source"
if [ -z "$times" ]; then
  moments="(i => i.beats ? [i.beats.drawing.duration + .01, i.beats.glass[0] ? i.beats.glass[0].at + .41 : i.beats.drawing.duration + .46, i.beats.page ? i.beats.page.at + i.beats.page.duration + 1.06 : i.clip.length - 2.5, i.clip.length - .133].map(t => (i.clip.start + t).toFixed(2)).join(',') : '3.6,4.05,5.9,8.3')(INFO)"
  if [ -n "$query" ]; then times=$(node tools/render.mjs --site site --format landscape --query "$query" --eval "$moments" | tail -1 | tr -d '"')
  else times=$(node tools/render.mjs --site site --format landscape --eval "$moments" | tail -1 | tr -d '"'); fi
fi
if [ -n "$query" ]; then node tools/render.mjs --site site --format landscape --stills "$times" --out "$out" --tag s --query "$query" >/dev/null
else node tools/render.mjs --site site --format landscape --stills "$times" --out "$out" --tag s >/dev/null; fi
cd "$out"
set -- $(for t in $(echo "$times" | tr ',' ' '); do printf 'landscape-s-t%.2f.png ' "$t"; done)
[ $# -ge 4 ] && ffmpeg -loglevel error -y -i "$1" -i "$2" -i "$3" -i "$4" -filter_complex \
  "[0]scale=960:-1[a];[1]scale=960:-1[b];[2]scale=960:-1[c];[3]scale=960:-1[d];[a][b]hstack[t];[c][d]hstack[u];[t][u]vstack" sheet.png
ls -1 "$out"
