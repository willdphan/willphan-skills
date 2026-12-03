#!/usr/bin/env python3
"""Builds the clip's page from the KYB reveal film's page.

usage: python3 design/how-it-was-made/build.py [<folder>]      (from anywhere; it finds the project from its own place)

The clip: the UI's wireframe draws itself at a camera angle, a few of its pieces rise out of it as glass, land, and
the finished UI holds for three seconds, alive. 8 s, 1920 x 1080, 60 fps.

`kyb-base-site/` beside this file is the KYB film's page. This script copies it over `film-source/site` (or <folder>,
a side copy for stills while the film's own page renders: never edit film-source/site during a render), then makes
each change as an exact replacement that stops the script if the base no longer holds its piece.

What is yours to edit:
  - the block marked EDIT below: the clip's name, the UI's size, which pieces rise as glass
  - screen.html   the UI's markup (inside #ui; every child is placed absolutely, in px of the page)
  - screen.css    its styles
  - alive.js      what moves once the UI is in (custom properties on the page's root, read by screen.css)
  - hud-shot3.js  the marks drawn round the UI (measures, notes); the generic one measures #ui
  - camera.txt    the main shot's camera (the build's fit for the UI's size, refitted when the size changes, until
                  you edit its first line; then yours)
The ground, the drawing's colour, its reflections, the dust and the shadows are not chosen here: after the page is
written, theme.mjs reads the UI's colours from it and derives them (theme.css and theme.json beside this file).
"""
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys

HERE = pathlib.Path(__file__).resolve().parent
PROJECT = HERE.parent.parent
BASE = HERE / "kyb-base-site"
SIDE = len(sys.argv) > 1
SITE = pathlib.Path(sys.argv[1]).resolve() if SIDE else PROJECT / "film-source" / "site"
THEME = pathlib.Path(os.environ.get("THEME_SCRIPT", HERE / "theme.mjs"))

# ================================================================================================================ EDIT
NAME = "UI"                      # the UI's name: the page's title and the main shot's name on the timeline. The
                                 # video's file name is the <name> new-clip.sh was given, not this
TITLE = "UI reveal"
UI_W, UI_H, UI_RADIUS = 560, 420, 16      # the UI on the 1440 x 900 page, px (scale a Figma frame to fit about 1150 tall at most)
# The pieces that rise as glass: [selector, kind, thick, lift, edge]. kind is 'card'. thick: the wall's height (None:
# the film's 26, for a piece over 48 px tall; 20 for one up to 48 px, a chip; 12 to 14 only for a tiny control such as
# this card's toggles); lift: px it hovers above the others (None: 0; 16 for the farther of two in a row or stack);
# edge: the strength of its line of light (None: 1; .5 for the pieces up to 48 px tall, whose edges otherwise read near
# white).
# Pick 3 to 7: what a person would press or read first (buttons, a badge, a card, an input, an avatar).
PIECE_LIST = [("#ic1", "card", 12, 10, .5), ("#tg1", "card", 12, None, .5), ("#tg2", "card", 12, None, .5), ("#save", "card", 14, None, .6)]
BEVEL = 0                        # px of the piece: a rounded chamfer where a glass face meets its wall (the demo has
                                 # none; 3.2 is the one picked for a light popover)
GROUND = None                    # the ground's colour, when the Figma frame is a backdrop round the UI (ui.json)
REVEAL = 4.85                    # s from the end of the drawing to the film's end: the glass, the UI in, 3 s held
# ====================================================================================================================
# ui.json, when figma_to_page.py has written one from a Figma frame, sets NAME, UI_W, UI_H, UI_RADIUS and PIECE_LIST
# by rule and takes the place of the values above: the same frame always gives the same clip.
if (HERE / "ui.json").exists():
    _ui = json.loads((HERE / "ui.json").read_text())
    NAME, UI_W, UI_H, UI_RADIUS = _ui["NAME"], _ui["UI_W"], _ui["UI_H"], _ui["UI_RADIUS"]
    PIECE_LIST = [tuple(p) for p in _ui["PIECE_LIST"]]
    GROUND = _ui.get("GROUND")

shutil.copytree(BASE, SITE, dirs_exist_ok=True)
(SITE / "assets" / "img").mkdir(parents=True, exist_ok=True)
for f in HERE.glob("*.png"):
    shutil.copy(f, SITE / "assets" / "img" / f.name)      # pictures the UI shows: src="assets/img/<name>.png"
