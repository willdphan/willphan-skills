# Rebuilding a UI for the clip

The clip films real HTML, not a picture of the UI: its words are text, its parts are elements, and the wireframe is
drawn from them. Rebuild the UI in `screen.html` (markup inside `#ui`) and `screen.css` (the second half).

## From a Figma frame

1. **Read it, don't guess.** Use `use_figma` to walk the frame's layers. For each one, read its box (x, y, w, h
   relative to the frame), fills (and gradient stops), strokes, corner radius, effects (shadows, blurs), and its
   text: characters, font family and style, size, line height, letter spacing. Batch it in one read that returns a
   flat list. `get_screenshot` of the frame is the picture to compare against.
2. **Scale.** Choose `S` so the UI is about 500 to 1150 px tall on the 1440 x 900 page, then multiply every number
   by `S`. A frame that draws a design at a fraction of its size (a frame showing a 560 px popover at 382 px) gets
   `S = target / drawn`. Write a small `pos(left, top, w, h)` helper in your notes or build to keep the arithmetic
   out of the markup.
3. **Pictures** the frame holds (illustrations, avatars): download them with the connector and put the PNGs beside
   `build.py`. The build copies every `*.png` there to `assets/img/`, so use `src="assets/img/<name>.png"`.
4. **Compare flat.** Render the page square-on beside the frame's screenshot (the command is under "Looking at the
   page" below). Edges should agree to a pixel or two and paragraphs should break at the same words.

## From a still (a screenshot, a PNG or JPG, a Figma image fill)

Fetch a Figma picture with `get_screenshot` on its node.

Measure it with a small script: edges (where a row or column of pixels changes), text rows, extents, and colours at
points. None ships with the skill: write one with whatever reads pixels on the machine (Python's PIL if it is
there; `ffmpeg -vf crop=...` to cut strips, or `sips`, if it is not). Lay the page out from those numbers, then
compare brightness at matching points and the flat page beside the picture. A UI from screenshots took about 35
minutes to a first still this way.

- **Real names in the picture** become stand-ins: product names, logos (draw a plain mark of your own, in a colour
  of your own), and real domains in links (`example.com`).
- **A picture that cuts the UI off** is completed in the UI's own style: close the last block, give the panel its
  foot. Say in a comment at the top of `screen.html` what you added.

## Looking at the page

Run these from the project's `film-source/` after a build. The last frame of the clip as built is film time 8.3.

```bash
# the page square-on, to set beside the picture (written as <out>/landscape-flat-t8.30.png)
node tools/render.mjs --site site --format landscape --stills 8.3 --out <out> --tag flat --query flatcam
# what an expression gives in the page at a moment of the film; without --at it is asked at 0, before the UI exists
node tools/render.mjs --site site --format landscape --at 8.3 --eval "document.querySelector('.my-note').offsetHeight"
```

The square-on view draws the UI smaller than 1:1 (about .86 of it at a camera scale of 1.58). Before comparing edges,
resize the picture to the UI's width in the still.

## Markup rules

