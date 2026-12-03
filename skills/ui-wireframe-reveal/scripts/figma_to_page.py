#!/usr/bin/env python3
"""Turns a Figma frame's export (scripts/figma-export.js) into the clip's page, by rule, so the same frame always
gives the same clip, animated the way the demo is.

usage: python3 figma_to_page.py <export.json> <project>/design/how-it-was-made

Writes, beside build.py:
  screen.html   the UI's markup: every layer an element, nested as in Figma, placed in px; words as text, icons as
                inline SVG whose paths the wireframe draws
  screen.css    the UI's styles: fills, gradients, images, strokes, radii, shadows, blurs, type
  ui.json       the clip's settings build.py reads: the UI's name and size, the glass pieces
  alive.js      what moves once the UI is in
  hud-shot3.js  the marks round the UI, in the demo's pattern
  camera.txt    the demo's camera, scaled for this UI
Pictures (the export's "rasters": image fills, and icons too dense to inline) are named assets/img/<node id>.png:
fetch each with the connector's get_screenshot of that node (contentsOnly) and save it beside build.py as
<node id with "-" for ":">.png (the build copies every *.png there).

Every rule is the demo's own, read off the analog chat panel clip:
  the UI        the frame's one large child when the frame is a backdrop round it, else the frame itself
  its size      scaled so it is 722 px tall on the 1440 x 900 page (the demo's panel), or 1100 wide if wider
  glass pieces  the outermost layers that show a fill or a stroke, are rounded, are between 24 px and a seventh of
                the UI in size and not as wide as it, or icons 36 to 64 px square (an avatar, a loader); at most
                seven (the largest), in reading order. A piece up to 48 px tall is 20 thick and has half the edge
                lines; a larger one is the film's 26. Rows of two or more small pieces hover in steps, each row
                further from the camera 16 px higher.
  the camera    tipped straight back, centred, the demo's aim and depth blur (.4); its scale the demo's 1.55 unless
                the UI is too wide for it
"""
import html
import json
import math
import pathlib
import re
import sys

if len(sys.argv) != 3:
    sys.exit(__doc__)
EX = json.loads(pathlib.Path(sys.argv[1]).read_text())
OUT = pathlib.Path(sys.argv[2])
nodes = EX["nodes"]
kids = {}
for n in nodes:
    kids.setdefault(n["parent"], []).append(n)

# ------------------------------------------------------------------------------------------------ the UI and its scale
F = EX["frame"]
top = kids.get(-1, [])
big = max(top, key=lambda n: n["w"] * n["h"], default=None)
backdrop = big is not None and big["type"] in ("FRAME", "INSTANCE", "COMPONENT", "GROUP") and .2 < big["w"] * big["h"] / (F["w"] * F["h"]) < .92
if backdrop:
    root = big
    RW, RH, ROOT_I = big["w"], big["h"], big["i"]
else:
    root = {"i": -1, "x": 0, "y": 0, "w": F["w"], "h": F["h"], "name": F["name"], "fills": F["fills"], "strokes": F["strokes"],
            "strokeWeight": F["strokeWeight"], "strokeAlign": "INSIDE", "radius": F["radius"], "effects": F["effects"], "type": "FRAME"}
    RW, RH, ROOT_I = F["w"], F["h"], -1
S = min(722 / RH, 1100 / RW)
UI_W, UI_H = round(RW * S, 1), round(RH * S, 1)


def px(v):
    return f"{round(v * S, 2)}px"


def rgba(hexc, a=1.0, lface=False):
    r, g, b = (int(hexc[i:i + 2], 16) for i in (1, 3, 5))
    a = round(a, 3)
    return f"rgb({r} {g} {b} / calc({a} * var(--lface,1)))" if lface else f"rgb({r} {g} {b} / {a})"