# the dials: dials.json, beside this file, holds the settings the clip was last saved with in the dial panel
# (dials/server.mjs) or by hand: {"params": {"riseface": 0.9, "ground": "#0b0b0b"}, "shots": {"cards": {"rotateX": 44}}}
DIALS = json.loads((HERE / "dials.json").read_text()) if (HERE / "dials.json").exists() else {}
(SITE / "dials.js").write_text("// written by build.py from design/how-it-was-made/dials.json\nwindow.DIALS = " + json.dumps(DIALS, indent=1) + ";\n")


def swap(text, old, new, name, count=1):
    found = text.count(old)
    if found != count:
        sys.exit(f"build.py: {name}: the base holds this piece {found} times, expected {count}")
    return text.replace(old, new)


# ------------------------------------------------------------------------------------------------ the UI
TOP = round((900 - UI_H) / 2, 1)
SCREEN = f'''<section class="screen" id="s0"><div class="content">
            <div id="ui" class="rv" data-wf="box" style="width:{UI_W}px;height:{UI_H}px;margin-top:{TOP}px;border-radius:{UI_RADIUS}px">
              {(HERE / "screen.html").read_text()}
            </div>
          </div></section>'''
html = (SITE / "index.html").read_text()
html = swap(html, "<title>KYB wireframe reveal</title>", f"<title>{TITLE}</title>", "title")
html = swap(html, '<div id="ttl">Verify your business</div>', f'<div id="ttl">{NAME}</div>', "tab title")
html, n = re.subn(r'<section class="screen" id="s0">.*?</section>', lambda m: SCREEN, html, count=1, flags=re.S)
if n != 1:
    sys.exit("build.py: the first screen was not found in the base page")
(SITE / "index.html").write_text(html)
css = (SITE / "styles.css").read_text() + (HERE / "screen-page.css").read_text() + (HERE / "screen.css").read_text() + f"\n#s0 .content{{width:{UI_W}px}}\n"
(SITE / "styles.css").write_text(css)

# ------------------------------------------------------------------------------------------------ the scene
js = (SITE / "scene.js").read_text()
# one clip: the main shot and its reveal; no flow, no closing cards, no laptop, no veil, no daylight band
js = swap(js, "const FLOW = !Q.has('noflow');", "const FLOW = Q.has('flow');", "flow off")
js = swap(js, ": { cut: qn('reveallen', 1.2) };", f": {{ cut: qn('reveallen', {REVEAL}) }};", "reveal length")
js = swap(js, "const MAC = { on: ANGLES && qn('mac', 1) > 0,", "const MAC = { on: ANGLES && qn('mac', 0) > 0,", "laptop off")
js = swap(js, "const DIM = qn('dim', .07);", "const DIM = qn('dim', 0);", "veil off")
js = swap(js, "cards: 'Option cards',", f"cards: {json.dumps(NAME)},", "clip name")
js = swap(js, "const LIGHT = { on: ANGLES && qn('light', 1) > 0,", "const LIGHT = { on: ANGLES && qn('light', /*LIGHT*/0/*END*/) > 0,", "daylight, set below")
# the browser bar's and the side panel's shots pass in a fifth of a second each (?intro=1 plays them at the film's pace)
js = swap(js, "add('bar', 'tilt', 1.3, 3.09 / 1.3, '250,50,330,50,.46,.52,724,419');", "add('bar', 'tilt', 1.3, (Q.has('intro') ? 3.09 : .2) / 1.3, '250,50,330,50,.46,.52,724,419');", "bar shot's pace")
js = swap(js, "add('side', 'flip', 1.5, 1.6, '210,330,210,387,.44,.48,646,568');", "add('side', 'flip', 1.5, Q.has('intro') ? 1.6 : .2 / 1.5, '210,330,210,387,.44,.48,646,568');", "side shot's pace")
js = swap(js, "const c = add('cards', 'down', 2.2, DRAW_PACE, '930,565,930,590,.5,.52');", "const c = add('cards', 'down', 2.2, DRAW_PACE, '__CAMERA__');", "main shot's camera")
js = swap(js, "'verify.example.com'", "'app.localhost'", "link text", count=2)
js = swap(js, '<div id="rurl">verify.example.com</div>', '<div id="rurl">app.localhost</div>', "link in the finished bar")
js = swap(js, '<div id="rttl">Verify your business</div>', f'<div id="rttl">{NAME}</div>', "tab title in the finished bar")
# no side panel and no browser window: the wireframe is drawn from the UI alone
js = swap(js, "const scope = [$('#sidebar'), ...$$('[data-wf]', $('#sidebar')), ...$$('[data-wf]', $('#s0'))];",
          "const scope = [...$$('[data-wf]', $('#s0'))];", "wireframe's scope")
