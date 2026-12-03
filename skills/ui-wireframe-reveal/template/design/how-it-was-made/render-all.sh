#!/bin/sh
# The three passes of the skill's render chapter for this short film (software, the reference). The delivered video
# is the clip: the film from just after the wireframe's first line to its end, as the page has it now (INFO.clip),
# written into cut-clip3.json beside this file before the last pass. By default that is the film's frames 26 to 506,
# 8 s; a clip the dial panel's timeline made longer or shorter is cut whole.
# usage: render-all.sh <project folder> [<jobs>]
here=$(cd "$(dirname "$0")" && pwd)
jobs="${2:-8}"
cd "$1/film-source" || exit 1
date "+start %H:%M:%S"
node tools/render_film.mjs --jobs "$jobs" --no-blur 2>&1 | grep -vE "^progress" | tail -6 || exit 1
date "+pass 1 done %H:%M:%S"
node tools/blur_frames.mjs 2>&1 | tail -6 || exit 1
date "+list done %H:%M:%S"
node tools/render.mjs --site site --format landscape --info > out/info.json || exit 1
python3 - out/info.json "$here/cut-clip3.json" <<'EOF' || exit 1
import json, math, sys
info = json.load(open(sys.argv[1]))
total, clip = round(info["duration"] * 60), info["clip"]
at = lambda t: min(total, max(0, math.ceil(t * 60 - 1e-6)))     # a frame belongs to the clip its time falls in, as render_film.mjs has it
pieces = []
for c in info["clips"]:
    a, b = at(c["start"]), at(c["end"])
    if b > a:
        off = b <= clip["in"]
        pieces.append({"name": c["name"], "base": c["name"], "a": a, "b": b, "in": a if off else max(a, clip["in"]), "out": b if off else min(b, clip["out"]), "off": off})
open(sys.argv[2], "w").write("[" + ",\n ".join(json.dumps(p, separators=(",", ":")) for p in pieces) + "]\n")
print(f"cut: frames {clip['in']} to {clip['out']}, {clip['length']} s")
EOF
node tools/render_film.mjs --film-json ../clip-editor/film.json --jobs "$jobs" --cut-from "$here/cut-clip3.json" 2>&1 | grep -vE "^progress" | tail -8
date "+pass 3 done %H:%M:%S"
ls -la out/clips ../*.mp4 2>&1 | tail -8