# ------------------------------------------------------------------------------------------------ the glass pieces
def shows_paint(n):
    """A fill the same colour as the UI's own shows nothing (a note on the panel's ground); a stroke always shows."""
    ground = [p.get("color") for p in root.get("fills", []) if p["type"] == "SOLID"]
    fl = [p for p in n.get("fills", []) if p.get("opacity", 1) > 0 and not (p["type"] == "SOLID" and p.get("color") in ground)]
    st = [p for p in n.get("strokes", []) if p.get("opacity", 1) > 0]
    return bool(fl or st)


def rounded(n):
    r = n.get("radius")
    return n["type"] == "ELLIPSE" or (isinstance(r, list) and max(r) > 0) or (isinstance(r, (int, float)) and r > 0)


def ancestors(n):
    out, p = [], n["parent"]
    while p != -1:
        out.append(p)
        p = nodes[p]["parent"]
    return out


inside = [n for n in nodes if ROOT_I == -1 or ROOT_I in ancestors(n)]
area_ui = RW * RH


def candidate(n):
    if n["type"] == "TEXT":
        return False
    w, h = n["w"], n["h"]
    if n.get("icon"):
        return 36 <= w <= 64 and 36 <= h <= 64 and abs(w - h) <= 8
    return shows_paint(n) and rounded(n) and w >= 24 and h >= 24 and w * h <= area_ui / 7 and w < .95 * RW


cands = [n for n in inside if candidate(n)]
ids = {n["i"] for n in cands}
cands = [n for n in cands if not any(a in ids for a in ancestors(n))]           # the outermost only
if len(cands) > 7:
    cands = sorted(cands, key=lambda n: -n["w"] * n["h"])[:7]
cands.sort(key=lambda n: (round(n["y"]), n["x"]))
# rows of small pieces: each row further from the camera (higher on the page) hovers 16 px more than the next
rows = []
for n in cands:
    if n["h"] <= 48 and not n.get("icon"):
        for r in rows:
            if abs(r[0]["y"] - n["y"]) <= 4:
                r.append(n)
                break
        else:
            rows.append([n])
rows = [r for r in rows if len(r) >= 2]
lift = {}
for k, r in enumerate(sorted(rows, key=lambda r: r[0]["y"])):
    for n in r:
        lift[n["i"]] = 16 * (len(rows) - 1 - k) or None
PIECES = {}
for k, n in enumerate(cands):
    small = n["h"] * S <= 48
    PIECES[n["i"]] = {"id": f"p{k + 1}", "thick": 20 if small else None, "lift": lift.get(n["i"]), "edge": .5 if small else None}

# ------------------------------------------------------------------------------------------------ styles
MONO = ("mono", "inconsolata", "menlo", "courier", "consolas")


def family(f):
    fl = f.lower()
    if any(m in fl for m in MONO):
        return '"Inconsolata",ui-monospace,"SF Mono",monospace'
    if "display" in fl:
        return 'var(--display)'
    return 'var(--ui)'


def gradient(p, w, h):
    T = p["transform"]                                           # 2 x 3: layer box (0..1) -> gradient space
    a, b, c = T[0]
    d, e, f = T[1]
    det = a * e - b * d or 1e-9

    def inv(gx, gy):                                             # gradient space -> layer box (0..1)
        x, y = gx - c, gy - f
        return ((e * x - b * y) / det, (-d * x + a * y) / det)
    stops = ", ".join(f"{rgba(s['color'], s['a'] * p['opacity'])} {round(s['at'] * 100, 2)}%" for s in p["stops"])
    if p["type"] == "GRADIENT_LINEAR":
        (x0, y0), (x1, y1) = inv(0, .5), inv(1, .5)
        dx, dy = (x1 - x0) * w, (y1 - y0) * h
        ang = math.atan2(dx, -dy)
        L = abs(w * math.sin(ang)) + abs(h * math.cos(ang)) or 1
        ux, uy = math.sin(ang), -math.cos(ang)
        pos = lambda t: .5 + (((x0 + t * (x1 - x0)) - .5) * w * ux + ((y0 + t * (y1 - y0)) - .5) * h * uy) / L
        stops = ", ".join(f"{rgba(s['color'], s['a'] * p['opacity'])} {round(pos(s['at']) * 100, 2)}%" for s in p["stops"])
        return f"linear-gradient({round(math.degrees(ang), 2)}deg, {stops})"
    cx, cy = inv(.5, .5)
    return f"radial-gradient(ellipse at {round(cx * 100, 1)}% {round(cy * 100, 1)}%, {stops})"