js = swap(js, """  {
    const panel = items.find(it => it.big && it.src.id === 'sidebar'), at = n => +panel.e.getAttribute(n);""",
          """  if (items.some(it => it.src.id === 'sidebar')) {
    const panel = items.find(it => it.big && it.src.id === 'sidebar'), at = n => +panel.e.getAttribute(n);""", "side panel's outline, only if there is one")
js = swap(js, "  run(items.filter(it => it.src.closest('#sidebar')), side.t0, .92, 1.4, true);",
          "  { const inPanel = items.filter(it => it.src.closest('#sidebar')); if (inPanel.length) run(inPanel, side.t0, .92, 1.4, true); }", "side panel's drawing, only if there is one")
js = swap(js, """  // ---- shot 2, the sidebar
  {""", """  // ---- shot 2, the sidebar
  if ($('#sidebar').offsetWidth) {""", "side panel's marks, only if there is one", count=2)
js = swap(js, """  // ---- shot 1, the browser's chrome
  {""", """  // ---- shot 1, the browser's chrome
  if (WINDOW) {""", "window's marks, only if there is one", count=2)
js = swap(js, "  for (const id of ['chromeLines', 'dots', 'lock', 'chromeTrails']) mirror(L.s1, id);",
          "  if (WINDOW) for (const id of ['chromeLines', 'dots', 'lock', 'chromeTrails']) mirror(L.s1, id);", "window's mirror images, only if there is one")
js = swap(js, "if (HUD) document.documentElement.classList.add('hud');", "if (HUD) document.documentElement.classList.add('hud');\nconst WINDOW = Q.has('window');      // the browser window round the screen: off, the UI stands alone\nif (!WINDOW) document.documentElement.classList.add('bare');", "bare page")
# the wireframe can draw an SVG path of the page (data-wf="path"), at its svg's scale
js = swap(js, """    } else if (kind === 'bar') {
      const h = r.h > 10 ? Math.round(r.h * .55) : r.h;""", """    } else if (kind === 'path') {
      const at = el.ownerSVGElement.getBoundingClientRect(), vb = el.ownerSVGElement.viewBox.baseVal, sx = vb && vb.width ? at.width / vb.width : 1, sy = vb && vb.height ? at.height / vb.height : 1;
      items.push({ e: mk('path', { d: el.getAttribute('d'), transform: `translate(${(at.left - b.left).toFixed(2)} ${(at.top - b.top).toFixed(2)}) scale(${sx.toFixed(4)} ${sy.toFixed(4)})`, 'vector-effect': 'non-scaling-stroke' }, 'ln'), x: r.x, y: r.y, kind: 'path', src: el });
    } else if (kind === 'bar') {
      const h = r.h > 10 ? Math.round(r.h * .55) : r.h;""", "wireframe draws paths")
# a finer drawing inside the UI: a word's dash .18 of its type, a bar .3 of its element, outlines inside the UI at .62
js = swap(js, "const HUD_BAR = qn('hudbar', .3);", "const HUD_BAR = qn('hudbar', .18);", "a word's dash, finer")
js = swap(js, "const hh = Math.max(3, Math.round(fs * HUD_BAR)), walk", "const hh = Math.max(2, Math.round(fs * HUD_BAR * 2) / 2), walk", "a word's dash, to half a px")
js = swap(js, "const h = r.h > 10 ? Math.round(r.h * .55) : r.h;", "const h = r.h > 10 ? Math.round(r.h * .3) : r.h;", "a bar, finer")
js = swap(js, "  return items;\n}\n\n// ---------------------------------------------------------------- choreography",
          "  for (const it of items) if (!it.big && it.e.getAttribute('class') === 'ln') it.e.setAttribute('class', 'ln in');      // the outlines inside the UI: finer\n  return items;\n}\n\n// ---------------------------------------------------------------- choreography",
          "outlines inside the UI, marked")

# ------------------------------------------------------------------------------------------------ the glass


def js_piece(sel, kind, *more):
    more = list(more)
    while more and more[-1] is None:
        more.pop()
    return "[" + ", ".join([repr(sel), repr(kind)] + ["null" if v is None else str(v) for v in more]) + "]"


