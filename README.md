# willphan-skills

Agent skills for making and showing interface work. One so far.

## ui-wireframe-reveal

An agent skill that makes an 8-second reveal clip of one UI. Its wireframe draws itself at a tipped-back camera
angle, a few of its pieces rise out of the drawing as dense glass and land, and the finished UI holds for three
seconds with its loader or progress still moving. 1920x1080, 60 fps MP4, rendered frame by frame from an HTML page in
headless Chrome.

Give it a Figma frame, and the same frame gives the same clip every time. Or give it a still (a screenshot, an image,
a Figma link that is a pasted picture), and the agent rebuilds the UI in HTML from it first.

[![The demo clip playing: the wireframe draws itself, glass pieces rise and land, the finished panel holds](media/analog-chat-panel.webp)](media/analog-chat-panel.mp4)

The demo, an analog chat panel: [the clip](media/analog-chat-panel.mp4), 7.1 s at 1920x1080 and 60 fps (the preview
above is half the size at 24 fps). Its drawing was shortened on the dial panel's timeline; as built the clip is 8 s.

![The demo clip at four moments: the wireframe drawn, the glass pieces in the air, the finished UI in, the last frame](media/analog-chat-panel-sheet.png)

### Install

```sh
npx skills add willdphan/willphan-skills
```

Or copy `skills/ui-wireframe-reveal/` into your agent's skills folder (for Claude Code, `~/.claude/skills/ui-wireframe-reveal/`,
or `.claude/skills/ui-wireframe-reveal/` inside one repo).

Then ask your agent for a reveal, or call it directly:

```
/ui-wireframe-reveal make a reveal clip of this frame: <link to a Figma frame>
/ui-wireframe-reveal make a reveal clip of this UI: <a screenshot or image>
```

### What it makes

| Clip time | Beat |
| --- | --- |
| 0 to 3.0 s | The wireframe draws itself: the UI's outline, its words as dashes, its parts as fine outlines. Measures, notes and dotted floor lines appear round it, with its mirror image and floating dust. |
| 3.0 to 5.0 s | The pieces a person would press or read first rise out of the drawing as glass. They hover, land one after another and melt into the page as the finished UI comes in over the drawing. |
| 5.0 to 8.0 s | The finished UI holds, alive: a loader turns, a progress fill moves, a light crosses a button. The lens opens so most of it is sharp. |

The page is a pure function of time, so a still at any moment is exact and a render comes out the same on every run.

### Try it on the demo

Needs Node 18+, python3, ffmpeg and a Chromium headless shell (`npx playwright install chromium` gives one).

The demo's Figma frame is kept in the skill as an export, so the whole road from a frame to a clip runs without Figma:

```sh
cd skills/ui-wireframe-reveal

# 1. Make the project from the frame's export. It prints the UI's size and the glass pieces it picked.
sh scripts/new-clip.sh /tmp/reveal-demo demo --from evals/analog-chat-panel/export.json evals/analog-chat-panel

# 2. Look before rendering: four stills and a sheet, in a few seconds.
sh scripts/stills.sh /tmp/reveal-demo /tmp/reveal-demo-stills

# 3. Render the clip, then check it: 1920x1080, 60 fps, its own length, no frame that stands apart from its neighbours.
cd /tmp/reveal-demo
sh design/how-it-was-made/render-all.sh "$PWD" 12
python3 design/how-it-was-made/check.py demo-16x9.mp4
```

The render takes about seven minutes at 12 jobs, in software. The clip is `/tmp/reveal-demo/demo-16x9.mp4`.

### From your own UI

- **From a Figma frame** (the default). The agent reads the frame with `scripts/figma-export.js` through the Figma
  connector, and `scripts/figma_to_page.py` writes the page, the glass pieces, the marks, the motion and the camera
  by rule. Nothing is chosen by hand, which is why a frame always gives the same clip.
- **By hand**, from a still (a screenshot, an image, a Figma image fill) or for a UI that needs more than the rules give: rebuild the UI in `screen.html` and
  `screen.css`, pick the pieces, say what moves in the last three seconds, and build.

`skills/ui-wireframe-reveal/SKILL.md` has both, step by step.

### Turn the dials

