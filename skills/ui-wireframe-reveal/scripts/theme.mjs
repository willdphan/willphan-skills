#!/usr/bin/env node
// Derives a film's ground, its drawing's ink, the drawing's reflections and glow, the dust and the shadows from the
// UI in the page, so that none of them is a fixed value: every film takes its own from its UI's theme.
//
// usage: node scripts/theme.mjs <film-source> [--at <seconds>] [--css <out.css>] [--root <selector>]
//
// It asks the film's page (tools/render.mjs --eval, at a moment the finished UI is in: the film's last frame unless
// --at says otherwise) for every colour the UI shows inside <root> (default #s0): backgrounds and the stops of their
// gradients, borders, box shadows, words, SVG fills, strokes and gradient stops, each with a weight for how much of it
// there is. From them, in OKLCH:
//   the UI's base       the background with the most area: its lightness decides light or dark
//   its palette         the colours with some chroma, not words (a UI's brand lives in its surfaces, lines and art),
//                       weighted by area and chroma; their mean hue is the theme's hue
//   the ground          always darker than the UI, in its theme: under a light UI a deep tone of the theme's hue,
//                       under a dark one the base made darker still. A UI with colour gets a gradient (from its
//                       strongest hue to its second, the light end at a corner drawn from the UI's own number); a
//                       grey UI gets a solid. Two soft glows of the palette's hues at opposite corners
//   the ink             light enough to read on the dark ground: a light UI's palette hue made pale (contrast 4.5 or
//                       more); a dark UI's own lightest words, tinted a little toward the theme's hue
//   reflections, glow   the drawing's mirror images and its heavy strokes' glow, at the strength they read as light
//                       over a dark ground
//   the dust            near white tinted by the palette's two or three most distinct hues
//   the shadows         the ground's hue made near black
//   the angle           the camera's view of this UI (its tilt back, turn and roll, and the lens's length) and the
//                       light's direction, which the raised pieces' shadows fall along. The UI's shape sets the
//                       ranges (a tall panel tips back less and rolls less, to stay readable); a number drawn from
//                       the UI's own colours picks within them, so every UI gets its own and the same UI the same
// It prints what it found and derived, and with --css writes the CSS that applies it: custom properties, and the
// rules for the drawing of both the template's blueprint and the floating drawing of the later page. The page's own
// numbers it cannot set (the mirror images' and glow's strengths are page parameters: hudrefl, hudrefl2, hudglowa;
// the dust's colours are set where the dust is built) are printed for the build to put in.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : argv[i + 1]; };
const src = argv[0] && !argv[0].startsWith('--') ? path.resolve(argv[0]) : null;      // absolute: the page is drawn from inside it
if (!src) { console.error('usage: node scripts/theme.mjs <film-source> [--at <seconds>] [--css <out.css>] [--root <selector>]'); process.exit(1); }
const root = arg('root', '#s0');

// ---------------------------------------------------------------- what the page shows
const collect = `(() => {
  const root = document.querySelector(${JSON.stringify(root)}) || document.body, out = [];
  const colors = s => (s && s.match(/rgba?\\([^)]*\\)/g)) || [];
  const add = (c, w, kind) => { if (c && w > 0) out.push([c, Math.round(w), kind]); };
  for (const el of [root, ...root.querySelectorAll('*')]) {
    if (el.closest('#rise')) continue;
    const cs = getComputedStyle(el), r = el.getBoundingClientRect(), area = r.width * r.height;
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0 || area < 1) continue;
    if (el.tagName.toLowerCase() === 'stop') { add(cs.stopColor, 1500, 'stop'); continue; }
    if (!colors(cs.backgroundColor).every(c => /,\\s*0\\)$/.test(c))) add(cs.backgroundColor, area, 'bg');
    if (cs.backgroundImage !== 'none') { const cc = colors(cs.backgroundImage); for (const c of cc) add(c, area / cc.length, 'grad'); }
    const bw = parseFloat(cs.borderTopWidth) || 0;
    if (bw > 0 && cs.borderTopStyle !== 'none') add(cs.borderTopColor, 2 * (r.width + r.height) * bw, 'line');
    if (cs.boxShadow !== 'none') for (const c of colors(cs.boxShadow)) add(c, 2 * (r.width + r.height), /inset/.test(cs.boxShadow) ? 'line' : 'shadow');
    const words = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join('');
    if (words) add(cs.color, words.length * Math.pow(parseFloat(cs.fontSize) || 12, 2) * .45, 'text');
    if (el instanceof SVGElement && !(el instanceof SVGSVGElement)) {
      if (cs.fill && cs.fill !== 'none' && !cs.fill.startsWith('url')) add(cs.fill, area * .5, 'art');
      if (cs.stroke && cs.stroke !== 'none' && !cs.stroke.startsWith('url')) add(cs.stroke, r.width + r.height, 'art');
    }
  }
  const big = [...root.querySelectorAll('*')].filter(e => e.offsetWidth).sort((a, b) => b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight)[0] || root;
  return { found: out, box: [big.offsetWidth, big.offsetHeight] };
})()`;
const tools = path.join(src, 'tools', 'render.mjs');
if (!fs.existsSync(tools)) { console.error(`theme.mjs: no tools/render.mjs in ${src}`); process.exit(1); }
const info = (() => {
  const run = spawnSync(process.execPath, [tools, '--site', path.join(src, 'site'), '--format', 'landscape', '--info'], { cwd: src, encoding: 'utf8' });
  const t = run.stdout || '', i = t.indexOf('{');
  try { return JSON.parse(t.slice(i)); } catch { return null; }
})();
const at = +(arg('at', info ? (info.duration - .02).toFixed(2) : 8));
const run = spawnSync(process.execPath, [tools, '--site', path.join(src, 'site'), '--format', 'landscape', '--eval', collect, '--at', String(at)], { cwd: src, encoding: 'utf8', maxBuffer: 64 << 20 });
const line = (run.stdout || '').split('\n').reverse().find(l => l.trim().startsWith('{'));
if (!line) { console.error('theme.mjs: the page gave no colours\n' + (run.stdout || '') + (run.stderr || '')); process.exit(1); }
const { found, box } = JSON.parse(line);