PIECES = "[" + ", ".join(js_piece(*p) for p in PIECE_LIST) + "]"
js = swap(js, "const pieces = [['#s0 .logo', 'ink'], ['#optA', 'card'], ['#optB', 'card'], ['#b0', FLOW ? 'dis' : 'blue']].map(([sel, kind], i) => {",
          f"const pieces = {PIECES}.map(([sel, kind, thick, lift, edge], i) => {{", "arriving pieces")
RISE_GAP = round(.27 / max(1, len(PIECE_LIST) - 1), 4)      # .27 s from the first piece to the last, however many
js = swap(js, "in: .3, gap: .06, land:", f"in: .3, gap: qn('risegap', {RISE_GAP}), land:", "pieces' gap")
js = swap(js, "    return { src, kind, x: r.x, y: r.y + CH,", "    top.style.setProperty('--edge', edge ?? 1);\n    return { src, kind, thick, lift: lift || 0, edge: edge ?? 1, x: r.x, y: r.y + CH,", "a piece's own thickness, lift and edge, kept")
js = swap(js, "      pc.top.style.boxShadow = ev ? paneEdge(pc.glass, ev.dx, ev.dy, part, !!pc.wall) : '';",
          "      pc.top.style.boxShadow = ev ? paneEdge(pc.glass, ev.dx, ev.dy, part * pc.edge, !!pc.wall) : '';", "a piece's own edge")
js = swap(js, "      const d = R.thick * Math.min(1, z / (R.z * .5));", "      const d = (pc.thick ?? R.thick) * qn('thickmul', 1) * Math.min(1, z / (R.z * .5));", "a piece's own thickness, times the dial's")
js = swap(js, "      const z = landed ? .02 : (R.z + R.above * (1 - E.out(a)) - R.sink * hold) * (1 - E.io(b));",
          "      const z = landed ? .02 : (R.z + pc.lift * qn('liftmul', 1) + R.above * (1 - E.out(a)) - R.sink * hold) * (1 - E.io(b));", "a piece's own lift, times the dial's")
# a piece fades in, eased: over .18 s as in the demo (dark pieces); over .5 s for a light UI's pieces, which pop on
# their dark ground at .18 (the clip check flags it). Put in below, once the theme says which.
js = swap(js, "      const o = clamp(a / .6) * (landed ? 1 - clamp((t - pc.t1) / R.melt) : 1);",
          "      const o = E.io(clamp((tp - pc.p0) / qn('risefade', /*FADE*/.5/*END*/))) * (landed ? 1 - clamp((t - pc.t1) / R.melt) : 1);", "a piece's fade-in")
# the rounded chamfer: where the wall meets the face its outline grows out along a quarter circle of BEVEL px (at most
# .3 of the wall's height as it thins), in eight fine steps, with a soft line of light on the curve
js = swap(js, """function facePts(pc, pose, z, N = 8) {
  const { x, y, w, h } = pc, r = pc.rad, pts = [];""", """function facePts(pc, pose, z, N = 8, g = 0) {
  const x = pc.x - g, y = pc.y - g, w = pc.w + 2 * g, h = pc.h + 2 * g, r = pc.rad + g, pts = [];""", "a face's outline, grown by g")
js = swap(js, "        const shape = h => `path(evenodd,\"${pathOf(hullOf(face.concat(facePts(pc, pose, z - h))))} ${hole}\")`;",
          "        const BV = Math.min(qn('bevel', %s), d * .3), grow = h => h >= BV ? BV : Math.sqrt(Math.max(0, BV * BV - (BV - h) * (BV - h)));\n        const shape = h => `path(evenodd,\"${pathOf(hullOf(face.concat(facePts(pc, pose, z - h, 8, grow(h)))))} ${hole}\")`;" % BEVEL, "the wall's outline rounds out from the face")
js = swap(js, "          const lower = h => hullOf(face.concat(facePts(pc, pose, z - h))), fs = pc.wall[0].style,",
          "          const lower = h => hullOf(face.concat(facePts(pc, pose, z - h, 8, grow(h)))), fs = pc.wall[0].style,", "the wall's bands round out")
