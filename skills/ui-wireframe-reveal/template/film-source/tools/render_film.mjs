// Renders the 16:9 film clip by clip, joins the clips into the whole film, and writes the video the clip editor hands
// over: the film with the editor's cut applied.
//
//   node tools/render_film.mjs --film-json <editor>/film.json [--clips 4,5] [--shots <tweaks.json>] [--jobs 6] [--gpu]
//
// --gpu draws every part on the GPU (macOS only: see render.mjs --gpu for what that does and does not change), several
// times faster. Once a film is rendered that way, film.json is given "gpu": true, which later runs, and the clip
// editor's button, follow without the flag; `--gpu 0`, or "gpu": false in film.json, goes back to software.
// out/clips/drawn.json notes how each clip file was drawn, and a run says so when the film it joins is part each: the
// two agree to about 50 dB still for still, so a film can be part each, but render every clip (no --clips) to have it
// one way. A film that was on the GPU before clips were noted was drawn with the option's first flags, which are
// not software's pictures (render.mjs): its clips are noted as that, and a run says to render them again.
//
// Every clip is kept as its own file in out/clips/. After a change to one clip, name it with --clips (numbered from 1)
// and only it is rendered again before the film is joined afresh; without --clips every clip is rendered, and
// --clips 0 renders none. A clip whose file is missing, or whose place in the film has moved since its file was made,
// is rendered whether named or not.
// --shots lays a file of shot tweaks ({ "flow": { "scale": 2 } }) over site/shots.json for this render, and makes them
// part of site/shots.json once the film has been written.
//
// The editor's film.json names two files, and both are written:
//   "master"  the whole film: the clips joined as they are. The editor plays this one, so a trim can be taken back.
//   "video"   the film with the cut applied. This is the one to hand over.
// The cut is kept beside film.json, in cut.json: the pieces the editor divides the film into, each keeping a run of
// its frames or none. --cut-from names a new cut, which replaces the kept one once the video is written. Clips the cut
// leaves whole go into the video as they are; the kept frames of a trimmed clip are encoded once more, from its file.
// A cut made before a clip changed length moves along with the clips. film.json's clip list and tweaks are refreshed.
// Without --film-json only the whole film is written, to --out (out/film.mp4 unless named); --deliver and --cut name
// the video and the kept cut by hand.
//
// Prints "progress <frames done> <frames to do>" as it goes: first for the render, then, after a line "stage video",
// for the trimmed clips. Every frame is a pure function of its time, so clips rendered apart join without a seam. A
// clip is rendered in several parts at once; the parts are kept lossless and the clip is then encoded once, as a
// whole, so the film gains one keyframe per clip and not one per part (a keyframe of this grainy backdrop is costly:
// thirty of them added half again to the file).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));   // the folder that holds site/ and tools/
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : argv[i + 1]; };
const FPS = 60, JOBS = Math.max(1, +arg('jobs', 6)), SEG = path.join(ROOT, 'out', 'clips'), TRIMMED = path.join(ROOT, 'out', 'cut');
const filmJson = arg('film-json') ? path.resolve(arg('film-json')) : null;
const editor = filmJson && fs.existsSync(filmJson) ? JSON.parse(fs.readFileSync(filmJson, 'utf8')) : {};
// --gpu, --gpu 0 (or false, off, no), or neither: then film.json's "gpu" decides. Only macOS is set up for it.
const gpuFlag = argv.includes('--gpu') ? !['0', 'false', 'off', 'no'].includes(String(arg('gpu'))) : null;
const gpuAsked = gpuFlag ?? editor.gpu === true, GPU = gpuAsked && process.platform === 'darwin';
if (gpuAsked && !GPU) console.error('--gpu is only set up for macOS (Metal): drawing in software');
const beside = p => path.resolve(path.dirname(filmJson), p);
const out = path.resolve(arg('out', editor.master ? beside(editor.master) : path.join(ROOT, 'out', 'film.mp4')));
const video = arg('deliver') ? path.resolve(arg('deliver')) : editor.master && editor.video ? beside(editor.video) : null;
const cutFile = arg('cut') ? path.resolve(arg('cut')) : video && filmJson ? beside('cut.json') : null;
const env = { ...process.env, PATH: [process.env.PATH, '/opt/homebrew/bin', '/usr/local/bin'].filter(Boolean).join(path.delimiter) };   // where Homebrew keeps ffmpeg