// ---------------------------------------------------------------- colour sums (OKLab, Ottosson)
const lin = v => (v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4));
const unlin = v => (v <= .0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - .055);
function parse(c) { const m = c.match(/rgba?\(([^)]*)\)/); if (!m) return null; const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; }
function toLch({ r, g, b }) {
  const R = lin(r / 255), G = lin(g / 255), B = lin(b / 255);
  const l = Math.cbrt(.4122214708 * R + .5363325363 * G + .0514459929 * B), m = Math.cbrt(.2119034982 * R + .6806995451 * G + .1073969566 * B), s = Math.cbrt(.0883024619 * R + .2817188376 * G + .6299787005 * B);
  const L = .2104542553 * l + .793617785 * m - .0040720468 * s, A = 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, Bb = .0259040371 * l + .7827717662 * m - .808675766 * s;
  return { L, C: Math.hypot(A, Bb), h: (Math.atan2(Bb, A) * 180 / Math.PI + 360) % 360 };
}
function fromLch({ L, C, h }) {      // into sRGB; chroma comes down until the colour is one sRGB can show
  for (let c = C; c >= 0; c -= .002) {
    const A = c * Math.cos(h * Math.PI / 180), Bb = c * Math.sin(h * Math.PI / 180);
    const l = Math.pow(L + .3963377774 * A + .2158037573 * Bb, 3), m = Math.pow(L - .1055613458 * A - .0638541728 * Bb, 3), s = Math.pow(L - .0894841775 * A - 1.291485548 * Bb, 3);
    const rgb = [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s];
    if (rgb.every(v => v >= -.0005 && v <= 1.0005)) return rgb.map(v => Math.round(255 * unlin(Math.min(1, Math.max(0, v)))));
  }
  return [0, 0, 0];
}
const lum = ([r, g, b]) => .2126 * lin(r / 255) + .7152 * lin(g / 255) + .0722 * lin(b / 255);
const contrast = (p, q) => { const a = lum(p), b = lum(q); return (Math.max(a, b) + .05) / (Math.min(a, b) + .05); };
const hueMean = list => { let x = 0, y = 0, w = 0; for (const [h, wt] of list) { x += wt * Math.cos(h * Math.PI / 180); y += wt * Math.sin(h * Math.PI / 180); w += wt; } return w ? { h: (Math.atan2(y, x) * 180 / Math.PI + 360) % 360, spread: 1 - Math.hypot(x, y) / w } : null; };
const hueDist = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
const css = rgb => rgb.join(' ');