js = swap(js, "          lower.at = h => facePts(pc, pose, z - h);", "          lower.at = h => facePts(pc, pose, z - h, 8, grow(h)); lower.bevel = BV;", "the wall knows its bevel")
js = swap(js, "  for (let k = G.steps; k >= 1; k--) { const [c, al] = toneAt(P.tones, (k - .5) / G.steps); put(lower(d * k / G.steps), c, al * thin * a); }",
          """  const BV = lower.bevel || 0, lit = qn('bevellit', .5), hs = [];
  for (let k = G.steps; k >= 1; k--) if (d * k / G.steps > BV) hs.push(d * k / G.steps);
  for (let k = 8; k >= 1; k--) hs.push(BV * k / 8);
  for (const h of hs) {
    const [c, al] = toneAt(P.tones, Math.min(1, h / d)), f = BV ? Math.max(0, 1 - h / BV) : 0;
    put(lower(h), c, Math.max(al * thin, lit * Math.sin(Math.PI * Math.min(1, f * 1.4))) * a);
  }""", "the wall's bands, fine through the bevel")
# dense glass: a face keeps .93 of its colour; a wall is the UI's own surface colour (put in below, from the theme),
# frosts what is behind it 10 px and does not brighten it; its lights are soft
js = swap(js, "card: qn('riseface', .75 - CLEARER)", "card: qn('riseface', .93)", "a raised face's density")
js = swap(js, "clear: qn('wallclear', CLEARER / .75), steps: 26, frost: qn('wallfrost', 4)", "clear: qn('wallclear', 0), steps: 26, frost: qn('wallfrost', 15)", "a raised wall's density and frost")
js = swap(js, "card: { rim: ['255 255 255', .62], tones: [[0, '248 251 255', .84], [.16, '238 246 255', .68], [.42, '216 232 254', .48], [.7, '208 228 254', .42], [.88, '226 240 255', .54], [1, '248 252 255', .74]] },",
          "card: { rim: ['255 255 255', qn('wallrim', /*WALLRIM*/.25/*END*/)], tones: /*WALLTONES*/[[0, '255 255 255', .58], [1, '255 255 255', .58]]/*END*/.map(([u, c, a]) => [u, c, a * qn('walltone', /*WALLTONE*/1/*END*/)]) },", "a raised wall's tones, a hook")
# The glass and the drawing's own figures are the user's, set by hand in the dial panel and asked for as the skill's
# ("these should be default in skill", 2026-12-01, with the panel's Wireframe, Glass and Walls folders): the pieces
# hovering 50 px up, with 6 px of frost and no line of light round the face's edge; the walls
# solid (not see-through), with 15 px of frost, at 1.4 of their tones under every UI (set below, with the tones).
# An earlier set of wall figures, asked for the same way an hour before (half see-through, 7.5 px, no rim light), was
# replaced by this one.
# A third pass by hand, asked for the same way ("make these the defaults", 2026-12-01, with the panel's Daylight and
# Wireframe folders): the drawing back at full strength but finer (weight .9) and lower (20 px above the floor, its marks
# 19), and the shadows thrown in the daylight half as deep, softer, with a little less of the close ones kept in a shaft.
js = swap(js, "h: qn('hudh', 30), g: qn('hudg', 22),", "h: qn('hudh', 20), g: qn('hudg', 19),", "how high the drawing and its marks stand")
js = swap(js, "bold: qn('hudbold', 1.2),", "bold: qn('hudbold', .9),", "the drawing's weight")
js = swap(js, "depth: qn('throwdepth', .8), soft: [qn('throwsoft', 1.2), qn('throwblur', .1)], keep: qn('throwkeep', .4),",
          "depth: qn('throwdepth', .4), soft: [qn('throwsoft', 1.2), qn('throwblur', .2)], keep: qn('throwkeep', .35),", "the shadows thrown in the daylight")
js = swap(js, "z: qn('risez', 56)", "z: qn('risez', 50)", "how high the pieces hover")
js = swap(js, "frost: qn('risefrost', 5)", "frost: qn('risefrost', 6)", "a face's frost")
js = swap(js, "const PANE_LIP = qn('panelip', .5);", "const PANE_LIP = qn('panelip', 0);", "no line of light round a face's edge")
js = swap(js, "bright: qn('wallbright', 1.18)", "bright: qn('wallbright', 1)", "a wall does not brighten what shows through it")
js = swap(js, "streak: [qn('wallstreak', .5), .3], fall: [qn('wallfall', .2), .14],", "streak: [qn('wallstreak', .17), .1], fall: [qn('wallfall', .07), .05],", "a raised wall's lights")
js = swap(js, "side: ['206 221 240', .8 - CLEARER], edgeLight: ['255 255 255', .95],", "side: ['206 221 240', .8 - CLEARER], edgeLight: ['255 255 255', .5],", "a raised face's line of light")

