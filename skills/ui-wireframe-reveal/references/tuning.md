# Tuning a clip

## The dial panel (turn it by hand, live)

```bash
node <project>/dials/server.mjs        # then open http://localhost:4748
```

Every setting of the clip on [DialKit](https://www.dialkit.dev)'s controls, beside the clip's own page: the camera's
angle, size, place and travel; the depth blur and how much of it is left once the lens opens; the ground's colours
and its daylight; the drawing's weight, mirror images, glow and (for a light UI) colour; the glass's height, hover,
density, frost, walls and bevel. It opens on the glass in the air, where most dials show.

DialKit's timeline along the bottom holds the clip's beats, in the clip's own seconds, one row each: **Drawing**,
**Page Comes In**, **Lens Opens**, **Alive To The End** (the UI's own motion; its end is the clip's end), and the
**Glass** layer, a row a piece named by its first words (or its Figma layer). Drag a beat to move it, drag its end to
change how long it takes; click it to type the numbers. The drawing always starts the clip, so it can be stretched but
not moved. The window runs two seconds past the clip's end and grows as the end is dragged into it, so the clip can be
made as long as wanted. Play goes round at the clip's end.

- **The camera's dials are live.** They go to the page's own `setShots()`, and the picture follows at once.
- **Every other dial, and every beat, is a page parameter** (the tables below). The page is loaded again behind the
  one showing and swapped in when it is ready, in a second or so, so what is on screen is exactly what a still with
  those settings draws.
- **Undo and redo** (⌘Z and ⇧⌘Z, or the panel's buttons) step through every change to a dial or a beat; a whole drag
  is one step. Reloading the panel goes back to the last save.
- **Save to project** writes `design/how-it-was-made/dials.json` and `film-source/site/dials.js`. Stills and renders
  use the saved dials from then on, with no build in between, and a build keeps them. Only what differs from the clip
  as built is saved. **Back to the clip as built** puts every dial back; save after it to clear the file.
- DialKit's own menu at the top of the panel keeps versions to compare while the panel is open, and its copy button
  puts the values on the clipboard. What lasts is what was saved to the project.
- `dials.json` is plain, and an agent can write it without the panel:
  `{"params": {"riseface": 0.9, "ground": "#0b0b0b"}, "shots": {"cards": {"rotateX": 44, "moveY": 30}}}`. `params`
  are page parameters; `shots.cards` is the main shot's camera in the page's own fields (`cameraX`, `cameraY`,
  `moveX`, `moveY`, `posX`, `posY`, `focusX`, `focusY`, `depthBlur`, `rotateX`, `rotateY`, `rotateZ`, `scale`,
  `perspective`). The beats are page parameters too (the table below). Once one beat has moved all of them are
  saved, each where it is, since each is given in the clip's own seconds. Build after writing it by hand. `?nodials`
  shows the page without them.
- The panel fits the clip to the window with the browser's zoom, so a measure in the drawing can sit a hair off its
  place there. A still is the truth.
- **The panel draws one copy of the clip.** A change is loaded into a second copy behind the first and swapped in
  when ready; the copy swapped out is then hidden (`visibility`), because the browser otherwise draws it under the
  one in front on every frame. Left showing, it took playback in a large window (1660 px wide on a 2x screen) from
  120 frames a second to under 30. What plays is the page whole, the same as a still. If someone says the editor
  stutters, ask how large its window is and measure it at that size, not in a small pane.
- In that zoomed page, never fade a layer that runs far past the frame (the floor's dotted lines) by its own
  opacity: the browser drops it whole the moment the opacity is under 1. Fade what is drawn inside it instead. To
  check the panel's own picture, step its preview a frame at a time in a headless browser at 2x and compare frames.

A dial is for finding a value. When the value belongs to every clip, put it into `build.py` or the rule that set it.

## Page parameters (try on stills, no build)

Pass them as the query of `stills.sh` (e.g. `"walltone=1.2&bevel=5"`) or `render.mjs --query`. When a value is
right, save it with the dial panel, or put it into `build.py` as the default.

| Parameter | What it sets | Template's value |
|---|---|---|
| `riseface` | how much of its colour a glass face keeps in the air | .93 |
| `walltone` | multiplies the walls' strength (the tones themselves come from the UI) | 1.4 |
| `wallrim` | the line of light along a wall's lower rim | .25 light, .22 dark |
| `wallfrost` | px the wall blurs what is behind it | 15 |
| `wallbright` | how much the wall brightens what is behind it | 1.18 dark, 1 light |
| `wallstreak`, `wallfall` | the light down a wall's near corners, and along it | .17, .07 |
| `wallclear` | how see-through a wall is (0 is solid in its tones) | 0 |
| `glasswall` | 0: the old flat band instead of the glass wall (to find what draws what) | 1 |
| `bevel`, `bevellit` | the rounded chamfer's size (px of the piece) and its light | 3.2, .5 |
| `risefade` | seconds a piece takes to fade in | .5 |
| `risegap` | seconds between two pieces setting off, where the timeline has not placed them | .27 / (pieces - 1) |
| `hudbar` | a word's dash, as a share of its type | .18 |
| `hudrefl`, `hudrefl2`, `hudglowa` | the drawing's mirror images and glow | from the theme |
| `openblur`, `openzone`, `openlen` | the lens opening once the UI is in: blur left, sharp zone (px), seconds | from the camera |
| `thickmul`, `liftmul` | multiply every piece's wall height, and the extra hover of a row of pieces | 1, 1 |
| `risez`, `riseabove` | how high the pieces hover, and how much higher they come in from | 50, 30 |
| `ground`, `ground2`, `groundangle` | the ground: one colour, or a gradient from the first to the second at that angle | from the theme |
| `slab`, `slabbezel`, `slabrim` | the metal frame the finished UI lies in: its thickness in a glass wall's px (0 is a sheet with no body), the ring of metal round the screen in px (0 is flush), and the light on its edges | 20, 3, 1 |
| `landshadow`, `landsize` | the soft shadow under it: its strength (0 is none) and its reach | 1, 2 |
| `throwlen`, `throwdepth`, `throwblur`, `throwkeep` | the shadows thrown in the daylight by the glass pieces and by the slab: px of shadow per px of height, how much of the light they take, their softness, and how much of the soft close shadows is kept inside a shaft | 1.6, .4, .2, .35 |
| `ink` | the drawing's colour, where the theme draws it in one (a light UI) | from the theme |
| `hudbold`, `hudlines`, `hudh`, `hudg` | the drawing's weight and strength, and how far it and its marks stand above the floor | .9, 1, 20, 19 |
| `risefrost`, `panelip` | a glass face's frost in px, and the line of light round its edge (0 is none) | 6, 0 |
| `light`, `lightshade`, `lightsun`, `lightangle` | the daylight across the ground (a dark UI's): on, its shade, its sun, its angle | 1, .2, .15, 62 |
| `nodials` | the page without the project's saved dials | off |
| `cards` | the main shot's whole camera, as `camera.txt`'s ten fields | `camera.txt` |
| `view-cards` | the main shot's view (`down` is tipped straight back) | `down` |
| `flatcam` | square-on, no tilt: compare the build with the design | off |
| `intro` | play the bar and sidebar shots at the film's pace (they pass in .2 s otherwise) | off |

## The beats (the timeline's, in the clip's own seconds)

The clip starts just after the drawing's first line. A beat given here is put exactly there, whatever the others do;
one not given is where the page's own figures put it, after the beats before it. `INFO.beats` and `INFO.clip`
(`render.mjs --eval`) report where they all are.

| Parameter | What it sets | As built (the demo) |
|---|---|---|
| `drawlen` | how long the drawing takes (it always starts the clip) | 3.16 |
| `glass1at`, `glass1len` (2, 3 ...) | when each glass piece sets off, and how long until it has landed | 3.21 and 1.24, the next .045 later |
| `pageat`, `pagelen` | the finished page coming in over the drawing (never before `pageafter` past the last piece's start) | 3.93, .48 |
| `lensat`, `openlen` | the lens starting to open, and how long it takes | 4.57, .7 |
| `aliveat` | the UI's own motion starting (its loader, its progress) | 3.77 |
| `cliplen` | how long the clip runs; the render's cut and the check follow it | 8 |

The page never comes in until every glass piece has set off and risen in: at the least `pageafter` (.3 s, a piece's
time to rise) after the last one sets off. A piece that set off later faded in over a page already arriving, and its
two copies, the glass one hovering and the page's own beneath, read as one piece shown twice. The page holds to
this whatever `pageat` says, and the dial panel's timeline does the same: moving a piece past the page pushes the
page on, and the page cannot be dragged in front of the last piece. In the built clip the last piece sets off .45 s
before the page, so the rule never moves it.

No glass piece lands long before one that hovers over it. From a camera tipped back, a piece in the air is drawn
further up the frame than where it lies, over the piece behind it; if that one has already landed, its words are
cut off under the hovering one's wall and shadow. A piece timed to land sooner than that hovers on, and comes down
at most one built step (`gap`) per place ahead of the piece that would cover it, as the built clip does. A cascade
still sets off as it was drawn. `INFO.beats` reports each landing as it is, and the dial panel sets its rows to
what the page drew, so a row can come back longer than it was dragged.

A glass piece comes in at its own pace, whatever `drawlen` is. A piece may set off before the drawing is complete,
and one that does comes in more slowly than one that sets off after it: in the built clip its fade takes up to
.25 s where a later piece takes .18, a softer start laid over the drawing's last lines. That is the piece's own
pace, not the drawing's. Shortening or lengthening the drawing leaves it alone (`pieceClock` in `scene.js`), so to
shorten a drawing and keep a reveal as it was, move every later beat earlier by exactly what the drawing lost. Move
them by less and the first pieces set off later against the drawing's end than they did, and fade in faster.

## The camera (`camera.txt`)

There are ten fields: `ax,ay,bx,by,fx,fy,ox,oy,scale,blur`.

- `ax,ay` and `bx,by` are the page point the shot aims at when it starts and ends: the camera slides from one to the
  other, by default 25 px straight down.
- `fx,fy` are the focus, as a share of the frame.
- `ox,oy` is where the aim sits on screen (960,540 is the middle).
- `scale` is how large the page is drawn.
- `blur` is the depth blur, as a share of the film's.

The build writes a fit for the UI's size: aimed at 720,610, scale `min(1150 / UI_H, 1250 / UI_W)`, blur .3. Its
second line records that fit, and while the first line still matches it the build refits it whenever `UI_W` or `UI_H`
changes. Edit the first line and it is yours from then on.
Then:
- **The whole UI should be in frame on the last frame,** with a little margin; the drawing may run off the top early on.
- **Raise the aim's y** (e.g. 620) to move the UI up on screen; **lower the scale** for more margin.
- **Blur:** .25 to .4. Above that, the near and far ends of a tall UI go soft ("reduce blur here").
- **A turned view** (tilt, turn, roll), when one is wanted: `theme.mjs` derives one per UI (`view` in
  `theme.json`). In `build.py`, add it to the scene's views by replacing `  down: { rx: DOF.rx, ry: 0, rz: 0 },` with
  that line plus `  film: { rx: .., ry: .., rz: .., persp: .. },`, and give `'film'` to the main shot's
  `add('cards', ...)` in place of `'down'`. Then refit the camera on stills.

## When the check fails

`check.py` prints the frames that stand apart from their neighbours. Pull them and the frames beside them, then look
at an RGB difference image (YUV difference images come out green and useless):

```bash
ffmpeg -i clip.mp4 -vf "select='between(n,204,207)'" -vsync 0 f%d.png
ffmpeg -i f1.png -i f2.png -filter_complex "[0]format=rgb24[a];[1]format=rgb24[b];[a][b]blend=all_mode=difference,lutrgb=r='val*10':g='val*10':b='val*10'" diff.png
```

To measure an area's brightness frame by frame, use `signalstats`:
`ffmpeg -i clip.mp4 -vf "select='between(n,198,214)',crop=W:H:X:Y,format=gray,signalstats,metadata=print:key=lavfi.signalstats.YAVG" -vsync 0 -f null - 2>&1 | grep YAVG`

| What stands out | Cause | Fix |
|---|---|---|
| A glass piece appears in 4 or 5 frames | the fade-in is too quick for a light piece on a dark ground | `risefade` .5 or more |
| A one-frame flicker of text as a piece lands | the copy and the page differ by a fraction of a pixel | the melt (`R.melt`) is there for this; keep it |
| A frame at the start or end of a linear fade | linear fades kink | ease it (`E.io`) |

## Faults seen on stills

| Looks like | Cause | Fix |
|---|---|---|
| A white slab under a light piece | the wall's tones at .85 over a dark ground | the template's .58; `walltone` |
| A second border under a small piece | a thin wall's lower rim | more height (20 for a chip), not less |
| Edges near white on pieces in the middle | the sharp zone makes them crisp | `edge` .5 in `PIECE_LIST` |
| The ground stays the template's navy somewhere | `.bgart .navy` has a copy inside `#view` (`#viewbg`) | `theme.css` clears it; keep that rule |
| A piece's raised copy shows a square tab | a 50% radius on a raised copy reads as 50 px | set the radius in px |
| A part of your UI is invisible | its class is one of the film's (`lens`, `ln`, `q`) | rename it |
| The drawing of a gradient-painted line is invisible | the gradient's defs are inside the hidden UI | put SVG defs in the page's `<body>` |

- **To find what draws something, turn layers off on a still** with page parameters (`glasswall=0`, `walltone=0`)
  before changing code. A white "height" under a piece was the wall's own tones, not the frost or the edge band.
- **To compare edges, measure them:** crop a 6 px strip through the lines with ffmpeg (`crop=...,format=gray`) and
  read the bytes.

## Rendering

- `render-all.sh` runs three passes: frames, the blur list, then the clips with the cut. It takes about 7 minutes
  at 12 jobs. Run it in the background.
- A still taken while a film renders can differ by a level here and there, so compare stills for sameness only when
  nothing else renders.
- A re-cut is seconds: the cut is an encode of `film-source/out/clips/clip-3.mp4`.
- **Stop a render that a new note has overtaken,** rather than let it finish a clip nobody wants. Never restore a
  snapshot or build into `film-source/site` while a render runs.
- `snapshot.sh save` before every change the director might take back; `snapshot.sh restore` brings it all back.
