// Renders the scene frame by frame in headless Chromium and encodes it with ffmpeg.
//   node render.mjs --site <dir> --format portrait --info
//   node render.mjs --site <dir> --format portrait --stills 1.5,3.2,marks --out <dir> [--flat]
//   node render.mjs --site <dir> --format portrait --video out.mp4 [--fps 60] [--scale 2] [--from 0] [--to 10] [--gpu]
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true); };

// A render that stops for a cause another try cures is drawn again from its start, three times at most: a canvas of
// the page that lost its drawing, Chrome's GPU process replaced, Chrome gone or silent, all of them what a busy
// machine does to a render now and then (see the guards below). Every picture is a function of its moment and of the
// moments drawn before it in the run, so a run drawn again from its start is what an undisturbed run draws. It is done
// by running twice over: this process only watches, and a second one with the same arguments (and --try <n>) draws.
// The watcher passes the drawing run's output on as it comes, less the lines an earlier try had already printed, and
// ends with its exit code; whoever stops the watcher stops the drawing run with it.
const AGAIN = /lost its drawing|GPU process was replaced|Chrome stopped|did not answer|page crashed|pipe to Chrome broke/, AGAIN_CODE = 75;
if (!arg('try', 0)) {
  let run = null, stopped = false, code = 1;
  for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(sig, () => { stopped = true; if (run) run.kill(sig); });
  const said = [];   // the lines passed on so far, progress lines apart (those carry a time, and are passed on every time)
  for (let k = 1; k <= 3 && !stopped; k++) {
    run = spawn(process.execPath, [fileURLToPath(import.meta.url), ...argv, '--try', String(k)], { stdio: ['ignore', 'pipe', 'inherit'] });
    let buf = '', at = 0;
    const pass = line => {
      if (/^(frame \d+\/|encoded \d+ frames)/.test(line)) return void process.stdout.write(line + '\n');
      if (at < said.length && said[at] === line) return void at++;
      at = said.push(line); process.stdout.write(line + '\n');
    };
    run.stdout.setEncoding('utf8');
    run.stdout.on('data', d => { buf += d; for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) pass(buf.slice(0, i)); });
    code = await new Promise(r => { run.on('error', () => r(1)); run.on('close', (c, sig) => r(sig ? 1 : c)); });
    if (buf) pass(buf);
    if (code !== AGAIN_CODE || k === 3 || stopped) break;
    console.error(`drawing it again (try ${k + 1} of 3)`);
  }
  await new Promise(r => process.stdout.write('', r));
  process.exit(code === AGAIN_CODE ? 1 : code);
}

const site = path.resolve(arg('site'));
const format = arg('format', 'portrait');
const flat = arg('flat', false);
const fps = +arg('fps', 60);
const dsf = +arg('scale', 1);   // 2 renders at double resolution
// --gpu: Chrome composites, blurs and blends on the GPU (Metal), while shapes are still rasterized as in software and
// the 2D canvas is software's (references/render.md, "The GPU option"). The option's first flags (--use-angle=metal
// --enable-gpu-rasterization --ignore-gpu-blocklist) did NOT draw software's pictures: with GPU rasterization dotted
// lines (zero-length dashes with round caps) came out a third fainter and uneven and 1 px diagonals a third heavier,
// and with the accelerated canvas whatever a canvas held came out lighter. One difference no flag removes: software
// Chrome draws no blur at all under 0.8 px, and a little less than written above it, where the GPU draws a blur as
// written. A film's look is set in software, so the page is told when it is drawn on the GPU (&gpu=1) and gives its
// lens and its last fade the blurs that come out as software's do (scene.js, ON_GPU). Only macOS is set up for it.
// Pictures drawn twice on the GPU can differ by a level in a few pixels, so compare like with like: software stills
// with software stills. `--gpu 0` (or false, off, no) is software.
const gpuArg = arg('gpu', false);
const gpuAsked = gpuArg && !['0', 'false', 'off', 'no'].includes(String(gpuArg));
const gpu = !!gpuAsked && process.platform === 'darwin';
if (gpuAsked && !gpu) console.error('--gpu is only set up for macOS (Metal): drawing in software');
// Chromium's headless shell: --chrome, else $CHROME_HEADLESS_SHELL, else Playwright's cache: the build this film was
// first made with if it is there, then the newest. Keep to one build for a whole film: builds differ by a few pixels.
const findChrome = () => {
  if (process.env.CHROME_HEADLESS_SHELL) return process.env.CHROME_HEADLESS_SHELL;
  const num = d => +d.split('-').pop() || 0;
  for (const base of [path.join(os.homedir(), 'Library/Caches/ms-playwright'), path.join(os.homedir(), '.cache/ms-playwright')]) {
    if (!fs.existsSync(base)) continue;
    const dirs = fs.readdirSync(base).filter(d => d.startsWith('chromium_headless_shell-')).sort((a, b) => (num(b) === 1228) - (num(a) === 1228) || num(b) - num(a));
    for (const d of dirs) for (const sub of fs.readdirSync(path.join(base, d))) { const p = path.join(base, d, sub, 'chrome-headless-shell'); if (fs.existsSync(p)) return p; }
  }
  return null;
};
const CHROME = arg('chrome', null) || findChrome();
if (!CHROME) { console.error("No Chromium headless shell found. Run 'npx playwright install chromium', or name one with --chrome or $CHROME_HEADLESS_SHELL."); process.exit(1); }