# ------------------------------------------------------------------------------------------------ alive, lens, marks
# Once the UI lies flat the lens opens and the UI is alive, by the film's time alone (alive.js); what it sets is on the
# page's root, so the raised copies (in #rise, outside the UI) move as the UI does.
js = swap(js, "window.setShots = map => {", """const OPEN = { at: qn('openat', -.3), len: qn('openlen', .7), zone: qn('openzone', 170), blur: qn('openblur', .5) };
function openUp(tIn) {
  // ?lensat: when the lens starts to open, in the clip's own seconds (the dial panel's timeline)
  const lensAt = qn('lensat', toReal(tIn + OPEN.at) - CLIP.start);
  if (Q.has('lensat')) OPEN.at = toAuthored(CLIP.start + lensAt) - tIn;
  BEATS.lens = { at: toReal(tIn + OPEN.at) - CLIP.start, duration: toReal(tIn + OPEN.at + OPEN.len) - toReal(tIn + OPEN.at) };
  const X = 720;
  refocus = () => {
    const y0 = focusedY(SHOT.reveal, X), opened = t => E.io(Math.min(1, Math.max(0, (t - tIn - OPEN.at) / OPEN.len)));
    SHOT.reveal.focus = t => ({ x: X, y: y0, gain: 1 - (1 - OPEN.blur) * opened(t) });
    SHOT.reveal.lens = t => ({ zone: OPEN.zone * opened(t) });
  };
  refocus();
}
const ALIVE = { lead: qn('loadlead', 1.1), ease: .35 };
function alive(tIn) {
  // ?aliveat: when the UI's own motion starts, in the clip's own seconds
  const aliveAt = qn('aliveat', toReal(tIn) - ALIVE.lead - CLIP.start);
  if (Q.has('aliveat')) ALIVE.lead = toReal(tIn) - CLIP.start - aliveAt;
  BEATS.alive = { at: toReal(tIn) - ALIVE.lead - CLIP.start };
  const root = document.documentElement, bump = u => (u > 0 && u < 1 ? Math.pow(Math.sin(Math.PI * u), 2) : 0);
  fx('alive', 0, 0, (p, t) => {
    const s0 = toReal(t) - toReal(tIn) + ALIVE.lead, s = s0 > 0 ? s0 * s0 / (s0 + ALIVE.ease) : 0;
__ALIVE__
  });
}
window.setShots = map => {""".replace("__ALIVE__", "\n".join("    " + l for l in (HERE / "alive.js").read_text().splitlines())), "lens opens up; the UI is alive")
js = swap(js, "    if (withFlow) { shortFlow(); buildLifts(); outro(SHOT.outro.t0); }", "    if (withFlow) { shortFlow(); buildLifts(); outro(SHOT.outro.t0); } else if (ANGLES) { openUp(tIn); alive(tIn); }", "lens and alive, called")
hud = js.index("function buildHud(items) {")
start = js.index("  // ---- shot 3, the main column and its two options", hud)
end = js.index("  // the mirror images: the linework's (the browser, the page, the lights that lead their strokes), and the marks'", start)
js = js[:start] + (HERE / "hud-shot3.js").read_text() + js[end:]

# the camera: tipped straight back, centred, the whole UI in frame. camera.txt holds the build's fit for the UI's size:
# aimed at the page's middle, sliding 25 px down it, scale so the UI is about 1150 px tall or 1250 wide on screen, depth
# blur .3 of the film's. Its second line records that fit, so while the first line still matches it the camera follows
# the UI's size (new-clip.sh builds the sample card first, and a UI rebuilt at another size would otherwise keep the
# card's fit and run off the frame). Edit the first line and it is yours (its fields: references/tuning.md).
cam_file = HERE / "camera.txt"
FIT = f"720,610,720,635,.5,.5,960,540,{round(min(1150 / UI_H, 1250 / UI_W), 2)},.3"
cam = cam_file.read_text().splitlines() if cam_file.exists() else []
if not cam or (len(cam) > 1 and cam[1] == "# the build's fit: " + cam[0].strip()):
    cam_file.write_text(f"{FIT}\n# the build's fit: {FIT}\n")