const kids = new Set(), partFiles = new Set();   // the renders under way, and the part files of clips not yet joined
const dropParts = () => { for (const f of partFiles) fs.rmSync(f, { force: true }); };   // a failed render leaves none behind
const run = (cmd, args, onLine) => new Promise((ok, no) => {
  const p = spawn(cmd, args, { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let all = '', buf = '', err = '';
  kids.add(p);
  p.stdout.on('data', d => {
    all += d; buf += d;
    for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) if (onLine) onLine(buf.slice(0, i));
  });
  p.stderr.on('data', d => {
    err = (err + d).slice(-3000);
    if (/drawing it again/.test(String(d))) console.log(`note: a part is drawn again (${(/lost its drawing|GPU process was replaced|Chrome stopped|did not answer|page crashed|pipe to Chrome broke/.exec(err) || ['it stopped'])[0]})`);
  });
  p.on('error', e => { kids.delete(p); no(e); });
  p.on('close', code => {
    kids.delete(p);
    if (code === 0) ok(all); else no(new Error(`${path.basename(cmd)} ${path.basename(String(args[0]))} stopped (${code}): ${err.trim() || all.slice(-600)}`));
  });
});
// render.mjs stops rather than draw a damaged picture, and draws a part again by itself when it stopped for a cause
// another try cures (a canvas of the page that lost its drawing, Chrome's GPU process replaced, Chrome gone or
// silent: a busy machine's doing, in software too, which used to give frames with a blank canvas and no error).
// The part comes out as an undisturbed render draws it; run() passes the news on as a note.
const render = (extra, onLine) => run(process.execPath, ['tools/render.mjs', '--site', 'site', '--format', 'landscape', ...(GPU ? ['--gpu'] : []), ...extra], onLine);
const frames = async file => +(await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-count_packets', '-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', file])).trim();
// The same encode render.mjs gives a film. Every file that goes into the film or the video is made with exactly this,
// which is what lets them be joined without encoding them again.
const ENCODE = ['-c:v', 'libx264', '-preset', 'slow', '-crf', '15', '-pix_fmt', 'yuv420p', '-color_primaries', 'bt709', '-color_trc', 'bt709',
  '-colorspace', 'bt709', '-color_range', 'tv', '-r', String(FPS), '-movflags', '+faststart'];
const AS_FILM = ['-bsf:v', 'h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1', '-movflags', '+faststart'];
const join = async (files, to, more = [], copy = true) => {   // one file out of several, copied as they are or encoded afresh
  const list = to + '.txt';
  // Each file's length is stated from its frame count. Left to the file's own header it can be a fraction of a
  // millisecond off (a trimmed clip's was 5.683008 s for 341 frames), and every file after it then sits that far off
  // the frame grid.
  const lines = [];
  for (const f of files) lines.push(`file '${path.resolve(f).replace(/'/g, "'\\''")}'\nduration ${((await frames(f)) / FPS).toFixed(6)}\n`);
  fs.writeFileSync(list, lines.join(''));
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, ...(copy ? ['-c', 'copy'] : []), ...more, to]);
  fs.rmSync(list);
};
const beside_ = (file, tag) => file.replace(/\.mp4$/, '') + `.${tag}.mp4`;   // where a file is written before it takes its place
const same = (a, b) => fs.existsSync(a) && fs.existsSync(b) && fs.statSync(a).size === fs.statSync(b).size && fs.readFileSync(a).equals(fs.readFileSync(b));

// ---- the cut
// Its pieces cover the film end to end. Each lies within one clip, covers frames [a, b) of the film and keeps
// [in, out) of them, or is removed whole (off).
const soundCut = (pieces, clips, total) => Array.isArray(pieces) && pieces.length > 0 && pieces[0].a === 0 && pieces[pieces.length - 1].b === total &&
  pieces.every((p, i) => [p.a, p.b, p.in, p.out].every(Number.isInteger) && p.b > p.a && (!i || p.a === pieces[i - 1].b) &&
    p.in >= p.a && p.out <= p.b && p.out > p.in && clips.some(c => p.a >= c.a && p.b <= c.b));