def background(n, lface):
    layers, fills = [], n.get("fills", [])
    base = ""
    if fills and fills[0]["type"] == "SOLID":                   # the bottom solid is the background colour itself
        base = rgba(fills[0]["color"], fills[0]["opacity"], lface)
        fills = fills[1:]
    for p in reversed(fills):                                    # CSS paints its first layer on top
        if p["type"] == "SOLID":
            c = rgba(p["color"], p["opacity"], lface)
            layers.append(f"linear-gradient({c},{c})")
        elif p["type"].startswith("GRADIENT"):
            layers.append(gradient(p, n["w"], n["h"]))
        elif p["type"] == "IMAGE":
            size = "contain" if p.get("scaleMode") == "FIT" else "cover"
            layers.append(f"url(assets/img/{n['id'].replace(':', '-')}.png) center/{size} no-repeat")
    return " ".join(x for x in [",".join(layers), base] if x)


def shadows(n, piece):
    out = []
    w = (n.get("strokeWeight") or 1) * S
    for p in n.get("strokes", []):
        if p["type"] != "SOLID":
            continue
        c = rgba(p["color"], p["opacity"])
        al = n.get("strokeAlign", "INSIDE")
        out += [f"inset 0 0 0 {round(w, 2)}px {c}"] if al == "INSIDE" else [f"0 0 0 {round(w, 2)}px {c}"] if al == "OUTSIDE" else \
               [f"inset 0 0 0 {round(w / 2, 2)}px {c}", f"0 0 0 {round(w / 2, 2)}px {c}"]
    for e in n.get("effects", []):
        if e["type"] in ("DROP_SHADOW", "INNER_SHADOW") and e["color"]:
            out.append(f"{'inset ' if e['type'] == 'INNER_SHADOW' else ''}{px(e['x'])} {px(e['y'])} {px(e['radius'])} {px(e['spread'])} {rgba(e['color'], e['a'])}")
    if piece:
        out.append("var(--lsh,0 0 #0000)")
    return ",".join(out)


def radius_css(n):
    if n["type"] == "ELLIPSE":
        return px(min(n["w"], n["h"]) / 2)
    r = n.get("radius")
    if isinstance(r, list):
        return " ".join(px(v) for v in r)
    return px(r) if r else None


def box_css(n, parent, piece):
    st = ["position:absolute", "box-sizing:border-box", "margin:0", f"left:{px(n['x'] - parent['x'])}", f"top:{px(n['y'] - parent['y'])}", f"width:{px(max(n['w'], 1))}", f"height:{px(max(n['h'], 1))}"]
    bg = background(n, piece)
    if bg:
        st.append(f"background:{bg}")
    sh = shadows(n, piece)
    if sh:
        st.append(f"box-shadow:{sh}")
    r = radius_css(n)
    if r:
        st.append(f"border-radius:{r}")
    for e in n.get("effects", []):
        if e["type"] == "LAYER_BLUR":
            st.append(f"filter:blur({px(e['radius'] / 2)})")
        if e["type"] == "BACKGROUND_BLUR":
            st.append(f"backdrop-filter:blur({px(e['radius'] / 2)})")
    if n.get("opacity", 1) < 1:
        st.append(f"opacity:{n['opacity']}")
    if n.get("clips"):
        st.append("overflow:hidden")
    return st