CAMERA = cam_file.read_text().splitlines()[0].strip()
js = swap(js, "__CAMERA__", CAMERA, "camera")
CAMERA_BLUR = float(CAMERA.split(",")[9]) if len(CAMERA.split(",")) >= 10 else 1.0
js = swap(js, "blur: qn('openblur', .5) };", f"blur: qn('openblur', {round(.5 / CAMERA_BLUR, 4)}) }};", "the open lens's blur, as a share of the shot's own")
js = swap(js, "function buildDust() {", "const DUST_TINTS = ['255 255 255', '255 255 255', '255 255 255'];\nfunction buildDust() {", "dust tints, a hook")
js = swap(js, "(soft > .06 ? `background:radial-gradient(circle,#fff 0,rgb(255 255 255 / .8) ${(62 - 44 * soft).toFixed(0)}%,rgb(255 255 255 / 0) 100%)` : 'background:#fff');",
          "(soft > .06 ? `background:radial-gradient(circle,rgb(${DUST_TINTS[i % 3]} / .5) 0,rgb(${DUST_TINTS[i % 3]} / .4) ${(62 - 44 * soft).toFixed(0)}%,rgb(${DUST_TINTS[i % 3]} / 0) 100%)` : `background:rgb(${DUST_TINTS[i % 3]} / .5)`);",
          "dust in the theme's colours")
(SITE / "scene.js").write_text(js)

# ------------------------------------------------------------------------------------------------ the theme, derived
# theme.mjs reads the UI's colours from the page just written (at the film's last frame) and derives the ground (darker
# than the UI, in its hues), the drawing's ink, its reflections and glow, the dust and the shadows. A side copy takes
# the film's own page's last derivation.
if not SIDE:
    run = subprocess.run(["node", str(THEME), str(PROJECT / "film-source"), "--css", str(HERE / "theme.css")], capture_output=True, text=True)
    if run.returncode != 0:
        sys.exit("build.py: theme.mjs failed\n" + run.stdout + run.stderr)
    out = run.stdout
    (HERE / "theme.json").write_text(out[out.index("{"):out.rindex("}") + 1])
derived = json.loads((HERE / "theme.json").read_text())
DARK = derived["ui"]["mode"] == "dark"
js = (SITE / "scene.js").read_text()
if DARK:
    # A dark UI is filmed exactly as the demo was: on the frame's own backdrop (else the derived ground, as one
    # colour), with the base page's white drawing, its mirror images, glow, white dust and black shadows, and the
    # base page's soft sweeps of light on the ground; no light leaks.
    g = GROUND or "#%02x%02x%02x" % tuple(derived["ground"])
    (SITE / "styles.css").write_text((SITE / "styles.css").read_text() +
        f"\n/* the demo's ground: the frame's own backdrop */\nhtml,body,#stage{{background:{g}}}\n.bgart .navy{{background:{g}}}\n.leak{{display:none}}\n")
    js = swap(js, "qn('risefade', /*FADE*/.5/*END*/)", "qn('risefade', .18)", "the demo's fade-in")
    js = swap(js, "qn('light', /*LIGHT*/0/*END*/)", "qn('light', 1)", "the demo's daylight: soft sweeps of light across the ground")
    js = swap(js, "bright: qn('wallbright', 1)", "bright: qn('wallbright', 1.18)", "the base page's brightening through a wall")
    # the demo's dark glass: a faint wash on the faces, a grey edge in the air, the base page's brightening through
    # a wall, and the face's two edge lines at each piece's own share (--edge, PIECE_LIST's fifth figure)
    js = swap(js, "card: { face: .7 - CLEARER, tint: ['8 20 56', .05], gloss: [.7, .25],", "card: { face: .7 - CLEARER, tint: ['8 20 56', .05], gloss: [qn('cardgloss', .1), qn('cardgloss2', .03)],", "the demo's card gloss")
    js = swap(js, "edge: { card: { side: ['216 229 250', qn('airside', .57)], edgeDark: ['255 255 255', qn('airrim', .42)] },",
              "edge: { card: { side: ['172 172 174', qn('airside', .3)], edgeDark: ['255 255 255', qn('airrim', .42)] },", "the demo's card edge in the air")
    (SITE / "styles.css").write_text((SITE / "styles.css").read_text() +
        "#rise .rs-gl.g-card{background:linear-gradient(125deg,rgb(255 255 255 / 0) 0,rgb(255 255 255 / 0) 40%,rgb(255 255 255 / .035) 100%);\n"
        "  box-shadow:inset 0 0 0 .5px rgb(255 255 255 / calc(.3*var(--edge,1))),inset 0 .75px 0 rgb(255 255 255 / calc(.5*var(--edge,1)))}\n"
        "#rise .rs-sh{background:rgb(0 0 0 / .9)}\n#rise .rs-sh2{background:#000}\n")      # the demo's shadows: black, not the base page's navy