- **Every child of `#ui` is placed absolutely,** in px of the page (inline `style="left:..;top:..;width:..;height:.."`).
- **What the wireframe draws** comes from `data-wf` on an element:

  | `data-wf` | Drawn as |
  |---|---|
  | `box` | the element's rounded outline (its own `border-radius`) |
  | `text` | a dash per line of words, .18 of the type's size thick |
  | `path` | an SVG `<path>` as it is; its `<svg>` must have a `viewBox` and be laid out at its size |
  | `bar` | a filled bar, .3 of the element's height |

  Mark what a person would see as a part. Leave purely decorative layers (a fade, a footer's background) unmarked.
- **A glass piece needs an `id`** (`PIECE_LIST` names it) and its face colour must take `var(--lface,1)` as its
  alpha, e.g. `background: rgb(79 70 229 / var(--lface,1))`. The build sets `--lface` on the raised copy so its face
  can be denser than the page's. While a piece stands above the page the film puts its side and shadow in `--lsh`,
  so a piece's own drop shadow goes in as that variable's fallback and gives way to it:
  `box-shadow: inset 0 0 0 1px #ececec, var(--lsh, 0 2px 6px rgb(0 0 0 / .06))`. A piece with no shadow needs
  nothing.
- **A rotated or skewed layer is drawn as its upright bounding box.** Keep a lean small (a few degrees), and do not
  make a rotated layer a glass piece.
- **The timeline names a glass piece by its first two words.** A piece with none (an icon, a toggle) takes its
  `data-name`, e.g. `data-name="Updates toggle"`; without one it shows as "Piece2".
- **Live values go on the root.** `alive.js` sets custom properties on `document.documentElement`. The raised copies
  sit outside `#ui`, so a property set on the UI would not reach them.
- **Class names the film already uses:** `ln`, `lens`, `q`, `rv`, `tr`, `bar`, `dot`, `box`, `cell`, `sheet` and the
  `h-*`, `rs-*` families are the film's own, and one of them on your UI hides or restyles it. Before you name a
  class, search `kyb-base-site/styles.css` and `scene.js` for it. Prefix your own (`nt-`, `up-`, `an-`).
- **No real third-party product names or logos.** Use stand-ins ("Docs", "Tracker"). The UI's own product is fine.

## The marks' helpers (`hud-shot3.js`)

Every mark takes `t`, the film second it appears; `t` in the sample is when the shot starts, and marks are spaced
from `t + .05` to about `t + 1.4`. Coordinates are px of the page, read off elements with `box()`.

| Helper | Draws |
|---|---|
| `box(selector)` | not a mark: an element's place as `{x, y, w, h, r, b, cx, cy}` (`r` right, `b` bottom, `cx, cy` centre) |
| `fig(value, of)` | not a mark: a number as a mark prints it, whole when `of` is a whole number, else one decimal |
| `dim(x1, y1, x2, y2, {t, d, name, value, unit, hi, micro, at})` | a measure between two ticks with its figure. `name` goes before the figure, `unit` after it (default `PX`, `''` for none), `value` overrides the span. `hi` is the shot's one heavy measure, `micro` a small one. `at` puts the figure `above`, `above-end`, `below`, `after`, `right` or `left` |
| `note(points, [line, sub-line], {t, d, anchor})` | a little square at the first point, a leader through the points, and the words where it ends (`anchor: 'end'` to set them left of it) |
| `label(x, y, text, t, {cls, anchor})` | plain words; `cls: 'mi'` small, `'sub'` smaller |
| `type(gOver, {class: 'h-lab', x, y}, text, t, d)` | words typed in, letter by letter |
| `cross(x, y, t, r, diagonal)` | a small cross (`diagonal` false for an upright one) |
| `squares(x, y, on, n, t)` | a row of `n` little squares, the first `on` filled |
| `dashes(x, y, [widths], t)` | a row of short dashes |
| `thin(pathData, t)` | a hairline, for a measure's extension lines |
| `floorLine(x, y, upright, t, d, cls)` | a dotted line across the floor through a point (`cls: 'dT'` for larger dots) |

Marks sit outside the UI: off its right side from `P.r + 30`, above it from `P.y - 16`, left of it from `P.x - 18`
(the height) and `P.x - 210` (the count). Two marks at the same height on the same side overprint, so move one.

## Type

- **Fonts the page can use:** the system's (SF Pro on a Mac) and Inconsolata (bundled). A Figma font that is not on
  the machine (Inter, say) is set in SF Pro at the same weight; say so in a comment.
- **Tracking.** SF Pro at a size the frame draws small (9.55 px drawn, 12.6 px built) breaks lines differently.
  About .02em of tracking makes paragraphs break where the frame's do. Count lines with `offsetHeight` through
  `render.mjs --eval` with `--at` (see "Looking at the page"): `getBoundingClientRect` is under the camera's tilt and
  lies.
- **Leaning words.** Off-centre words lean like italics in stills. That is the camera's perspective, not the font.

## The theme

Don't style the ground, the drawing or the shadows. After the page is built, `theme.mjs` reads the UI's colours
(backgrounds, gradient stops, lines, shadows, words, SVG fills) and derives them. If a result is wrong, change what
it reads (`--root`, the moment `--at`) or the rule in `theme.mjs`, and say why. Do not type a colour into `theme.css`.