def text_css(seg):
    st = [f"font-family:{family(seg['family'])}", f"font-weight:{seg['weight']}", f"font-size:{px(seg['size'])}"]
    if "italic" in seg["style"].lower():
        st.append("font-style:italic")
    lh = seg.get("lineHeight")
    if lh:
        st.append(f"line-height:{px(lh['value'])}" if lh["unit"] == "PIXELS" else f"line-height:{round(lh['value'] / 100, 4)}")
    ls = seg["letterSpacing"]
    if ls["value"]:
        st.append(f"letter-spacing:{round(ls['value'] / 100, 4)}em" if ls["unit"] == "PERCENT" else f"letter-spacing:{px(ls['value'])}")
    fills = [p for p in seg.get("fills", []) if p["type"] == "SOLID"]
    if fills:
        st.append(f"color:{rgba(fills[0]['color'], fills[0]['opacity'])}")
    case = {"UPPER": "uppercase", "LOWER": "lowercase", "TITLE": "capitalize"}.get(seg.get("textCase"))
    if case:
        st.append(f"text-transform:{case}")
    if seg.get("decoration") == "UNDERLINE":
        st.append("text-decoration:underline")
    return st


def esc(t):
    return t.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


# ------------------------------------------------------------------------------------------------ markup
css, html_parts, loaders, bars, sheen = [], [], [], [], []
LOADER = re.compile(r"load|spin|dial|thinking|progress ring", re.I)
BAR = re.compile(r"progress|tape|meter|upload|bar", re.I)


def colourful(hexc):
    r, g, b = (int(hexc[i:i + 2], 16) for i in (1, 3, 5))
    return max(r, g, b) - min(r, g, b) > 40


def is_bar(n):
    """A progress bar: named so, long and short (24 px at most), with no words in it, and not inside another bar."""
    if not (BAR.search(n["name"]) and n["type"] != "TEXT" and n["w"] >= 4 * n["h"] and n["h"] * S <= 24 and n["w"] * S >= 120):
        return False
    if any(k["type"] == "TEXT" for k in nodes if n["i"] in ancestors(k)):
        return False
    return not any(BAR.search(nodes[a]["name"]) and nodes[a]["w"] >= 4 * nodes[a]["h"] and nodes[a]["h"] * S <= 24 for a in ancestors(n))