const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  let p = path.normalize(path.join(site, decodeURIComponent(u.pathname)));
  if (!p.startsWith(site)) { res.writeHead(403); return res.end(); }
  if (p.endsWith(path.sep)) p += 'index.html';
  fs.readFile(p, (e, buf) => {
    if (e) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': mime[path.extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(buf);
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const extra = arg('query', '');   // extra page parameters, e.g. --query "bgk=3&bgy=-40"; --tag names the stills
const tag = arg('tag', '');
const url = `http://127.0.0.1:${server.address().port}/index.html?format=${format}${flat ? '&flat=1' : ''}${gpu ? '&gpu=1' : ''}${extra ? '&' + extra : ''}`;

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'film-render-'));
const chrome = spawn(CHROME, [
  '--headless', '--remote-debugging-pipe', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars',
  '--force-device-scale-factor=1', '--force-color-profile=srgb', '--disable-lcd-text', '--font-render-hinting=none',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', `--user-data-dir=${profile}`,
  ...(gpu ? ['--use-angle=metal', '--ignore-gpu-blocklist', '--disable-gpu-rasterization', '--disable-accelerated-2d-canvas'] : []), 'about:blank',
], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], detached: true });   // detached: a process group of its own, see done()

let nextId = 0; const pending = new Map(); let chunks = [];
chrome.stdio[4].on('data', d => {
  let start = 0;
  for (let i = 0; i < d.length; i++) {
    if (d[i] !== 0) continue;
    chunks.push(d.subarray(start, i)); start = i + 1;
    const msg = JSON.parse(Buffer.concat(chunks).toString('utf8')); chunks = [];
    const p = msg.id && pending.get(msg.id);
    if (p) { pending.delete(msg.id); msg.error ? p.rej(new Error(JSON.stringify(msg.error))) : p.res(msg.result); }
    else if (msg.method === 'Inspector.targetCrashed' || msg.method === 'Target.targetCrashed') fail('The page crashed (its Chrome process stopped) before the render was done');
  }
  if (start < d.length) chunks.push(d.subarray(start));
});
// A render stops with an error where it used to wait for ever or carry on with damaged pictures: when Chrome has
// gone, when the page has crashed, when a pipe to Chrome breaks, and when a call is not answered within a minute (no
// frame takes that long; --call-timeout <ms> changes it).
const CALL_MS = +arg('call-timeout', 60000);
let gone = null;   // why Chrome can no longer answer, once it cannot
const fail = why => { if (gone) return; gone = why; for (const p of pending.values()) p.rej(new Error(why)); pending.clear(); };
chrome.on('exit', (code, sig) => fail(`Chrome stopped (${sig || 'exit ' + code}) before the render was done`));
chrome.on('error', e => fail('Chrome could not be started: ' + e.message));
for (const i of [3, 4]) chrome.stdio[i].on('error', e => fail('The pipe to Chrome broke: ' + e.message));
const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
  if (gone) return rej(new Error(gone));
  const id = ++nextId, timer = setTimeout(() => { pending.delete(id); rej(new Error(`Chrome did not answer ${method} within ${CALL_MS / 1000} s`)); }, CALL_MS);
  pending.set(id, { res: v => { clearTimeout(timer); res(v); }, rej: e => { clearTimeout(timer); rej(e); } });
  chrome.stdio[3].write(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }) + '\0');
});