// ---------------------------------------------------------------- the UI's theme
const items = found.map(([c, w, kind]) => { const p = parse(c); return p && p.a > .05 ? { ...p, ...toLch(p), w: w * Math.min(1, p.a), kind } : null; }).filter(Boolean);
const bgs = items.filter(i => i.kind === 'bg' && i.a > .9).sort((a, b) => b.w - a.w);
if (!bgs.length) { console.error('theme.mjs: no opaque background in the UI'); process.exit(1); }
const base = bgs[0], light = base.L > .6;
const palette = items.filter(i => i.kind !== 'text' && i.kind !== 'shadow' && i.C >= .035 && i.L > .12 && i.L < .985);
const mean = hueMean(palette.map(i => [i.h, i.w * i.C]));
const hue = mean ? mean.h : base.h, chromaRef = palette.length ? palette.map(i => i.C).sort((a, b) => a - b)[Math.floor(palette.length / 2)] : 0;
// the palette's distinct hues, strongest first
const bins = [];
for (const i of palette.slice().sort((a, b) => b.w * b.C - a.w * a.C)) {
  const near = bins.find(b => hueDist(b.h, i.h) < 35);
  if (near) near.w += i.w * i.C; else bins.push({ h: i.h, C: i.C, w: i.w * i.C });
}
bins.sort((a, b) => b.w - a.w);
const words = items.filter(i => i.kind === 'text').sort((a, b) => b.w - a.w);
const lightestWords = words.filter(i => i.L > .7).sort((a, b) => b.w - a.w)[0];

// ---------------------------------------------------------------- derived
// the ground is darker than the UI, always (the user: "alwasy try and make it a darker gradient or solid color bg that
// matches ui theme"); with colour in the UI it is a gradient between its hues, a grey UI gets a solid
const colourful = bins.length > 0 && chromaRef >= .05;
const gL = light ? .27 : base.L * .55, gC = light ? Math.min(.085, chromaRef * .45) : Math.min(.012, chromaRef * .1);
const ground = fromLch({ L: gL, C: gC, h: hue });
const groundStops = colourful ? [fromLch({ L: gL + (light ? .075 : .03), C: gC * 1.15, h: bins[0].h }), fromLch({ L: gL - (light ? .08 : .025), C: gC * .9, h: (bins[1] || bins[0]).h })] : [ground, ground];
let ink;
if (light) {
  const C = Math.min(.11, Math.max(.05, chromaRef * .8));
  let L = .8;
  while (L < .97 && (contrast(fromLch({ L, C, h: hue }), groundStops[0]) < 4.5 || contrast(fromLch({ L, C, h: hue }), ground) < 4.5)) L += .01;
  ink = fromLch({ L, C, h: hue });
} else {
  const w = lightestWords || { L: .95, C: 0, h: hue };
  ink = fromLch({ L: Math.max(.9, w.L), C: Math.min(.04, chromaRef * .3), h: chromaRef ? hue : w.h });
}
const refl = [.42, .47], glow = .6;      // (the template's own over its dark ground)
const dustHues = (bins.length ? bins : [{ h: hue, C: chromaRef }]).slice(0, 3);
const dust = dustHues.map(b => fromLch({ L: .93, C: Math.min(.05, b.C * .4), h: b.h }));
const shadow = fromLch({ L: .08, C: Math.min(.03, gC * .5), h: hue });
const shadowA = [.75, .9];
const glows = (bins.length ? bins : [{ h: hue, C: chromaRef }]).slice(0, 2).map(b => fromLch({ L: light ? .55 : .45, C: Math.min(light ? .13 : .08, b.C), h: b.h }));
const glowA = colourful ? [.22, .16] : [.06, .05];

// the angle: ranges from the UI's shape, a pick within them from a number drawn from its colours
let seed = 2166136261;
for (const ch of JSON.stringify([box, found.map(f => f[0] + f[2]).sort()])) { seed ^= ch.charCodeAt(0); seed = Math.imul(seed, 16777619) >>> 0; }
const rand = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
for (let i = 0; i < 8; i++) rand();      // (the first draws of a fresh seed lean one way)
const tall = box[1] / box[0] > 1.2, side = rand() < .5 ? -1 : 1;
const view = { rx: +((tall ? 28 : 33) + (tall ? 8 : 11) * rand()).toFixed(1), ry: +(side * (9 + (tall ? 13 : 15) * rand())).toFixed(1),
  rz: +(-side * (3 + (tall ? 8 : 13) * rand())).toFixed(1), persp: Math.round(1000 + 450 * rand()) };
const fall = (25 + 130 * rand()) * Math.PI / 180;      // the shadows fall this way in the page's plane: from down-right through down to down-left
const shadowDir = [+Math.cos(fall).toFixed(3), +Math.sin(fall).toFixed(3)];
const groundAngle = Math.round(360 * rand());      // the way the ground's gradient runs, light end first