def emit(n, parent, depth, quiet=False):
    """quiet: inside a layer the wireframe draws whole (a bar), so nothing of it is drawn on its own."""
    cls = f"f{n['i']}"
    piece = PIECES.get(n["i"])
    attrs = f' class="{cls}"'
    if piece:
        attrs += f' id="{piece["id"]}" data-name="{html.escape(n["name"], quote=True)}"'      # its layer's name: what the dial panel's timeline calls it when it has no words
    pad = "  " * depth
    if n["type"] == "TEXT":
        segs = n["segments"]
        st = box_css(n, parent, False)[:7] + text_css(segs[0])
        st.append("white-space:pre" if n.get("autoResize") == "WIDTH_AND_HEIGHT" else "white-space:pre-wrap")
        st.append(f"text-align:{ {'LEFT': 'left', 'CENTER': 'center', 'RIGHT': 'right', 'JUSTIFIED': 'justify'}.get(n.get('align'), 'left') }")
        if n.get("valign") in ("CENTER", "BOTTOM"):
            st += ["display:flex", "flex-direction:column", f"justify-content:{'center' if n['valign'] == 'CENTER' else 'flex-end'}"]
        css.append(f".{cls}{{{';'.join(st)}}}")
        inner = ""
        for k, s in enumerate(segs):
            words = esc(n["text"][s["start"]:s["end"]])
            if k == 0:
                inner += words
            else:
                inner += f'<span style="{";".join(text_css(s))}">{words}</span>'
        if n.get("valign") in ("CENTER", "BOTTOM"):
            inner = f"<span>{inner}</span>"
        html_parts.append(f'{pad}<div{attrs}{"" if quiet else chr(32) + "data-wf=" + chr(34) + "text" + chr(34)}>{inner}</div>')
        return
    st = box_css(n, parent, bool(piece))
    if n.get("raster"):                                          # dense vector art, shown as its picture
        st = [x for x in st if not x.startswith("background") and not x.startswith("box-shadow")]
        st.append(f"background:url(assets/img/{n['id'].replace(':', '-')}.png) center/100% 100% no-repeat")
        css.append(f".{cls}{{{';'.join(st)}}}")
        kind = "bar" if n["w"] >= 4 * n["h"] else "box"
        html_parts.append(f'{pad}<i{attrs}{"" if quiet else f" data-wf={chr(34)}{kind}{chr(34)}"}></i>')
        return
    if n.get("icon") and n.get("svg"):
        svg = n["svg"]
        svg = re.sub(r"<svg ", '<svg class="fsvg" ', svg, count=1)
        whole = bool(piece) or LOADER.search(n["name"] or "")
        if not (whole or quiet):
            svg = re.sub(r"<path ", '<path data-wf="path" ', svg)
        svg = svg.replace("\n", "")
        st = [s for s in st if not s.startswith("background") and not s.startswith("box-shadow")]
        if LOADER.search(n["name"]) or LOADER.search(nodes[n["parent"]]["name"] if n["parent"] >= 0 else ""):
            st += ["transform:rotate(calc(var(--spin,0) * -1turn))", "transform-origin:50% 50%"]
            loaders.append(n["name"])
        if whole and abs(n["w"] - n["h"]) <= 8:
            st.append(f"border-radius:{px(min(n['w'], n['h']) / 2)}")      # in px: the raised copy reads 50% as 50 px
        if piece and not any(p["type"] != "IMAGE" for p in n.get("fills", [])):
            # a glass icon with no fill of its own takes the UI's own colour as its face, so it rises as a disc of
            # the panel (the demo's dial) and is nothing once it lies on it
            g = next((p for p in root.get("fills", []) if p["type"] == "SOLID"), None)
            if g:
                st.append(f"background:{rgba(g['color'], g['opacity'], True)}")
        css.append(f".{cls}{{{';'.join(st)}}}")
        wf = ' data-wf="box"' if whole and not quiet else ""
        html_parts.append(f'{pad}<div{attrs}{wf}>{svg}</div>')
        return
    bar = is_bar(n)
    if bar:
        bars.append(n["name"])
    if piece and any(k["type"] == "TEXT" for k in kids.get(n["i"], [])) and any(p["type"] == "SOLID" and colourful(p["color"]) for p in n.get("fills", [])):
        sheen.append(cls)
    css.append(f".{cls}{{{';'.join(st)}}}")
    wf = "" if quiet else ' data-wf="bar"' if bar else ' data-wf="box"' if (shows_paint(n) or piece or n["type"] == "ELLIPSE") else ""
    children = kids.get(n["i"], [])
    if not children:
        html_parts.append(f'{pad}<i{attrs}{wf}></i>')
        return
    html_parts.append(f'{pad}<div{attrs}{wf}>')
    for k in children:
        emit(k, n, depth + 1, quiet or bar)
    html_parts.append(f'{pad}</div>')


for k in kids.get(ROOT_I, []):
    emit(k, root, 0)
# a progress bar's fill (what in it starts at its left end) is uncovered from the left as --fill grows
# and a thin mark at the fill's front (the newest row, a cursor) travels with it
for b in [n for n in inside if is_bar(n)]:
    inner = [k for k in nodes if b["i"] in ancestors(k) and k["type"] != "TEXT"]
    fills_ = [k for k in inner if k["x"] - b["x"] < 4 and k["w"] > 8 and (k.get("raster") or k.get("svg") or shows_paint(k))]
    for k in fills_:
        css.append(f".f{k['i']}{{clip-path:inset(-4px calc((1 - var(--fill,1)) * 100%) -4px -4px)}}")
    if fills_:
        fw = max(k["w"] for k in fills_)
        front = max(k["x"] + k["w"] for k in fills_)
        for k in inner:
            if k["w"] <= 6 and abs(k["x"] - front) <= 8:
                css.append(f".f{k['i']}{{transform:translateX(calc((var(--fill,1) - 1) * {round(fw * S, 2)}px))}}")
