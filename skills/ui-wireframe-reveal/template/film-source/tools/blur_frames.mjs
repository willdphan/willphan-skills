// Works out how many pictures each frame of the film needs for its motion blur (out/blur-frames.json, which
// render_film.mjs hands to render.mjs --blur-frames).
//
//   node tools/blur_frames.mjs --clips 3,5      after rendering those clips with --no-blur
//   node tools/blur_frames.mjs                  every clip (the whole film rendered with --no-blur)
//
// A frame in which nothing moves fast needs one picture; sampling it eight times only costs time. How fast things
// move is read off the clip as rendered WITHOUT blur: for each pair of neighbouring frames, the largest change in
// any 30px block of the picture (0 to 255). A frame's score is the larger of its two pairs' (never across a cut):
// 25 and over gets 8 pictures, 12 and over gets 4, the rest 1.
// A clip that is not named keeps the numbers it had, by its place in the film, so long as it is still as long as it
// was; one that is not gets 8 for every frame (slow to render, but right).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const argv = process.argv.slice(2), arg = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : argv[i + 1]; };
const SEG = path.join(ROOT, 'out', 'clips'), OUT = path.join(ROOT, 'out', 'blur-frames.json');
const ranges = JSON.parse(fs.readFileSync(path.join(SEG, 'clips.json'), 'utf8'));
const old = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : null;
const named = arg('clips') ? String(arg('clips')).split(',').map(Number) : ranges.map((_, i) => i + 1);
const total = ranges[ranges.length - 1][1], k = new Array(total).fill(8);
const report = [];
ranges.forEach(([a, b], i) => {
  const n = i + 1;
  if (named.includes(n)) {
    const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', path.join(SEG, `clip-${n}.mp4`), '-vf',
      'format=gray,tblend=all_mode=difference,scale=64:36:flags=area,signalstats,metadata=print:key=lavfi.signalstats.YMAX:file=-', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1 << 26 });
    const v = [...r.stdout.matchAll(/YMAX=([\d.]+)/g)].map(m => +m[1]);   // v[j]: the change from frame j to frame j + 1 of the clip
    if (v.length !== b - a - 1) throw new Error(`clip ${n}: ${v.length + 1} frames measured, ${b - a} expected`);
    for (let f = 0; f < b - a; f++) { const s = Math.max(f > 0 ? v[f - 1] : 0, f < v.length ? v[f] : 0); k[a + f] = s >= 25 ? 8 : s >= 12 ? 4 : 1; }
    report.push(`clip ${n}: measured`);
  } else if (old && old.for[i] && old.for[i][1] - old.for[i][0] === b - a) {
    for (let f = 0; f < b - a; f++) k[a + f] = old.k[old.for[i][0] + f];
    report.push(`clip ${n}: kept`);
  } else report.push(`clip ${n}: no numbers, 8 for every frame`);
});
fs.writeFileSync(OUT, JSON.stringify({ for: ranges, k }));
const count = c => k.filter(x => x === c).length;
console.log(report.join('; '));
console.log(`${count(8)} frames get 8, ${count(4)} get 4, ${count(1)} get 1: ${k.reduce((s, x) => s + x, 0)} pictures for ${total} frames`);
