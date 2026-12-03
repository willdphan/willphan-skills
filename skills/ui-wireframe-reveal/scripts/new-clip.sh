#!/bin/sh
# Makes a new clip's project from the template and builds it.
# usage: new-clip.sh <project folder> [<name>] [--from <export.json> [<pictures folder>]]
#   <name> (default: the folder's name) names the delivered video, <project>/<name>-16x9.mp4.
#   --from: the JSON scripts/figma-export.js returned for a Figma frame. The page, its pieces, marks, motion and
#           camera are then written from it by rule (figma_to_page.py), so the same frame always gives the same clip.
#           <pictures folder> holds the export's rasters as <node id with "-" for ":">.png.
# Without --from it builds the sample card, to edit by hand (SKILL.md, "By hand").
set -e
skill=$(cd "$(dirname "$0")/.." && pwd)
[ -n "$1" ] || { echo "usage: new-clip.sh <project folder> [<name>] [--from <export.json> [<pictures folder>]]"; exit 1; }
proj="$1"; name="$(basename "$proj")"; from=""; pics=""
shift
if [ -n "$1" ] && [ "$1" != "--from" ]; then name="$1"; shift; fi
if [ "$1" = "--from" ]; then from=$(cd "$(dirname "$2")" && pwd)/$(basename "$2"); [ -n "$3" ] && pics=$(cd "$3" && pwd); fi
[ -e "$proj" ] && { echo "$proj is already there"; exit 1; }
command -v node >/dev/null && command -v ffmpeg >/dev/null && command -v python3 >/dev/null || { echo "needs node 18+, ffmpeg and python3"; exit 1; }
mkdir -p "$proj"
cp -R "$skill/template/." "$proj/"
cp "$skill/scripts/theme.mjs" "$proj/design/how-it-was-made/theme.mjs"
cp "$skill/scripts/snapshot.sh" "$proj/design/how-it-was-made/snapshot.sh"
mkdir -p "$proj/film-source/out" "$proj/clip-editor" "$proj/looks" "$proj/snapshots"
if [ -n "$from" ]; then
  [ -n "$pics" ] && cp "$pics"/*.png "$proj/design/how-it-was-made/" 2>/dev/null || true
  python3 "$skill/scripts/figma_to_page.py" "$from" "$proj/design/how-it-was-made"
fi
python3 "$proj/design/how-it-was-made/build.py"
cd "$proj/film-source"
node tools/render.mjs --site site --format landscape --info > out/info.json
node tools/write_film_json.mjs out/info.json ../clip-editor/film.json "../$name-16x9.mp4"
# the renderer delivers the cut video only when film.json also names the whole film ("master") and the source
python3 -c "import json,sys; p=sys.argv[1]; d=json.load(open(p)); d.update(master='../film-source/out/film.mp4', source='../film-source'); json.dump(d, open(p, 'w'), indent=2)" ../clip-editor/film.json
echo "made $proj: edit design/how-it-was-made/, then python3 design/how-it-was-made/build.py"
echo "to turn its dials by hand: node $proj/dials/server.mjs"