// The way out, whatever happened: a video that failed leaves no file (a part with damaged or missing frames must not
// look finished), Chrome goes (it has a process group of its own, so one that will not go when asked is stopped
// whole, with its helpers; one that has already gone is not waited for, and its helpers go by themselves), and its
// profile folder is removed. The group is signalled only while Chrome itself is still there: afterwards its number
// could be another group's.
let ff = null, videoFile = null, ending = false;   // the encoder and its file, while a --video is being written
const done = async code => {
  if (ending) return new Promise(() => {});   // already on its way out (a signal during the last steps)
  ending = true;
  server.close();
  if (code && ff) {
    if (ff.exitCode === null && ff.signalCode === null) {
      const closed = new Promise(r => ff.once('close', r));
      try { ff.stdin.destroy(); ff.kill('SIGKILL'); } catch {}
      await Promise.race([closed, new Promise(r => setTimeout(r, 3000))]);
    }
    try { fs.rmSync(videoFile, { force: true }); } catch {}
  }
  if (chrome.pid && chrome.exitCode === null && chrome.signalCode === null) {
    const left = new Promise(r => chrome.once('exit', () => r(true)));
    try { chrome.kill(); } catch {}
    if (!(await Promise.race([left, new Promise(r => setTimeout(() => r(false), 3000))]))) {
      try { process.kill(-chrome.pid, 'SIGKILL'); } catch { try { chrome.kill('SIGKILL'); } catch {} }
      await Promise.race([left, new Promise(r => setTimeout(r, 2000))]);
    }
  }
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  process.exit(code);
};

// Stopped from outside (render_film.mjs stopping its other parts, Ctrl-C): the same way out.
for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(sig, () => { console.error(`stopped (${sig})`); done(1); });