function fitCut(cut, clips, total) {   // the pieces of a cut made for cut.for, moved along with the clips they belong to
  if (!cut || !Array.isArray(cut.clips) || !Array.isArray(cut.for) || cut.for.length !== clips.length) return null;
  const pieces = [];
  clips.forEach((c, i) => {
    const [a0, b0] = cut.for[i], mine = cut.clips.filter(p => p.a >= a0 && p.b <= b0);
    const to = f => Math.min(c.b, Math.max(c.a, f - a0 + c.a));
    mine.forEach((p, k) => {
      const q = { ...p, a: to(p.a), b: k === mine.length - 1 ? c.b : to(p.b) };
      if (q.b <= q.a) return;                                                // the clip now ends before this piece starts
      q.in = Math.min(q.b, Math.max(q.a, to(p.in)));
      q.out = p.out === p.b ? q.b : Math.min(q.b, Math.max(q.a, to(p.out)));     // kept to its end before, kept to its end now
      if (q.out <= q.in) { q.in = q.a; q.out = q.b; console.log(`warning: the trim of "${p.name}" no longer fits the clip, so it is whole again`); }
      pieces.push(q);
    });
  });
  return soundCut(pieces, clips, total) ? pieces : null;
}
function keptOf(pieces, c) {   // the runs of frames the cut keeps of one clip, joined where they touch
  if (!pieces) return [[c.a, c.b]];
  const runs = [];
  for (const p of pieces) {
    if (p.off || p.a < c.a || p.b > c.b) continue;
    const last = runs[runs.length - 1];
    if (last && last[1] === p.in) last[1] = p.out; else runs.push([p.in, p.out]);
  }
  return runs;
}
async function deliver(clips, pieces, to) {   // the film with the cut applied, written beside `to`; returns that file and its length
  fs.mkdirSync(TRIMMED, { recursive: true });
  const files = [], jobs = [];
  let kept = 0;
  for (const c of clips) {
    const runs = keptOf(pieces, c), n = runs.reduce((s, [a, b]) => s + b - a, 0);
    if (!n) continue;
    kept += n;
    if (n === c.b - c.a) { files.push(c.file); continue; }
    const file = path.join(TRIMMED, `clip-${c.n}.mp4`), st = fs.statSync(c.file);
    const note = JSON.stringify({ keep: runs.map(([a, b]) => [a - c.a, b - c.a]), of: [st.size, Math.round(st.mtimeMs)] });
    files.push(file);
    const made = fs.existsSync(file) && fs.existsSync(file + '.json') && fs.readFileSync(file + '.json', 'utf8') === note;
    if (!made) jobs.push({ c, runs, n, file, note, done: 0 });      // the same trim of the same clip file is not encoded twice
  }
  if (!kept) throw new Error('The cut keeps nothing of the film.');
  const toDo = jobs.reduce((s, j) => s + j.n, 0);
  let last = -1;
  const report = () => { const d = jobs.reduce((s, j) => s + j.done, 0); if (d !== last) { last = d; console.log(`progress ${d} ${toDo}`); } };
  console.log('stage video');
  report();
  for (const j of jobs) {
    const tmp = beside_(j.file, 'part'), pick = j.runs.map(([a, b]) => `between(n,${a - j.c.a},${b - 1 - j.c.a})`).join('+');
    fs.rmSync(j.file + '.json', { force: true });
    // Frames are picked by number and given fresh, evenly spaced times, so the cuts land on exact frames.
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1', '-i', j.c.file, '-an',
      '-vf', `select='${pick}',setpts=N/(${FPS}*TB)`, ...ENCODE, tmp], line => {
      const m = /^frame=\s*(\d+)/.exec(line);
      if (m) { j.done = Math.min(j.n, +m[1]); report(); }
    });
    const n = await frames(tmp);
    if (n !== j.n) { fs.rmSync(tmp, { force: true }); throw new Error(`The trimmed clip ${j.c.n} came out ${n} frames long, not ${j.n}.`); }
    fs.renameSync(tmp, j.file); fs.writeFileSync(j.file + '.json', j.note);
    j.done = j.n; report();
  }
  for (const f of fs.readdirSync(TRIMMED)) {      // trims of clips that are whole again, or gone
    const p = path.join(TRIMMED, f);
    if (!files.includes(p) && !files.includes(p.replace(/\.json$/, ''))) fs.rmSync(p, { force: true });
  }
  const part = beside_(to, 'part');
  await join(files, part, AS_FILM);
  const n = await frames(part);
  if (n !== kept) { fs.rmSync(part, { force: true }); throw new Error(`The video came out ${n} frames long, not ${kept}.`); }
  return { part, frames: kept };
}