# the last piece with words and a solid fill takes a light across it once a loop
for cls in sheen[-1:]:
    css.append(f".{cls}{{overflow:hidden}}.{cls}::before{{content:\"\";position:absolute;inset:0;pointer-events:none;z-index:1;"
               "background:linear-gradient(100deg,rgb(255 255 255 / 0) calc(var(--sheen,0)*180% - 70%),rgb(255 255 255 / .2) calc(var(--sheen,0)*180% - 50%),rgb(255 255 255 / 0) calc(var(--sheen,0)*180% - 30%))}")

ROOT_CSS = box_css(root, root, False)[7:]
ROOT_CSS = [s for s in ROOT_CSS if not s.startswith("border-radius")]
UI_R = root.get("radius") or 0
UI_R = round((max(UI_R) if isinstance(UI_R, list) else UI_R) * S, 2)
header = ('/* the UI: written by scripts/figma_to_page.py from the Figma frame "' + F["name"] + '" (' + F["id"] + '). Do not edit by hand:\n'
          '   change the frame and export again, so the clip stays the frame\'s. */\n'
          ':root{--ui:"SF Pro Text","SF Pro Display",-apple-system,BlinkMacSystemFont,system-ui,sans-serif;--display:"SF Pro Display","SF Pro Text",-apple-system,system-ui,sans-serif}\n'
          f"#ui{{{';'.join(ROOT_CSS)}}}\n"
          "#ui i,#rise i{font-style:normal}\n"
          ".fsvg{position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible}\n.fsvg *{position:static}\n")
(OUT / "screen.css").write_text(header + "\n".join(css) + "\n")
(OUT / "screen.html").write_text("\n".join(html_parts) + "\n")

# ------------------------------------------------------------------------------------------------ settings, camera
name = re.sub(r"[^A-Za-z0-9 ]", "", root.get("name", "UI")).strip().upper() or "UI"
(OUT / "ui.json").write_text(json.dumps({
    "NAME": name.title(), "UI_W": UI_W, "UI_H": UI_H, "UI_RADIUS": UI_R,
    "PIECE_LIST": [[f"#{p['id']}", "card", p["thick"], p["lift"], p["edge"]] for p in PIECES.values()],
    "GROUND": next((p["color"] for p in F["fills"] if p["type"] == "SOLID"), None) if backdrop else None,
}, indent=1))
SC = round(min(1.55, 1300 / UI_W), 3)
(OUT / "camera.txt").write_text(f"720,602,720,627,.5,.5,960,540,{SC},.4\n")

# ------------------------------------------------------------------------------------------------ alive
# As the demo's: from the UI coming in to the last frame (s about 0 to 3.8) the loader comes a turn and a half round
# and rests in the frame's own pose, and a progress bar fills from about half to the frame's own state.
alive = ["// what moves once the UI is in: written by figma_to_page.py from the frame's layer names",
         "const u = Math.min(1, s / 3.78), out = 1 - Math.pow(1 - u, 2.2);"]
if sheen:
    alive.append("root.style.setProperty('--sheen', ((s / 2.6) % 1).toFixed(4));       // a light across the button")
if loaders:
    alive.append(f"root.style.setProperty('--spin', (1.5 * (1 - out)).toFixed(4));     // the loader comes round and rests: {', '.join(loaders[:3])}")
if bars:
    alive.append(f"root.style.setProperty('--fill', (.55 + .45 * u).toFixed(4));       // the bar fills to the frame's state: {', '.join(bars[:3])}")
(OUT / "alive.js").write_text("\n".join(alive) + "\n")

# ------------------------------------------------------------------------------------------------ marks, the demo's pattern
P = list(PIECES.items())
first = P[0][1]["id"] if P else None
last = P[-1][1]["id"] if P else None
nm = lambda i: re.sub(r"[^A-Za-z0-9 ]", "", nodes[i]["name"].split("·")[0]).strip().upper().split(" ")[0] or "PART"