else:
    (SITE / "styles.css").write_text((SITE / "styles.css").read_text() + (HERE / "theme.css").read_text())
    js = swap(js, "const DUST_TINTS = ['255 255 255', '255 255 255', '255 255 255'];", "const DUST_TINTS = " + json.dumps([" ".join(map(str, c)) for c in (derived["dust"] * 3)[:3]]) + ";", "dust tints, derived")
    js = swap(js, "a: [qn('hudrefl', .42), qn('hudrefl2', .47)]", f"a: [qn('hudrefl', {derived['reflections'][0]}), qn('hudrefl2', {derived['reflections'][1]})]", "mirror images, derived")
    js = swap(js, "qn('hudglowa', .6)", f"qn('hudglowa', {derived['glow']})", "the heavy strokes' glow, derived")
    sd = derived["shadowDir"]
    js = swap(js, ": [[.08, .3], [.1, .4]];", f": [[{round(.31 * sd[0], 3)}, {round(.31 * sd[1], 3)}], [{round(.41 * sd[0], 3)}, {round(.41 * sd[1], 3)}]];", "shadows along the film's light")
    js = swap(js, "/*LANDDIR*/[.26, .97]/*END*/", json.dumps(sd), "the UI's own shadow along the film's light")
    js = swap(js, "qn('risefade', /*FADE*/.5/*END*/)", "qn('risefade', .5)", "a light piece's longer fade-in")
    js = swap(js, "qn('light', /*LIGHT*/0/*END*/)", "qn('light', 0)", "no daylight under a light UI: its shade greys a white surface")
# The walls: the UI's own surface colour. A light UI's wall is its white going a shade deeper toward the foot, only
# slightly see-through (.58); a dark UI's is its dark a little lighter than the face, .85 (a light glass wall over a
# dark UI reads white).
base = derived["ui"]["base"]
if derived["ui"]["mode"] == "light":
    steps, alpha, rim, strength = [1, .96, .91, .88, .93, .98], .58, .25, 1.4      # the user's figure for every UI ("use 1.4"); a light wall was held at 1 before, for fear of a white slab
    tones = [[u, " ".join(str(round(c * k)) for c in base), alpha] for u, k in zip([0, .16, .42, .7, .88, 1], steps)]
else:
    steps, alpha, rim, strength = [60, 37, 23, 20, 30, 48], .85, .22, 1.4
    tones = [[u, " ".join(str(min(255, c + k)) for c in base), alpha] for u, k in zip([0, .16, .42, .7, .88, 1], steps)]
js = swap(js, "/*WALLTONES*/[[0, '255 255 255', .58], [1, '255 255 255', .58]]/*END*/", json.dumps(tones), "the walls' tones, from the UI")
js = swap(js, "/*WALLRIM*/.25/*END*/", str(rim), "the walls' line of light")
js = swap(js, "/*WALLTONE*/1/*END*/", str(strength), "the walls' strength")
# The slab the finished UI lies on (scene.js, LAND) is a metal frame: neutral greys in bands, as a polished edge
# shows them. Graphite under a dark UI, silver under a light one. `slab`: the wall from its top edge to its foot;
# `slabtop`: the bezel's face round the screen, from its lit side to its far one.
if derived["ui"]["mode"] == "light":
    slab = [[0, "255 255 255"], [.1, "228 230 234"], [.32, "176 179 184"], [.62, "146 149 154"], [.86, "198 201 206"], [1, "122 125 130"]]
    slabtop = ["244 245 247", "198 200 205"]
else:
    slab = [[0, "216 219 224"], [.1, "152 155 160"], [.32, "86 88 92"], [.62, "54 56 59"], [.86, "106 109 114"], [1, "38 39 41"]]
    slabtop = ["138 141 146", "66 68 72"]
js = swap(js, "/*SLABTONES*/[[0, '255 255 255'], [.1, '236 236 236'], [.55, '218 218 218'], [1, '188 188 188']]/*END*/", json.dumps(slab), "the slab's tones: metal")
js = swap(js, "/*SLABTOP*/['244 244 244', '212 212 212']/*END*/", json.dumps(slabtop), "the bezel's face: metal")
(SITE / "scene.js").write_text(js)
print("built", SITE, "; UI", UI_W, "x", UI_H, "; pieces", len(PIECE_LIST), "gap", RISE_GAP, "; camera", CAMERA,
      "; theme:", derived["ui"]["mode"], "UI, ground", derived.get("groundKind"), derived["ground"], "ink", derived["ink"])