async function main() {
  if (video === out) throw new Error(`${path.basename(out)} is the video the clip editor writes, with its cut applied. The whole film goes to the "master" that film.json names: leave --out off.`);

  // ---- what to render
  const shotsFile = arg('shots'), shots = shotsFile ? JSON.parse(fs.readFileSync(path.resolve(shotsFile), 'utf8')) : null;
  const query = shots ? ['--query', 'shots=' + encodeURIComponent(JSON.stringify(shots))] : [];
  const info = JSON.parse(await render([...query, '--info']));
  if (!info.clips?.length) throw new Error('This cut of the film lists no clips.');
  const total = Math.round(info.duration * FPS);
  const at = t => Math.min(total, Math.max(0, Math.ceil(t * FPS - 1e-6)));   // a frame belongs to the clip its time falls in
  const clips = info.clips.map((c, i) => ({ n: i + 1, name: c.name, a: at(c.start), b: at(c.end), file: path.join(SEG, `clip-${i + 1}.mp4`) }));
  clips[0].a = 0; clips[clips.length - 1].b = total;
  fs.mkdirSync(SEG, { recursive: true });
  const ranges = clips.map(c => [c.a, c.b]), manifest = path.join(SEG, 'clips.json');
  const made = fs.existsSync(manifest) ? JSON.parse(fs.readFileSync(manifest, 'utf8')) : [];   // the frames each clip file on disk was made for
  // how each clip file was drawn. One with no note was drawn in software, unless film.json already said "gpu" when
  // there were no notes yet: then it was drawn with the GPU option's first flags.
  const drawnFile = path.join(SEG, 'drawn.json'), noted = fs.existsSync(drawnFile), drawn = noted ? JSON.parse(fs.readFileSync(drawnFile, 'utf8')) : {};
  if (!noted && editor.gpu === true) for (const c of clips) if (fs.existsSync(c.file)) drawn[c.n] = 'gpu-first';
  // --keep-moved: a clip that is as long as its file but now sits elsewhere in the film, because an earlier clip changed
  // length, keeps that file. Only right when the film moved it by whole frames and nothing in it depends on when it plays.
  const keepMoved = argv.includes('--keep-moved');
  const current = c => fs.existsSync(c.file) && made[c.n - 1] && (keepMoved ? made[c.n - 1][1] - made[c.n - 1][0] === c.b - c.a : made[c.n - 1][0] === c.a && made[c.n - 1][1] === c.b);
  const asked = arg('clips') ? new Set(String(arg('clips')).split(',').map(Number)) : null;
  const todo = clips.filter(c => !asked || asked.has(c.n) || !current(c));

  // ---- the cut the video is to have
  let pieces = null;
  if (video && arg('cut-from')) {
    pieces = JSON.parse(fs.readFileSync(path.resolve(arg('cut-from')), 'utf8'));
    if (!soundCut(pieces, clips, total)) throw new Error('That cut does not fit this film.');
  } else if (video && cutFile && fs.existsSync(cutFile)) {
    pieces = fitCut(JSON.parse(fs.readFileSync(cutFile, 'utf8')), clips, total);
    if (!pieces) console.log(`warning: the cut in ${path.basename(cutFile)} no longer fits this film, so the video is the whole film`);
  }

  // ---- motion blur (the user, 2026-11-12: "add motion blur"). site/blur.json sets it for every render: `samples`
  // pictures at most go into a frame and `shutter` is the share of a frame's length they are taken across (see
  // render.mjs --blur). out/blur-frames.json says how many each frame of the film gets, worked out from a film
  // rendered without blur (tools/blur_frames.mjs): most frames move too little to show any and get one. It is used
  // only while the film's clips are where they were when it was made; otherwise every frame gets them all, which
  // is slow but right. --no-blur renders without.
  const blurConf = !argv.includes('--no-blur') && fs.existsSync(path.join(ROOT, 'site', 'blur.json')) ? JSON.parse(fs.readFileSync(path.join(ROOT, 'site', 'blur.json'), 'utf8')) : null;
  const blur = [];
  if (blurConf && blurConf.samples > 1) {
    blur.push('--blur', String(blurConf.samples), '--shutter', String(blurConf.shutter ?? 1));
    const ff = path.join(ROOT, 'out', 'blur-frames.json'), list = fs.existsSync(ff) ? JSON.parse(fs.readFileSync(ff, 'utf8')) : null;
    if (list && JSON.stringify(list.for) === JSON.stringify(ranges)) blur.push('--blur-frames', ff);
    else console.log('motion blur: no list of frames for this film, so every frame is sampled in full');
  }
  // ---- render: each clip in parts, a few at a time
  const tasks = [];
  for (const c of todo) {
    const parts = Math.max(1, Math.min(JOBS, Math.ceil((c.b - c.a) / 48)));
    c.parts = [];
    for (let j = 0; j < parts; j++) {
      const f0 = c.a + Math.round(j * (c.b - c.a) / parts), f1 = c.a + Math.round((j + 1) * (c.b - c.a) / parts);
      const file = path.join(SEG, `clip-${c.n}-part${j}.mp4`);
      c.parts.push(file); partFiles.add(file); tasks.push({ f0, f1, file, done: 0 });
    }
  }
  const toDo = tasks.reduce((n, t) => n + t.f1 - t.f0, 0);
  let last = -1;
  const report = () => { const d = tasks.reduce((n, t) => n + t.done, 0); if (d !== last) { last = d; console.log(`progress ${d} ${toDo}`); } };
  console.log(`rendering ${todo.length ? todo.map(c => `${c.n} ${c.name}`).join(', ') : 'nothing'} (${toDo} frames)`);
  report();
  const queue = tasks.slice();
  await Promise.all(Array.from({ length: Math.min(JOBS, queue.length) }, async () => {
    for (let t; (t = queue.shift());) {
      await render([...query, ...blur, '--video', t.file, '--fps', String(FPS), '--from', String(t.f0 / FPS), '--to', String(t.f1 / FPS), '--tick', '6', '--crf', '0', '--preset', 'ultrafast'], line => {
        const m = /^frame (\d+)\//.exec(line);
        if (m) { t.done = Math.min(t.f1 - t.f0, +m[1]); report(); }
      });
      t.done = t.f1 - t.f0; report();
    }
  }));
  for (const c of todo) {
    await join(c.parts, c.file, ENCODE, false);
    for (const f of c.parts) { fs.rmSync(f); partFiles.delete(f); }
    const n = await frames(c.file);
    if (n !== c.b - c.a) throw new Error(`Clip ${c.n} came out ${n} frames long, not ${c.b - c.a}.`);
  }
  fs.writeFileSync(manifest, JSON.stringify(ranges));
  for (const c of todo) drawn[c.n] = GPU ? 'gpu' : 'software';
  fs.writeFileSync(drawnFile, JSON.stringify(drawn));
  const drawnAs = how => clips.filter(c => (drawn[c.n] || 'software') === how).map(c => c.n), named = a => `clip${a.length > 1 ? 's' : ''} ${a.join(', ')} ${a.length > 1 ? 'were' : 'was'}`;
  const first = drawnAs('gpu-first'), soft = drawnAs('software'), onGpu = drawnAs('gpu');
  if (first.length) console.log(`note: ${named(first)} drawn with the GPU option's first flags, before it was corrected: those are not software's pictures. Render ${first.length > 1 ? 'them' : 'it'} again`);
  if (soft.length && onGpu.length) console.log(`note: ${named(soft)} drawn in software and ${named(onGpu)} drawn on the GPU: the film is part each`);

  // ---- the whole film and the video: each is written beside its place, and both move in only when both are sound.
  // One that would come out the same as the file already there is left alone, so that file stays the same file.
  const moves = [];
  let kept = total;
  try {
    const part = beside_(out, 'part');
    moves.push([part, out]);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    await join(clips.map(c => c.file), part, AS_FILM);
    const n = await frames(part);
    if (n !== total) throw new Error(`The film came out ${n} frames long, not ${total}.`);
    if (video) {
      const made = await deliver(clips, pieces, video);
      moves.push([made.part, video]); kept = made.frames;
    }
  } catch (e) {
    for (const [part] of moves) fs.rmSync(part, { force: true });
    throw e;
  }
  for (const [part, to] of moves) { if (same(part, to)) fs.rmSync(part); else fs.renameSync(part, to); }
  if (shots) {
    const file = path.join(ROOT, 'site', 'shots.json'), was = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
    for (const [k, v] of Object.entries(shots)) was[k] = { ...was[k], ...v };
    fs.writeFileSync(file, JSON.stringify(was, null, 2) + '\n');
  }
  if (filmJson) fs.writeFileSync(filmJson, JSON.stringify({ ...editor, ...(GPU ? { gpu: true } : gpuFlag === false && 'gpu' in editor ? { gpu: false } : {}), video: arg('video', editor.video), clips: info.clips, tweaks: info.tweaks }, null, 2) + '\n');
  if (pieces && cutFile) fs.writeFileSync(cutFile, JSON.stringify({ for: ranges, clips: pieces }) + '\n');
  console.log(`film ${out} ${total} frames`);
  if (video) console.log(`video ${video} ${kept} frames`);
  // The film is silent (the user, 2026-11-12, after three takes of a soundtrack: "remove the soudns atually").
}

for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { for (const k of kids) k.kill(); dropParts(); process.exit(1); });   // stopped from outside: take the renders down too
main().catch(e => {
  for (const k of kids) k.kill();
  dropParts();
  console.error(String(e.message || e));
  process.exit(1);
});