def inner_name(i):
    """A piece's own word: the layer name of the words in it, when that is a name and not the words themselves."""
    t = next((k for k in nodes if k["type"] == "TEXT" and i in ancestors(k) and k["name"].strip() != k["text"].strip()), None)
    return re.sub(r"[^A-Za-z0-9 ]", "", t["name"]).strip().upper().split(" ")[0] if t else nm(i)
groups = {}
for i, p in P:
    groups.setdefault(round(nodes[i]["h"]), []).append(i)
rep = max((g for g in groups.values() if len(g) >= 3), key=len, default=None)
texts = [n for n in inside if n["type"] == "TEXT" and n["i"] not in PIECES and not any(a in PIECES for a in ancestors(n))]
note = max(texts, key=lambda n: n["w"] * n["h"], default=None)
circle = next((PIECES[i]["id"] for i, _ in P if nodes[i].get("icon")), None)
barn = next((n for n in inside if is_bar(n)), None)
note_sel = f"#ui .f{note['i']}" if note else None
note_sub = next((nodes[a]["name"].split("·")[-1].strip().upper() for a in ancestors(note) if "·" in nodes[a]["name"]), "TEXT")[:24] if note else ""
hud = [f"  // ---- shot 3, the UI, marked in the demo's pattern (written by figma_to_page.py)", "  {",
       f"    const t = SHOT.cards.t0, P = box('#ui');"]
if first:
    hud.append(f"    const A = box('#{first}'), Z = box('#{last}'), tA = drawnBy('#{first}') ?? t + .5, tZ = drawnBy('#{last}') ?? t + 1.9;")
else:
    hud.append("    const A = P, Z = P, tA = t + .5, tZ = t + 1.9;")
hud += [
    "    floorLine(P.x, P.y, true, t + .05, 1.1); floorLine(P.r, P.y, true, t + .1, 1.1); floorLine(P.cx, P.y, true, t + .15, 1.1);",
    "    floorLine(P.cx, P.y, false, t + .2, .9); floorLine(P.cx, A.y, false, tA - .3, .9); floorLine(P.cx, Z.y, false, tZ - .3, .9); floorLine(P.cx, P.b, false, tZ, .9);",
    "    floorLine(P.r + 150, P.y, true, t + .02, 1.1, 'dT'); floorLine(P.x - 150, P.y, true, t + .04, 1.1, 'dT'); floorLine(P.cx, P.b + 110, false, t + .3, 1.1, 'dT');",
    "    const yd = P.y - 16, lx = P.x - 18;",
    "    thin(`M${P.x} ${P.y - 4}V${yd - 6}M${P.r} ${P.y - 4}V${yd - 6}`, t + .35);",
    f"    dim(P.x, yd, P.r, yd, {{ t: t + .4, d: .5, name: {json.dumps(name.split()[0][:12])}, hi: true }});",
    "    thin(`M${P.x - 4} ${P.y}H${lx - 6}M${P.x - 4} ${P.b}H${lx - 6}`, t + .5);",
    "    dim(lx, P.y, lx, P.b, { t: t + .55, d: .9, name: 'HEIGHT', unit: '', at: 'left' });",
]
if first and first != last:
    hud += [
        "    const cx = P.r + 18, ys = [A.y, A.b, Z.y, Z.b];",
        "    thin(ys.map(y => `M${P.r + 4} ${y}H${cx + 6}`).join(''), tA - .2);",
        f"    [[tA - .25, .35, {json.dumps(inner_name(P[0][0])[:12])}], [tA + .2, .5, 'THREAD'], [tZ - .25, .3, {json.dumps(nm(P[-1][0])[:12])}]].forEach(([at_, d, name], i) => dim(cx, ys[i], cx, ys[i + 1], {{ t: at_, d, name, unit: '' }}));",
    ]
