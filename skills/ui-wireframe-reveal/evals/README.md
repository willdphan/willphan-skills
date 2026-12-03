# The demo, rebuilt from its Figma frame

The test that the skill makes the original every time. `analog-chat-panel/export.json` is what
`scripts/figma-export.js` returns for the demo's flat Figma frame ("Chat with AI · analog (flat)"), and the two
PNGs are that export's rasters (the punched tape's holes). Run from this folder:

```bash
sh ../scripts/new-clip.sh /tmp/golden golden --from analog-chat-panel/export.json analog-chat-panel
cd /tmp/golden && sh design/how-it-was-made/render-all.sh "$PWD" 12 && python3 design/how-it-was-made/check.py golden-16x9.mp4 8
sh <skill>/scripts/compare.sh <the original demo clip> /tmp/golden/golden-16x9.mp4 /tmp/golden-compare
```

What it must show, set beside the original:
- **The pieces.** The same seven rise, in the same order: the user's message, the dial as a disc, the four source
  chips in two rows (the far row 16 px higher), then the input bar. They are 20 thick (chips and dial) or 26, and
  .045 s apart. The converter prints the list; check it before rendering.
- **The camera.** Tipped straight back, the same framing and depth blur (`720,602,720,627,.5,.5,960,540,1.55,.4`).
- **The ground.** The frame's own `#101010`, with the daylight's soft sweeps across it. No tint.
- **The drawing.** White and fine. The dial is drawn as a circle and the tape as one bar. The marks read PANEL,
  HEIGHT, MESSAGE / THREAD / INPUT down the right, SOURCES × 4, NOTE 428 × 60, and THREAD = 1 MESSAGE /
  + 4 SOURCES · 3 STEPS.
- **The glass.** Dark faces at .93 and walls of the panel's own greys. The chips and the dial have half the edge
  lines. The fade-in is .18 s.
- **The hold.** The dial comes round and rests in the frame's own pose on the last frame. The tape is punched from
  about half to the frame's state, its cyan newest row travelling with the front.

Last run: the clip passes the check (480 frames, 8.000 s, no frame apart) and stands at 28.2 dB PSNR against the
original on average over all 480 frames; on the four-moment sheet the two read as the same film.

What is not the same, and why: the original's page was written by hand from the same frame, so a line or an icon
can sit a pixel apart. The original's dial moves only its needle; from a frame, the rule turns the whole loader
(the frame does not say which part is a needle).