const report = {
  at, ui: { base: fromLch(base), mode: light ? 'light' : 'dark', hue: +hue.toFixed(1), spread: mean ? +mean.spread.toFixed(2) : null, chroma: +chromaRef.toFixed(3), hues: bins.slice(0, 4).map(b => +b.h.toFixed(0)) },
  ground, groundKind: colourful ? 'gradient' : 'solid', groundStops, groundAngle, ink, contrast: +Math.min(contrast(ink, groundStops[0]), contrast(ink, ground)).toFixed(2), reflections: refl, glow, dust, shadow, shadowAlpha: shadowA, groundGlows: glows,
  box, view, shadowDir,
};
console.log(JSON.stringify(report, null, 1));

if (arg('css')) {
  const a = (v, o) => `rgb(var(--ink) / ${o})`;
  const out = `
/* ====================================================================================================================
   The film's theme, derived from the UI by scripts/theme.mjs (at ${at} s): ${light ? 'a light' : 'a dark'} UI, base ${css(fromLch(base))}, its hue ${hue.toFixed(0)}; a ${colourful ? 'gradient' : 'solid'} ground darker than it.
   Nothing here is chosen by hand: run the script again when the UI changes. The page parameters it cannot set:
   hudrefl ${refl[0]}, hudrefl2 ${refl[1]}, hudglowa ${glow}; the dust's colours ${dust.map(css).join(', ')}.
   ==================================================================================================================== */
:root{--ground:rgb(${css(ground)});--ink:${css(ink)};--paint:rgb(var(--ink));--shadow:${css(shadow)}}
html,body{background:var(--ground)}
#stage{background:radial-gradient(70% 60% at 4% 100%,rgb(${css(glows[0])} / ${glowA[0]}) 0,rgb(${css(glows[0])} / 0) 70%),
  radial-gradient(60% 55% at 98% 0,rgb(${css(glows[1] || glows[0])} / ${glowA[1]}) 0,rgb(${css(glows[1] || glows[0])} / 0) 70%),
  ${colourful ? `linear-gradient(${groundAngle}deg,rgb(${css(groundStops[0])}) 0,rgb(${css(ground)}) 50%,rgb(${css(groundStops[1])}) 100%)` : 'var(--ground)'}}
.bgart .navy{background:none}
.leak{display:none}
/* the drawing: the floating drawing's classes (a later page) and the template's blueprint, every one in the ink at the
   strength the white had (class rules only where a mirror image's <use> copies must be reached) */
.ln{stroke:var(--paint)}
.tr{stroke:var(--paint)}
#dots circle,.hud #dots circle{stroke:var(--paint);fill:none}
#wire .bar{fill:${a('', .26)}}
.hbar{fill:var(--paint);fill-opacity:.72}
.h-hl{stroke:var(--paint);stroke-opacity:.92}
.h-thin{stroke:var(--paint);stroke-opacity:.6}
.h-hv{stroke:var(--paint);stroke-opacity:1}
.h-sq{fill:var(--paint)}
.h-sqo{stroke:var(--paint);stroke-opacity:.9}
.h-cap{stroke:var(--paint);stroke-opacity:.9}
.h-cell{stroke:var(--paint);stroke-opacity:.45}
.h-lab{fill:var(--paint);fill-opacity:.95}
.h-sub{fill:var(--paint);fill-opacity:.68}
.h-mi{fill:var(--paint);fill-opacity:.8}
#fdots .dt{stroke:var(--paint);stroke-opacity:.68}
#fdots .dT{stroke:var(--paint);stroke-opacity:.5}
#bp .g1{stroke:${a('', .055)}}#bp .g2{stroke:${a('', .11)}}#bp .hl{stroke:${a('', .38)}}#bp .sheet{stroke:${a('', .28)}}#bp .sheet.in{stroke:${a('', .18)}}
#bp .tick{stroke:${a('', .46)}}#bp .guide{stroke:${a('', .3)}}#bp .cell{stroke:${a('', .24)}}#bp .cm{stroke:${a('', .5)}}#bp .ext{stroke:${a('', .32)}}
#bp .dl{stroke:${a('', .78)}}#bp .ld{stroke:${a('', .5)}}#bp .box{stroke:${a('', .42)}}#bp .dot{fill:${a('', .85)}}
#bp text{fill:${a('', .84)}}#bp .num{fill:${a('', .6)}}#bp .sub{fill:${a('', .58)}}#bp .mi text{fill:${a('', .72)}}
/* the arriving glass's shadows */
#rise .rs-sh{background:rgb(var(--shadow) / ${shadowA[0]})}
#rise .rs-sh2{background:rgb(var(--shadow) / ${shadowA[1]})}
`;
  fs.writeFileSync(arg('css'), out);
  console.error('wrote', arg('css'));
}