if rep:
    s1 = PIECES[rep[0]]["id"]
    word = nm(rep[0])
    word = word if word.endswith("S") else word + "S"
    hud += [f"    {{ const s1 = box('#{s1}'), tS = drawnBy('#{s1}') ?? t + 1.1;",
            "      cross(s1.x + Math.min(14, s1.w / 2), s1.cy, tS, 3, false);",
            f"      note([[s1.x, s1.cy], [P.x - 34, s1.cy - 22], [P.x - 42, s1.cy - 22]], [{json.dumps(f'{word[:14]} × {len(rep)}')}, 'ATTACHED'], {{ t: tS + .1, anchor: 'end' }}); }}"]
if note_sel:
    hud += [f"    {{ const nb = box({json.dumps(note_sel)}), tN = (drawnBy({json.dumps(note_sel)}) ?? t + 1.4) + .35;",
            f"      note([[nb.r, nb.cy], [P.r + 26, nb.cy + 22], [P.r + 34, nb.cy + 22]], [`NOTE ${{fig(nb.w, 1)}} × ${{fig(nb.h, 1)}}`, {json.dumps(note_sub)}], {{ t: tN, d: .3 }});",
            "      cell(nb, tN + .1); }"]
hud.append(f"    label(P.r + 30, P.y + 12, 'RADIUS {UI_R:g}', t + .5, {{ cls: 'mi' }});")
if circle:
    hud.append(f"    {{ const o2 = box('#{circle}'); if (o2.w) arc(o2.cx, o2.cy, o2.w / 2 + 8, 110, 250, 'h-hl h-thin', tA + .5, .36); }}")
if barn:
    hud.append(f"    {{ const tp = box('#ui .f{barn['i']}'); dim(tp.x, tp.b + 10, tp.r, tp.b + 10, {{ t: tZ - .4, d: .35, unit: '', micro: true, at: 'after' }}); }}")
if first:
    stems = {}
    for n in kids.get(ROOT_I, []):                               # groups named alike: "Step 01", "Step 02", "Step 03"
        m = re.match(r"([A-Za-z]+)\s*\d+", n["name"])
        if m:
            stems.setdefault(m.group(1).upper(), []).append(n)
    stem = max(stems.items(), key=lambda kv: len(kv[1]), default=(None, []))
    parts = []
    if rep:
        w = nm(rep[0]);  parts.append(f"{len(rep)} {w if w.endswith('S') else w + 'S'}")
    if len(stem[1]) >= 2:
        parts.append(f"{len(stem[1])} {stem[0]}S")
    count_line = "+ " + " · ".join(parts) if parts else f"+ {len(P)} RAISED"
    hud += ["    const fx0 = P.x - 190, fy0 = A.cy + 30;",
            f"    type(gOver, {{ class: 'h-lab', x: fx0, y: fy0 }}, {json.dumps(f'THREAD = 1 {inner_name(P[0][0])[:12]}')}, tA + .3, .3);",
            f"    type(gOver, {{ class: 'h-lab h-sub', x: fx0, y: fy0 + 13 }}, {json.dumps(count_line)}, tA + .55, .25);",
            f"    squares(fx0, fy0 + 27, {min(6, max(3, len(P)))}, 3, tA + .7);"]
hud += ["    dashes(P.x + 30, P.b + 22, [12, 4, 4, 18, 7, 4], tZ + .25);", "  }", ""]
(OUT / "hud-shot3.js").write_text("\n".join(hud))

print(f"UI {name!r}: {UI_W} x {UI_H} (scale {round(S, 4)}), radius {UI_R}; {len(css)} styles; pieces:",
      ", ".join(f"{p['id']}={nodes[i]['name']!r}{' thick ' + str(p['thick']) if p['thick'] else ''}{' lift ' + str(p['lift']) if p['lift'] else ''}" for i, p in P),
      f"; loaders {loaders}; bars {bars}; camera scale {SC}")