try {
  // Chrome's GPU process does the compositing in software too, and a page that loads before it is up can lose what
  // it drew on its canvases at load: seconds later Chrome gives each a fresh, empty surface (the closing logo
  // without its mark, in software, with many renders starting at once). This call is answered only once the
  // process is up, so the page is not loaded before that; the guards further on catch what still gets through.
  const system = await send('SystemInfo.getInfo');
  // If the GPU process dies during a render, Chrome starts another and carries on, but the pictures in flight come
  // out blank or half drawn and every canvas filled once at load is empty from then on. So the process is noted
  // here, before the page is loaded (a death while the page loads empties a canvas just the same), and looked at
  // again after every picture (a fraction of a millisecond): the render stops at once, and no picture drawn after
  // the death is written.
  const gpuProcess = async () => (await send('SystemInfo.getProcessInfo')).processInfo.filter(p => p.type === 'GPU').map(p => p.id).join(',');
  let gpuAtStart = '';
  for (let i = 0; i < 100 && !gpuAtStart; i++) {
    try { gpuAtStart = await gpuProcess(); } catch (e) { if (gone) throw e; }   // not ready to say yet: ask again
    if (!gpuAtStart) await new Promise(r => setTimeout(r, 50));
  }
  const gpuSame = async () => {
    const now = await gpuProcess();
    if (now !== gpuAtStart) throw new Error(`Chrome's GPU process was replaced during the render (${gpuAtStart || 'none'} at the start, ${now || 'none'} now): pictures drawn since may be blank or lack what canvases held`);
  };
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const S = (m, p) => send(m, p, sessionId);
  const ev = async (expression, awaitPromise = false) => {
    const r = await S('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails));
    return r.result.value;
  };
  await S('Page.enable'); await S('Runtime.enable');
  // A 2D canvas can lose its drawing with the GPU process still the same one: seen on a machine short of memory with
  // many renders at once, in software as on the GPU. Chrome then gives the canvas a fresh, empty surface (or paints it
  // white with a broken-picture mark) and says so only to the page. So every canvas the page draws on is listened to
  // from before the page's own code runs, and the render stops if one was lost: the pictures would show it blank.
  await S('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
    const get = HTMLCanvasElement.prototype.getContext, seen = new WeakSet(), made = [], lost = [];
    const name = el => (el.id ? '#' + el.id : 'a canvas') + ' ' + el.width + 'x' + el.height;
    HTMLCanvasElement.prototype.getContext = function (...a) {
      const c = get.apply(this, a);
      if (c && !seen.has(this)) { seen.add(this); this.addEventListener('contextlost', () => { lost.push(name(this)); }); if (c.isContextLost) made.push(new WeakRef(c)); }
      return c;
    };
    window.__canvasesLost = () => [...new Set([...lost, ...made.map(r => r.deref()).filter(c => c && c.isContextLost()).map(c => name(c.canvas))])].join(', ');
  })();` });
  const canvasesWhole = async () => {
    const lost = await ev('window.__canvasesLost ? window.__canvasesLost() : ""');
    if (lost) throw new Error(`A canvas of the page lost its drawing (${lost}): Chrome was short of memory, or its GPU process struggling, and pictures would show the canvas blank`);
  };
  await S('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1440, deviceScaleFactor: 1, mobile: false });
  await S('Page.navigate', { url });
  for (let i = 0; i < 200; i++) { if (await ev('typeof window.ready') === 'object') break; await new Promise(r => setTimeout(r, 50)); }
  await ev('window.ready', true);
  const info = await ev('window.INFO');
  if (gpuAtStart) await gpuSame(); else gpuAtStart = await gpuProcess();   // none seen yet (a slow start): the one there now is the one to keep
  await canvasesWhole();
  // Asked for the GPU: Chrome must be compositing on it (on another machine, or with a driver that would not start,
  // it falls back to software, or to a software GPU, without a word: several times slower, and neither's pictures),
  // shapes and canvases must still be software's (a Chrome that no longer honoured those flags would draw the first
  // flags' pictures), and the page must know (INFO.gpu: a site from before this option ignores gpu=1 and would get
  // the GPU's blurs as written, its lens and its last fade too soft). Stop instead of drawing any of those.
  if (gpu) {
    const g = system.gpu || {}, st = g.featureStatus || {}, how = (g.auxAttributes || {}).glRenderer || ((g.devices || [])[0] || {}).deviceString || '';
    if (st.gpu_compositing !== 'enabled' || /swiftshader|llvmpipe|softpipe/i.test(how)) throw new Error(`--gpu: Chrome is not drawing on the GPU (compositing ${st.gpu_compositing}${how ? ', ' + how : ''}): leave --gpu off on this machine`);
    if (!/^disabled/.test(st.rasterization) || !/^disabled/.test(st['2d_canvas'])) throw new Error(`--gpu: Chrome is rasterizing on the GPU (rasterization ${st.rasterization}, 2D canvas ${st['2d_canvas']}): dotted lines and canvases would not come out as software draws them`);
    if (!info.gpu) throw new Error('--gpu: the page does not know it is drawn on the GPU (no INFO.gpu: its scene.js is from before the corrected GPU option, see references/render.md section 1): its lens and its last fade would come out too soft. Bring the page up to date, or draw it in software');
  } else if (info.gpu) console.error('note: the page was told it is drawn on the GPU (gpu in its address) but Chrome draws in software');
  await S('Emulation.setDeviceMetricsOverride', { width: info.W, height: info.H, deviceScaleFactor: dsf, mobile: false });
  const shot = async t => {
    await ev(`window.seekAsync(${t})`, true);
    const { data } = await S('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true, clip: { x: 0, y: 0, width: info.W, height: info.H, scale: 1 } });
    await gpuSame(); await canvasesWhole();
    return Buffer.from(data, 'base64');
  };

  if (arg('info')) { console.log(JSON.stringify(info, null, 1)); }
  // --eval "<expression>" [--at seconds] prints what an expression gives in the page at a moment of the film
  const expr = arg('eval');
  if (expr) { await ev(`window.seekAsync(${+arg('at', 0)})`, true); console.log(JSON.stringify(await ev(String(expr), true))); }

  const stills = arg('stills');
  if (stills) {
    const out = path.resolve(arg('out', '.')); fs.mkdirSync(out, { recursive: true });
    const list = [];
    for (const tok of String(stills).split(',')) {
      if (tok === 'marks') for (const [k, v] of Object.entries(info.marks)) list.push([k, v]);
      else if (tok in info.marks) list.push([tok, info.marks[tok]]);
      else list.push([`t${(+tok).toFixed(2)}`, +tok]);
    }
    for (const [name, t] of list) {
      const f = path.join(out, `${format}${flat ? '-flat' : ''}${tag ? '-' + tag : ''}-${name}.png`);
      fs.writeFileSync(f, await shot(t)); console.log(`${name}\t${t}\t${f}`);
    }
  }

  const video = arg('video');
  if (video) {
    const from = +arg('from', 0), to = Math.min(+arg('to', info.duration), info.duration), tick = +arg('tick', 120);   // --tick: frames between progress lines
    const f0 = Math.round(from * fps), f1 = Math.round(to * fps);
    // Motion blur (--blur K [--shutter S] [--blur-frames file]): a frame is the average of up to K pictures of the
    // scene taken across the time its shutter is open, S of a frame's length, centred on the frame's own time (S 1 is
    // a 360 degree shutter, .5 the usual 180). The pictures never cross a cut: their times stay inside the frame's
    // clip. The file lists how many pictures each frame of the film gets ({ k: [...] }, 1 for a frame in which
    // nothing moves fast enough to show); without it every frame gets K. ffmpeg does the averaging (tmix), so each
    // frame always sends K pictures down the pipe, a frame with fewer sending each of its own several times.
    const K = Math.max(1, Math.round(+arg('blur', 1))), shutter = +arg('shutter', 1);
    const perFrame = K > 1 && arg('blur-frames') && arg('blur-frames') !== true ? JSON.parse(fs.readFileSync(String(arg('blur-frames')), 'utf8')).k : null;
    const samplesOf = f => { const k = K > 1 ? (perFrame ? Math.min(K, perFrame[f] || 1) : K) : 1; return K % k ? K : k; };
    const within = t => { const c = (info.clips || []).find(c => t >= c.start && t < c.end); return c ? [c.start + .0006, c.end - .0006] : [0, info.duration]; };
    videoFile = path.resolve(video);
    ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps * K), '-c:v', 'png', '-i', '-',
      '-vf', (K > 1 ? `format=gbrp,tmix=frames=${K},select='not(mod(n+1\\,${K}))',setpts=N/(${fps}*TB),` : '') + 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', String(arg('preset', 'slow')), '-crf', String(arg('crf', 15)),
      '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv',
      '-movflags', '+faststart', '-r', String(fps), videoFile], { stdio: ['pipe', 'inherit', 'inherit'] });
    // ffmpeg gone before its time: stop with a line, not with an unhandled error or a wait for a drain that never comes
    let ffErr = null, ffFail; const ffFailed = new Promise((_, rej) => { ffFail = rej; }); ffFailed.catch(() => {});
    const ffGone = why => { if (!ffErr) { ffErr = new Error(why); ffFail(ffErr); } };
    ff.on('error', e => ffGone('ffmpeg could not be started: ' + e.message));
    ff.stdin.on('error', e => ffGone('The pipe to ffmpeg broke: ' + e.message));
    ff.on('close', (code, sig) => { if (!ff.done) ffGone(`ffmpeg stopped (${sig || 'exit ' + code}) before the render was done`); });
    const t0 = Date.now();
    for (let f = f0; f < f1; f++) {
      const t = f / fps, k = samplesOf(f), [lo, hi] = within(t);
      for (let i = 0; i < k; i++) {
        const png = await shot(k > 1 ? Math.min(hi, Math.max(lo, t + shutter / fps * ((i + .5) / k - .5))) : t);
        for (let j = 0; j < K / k; j++) { if (ffErr) throw ffErr; if (!ff.stdin.write(png)) await Promise.race([new Promise(r => ff.stdin.once('drain', r)), ffFailed]); }
      }
      if ((f - f0) % tick === 0) console.log(`frame ${f - f0}/${f1 - f0}  ${((Date.now() - t0) / 1000).toFixed(0)}s`);
    }
    if (ffErr) throw ffErr;
    ff.done = true; ff.stdin.end();
    const code = await new Promise(r => (ff.exitCode !== null || ff.signalCode !== null ? r(ff.exitCode ?? 1) : ff.on('close', c => r(c ?? 1))));   // stopped by a signal: not a finished file
    console.log(`encoded ${f1 - f0} frames in ${((Date.now() - t0) / 1000).toFixed(0)}s, ffmpeg exit ${code}`);
    if (code) await done(code);
  }
  await gpuSame(); await canvasesWhole();
  await done(0);
} catch (e) { const why = String(e.message || e); if (!ending) console.error(why); await done(AGAIN.test(why) ? AGAIN_CODE : 1); }