Every clip project comes with a dial panel built on [DialKit](https://www.dialkit.dev): the clip's own page, live,
with every setting on a control and the clip's beats on DialKit's timeline.

```sh
node /tmp/reveal-demo/dials/server.mjs        # then open http://localhost:4748
```

![The dial panel beside the demo clip: its dials at the right, the clip's beats on DialKit's timeline along the bottom](media/dial-panel.png)

| Folder | What its dials turn |
| --- | --- |
| Angle | Tilt, turn and roll of the UI, the lens, its size, and where the camera looks and sits in the frame |
| Motion | The camera's travel, and how fast a glass piece fades in |
| Blur | The depth blur and its line of focus, and how much of it is left once the UI is in |
| Ground | The background's colour or gradient, the metal frame the UI lies in and its shadow, the daylight and the dust |
| Wireframe | The drawing's weight, strength and height, its mirror images and glow, and its colour over a light UI |
| Glass | The pop-ups' height, hover, density, frost, bevel and walls |

The timeline holds when things happen, one row a beat: the drawing, each glass piece, the page coming in, the lens
opening, and the UI's own motion, whose end is the clip's end. Drag a beat to move it, drag its edge to make it
longer or shorter; the clip itself can be made longer or shorter the same way.

The camera's dials move the picture at once. Everything else redraws it in a second or so, and what you see is
exactly what a still with those settings draws. ⌘Z and ⇧⌘Z undo and redo any dial or beat. **Save to project**
writes it all into the project, and stills and renders use it from then on. Only what differs from the clip as built
is saved, and one button puts it all back.

### Every rule has a reason

The look is a short list of rules, and each one came from a note on a real take. The skill gives the reason with the
rule, so an agent can handle the UI you bring that the demo never covered. A few of them:

- **The ground is always darker than the UI, in its own colours.** It is derived from the UI, never typed in or
  carried over from another clip.
- **The glass is dense, in the piece's own colour.** "Less translucent" meant denser, not whiter.
- **The finished UI lies on the ground in a thin metal frame.** Its shadow is soft, close and faint: the frame
  says "surface", and a heavy shadow was sent back three times.
- **A wall that reads as a second border wants more height, not less.**
- **The drawing is fine inside the UI.** The outline and the marks round it keep their weight; everything inside is
  lighter.
- **The clip starts at the wireframe's first line** and its last three seconds are the finished UI, still moving.

### What's inside

| Path (under `skills/ui-wireframe-reveal/`) | What it does |
| --- | --- |
| `SKILL.md` | Which road to take, the rules of the look and the timing, the dial panel, and how to verify and deliver |
| `agents/openai.yaml` | The skill's display name and one-line description, for agents that read it |
| `references/` | How to rebuild a UI in HTML, and how to tune a clip |
| `scripts/figma-export.js` | Reads one Figma frame (it only reads) and returns it as JSON |
| `scripts/figma_to_page.py` | Turns that export into the page, pieces, marks, motion and camera, by rule |
| `scripts/new-clip.sh` | Makes a project from the template and builds it |
| `scripts/stills.sh` | Stills at the clip's four moments and a sheet of them, without rendering the film |
| `scripts/compare.sh` | Sets a clip beside a reference: side by side, a sheet, and how far apart they are |
| `scripts/theme.mjs` | Derives the ground, the drawing's colour, its reflections, the dust and the shadows from the UI |
| `scripts/snapshot.sh` | Saves or restores a whole state of a project, so "go back" is one command |
| `template/` | The project a clip is made in: the base page, the render tools, the dial panel, the build |
| `template/dials/` | The dial panel: a small local server and one page, with DialKit's standalone build beside it |
| `evals/` | The demo's Figma frame as an export: rebuild it to check the skill on your machine |

### Notes

- The skill has no packages to install. Its scripts use Node's and Python's standard libraries, ffmpeg and the
  Chromium headless shell. They write to the project folder you name, plus a throwaway browser profile in the
  system's temp folder.
- Rendering opens the page from a server on `127.0.0.1` and fetches nothing from the network. The dial panel listens
  on this machine only.
- The dial panel ships DialKit 2.2.1's plain-JavaScript build (MIT) unchanged, with its licence, in
  `template/dials/vendor/dialkit/`. It needs no install and works offline.
- The Figma export only reads the frame. Nothing is written to your file.
- The UI's words are set in the system face (SF Pro on a Mac). The marks use Inconsolata, which is bundled under the
  SIL Open Font License.
- A clip should show no real third-party product names or logos. Use stand-ins.

## Credits

The dial panel is built on [DialKit](https://www.dialkit.dev), shipped unchanged with its own licence.

## License

MIT
