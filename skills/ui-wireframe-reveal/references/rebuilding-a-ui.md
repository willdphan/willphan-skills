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
4. **Compare flat.** Render the page square-on (`render.mjs --query flatcam`) beside the frame's screenshot. Edges
   should agree to a pixel or two and paragraphs should break at the same words.

## From a still (a screenshot, a PNG or JPG, a Figma image fill)

Fetch a Figma picture with `get_screenshot` on its node.

Measure it with a small script: edges (where a row or column of pixels changes), text rows, extents, and colours at
points. Lay the page out from those numbers, then compare brightness at matching points and the flat page beside the
picture. A UI from screenshots took about 35 minutes to a first still this way.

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
  can be denser than the page's. Put a piece's shadow in `var(--lsh, 0 0 #0000)` if it has one.
- **The timeline names a glass piece by its first two words.** A piece with none (an icon, a toggle) takes its
  `data-name`, e.g. `data-name="Updates toggle"`; without one it shows as "Piece2".
- **Live values go on the root.** `alive.js` sets custom properties on `document.documentElement`. The raised copies
  sit outside `#ui`, so a property set on the UI would not reach them.
- **Class names the film already uses:** `ln`, `lens`, `q`, `rv`, `tr`, `bar`, `dot`, `box`, `cell`, `sheet` and the
  `h-*`, `rs-*` families are the film's own, and one of them on your UI hides or restyles it. Before you name a
  class, search `kyb-base-site/styles.css` and `scene.js` for it. Prefix your own (`nt-`, `up-`, `an-`).
- **No real third-party product names or logos.** Use stand-ins ("Docs", "Tracker"). The UI's own product is fine.

## Type

- **Fonts the page can use:** the system's (SF Pro on a Mac) and Inconsolata (bundled). A Figma font that is not on
  the machine (Inter, say) is set in SF Pro at the same weight; say so in a comment.
- **Tracking.** SF Pro at a size the frame draws small (9.55 px drawn, 12.6 px built) breaks lines differently.
  About .02em of tracking makes paragraphs break where the frame's do. Count lines with `offsetHeight` through
  `render.mjs --eval`: `getBoundingClientRect` is under the camera's tilt and lies.
- **Leaning words.** Off-centre words lean like italics in stills. That is the camera's perspective, not the font.

## The theme

Don't style the ground, the drawing or the shadows. After the page is built, `theme.mjs` reads the UI's colours
(backgrounds, gradient stops, lines, shadows, words, SVG fills) and derives them. If a result is wrong, change what
it reads (`--root`, the moment `--at`) or the rule in `theme.mjs`, and say why. Do not type a colour into `theme.css`.
