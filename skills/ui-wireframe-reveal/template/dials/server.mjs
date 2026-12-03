#!/usr/bin/env node
// The dial panel for one clip: every setting of the clip on DialKit's controls (https://www.dialkit.dev), over the
// clip's own live page, and its beats on DialKit's timeline, to move, stretch, play and scrub.
//
//   node dials/server.mjs        then open http://localhost:4748
//
// Run it from anywhere; it finds the project from its own place (the folder new-clip.sh made, which holds dials/,
// film-source/ and design/). The page it serves shows film-source/site as built, so build first, and build again after
// editing the UI. Nothing here renders: the panel changes what the page is asked to draw, and Save writes that down.
//
// Save writes two files: design/how-it-was-made/dials.json, which is the clip's own record and what build.py reads,
// and film-source/site/dials.js, which the page loads. So stills and renders use the saved dials from then on, with no
// build in between. dials.json is plain and can be edited by hand:
//   { "params": { "riseface": 0.9, "ground": "#0b0b0b", "pageat": 4.1 },   page parameters, as in references/tuning.md
//     "shots":  { "cards": { "rotateX": 44, "moveY": 30 } } }              the main shot's camera, as the page names its fields
// The timeline's beats are page parameters in the clip's own seconds (drawlen, glass1at, pageat, cliplen ...).
// Delete it and build to go back to the clip as built.
//
// Needs Node 18+ and nothing else. It listens on this machine only. PORT=<n> picks another port.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(HERE, '..');
const SITE = path.join(PROJECT, 'film-source', 'site');
const HOW = path.join(PROJECT, 'design', 'how-it-was-made');
const FILE = path.join(HOW, 'dials.json');
const PORT = +(process.env.PORT || 4748);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2' };

if (!fs.existsSync(path.join(SITE, 'index.html'))) {
  console.error(`No built page at ${SITE}. Build the clip first: python3 design/how-it-was-made/build.py`);
  process.exit(1);
}

// What may be saved. A page parameter is a name and a number, a colour or a short list of numbers; a shot's field is
// a number. A value goes into the page's address and, for a colour, into a style rule, so nothing that could close
// either is let through.
const NAME = /^[A-Za-z][A-Za-z0-9-]{0,31}$/;
const VALUE = /^[#\w(),.%/ +-]{1,80}$/;
const FIELDS = ['cameraX', 'cameraY', 'moveX', 'moveY', 'posX', 'posY', 'focusX', 'focusY', 'depthBlur', 'rotateX', 'rotateY', 'rotateZ', 'scale', 'perspective'];
function clean(given) {
  const out = { params: {}, shots: {} };
  if (!given || typeof given !== 'object') throw new Error('not an object');
  for (const [k, v] of Object.entries(given.params || {})) {
    if (!NAME.test(k)) throw new Error(`"${k}" is not a setting's name`);
    if (typeof v === 'number' && Number.isFinite(v)) out.params[k] = v;
    else if (typeof v === 'string' && VALUE.test(v)) out.params[k] = v;
    else throw new Error(`"${k}" has a value that cannot be saved`);
  }
  for (const [shot, fields] of Object.entries(given.shots || {})) {
    if (shot !== 'cards') throw new Error(`"${shot}" is not the clip's shot`);
    out.shots.cards = {};
    for (const [k, v] of Object.entries(fields || {})) {
      if (!FIELDS.includes(k) || typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`"${k}" is not a camera field with a number`);
      out.shots.cards[k] = v;
    }
  }
  if (!Object.keys(out.shots).length) delete out.shots;
  if (!Object.keys(out.params).length) delete out.params;
  return out;
}

const saved = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return {}; } };
function save(dials) {
  if (!Object.keys(dials).length) fs.rmSync(FILE, { force: true });
  else fs.writeFileSync(FILE, JSON.stringify(dials, null, 1) + '\n');
  fs.writeFileSync(path.join(SITE, 'dials.js'), `// written by the dial panel from design/how-it-was-made/dials.json\nwindow.DIALS = ${JSON.stringify(dials, null, 1)};\n`);
}

function file(res, base, rel, cache) {
  const at = path.resolve(base, '.' + path.posix.normalize('/' + rel));
  if (at !== base && !at.startsWith(base + path.sep)) return void res.writeHead(403).end();
  fs.readFile(fs.existsSync(at) && fs.statSync(at).isDirectory() ? path.join(at, 'index.html') : at, (err, data) => {
    if (err) return void res.writeHead(404, { 'content-type': 'text/plain' }).end('not found');
    res.writeHead(200, { 'content-type': TYPES[path.extname(at)] || 'application/octet-stream', 'cache-control': cache }).end(data);
  });
}
const json = (res, code, body) => res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body));

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x'), p = decodeURIComponent(url.pathname);
  if (req.method === 'GET' && p === '/api/project') return json(res, 200, { name: path.basename(PROJECT), dials: saved() });
  if (req.method === 'POST' && p === '/api/dials') {
    // only this page saves: a request from another site's page carries that site as its origin
    const origin = req.headers.origin;
    if (origin && new URL(origin).host !== req.headers.host) return json(res, 403, { error: 'not from this page' });
    if (!/^application\/json/.test(req.headers['content-type'] || '')) return json(res, 415, { error: 'send JSON' });
    let body = '';
    req.on('data', chunk => { body += chunk; if (body.length > 65536) req.destroy(); });
    req.on('end', () => {
      try { const dials = clean(JSON.parse(body)); save(dials); json(res, 200, { saved: dials }); }
      catch (e) { json(res, 400, { error: e.message }); }
    });
    return;
  }
  if (req.method !== 'GET') return void res.writeHead(405).end();
  if (p.startsWith('/scene/')) return file(res, SITE, p.slice(7), 'no-store');      // the clip's own page, never from a cache
  return file(res, HERE, p === '/' ? 'index.html' : p.slice(1), 'no-cache');
});
server.on('error', e => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is taken. Another panel may be open; or run with PORT=<another>.` : e.message);
  process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => console.log(`Dials for "${path.basename(PROJECT)}" at http://localhost:${PORT}`));
