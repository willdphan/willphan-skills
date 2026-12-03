#!/bin/sh
# Keeps or brings back a whole state of a film: its page, its rendered clips, the uncut film, the delivered video, the
# cut and the editor's film.json. Take one before every change the director might take back; restoring is a copy.
# usage: snapshot.sh save    <project folder> <snapshots folder> <name>
#        snapshot.sh restore <project folder> <snapshots folder> <name>
#        snapshot.sh list    <snapshots folder>
# <project folder> is the one new-film.sh made (it holds film-source/ and clip-editor/).
set -e
cmd="$1"
if [ "$cmd" = list ]; then ls -1 "$2"; exit 0; fi
[ $# -eq 4 ] || { echo "usage: snapshot.sh save|restore <project folder> <snapshots folder> <name>"; exit 1; }
proj="$2"; snap="$3/$4"
video=$(python3 -c "import json,os,sys; d=json.load(open(sys.argv[1])); print(os.path.normpath(os.path.join(os.path.dirname(sys.argv[1]), d['video'])))" "$proj/clip-editor/film.json")
src="$proj/film-source"
if [ "$cmd" = save ]; then
  [ -e "$snap" ] && { echo "$snap is already there"; exit 1; }
  mkdir -p "$snap"
  cp -R "$src/site" "$snap/site"
  [ -d "$src/out/clips" ] && cp -R "$src/out/clips" "$snap/clips"
  [ -d "$src/out/cut" ] && cp -R "$src/out/cut" "$snap/cut"
  for f in film.mp4 blur-frames.json; do [ -f "$src/out/$f" ] && cp "$src/out/$f" "$snap/$f"; done
  for f in film.json cut.json; do [ -f "$proj/clip-editor/$f" ] && cp "$proj/clip-editor/$f" "$snap/$f"; done
  [ -f "$proj/design/how-it-was-made/dials.json" ] && cp "$proj/design/how-it-was-made/dials.json" "$snap/dials.json"      # the dials the take was made with
  [ -f "$video" ] && cp "$video" "$snap/delivered.mp4"
  echo "saved $snap"
elif [ "$cmd" = restore ]; then
  [ -d "$snap/site" ] || { echo "no snapshot at $snap"; exit 1; }
  if pgrep -f "render_film|render.mjs|blur_frames" >/dev/null 2>&1; then echo "a render is running: wait for it, then restore"; exit 1; fi
  rm -rf "$src/site" && cp -R "$snap/site" "$src/site"
  mkdir -p "$src/out"
  # the project ends up exactly as the snapshot was: what the snapshot does not hold is removed
  for d in clips cut; do rm -rf "$src/out/$d"; [ -d "$snap/$d" ] && cp -R "$snap/$d" "$src/out/$d"; done
  for f in film.mp4 blur-frames.json; do rm -f "$src/out/$f"; [ -f "$snap/$f" ] && cp "$snap/$f" "$src/out/$f"; done
  rm -f "$proj/clip-editor/cut.json"; [ -f "$snap/cut.json" ] && cp "$snap/cut.json" "$proj/clip-editor/cut.json"
  [ -f "$snap/film.json" ] && cp "$snap/film.json" "$proj/clip-editor/film.json"
  rm -f "$proj/design/how-it-was-made/dials.json"; [ -f "$snap/dials.json" ] && cp "$snap/dials.json" "$proj/design/how-it-was-made/dials.json"
  rm -f "$video"; [ -f "$snap/delivered.mp4" ] && cp "$snap/delivered.mp4" "$video"
  echo "restored $snap"
else
  echo "usage: snapshot.sh save|restore|list ..."; exit 1
fi
