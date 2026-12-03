(() => {
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const Q = new URLSearchParams(location.search);
// The dials: the settings a clip was last saved with (dials.js, beside this page, written from the project's
// dials.json). `params` are page parameters like any in the address, which still wins, so a setting can be tried on a
// still without saving it; `shots` re-frames a shot once the page is built (see setShots). ?nodials ignores them.
const DIALS = Q.has('nodials') ? {} : window.DIALS || {};
for (const [k, v] of Object.entries(DIALS.params || {})) if (!Q.has(k)) Q.set(k, v);
const FORMAT = Q.get('format') || 'portrait';
const FLAT = Q.has('flat');   // page only, no camera: used to compare screens against the Figma frames

// Frame size, browser viewport size (world units) and the opening / closing camera for each cut.
const CFGS = {
  portrait:  { W: 1080, H: 1440, VW: 1160, VH: 1280, cam0: { s: 1.93, x: 140, y: 204 }, s1: 0.86 },
  landscape: { W: 1920, H: 1080, VW: 1440, VH: 900,  cam0: { s: 2.25, x: 230, y: 150 }, s1: 0.86 },
};
const C = CFGS[FORMAT] || CFGS.portrait;
const VW = C.VW, VH = C.VH, TAB = 46, BAR = 66, CH = TAB + BAR, HT = CH + VH, RAD = 15, XR = VW - 18;
const W = FLAT ? VW : C.W, H = FLAT ? VH : C.H;
const LINE = 1.5;             // wireframe stroke in screen px, constant at every zoom level
const rs = document.documentElement.style;
rs.setProperty('--W', W + 'px'); rs.setProperty('--H', H + 'px');
rs.setProperty('--VW', VW + 'px'); rs.setProperty('--VH', VH + 'px'); rs.setProperty('--HT', HT + 'px');
// The backdrop is authored in a 510x296 frame. Every cut shows the same slice of it (x0..x1, full height)
// stretched to the frame, so the glow runs edge to edge whatever the aspect ratio.
const BG = { x0: -30, x1: 192, a: 1 };
// The dials' colours. ?ground sets the ground over whatever the page or its theme gave it: one colour, or with
// ?ground2 a gradient from the first to the second at ?groundangle degrees. The soft glows a theme lays in the
// corners stay. ?ink sets the drawing's colour where a theme draws it in one (--ink, a light UI's). GROUND_WAS and
// INK_WAS are what the page had before, for a panel to start from.
const rgbOf = v => { const c = document.createElement('canvas').getContext('2d'); c.fillStyle = '#000'; c.fillStyle = v; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3); };
const INK_WAS = getComputedStyle(document.documentElement).getPropertyValue('--ink').trim();
if (Q.get('ink') && INK_WAS) rs.setProperty('--ink', rgbOf(Q.get('ink')).join(' '));
const GROUND_WAS = (() => {
  const cs = getComputedStyle($('#stage')), layers = [];
  for (let s = cs.backgroundImage, depth = 0, from = 0, i = 0; i <= s.length; i++) {      // its layers: split at the commas outside brackets
    if (s[i] === '(') depth++; else if (s[i] === ')') depth--;
    else if ((s[i] === ',' && !depth) || i === s.length) { layers.push(s.slice(from, i).trim()); from = i + 1; }
  }
  const last = layers[layers.length - 1] || '', grad = /^linear-gradient\(/.test(last), stops = grad ? last.match(/rgba?\([^)]*\)/g) || [] : [];
  const navy = getComputedStyle($('.bgart .navy')).backgroundColor, flat = /^rgba\(0, 0, 0, 0\)$|^transparent$/.test(navy) ? cs.backgroundColor : navy;
  const was = { from: stops[0] || flat, to: stops[stops.length - 1] || flat, angle: grad ? +((/([-\d.]+)deg/.exec(last) || [0, 180])[1]) : 180 };
  // a colour goes into a style rule as written, so only what a colour is written with is let through
  const colour = k => (/^[#\w(),.%/ +-]{1,80}$/.test(Q.get(k) || '') ? Q.get(k) : null), g = colour('ground'), g2 = colour('ground2');
  if (g || g2 || Q.has('groundangle')) {
    const a = g || was.from, b = g2 || (g && !grad ? g : was.to), angle = +(Q.get('groundangle') ?? was.angle);
    const image = (grad ? layers.slice(0, -1) : []).concat(`linear-gradient(${angle}deg,${a},${b})`).join(',');
    document.head.appendChild(Object.assign(document.createElement('style'), { textContent: `html,body{background:${a}}#stage{background:${image}}.bgart .navy{background:none}` }));
  }
  return was;
})();
window.DIAL_STATE = { ground: GROUND_WAS, ink: INK_WAS };
const bgv = k => +(Q.get('bg' + k) ?? BG[k]);     // ?bgx0= ?bgx1= ?bga= override while tuning
const bgkx = W / (bgv('x1') - bgv('x0'));
rs.setProperty('--bgkx', bgkx); rs.setProperty('--bgky', H / 296); rs.setProperty('--bgtx', -bgv('x0') * bgkx + 'px'); rs.setProperty('--bga', bgv('a'));

const world = $('#world'), view = $('#view'), viewport = $('#viewport'), realwin = $('#realwin'), viewbg = $('#viewbg'), grain = $('#grain');

// ---------------------------------------------------------------- engine
// Every value on screen is a pure function of t, so frames can be rendered in any order.
const E = {
  lin: t => t,
  in: t => t * t * t,
  out: t => 1 - Math.pow(1 - t, 3),
  io: t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  sine: t => Math.sin(t * Math.PI / 2),
  back: t => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
};
const ioInverse = v => (v < .5 ? Math.cbrt(v / 4) : 1 - Math.cbrt(2 * (1 - v)) / 2);
const TF = { x: 1, y: 1, s: 1, sx: 1, sy: 1, r: 1 };
const els = new Map(), fxs = new Map();
const num = v => { if (typeof v === 'number') return [v, '']; const m = /^(-?[\d.]+)(.*)$/.exec(v); return [parseFloat(m[1]), m[2]]; };

// What the browser bar's shot starts and has not finished by its cut carries on in the sidebar's shot, where authored
// time is played faster (the two shots stretch it differently). Left alone, the link's last letters, the tab's measure
// and the long lines finish about one and a half times as fast after the cut as they ran before it, and seem to jump
// ahead. (The user, 2026-11-12: clip 2's animation "should start from the same point of the end of clip 1's"; asked
// which part, "both": this, and where the sidebar's drawing begins, in act2Angles.) So while CARRY is set, every time
// given to tw, fx and draw is the bar's own and is turned into the film's here: unchanged up to the cut, stretched
// after it by the ratio of the two paces, with the ease read back through that stretch for a move that straddles it.
let CARRY = null;   // { c, r }: the cut, in authored time, and how many times longer the bar's seconds last after it
const carried = (t0, dur, ease) => {
  if (!CARRY) return [t0, dur, ease];
  const { c, r } = CARRY, film = t => (t <= c ? t : c + (t - c) * r), a = film(t0), b = film(t0 + dur);
  if (dur <= 0 || t0 + dur <= c || t0 >= c) return [a, b - a, ease];
  return [a, b - a, q => { const t = a + q * (b - a); return ease(((t <= c ? t : c + (t - c) / r) - t0) / dur); }];
};
const inFilmTime = fn => { const k = CARRY; CARRY = null; try { return fn(); } finally { CARRY = k; } };   // for a time that is already the film's
// Sound (the user, 2026-11-12, with three films whose every move is heard: "implement sounds effectss like done
// here"). Each moment that is to be heard is noted with cue(kind, t, o), t in this file's authored seconds, carried
// like a tween's start; a stroke notes itself (draw), and so does a typed letter (typeInto). The film's INFO lists
// the cues in real time, so a soundtrack can be made from that list. A cue changes nothing in the picture.
const CUES = [];
const cue = (kind, t, o = {}) => { CUES.push({ kind, a: carried(t, 0, null)[0], ...o }); };
function tw(el, props, t0, dur, ease = E.out) {
  [t0, dur, ease] = carried(t0, dur, ease);
  let rec = els.get(el); if (!rec) { rec = new Map(); els.set(el, rec); }
  for (const k in props) {
    const [a, ua] = num(props[k][0]), [b, ub] = num(props[k][1]);
    let arr = rec.get(k); if (!arr) { arr = []; rec.set(k, arr); }
    arr.push({ t0, dur, a, b, u: ub || ua, ease });
  }
}
function fx(key, t0, dur, fn, ease = E.lin) {
  [t0, dur, ease] = carried(t0, dur, ease);
  let arr = fxs.get(key); if (!arr) { arr = []; fxs.set(key, arr); }
  arr.push({ t0, dur, fn, ease });
}
// The active tween is the latest one that has started; before the first one starts, its "from" value holds.
const pick = (arr, t) => { let c = arr[0]; for (let i = 1; i < arr.length; i++) { if (arr[i].t0 <= t) c = arr[i]; else break; } return c; };
const prog = (c, t) => (c.dur <= 0 ? (t >= c.t0 ? 1 : 0) : Math.min(1, Math.max(0, (t - c.t0) / c.dur)));

function applyAll(t) {
  for (const [el, rec] of els) {
    let tf = null; const st = el.style;
    for (const [k, arr] of rec) {
      const c = pick(arr, t), v = c.a + (c.b - c.a) * c.ease(prog(c, t));
      if (TF[k]) (tf || (tf = {}))[k] = v;
      else if (k === 'dash') st.strokeDashoffset = v;
      else if (k.charCodeAt(0) === 45) st.setProperty(k, v + c.u);
      else st[k] = v + c.u;
    }
    if (tf) {
      const s = tf.s ?? 1;
      st.transform = `translate(${tf.x || 0}px,${tf.y || 0}px) rotate(${tf.r || 0}deg) scale(${s * (tf.sx ?? 1)},${s * (tf.sy ?? 1)})`;
    }
  }
  for (const arr of fxs.values()) { const c = pick(arr, t); c.fn(c.ease(prog(c, t)), t); }
}

const rect = el => { const b = viewport.getBoundingClientRect(), r = el.getBoundingClientRect(); return { x: r.left - b.left, y: r.top - b.top, w: r.width, h: r.height }; };

// stroke drawing
function prep(el) { if (el._len) return el._len; const L = el.getTotalLength(); el._len = L; el.style.strokeDasharray = `${L} ${L + 2}`; el.style.strokeDashoffset = L; return L; }
const drawn = [];   // every stroke that draws on, with its phases, so a light can be attached to each
function draw(el, t0, dur, ease = E.io, from = 0, to = 1) {
  const L = prep(el);
  tw(el, { dash: [L * (1 - from), L * (1 - to)] }, t0, dur, ease);
  if (from === 0) tw(el, { opacity: [0, 1] }, t0, 0);
  if (!el._ph) { el._ph = []; drawn.push(el); }
  const [a, d, e] = carried(t0, dur, ease);   // the light that leads the stroke keeps the stroke's own time
  el._ph.push({ t0: a, dur: d, ease: e, from, to });
  if (from === 0) CUES.push({ kind: 'line', a, d, len: Math.round(L) });
}
function lenWhere(el, test) { const L = el.getTotalLength(); for (let d = 0; d <= L; d += 2) { if (test(el.getPointAtLength(d))) return d; } return L; }

// ---------------------------------------------------------------- camera
const cam0 = C.cam0, cam1 = { s: C.s1, x: (C.W - VW * C.s1) / 2, y: (C.H - HT * C.s1) / 2 };
const camA = { s: cam0.s * 1.045 };
camA.x = cam0.x + 300 * cam0.s - 300 * camA.s; camA.y = cam0.y + 60 * cam0.s - 60 * camA.s;
const T_PB = 2.1, D_PB = 1.7;      // pull-back (the 3:4 cut's one continuous move)
let camS = 1;                      // current camera scale, for anything sized in screen pixels

// The 16:9 cut is a run of shots. The window is one flat plane. In each shot the camera sees it from one fixed angle
// and slides over it in a single straight line, with no rotation and no zoom:
//   bar     the browser's corner and toolbar draw in
//   side    the sidebar draws in
//   cards   the main column draws in; then, with the camera still sliding (`reveal`), the finished UI fades in over
//           the linework and its welcome screen is used
//   flow    a cut to a closer angle, in the middle of the change of screen, where the ID check runs
//   biz     Continue is pressed, and in the middle of that change of screen the film cuts to a flatter, wider angle
//           from the other side, where the business's details are typed in
//   outro   the closing card on the backdrop: a line about the product
//
// The angle is the Depth of Field article's: `perspective: 1200px` on the frame and
// `rotateX(40deg) rotateY(20deg) rotateZ(-30deg) scale(1.8)` on the surface. The depth of field is built the article's
// way, from `backdrop-filter` blur layers behind masks, but shaped by depth the way a lens blurs (see setLens).
const ANGLES = FORMAT === 'landscape' && !FLAT && !Q.has('flatcam');
const PARAMS = window.PARAMS = {};   // every numeric setting the page reads, with the value it has when nothing sets it
const qn = (k, d) => { if (!(k in PARAMS)) PARAMS[k] = +d; return +(Q.get(k) ?? d); };
const qv = (k, d) => Q.has(k) ? Q.get(k).split(':').map(Number) : d;   // a list of numbers, a:b:c
const DOF = { persp: qn('persp', 1200), rx: qn('rx', 40), ry: qn('ry', 20), rz: qn('rz', -30), scale: qn('sc', 1.8) };
// The wireframe's look (16:9 cut): 'hud', white linework floating over a glossy grey floor (see "the wireframe as a
// floating drawing", further down), which the film has since 2026-11-20, or 'blueprint', the sheet with its grid,
// rulers and measures on the blue backdrop, which it had before. ?wire=blueprint is the film as it was, still for
// still. The drawing lies on the film's own backdrop: the reference's grey floor was the first take, and the user,
// of that film: "no keep it the same purple bg tho". ?floor=1 is the grey floor.
const WIRE_LOOK = ANGLES ? (Q.get('wire') || 'hud') : 'blueprint';
const HUD = WIRE_LOOK === 'hud';
if (HUD) document.documentElement.classList.add('hud');
// HUD's measures. `h` is how far the linework stands above the floor and `g` how much further its small marks do,
// both in px along the window's normal (the camera's scale does not enlarge them); the mirror image of each lies as
// far under the floor. `blur` is how soft each mirror image is (px on screen) and `gain` how many times heavier its
// strokes are drawn before they are softened, which is what keeps a hairline's image from vanishing; `a` their
// strength. `glow` is the light round the heavy strokes: how soft (px on screen), how many times heavier its copy of
// them is drawn, and its strength. `far` is how far the floor's dotted lines run beyond the window, `dust` how many
// specks hang in the air. `floor` is the grey floor (1), or the film's own backdrop (0, what the film has).
// Three notes on the first film of it (the user, 2026-11-20): "reduce spread of reflection a little bit": the mirror
// images were 11 and 13 px soft with strokes 2.6 and 2.4 times heavier, and are about a quarter narrower now, as
// bright at their middle; "make wireframe a little bolder. just a ltitle": `bold`, every stroke of the drawing 1.2
// times its weight (the wireframe's own lines are 1.8 px on screen where they were 1.5); "reduce amount of particles
// by 50%": 85 specks, the first half of the 170, which keep their places. ?hudblur=11&hudblur2=13&hudgain=2.6&
// hudgain2=2.4&hudbold=1&dust=170&hudlines=.95&hudwords=1.2 is the film before the notes.
// Then, of the browser bar's shot, where each line's image lay close under it and the two read as one tangle:
// "gets hard to understand what is going on here. possibly push the surface just a little bit farther away so
// that the reflection is a little more sep from the wireframe outline?" The floor went to 36 below the drawing
// from 24, so an image lay half again as far from its line (about 50 px on screen where it was 33), and the
// floor's dotted lines that much lower too. And of that film: "the relection is a little too far now, bring it
// close..": 30, halfway back (an image about 42 px from its line). ?hudh=36 is the film before, ?hudh=24 the one
// before that. And of the film with that: "i like the reflection, but its making it hard to see whats going on.
// what to do ? maybe reduce". Measured (kyb-film-backups/tools/mirror-light.py), the mirror images carried 51 to 74% of
// the light the drawing's own lines do across the three shots, so the two fought. Their strength went to half (`a`
// .42 and .47 where it was .85 and .95): 25 to 37% of the lines' light. ?hudrefl=.85&hudrefl2=.95 is the film before.
const HUDC = { h: qn('hudh', 30), g: qn('hudg', 22), blur: [qn('hudblur', 8.25), qn('hudblur2', 9.75)], gain: [qn('hudgain', 1.75), qn('hudgain2', 1.65)], bold: qn('hudbold', 1.2),
  a: [qn('hudrefl', .42), qn('hudrefl2', .47)], glow: [qn('hudglow', 5), qn('hudglowgain', 1.5), qn('hudglowa', .6)], far: 2600, dust: qn('dust', 85), floor: qn('floor', 0), lines: qn('hudlines', 1), words: qn('hudwords', .9) };
if (HUD) { rs.setProperty('--hud-lines', HUDC.lines); rs.setProperty('--hud-words', HUDC.words + 'px'); }   // the linework's strength; how heavy the browser's words are in their mirror image
const HUD_BAR = qn('hudbar', .3);      // a word's dash, as a share of its type's size
// The views a shot can take: 'tilt', the article's angle; 'flip', its mirror image (rotateY and rotateZ change sign, so
// the window recedes to the upper left instead of the upper right; the page itself is not mirrored, so its text still
// reads normally); 'down', facing the page with no turn and only the article's rotateX, so the camera looks down it and
// its top recedes; 'close', the flow's angle: turned so that the page's right side comes toward the camera and its
// lines of text climb to the right; 'biz', the business details' first angle, which no shot uses now: upright, with
// no tilt, turned a little about its upright axis so that the page's right side comes toward the camera, and seen
// through a shorter lens (a view can carry its own `persp`); 'done', the angle of the business details and of the
// last screen: turned much further the same way
// and tipped back a little, so that the display's far edge and its corners are in the frame and the page runs away
// to the left; and 'front', square-on.
const VIEWS = {
  tilt: { rx: DOF.rx, ry: DOF.ry, rz: DOF.rz },
  flip: { rx: DOF.rx, ry: -DOF.ry, rz: -DOF.rz },
  down: { rx: DOF.rx, ry: 0, rz: 0 },
  close: { rx: qn('crx', 25), ry: qn('cry', -14), rz: qn('crz', -4) },
  biz: { rx: qn('brx', 0), ry: qn('bry', -11), rz: qn('brz', 0), persp: qn('bpersp', 500) },
  done: { rx: qn('drx', 10), ry: qn('dry', -24), rz: qn('drz', 1), persp: qn('dpersp', 760) },
  front: { rx: 0, ry: 0, rz: 0, square: true },
};
// A shot: its view; how long it runs in authored seconds and how many times slower it plays back (`stretch`: the
// wireframe shots are authored brisk and played slow, with camera, line drawing and typing slowed together); the point
// of the window the camera is on at its start (a) and at its end (b); where on screen that point sits (ox, oy, also
// the centre of the perspective: the frame's centre unless the shot moves it, the way dragging the wireframe in a
// canvas frame does); its line of focus, through (fx, fy) as a share of the frame's width and height; its scale; and
// the strength of its depth blur. ?bar= ?side= ?cards= ?flow= "ax,ay,bx,by,fx,fy[,ox,oy[,scale[,blur]]]" re-frame a
// shot while composing, and ?view-bar= and so on change its view.
const FLOW = !Q.has('noflow');          // ?noflow ends the film once the UI is in
// The welcome screen's beats, in seconds after the linework is complete: the UI has landed by 1.47 (see RISE); a round
// cursor then comes in and presses "Registered business" at `sel`, stays on it for `wait`, goes to Continue and presses
// that at `btn`; `go` is when the screen starts to change, and `cut` is when the old screen is gone and the film cuts
// to the close angle. The next clip was rendered against `cut - go`, so keep that gap, and change `cut` only by whole
// frames (it is 1.55 s, 93 frames, more than it was before the cursor), so the later clips' files still fit. The
// cursor's way from the card to Continue takes .8 s; it took .5 (the user, 2026-11-12: "after clicking the registered
// business it should click continue but move a little slower").
// After a press of Continue the screen stays for AFTER_PRESS before it starts to change, on this screen and on the
// two after it. It went after about .3 s (the user, 2026-11-12, with a still of the cursor on its way to Continue:
// "slow the clicks down a little after press, wait 0.5s and move forward for examlpe"). Here that makes the shot 14
// frames longer: `cut` is a third of a frame more than .22 after `go`, the time the old screen takes to leave.
// `blur` is the share of the shot's depth blur the screen keeps once the UI lies flat.
// The pointer rests on the card for 1.5 s after picking it before it sets off for Continue; it was .75 (the user,
// 2026-11-13: "After clicking Registered Business, it should wait around 1.5 seconds instead of 1"). Its way to
// Continue still takes .87 s from setting off to the press, so `btn`, `go` and `cut` are 45 frames later.
// Since 2026-11-15 it rests there for 1 s (the user, with a still of it resting on the picked card: "shortner
// the pause after click ont his step"). Continue has then been up for 1.17 s when it is pressed, so its shine
// has settled; `btn`, `go` and `cut` are 30 frames earlier and the shot that much shorter. ?wait=1.5 is the
// longer rest (a multiple of a frame keeps the later clips' files).
const AFTER_PRESS = .5;
// The pointer takes 1.25 s to come in and reach the card, not .73: it came in "way too fast" (the user, 2026-11-13).
// The card is picked 34 frames later for it (WAY_IN), and so is everything after.
const WAY_IN = 34 / 60;
// The arriving pieces' decode (DEC, below) takes 9 frames longer than it first did: the user, 2026-11-14, of a still
// of it half way: "make thiks part slightly slower". The pieces start down, the page comes and the screen opens up
// that much later (RISE.land, RISE.page, the welcome screen's blur), and so does everything after: the pointer, both
// presses and the cut. The shot is 9 frames longer for it. Without the decode (?decrypt=0) nothing is later.
// (The numbers were taken out again the same day: "nvm can u remove the numbers aniamtion". ?decrypt=1 plays them.)
const DECODE_MORE = ANGLES && qn('decrypt', 0) > 0 ? qn('decmore', 9) / 60 : 0;
const REST = qn('wait', 1), REST_LESS = 1.5 - REST;   // how long the pointer rests on the picked card, and how much less than the 1.5 s the beats below were set for
const WELCOME = FLOW ? { sel: 2.18 + WAY_IN + DECODE_MORE, wait: REST, btn: 4.55 + WAY_IN + DECODE_MORE - REST_LESS, go: 4.55 + WAY_IN + DECODE_MORE + AFTER_PRESS - REST_LESS, cut: 4.29 + 93 / 60 + DECODE_MORE - REST_LESS, blur: qn('wblur', .5) }
  : { cut: qn('reveallen', 1.2) };
// The finished screens are dimmed a little, the way a display looks in a photograph: DIM is the strength of a dark
// veil over the whole window (the user, 2026-11-12, with a still of a site on a tablet whose white is a light grey:
// "can u dim the white bg screens a tad? like done here"). ?dim=0 takes it off.
const DIM = qn('dim', .07);
rs.setProperty('--dim', DIM);
// Once the business details are typed, Continue is pressed and the screen changes to "Your application is in", the
// film's last screen, and as it changes the film goes over to that screen's shot (`done`), whose view is the same,
// so nothing in the frame moves there; they are two shots so that each can be framed by itself again. BIZ_LEN is the
// business details' shot up to that cut: typing ends 3.43 s in, Continue stands up and is pressed .9 s later, once the
// shimmer across it has settled (the user, 2026-11-12, of a take that pressed it after .35 s: "shimmer ont he tell us
// about your business didnt even finished before next clip"), and the old screen has gone .72 s after that: it stays
// for AFTER_PRESS and takes .22 to leave. DONE_LEN is the last screen's: it is in by .89 s, holds for SUBMIT.hold,
// and then the window goes over SUBMIT.fade. Both are whole frames.
// FLOW_LEN is the ID check's shot: the check is done 4.13 s in, Continue has come up .96 s after that and is pressed
// 1 s later (see shortFlow), and the old screen has gone .72 s after the press. It was 5.87 and BIZ_LEN 4.85; the
// two are 57 and 12 frames longer, whole frames, so the clips after them keep their files.
// On the last screen the lens keeps the centre column sharp (see SHOT.done.lens): `pad` is how far past the column's
// far corner the sharp zone reaches, in screen px, `near` the share of the column's depth the zone stops short of
// its near corner, and `around` how many times faster than the shot's own blur the blur grows beyond the zone.
const SUBMIT = { hold: 2, fade: .8, blur: 12, pad: 28, near: qn('subnear', .2), around: qn('subaround', 1.45) };
const FLOW_LEN = 6.82, BIZ_LEN = 5.05, DONE_LEN = 3.7, OUTRO_LEN = .25 + 3.2;  // the ID check under the close camera, the business details under their own, the last screen under its own, and the closing card
// THE CLIP'S BEATS. The 16:9 cut keeps the film from just after the drawing's first line to its end: CLIP.start is
// where that is in the film's seconds (CLIP.lead into the drawing's shot, at the pace the shot was authored for, 2.2 s
// played 1.45 times slower). Each beat can be given in the clip's own seconds, as the dial panel's timeline gives
// them: ?drawlen how long the drawing takes, ?glass1at and ?glass1len (2, 3 ...) when each glass piece sets off and
// how long until it has landed, ?pageat and ?pagelen the finished page coming in, ?lensat when the lens starts to
// open (?openlen how long it takes), ?aliveat when the UI's own motion starts, and ?cliplen how long the clip runs.
// A beat that is not given is where the page's own figures put it. INFO.clip and INFO.beats report them all.
const CLIP = { lead: 2 / 60, pace: 1.45, start: 0, drawn: 0 }, BEATS = {};
const DRAW_K = 2.2 - CLIP.lead / CLIP.pace;      // the clip's seconds of drawing for each unit of the drawing shot's pace
const DRAW_LEN = qn('drawlen', CLIP.pace * DRAW_K), DRAW_PACE = Q.has('drawlen') ? Math.max(.2, DRAW_LEN) / DRAW_K : CLIP.pace;
// a piece's own words, to name it by: the first three of them, else the name it was given (its Figma layer's)
const labelOf = el => (el.textContent.replace(/\s+/g, ' ').trim() || el.dataset.name || el.getAttribute('aria-label') || '').split(' ').slice(0, 3).join(' ');
const SHOT = {}, SHOTS = [];
{
  const add = (key, view, len, stretch, spec) => {
    const v = (Q.get(key) || spec).split(',').map(Number), t0 = SHOTS.length ? SHOTS[SHOTS.length - 1].t1 : 0;
    const sh = { key, t0, t1: t0 + len, stretch, a: { tx: v[0], ty: v[1] }, b: { tx: v[2], ty: v[3] }, fx: v[4], fy: v[5], ox: v[6] ?? W / 2, oy: v[7] ?? H / 2,
      s: v[8] ?? DOF.scale, gain: v[9] ?? 1, persp: DOF.persp, ...VIEWS[Q.get('view-' + key) || view] };
    SHOT[key] = sh; SHOTS.push(sh);
    return sh;
  };
  // (ox, oy) of `bar` and `side` are where the user dragged the wireframe in those frames on the canvas.
  // `bar` and `side` pass over the page at the same speed on screen, 38.9 px a second (see camSpeed): `bar` keeps its
  // 80px and plays 3.09 s for that, and `side` has the move that gives it.
  add('bar', 'tilt', 1.3, 3.09 / 1.3, '250,50,330,50,.46,.52,724,419');   // the browser's corner and toolbar; the camera travels to the right, along the toolbar
  add('side', 'flip', 1.5, 1.6, '210,330,210,387,.44,.48,646,568');      // the sidebar, at the mirrored angle; the camera travels straight down it
  // `cards` and `flow` travel at the slow pace the user set for `biz` (about 10.8 px a second on screen), after they
  // found the common speed moved these two too far down the page. `cards` still ends on y 590, where the UI rises.
  const c = add('cards', 'down', 2.2, DRAW_PACE, '930,565,930,590,.5,.52');   // the main column, head-on and tilted down; the camera travels straight down the page
  // the reveal carries the cards shot on while the UI fades in (carryOn, below, gives it its camera)
  // Where the clip starts in the film and when its drawing is complete, in its own seconds; and with ?cliplen, the
  // reveal made as long as the clip needs, to the frame (the cut keeps whole frames, from CLIP.start's to the last).
  if (!FLOW) {
    const before = SHOTS.slice(0, -1).reduce((s, sh) => s + (sh.t1 - sh.t0) * sh.stretch, 0);
    CLIP.start = before + CLIP.lead * c.stretch / CLIP.pace;
    CLIP.drawn = before + (c.t1 - c.t0) * c.stretch - CLIP.start;
    const inF = Math.round(CLIP.start * 60), len = qn('cliplen', (Math.round((CLIP.start + CLIP.drawn + WELCOME.cut) * 60) - inF) / 60);
    if (Q.has('cliplen')) WELCOME.cut = Math.max(.5, (inF + Math.round(Math.max(1, len) * 60) + .4) / 60 - CLIP.start - CLIP.drawn);
  }
  SHOTS.push(SHOT.reveal = { ...c, key: 'reveal', t0: c.t1, t1: c.t1 + WELCOME.cut, stretch: 1 });
  if (FLOW) {
    // `flow` and `biz` are as set in their frames on the canvas: camera, line of focus, scale, depth blur and, for biz, the angle
    // `flow` is as the user last set its frame on the canvas, travel included (640 to 665)
    add('flow', 'close', FLOW_LEN, 1, '930,640,930,665,.35,.33,960,540,1.75,.5');   // the ID check: a close angle on the main column; the camera drifts slowly down it
    // `biz` and `done` are the business details and the last screen, "Your application is in". They share one view:
    // the display turned well away from the camera, its far edge and rounded corners down the left of the frame and
    // its near side out of focus (the user, 2026-11-12, with a still of a site on a display seen that way: "angle
    // the your appication is in clip like this"; then, of that shot, which sat 140px further right: "move this view
    // left a little and have the \"tell us about your business\" clip be the same position", and then "move screen left just a litttle more"). Neither travels (the
    // user, 2026-11-11, of the business details' slide: "dont move it y in clip 5 just keep stationary").
    // The camera's point is 25 px further up the page than it was (y 455), so both screens sit a little lower
    // in the frame (the user, 2026-11-15, of the business details: "move the starting pos of this clip up a
    // little just a little"; with this user that is the camera's move, and the last screen keeps its view).
    // Later that day the point went 60 px down the page, to y 490, where each screen sits in the middle of the
    // frame with its button whole (the user, with a still of the last screen low in the frame: "move the camera
    // down a bit so the ui is more centered in view").
    const LAST = '880,490,880,490,.5,.42,870,400,1.32,.6';
    add('biz', 'done', BIZ_LEN, 1, LAST);
    add('done', 'done', DONE_LEN, 1, LAST);
    add('outro', 'front', OUTRO_LEN, 1, `${VW / 2},${HT / 2},${VW / 2},${HT / 2},.5,.5,${W / 2},${H / 2},${C.s1}`);   // the closing cards: nothing of the window shows
  }
}
const T_LINES = SHOT.cards.t1;         // every line of the wireframe is drawn by here, and the UI starts to fade in
// A glass piece's own clock. Until the drawing is complete, authored time runs at the drawing's pace, and a piece that
// sets off in that stretch comes in at that pace: as built, 1.45 times slower than a piece that sets off after it, a
// softer start laid over the drawing's last lines. That pace is the piece's own and does not follow ?drawlen, or a
// shorter drawing would bring the same piece in faster (the user, 2026-12-01, of a clip whose drawing went from 3.16 s
// to 2.25 s, its first pieces setting off before the drawing's end: "the way it fades in should be the same as
// before"). So a piece's moves are timed on this clock: authored time, with the stretch before T_LINES counted at the
// pace the clip was built for. With the drawing at its built length, and for any piece that sets off once the drawing
// is complete, it is authored time itself.
const pieceClock = a => DRAW_PACE === CLIP.pace || a >= T_LINES ? a : T_LINES - (T_LINES - a) * DRAW_PACE / CLIP.pace;
// The reveal is the cards shot carried on: the same view, sliding on at the same speed on screen.
function carryOn() {
  const c = SHOT.cards, r = SHOT.reveal, k = (r.t1 - r.t0) * r.stretch / ((c.t1 - c.t0) * c.stretch);
  Object.assign(r, { a: c.b, b: { tx: c.b.tx + (c.b.tx - c.a.tx) * k, ty: c.b.ty + (c.b.ty - c.a.ty) * k },
    fx: c.fx, fy: c.fy, ox: c.ox, oy: c.oy, s: c.s, gain: c.gain, rx: c.rx, ry: c.ry, rz: c.rz, persp: c.persp });
}
carryOn();
// Every time in this file is in authored seconds; seek() converts the film's real time to authored time first.
const WARP = (() => {
  if (!ANGLES) return null;
  const segs = []; let real = 0;
  for (const sh of SHOTS) { const r1 = real + (sh.t1 - sh.t0) * sh.stretch; segs.push({ a0: sh.t0, a1: sh.t1, r0: real, r1, key: sh.key }); real = r1; }
  return segs;
})();
const toAuthored = t => {
  if (!WARP) return t;
  for (const g of WARP) if (t < g.r1) return g.a0 + (Math.max(t, g.r0) - g.r0) / (g.r1 - g.r0) * (g.a1 - g.a0);
  const g = WARP[WARP.length - 1]; return g.a1 + (t - g.r1);   // past the last shot, time runs on at its speed
};
const toReal = a => {
  if (!WARP) return a;
  for (const g of WARP) if (a < g.a1) return g.r0 + (Math.max(a, g.a0) - g.a0) / (g.a1 - g.a0) * (g.r1 - g.r0);
  const g = WARP[WARP.length - 1]; return g.r1 + (a - g.a1);
};
const poseOf = (sh, u) => ({ tx: sh.a.tx + (sh.b.tx - sh.a.tx) * u, ty: sh.a.ty + (sh.b.ty - sh.a.ty) * u, fx: sh.fx, fy: sh.fy, s: sh.s, gain: sh.gain, square: sh.square, rx: sh.rx, ry: sh.ry, rz: sh.rz, ox: sh.ox, oy: sh.oy, persp: sh.persp });
// ?pose=view,tx,ty[,fx,fy,scale,blur,ox,oy] holds one framing while composing a shot
const POSE_FIXED = Q.has('pose') ? (v => ({ persp: DOF.persp, ...VIEWS[v[0]], tx: +v[1], ty: +v[2], fx: +(v[3] ?? .5), fy: +(v[4] ?? .5), s: +(v[5] ?? DOF.scale), gain: +(v[6] ?? 1), ox: +(v[7] ?? W / 2), oy: +(v[8] ?? H / 2) }))(Q.get('pose').split(',')) : null;
function poseAt(t) {
  let sh = SHOTS[0];
  for (const q of SHOTS) if (t >= q.t0) sh = q;
  const u = Math.max(0, (t - sh.t0) / (sh.t1 - sh.t0));   // not capped at the shot's end: the last shot's camera keeps sliding
  const p = poseOf(sh, sh.along ? sh.along(t, u) : u);    // a shot can pace its own slide: how far along its line the camera is by t
  if (sh.focus) {   // a shot can pull focus: its line of focus follows a point of the window, and its blur can ease
    const f = sh.focus(t), q = project(p, f.x, f.y), off = sh.focusOff || { x: 0, y: 0 };   // focusOff: see pinFocus
    p.fx = (q.x + off.x) / W; p.fy = (q.y + off.y) / H; p.gain = f.gain * sh.gain;   // a key's blur is a share of the shot's own
  }
  if (sh.lens) { const l = sh.lens(t, p); if (l) Object.assign(p, l); }   // a shot can also re-shape its lens: where its line of focus is on screen, a sharp zone about it, its blur
  return p;
}
// the square-on view uses the plain 2D transform, so the finished UI is rendered exactly as it always was
const poseCss = p => (p.square
  ? `translate(${(p.ox ?? W / 2) - p.s * p.tx}px,${(p.oy ?? H / 2) - p.s * p.ty}px) scale(${p.s})`
  : `translate(${p.ox}px,${p.oy}px) perspective(${p.persp}px) rotateX(${p.rx}deg) rotateY(${p.ry}deg) rotateZ(${p.rz}deg) scale(${p.s}) translate(${-p.tx}px,${-p.ty}px)`);
// where a point of the window lands on screen in a pose (the same maths as the CSS transform above)
const DEG = Math.PI / 180;
const ROTS = new Map();
const rotOf = p => {
  const k = `${p.rx},${p.ry},${p.rz}`;
  if (!ROTS.has(k)) ROTS.set(k, { cx: Math.cos(p.rx * DEG), sx: Math.sin(p.rx * DEG), cy: Math.cos(p.ry * DEG), sy: Math.sin(p.ry * DEG), cz: Math.cos(p.rz * DEG), sz: Math.sin(p.rz * DEG) });
  return ROTS.get(k);
};
function project(p, x, y) {
  const vx = p.s * (x - p.tx), vy = p.s * (y - p.ty);
  if (p.square) return { x: (p.ox ?? W / 2) + vx, y: (p.oy ?? H / 2) + vy };
  const ROT = rotOf(p);
  const ax = vx * ROT.cz - vy * ROT.sz, ay = vx * ROT.sz + vy * ROT.cz;      // rotateZ
  const bx = ax * ROT.cy, bz = -ax * ROT.sy;                                  // rotateY
  const sy = ay * ROT.cx - bz * ROT.sx, sz = ay * ROT.sx + bz * ROT.cx;       // rotateX
  const f = p.persp / (p.persp - sz);
  return f > 0 ? { x: p.ox + bx * f, y: p.oy + sy * f } : { x: -1e6, y: -1e6 };   // behind the camera: nowhere on screen
}
const inFrame = (q, m) => q.x >= -m && q.x <= W + m && q.y >= -m && q.y <= H + m;
// The same for a point that stands h px off the window along its normal, toward the camera (the camera's scale does
// not enlarge h: it is what translateZ(h) on a child of #world gives).
function project3(p, x, y, h) {
  const vx = p.s * (x - p.tx), vy = p.s * (y - p.ty);
  if (p.square) return { x: (p.ox ?? W / 2) + vx, y: (p.oy ?? H / 2) + vy };
  const ROT = rotOf(p);
  const ax = vx * ROT.cz - vy * ROT.sz, ay = vx * ROT.sz + vy * ROT.cz;
  const bx = ax * ROT.cy + h * ROT.sy, bz = -ax * ROT.sy + h * ROT.cy;
  const sy = ay * ROT.cx - bz * ROT.sx, sz = ay * ROT.sx + bz * ROT.cx;
  const f = p.persp / (p.persp - sz);
  return { x: p.ox + bx * f, y: p.oy + sy * f };
}
// What standing h px off the window looks like from a pose, as a move within the window's plane: the shift (dx, dy)
// that lands the point (x, y) on the same spot of the screen, and how many times larger its surroundings are drawn
// there (k). A piece of the page moved and scaled by these, with its side drawn back to where it stood, is seen as
// standing above the page, while the page stays the one flat layer it is (a layer of its own would be rasterised
// apart and come out softer: see the hovering pieces, which are only up for a moment).
// (`base` is the height of the plane the move is made in: the window's own, 0, unless a piece is already above it.)
function liftVec(p, x, y, h, base = 0) {
  if (p.square || !h) return { dx: 0, dy: 0, k: 1 };
  const at = (a, b) => project3(p, a, b, base), to = project3(p, x, y, base + h); let dx = 0, dy = 0;
  for (let i = 0; i < 4; i++) {
    const q = at(x + dx, y + dy), qx = at(x + dx + 1, y + dy), qy = at(x + dx, y + dy + 1);
    const a = qx.x - q.x, b = qy.x - q.x, c = qx.y - q.y, d = qy.y - q.y, det = a * d - b * c, ex = to.x - q.x, ey = to.y - q.y;
    dx += (ex * d - b * ey) / det; dy += (a * ey - c * ex) / det;
  }
  const q = at(x + dx, y + dy), qx = at(x + dx + 1, y + dy), t1 = project3(p, x + 1, y, base + h);
  return { dx, dy, k: Math.hypot(t1.x - to.x, t1.y - to.y) / Math.hypot(qx.x - q.x, qx.y - q.y) };
}
// The point of the window that a point of the frame shows in a pose (project's inverse), or null where the frame
// looks past the window's plane.
function unproject(p, X, Y) {
  if (p.square) return { x: p.tx + (X - (p.ox ?? W / 2)) / p.s, y: p.ty + (Y - (p.oy ?? H / 2)) / p.s };
  const R = rotOf(p), U = X - p.ox, V = Y - p.oy, P = p.persp;
  const a11 = P * R.cy - U * R.sy * R.cx, a12 = U * R.sx, a21 = P * R.sy * R.sx - V * R.sy * R.cx, a22 = P * R.cx + V * R.sx, det = a11 * a22 - a12 * a21;
  const ax = (U * a22 - a12 * V) * P / det, ay = (a11 * V - a21 * U) * P / det;
  if (P - (ay * R.sx - ax * R.sy * R.cx) <= 0) return null;
  return { x: p.tx + (ax * R.cz + ay * R.sz) / p.s, y: p.ty + (-ax * R.sz + ay * R.cz) / p.s };
}

// Depth of field. The window is a flat plane, so its perspective scale f (1 at the point the camera is on, more where
// the page is nearer, less where it is farther) changes across the screen in one direction only, at a constant rate:
// lines of equal depth are parallel. A lens focused on one of them blurs everything else in proportion to how far its
// f is from the focused one, in front and behind alike, so the blur grows steadily with distance from the line of
// focus. It is built the article's way, from backdrop-filter blur layers behind masks: several stacked layers of
// growing blur, each masked to the bands beyond a depth, so the frame ramps smoothly from sharp to soft. The line of
// focus runs through the shot's focal point (fx, fy). The layers sit inside #view, which is its own backdrop, so they
// blur the wireframe only and leave the backdrop and its grain alone.
const DOF_GAIN = qn('dof', 1);                         // ?dof= scales the blur; 0 turns it off
const DOF_K = 20;                                      // blur (px) where f differs from the focused f by 1
const DOF_STEPS = [0.6, 1.4, 2.6, 4.2, 6.2, 8.6];      // the blur (px) reached at each layer's depth
const lenses = [];
function buildLenses() {
  DOF_STEPS.forEach((s, i) => {
    const el = document.createElement('div'), b = Math.sqrt(s * s - (i ? DOF_STEPS[i - 1] ** 2 : 0));   // stacked blurs add in quadrature
    el.className = 'lens';
    el.style.backdropFilter = el.style.webkitBackdropFilter = `blur(${b.toFixed(2)}px)`;
    view.appendChild(el); lenses.push(el);
  });
}
// The layers' masks for a view. f changes across the screen by (gx, gy) per px; that depends only on rotateX, rotateY
// and the perspective, since rotateZ and scale turn and size the page within its own plane and moving the camera slides
// the page along it. The canvas frames compute the same masks. `zone` (px) widens the line of focus into a band that
// stays sharp that far to either side of it, with the blur growing from the band's edges on: a lens stopped down over
// one part of the page, which no single line of focus gives on a turned plane.
function lensMasks(rx, ry, fx, fy, gain, persp, zone = 0) {
  const gx = -Math.tan(ry * DEG) / Math.cos(rx * DEG) / persp, gy = Math.tan(rx * DEG) / persp, gl = Math.hypot(gx, gy);
  if (gl < 1e-9 || !(DOF_GAIN * gain)) return null;
  const nx = gx / gl, ny = gy / gl, g = DOF_K * DOF_GAIN * gain * gl;                     // blur (px) per px from the line of focus
  const ang = Math.atan2(nx, -ny), L = Math.abs(W * Math.sin(ang)) + Math.abs(H * Math.cos(ang));
  const t0 = nx * (fx * W - W / 2) + ny * (fy * H - H / 2) + L / 2, px = v => v.toFixed(1) + 'px';
  return DOF_STEPS.map((s, i) => {
    const d1 = zone + s / g, d0 = zone + (i ? DOF_STEPS[i - 1] / g : 0);
    return `linear-gradient(${(ang / DEG).toFixed(2)}deg,#000 ${px(t0 - d1)},transparent ${px(t0 - d0)},transparent ${px(t0 + d0)},#000 ${px(t0 + d1)})`;
  });
}
let lensKey = null;
// Places the lens leaves sharp whatever their depth: `quads` are four-cornered patches of the window; the result is
// a picture the size of the frame with each patch, as the camera sees it, filled and softened at its edge by `soft`
// px, for setLens to take out of the blur layers' masks.
function sharpHoles(p, quads, soft = 9) {
  const pts = q => q.map(([x, y]) => { const s = project(p, x, y); return s.x.toFixed(1) + ',' + s.y.toFixed(1); }).join(' ');
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${W}' height='${H}' viewBox='0 0 ${W} ${H}'><filter id='f' x='-10%' y='-10%' width='120%' height='120%'><feGaussianBlur stdDeviation='${soft}'/></filter><g filter='url(#f)'>${quads.map(q => `<polygon points='${pts(q)}'/>`).join('')}</g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
function setLens(p) {
  const key = p.square ? '' : [p.rx, p.ry, p.fx, p.fy, p.gain, p.persp, p.zone || 0, p.holes || ''].join('|');
  if (key === lensKey) return;
  lensKey = key;
  const masks = key ? lensMasks(p.rx, p.ry, p.fx, p.fy, p.gain ?? 1, p.persp, p.zone || 0) : null;
  // While the lens is on, the wireframe sits on its own opaque copy of the backdrop, so the blur replaces what it covers
  // rather than laying a glow over the sharp lines, and the grain moves above it all so that it stays sharp.
  view.classList.toggle('dof', !!masks);
  viewbg.style.display = masks ? 'block' : 'none';
  grain.style.zIndex = masks ? 1 : '';
  lenses.forEach((l, i) => {
    if (!masks) { l.style.display = 'none'; return; }
    // `holes` is a picture of the places the lens is to leave sharp (see sharpHoles); it is taken out of each layer's mask
    const m = masks[i] + (p.holes ? ',' + p.holes : '');
    l.style.display = 'block'; l.style.webkitMaskImage = m; l.style.maskImage = m;
    l.style.maskRepeat = 'no-repeat'; l.style.maskComposite = p.holes ? 'subtract' : ''; l.style.webkitMaskComposite = p.holes ? 'source-out' : '';
  });
}
// 16:9 cut: the finished window and its shadow (#uiwin) stay hidden while the camera is angled. ?uifade=0.76 brings
// back an earlier take, in which the finished window fades out toward its bottom edge, into the backdrop, from that
// share of its height down (0.76 is just below the Continue button).
const UI_FADE = Q.has('uifade') ? +Q.get('uifade') : null;
function buildUiFade() {
  const u = $('#uiwin');
  if (UI_FADE != null) {
    const y = k => (240 + (UI_FADE + (1 - UI_FADE) * k) * HT).toFixed(1) + 'px';   // 240px: how far #uiwin reaches above the window
    const g = `linear-gradient(to bottom,#000 ${y(0)},rgba(0,0,0,.844) ${y(.25)},rgba(0,0,0,.5) ${y(.5)},rgba(0,0,0,.156) ${y(.75)},transparent ${y(1)})`;
    u.style.webkitMaskImage = g; u.style.maskImage = g;
  }
  fx(u, 0, 0, (p, t) => { u.style.display = t < T_LINES ? 'none' : ''; });   // nothing of it shows until the linework is complete
}

function setCam(t) {
  if (ANGLES) {
    const p = POSE_FIXED || poseAt(t);
    camS = p.s;
    world.style.transform = poseCss(p);
    world.style.setProperty('--lw', LINE * (HUD ? HUDC.bold : 1) * (1 + .45 * Math.sin(p.rx * DEG)) / p.s);   // tipped-back lines thin out, so give them a little more weight
    if (HUD) hudCam(p);
    setLens(p);
    return;
  }
  let s, x, y;
  if (FLAT) { s = 1; x = 0; y = -CH; }
  else if (t < T_PB) {
    const u = E.sine(Math.max(0, t / T_PB));
    s = camA.s + (cam0.s - camA.s) * u; x = camA.x + (cam0.x - camA.x) * u; y = camA.y + (cam0.y - camA.y) * u;
  } else {
    const u = E.io(Math.min(1, (t - T_PB) / D_PB));
    s = Math.exp(Math.log(cam0.s) + (Math.log(cam1.s) - Math.log(cam0.s)) * u);
    const k = (s - cam0.s) / (cam1.s - cam0.s);   // translation tied to scale = one fixed vanishing point
    x = cam0.x + (cam1.x - cam0.x) * k; y = cam0.y + (cam1.y - cam0.y) * k;
  }
  camS = s;
  world.style.transform = `translate(${x}px,${y}px) scale(${s})`;
  world.style.setProperty('--lw', LINE / s);
}

// ---------------------------------------------------------------- daylight
// Light from a window lies across the scene (the user, 2026-11-14, with a film of a glass display standing in a
// sunlit room and three stills of desks seen from above, lit the same way: "attempt to add some lighting to the
// scene"). What those share: daylight comes in from one side and lies on everything as broad diagonal bands with
// soft edges, bright where the window lets it through and shaded between. Here the bands lie in the window's plane, on a sheet the camera moves as it moves the
// page, so they pass with the page and narrow with distance, and they run the way the raised pieces' shadows
// already fall, down the page and a little to the right (`angle`, from the page's rows). `bands` are the lit
// stretches, measured across the bands in px of the window from the point `at`: [from, to, width of the soft
// edge at `from`, and at `to`]. They are three broad shafts with as broad a shade between them, so a frame holds
// one shaft and the shade on either side of it, as the stills do; the middle shaft lies on the page's main column.
// (One band 1100 wide at first: over the white page nothing of it showed, since the whole frame lay inside it.
// Then a window's panes with thin bars of shade between them, which kept the whole page bright but drew two
// lines across it: ?lightbands=-1000:-470:130:45,-395:300:45:60,420:660:70:130&lightbar=0&lightside=0&lightodu=-84
// gives those.) Two layers the size of the frame carry the sheet, over the whole view and under the closing cards' type.
// One multiplies what is under it by `shade` where no light falls, so a dark surface and a light one are shaded
// alike; the other is laid over what is lit with `overlay`, which brightens a dark surface in proportion (`sun`)
// and leaves one that is nearly white nearly as it was, so nothing of the UI burns out. Three colours, each as
// red, green, blue: `dim` is how much of `shade` each loses in the shade, `lift` how much of `sun` each gains in
// the light, and `cast` what each loses in the light itself, which is the light's own colour and the only one
// of the three that shows on a white page. The light is cold: blue gains the most and loses nothing, so the
// shaft is a cold white on the page and a bluer navy on the drawing, and the shade stays a little bluer still.
// (At first the shaft was a little warm, red gaining the most and the light having no colour of its own, against
// its bluish shade: "the light is a little warm can u make it colder", the user, 2026-11-15.
// ?lightlift=1:.86:.56&lightcast=0:0:0 gives that light.) The sheet reaches `reach` px from `at` each way, which covers what
// every shot sees (INFO.light). A shot can place the light for itself (`shots`): `du` moves it across its bands
// and `k` makes it that many times as large. The first two shots do, since what they show (the browser's corner,
// the sidebar) lies to the left of the main column and would be in the shade: each has the middle shaft on its
// own subject. So do the closing cards: there the light lies flat on the backdrop, under the type, larger, as
// light is on a wall further from its window, with the middle shaft behind the line and the logo.
// A shot can also keep less of the light's two layers (`shade` and `sun` in `shots`, each a share of the
// film's): the first shot does. Its camera looks far across the dark drawing, where the shade between the
// shafts narrows into dark stripes (the user, 2026-11-15, with a still of it one second in: "shadows a
// little too prominent here reduce a little"). A stripe stands out by the shade in it and as much again by
// the light beside it, so the shade alone, even halved, left it looking as it did: both come down.
// ?lightbarshade=1&lightbarsun=1 gives that shot the film's light.
// The light moves slowly across its bands (`drift`, below), and what stands above the page throws its shadow in
// it (THROW, below). ?light=0 takes the light off.
const LIGHT = { on: ANGLES && qn('light', 1) > 0, angle: qn('lightangle', 62), at: [qn('lightx', 930), qn('lighty', 560)],
  shade: qn('lightshade', .2), sun: qn('lightsun', .15), soft: qn('lightsoft', 1),
  dim: qv('lightdim', [1, .9, .7]), lift: qv('lightlift', [.56, .86, 1]), cast: qv('lightcast', [.035, .012, 0]),
  bands: Q.has('lightbands') ? Q.get('lightbands').split(',').map(b => b.split(':').map(Number))
    : [[-1250, -700, 150, 110], [-330, 360, 110, 120], [760, 1300, 120, 150]], reach: qn('lightreach', 4200), px: 2048,
  shots: { bar: { du: qn('lightbar', -281), shade: qn('lightbarshade', .4), sun: qn('lightbarsun', .65) }, side: { du: qn('lightside', -621) }, outro: { du: qn('lightodu', -184), k: qn('lightok', 1.6), pace: qn('lightopace', 2.5) } },
  drift: qn('lightdrift', 12) };
// how much light falls `u` px across the bands: 0 in the shade, 1 in a shaft
const litAt = u => {
  const L = LIGHT, smooth = v => { const x = Math.min(1, Math.max(0, v)); return x * x * (3 - 2 * x); };
  return Math.max(...L.bands.map(([a, b, sa, sb]) => smooth((u - a) / (sa * L.soft) + .5) * smooth((b - u) / (sb * L.soft) + .5)));
};
// The light moves, a little and slowly (the user, 2026-11-15, of the bare backdrop before the closing line: "when we
// reach here, the scene light should move a little slowly", then "do it in all scenes dont do it a lot"): it slides
// across its own bands at `drift` px of the screen a second of the film, the same pace in every scene whatever its
// camera's scale, the way a patch of daylight creeps along a table. Each run of shots that one camera carries through has the light where its shot places it at the run's
// middle, so the light is as far before that place when the run begins as it is past it when the run ends, and
// nothing jumps where one shot hands the camera to the next. The closing cards' light runs from when it starts to
// come up, and faster: a shot's light can carry `pace`, how many times the film's drift it moves at, and theirs
// is 2.5, 30 px a second on screen (the user, 2026-11-15, with a still of the logo on the backdrop: "when we get to the text and logo
// section the scene light should move/shimmer a bit faster"). Their light is a pair of its own that comes up
// as the scene's goes, so no light changes speed in view. ?lightopace=1 gives them the scenes' pace, and
// ?lightdrift=0 holds every light still.
const LIGHT_MID = (() => {
  const mid = {}, span = keys => { const ss = keys.map(k => SHOT[k]).filter(Boolean); if (ss.length) { const m = (toReal(ss[0].t0) + toReal(ss[ss.length - 1].t1)) / 2; for (const sh of ss) mid[sh.key] = m; } };
  for (const sh of SHOTS) span([sh.key]);
  span(['cards', 'reveal']); span(['biz', 'done']);
  if (SHOT.outro) mid.outro = (toReal(SHOT.outro.t0 - SUBMIT.fade) + toReal(SHOT.outro.t1)) / 2;
  return mid;
})();
// where the light is at t, in px across its bands from `at`, under the shot `key`
const lightPace = key => LIGHT.drift * ((LIGHT.shots[key] || {}).pace ?? 1) / ((SHOT[key] && SHOT[key].s) || 1);   // px of the window a second, under the shot `key`
const lightDu = (t, key) => ((LIGHT.shots[key] || {}).du || 0) + lightPace(key) * (toReal(t) - LIGHT_MID[key]);
const lightKey = t => { let sh = SHOTS[0]; for (const q of SHOTS) if (t >= q.t0 && q !== SHOT.outro) sh = q; return sh.key; };   // the shot whose light lies on the scene at t
// how much light falls on the point (x, y) of the window at t, and on a piece as a whole (five points across its middle)
function lightAt(t, x, y) {
  const L = LIGHT, key = lightKey(t), a = (L.angle - 90) * DEG;
  return litAt(((x - L.at[0]) * Math.cos(a) + (y - L.at[1]) * Math.sin(a) - lightDu(t, key)) / ((L.shots[key] || {}).k || 1));
}
const lightOn = (t, b) => { let sum = 0; for (let i = 0; i < 5; i++) sum += lightAt(t, b.x + b.w * (i + .5) / 5, b.y + b.h / 2); return sum / 5; };
// The raised pieces' shadows come from this light (the user, 2026-11-15: "if the light is showing in the scene, then
// the shadows of the popup components should also reflect that and depend on the pos of the scene lighting"). A
// piece that stands above the page takes the light away behind it: its shadow is the page as it is where no light
// falls, so it is drawn into the light's own two layers (buildThrows), as the shade's colour over the sheet. It
// therefore shows only where a shaft falls, part of a piece's shadow if only part of the piece is lit, and comes and
// goes as the light moves. It lies along the light, the way the bands run, `len` px of the page from the piece for
// each px the piece stands above it (the light's height: 1 is 45 degrees, and 1.6 a lower light, about 32), and
// its edge softens with that height (`soft`: px, and px per px of height). `depth` is how much of the light a
// piece takes away: not all, since it is glass. (At 1 and .7, with `keep` .5, the shadows were so close to the
// old ones that it took a ten-fold difference picture to find them.) The two shadows a piece always had, close under it (see lift and buildRise), stay as they were in the shade
// and are `keep` of themselves in a shaft, where the thrown shadow does their work; they fall along the light too.
// ?throw=0 gives the shadows as they were.
const THROW = { on: LIGHT.on && qn('throw', 1) > 0, len: qn('throwlen', 1.6), depth: qn('throwdepth', .8), soft: [qn('throwsoft', 1.2), qn('throwblur', .1)], keep: qn('throwkeep', .4),
  dir: [Math.cos(LIGHT.angle * DEG), Math.sin(LIGHT.angle * DEG)] };
const THROWERS = [];   // every piece that can stand above the page; its `thrown` is where it stands in this frame, or null
// The finished UI lies on the ground as a thing with a body (the user, 2026-12-01: "there should be a little shadows
// like how the ui is landing on a solid surface rather than floating", then, with a phone lying on a table and a
// tablet on grey paper: "shaodws like here.. we could incorp a slab like how ultramock does"). With no browser window
// round it the UI had neither shadow nor thickness, and on any ground lighter than itself it read as a card held in
// the air.
//   The slab: the UI's own box going `slab` px down from its face (the same px as a glass piece's wall), in the UI's
// surface colour: a line of light along the top (the bezel; `slabrim` is its strength), the body under it, darker
// toward the foot (SLABTONES, which build.py derives from the UI as it does the walls' tones). It is drawn inside the
// window's plane, as the hovering pieces are (liftVec): a slice of the box for every .6 px of depth, each moved and
// scaled to where a box that far below the page is seen from the camera, so the page stays the one flat layer it is
// and the slab is right from any angle. The face stays exactly where it was: the body goes down from it.
//   The shadow lies under the foot (#landing), in three soft layers and a wider faint one, all short and all faint ("reduce shadows", then "just a little more": the first take was twice as dark): what says "lying
// on a table" is how close the shadow is, not how dark, and a long far one says "floating". They lean along the
// scene's light: the daylight's direction while it is on, else the way the glass pieces' shadows fall (LANDDIR, which
// build.py sets from the theme), in the shadows' colour (--shadow: the ground's hue near black; black under a dark UI).
//   All of it is in #realwin under the UI, so it comes in with the page and the camera's blur softens it with it. It
// is not on #ui, where a shadow the UI brought from its Figma frame stays its own, nor in #s0, which theme.mjs reads.
// ?landshadow= is the shadow's strength and ?landsize= its reach; ?slab=0&landshadow=0 is the clip as it was before.
// The slab is a metal frame (the user, 2026-12-01, with a still of a screen in a brushed metal bezel: "make the frame
// results like this more metal like"). Metal is told by three things, none of them its colour: a ring of it shows
// round the screen (`slabbezel` px, the frame standing proud of the UI on every side), lit on the side the light comes
// from and darker away from it, with a line of light on its lit edge and a dark one on the other; and its wall is not
// one tone going darker but bands, as a curved polished edge gives: a bright line at the top, a mid grey, a dark
// core, then a lighter band low down where the ground's light comes back up, and a dark foot. The tones are neutral
// greys, graphite under a dark UI and silver under a light one (SLABTONES and SLABTOP, set by build.py).
// (The figures are the user's own, set by hand in the dial panel and asked for as the skill's: slab 20, bezel 3, bezel
// light 1, shadow 1, reach 2. They were 12, 4, 1, 1 and 1.)
const LAND = { a: qn('landshadow', 1), size: qn('landsize', 2), slab: qn('slab', 20), rim: qn('slabrim', 1), bezel: qn('slabbezel', 3), dir: THROW.on ? THROW.dir : /*LANDDIR*/[.26, .97]/*END*/,
  tones: /*SLABTONES*/[[0, '255 255 255'], [.1, '236 236 236'], [.55, '218 218 218'], [1, '188 188 188']]/*END*/, top: /*SLABTOP*/['244 244 244', '212 212 212']/*END*/ };
function buildLand() {
  const ui = $('#ui'), shade = LAND.a > 0 && LAND.size > 0, thick = Math.max(0, LAND.slab);
  if (!ui || !realwin.contains(ui) || !(shade || thick)) return;
  // where the UI's box is, in the window it is laid out in and in the page the camera looks at
  const off = to => { let x = 0, y = 0, e = ui; for (; e && e !== to; e = e.offsetParent) { x += e.offsetLeft + (e === ui ? 0 : e.clientLeft); y += e.offsetTop + (e === ui ? 0 : e.clientTop); } return e ? { x, y } : null; };
  const at = off(realwin), page = off(world);
  if (!at || !page) return;
  // the frame: the UI's box and the bezel round it. Everything below (the slices, the shadows) is the frame's.
  const bz = thick ? Math.max(0, LAND.bezel) : 0, rad0 = parseFloat(getComputedStyle(ui).borderRadius) || 0, rad = rad0 + (rad0 ? bz : Math.min(bz, 2));
  at.x -= bz; at.y -= bz; page.x -= bz; page.y -= bz;
  const w = ui.offsetWidth + 2 * bz, h = ui.offsetHeight + 2 * bz, cx = page.x + w / 2, cy = page.y + h / 2, n = v => +v.toFixed(2);
  const box = `position:absolute;left:${at.x}px;top:${at.y}px;width:${w}px;height:${h}px;border-radius:${rad}px;transform-origin:50% 50%;pointer-events:none;`;
  const mk = (id, css) => { const el = document.createElement('div'); if (id) el.id = id; el.className = 'land'; el.style.cssText = box + css; return el; };
  const parts = [];      // from the ground up: the shadow, then the slab's slices, the deepest first
  if (shade) {
    const s = LAND.size, [dx, dy] = LAND.dir, ink = a => `rgb(var(--shadow,0 0 0) / ${n(Math.min(1, a * LAND.a))})`;
    const layer = (o, blur, spread, a) => `${n(dx * o * s)}px ${n(dy * o * s)}px ${n(blur * s)}px ${n(spread * s)}px ${ink(a)}`;
    // Soft and faint, each layer wider than it is far. A crisp shadow cast along the light was tried and came back
    // ("revert, still too much"): it gathers the same dark into a band at the foot, which reads as more shadow.
    parts.push({ z: thick, el: mk('landing', `box-shadow:${layer(.5, 2, .3, .21)},${layer(4, 12, -1, .15)},${layer(12, 32, -4, .12)},${layer(20, 52, -8, .07)}`) });
  }
  if (thick) {
    const stops = LAND.tones.map(([u, c]) => [u, c.split(' ').map(Number)]), rim = Math.max(0, LAND.rim);
    stops[0][1] = stops[0][1].map((c, i) => Math.min(255, stops[1][1][i] + (c - stops[1][1][i]) * rim));      // the bezel's light, as a share of its step above the body
    const tone = u => { let k = 1; while (k < stops.length - 1 && stops[k][0] < u) k++; const [u0, a] = stops[k - 1], [u1, b] = stops[k], f = Math.min(1, Math.max(0, (u - u0) / (u1 - u0 || 1))); return a.map((c, i) => Math.round(c + (b[i] - c) * f)).join(' '); };
    const count = Math.max(2, Math.ceil(thick / .6));
    for (let i = count; i >= 1; i--) parts.push({ z: thick * i / count, el: mk('', `background:rgb(${tone((i - 1) / (count - 1))})`) });
    if (bz) {      // the bezel's face, round the screen: lit from where the light comes, with a line of light on that edge and a dark one on the far edge
      const [dx, dy] = LAND.dir, turn = Math.atan2(dx, -dy) / DEG, lit = Math.min(1, .5 * rim);
      parts.push({ z: 0, el: mk('', `background:linear-gradient(${n(turn)}deg,rgb(${LAND.top[0]}),rgb(${LAND.top[1]}));box-shadow:inset ${n(dx * 1.1)}px ${n(dy * 1.1)}px 0 rgb(255 255 255 / ${n(lit)}),inset ${n(-dx * .9)}px ${n(-dy * .9)}px 0 rgb(0 0 0 / .32)`) });
    }
  }
  realwin.prepend(...parts.map(q => q.el));      // under everything else in the window
  // The slab stands in the scene's light as the raised pieces do (THROW), and its shadow depends on that light ("the
  // shadow should be dependent on the light as well"): where a shaft falls, the slab takes the light away behind it,
  // so its shadow is drawn into the light's own two layers in the shade's colour, the foot's shape drawn out along the
  // light by `throwlen` px for each px the slab is thick. It is therefore never darker than the shade between the
  // shafts, turns with ?lightangle=, shows only where the light is and moves as the light drifts. The soft shadow
  // under the foot is what is left in the shade; in a shaft it is `throwkeep` of itself, as a piece's close shadows
  // are, since there the thrown one does its work. With the light off (?light=0, and under a light UI) there is only
  // the soft one, whole. ?throw=0 gives the soft one alone with the light on.
  const thrown = THROW.on && LIGHT.scene && thick ? LIGHT.scene.map(q => {
    const box = document.createElement('div'), d = document.createElement('div');
    box.className = 'casts'; d.className = 'cast';      // a box of its own: the pieces' is cut away where their faces are, with a rule that two holes over each other undo
    d.style.cssText = `background:${q.tone};border-radius:${rad}px;filter:blur(${px2((THROW.soft[0] + THROW.soft[1] * thick) * 2.5)})`;      // softer than a piece's: a hard far edge on a shadow this long reads as a line on the ground
    box.appendChild(d); q.lay.appendChild(box);
    return { box, d };
  }) : null;
  // the slab as the frame sees it: the hull of its face and its foot, which the thrown shadow is cut away from
  const outline = (pose, z) => {
    const pts = [], r = Math.min(rad, w / 2, h / 2);
    for (const [ox, oy, a0] of [[page.x + w - r, page.y + r, -90], [page.x + w - r, page.y + h - r, 0], [page.x + r, page.y + h - r, 90], [page.x + r, page.y + r, 180]])
      for (let i = 0; i <= 6; i++) { const a = (a0 + i * 15) * DEG, q = project3(pose, ox + r * Math.cos(a), oy + r * Math.sin(a), z); pts.push([q.x, q.y]); }
    return pts;
  };
  const hull = pts => {
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), half = list => { const out = []; for (const q of list) { while (out.length > 1 && turn(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop(); out.push(q); } out.pop(); return out; };
    return [...half(pts), ...half(pts.slice().reverse())];
  };
  if (thick || thrown) fx('land', 0, 0, (q, t) => {
    const pose = POSE_FIXED || poseAt(t);
    for (const part of parts) {
      const v = liftVec(pose, cx, cy, -part.z), tf = `translate(${v.dx.toFixed(3)}px,${v.dy.toFixed(3)}px) scale(${v.k.toFixed(5)})`;
      if (tf !== part.tf) part.el.style.transform = part.tf = tf;
    }
    if (!thrown) return;
    const a = +realwin.style.opacity || 0, on = a > .004 && !pose.square;
    for (const c of thrown) c.box.style.display = on ? '' : 'none';
    if (shade) parts[0].el.style.opacity = (1 - (1 - THROW.keep) * (on ? lightOn(t, { x: page.x, y: page.y, w, h }) : 0)).toFixed(3);
    if (!on) return;
    // on the ground, `thick` below the page: the foot's box drawn out along the light, seen where the ground is seen
    const v = liftVec(pose, cx, cy, -thick), far = thick / pose.s * THROW.len, ux = THROW.dir[0] * far, uy = THROW.dir[1] * far;
    const tf = `${poseCss(pose)} translate(${px2(cx + v.dx)},${px2(cy + v.dy)}) scale(${v.k.toFixed(5)}) translate(${px2(page.x + Math.min(0, ux) - cx)},${px2(page.y + Math.min(0, uy) - cy)})`;
    const clip = `path(evenodd,"M 0 0 H ${W} V ${H} H 0 Z M ${hull([...outline(pose, 0), ...outline(pose, -thick)]).map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join(' L ')} Z")`;
    for (const c of thrown) {
      const st = c.d.style;
      st.display = 'block'; st.width = px2(w + Math.abs(ux)); st.height = px2(h + Math.abs(uy)); st.opacity = (THROW.depth * a).toFixed(3);
      if (tf !== c.tf) st.transform = c.tf = tf;
      if (clip !== c.clip) c.box.style.clipPath = c.clip = clip;
    }
  });
}
function buildLight() {
  const L = LIGHT;
  if (!L.on) return;
  const lit = litAt;
  // the bands as a gradient across the sheet: a run of stops through each soft edge, flat between them
  const us = [-L.reach, L.reach];
  for (const [a, b, sa, sb] of L.bands) for (const [e, s] of [[a, sa], [b, sb]]) for (let k = -6; k <= 6; k++) us.push(e + s * L.soft * k / 12);
  us.sort((a, b) => a - b);
  const ch = v => Math.round(255 * Math.min(1, Math.max(0, v))), pos = u => ((u + L.reach) / (2 * L.reach) * 100).toFixed(4) + '%';
  const grad = col => `linear-gradient(90deg,${us.filter(u => Math.abs(u) <= L.reach).map(u => `rgb(${col(lit(u)).map(ch).join(' ')}) ${pos(u)}`).join(',')})`;
  // the multiplying layer goes from the shade's colour where no light falls to the light's own where it does
  const shadeCol = l => L.dim.map((c, i) => { const sh = 1 - L.shade * c; return sh + (1 - L.cast[i] - sh) * l; });
  const sunCol = l => L.lift.map(c => .5 + L.sun / 2 * c * l);
  const k = 2 * L.reach / L.px, pair = throws => [['shade', shadeCol], ['sun', sunCol]].map(([cls, col]) => {
    const lay = document.createElement('div'), sheet = document.createElement('i'), box = throws ? document.createElement('div') : null;
    lay.className = 'lightlay ' + cls;
    sheet.style.cssText = `width:${L.px}px;height:${L.px}px;background:${grad(col)}`;
    lay.appendChild(sheet);
    // the raised pieces' shadows go over the sheet (buildThrows), in `tone`: this layer as it is where no light falls
    if (box) { box.className = 'casts'; box.style.display = 'none'; lay.appendChild(box); }
    return { cls, lay, sheet, box, tone: `rgb(${col(0).map(ch).join(' ')})` };
  });
  // The closing cards have a pair of their own. Their light comes up while the last screen goes, and the scene's
  // goes with the screen: as one pair, the light on the backdrop jumped at the cut to the closing line, where
  // nothing else in the frame changes.
  const out = SHOT.outro, scene = pair(THROW.on), closing = out ? pair(false) : [];
  L.scene = scene;
  view.after(...scene.map(q => q.lay), ...closing.map(q => q.lay));
  // the sheet's place in the window: its middle on `at`, turned so that its bands run at `angle`
  const place = (du, kk) => `translate(${L.at[0]}px,${L.at[1]}px) rotate(${(L.angle - 90).toFixed(2)}deg) translate(${du.toFixed(2)}px,0) scale(${(k * kk).toFixed(5)}) translate(${-L.px / 2}px,${-L.px / 2}px)`;
  const placeAt = (t, key) => place(lightDu(t, key), (L.shots[key] || {}).k || 1);
  let key = null, key2 = null;
  fx('light', 0, 0, (p, t) => {
    const o = out ? E.io(Math.min(1, Math.max(0, (t - (out.t0 - SUBMIT.fade)) / SUBMIT.fade))) : 0;   // how far the closing light has come up
    let sh = SHOTS[0];
    for (const q of SHOTS) if (t >= q.t0 && q !== out) sh = q;
    const keep = L.shots[sh.key] || {};   // the share of each layer this shot keeps (`shade`, `sun`)
    for (const q of scene) { q.lay.style.display = o < 1 ? '' : 'none'; q.lay.style.opacity = ((1 - o) * (keep[q.cls] ?? 1)).toFixed(3); }
    for (const q of closing) { q.lay.style.display = o > 0 ? '' : 'none'; q.lay.style.opacity = o.toFixed(3); }
    if (o < 1) {
      const tf = poseCss(POSE_FIXED || poseAt(out ? Math.min(t, out.t0 - 1e-6) : t)) + ' ' + placeAt(t, sh.key);
      if (tf !== key) { key = tf; for (const q of scene) q.sheet.style.transform = tf; }
    }
    if (o > 0) {
      const tf = poseCss(poseOf(out, 0)) + ' ' + placeAt(t, 'outro');
      if (tf !== key2) { key2 = tf; for (const q of closing) q.sheet.style.transform = tf; }
    }
  });
}
// how far from `at` the furthest point of the window is that any shot's frame shows: the sheet must reach it
function lightReach() {
  let need = 0, err = 0;
  for (const sh of SHOTS) for (const u of [0, .5, 1]) for (const [X, Y] of [[0, 0], [W, 0], [0, H], [W, H]]) {
    const p = poseOf(sh, u), q = unproject(p, X, Y);
    if (!q) return { need: Infinity, reach: LIGHT.reach };
    const back = project(p, q.x, q.y);
    need = Math.max(need, Math.hypot(q.x - LIGHT.at[0], q.y - LIGHT.at[1])); err = Math.max(err, Math.hypot(back.x - X, back.y - Y));
  }
  const far = Math.max(0, ...SHOTS.map(sh => Math.abs(lightPace(sh.key)) * Math.max(Math.abs(toReal(sh.t0) - LIGHT_MID[sh.key]), Math.abs(toReal(sh.t1) - LIGHT_MID[sh.key]))));   // how far the light drifts from its place
  return { need: Math.round(need + far), reach: LIGHT.reach, err: +err.toFixed(4), drift: LIGHT.drift, throws: THROW.on };
}
// The shadows the raised pieces throw in the scene's light (THROW). Each is a shape in the page's plane, the piece's
// own outline moved along the light by its height, and reaching back toward the piece by its thickness, since it is a
// slab and not a sheet. It is drawn into both of the light's layers over the sheet, in each layer's tone where no
// light falls: in a shaft that takes the light away, and in the shade it changes nothing, so a shadow is seen only
// where there is light to take. The shapes are cut away where a raised face is (as the pieces' own shadows are), so
// no face is darkened by its own shadow or by a neighbour's. The pieces' own effects set `thrown` on each piece
// every frame; this runs after them (build calls it last).
function buildThrows() {
  if (!THROW.on || !LIGHT.scene) return;
  const L = LIGHT, T = THROW, ux = T.dir[0] * T.len, uy = T.dir[1] * T.len, made = new Map();
  const shapesOf = who => {
    if (!made.has(who)) made.set(who, L.scene.map(q => { const d = document.createElement('div'); d.className = 'cast'; d.style.background = q.tone; q.box.appendChild(d); return d; }));
    return made.get(who);
  };
  fx('throws', 0, 0, (p, t) => {
    const cam = poseCss(POSE_FIXED || poseAt(t)), holes = [];
    let any = false;
    for (const who of THROWERS) {
      const c = who.thrown;
      if (c && c.hole) holes.push(c.hole);
      if (!c || c.a < .004) { if (made.has(who)) for (const d of made.get(who)) d.style.display = 'none'; continue; }
      any = true;
      // from the piece's lower face to its upper one: the shadow of the whole slab
      const lo = Math.max(0, c.z - c.thick), x = c.x + Math.min(lo * ux, c.z * ux), y = c.y + Math.min(lo * uy, c.z * uy);
      const w = c.w + (c.z - lo) * Math.abs(ux), h = c.h + (c.z - lo) * Math.abs(uy);
      for (const d of shapesOf(who)) {
        const st = d.style;
        st.display = 'block'; st.width = px2(w); st.height = px2(h); st.borderRadius = px2(c.rad);
        st.transform = `${cam} translate(${px2(x)},${px2(y)})`;
        st.filter = `blur(${px2(T.soft[0] + T.soft[1] * c.z)})`;
        st.opacity = (T.depth * c.a).toFixed(3);
      }
    }
    const clip = any && holes.length ? `path(evenodd,"M 0 0 H ${W} V ${H} H 0 Z ${holes.join(' ')}")` : '';
    for (const q of L.scene) { q.box.style.display = any ? '' : 'none'; if (q.clip !== clip) { q.clip = clip; q.box.style.clipPath = clip; } }
  });
}
// A piece of the page as a box of the window, and where what holds it has taken it since: the moves and fades of
// its screen and its row (a screen slides off and fades as it leaves, with a raised piece still on it).
const boxOf = el => { const r = rect(el); return { x: r.x, y: r.y + CH, w: r.w, h: r.h, rad: parseFloat(getComputedStyle(el).borderRadius) || 0 }; };
function shiftOf(el) {
  let x = 0, y = 0, o = 1;
  for (let n = el; n && n !== world; n = n.parentElement) {
    const m = n.style.transform && /translate\((-?[\d.e+-]+)px,\s*(-?[\d.e+-]+)px\)/.exec(n.style.transform);
    if (m) { x += +m[1]; y += +m[2]; }
    if (n.style.opacity !== '') o *= +n.style.opacity;
  }
  return { x, y, o };
}

// ---------------------------------------------------------------- static scene pieces
// Fine grain over the backdrop keeps its gradient from banding. It is handed to the page as an image, not left in a
// canvas: a canvas can come out blank if the graphics context resets, which silently drops the grain.
function buildGrain() {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d'), im = ctx.createImageData(W, H);
  let a = 0x9e3779b9;
  const rnd = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  for (let i = 0; i < im.data.length; i += 4) { const v = 96 + rnd() * 64; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
  ctx.putImageData(im, 0, 0);
  $('#grain').src = c.toDataURL('image/png');
}

// Browser glyphs, one path per stroke so each can draw on its own and be led by a light. [kind, strokes]
const ICONS = [
  ['tabx', ['M400.5 18.5 L409.5 27.5', 'M409.5 18.5 L400.5 27.5']],
  ['tabplus', ['M466 16.5 V29.5', 'M459.5 23 H472.5']],
  ['nav', ['M53 79 H35', 'M42 72 L35 79 L42 86']],
  ['nav', ['M87 79 H105', 'M98 72 L105 79 L98 86']],
  ['nav', ['M158 79 A8 8 0 1 1 155.66 73.34', 'M156.2 67.4 V73.6 H150']],
  ['nav', ['M194.5 78.6 L203 70.6 L211.5 78.6 V87.6 H194.5 Z', 'M200.2 87.6 V81.6 H205.8 V87.6']],
];
const TAB_L = `H130 Q140 ${TAB} 140 ${TAB - 10} V10 Q140 0 150 0`, TAB_R = `Q438 0 438 10 V${TAB - 10} Q438 ${TAB} 448 ${TAB}`;
const LOCK = c => `<rect x="272.4" y="77.6" width="11.2" height="9" rx="2.2" fill="${c}"/><path d="M274.7 77.6 V75.2 a3.3 3.3 0 0 1 6.6 0 V77.6" fill="none" stroke="${c}" stroke-width="1.7"/>`;
const DOTS = [41, 66.4, 91.8];

function buildChrome() {
  const c = $('#chrome');
  c.setAttribute('width', VW); c.setAttribute('height', HT); c.setAttribute('viewBox', `0 0 ${VW} ${HT}`);
  const R = RAD;
  const icons = ICONS.map(([kind, strokes], i) => strokes.map((d, j) => `<path class="ln ico" data-kind="${kind}" data-i="${i}" data-j="${j}" d="${d}"/>`).join('')).join('');
  c.innerHTML = `
    <defs><radialGradient id="orbG">
      <stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".16" stop-color="#fff" stop-opacity=".8"/>
      <stop offset=".42" stop-color="#cfeaff" stop-opacity=".26"/><stop offset="1" stop-color="#cfeaff" stop-opacity="0"/>
    </radialGradient></defs>
    <g class="lines">
      <path id="oA" class="ln" d="M0 ${R} A${R} ${R} 0 0 1 ${R} 0 H${VW - R} A${R} ${R} 0 0 1 ${VW} ${R} V${HT - R} A${R} ${R} 0 0 1 ${VW - R} ${HT} H${VW / 2}"/>
      <path id="oB" class="ln" d="M0 ${R} V${HT - R} A${R} ${R} 0 0 0 ${R} ${HT} H${VW / 2}"/>
      <path id="tabL" class="ln" d="M0 ${TAB} ${TAB_L}"/>
      <path id="tabR" class="ln" d="M428 0 ${TAB_R} H${VW}"/>
      <path id="barLine" class="ln" d="M0 ${CH} H${VW}"/>
      ${icons}
      <path id="urlT" class="ln" d="M250 79 V68 A12 12 0 0 1 262 56 H${XR - 12} A12 12 0 0 1 ${XR} 68 V79"/>
      <path id="urlB" class="ln" d="M250 79 V90 A12 12 0 0 0 262 102 H${XR - 12} A12 12 0 0 0 ${XR} 90 V79"/>
    </g>
    <g id="dots">${DOTS.map(x => `<circle cx="${x}" cy="23" r="6.3"/>`).join('')}</g>
    <g id="lock">${LOCK('#fff')}</g>
    <g class="trails"></g>`;
}

// The same window, coloured in: what the sweep reveals over the wireframe.
function buildRealChrome() {
  const icons = ICONS.map(([, strokes]) => strokes.map(d => `<path d="${d}"/>`).join('')).join('');
  const lights = ['#ff5f57', '#febc2e', '#28c840'];
  $('#rchrome').innerHTML = `
    <svg width="${VW}" height="${CH}" viewBox="0 0 ${VW} ${CH}">
      <rect width="${VW}" height="${CH}" fill="#dde2e9"/>
      <path d="M0 ${CH} V${TAB} ${TAB_L} H428 ${TAB_R} H${VW} V${CH} Z" fill="#fff"/>
      <rect id="rurlbg" x="250" y="56" width="${XR - 250}" height="46" rx="12" fill="#eef1f4"/>
      ${DOTS.map((x, i) => `<circle class="rdot" cx="${x}" cy="23" r="6.3" fill="${lights[i]}"/>`).join('')}
      <g fill="none" stroke="#5b6674" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${icons}</g>
      ${LOCK('#1b242d')}
      <path d="M0 ${CH - .5} H${VW}" stroke="#e3e7ec"/>
    </svg>
    <img id="rfav" src="assets/img/site-mark-dark.svg" alt="">
    <div id="rttl">Verify your business</div>
    <div id="rurl">verify.example.com</div>`;
}

// A light leads every stroke as it draws: a soft glowing head at the tip, and a brighter tail that tapers back into the line.
const TRAIL = { len: 90, fade: .3, head: 13, layers: [[1, 1, .34], [.6, 1.3, .4], [.32, 1.7, .5], [.13, 2.2, .8]] };   // layer: [share of length, width in line widths, alpha]
function buildTrails() {
  const NS = 'http://www.w3.org/2000/svg';
  for (const el of drawn) {
    const L = el._len, g = document.createElementNS(NS, 'g');
    el.ownerSVGElement.querySelector('.trails').appendChild(g);
    const tails = TRAIL.layers.map(([share, w, a]) => {
      const c = el.cloneNode(false);
      c.removeAttribute('id'); c.removeAttribute('style'); c.setAttribute('class', 'tr');
      c.style.strokeWidth = `calc(var(--lw) * ${w}px)`; c.style.strokeOpacity = a;
      g.appendChild(c);
      return { c, share };
    });
    const orb = document.createElementNS(NS, 'circle'); orb.setAttribute('class', 'orb'); g.appendChild(orb);
    const phases = el._ph.slice().sort((a, b) => a.t0 - b.t0);
    fx(g, 0, 0, (p, t) => {
      let ph = null;
      for (const q of phases) if (t >= q.t0) ph = q;
      const over = ph ? t - ph.t0 - ph.dur : 0;
      if (!ph || over > TRAIL.fade) { g.style.display = 'none'; return; }
      const s = (ph.from + (ph.to - ph.from) * ph.ease(Math.min(1, (t - ph.t0) / ph.dur))) * L;
      const h = Math.min(TRAIL.len / camS, L * .5);
      g.style.display = '';
      g.style.opacity = Math.min(1, (t - ph.t0) / .05) * (over > 0 ? 1 - over / TRAIL.fade : 1);
      for (const { c, share } of tails) { const hl = h * share; c.style.strokeDasharray = `${hl} ${L + hl}`; c.style.strokeDashoffset = hl - s; }
      const pt = el.getPointAtLength(s), size = Math.min(1, Math.max(.4, L * camS / 150));   // smaller light on small shapes
      orb.setAttribute('cx', pt.x); orb.setAttribute('cy', pt.y); orb.setAttribute('r', TRAIL.head * size / camS);
    });
  }
}

const STEPS = [
  ['Get started', 'ico-home-active', 'ico-home-active'],
  ['About you', 'ico-mobile', 'ico-mobile-active'],
  ['ID and selfie', 'ico-identity', 'ico-identity-active'],
  ['Your business', 'ico-wallet', 'ico-wallet-active'],
  ['Owners', 'ico-user', 'ico-user-active'],
  ['Review and submit', 'ico-step-complete', 'ico-step-review-active'],
];
// The list as the Figma file has it (1494:25593): Get started on its own, then two titled sections. Sections are
// 20px apart, a section's title and its rows 1px apart, and an empty row closes the list. [title, how many steps]
const STEP_SECTIONS = [[null, 1], ['Verify your identity', 2], ['Verify your business', 3]];
let STEP_Y = [];   // where each step's row starts, from the top of the list: where the pill sits for that step
function buildSteps() {
  const host = $('#steps'), secs = [];
  for (const [title, n] of STEP_SECTIONS) {
    const sec = document.createElement('div'); sec.className = 'sec';
    if (title) sec.innerHTML = `<div class="sech rv"><span data-wf="text">${title}</span></div>`;
    host.appendChild(sec);
    for (let k = 0; k < n; k++) secs.push(sec);
  }
  host.insertAdjacentHTML('beforeend', '<div class="sec end"></div>');
  STEPS.forEach(([name, g, a], i) => {
    const d = document.createElement('div'); d.className = 'step rv';
    if (i === 0) d.style.setProperty('--act', 1);
    d.innerHTML = `<div class="ico" data-wf="icon"><img class="g" src="assets/img/${g}.svg" alt=""><img class="a" src="assets/img/${a}.svg" alt=""><img class="d" src="assets/img/ico-step-done-green.svg" alt=""></div>` +
      `<div class="lbl"><span class="m" data-wf="text">${name}</span><span class="s">${name}</span></div>` +
      (i === STEPS.length - 1 ? '<img class="chev" src="assets/img/ico-chevron-active.svg" alt="">' : '');   // shown once the application is in
    secs[i].appendChild(d);
  });
  STEP_Y = $$('.step', host).map(e => e.offsetTop);
}

// The wireframe is generated from the real page's own boxes, so it registers exactly with the UI it turns into.
function buildWire() {
  const svg = $('#wire'), NS = 'http://www.w3.org/2000/svg', items = [];
  svg.setAttribute('width', VW); svg.setAttribute('height', VH); svg.setAttribute('viewBox', `0 0 ${VW} ${VH}`);
  const group = cls => { const g = document.createElementNS(NS, 'g'); g.setAttribute('class', cls); svg.appendChild(g); return g; };
  const gBars = group('bars'), gLines = group('lines'); group('trails');
  const mk = (tag, attrs, cls) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); e.setAttribute('class', cls); (cls === 'ln' ? gLines : gBars).appendChild(e); return e; };
  const b = viewport.getBoundingClientRect();
  const scope = [$('#sidebar'), ...$$('[data-wf]', $('#sidebar')), ...$$('[data-wf]', $('#s0'))];
  for (const el of scope) {
    const kind = el.dataset.wf, r = rect(el);
    if (kind === 'box') {
      const rx = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, r.h / 2);
      items.push({ e: mk('rect', { x: r.x + .5, y: r.y + .5, width: Math.max(0, r.w - 1), height: Math.max(0, r.h - 1), rx }, 'ln'), x: r.x, y: r.y, kind, big: r.h > 400, src: el });
    } else if (kind === 'circle' || kind === 'icon') {
      items.push({ e: mk('circle', { cx: r.x + r.w / 2, cy: r.y + r.h / 2, r: kind === 'icon' ? 9 : r.w / 2 - .5 }, 'ln'), x: r.x, y: r.y, kind: 'circle', src: el });
    } else if (kind === 'bar') {
      const h = r.h > 10 ? Math.round(r.h * .55) : r.h;
      items.push({ e: mk('rect', { x: r.x, y: r.y + (r.h - h) / 2, width: r.w, height: h, rx: h / 2 }, HUD ? 'hbar' : 'bar'), x: r.x, y: r.y, kind: 'bar', src: el });
    } else if (kind === 'text') {
      const fs = parseFloat(getComputedStyle(el).fontSize), h = Math.max(5, Math.round(fs * .5));
      if (HUD) {   // a dash for each word, thinner than a line's one bar: rows of dashes of different lengths, as in the reference
        const hh = Math.max(3, Math.round(fs * HUD_BAR)), walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) for (const m of n.data.matchAll(/\S+/g)) {
          const wr = document.createRange(); wr.setStart(n, m.index); wr.setEnd(n, m.index + m[0].length);
          for (const cr of wr.getClientRects()) {
            if (cr.width < 2) continue;
            const y = cr.top - b.top, x0 = cr.left - b.left;
            items.push({ e: mk('rect', { x: x0, y: y + (cr.height - hh) / 2, width: cr.width, height: hh, rx: hh * .3 }, 'hbar'), x: x0, y, kind: 'bar', src: el });
          }
        }
        continue;
      }
      const rg = document.createRange(); rg.selectNodeContents(el);
      const lines = [];
      for (const cr of rg.getClientRects()) {
        if (cr.width < 2) continue;
        const y = cr.top - b.top, x0 = cr.left - b.left, x1 = cr.right - b.left;
        const ln = lines.find(l => Math.abs(l.y - y) < 4);
        if (ln) { ln.x0 = Math.min(ln.x0, x0); ln.x1 = Math.max(ln.x1, x1); } else lines.push({ y, h: cr.height, x0, x1 });
      }
      for (const ln of lines) items.push({ e: mk('rect', { x: ln.x0, y: ln.y + (ln.h - h) / 2, width: ln.x1 - ln.x0, height: h, rx: h / 2 }, 'bar'), x: ln.x0, y: ln.y, kind: 'bar', src: el });
    }
  }
  return items;
}

// ---------------------------------------------------------------- choreography
const MARKS = {};
let DURATION = 0;

// direction of the wireframe → UI sweep (CSS gradient angle), and a point's position along it
const ANG = 112, SOFT = .16;
const dirx = Math.sin(ANG * Math.PI / 180), diry = -Math.cos(ANG * Math.PI / 180);
const sweepLen = Math.abs(VW * dirx) + Math.abs(VH * diry);
const proj = (x, y) => ((x - VW / 2) * dirx + (y - VH / 2) * diry) / sweepLen + .5;
// the same, measured across the whole window (the box the sweep's mask is laid over), for a point given in page coordinates
const sweepLenWin = Math.abs((VW + 2) * dirx) + Math.abs((HT + 2) * diry);
const projWin = (x, y) => ((x - VW / 2) * dirx + (y + CH - HT / 2) * diry) / sweepLenWin + .5;

function act1() {
  const P = id => $('#' + id);
  const visX = (C.W - cam0.x) / cam0.s + 8, visY = (C.H - cam0.y) / cam0.s + 8;   // what the opening close-up can see
  // lines that leave the opening frame are drawn in two phases: to the frame edge now, the rest during the pull-back
  const two = (el, t0, d0, f, t1, d1) => { if (f >= .999) { draw(el, t0, d0); return; } draw(el, t0, d0, E.io, 0, f); draw(el, t1, d1, E.io, f, 1); };
  const frac = (el, test) => lenWhere(el, test) / prep(el);

  two(P('oA'), .1, .62, frac(P('oA'), p => p.x >= visX), T_PB + .2, 1.5);
  two(P('oB'), .1, .72, frac(P('oB'), p => p.y >= visY), T_PB + .2, 1.5);
  draw(P('tabL'), .22, .42);
  two(P('tabR'), .3, .38, frac(P('tabR'), p => p.x >= visX && p.y > TAB - 1), T_PB + .22, 1.25);
  $$('#dots circle').forEach((c, i) => { tw(c, { opacity: [0, 1] }, .34 + i * .05, 0); tw(c, { s: [0, 1] }, .34 + i * .05, .32, E.back); });
  tw(P('fav'), { opacity: [0, 1], s: [.5, 1] }, .6, .32, E.back);
  tw(P('ttl'), { opacity: [0, 1], x: [-8, 0] }, .68, .32, E.out);
  two(P('barLine'), .5, .4, visX / VW, T_PB + .22, 1.25);
  $$('#chrome .ico').forEach(n => {
    const i = +n.dataset.i, j = +n.dataset.j, kind = n.dataset.kind;
    const t0 = kind === 'tabx' ? .84 : kind === 'tabplus' ? .9 : .64 + (i - 2) * .06;
    draw(n, t0 + j * .07, kind === 'nav' ? .3 : .18);
  });
  two(P('urlT'), .8, .4, frac(P('urlT'), p => p.x >= visX), T_PB + .26, 1.2);
  two(P('urlB'), .8, .4, frac(P('urlB'), p => p.x >= visX), T_PB + .26, 1.2);

  const URL_TEXT = 'verify.example.com', utx = P('utx'), ucar = P('ucar');
  fx(utx, -1, 0, () => { utx.textContent = ''; });
  fx(utx, 1.08, .45, p => { utx.textContent = URL_TEXT.slice(0, Math.round(p * URL_TEXT.length)); });
  fx(ucar, 0, 0, (p, t) => { ucar.style.opacity = (t < 1.02 || t > T_PB - .06) ? 0 : (t < 1.58 ? 1 : (Math.floor((t - 1.58) / .16) % 2 ? 0 : 1)); });
  tw(P('lock'), { opacity: [0, 1] }, 1.56, 0); tw(P('lock'), { s: [0, 1] }, 1.56, .3, E.back);
}

// How far along a stroke, as a share of its length, the camera can see in any of the given poses.
function reach(el, poses) {
  const L = prep(el); let far = -1, seen = false;
  for (let d = 0; d <= L; d += 4) {
    const pt = el.getPointAtLength(d);
    if (poses.some(p => inFrame(project(p, pt.x, pt.y), 60))) { seen = true; far = d; } else if (seen) break;
  }
  return far < 0 ? 0 : Math.min(1, (far + 8) / L);
}

// How much slower the browser bar's own drawing runs than it was first timed (16:9 cut). At 1.35 the cut to the sidebar
// lands in the middle of it, the way the cut from the sidebar to the cards does: the link is about two thirds typed,
// the tab's measure two thirds drawn and the long lines still running, and they finish in the next shot's view. At 1
// everything is complete a little before the cut and the shot holds on it (the user asked for no such hold).
const BAR_PACE = qn('barpace', 1.35);
const LINK_MID = 362.5;   // the middle of the typed link, as an x of the window: its text runs from 300 to 425
// The same browser linework as act1, timed for the 16:9 scenes: each shot draws the lines it is looking at. A line
// that runs on past every shot's frame draws as far as those shots can see; the part no shot sees is filled in out of
// sight, before the UI fades in.
function act1Angles() {
  const P = id => $('#' + id);
  const seen = SHOTS.flatMap(sh => [poseOf(sh, 0), poseOf(sh, 1)]), T2 = SHOT.bar.t1, T_UNSEEN = T_LINES - .5;
  const two = (el, t0, d0) => {
    const f = reach(el, seen);
    if (f >= .98) { draw(el, t0, d0); return; }
    if (f > .02) draw(el, t0, d0, E.io, 0, f);
    inFilmTime(() => draw(el, T_UNSEEN, .1, E.lin, Math.max(0, f > .02 ? f : 0), 1));
  };
  const outline = two;   // the window's outline: its far sides and its bottom edge are never in frame
  CARRY = { c: SHOT.bar.t1, r: SHOT.bar.stretch / SHOT.side.stretch };

  // scene 1, the corner: the outline runs out from the top-left corner, then the tab, the toolbar and the address.
  // Every time and length here is multiplied by BAR_PACE (k), so the drawing is still under way when the shot ends.
  const k = v => v * BAR_PACE;
  outline(P('oA'), k(.08), k(.92));
  outline(P('oB'), k(.08), k(.7));
  draw(P('tabL'), k(.2), k(.42));
  two(P('tabR'), k(.3), k(.7));
  // The window's dots, the site's mark and the lock fade in at their full size, where they stand. They used to grow
  // past their size and settle back; the user did not like the bounce and asked for a fade alone.
  $$('#dots circle').forEach((c, i) => { tw(c, { opacity: [0, 1] }, k(.34 + i * .05), k(.32), E.out); cue('dot', k(.34 + i * .05), { i }); });
  // the tab: the site's mark first, and once it is in, its title, which fades in where it stands
  tw(P('fav'), { opacity: [0, 1] }, k(.46), k(.28), E.out); cue('pop', k(.46), { i: 0 });
  tw(P('ttl'), { opacity: [0, 1] }, k(.72), k(.3), E.out);
  two(P('barLine'), k(.42), k(.66));
  $$('#chrome .ico').forEach(n => {
    const i = +n.dataset.i, j = +n.dataset.j, kind = n.dataset.kind;
    const t0 = kind === 'tabx' ? .78 : kind === 'tabplus' ? .84 : .5 + (i - 2) * .06;
    draw(n, k(t0 + j * .07), k(kind === 'nav' ? .3 : .18));
  });
  two(P('urlT'), k(.44), k(.58));
  two(P('urlB'), k(.44), k(.58));
  // the address: the lock first, as the field's end is drawn round it, and once it is in, the link is typed after it
  const URL_TEXT = 'verify.example.com', utx = P('utx'), ucar = P('ucar'), tLock = k(.54), tType = k(.78), dType = k(.3);
  fx(utx, -1, 0, () => { utx.textContent = ''; });
  fx(utx, tType, dType, p => { utx.textContent = URL_TEXT.slice(0, Math.round(p * URL_TEXT.length)); });
  for (let i = 0; i < URL_TEXT.length; i++) cue('key', tType + (i + .5) / URL_TEXT.length * dType, { i });
  // the caret types with the link while the film is on the browser bar. From the cut to the sidebar on it is gone, and
  // the link's last letters arrive without it: it used to blink there, and the user asked for no blinking line in that clip
  fx(ucar, 0, 0, (p, t) => { ucar.style.opacity = (t >= tType - .04 && t < SHOT.side.t0) ? 1 : 0; });
  tw(P('lock'), { opacity: [0, 1] }, tLock, k(.26), E.out); cue('pop', tLock, { i: 1 });
  CARRY = null;
}

// The `side` and `cards` shots draw the page: the sidebar in its own shot, then the main column while the camera looks
// down over its cards. Each group fills in from its top to its bottom; `pace` stretches every stroke (1 is the brisk
// original). The main column's last stroke lands exactly as its shot ends, which is when the UI starts to fade in.
function act2Angles(items) {
  const { cards, side } = SHOT;
  // evenly: space the strokes evenly in top-to-bottom order, not by how far apart they sit (the sidebar has a long empty
  // stretch above its last two items, which would otherwise bunch everything else into the first third of the shot)
  const run = (list, t0, spread, pace, evenly) => {
    const key = it => it.far ?? it.y + it.x * .1, sorted = list.filter(it => !it.big).sort((a, b) => key(a) - key(b));   // far: see the sidebar, below
    const lo = key(sorted[0]), hi = key(sorted[sorted.length - 1]);
    list.forEach(it => {
      if (it.big) { draw(it.e, t0, .9 * pace, E.io); return; }
      const u = evenly ? sorted.indexOf(it) / Math.max(1, sorted.length - 1) : (hi > lo ? (key(it) - lo) / (hi - lo) : 0), t = t0 + u * spread;
      if (it.kind === 'bar') tw(it.e, { sx: [0, 1] }, t + .08 * pace, .4 * pace, E.out);
      else draw(it.e, t, (it.kind === 'box' ? .5 : .4) * pace, E.io);
    });
  };
  // The sidebar's drawing begins at the spot the film was on when it cut to this shot: on the panel's top edge, right
  // under the middle of the link that is still being typed. Its outline runs out from there both ways round, two
  // strokes of equal length that meet on its bottom edge, and its contents come in nearest that spot first, so the
  // drawing spreads down and across from where the bar's drawing was.
  {
    const panel = items.find(it => it.big && it.src.id === 'sidebar'), at = n => +panel.e.getAttribute(n);
    const x0 = at('x'), y0 = at('y'), x1 = x0 + at('width'), y1 = y0 + at('height'), r = at('rx'), ox = LINK_MID, xm = x0 + x1 - ox;
    const half = d => { const q = document.createElementNS(panel.e.namespaceURI, 'path'); q.setAttribute('class', 'ln'); q.setAttribute('d', d); panel.e.parentNode.appendChild(q); return q; };
    const right = half(`M${ox} ${y0}H${x1 - r}A${r} ${r} 0 0 1 ${x1} ${y0 + r}V${y1 - r}A${r} ${r} 0 0 1 ${x1 - r} ${y1}H${xm}`);
    const left = half(`M${ox} ${y0}H${x0 + r}A${r} ${r} 0 0 0 ${x0} ${y0 + r}V${y1 - r}A${r} ${r} 0 0 0 ${x0 + r} ${y1}H${xm}`);
    panel.e.remove(); panel.e = right; items.push({ ...panel, e: left });
    for (const it of items) if (!it.big && it.src.closest('#sidebar')) { const b = it.e.getBBox(); it.far = Math.hypot(b.x + b.width / 2 - ox, b.y + b.height / 2 - y0); }
  }
  // Each group starts exactly on its own shot's cut: the other shots can see parts of it, and neither group should
  // start to draw before its turn.
  run(items.filter(it => it.src.closest('#sidebar')), side.t0, .92, 1.4, true);
  run(items.filter(it => !it.src.closest('#sidebar')), cards.t0, cards.t1 - cards.t0 - .75, 1.5, false);   // .75: the last stroke's length at this pace
}

// ---------------------------------------------------------------- the blueprint
// The 16:9 wireframe is drawn the way a technical drawing is. The window lies on a sheet with a grid, and rulers run
// along the sheet's top and left edges, numbered in the window's own pixels. Over that, each shot gets the measures of
// what it is looking at: dimension lines that grow while their figures count up, hatched gaps, centre lines and notes
// on leaders. Every figure is read from the real page, so the drawing is true to the UI it turns into, and each piece
// comes in while its shot draws the part it belongs to. All of it lives in #wirewin and leaves with the linework.
// (?nobp leaves it out.)
const BP = { m: 84, band: 22 };      // the sheet reaches `m` beyond the window on every side; its rulers are `band` deep
function buildBlueprint(items) {
  const svg = $('#bp'), NS = 'http://www.w3.org/2000/svg', M = BP.m, RB = BP.band;
  svg.setAttribute('width', VW); svg.setAttribute('height', HT); svg.setAttribute('viewBox', `0 0 ${VW} ${HT}`);
  const mk = (tag, attrs, parent, text) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    parent.appendChild(e); return e;
  };
  const defs = mk('defs', {}, svg);
  // grid lines sit on multiples of their pitch, counted from the window's corner; hatching is 45° lines 6 apart
  defs.innerHTML = `
    <pattern id="bpG1" x="-10" y="-10" width="20" height="20" patternUnits="userSpaceOnUse"><path class="g1" d="M10 0V20M0 10H20"/></pattern>
    <pattern id="bpG2" x="-50" y="-50" width="100" height="100" patternUnits="userSpaceOnUse"><path class="g2" d="M50 0V100M0 50H100"/></pattern>
    <pattern id="bpHatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path class="hl" d="M3 0V6"/></pattern>`;
  const layer = cls => mk('g', { class: cls }, svg);
  const gGrid = layer('grid'), gRule = layer('rulers'), gUnder = layer('under'), gOver = layer('over');
  layer('trails');      // the lights that lead the strokes drawn with draw()

  // ---- how pieces come in
  const fade = (el, t, d = .25) => { tw(el, { opacity: [0, 1] }, t, d, E.out); return el; };
  const ink = (el, t, d = .4, ease = E.io) => {      // a stroke drawn from its start, without a light
    const L = el.getTotalLength();
    el.style.strokeDasharray = `${L} ${L + 2}`;
    tw(el, { dash: [L, 0] }, t, d, ease); tw(el, { opacity: [0, 1] }, t, 0);
    return el;
  };
  let clips = 0;
  const wipe = (el, x, y, w, h, down, t, d, ease = E.io) => {      // uncovered from its left edge, or from its top
    const id = `bpc${++clips}`, r = mk('rect', { x, y, width: down ? w : 0, height: down ? 0 : h }, mk('clipPath', { id }, defs));
    el.setAttribute('clip-path', `url(#${id})`);
    fx(r, t, d, p => r.setAttribute(down ? 'height' : 'width', (down ? h : w) * p), ease);
    return el;
  };
  const fig = (v, of) => (Number.isInteger(Math.round(of * 10) / 10) ? String(Math.round(v)) : v.toFixed(1));   // within a twentieth of a whole number (as a measure is under a browser's zoom) is that number
  // a figure that counts up to its value while its line grows
  const count = (parent, attrs, name, value, unit, t, d) => {
    const tx = mk('text', attrs, parent);
    fx(tx, t, d, p => { tx.textContent = `${name ? name + ' ' : ''}${fig(value * p, value)}${unit}`; }, E.out);
    return fade(tx, t, .15);
  };
  const type = (parent, attrs, str, t, d) => {      // a line of text typed in
    const tx = mk('text', attrs, parent);
    fx(tx, t, d, p => { tx.textContent = str.slice(0, Math.round(p * str.length)); });
    return fade(tx, t, .05);
  };

  // ---- the pieces
  // A dimension: a line between two caps beside what it measures, and its figure. o: t (when), d (how long it grows),
  // name, value (the span, unless given), unit, hi (the shot's highlighted measure, drawn with a light), micro (small),
  // at (where the figure goes: 'above', 'above-end', 'below', 'after' for a level one; 'right', 'left' for an upright one)
  function dim(x1, y1, x2, y2, o) {
    const up = x1 === x2, c = o.micro ? 3 : 5, d = o.d ?? .4;
    const g = mk('g', { class: 'dim' + (o.hi ? ' hi' : '') + (o.micro ? ' mi' : '') }, gOver);
    const cap = (x, y) => mk('path', { class: 'dl', d: up ? `M${x - c} ${y}H${x + c}` : `M${x} ${y - c}V${y + c}` }, g);
    fade(cap(x1, y1), o.t, .08);
    const line = mk('path', { class: 'dl', d: `M${x1} ${y1}L${x2} ${y2}` }, g);
    if (o.hi) draw(line, o.t, d); else ink(line, o.t, d);
    fade(cap(x2, y2), o.t + d - .06, .1);
    const value = o.value ?? Math.abs(up ? y2 - y1 : x2 - x1), unit = o.unit ?? 'PX', fs = o.micro ? 10.5 : 13.5, at = o.at || (up ? 'right' : 'above');
    const pos = {
      above: { x: x1, y: y1 - c - 4, 'text-anchor': 'start' }, 'above-end': { x: x2, y: y1 - c - 4, 'text-anchor': 'end' },
      below: { x: (x1 + x2) / 2, y: y1 + c + fs, 'text-anchor': 'middle' }, after: { x: x2 + 6, y: y1 + fs * .32, 'text-anchor': 'start' },
      right: { x: x1 + c + 5, y: (y1 + y2) / 2 + fs * .32, 'text-anchor': 'start' }, left: { x: x1 - c - 5, y: (y1 + y2) / 2 + fs * .32, 'text-anchor': 'end' },
    }[at];
    count(g, { class: 'lab', ...pos }, o.name, value, unit, o.t + .04, d);
    return g;
  }
  // extension lines: from the corners of what is measured out to its dimension line
  const ext = (d, t, hi) => ink(mk('path', { class: 'ext' + (hi ? ' hi' : ''), d }, gUnder), t, .22, E.out);
  // a centre line or an edge carried on beyond what it belongs to
  const guide = (x1, y1, x2, y2, t, d, cls = '') => wipe(mk('path', { class: 'guide ' + cls, d: `M${x1} ${y1}L${x2} ${y2}` }, gUnder),
    Math.min(x1, x2) - 2, Math.min(y1, y2) - 2, Math.abs(x2 - x1) + 4, Math.abs(y2 - y1) + 4, x1 === x2, t, d);
  // a note on a leader that starts at a point of the drawing: pts end where the note begins
  function note(pts, lines, o) {
    const g = mk('g', { class: 'note' }, gOver), [x0, y0] = pts[0], [xe, ye] = pts[pts.length - 1], d = o.d ?? .3, end = o.anchor === 'end';
    fade(mk('circle', { class: 'dot', cx: x0, cy: y0, r: 1.7 }, g), o.t, .08);
    ink(mk('path', { class: 'ld', d: 'M' + pts.map(p => p.join(' ')).join('L') }, g), o.t, d);
    lines.forEach((s, i) => fade(mk('text', { class: i ? 'lab sub' : 'lab', x: xe + (end ? -6 : 6), y: ye + 4.5 + i * 16, 'text-anchor': end ? 'end' : 'start' }, g, s), o.t + d * .7 + i * .09, .25));
    return g;
  }
  const cell = (b, t, rx = 0) => fade(mk('rect', { class: 'cell', x: b.x, y: b.y, width: b.w, height: b.h, rx }, gUnder), t, .3);      // the box a row or a block of text takes up
  const centre = (x, y, t, r = 4) => fade(mk('path', { class: 'cm', d: `M${x - r} ${y}H${x + r}M${x} ${y - r}V${y + r}` }, gOver), t, .2);
  const hatch = (d, x, y, w, h, down, t, dur) => wipe(mk('path', { class: 'hatch', d }, gUnder), x, y, w, h, down, t, dur);
  const box = sel => { const r = rect($(sel)); return { x: r.x, y: r.y + CH, w: r.w, h: r.h, r: r.x + r.w, b: r.y + CH + r.h, cx: r.x + r.w / 2, cy: r.y + CH + r.h / 2 }; };
  const drawnBy = sel => { const it = items.find(i => i.src === $(sel) && i.e._ph); return it ? it.e._ph[0].t0 + it.e._ph[0].dur : null; };   // when the wireframe has finished drawing a box

  // ---- the sheet: its edge, the grid inside the rulers, the rulers, and where the camera is on the left one
  const X0 = -M, Y0 = -M, SW = VW + 2 * M, SH = HT + 2 * M, R = 14;
  for (const id of ['bpG1', 'bpG2']) fade(mk('rect', { x: X0 + RB, y: Y0 + RB, width: SW - RB, height: SH - RB, fill: `url(#${id})` }, gGrid), .04, .7);
  ink(mk('path', { class: 'sheet', d: `M${X0} ${Y0 + R}a${R} ${R} 0 0 1 ${R} ${-R}H${X0 + SW - R}a${R} ${R} 0 0 1 ${R} ${R}V${Y0 + SH - R}a${R} ${R} 0 0 1 ${-R} ${R}H${X0 + R}a${R} ${R} 0 0 1 ${-R} ${-R}Z` }, gRule), .04, 1.2);
  ink(mk('path', { class: 'sheet in', d: `M${X0 + SW} ${Y0 + RB}H${X0 + RB}V${Y0 + SH}` }, gRule), .1, 1.1);
  const ruler = up => {
    const len = up ? HT : VW, g = mk('g', {}, gRule);
    let d = '';
    for (let v = 0; v <= len; v += 10) {
      const L = v % 100 === 0 ? RB : v % 50 === 0 ? 10 : 6;      // every hundredth tick crosses the band and is numbered
      d += up ? `M${X0} ${v}h${L}` : `M${v} ${Y0}v${L}`;
      if (v % 100) continue;
      const x = up ? X0 + RB - 4 : v + 4, y = up ? v - 4 : Y0 + RB - 4;
      mk('text', { class: 'num', x, y, ...(up ? { transform: `rotate(-90 ${x} ${y})` } : {}) }, g, v);
    }
    mk('path', { class: 'tick', d }, g);
    wipe(g, up ? X0 - 2 : -40, up ? -40 : Y0 - 2, up ? RB + 4 : len + 80, up ? len + 80 : RB + 4, up, .1, .95);
  };
  ruler(false); ruler(true);
  // The camera's place is marked on the left ruler only. The top ruler had a mark of its own, a mint tick with the
  // camera's x beside it, which slid along as the camera did (the user, 2026-11-12, of that tick in clip 1: "i dont
  // like this vertical blue line here").
  const curY = mk('g', { class: 'cur' }, gRule);
  mk('path', { class: 'cl', d: `M${X0} 0h${RB}` }, curY);
  const curYt = mk('text', { class: 'num hi', x: X0 + RB + 5, y: -4 }, curY);
  fade(curY, .3, .3);
  fx('bpcam', 0, 0, (p, t) => {
    const c = POSE_FIXED || poseAt(t);
    curY.setAttribute('transform', `translate(0 ${c.ty.toFixed(2)})`);
    curYt.textContent = Math.round(c.ty);
  });

  // ---- shot 1, the browser's chrome
  {
    const t = SHOT.bar.t0, TAB0 = 140, TAB1 = 438, yd = -26, k = v => v * BAR_PACE;   // k: these keep step with the bar's own drawing
    CARRY = { c: SHOT.bar.t1, r: SHOT.bar.stretch / SHOT.side.stretch };              // and with its pace past its cut
    guide(14, 23, 462, 23, t + k(.4), k(.5), 'ctr');              // the row of the window's buttons and the tab's title
    guide(14, 79, XR, 79, t + k(.5), k(.7), 'ctr');               // the toolbar's row
    ext(`M-4 0H-36M-4 ${TAB}H-36M-4 ${CH}H-36`, t + k(.46));
    dim(-30, 0, -30, TAB, { t: t + k(.5), d: k(.3), unit: '', at: 'left' });
    dim(-30, TAB, -30, CH, { t: t + k(.58), d: k(.3), unit: '', at: 'left' });
    // the tab: the shot's highlighted measure, marked on the ruler above it as well
    ext(`M${TAB0} -4V${yd - 6}M${TAB1} -4V${yd - 6}`, t + k(.6), true);
    wipe(mk('path', { class: 'band', d: `M${TAB0} ${Y0}h${TAB1 - TAB0}v${RB}h${TAB0 - TAB1}Z` }, gRule), TAB0, Y0, TAB1 - TAB0, RB, false, t + k(.66), k(.46));
    dim(TAB0, yd, TAB1, yd, { t: t + k(.66), d: k(.46), name: 'TAB', hi: true });
    dim(DOTS[0], 38, DOTS[1], 38, { t: t + k(.8), d: k(.25), value: DOTS[1] - DOTS[0], unit: '', micro: true, at: 'after' });
    dim(452, 56, 452, 102, { t: t + k(.98), d: k(.25), unit: '', micro: true });
    CARRY = null;
  }

  // ---- shot 2, the sidebar
  {
    const t = SHOT.side.t0, sb = box('#sidebar'), pill = box('#pill'), rows = $$('.step').map(e => rect(e)).map(r => ({ y: r.y + CH, b: r.y + CH + r.h }));
    const last = rows[rows.length - 1], yPad = last.b + 15, yW = last.b + 50;
    $$('.step').forEach((e, i) => {      // the rows the pill can sit in, and the centre of each row's icon
      const r = rect(e), ic = rect(e.querySelector('.ico'));
      if (i) cell({ x: r.x, y: r.y + CH, w: r.w, h: r.h }, t + .2 + i * .1, 12);
      centre(ic.x + ic.w / 2, ic.y + CH + ic.h / 2, t + .3 + i * .12);
    });
    hatch(`M${sb.x} ${pill.y}H${pill.x}V${last.b}H${sb.x}Z`, sb.x, pill.y, pill.x - sb.x, last.b - pill.y, true, t + .15, .7);      // the sidebar's padding beside its rows
    ext(`M${pill.r + 4} ${pill.y}H${pill.r + 38}M${pill.r + 4} ${pill.b}H${pill.r + 38}`, t + .38);
    dim(pill.r + 32, pill.y, pill.r + 32, pill.b, { t: t + .42, d: .3, name: 'ROW' });
    note([[pill.r - 14, pill.y], [pill.r + 12, pill.y - 26], [pill.r + 20, pill.y - 26]], [`PILL ${fig(pill.w, 1)} × ${fig(pill.h, 1)}`, 'RADIUS 12'], { t: t + .55 });
    dim(sb.x, yPad, pill.x, yPad, { t: t + .68, d: .2, name: 'PAD', unit: '', micro: true, at: 'after' });
    dim(286, rows[4].y, 286, rows[5].y, { t: t + .8, d: .3, name: 'PITCH', unit: '', micro: true });
    dim(sb.x, yW, sb.r, yW, { t: t + .9, d: .5, name: 'SIDEBAR', hi: true });
  }

  // ---- shot 3, the main column and its two options
  {
    const t = SHOT.cards.t0, col = box('#s0 .content'), main = box('#main'), lede = box('#s0 .lede'), h1 = box('#s0 h1'), A = box('#optA'), Bx = box('#optB'), tile = box('#optA .oi'), radio = box('#optA .radio'), btn = box('#s0 .btn');
    const tA = drawnBy('#optA') ?? t + 1.3, tB = drawnBy('#optB') ?? t + 1.7, tBtn = drawnBy('#s0 .btn') ?? t + 2.2;
    // the column's edges and its centre, carried the height of the page
    guide(col.x, main.y + 10, col.x, main.b - 10, t + .05, 1.1);
    guide(col.r, main.y + 10, col.r, main.b - 10, t + .1, 1.1);
    guide(col.cx, main.y + 10, col.cx, main.b - 10, t + .15, 1.1, 'ctr');
    dim(col.x, lede.b + 16, col.r, lede.b + 16, { t: t + .4, d: .5, name: 'COLUMN', at: 'above-end' });
    dim(main.x, lede.b + 16, col.x, lede.b + 16, { t: t + .62, d: .35, name: 'MARGIN', unit: '', at: 'above-end' });      // the page's margin beside the column
    // one chain of measures down the column's right side: every box and every gap, top to bottom
    const cx = col.r + 18, ys = [lede.b, A.y, A.b, Bx.y, Bx.b, btn.y, btn.b];
    ext(ys.map(y => `M${col.r + 4} ${y}H${cx + 6}`).join(''), t + .5);
    const chain = [[t + .55, .25, ''], [tA - .35, .45, 'CARD', true], [tA + .12, .15, 'GAP'], [tB - .35, .4, 'CARD'], [tBtn - .32, .2, ''], [tBtn - .18, .2, 'BUTTON']];
    chain.forEach(([at, d, name, hi], i) => dim(cx, ys[i], cx, ys[i + 1], { t: at, d, name, hi, unit: hi ? 'PX' : '' }));
    note([[col.r + 6, h1.cy], [cx + 3, h1.cy]], ['H1 28/36', 'SANS 600'], { t: t + .3, d: .15 });
    cell(h1, t + .18); cell(lede, t + .28);                                        // the lines of type the bars stand for
    cell(box('#optA .ot'), tA - .25); cell(box('#optB .ot'), tB - .25);
    for (const [sel, at] of [['#optA .radio', tA - .05], ['#optB .radio', tB - .05]]) { const c = box(sel); centre(c.cx, c.cy, at, 5); }
    // inside the first option: its padding, hatched; its icon tile; its radio
    const r = 12;
    hatch(`M${tile.x} ${A.y}H${A.x + r}a${r} ${r} 0 0 0 ${-r} ${r}V${A.b - r}a${r} ${r} 0 0 0 ${r} ${r}H${tile.x}Z`, A.x, A.y, tile.x - A.x, A.h, true, tA - .3, .4);
    note([[tile.x, tile.cy], [A.x - 22, tile.cy], [A.x - 28, tile.cy]], [`ICON TILE ${fig(tile.w, 1)} · R8`, `PAD ${fig(tile.x - A.x, 1)}`], { t: tA - .12, anchor: 'end' });
    dim(radio.x, radio.b + 9, radio.r, radio.b + 9, { t: tA - .02, d: .2, unit: '', micro: true, at: 'below' });
    hatch(`M${A.x} ${A.b}H${A.r}V${Bx.y}H${A.x}Z`, A.x, A.b, A.w, Bx.y - A.b, false, tA + .1, .45);      // the gap between the two options
    const fx0 = A.x - 196, fy0 = A.b - 24;
    type(gOver, { class: 'lab', x: fx0, y: fy0 }, `OPTIONS = ${fig(A.h, 1)} + ${fig(Bx.y - A.b, 1)} + ${fig(Bx.h, 1)}`, tB - .1, .3);
    type(gOver, { class: 'lab sub', x: fx0, y: fy0 + 17 }, `= ${fig(Bx.b - A.y, 1)}PX · 2 OPTIONS`, tB + .2, .22);
  }
  tw(svg, { opacity: [1, 0] }, T_R + RISE.page, RISE.pageLen * .6, E.io);      // the measures stay under the hovering UI, and go as the page arrives
}

// ---------------------------------------------------------------- the wireframe as a floating drawing (HUD)
// The user, 2026-11-20, with a still of white linework floating over a glossy grey floor: "can u try making the
// wireframe like this ... look very carefully at the details". What that picture is made of, and where each part is
// here:
//   the floor        a ground that runs from near black on the left to a pale grey on the right (#floor, in #view; it
//                    goes as the page arrives, and the film's own backdrop is under it). Only with ?floor=1: the
//                    user kept the film's purple backdrop, so the drawing floats over that
//   floating lines   the linework stands above the floor and is mirrored in it: a soft copy of it lies a little
//                    further down the frame. The copies are live (<use>) and sit under the window's plane, the small
//                    marks' deeper and softer than the linework's, as marks that stand higher would be (#refl1, #refl2)
//   dotted lines     construction lines of fine dots lie on the floor itself, under the main edges and running on far
//                    beyond them, with a few lines of larger dots further out (#fdots, at the floor's own depth)
//   two weights      hairlines, and a heavy weight kept for brackets, for part of each shot's own measure and for
//                    part of a ring
//   small marks      squares that count, capsules, ticks, crosses, little squares where a leader starts, tiny labels
//   words as dashes  a line of text is a row of dashes, one for each word (buildWire)
//   dust             specks of light hang in the air at different depths, the near ones large and soft (#dust)
// Every figure is still read from the real page. The measures and notes are the blueprint's own, at the same moments.
let HUDL = null;      // the look's layers
function hudLayers() {
  const NS = 'http://www.w3.org/2000/svg';
  const floor = document.createElement('div'); floor.id = 'floor'; viewbg.after(floor);
  if (!HUDC.floor) floor.style.visibility = 'hidden';      // the film's own backdrop shows; ?floor=1 lays the grey floor over it
  const lay = id => { const d = document.createElement('div'); d.id = id; d.className = 'hudlay'; world.before(d); return d; };
  const r2 = lay('refl2'), r1 = lay('refl1'), fl = lay('fdots'), gl = lay('glow');
  const svgIn = host => { const s = document.createElementNS(NS, 'svg'); s.setAttribute('width', VW); s.setAttribute('height', HT); s.setAttribute('viewBox', `0 0 ${VW} ${HT}`); host.appendChild(s); return s; };
  r1.style.opacity = HUDC.a[0]; r2.style.opacity = HUDC.a[1]; gl.style.opacity = HUDC.glow[2];
  HUDL = { floor, r1, r2, fl, gl, s1: svgIn(r1), s2: svgIn(r2), sf: svgIn(fl), sg: svgIn(gl) };
  return HUDL;
}
// a live copy of a group of the drawing, for a mirror image: it does whatever the group does
function mirror(svg, id, dy = 0) { const u = document.createElementNS(svg.namespaceURI, 'use'); u.setAttribute('href', '#' + id); if (dy) u.setAttribute('y', dy); svg.appendChild(u); return u; }
// The layers follow the camera: each carries its transform and its own depth under the window's plane.
function hudCam(p) {
  if (!HUDL) return;
  const lw = LINE * HUDC.bold * (1 + .45 * Math.sin((p.rx || 0) * DEG)) / p.s, css = poseCss(p);
  const set = (el, z, k, blur) => {
    el.style.transform = p.square ? css : `${css} translateZ(${z}px)`;
    el.style.setProperty('--lw', lw * k);
    if (blur != null) el.style.filter = `blur(${(blur / p.s).toFixed(2)}px)`;
  };
  set(HUDL.r1, -2 * HUDC.h, HUDC.gain[0], HUDC.blur[0]);
  set(HUDL.r2, -2 * (HUDC.h + HUDC.g), HUDC.gain[1], HUDC.blur[1]);
  set(HUDL.fl, -HUDC.h, 1);
  set(HUDL.gl, 0, HUDC.glow[1], HUDC.glow[0]);      // the heavy strokes' light, in the window's own plane
}
function buildHud(items) {
  const NS = 'http://www.w3.org/2000/svg', L = hudLayers(), F = HUDC.far, svg = document.createElementNS(NS, 'svg');
  // The marks have an svg of their own, #hud, and every rule that styles them names a class and nothing else. A
  // mirror image is a <use> copy, and a copy is styled inside its own tree: a rule that names an ancestor (as
  // the blueprint's `#bp .dl` does) never reaches it, and an unstyled copy is painted black.
  svg.id = 'hud'; $('#bp').after(svg);
  svg.setAttribute('width', VW); svg.setAttribute('height', HT); svg.setAttribute('viewBox', `0 0 ${VW} ${HT}`);
  const mk = (tag, attrs, parent, text) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    parent.appendChild(e); return e;
  };
  const fdefs = mk('defs', {}, L.sf), gFloor = mk('g', {}, L.sf);
  const gUnder = mk('g', { class: 'under', id: 'hudUnder' }, svg), gOver = mk('g', { class: 'over', id: 'hudOver' }, svg);
  const gHeavy = mk('g', { id: 'hudHeavy' }, gOver);      // the heavy strokes together, so that a soft copy of them can light them
  mk('g', { class: 'trails', id: 'hudTrails' }, svg);      // the lights that lead the strokes drawn with draw()

  // ---- how pieces come in
  const fade = (el, t, d = .25) => { tw(el, { opacity: [0, 1] }, t, d, E.out); return el; };
  const ink = (el, t, d = .4, ease = E.io) => {      // a stroke drawn from its start, without a light
    const len = el.getTotalLength();
    el.style.strokeDasharray = `${len} ${len + 2}`;
    tw(el, { dash: [len, 0] }, t, d, ease); tw(el, { opacity: [0, 1] }, t, 0);
    return el;
  };
  const fig = (v, of) => (Number.isInteger(Math.round(of * 10) / 10) ? String(Math.round(v)) : v.toFixed(1));   // within a twentieth of a whole number (as a measure is under a browser's zoom) is that number
  const count = (parent, attrs, name, value, unit, t, d) => {      // a figure that counts up to its value while its line grows
    const tx = mk('text', attrs, parent);
    fx(tx, t, d, p => { tx.textContent = `${name ? name + ' ' : ''}${fig(value * p, value)}${unit}`; }, E.out);
    return fade(tx, t, .15);
  };
  const type = (parent, attrs, str, t, d) => {      // a line of text typed in
    const tx = mk('text', attrs, parent);
    fx(tx, t, d, p => { tx.textContent = str.slice(0, Math.round(p * str.length)); });
    return fade(tx, t, .05);
  };

  // ---- the pieces
  // A line of dots on the floor, level or upright, through (x, y) and running on `far` beyond the window both ways.
  // It grows out of (x, y): 1500px either way over d, which is all a shot can see of it, and then the rest.
  let clips = 0;
  const floorLine = (x, y, upright, t, d = 1, cls = 'dt') => {
    const p = mk('path', { class: cls, d: upright ? `M${x} ${-F}V${HT + F}` : `M${-F} ${y}H${VW + F}` }, gFloor);
    const id = `hfc${++clips}`, r = mk('rect', upright ? { x: x - 8, y, width: 16, height: 0 } : { x, y: y - 8, width: 0, height: 16 }, mk('clipPath', { id }, fdefs));
    p.setAttribute('clip-path', `url(#${id})`);
    fx(r, t, d, q => {
      const a = q >= 1 ? 2 * F + VW : 1500 * q;
      if (upright) { r.setAttribute('y', y - a); r.setAttribute('height', 2 * a); } else { r.setAttribute('x', x - a); r.setAttribute('width', 2 * a); }
    }, E.out);
    return p;
  };
  const thin = (d, t, dur = .22) => ink(mk('path', { class: 'h-hl h-thin', d }, gUnder), t, dur, E.out);      // extension lines and the like
  // A dimension: a hairline between two ticks beside what it measures, and its figure. o: t (when), d (how long it
  // grows), name, value (the span, unless given), unit, hi (the shot's own measure: its first third is drawn in the
  // heavy weight, led by a light), micro (small), at (where the figure goes, as in the blueprint)
  function dim(x1, y1, x2, y2, o) {
    const up = x1 === x2, c = o.micro ? 2.6 : 4.2, d = o.d ?? .4;
    const g = mk('g', { class: 'dim' + (o.hi ? ' hi' : '') + (o.micro ? ' mi' : '') }, gOver);
    const cap = (x, y) => mk('path', { class: 'h-hl', d: up ? `M${x - c} ${y}H${x + c}` : `M${x} ${y - c}V${y + c}` }, g);
    fade(cap(x1, y1), o.t, .08);
    ink(mk('path', { class: 'h-hl', d: `M${x1} ${y1}L${x2} ${y2}` }, g), o.t, d);
    if (o.hi) draw(mk('path', { class: 'h-hv', d: `M${x1} ${y1}L${x1 + (x2 - x1) * .34} ${y1 + (y2 - y1) * .34}` }, gHeavy), o.t, d * .8);
    fade(cap(x2, y2), o.t + d - .06, .1);
    const value = o.value ?? Math.abs(up ? y2 - y1 : x2 - x1), unit = o.unit ?? 'PX', fs = o.micro ? 8 : 10, at = o.at || (up ? 'right' : 'above');
    const pos = {
      above: { x: x1, y: y1 - c - 4.5, 'text-anchor': 'start' }, 'above-end': { x: x2, y: y1 - c - 4.5, 'text-anchor': 'end' },
      below: { x: (x1 + x2) / 2, y: y1 + c + fs, 'text-anchor': 'middle' }, after: { x: x2 + 6, y: y1 + fs * .34, 'text-anchor': 'start' },
      right: { x: x1 + c + 5, y: (y1 + y2) / 2 + fs * .34, 'text-anchor': 'start' }, left: { x: x1 - c - 5, y: (y1 + y2) / 2 + fs * .34, 'text-anchor': 'end' },
    }[at];
    count(g, { class: 'h-lab' + (o.hi ? ' h-hi' : '') + (o.micro ? ' h-mi' : ''), ...pos }, o.name, value, unit, o.t + .04, d);
    return g;
  }
  // a note on a leader, which starts at a little square on a point of the drawing: pts end where the note begins
  function note(pts, lines, o) {
    const g = mk('g', { class: 'note' }, gOver), [x0, y0] = pts[0], [xe, ye] = pts[pts.length - 1], d = o.d ?? .3, end = o.anchor === 'end', s = 4.4;
    fade(mk('rect', { class: 'h-sqo', x: x0 - s / 2, y: y0 - s / 2, width: s, height: s }, g), o.t, .08);
    ink(mk('path', { class: 'h-hl h-thin', d: 'M' + pts.map(p => p.join(' ')).join('L') }, g), o.t, d);
    lines.forEach((str, i) => fade(mk('text', { class: i ? 'h-lab h-sub' : 'h-lab', x: xe + (end ? -6 : 6), y: ye + 3.4 + i * 12.5, 'text-anchor': end ? 'end' : 'start' }, g, str), o.t + d * .7 + i * .09, .25));
    return g;
  }
  const label = (x, y, str, t, o = {}) => fade(mk('text', { class: 'h-lab' + (o.cls ? ' h-' + o.cls : ''), x, y, 'text-anchor': o.anchor || 'start' }, gOver, str), t, o.d ?? .25);
  const cell = (b, t, rx = 0) => fade(mk('rect', { class: 'h-cell', x: b.x, y: b.y, width: b.w, height: b.h, rx }, gUnder), t, .3);      // the box a row or a block of text takes up
  const cross = (x, y, t, r = 3.4, diag = true) => fade(mk('path', { class: 'h-hl', d: diag ? `M${x - r} ${y - r}L${x + r} ${y + r}M${x + r} ${y - r}L${x - r} ${y + r}` : `M${x - r} ${y}H${x + r}M${x} ${y - r}V${y + r}` }, gOver), t, .2);
  // a corner bracket in the heavy weight: its corner at (x, y), its arms ax along x and ay along y
  const bracket = (x, y, ax, ay, t, d = .34) => { const p = mk('path', { class: 'h-hv', d: `M${x + ax} ${y}H${x}V${y + ay}` }, gHeavy); draw(p, t, d); return p; };
  // part of a ring about (cx, cy): from a0 to a1, in degrees clockwise from twelve o'clock
  const arc = (cx, cy, r, a0, a1, cls, t, d = .4) => {
    const pt = a => `${(cx + r * Math.sin(a * DEG)).toFixed(2)} ${(cy - r * Math.cos(a * DEG)).toFixed(2)}`;
    const p = mk('path', { class: cls, d: `M${pt(a0)}A${r} ${r} 0 ${Math.abs(a1 - a0) > 180 ? 1 : 0} ${a1 > a0 ? 1 : 0} ${pt(a1)}` }, cls === 'h-hv' ? gHeavy : gOver);
    if (cls === 'h-hv') draw(p, t, d); else ink(p, t, d);
    return p;
  };
  // a row of small squares that counts: the first `on` filled, the rest hollow
  const squares = (x, y, on, n, t, s = 4.4, gap = 3.2) => { for (let i = 0; i < n; i++) fade(mk('rect', { class: i < on ? 'h-sq' : 'h-sqo', x: x + i * (s + gap), y: y - s / 2, width: s, height: s }, gOver), t + i * .035, .1); };
  // a row of dashes of different lengths, and a row of hollow capsules
  const dashes = (x, y, lens, t, h = 2.6, gap = 3.4) => { let cx = x; lens.forEach((w, i) => { fade(mk('rect', { class: 'h-sq', x: cx, y: y - h / 2, width: w, height: h, rx: h * .3 }, gOver), t + i * .04, .1); cx += w + gap; }); };
  const capsules = (x, y, ws, t, h = 6, gap = 4.5) => { let cx = x; ws.forEach((w, i) => { fade(mk('rect', { class: 'h-cap', x: cx, y: y - h / 2, width: w, height: h, rx: 1.6 }, gOver), t + i * .05, .14); cx += w + gap; }); };
  // short ticks standing on a level line at y, the third one longer
  const ticks = (x, y, n, t, gap = 4.5, len = 4) => fade(mk('path', { class: 'h-hl h-thin', d: Array.from({ length: n }, (_, i) => `M${x + i * gap} ${y}v${-(i === 2 ? len * 1.7 : len)}`).join('') }, gOver), t, .2);
  const box = sel => { const r = rect($(sel)); return { x: r.x, y: r.y + CH, w: r.w, h: r.h, r: r.x + r.w, b: r.y + CH + r.h, cx: r.x + r.w / 2, cy: r.y + CH + r.h / 2 }; };
  const drawnBy = sel => { const it = items.find(i => i.src === $(sel) && i.e._ph); return it ? it.e._ph[0].t0 + it.e._ph[0].dur : null; };   // when the wireframe has finished drawing a box

  // ---- shot 1, the browser's chrome
  {
    const t = SHOT.bar.t0, TAB0 = 140, TAB1 = 438, yd = -26, k = v => v * BAR_PACE;   // k: these keep step with the bar's own drawing
    CARRY = { c: SHOT.bar.t1, r: SHOT.bar.stretch / SHOT.side.stretch };              // and with its pace past its cut
    // the floor: under the window's top and left edges, the rows of its buttons and of its toolbar, the tab's two
    // sides, and a line of larger dots further out on each side
    floorLine(0, 0, false, t + k(.06), k(.9)); floorLine(0, 0, true, t + k(.06), k(.9));
    floorLine(60, 23, false, t + k(.4), k(.8)); floorLine(120, 79, false, t + k(.5), k(.8));
    floorLine(TAB0, 0, true, t + k(.6), k(.7)); floorLine(TAB1, 0, true, t + k(.64), k(.7));
    floorLine(-150, -150, false, t + k(.02), k(1), 'dT'); floorLine(-150, -150, true, t + k(.02), k(1), 'dT');
    thin(`M-4 0H-36M-4 ${TAB}H-36M-4 ${CH}H-36`, t + k(.46));
    dim(-30, 0, -30, TAB, { t: t + k(.5), d: k(.3), unit: '', at: 'left' });
    dim(-30, TAB, -30, CH, { t: t + k(.58), d: k(.3), unit: '', at: 'left' });
    // the tab: the shot's own measure
    thin(`M${TAB0} -4V${yd - 6}M${TAB1} -4V${yd - 6}`, t + k(.6));
    dim(TAB0, yd, TAB1, yd, { t: t + k(.66), d: k(.46), name: 'TAB', hi: true });
    label(TAB1 + 9, yd + 3, `X: ${TAB1}.0`, t + k(1.08), { cls: 'mi' });
    dim(DOTS[0], 38, DOTS[1], 38, { t: t + k(.8), d: k(.25), value: DOTS[1] - DOTS[0], unit: '', micro: true, at: 'after' });
    dim(452, 56, 452, 102, { t: t + k(.98), d: k(.25), unit: '', micro: true });
    // off the window's corner: a bracket, and in it a little window with the window's own size
    bracket(-56, -50, 40, 40, t + k(.14), k(.36));
    fade(mk('path', { class: 'h-hl h-thin', d: 'M-43 -38h11v8h-11zM-43 -35.4h11' }, gOver), t + k(.3), .2);
    label(-27, -30.6, `${VW} × ${HT}`, t + k(.34), { cls: 'mi' });
    ticks(604, 0, 4, t + k(.9));                                   // on the window's top edge
    capsules(TAB1 + 66, 23, [44, 44, 22], t + k(.96));            // where more tabs would stand
    CARRY = null;
  }

  // ---- shot 2, the sidebar
  {
    const t = SHOT.side.t0, sb = box('#sidebar'), pill = box('#pill'), stepEls = $$('.step'), rows = stepEls.map(e => rect(e)).map(r => ({ y: r.y + CH, b: r.y + CH + r.h }));
    const last = rows[rows.length - 1], yPad = last.b + 15, yW = last.b + 50;
    const icon = e => { const ic = rect(e.querySelector('.ico')); return { x: ic.x + ic.w / 2, y: ic.y + CH + ic.h / 2 }; }, ic0 = icon(stepEls[0]);
    // the floor: under the panel's two sides, the pill's top and bottom carried across, the column of icons, and a
    // line of larger dots out in the page
    floorLine(sb.r, pill.y, true, t + .08, 1); floorLine(sb.x, pill.y, true, t + .1, 1);
    floorLine(pill.x, pill.y, false, t + .2, .9); floorLine(pill.x, pill.b, false, t + .24, .9);
    floorLine(ic0.x, ic0.y, true, t + .3, .9);
    floorLine(sb.r + 150, pill.y, true, t + .04, 1, 'dT');
    stepEls.forEach((e, i) => {      // the rows the pill can sit in, and the middle of each row's icon
      const r = rect(e), c = icon(e);
      if (i) cell({ x: r.x, y: r.y + CH, w: r.w, h: r.h }, t + .2 + i * .1, 12);
      cross(c.x, c.y, t + .3 + i * .12, 2.6);
    });
    // the step the film is on: part of its icon's ring is picked out, with a second arc outside it
    arc(ic0.x, ic0.y, 9, 235, 315, 'h-hv', t + .34, .36);
    arc(ic0.x, ic0.y, 12.6, 315, 405, 'h-hl h-thin', t + .44, .36);
    thin(`M${pill.r + 4} ${pill.y}H${pill.r + 38}M${pill.r + 4} ${pill.b}H${pill.r + 38}`, t + .38);
    dim(pill.r + 32, pill.y, pill.r + 32, pill.b, { t: t + .42, d: .3, name: 'ROW' });
    note([[pill.r - 14, pill.y], [pill.r + 12, pill.y - 26], [pill.r + 20, pill.y - 26]], [`PILL ${fig(pill.w, 1)} × ${fig(pill.h, 1)}`, 'RADIUS 12'], { t: t + .55 });
    // the steps, counted: one of six
    squares(pill.r + 28, pill.b + 24, 1, STEPS.length, t + .62);
    label(pill.r + 28 + STEPS.length * 7.6 + 4, pill.b + 26.8, `STEP 01/0${STEPS.length}`, t + .7, { cls: 'mi' });
    dim(sb.x, yPad, pill.x, yPad, { t: t + .68, d: .2, name: 'PAD', unit: '', micro: true, at: 'after' });
    dim(286, rows[4].y, 286, rows[5].y, { t: t + .8, d: .3, name: 'PITCH', unit: '', micro: true });
    dim(sb.x, yW, sb.r, yW, { t: t + .9, d: .5, name: 'SIDEBAR', hi: true });
    // out in the page beside the panel's top: a bracket, and in it a little list with the panel's own size
    bracket(sb.r + 22, sb.y + 16, 40, 40, t + .16, .36);
    fade(mk('path', { class: 'h-hl h-thin', d: `M${sb.r + 35} ${sb.y + 28}h10M${sb.r + 35} ${sb.y + 31.4}h10M${sb.r + 35} ${sb.y + 34.8}h6.5` }, gOver), t + .32, .2);
    label(sb.r + 51, sb.y + 34.6, `${fig(sb.w, 1)} × ${fig(sb.h, 1)}`, t + .36, { cls: 'mi' });
  }

  // ---- shot 3, the main column and its two options
  {
    const t = SHOT.cards.t0, col = box('#s0 .content'), main = box('#main'), lede = box('#s0 .lede'), h1 = box('#s0 h1'), A = box('#optA'), Bx = box('#optB'), tile = box('#optA .oi'), radio = box('#optA .radio'), radioB = box('#optB .radio'), btn = box('#s0 .btn'), logo = box('#s0 .logo');
    const tA = drawnBy('#optA') ?? t + 1.3, tB = drawnBy('#optB') ?? t + 1.7, tBtn = drawnBy('#s0 .btn') ?? t + 2.2;
    // the floor: under the column's two edges and its middle, carried the length of the page; the first option's top
    // and the second one's foot, carried across it; and lines of larger dots beside and below
    floorLine(col.x, A.y, true, t + .05, 1.1); floorLine(col.r, A.y, true, t + .1, 1.1); floorLine(col.cx, A.y, true, t + .15, 1.1);
    floorLine(col.cx, A.y, false, tA - .3, .9); floorLine(col.cx, Bx.b, false, tB - .2, .9);
    floorLine(col.r + 150, A.y, true, t + .02, 1.1, 'dT'); floorLine(col.cx, btn.b + 96, false, t + .3, 1.1, 'dT');
    dim(col.x, lede.b + 16, col.r, lede.b + 16, { t: t + .4, d: .5, name: 'COLUMN', at: 'above-end' });
    dim(main.x, lede.b + 16, col.x, lede.b + 16, { t: t + .62, d: .35, name: 'MARGIN', unit: '', at: 'above-end' });      // the page's margin beside the column
    // one chain of measures down the column's right side: every box and every gap, top to bottom
    const cx = col.r + 18, ys = [lede.b, A.y, A.b, Bx.y, Bx.b, btn.y, btn.b];
    thin(ys.map(y => `M${col.r + 4} ${y}H${cx + 6}`).join(''), t + .5);
    const chain = [[t + .55, .25, ''], [tA - .35, .45, 'CARD', true], [tA + .12, .15, 'GAP'], [tB - .35, .4, 'CARD'], [tBtn - .32, .2, ''], [tBtn - .18, .2, 'BUTTON']];
    chain.forEach(([at, d, name, hi], i) => dim(cx, ys[i], cx, ys[i + 1], { t: at, d, name, hi, unit: hi ? 'PX' : '' }));
    note([[col.r + 6, h1.cy], [cx + 3, h1.cy]], ['H1 28/36', 'SANS 600'], { t: t + .3, d: .15 });
    cell(h1, t + .18); cell(lede, t + .28);                                        // the lines of type the dashes stand for
    cell(box('#optA .ot'), tA - .25); cell(box('#optB .ot'), tB - .25);
    // the two radios: a cross at each one's middle, and part of the first one's ring picked out
    cross(radio.cx, radio.cy, tA - .05, 2.6); cross(radioB.cx, radioB.cy, tB - .05, 2.6);
    arc(radio.cx, radio.cy, radio.w / 2 - .5, 235, 315, 'h-hv', tA, .36);
    arc(radio.cx, radio.cy, radio.w / 2 + 3.2, 315, 405, 'h-hl h-thin', tA + .1, .36);
    note([[tile.x, tile.cy], [A.x - 22, tile.cy], [A.x - 28, tile.cy]], [`ICON TILE ${fig(tile.w, 1)} · R8`, `PAD ${fig(tile.x - A.x, 1)}`], { t: tA - .12, anchor: 'end' });
    dim(radio.x, radio.b + 9, radio.r, radio.b + 9, { t: tA - .02, d: .2, unit: '', micro: true, at: 'below' });
    const fx0 = A.x - 196, fy0 = A.b - 24;
    type(gOver, { class: 'h-lab', x: fx0, y: fy0 }, `OPTIONS = ${fig(A.h, 1)} + ${fig(Bx.y - A.b, 1)} + ${fig(Bx.h, 1)}`, tB - .1, .3);
    type(gOver, { class: 'h-lab h-sub', x: fx0, y: fy0 + 13 }, `= ${fig(Bx.b - A.y, 1)}PX · 2 OPTIONS`, tB + .2, .22);
    // the two options counted, neither picked yet
    squares(fx0, fy0 + 27, 0, 2, tB + .3);
    label(fx0 + 20, fy0 + 29.8, 'PICKED 0/2', tB + .34, { cls: 'mi' });
    // brackets off two of the column's corners: above its logo, and below its button with a row of dashes
    bracket(col.x - 22, logo.y - 20, 40, 40, t + .22, .36);
    bracket(col.x - 22, btn.b + 24, 40, -40, tBtn - .1, .36);
    dashes(col.x + 30, btn.b + 24, [12, 4, 4, 18, 7, 4], tBtn + .05);
  }
  // the mirror images: the linework's (the browser, the page, the lights that lead their strokes), and the marks'
  const ids = [['#chrome .lines', 'chromeLines'], ['#chrome .trails', 'chromeTrails'], ['#wire .bars', 'wireBars'], ['#wire .lines', 'wireLines'], ['#wire .trails', 'wireTrails']];
  for (const [sel, id] of ids) $(sel).id = id;
  for (const id of ['chromeLines', 'dots', 'lock', 'chromeTrails']) mirror(L.s1, id);
  for (const id of ['wireBars', 'wireLines', 'wireTrails']) mirror(L.s1, id, CH);
  for (const id of ['hudOver', 'hudTrails']) mirror(L.s2, id);
  mirror(L.sg, 'hudHeavy');
  // the browser's own words (the tab's title and mark, the link) are not part of the drawing's svg: a copy of them
  // lies in the linework's mirror image and is kept in step
  const ct = $('#ctext').cloneNode(true); ct.removeAttribute('id'); ct.className = 'ctext';
  for (const e of ct.querySelectorAll('[id]')) { e.dataset.of = e.id; e.removeAttribute('id'); }
  L.r1.appendChild(ct);
  const twin = id => [$('#' + id), ct.querySelector(`[data-of="${id}"]`)], pairs = ['fav', 'ttl', 'utx'].map(twin);
  fx('hudtext', 0, 0, () => { for (const [a, b] of pairs) { b.style.opacity = a.style.opacity; if (a.id === 'utx' && b.textContent !== a.textContent) b.textContent = a.textContent; } });
  ct.querySelector('[data-of="ucar"]').style.opacity = 0;
  // All of it goes as the page arrives: the marks first, as the blueprint's did, then the floor with the linework.
  const tOut = T_R + RISE.page, all = [L.floor, L.r1, L.r2, L.fl, L.gl];
  tw(svg, { opacity: [1, 0] }, tOut, RISE.pageLen * .6, E.io);
  tw(L.r2, { opacity: [HUDC.a[1], 0] }, tOut, RISE.pageLen * .6, E.io);
  tw(L.gl, { opacity: [HUDC.glow[2], 0] }, tOut, RISE.pageLen * .6, E.io);
  tw(L.r1, { opacity: [HUDC.a[0], 0] }, tOut, RISE.pageLen, E.io);
  // The floor's dotted lines go by their own groups, not by their layer. The lines run thousands of px beyond the
  // frame, and a layer that large with an opacity under 1 has to be drawn to a surface of its own first: in a page
  // shown small (the dial panel fits the clip with the browser's zoom) that surface is dropped, and the lines were
  // gone in the one frame their fade began (the user, 2026-12-01, of the panel: "the wireframe a little glitches ...
  // as popup component come in and land"). Inside the svg the fade is the drawing's own and nothing is dropped.
  for (const g of L.sf.children) if (g.tagName.toLowerCase() !== 'defs') tw(g, { opacity: [1, 0] }, tOut, RISE.pageLen, E.io);
  tw(L.floor, { opacity: [1, 0] }, tOut, RISE.pageLen, E.io);
  fx('hudoff', 0, 0, (q, t) => { const off = t > tOut + RISE.pageLen + .02 ? 'none' : ''; for (const el of all) el.style.display = off; });
}
// Dust: specks of light that hang in the air over the drawing, most of them low and fine, a few near the camera and
// so large and soft. Each has a place over the window and a height, and drifts very slowly; the camera's own move
// passes the near ones faster than the far ones.
function buildDust() {
  const host = document.createElement('div'); host.id = 'dust';
  if (lenses[0]) lenses[0].before(host); else view.appendChild(host);
  const ps = [];
  for (let i = 0; i < HUDC.dust; i++) {
    const r = k => hsh(i + 1, k, 7.3), z = 6 + Math.pow(r(3), 1.7) * 330;
    const soft = Math.max(0, (z - 46) / 290), rad = 1.3 + r(4) * 1.7 + soft * 13, a = (.6 + .4 * r(5)) / (1 + soft * soft * 12);
    const el = document.createElement('i');
    el.style.cssText = `width:${(2 * rad).toFixed(1)}px;height:${(2 * rad).toFixed(1)}px;margin:${(-rad).toFixed(1)}px 0 0 ${(-rad).toFixed(1)}px;opacity:${a.toFixed(3)};` +
      (soft > .06 ? `background:radial-gradient(circle,#fff 0,rgb(255 255 255 / .8) ${(62 - 44 * soft).toFixed(0)}%,rgb(255 255 255 / 0) 100%)` : 'background:#fff');
    host.appendChild(el);
    ps.push({ el, x: -260 + r(1) * (VW + 520), y: -200 + r(2) * (HT + 360), z, vx: (r(6) - .5) * 7, vy: (r(7) - .5) * 5, ph: r(8) * 6.283 });
  }
  fx('dust', 0, 0, (q, t) => {
    const p = POSE_FIXED || poseAt(t), tr = toReal(t);
    for (const d of ps) { const s = project3(p, d.x + d.vx * tr, d.y + d.vy * tr, d.z + 6 * Math.sin(tr * .5 + d.ph)); d.el.style.transform = `translate(${s.x.toFixed(2)}px,${s.y.toFixed(2)}px)`; }
  });
  const tOut = T_R + RISE.page;
  tw(host, { opacity: [1, 0] }, tOut, RISE.pageLen, E.io);
  fx('dustoff', 0, 0, (q, t) => { host.style.display = t > tOut + RISE.pageLen + .02 ? 'none' : ''; });
}

// the page wireframe draws in; its last line lands at about 3.95s in both cuts
const T_W = T_PB + .45, D_W = .9;
// How the wireframe turns into the UI. The default, 'build', has the real components animate into their wireframe slots.
// Earlier takes are kept behind ?reveal=: 'wave' (a wave of digits rising up the frame), 'pulse' (a ring of digits
// spreading from the middle) and 'sweep' (a soft diagonal wipe).
const REVEAL = Q.get('reveal') || 'build';
// The build-in starts straight after the last wireframe line finishes, with no hold in between: at 4s in the 3:4
// cut, and in the 16:9 cut as soon as the lines have concluded in its final square-on view.
const T_R = ANGLES ? T_LINES + .05 : ({ build: 4.0, wave: 4.5 }[REVEAL] || 4.7), D_R = { wave: 1.65, pulse: 1.55 }[REVEAL] || 1.15;
// By default the film ends shortly after the UI is unveiled; ?full=1 carries on through the whole KYB flow.
const SHORT = !Q.has('full') && !FLAT, SHORT_LENGTH = 7, SHORT_HOLD = 1.5;   // the 16:9 cut ends SHORT_HOLD after the UI is in; the 3:4 cut at SHORT_LENGTH

function act2(items) {
  items.forEach(it => {
    const t0 = T_W + proj(it.x, it.y) * D_W;
    if (it.big) draw(it.e, T_W - .3, 1.0, E.io);
    else if (it.kind === 'bar') tw(it.e, { sx: [0, 1] }, t0 + .08, .4, E.out);
    else draw(it.e, t0, it.kind === 'box' ? .5 : .4, E.io);
  });
}

// Build-in. Once the wireframe is complete, the finished UI appears on top of it. In the 16:9 cut the UI's solid pieces
// (the logo tile, the two option cards and the button) come first, as slabs hovering straight above their wireframe
// outlines, each with its thickness and a shadow on the drawing below; then the page arrives under them while they
// settle into their places one after another (the 3:4 cut dissolves in place). Returns the time everything is in.
// (?stagger=1 brings back an earlier take: the window's surfaces first, then each component in turn.)
// RISE: `z` is the height a piece hovers at, `above` how much higher it starts, `sink` how far it drifts down while it
// hovers and `thick` its thickness, all in px along the window's normal, which the camera's scale does not enlarge (70
// is about 40 window px); `in` is a piece's fade, `gap` the delay from one piece to the next, `land` when the first one
// starts down, `down` how long that takes and `melt` how long its copy then takes to dissolve into the real component;
// the page fades in from `page` over `pageLen`.
const FADE_ALL = .6;
const px2 = v => v.toFixed(2) + 'px';
// A piece is a plate with a flat edge of one colour, like a piece raised in use (LIFT.pane). It was 15 thick, its edge
// shaded from light to dark, which read as rounded (the user: "i dont like how the edges are rounded here or on any
// popped ip componetn"), then 5, which showed too little of it ("give a little width/thickness to the popped up
// UIs"). It hovered at 70 and started 50 above that ("ui starts off too high off teh canvas, lower it a little").
// Then 9, with a border that read as wide and a face that let nothing through (the user, 2026-11-12, of two cards in
// the air: "mske these heights thicker , rduce width of border", and "make it more glass like too"). `face` is how
// much of its own colour each kind's face keeps in the air, `frost` how far (px of the frame) what shows through it is blurred,
// `chip` how much of theirs a card's tile and radio keep, `ring` the width (px) of the line round the face, and
// `edge` what each kind's edge is over the dark drawing: it
// lets more through than a pane over the white page does (GLASS), and its far rim catches light.
// The faces kept .6 of their colour (the button .7) and the edges .5 in the first take of this glass; the user, of a
// still of it: "make a little less translcuecnet jsut a little". They kept .7 (.78) and .57, and then, of a still
// of that: "keep the components translucent, but make it one shade whiter". They keep .75 (.82), and what shows
// through a face is lightened and loses a little of its colour (`bright`, `sat`), so the face is whiter and the
// drawing still shows through it.
// Then, of the film with the glass walls (2026-11-14): "popup components should be slightly a little more translucent
// jsut a little". Every raised piece's face, arriving or in use, keeps CLEARER less of its own colour than the
// numbers here and in GLASS say, and a pane's edge in use is as much less dense; an arriving piece's glass wall is
// thinned by the share a card's face loses (WALLG.clear). Over the dark drawing that shows as the drawing coming
// through the faces a shade more; over the white page there is nothing behind a white card to show, so there it is
// the navy buttons that change, a shade lighter. ?clearer=0 gives them as they were.
const CLEARER = qn('clearer', .06);
// The brand's button colour, and the tones of glass that go with it: every raised form of a button (the plate it
// arrives as, that plate's wall, the pane it stands on while in use) is drawn in shades of the button's own colour,
// so they change with it. The customer's button was a navy that reads as black, #171728; since 2026-11-15 it is the dark
// green of the payroll trial's button, #0b3d2e (the user, with that trial's stills: "for th ebutton in the video
// can u make it this green not black"). `off` is the button that cannot be pressed yet, a grey with a little of
// the colour in it, and the `...Off` tones are that button's glass. `sheen` and `line` are the shade toward an
// arriving plate's near corner and its hairline (styles.css, .rs-gl). ?button=navy is the film before.
const BUTTONS = {
  navy: { fill: '#171728', off: '#b8bec6', sheen: '0 8 60', line: '0 22 110', sheenOff: '20 30 60', lineOff: '60 72 96',
    glass: { tint: '0 0 14', edge: '0 0 10', side: '62 64 92', edgeLight: '156 160 190', edgeDark: '4 4 16', text: '0 0 8' },
    glassOff: { side: '176 186 202', edgeDark: '66 80 106', text: '20 30 54' },
    air: { side: '62 64 92', edgeDark: '150 156 190' }, airOff: '190 200 218',
    wall: { rim: '176 182 224', tones: ['160 166 210', '112 116 160', '64 66 100', '54 56 90', '90 94 138', '168 174 218'] },
    wallOff: ['240 243 250', '222 228 240', '188 197 215', '180 190 210', '204 212 228', '244 246 252'] },
  green: { fill: '#0b3d2e', off: '#b9c4bf', sheen: '0 36 24', line: '0 56 38', sheenOff: '20 44 36', lineOff: '60 84 74',
    glass: { tint: '0 12 8', edge: '0 10 6', side: '58 96 82', edgeLight: '156 192 178', edgeDark: '2 14 10', text: '0 8 5' },
    glassOff: { side: '176 190 186', edgeDark: '66 88 80', text: '20 40 32' },
    air: { side: '58 96 82', edgeDark: '150 190 176' }, airOff: '190 204 200',
    wall: { rim: '176 220 204', tones: ['160 206 188', '110 156 138', '58 100 84', '48 90 74', '88 134 116', '168 214 196'] },
    wallOff: ['240 246 246', '222 232 230', '188 202 200', '180 196 194', '204 216 214', '244 249 248'] },
};
const BUTTON = BUTTONS[Q.get('button')] || BUTTONS.green;
for (const [k, v] of [['--btn', BUTTON.fill], ['--btn-off', BUTTON.off], ['--btn-sheen', BUTTON.sheen], ['--btn-line', BUTTON.line],
  ['--btn-sheen-off', BUTTON.sheenOff], ['--btn-line-off', BUTTON.lineOff]]) rs.setProperty(k, v);
// What a button's colour gives its raised forms: the pane it stands on while in use (GLASS), and the wall and the
// edge of the plate it arrives as (WALLG, RISE.edge). A piece of kind `ink` takes the navy's whatever the button's
// colour: the customer's logo tile, which is that dark and arrives with the cards and the button.
const buttonGlass = b => ({ face: .84 - CLEARER, tint: [b.glass.tint, .1], gloss: [.2, .06], lit: ['255 255 255', .24], dim: .04, rim: .4, edge: [b.glass.edge, .6],
  side: [b.glass.side, .86 - CLEARER], edgeLight: [b.glass.edgeLight, .9], edgeDark: [b.glass.edgeDark, .8], text: [b.glass.text, .5] });
const buttonWall = b => ({ rim: [b.wall.rim, .7], tones: [[0, .9], [.1, .84], [.3, .74], [.62, .7], [.84, .76], [1, .84]].map(([u, a], i) => [u, b.wall.tones[i], a]) });
const buttonAir = b => ({ side: [b.air.side, .8], edgeDark: [b.air.edgeDark, .5] });
// WALL3D: an arriving piece's thickness is a wall that drops straight down from its face (see facePts). The slab is
// then 26 thick where it was 18: a true wall shows less of itself to this camera than the band drawn in the face's
// own plane did, and at 26 it is as plain to see as that band was.
const WALL3D = qn('wall3d', 1) > 0;
const RISE = { z: qn('risez', 56), above: qn('riseabove', 30), sink: 8, thick: qn('risethick', WALL3D ? 26 : 18),
  face: { card: qn('riseface', .75 - CLEARER), blue: .8 - CLEARER, ink: .8 - CLEARER, dis: qn('risefaced', .82 - CLEARER) }, chip: qn('risechip', .5), frost: qn('risefrost', 5), bright: qn('risebright', 1.3), sat: qn('risesat', .85), ring: qn('risering', .5),
  edge: { card: { side: ['216 229 250', qn('airside', .57)], edgeDark: ['255 255 255', qn('airrim', .42)] },
    dis: { side: [BUTTON.airOff, qn('airside', .57) + .05], edgeDark: ['255 255 255', qn('airrim', .42) * .8] },
    blue: buttonAir(BUTTON), ink: buttonAir(BUTTONS.navy) },
  in: .3, gap: .06, land: qn('riseland', .78 + DECODE_MORE), down: .46, melt: .15, page: qn('risepage', .72 + DECODE_MORE), pageLen: qn('pagelen', .48) };
// the finished page coming in, where the clip's own seconds put it (?pageat). It never comes in before every glass
// piece has set off and risen (?pageafter s after the last one sets off, the time a piece takes to rise in): a piece
// that set off later faded in over a page already arriving, and the hovering copy and the page's own beneath it read
// as one piece shown twice (the user, 2026-12-01, of a timeline with the last pieces moved past the page: "why does it
// glitch when i play it", then "cant u fix this so that it doesnt experience issues in the editor"). The dial panel
// moves its page row the same way, so what it shows and what the page draws agree.
{
  let at = qn('pageat', toReal(T_R + RISE.page) - CLIP.start);
  const lastOff = Math.max(-Infinity, ...[...Q.keys()].filter(k => /^glass\d+at$/.test(k)).map(k => Math.max(0, +Q.get(k))).filter(Number.isFinite));
  const need = lastOff + qn('pageafter', RISE.in);
  if (Q.has('pageat') || need > at) { at = Math.max(at, need); RISE.page = toAuthored(CLIP.start + at) - T_R; }
  BEATS.page = { at: toReal(T_R + RISE.page) - CLIP.start, duration: toReal(T_R + RISE.page + RISE.pageLen) - toReal(T_R + RISE.page) };
}
// How the hovering pieces come in. They faded in; now each comes in as a cipher of numbers in its own shape, lying on
// its face, and a front crosses it from its left edge, leaving the piece itself behind (the user, 2026-11-14: "when the
// components fade in can u try using a decrypt reaveall with numbers on it , some position and timeing", with the
// Decrypt Reveal component of canvasui.dev). What is taken from that component: a grid of glyphs (its cells are 10 px
// tall, ours 12, the film being looked at smaller than a page),
// each the colour of what it stands for; a share of them (`scramble`) picking a new number `speed` times a second; and
// at the front (`band` of the piece's width to either side of it) every glyph churning, three and a half times as
// fast, brighter (`glow`) and tinted with the cipher's colour (`tint`), while the piece behind the front is whole and
// ahead of it shows only faintly (`pass`). Ours has numbers only, in the blueprint's own face, and the film's mint for
// the cipher's colour. The cells that lie on the piece's words and pictures carry the bright numbers (`tone`: a
// piece's plain cells, their strength, its written cells, theirs), so the piece can be made out in its cipher.
// Place and time are the fade's: a piece's cipher comes in where and when the piece did, with the same fade (.18 s),
// at the same height, coming down the same way; the front sets off `wait` after and takes `len` to cross, so the piece
// is whole .73 s after it appears and stands so for .2 s before it starts down. (It set off after .16 s and crossed
// in .42 at first, whole at .58 s; the user asked for it "slightly slower", see DECODE_MORE. The fade alone had it whole after
// .18 s: `?declen=.08&decwait=.1` gives that, and `?decrypt=0` the fade back.) The cipher is drawn at `k` times its
// size on a piece of its own, scaled back by its transform: a layer the camera tilts is drawn at its laid-out size
// and stretched, which would leave numbers this small a blur.
const DEC = { on: ANGLES && qn('decrypt', 0) > 0, k: 2, cell: qn('deccell', 12), aspect: qn('decaspect', .66),
  wait: qn('decwait', .19), len: qn('declen', .54), soft: qn('decsoft', .2), band: qn('decband', .11),
  scramble: qn('decscramble', .5), speed: qn('decspeed', 10), flicker: 1, glow: qn('decglow', 2), tint: qn('dectint', .75), pass: qn('decpass', .16),
  color: [154, 241, 228],
  tone: { card: [[206, 220, 250], .5, [255, 255, 255], 1], dis: [[196, 205, 226], .5, [255, 255, 255], 1], blue: [[190, 200, 240], .62, [255, 255, 255], 1], ink: [[190, 200, 240], .62, [255, 255, 255], 1] } };
const hsh = (a, b, c) => { const v = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return v - Math.floor(v); };
// a piece's cipher: its canvas, its grid, and which of its cells lie on something written or drawn
function cipherFor(src, r, rad, kind) {
  const D = DEC, K = D.k, cv = document.createElement('canvas'), b = viewport.getBoundingClientRect();
  cv.className = 'rs-dc';
  cv.width = Math.round(r.w * K); cv.height = Math.round(r.h * K);
  cv.style.cssText = `width:${cv.width}px;height:${cv.height}px;border-radius:${rad * K}px;display:none`;
  const ch = D.cell, cw = D.cell * D.aspect, cols = Math.ceil(r.w / cw), rows = Math.ceil(r.h / ch), boxes = [];
  if (src.tagName === 'IMG') boxes.push({ x: 0, y: 0, w: r.w, h: r.h });
  else {
    for (const el of src.querySelectorAll('.oi,.radio')) { const q = rect(el); boxes.push({ x: q.x - r.x, y: q.y - r.y, w: q.w, h: q.h }); }
    const walk = document.createTreeWalker(src, NodeFilter.SHOW_TEXT), rg = document.createRange();
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!n.nodeValue.trim()) continue;
      rg.selectNodeContents(n);
      for (const q of rg.getClientRects()) boxes.push({ x: q.left - b.left - r.x, y: q.top - b.top - r.y, w: q.width, h: q.height });
    }
  }
  const ink = new Uint8Array(cols * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const cx = (i + .5) * cw, cy = (j + .5) * ch;
    if (boxes.some(q => cx >= q.x - 1 && cx <= q.x + q.w + 1 && cy >= q.y - 1 && cy <= q.y + q.h + 1)) ink[j * cols + i] = 1;
  }
  return { cv, ctx: cv.getContext('2d'), cols, rows, cw, ch, ink, tone: D.tone[kind] };
}
// Draws a piece's cipher for the time t and lets the piece through behind the front. `place` puts a point of the piece
// where the camera sees it, `z` is the piece's height and `o` its fade. Returns the share of the piece that is out.
function cipher(pc, t, place, z, o) {
  const D = DEC, c = pc.dc, u = (t - pc.p0 - D.wait) / D.len, cs = pc.copy.style, gs = pc.gloss.style;      // t and p0: the piece's own clock (pieceClock)
  if (u >= 1 || t < pc.p0) {
    c.cv.style.display = 'none';
    cs.maskImage = cs.webkitMaskImage = gs.maskImage = gs.webkitMaskImage = '';
    return 1;
  }
  const w = pc.w, K = D.k, v = Math.max(0, u), F = Math.max(D.soft * w, 8), bw = Math.max(D.band * w, 6), xf = -F + (w + 2 * F) * v;
  const live = Math.min(1, v / .12) * Math.min(1, (1 - v) / .1);       // the front's light comes up as it sets off and goes as it leaves
  const mask = `linear-gradient(90deg,#000 ${((xf - F) / w * 100).toFixed(2)}%,rgb(0 0 0 / ${D.pass}) ${((xf + F) / w * 100).toFixed(2)}%)`;
  cs.maskImage = cs.webkitMaskImage = gs.maskImage = gs.webkitMaskImage = mask;
  const st = c.cv.style, x = c.ctx, tt = t - pc.p0, [fc, fa, ic, ia] = c.tone, m = D.color;
  st.display = ''; st.opacity = o.toFixed(3); st.transform = `${place(0, 0, z)} scale(${1 / K})`;
  x.clearRect(0, 0, c.cv.width, c.cv.height);
  x.font = `${(c.ch * K * .92).toFixed(1)}px Inconsolata, monospace`; x.textAlign = 'center'; x.textBaseline = 'middle';
  for (let j = 0; j < c.rows; j++) for (let i = 0; i < c.cols; i++) {
    const cx = (i + .5) * c.cw, cy = (j + .5) * c.ch, d = cx - xf, q = (d + F) / (2 * F);
    const out = q <= 0 ? 1 : q >= 1 ? 0 : 1 - q * q * (3 - 2 * q);    // how far this cell has been decoded
    if (out > .99) continue;
    const ring = Math.exp(-d * d / (2 * bw * bw)) * live, ft = Math.floor(tt * D.speed * (1 + 2.5 * ring));
    const swap = hsh(i * 3.3 + ft * .717, j * 3.3 + ft * .523, 1) > 1 - Math.min(1, D.scramble * .35 + ring * D.flicker);
    const digit = Math.floor((swap ? hsh(i + ft * .613, j + ft * .831, 2) : hsh(i, j, 3)) * 10) % 10;
    const on = c.ink[j * c.cols + i], col = on ? ic : fc, al = on ? ia : fa, k = Math.min(1, ring * D.tint), g = Math.min(1, ring * D.glow * .5);
    x.shadowBlur = g > .15 ? 6 * K * g : 0; x.shadowColor = g > .15 ? `rgb(${m[0]} ${m[1]} ${m[2]} / .9)` : 'transparent';
    x.fillStyle = `rgb(${Math.round(col[0] + (m[0] - col[0]) * k)} ${Math.round(col[1] + (m[1] - col[1]) * k)} ${Math.round(col[2] + (m[2] - col[2]) * k)} / ${((1 - out) * (al + (1 - al) * g)).toFixed(3)})`;
    x.fillText('0123456789'[digit], cx * K, cy * K + K * .5);
  }
  return v;
}
// The hovering pieces. Each is a copy of the real component with its thickness drawn under its face (paneEdge) and two
// blurred shapes on the drawing for its shadow. They lie in #rise, over the world and not in it: each carries the
// camera's own transform and then its place and its height above the window (translate3d), which puts it exactly
// where a child of the world at that height would be seen. Under the faces, in this order: the shadows (.rs-under),
// cut away where a face is, so that a face shows the drawing and not its own shadow; then one layer of frost for
// each face (.rs-fr), flat on the frame and cut to the face's outline as the camera sees it, which softens what
// shows through the face. (The frost cannot be the face's own: a backdrop-filter does nothing on a piece inside a
// world that keeps its children's depth, and on a piece tilted by the camera it covers only a part of the piece.)
// The thickness was a stack of rings, one at each height: through the see-through face they showed as a band all the
// way round it (the user, 2026-11-12, of a close look at two cards in the air: "this looks like a thicker border
// rather than height, should be 1px border"). While a piece is in the air the real component is hidden; the moment
// it lands the copy goes and the real one shows, so every frame before and after is the flat window it always was.
// Returns when the last piece has landed.
// An arriving piece's thickness is a wall, not a second outline in the face's own plane. It was the face's shape drawn
// again a little way off within the face's plane (paneEdge), so it followed the page's own perspective: at a corner
// it ran on down and outward along the card's edge, and the piece read as two flat cards, one on the other (the
// user, 2026-11-14, of a close look at a card's near corner: "this part still looks flat rather than 3d. corners
// should go stright down right to make it look 3d"). Now the lower rim is where the camera sees the face's outline
// `thick` px nearer the window, and the wall is everything between the two: the outline of the two together
// (their convex hull, a slab being convex) less the face. So each corner's edge drops straight down the frame to
// the lower rim, the wall wraps the near corners and none of it shows through the face. Two layers the size of
// the frame carry it, cut to that shape (.rs-wall): the band, and under it the same a little deeper, which shows
// beyond the band as the line along its lower rim. The line of light where the wall meets the face is still the
// face's own shadow, half a pixel of it, which also covers the join. ?wall3d=0 gives the old band back. Pieces in
// use (lift) keep theirs: it is 3 px on screen and the difference does not show. (WALL3D is set above RISE, whose
// thickness goes with it.)
function facePts(pc, pose, z, N = 8) {
  const { x, y, w, h } = pc, r = pc.rad, pts = [];
  const corner = (cx, cy, a0) => { for (let i = 0; i <= N; i++) { const a = a0 + i / N * Math.PI / 2; pts.push(project3(pose, cx + r * Math.cos(a), cy + r * Math.sin(a), z)); } };
  corner(x + w - r, y + r, -Math.PI / 2); corner(x + w - r, y + h - r, 0); corner(x + r, y + h - r, Math.PI / 2); corner(x + r, y + r, Math.PI);
  return pts;
}
function hullOf(pts) {   // the convex outline of a set of points
  const p = pts.slice().sort((a, b) => a.x - b.x || a.y - b.y), turn = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x), lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && turn(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && turn(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
const pathOf = pts => 'M ' + pts.map(q => `${q.x.toFixed(2)} ${q.y.toFixed(2)}`).join(' L ') + ' Z';
// The wall is glass, as the face is (the user, 2026-11-14, of the wall once it dropped straight down: "on the stright
// down edge side can u make it like glass"). It was one flat tone. The edge of a pane of glass is not: it is bright
// along both of its arrises, where it meets the face and along its lower rim, and clearer between them (not much:
// with a clear middle it read as two white lines and a dark one, three layers where there is one), so that what
// is behind it shows, softened; where the wall turns a corner the curve catches a streak of light; and the light
// falls off along its length. `tones` is a kind's wall from the face (0) to the lower rim (1), [depth, colour,
// strength] each, and `rim` the line of light along the lower rim. `frost`, `bright` and `sat` are what the wall does
// to what is seen through it; `streak` is the light down the two near corners and `fall` the light along the wall:
// white at its left end, a shade of the page's blue at its right. The wall is painted on one canvas the size of the
// frame (.rs-walls), from the rim up to the face, each band first clearing its own place, so that every band has
// its own tone and no seam shows between two (`steps` of them: at 12 the bands could be told apart close up).
// ?glasswall=0 gives the flat wall back.
const WALLG = { on: qn('glasswall', 1) > 0, clear: qn('wallclear', CLEARER / .75), steps: 26, frost: qn('wallfrost', 4), bright: qn('wallbright', 1.18), sat: 1.1,
  streak: [qn('wallstreak', .5), .3], fall: [qn('wallfall', .2), .14],
  card: { rim: ['255 255 255', .62], tones: [[0, '248 251 255', .84], [.16, '238 246 255', .68], [.42, '216 232 254', .48], [.7, '208 228 254', .42], [.88, '226 240 255', .54], [1, '248 252 255', .74]] },
  dis: { rim: ['255 255 255', .55], tones: [[0, .86], [.16, .72], [.42, .52], [.7, .46], [.88, .56], [1, .74]].map(([u, a], i) => [u, BUTTON.wallOff[i], a]) },
  blue: buttonWall(BUTTON), ink: buttonWall(BUTTONS.navy) };
const toneAt = (tones, u) => {
  let i = 1;
  while (i < tones.length - 1 && tones[i][0] < u) i++;
  const a = tones[i - 1], b = tones[i], f = Math.min(1, Math.max(0, (u - a[0]) / (b[0] - a[0]))), ca = a[1].split(' '), cb = b[1].split(' ');
  return [ca.map((v, k) => Math.round(+v + (cb[k] - v) * f)).join(' '), a[2] + (b[2] - a[2]) * f];
};
// paints one piece's wall: `face` is its outline on screen, `lower(h)` the outline of the face and of itself h px
// deeper taken together, `d` its thickness, `rimH` how much deeper the line along the rim reaches, `a` its strength
function glassWall(ctx, kind, face, lower, d, rimH, a) {
  const G = WALLG, P = G[kind] || G.card, trace = pts => { ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.closePath(); };
  const put = (pts, c, al) => {
    trace(pts); ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = '#000'; ctx.fill();
    if (al > .002) { ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = rgba(c, al); ctx.fill(); }
  };
  const thin = 1 - G.clear;   // every band by the same share, so the wall's arrises stay as much brighter than its middle as they were
  put(lower(d + rimH), P.rim[0], P.rim[1] * thin * a);
  for (let k = G.steps; k >= 1; k--) { const [c, al] = toneAt(P.tones, (k - .5) / G.steps); put(lower(d * k / G.steps), c, al * thin * a); }
  // the light along the wall and down its two near corners, on the wall only
  const whole = lower(d), xs = whole.map(q => q.x), ys = whole.map(q => q.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  ctx.save(); trace(whole); ctx.clip(); ctx.globalCompositeOperation = 'source-atop';
  const lg = ctx.createLinearGradient(x0, 0, x1, 0);
  lg.addColorStop(0, rgba('255 255 255', G.fall[0] * a)); lg.addColorStop(.32, rgba('255 255 255', 0)); lg.addColorStop(.7, rgba('10 30 110', 0)); lg.addColorStop(1, rgba('10 30 110', G.fall[1] * a));
  ctx.fillStyle = lg; ctx.fillRect(x0 - 2, y0 - 2, x1 - x0 + 4, y1 - y0 + 4);
  const n = face.length / 4, deepest = lower.at(d), wide = Math.max(1.4, Math.hypot(face[n].x - face[2 * n - 1].x, face[n].y - face[2 * n - 1].y) * .1);   // (a tenth of the corner's own size)
  ctx.filter = 'blur(1.2px)'; ctx.lineCap = 'round'; ctx.lineWidth = wide;
  [[2 * n + (n >> 1), G.streak[0]], [n + (n >> 1), G.streak[1]]].forEach(([i, st]) => {   // the middle of the near left corner's arc, then of the near right one's
    ctx.strokeStyle = rgba('255 255 255', st * a); ctx.beginPath(); ctx.moveTo(face[i].x, face[i].y); ctx.lineTo(deepest[i].x, deepest[i].y); ctx.stroke();
  });
  ctx.filter = 'none'; ctx.restore();
  trace(face); ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = '#000'; ctx.fill();   // nothing of the wall under the face
  ctx.globalCompositeOperation = 'source-over';
}
// a piece's face as the camera sees it at height z, as an SVG path: its rounded outline, `inset` px inside it
function faceOutline(pc, pose, z, inset = 0) {
  const x = pc.x + inset, y = pc.y + inset, w = pc.w - 2 * inset, h = pc.h - 2 * inset, r = Math.max(0, pc.rad - inset), N = 5, pts = [];
  const corner = (cx, cy, a0) => {
    for (let i = 0; i <= N; i++) {
      const a = a0 + i / N * Math.PI / 2, q = project3(pose, cx + r * Math.cos(a), cy + r * Math.sin(a), z);
      pts.push(`${q.x.toFixed(2)} ${q.y.toFixed(2)}`);
    }
  };
  corner(x + w - r, y + r, -Math.PI / 2); corner(x + w - r, y + h - r, 0); corner(x + r, y + h - r, Math.PI / 2); corner(x + r, y + r, Math.PI);
  return `M ${pts.join(' L ')} Z`;
}
function buildRise(T0) {
  const R = RISE, host = document.createElement('div'), under = document.createElement('div'), clamp = v => Math.min(1, Math.max(0, v));
  host.id = 'rise'; under.className = 'rs-under';
  world.after(host);
  host.appendChild(under);
  const INHERITED = ['color', 'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'webkitFontSmoothing'];
  // Continue arrives as it then waits, not yet to be pressed (see shortFlow), so its plate is the grey button's.
  const pieces = [['#s0 .logo', 'ink'], ['#optA', 'card'], ['#optB', 'card'], ['#b0', FLOW ? 'dis' : 'blue']].map(([sel, kind], i) => {
    const src = $(sel), r = rect(src), from = getComputedStyle(src.parentElement), rad = parseFloat(getComputedStyle(src).borderRadius) || 0;
    const box = `width:${r.w}px;height:${r.h}px;border-radius:${rad}px`;
    const mk = cls => { const d = document.createElement('div'); d.className = cls; d.style.cssText = box; return d; };
    // (the plate and its gloss are named for themselves: as `card` they were also the review screens' own card, which
    // gave each of them an opaque white back and a border of its own)
    const wide = mk('rs-sh2'), shadow = mk('rs-sh'), top = mk('rs-top');
    const wall = WALL3D ? (WALLG.on ? ['frost'] : ['rim', 'band']).map(() => { const d = document.createElement('div'); d.className = 'rs-wall'; return d; }) : null;
    const frost = src.tagName === 'IMG' ? null : document.createElement('div');   // a picture's face lets nothing through
    if (frost) frost.className = 'rs-fr';
    for (const k of INHERITED) top.style[k] = from[k];
    const copy = src.cloneNode(true);
    copy.removeAttribute('id');
    if (kind === 'dis') copy.style.setProperty('--dis', 1);
    copy.style.cssText += `;position:absolute;left:0;top:0;width:${r.w}px;height:${r.h}px;margin:0;flex:none`;
    top.appendChild(copy);
    const gloss = document.createElement('div');
    gloss.className = 'rs-gl g-' + kind;
    top.appendChild(gloss);
    // when it sets off and when it lands: in step after the one before, or where the clip's own seconds put it
    // (?glass1at, when it sets off; ?glass1len, how long until it has landed)
    let t0 = T0 + i * R.gap, tl = T0 + R.land + i * R.gap;
    const gAt = qn(`glass${i + 1}at`, toReal(t0) - CLIP.start), gLen = qn(`glass${i + 1}len`, toReal(tl + R.down) - toReal(t0));
    if (Q.has(`glass${i + 1}at`) || Q.has(`glass${i + 1}len`)) {
      t0 = toAuthored(CLIP.start + Math.max(0, gAt));
      tl = toAuthored(CLIP.start + Math.max(0, gAt) + Math.max(R.in + R.down + 1 / 60, gLen)) - R.down;
    }
    return { src, kind, x: r.x, y: r.y + CH, w: r.w, h: r.h, rad, shadow, wide, frost, gloss, top, copy, wall, glass: { ...GLASS[kind], ...R.edge[kind] }, face: R.face[kind], t0, tl, t1: tl + R.down,
      dc: DEC.on ? cipherFor(src, r, rad, kind) : null };
  });
  // No piece lands long before one that hovers over it. Seen from a camera tipped back, a piece in the air is drawn
  // further up the frame than where it lies, over whatever is behind it; if that neighbour has already landed, the
  // hovering one covers it and its words are cut off by a wall and a shadow until the second comes down. As built the
  // pieces come down a step apart (`gap`), near enough together that nothing is covered, and that is the most any piece
  // may land ahead of one that would cover it: a piece timed to land sooner hovers on until then. So a cascade made on
  // the timeline still sets off as it was drawn, and comes down in order (the user, 2026-12-01, of a cascade whose far
  // chips had landed under the near ones still in the air: "it still glitches in the editor"). INFO.beats reports the
  // landings as they are, and the dial panel sets its rows to them.
  {
    const covers = (a, b) => {      // would a, in the air, lie over b where b has landed?
      const v = liftVec(POSE_FIXED || poseAt(a.tl), a.x + a.w / 2, a.y + a.h / 2, R.z + R.above), m = 2;
      return [.5, 1].some(s => a.x + v.dx * s - m < b.x + b.w && a.x + v.dx * s + a.w + m > b.x && a.y + v.dy * s - m < b.y + b.h && a.y + v.dy * s + a.h + m > b.y);
    };
    for (let round = 0; round < pieces.length; round++) {
      let moved = false;
      pieces.forEach((b, i) => pieces.forEach((a, j) => {
        if (i === j || !covers(a, b)) return;
        const need = a.tl - Math.abs(j - i) * R.gap;
        if (b.tl < need - 1e-6) { b.tl = need; b.t1 = need + R.down; moved = true; }
      }));
      if (!moved) break;
    }
  }
  // when it sets off and when it starts down, on its own clock (pieceClock): coming down takes `down` of that clock
  for (const pc of pieces) { pc.p0 = pieceClock(pc.t0); pc.pl = pc.tl >= T_LINES ? pc.tl : pieceClock(pc.t1) - R.down; }
  for (const pc of pieces) under.append(pc.wide, pc.shadow);
  if (THROW.on) THROWERS.push(...pieces);
  for (const pc of pieces) if (pc.wall) host.append(...pc.wall);
  const dpr = window.devicePixelRatio || 1, wcv = WALL3D && WALLG.on ? document.createElement('canvas') : null, wctx = wcv && wcv.getContext('2d');
  if (wcv) { wcv.className = 'rs-walls'; wcv.width = Math.round(W * dpr); wcv.height = Math.round(H * dpr); host.append(wcv); }
  for (const pc of pieces) if (pc.frost) host.append(pc.frost);
  for (const pc of pieces) host.append(pc.top);
  for (const pc of pieces) if (pc.dc) host.append(pc.dc.cv);
  pieces.forEach((pc, i) => { cue('glass', pc.t0, { i }); cue('land', pc.t1 - .04, { i }); });
  cue('page', T0 + R.page, { d: R.pageLen });
  const tEnd = Math.max(...pieces.map(pc => pc.t1)) + R.melt;
  const tOn = Math.min(T0, ...pieces.map(pc => pc.t0));      // a piece given a start before the drawing is complete shows from then
  BEATS.glass = pieces.map(pc => ({ label: labelOf(pc.src), at: toReal(pc.t0) - CLIP.start, duration: toReal(pc.t1) - toReal(pc.t0) }));
  fx('rise', 0, 0, (p, t) => {
    const on = t >= tOn && t < tEnd, pose = POSE_FIXED || poseAt(t), cam = poseCss(pose), holes = [], tp = pieceClock(t);
    host.style.display = on ? '' : 'none';
    if (wctx && on) { wctx.setTransform(dpr, 0, 0, dpr, 0, 0); wctx.clearRect(0, 0, W, H); }
    for (const pc of pieces) {
      const shown = t >= pc.t0 && t < pc.t1 + R.melt, landed = t >= pc.t1;
      pc.src.style.visibility = t >= tOn && !landed ? 'hidden' : '';
      pc.top.style.display = pc.shadow.style.display = pc.wide.style.display = shown ? '' : 'none';
      if (pc.wall) for (const w of pc.wall) w.style.display = 'none';
      if (pc.frost) pc.frost.style.display = 'none';
      if (pc.dc && !shown) pc.dc.cv.style.display = 'none';
      pc.thrown = null;
      if (!shown) continue;
      const a = clamp((tp - pc.p0) / R.in), b = clamp((tp - pc.pl) / R.down), hold = clamp((tp - pc.p0 - R.in) / (pc.pl - pc.p0 - R.in));
      const z = landed ? .02 : (R.z + R.above * (1 - E.out(a)) - R.sink * hold) * (1 - E.io(b));
      const d = R.thick * Math.min(1, z / (R.z * .5));       // the slab thins away over the last half of its way down
      // where a point of the piece is drawn: (dx, dy) from its place in the window, dz above it
      const at = (dx, dy, dz) => `${cam} translate3d(${(pc.x + dx).toFixed(2)}px,${(pc.y + dy).toFixed(2)}px,${dz.toFixed(2)}px)`;
      // once landed, the copy lies on the real component and dissolves into it: the two are drawn by different layers
      // and differ by a fraction of a pixel, which a straight swap shows as a one-frame flicker of the text
      const o = clamp(a / .6) * (landed ? 1 - clamp((t - pc.t1) / R.melt) : 1);
      pc.top.style.transform = at(0, 0, z); pc.top.style.opacity = o.toFixed(3);
      // its cipher, and how much of the piece is out from behind it: the edge, the frost and the shadows come with that
      const out = pc.dc ? cipher(pc, tp, at, z, o) : 1, part = DEC.pass + (1 - DEC.pass) * out;
      // its thickness: how far, in the face's own plane, the plate's lower rim is seen from its upper one by this camera
      // It belongs to the face's own element, so it fades in with the face. It used to come in behind it, over the last
      // part of the fade (the user, 2026-11-12: "i dont like how the ui fades in, then the height increases should be
      // botha t the samae time").
      const ev = d > .05 && !landed ? liftVec(pose, pose.tx, pose.ty, -d, z) : null;
      pc.top.style.boxShadow = ev ? paneEdge(pc.glass, ev.dx, ev.dy, part, !!pc.wall) : '';
      if (ev && pc.wall) {
        const g = pc.glass, cx = pc.x + pc.w / 2, cy = pc.y + pc.h / 2, face = facePts(pc, pose, z), hole = pathOf(face);
        const c0 = project3(pose, cx, cy, z), c1 = project3(pose, cx, cy, z - d), c2 = project3(pose, cx + 1, cy, z);
        const deep = Math.hypot(c1.x - c0.x, c1.y - c0.y), k = Math.hypot(c2.x - c0.x, c2.y - c0.y);   // the thickness on screen, and a px of the piece on screen
        const shape = h => `path(evenodd,"${pathOf(hullOf(face.concat(facePts(pc, pose, z - h))))} ${hole}")`;
        const rimH = d * (deep > .01 ? .9 * k / deep : 0);   // .9 px of the piece further, as the old line along the rim was
        if (wctx) {
          const lower = h => hullOf(face.concat(facePts(pc, pose, z - h))), fs = pc.wall[0].style, gl2 = Math.min(1, z / (R.z * .5));
          lower.at = h => facePts(pc, pose, z - h);
          fs.display = ''; fs.opacity = (o * part).toFixed(3); fs.clipPath = shape(d);
          fs.backdropFilter = fs.webkitBackdropFilter = `blur(${px2(WALLG.frost * gl2)}) brightness(${(1 + (WALLG.bright - 1) * gl2).toFixed(3)}) saturate(${(1 + (WALLG.sat - 1) * gl2).toFixed(3)})`;
          glassWall(wctx, pc.kind, face, lower, d, rimH, o * part);
        } else {
          const [rim, band] = pc.wall, lay = (el, h, c) => { el.style.display = ''; el.style.clipPath = shape(h); el.style.background = rgba(c[0], c[1] * o * part); };
          lay(band, d, g.side);
          lay(rim, d + rimH, g.edgeDark);
        }
      }
      // The gloss is the slab's: it goes as the slab thins, so the piece that lands is the page's own flat component.
      const gl = landed ? 0 : Math.min(1, z / (R.z * .5));
      pc.gloss.style.opacity = gl.toFixed(3);
      // Glass, like a piece raised in use (GLASS): the drawing shows through the face, softened as through frosted
      // glass, under a light that lies on the face from its top (under the words, so it does not fade them); the line
      // round the face is thin, the tile and the radio let the face through, and the words throw a shadow down the
      // pane. All of it goes as the slab thins.
      const cs = pc.copy.style, gs = pc.glass.gloss, frost = R.frost * gl;
      cs.setProperty('--lface', (1 - (1 - pc.face) * gl).toFixed(3));
      cs.setProperty('--chip', (1 - (1 - R.chip) * gl).toFixed(3));
      cs.setProperty('--ring', px2(1 - (1 - R.ring) * gl));
      cs.setProperty('--lbg', gs && gl > .01 ? `linear-gradient(180deg,${rgba('255 255 255', gs[0] * gl)} 0,${rgba('255 255 255', gs[1] * gl)} 50%,${rgba('255 255 255', 0)} 100%)` : 'none');
      cs.textShadow = gl > .01 ? `0 ${px2(2.2 * gl)} ${px2(2.6 * gl)} ${rgba(pc.glass.text[0], pc.glass.text[1] * gl)}` : '';
      const hole = landed ? null : faceOutline(pc, pose, z, 1);
      if (hole) holes.push(hole);
      if (pc.frost && frost > .05) {
        const fs = pc.frost.style;
        fs.display = ''; fs.opacity = (o * part).toFixed(3);
        fs.clipPath = `path("${faceOutline(pc, pose, z)}")`;
        fs.backdropFilter = fs.webkitBackdropFilter = `blur(${px2(frost)}) brightness(${(1 + (R.bright - 1) * gl).toFixed(3)}) saturate(${(1 - (1 - R.sat) * gl).toFixed(3)})`;
      }
      // Two shadows on the drawing, as under the raised pieces of the Linear film: a dark one close under the piece,
      // which sharpens as it comes down, and a wide soft one around it.
      const up = Math.min(1, z / R.z), shown0 = landed ? 0 : clamp(a / .6) * part;
      // (both spread about half as far as they first did; the user: "reduce teh spread on teh shadowsn")
      // In the scene's light the piece throws its shadow along that light (THROW), and these two are `keep` of
      // themselves where it stands in a shaft; in the shade they are as they were. They fall along the light too.
      const amb = THROW.on ? 1 - (1 - THROW.keep) * lightOn(t, pc) : 1;
      const [n1, n2] = THROW.on ? [[.31 * THROW.dir[0], .31 * THROW.dir[1]], [.41 * THROW.dir[0], .41 * THROW.dir[1]]] : [[.08, .3], [.1, .4]];
      pc.shadow.style.transform = at(z * n1[0], z * n1[1], .4);
      pc.shadow.style.filter = `blur(${(2 + z * .08).toFixed(2)}px)`;
      pc.shadow.style.opacity = (shown0 * .5 * up * amb).toFixed(3);
      pc.wide.style.transform = `${at(z * n2[0] + pc.w / 2, z * n2[1] + pc.h / 2, .2)} scale(1.02,1.05) translate(${(-pc.w / 2).toFixed(2)}px,${(-pc.h / 2).toFixed(2)}px)`;
      pc.wide.style.filter = `blur(${(5 + z * .2).toFixed(2)}px)`;
      pc.wide.style.opacity = (shown0 * .34 * up * amb).toFixed(3);
      if (hole) pc.thrown = { x: pc.x, y: pc.y, w: pc.w, h: pc.h, rad: pc.rad, z, thick: d, a: shown0, hole };
    }
    under.style.clipPath = holes.length ? `path(evenodd,"M 0 0 H ${W} V ${H} H 0 Z ${holes.join(' ')}")` : '';
  });
  return tEnd;
}
// The laptop. In the 16:9 cut the finished window is the display of a MacBook Pro (the user, 2026-11-12: "i wonder if
// the ui could be inside the latest macbook pro frame like done in the image after the wireframe"): #mac is its lid,
// drawn round the window in the window's plane, and #notch its camera housing. They come in with the page, at `tIn`
// over `len`, and go with it; the wireframe before them is as it was. The lid's thickness (MAC.thick, px along the
// window's normal) is drawn the way a raised piece's side is (liftVec), behind the lid, so it shows on whichever of
// the lid's sides the shot's camera can see. ?mac=0 leaves the window bare. (One take, the same evening, had an Apple
// Studio Display in the lid's place; the user took it back: "revert the mac studio and use macbook pro".)
const MAC = { on: ANGLES && qn('mac', 1) > 0, thick: qn('macthick', 14), layers: 7 };
function buildMac(tIn, len) {
  if (!MAC.on) return;
  const lid = $('#mac .lid');
  $('#uiwin').classList.add('mac');
  for (const el of [$('#mac'), $('#notch')]) tw(el, { opacity: [0, 1] }, tIn, len, E.io);
  const shade = k => `rgb(${Math.round(52 - 34 * k)} ${Math.round(55 - 36 * k)} ${Math.round(62 - 40 * k)})`;   // the edge: lighter where it meets the face
  let key = null;
  fx('mac', 0, 0, (p, t) => {
    const pose = POSE_FIXED || poseAt(t), v = liftVec(pose, pose.tx, pose.ty, -MAC.thick);   // worked out at the point the camera is on
    const sh = Array.from({ length: MAC.layers }, (_, i) => { const u = (i + 1) / MAC.layers; return `${(v.dx * u).toFixed(2)}px ${(v.dy * u).toFixed(2)}px 0 0 ${shade(u)}`; }).join(',');
    if (sh !== key) { key = sh; lid.style.setProperty('--msh', sh); }
  });
}
// Pieces of the finished UI stand a little above the page while they are in use: the card that is picked, the status
// card while the check runs, the field being typed in, a button from the moment it is reached for until it is pressed
// down (the user, 2026-11-12, of a Linear film whose comment box floats while it is typed in: "each time ui is
// active, should appear a little above like this. 3d ish"). lift(el, t0, t1) has `el` up between those times: it
// rises over LIFT.up from t0 and comes down over LIFT.down from t1. A raised piece is the page's own element, moved
// and scaled within the page's plane to where a pane LIFT.h px above it would be seen (liftVec), with the pane's edge
// and its shadow on the page drawn behind it as box shadows (--lsh). LIFT.light is where the shadow falls, in px of
// the page per px of height. ?lifth=0 keeps everything flat.
// The pane is thin and flat (LIFT.pane px thick): its edge is one even band with hard lines, and between it and the
// page is air. It was a block that reached down to the page, its side a stack of soft layers and its face lit along
// one edge, which read as a rounded-over bevel (the user, 2026-11-12, of the EIN field drawn that way: "i dont like
// how the edges are rounded here or on any popped ip componetn"). ?liftpane=16 brings the block back. The pane was 4
// thick at first, which showed too little of it ("give a little width/thickness to the popped up UIs").
// The shift and the growth are worked out at the point the camera is on, so they are the same for every piece in a
// shot, and the face is never less than LIFT.lean of its height up the page from where it stood: the pane's near edge
// shows under it even from a camera that faces the page squarely (the business details'), the way the raised box in
// the Linear film shows its own. Worked out at each piece's own place, that shot's short lens pushed a piece below the
// frame's middle down the frame as it rose and showed its far side, along its top edge.
// Then 7; it is 12, with the arriving pieces' ("mske these heights thicker").
// A piece stood 16 above the page, on a pane 12 thick; it stands 12 above it on a pane of 9, the same share (the
// user, 2026-11-13: "when a component is active and pops up, it shouldn't pop out as much. It should be reduced a
// little bit").
// (`light` runs along the scene's light, where there is one: it was [.16, .5], a little steeper down the page)
const LIFT = { h: qn('lifth', 12), pane: qn('liftpane', 9), up: .36, down: .3, light: THROW.on ? [.525 * THROW.dir[0], .525 * THROW.dir[1]] : [.16, .5], lean: .3 };
// A raised piece is a pane of glass (the user, 2026-11-12, of the raised pills and the round button in Linear's film:
// "it should be slightly translucnet like the example image . pay attention to the shadows too, it has a slight
// reflection + shadow of text"; and of the first take: "reduce the shadows on the popup comonents a little. also add
// a slighlight dakrer border from the components bg similar to how linear does"). For each kind of piece: `face` is
// how much of its own colour the face keeps, the rest being what lies under it (--lface, which each component's own
// background uses); `tint` is the pane's shadow on the page as seen through it, even across the face; `lit` is the
// light on the part of the face a shimmer has reached (see SHIMMER), and `dim` how much deeper the tint gets on the
// rest of it meanwhile; `gloss` is a light that lies on the whole face, strongest at its top, at half its height and
// gone at its foot; `rim` is the light caught along the far edge and `edge` the hairline round the face, a shade
// darker than the piece: together a border of 1px; `side` is the pane's own thickness seen under the face, an even
// translucent band, with `edgeLight`, a line of light where it meets the face, and `edgeDark`, a line along its far
// rim (see paneEdge); `text` is the shadow its words and pictures throw a little way down the pane. Each pair is
// [colour, strength]. `dis` is a button that cannot be pressed yet, which only the arrival shows raised.
// The faces let more through than they did and the edges are no longer opaque: as one flat tone over an opaque
// edge a raised piece read as a tile of plastic (the user, 2026-11-12, of the grey status card drawn that way:
// "this doesnt look like glass at all").
const GLASS = {
  card: { face: .7 - CLEARER, tint: ['8 20 56', .05], gloss: [.7, .25], lit: ['255 255 255', .6], dim: .03, rim: .95, edge: ['40 62 110', .2],
    side: ['206 221 240', .8 - CLEARER], edgeLight: ['255 255 255', .95], edgeDark: ['62 88 132', .55], text: ['8 20 56', .2] },
  gray: { face: .58 - CLEARER, tint: ['8 20 56', .04], gloss: [.6, .2], lit: ['255 255 255', .55], dim: .02, rim: .95, edge: ['40 62 110', .22],
    side: ['198 212 232', .8 - CLEARER], edgeLight: ['255 255 255', .95], edgeDark: ['62 88 132', .55], text: ['8 20 56', .2] },
  // `blue` is a button, whatever the brand's button colour, and `dis` one that cannot be pressed yet: their tones
  // come from BUTTON (for a customer's blue they were tint 0 16 110, side 72 124 248, edgeLight 200 222 255,
  // edgeDark 0 28 128). `ink` is the customer's logo tile, in the navy's tones whatever the button's colour.
  blue: buttonGlass(BUTTON), ink: buttonGlass(BUTTONS.navy),
  dis: { gloss: [.34, .1], side: [BUTTON.glassOff.side, .82], edgeLight: ['255 255 255', .85], edgeDark: [BUTTON.glassOff.edgeDark, .5], text: [BUTTON.glassOff.text, .28] },
};
// A pane's thickness, as box shadows that lie outside its face and so never show through it: (ex, ey) is how far its
// lower rim is seen from its upper one, in the piece's own px, and `a` fades the whole. The band between the two is
// one layer, so it is even; a line of light runs where it meets the face and a darker line along its far rim.
// The line of light is PANE_LIP px: at 1 it lay against the face's own border and the two read as one wide border
// (the user, 2026-11-12: "rduce width of border").
const PANE_LIP = qn('panelip', .5);
function paneEdge(g, ex, ey, a = 1, lineOnly = false, deep = null) {
  const len = Math.hypot(ex, ey), px = v => v.toFixed(2) + 'px';
  if (len < .05) return '0 0 #0000';
  const ux = ex / len, uy = ey / len, lip = Math.min(PANE_LIP, len * .3);
  if (lineOnly) return `${px(ux * lip)} ${px(uy * lip)} 0 0 ${rgba(g.edgeLight[0], g.edgeLight[1] * a)}`;   // the wall itself is drawn apart (WALL3D)
  if (deep && deep.w >= deep.h) {
    // A piece in use, as a wall (WALL3D): the pane's lower face is further from the camera than its upper one, so it is
    // seen `kap` times as large, about the piece's own middle. The shadow that stands for it is therefore drawn in by
    // `s` on every side (its spread), which puts its two sides where they are seen, and moved on by as much as that
    // takes off its near edge more than it should, which keeps that edge where it is seen. A few such shadows on the
    // way there fill the corners between the two faces, and since each lets some through, the wall is denser where
    // it meets the face and clearer toward its rim, as the edge of glass is. Together they are as dense as the one
    // band was.
    const n = 3, s = (1 - deep.kap) * deep.w / 2, ey2 = ey + (1 - deep.kap) * (deep.w - deep.h) / 2, ac = 1 - Math.pow(1 - g.side[1], 1 / n);
    const out = [`${px(ux * lip)} ${px(uy * lip)} 0 0 ${rgba(g.edgeLight[0], g.edgeLight[1] * a)}`];
    for (let j = 1; j <= n; j++) out.push(`${px(ex * j / n)} ${px(ey2 * j / n)} 0 ${px(-s * j / n)} ${rgba(g.side[0], ac * a)}`);
    out.push(`${px(ex + ux * .9)} ${px(ey2 + uy * .9)} 0 ${px(-s)} ${rgba(g.edgeDark[0], g.edgeDark[1] * a)}`);
    return out.join(',');
  }
  return `${px(ux * lip)} ${px(uy * lip)} 0 0 ${rgba(g.edgeLight[0], g.edgeLight[1] * a)},${px(ex)} ${px(ey)} 0 0 ${rgba(g.side[0], g.side[1] * a)}`
    + `,${px(ex + ux * .9)} ${px(ey + uy * .9)} 0 0 ${rgba(g.edgeDark[0], g.edgeDark[1] * a)}`;
}
// A shimmer: light that comes across a raised piece from its left end and settles about half way, its leading edge
// a slanted line (the user, 2026-11-12, of the "Submit review" button 42 to 44 s into Linear's Diffs film: "need
// this shimmer on continue buttons", then "same with the info cards"). `angle` is the CSS gradient angle that
// gives the slant, `reach` how far along that gradient's line the edge settles and `len` how long it takes. Its pace
// is that film's: off slowly, quick through the first third, then a long settle. ?shimmer=0 turns it off.
// The light is a soft shine with no line anywhere in it, the way light lies on glass. `shine` is its strength along
// the sweep, as pairs [how far from the leading point, as a share of the gradient's line; strength]: from the
// piece's left end (null) up to its brightest, a little behind the leading point, and down to nothing `lead` ahead
// of it. The leading point sets off `lead` before the piece's left end, so the light comes in from outside it.
// (Two takes before this had lines in them: one flat tone behind a hard slanted edge, after the Linear button, and
// then a bright crest along that edge with a thin second line ahead of it. The user, of the first: "MAKE THE
// shimmer on the popups more glass like"; of the second: "rm the hard line shimmers, can u do a more natural glass
// translucent shine".)
const SHIMMER = { angle: 115, reach: qn('shimmer', .5), len: .75, lead: .3,
  shine: [[null, .2], [-.42, .22], [-.29, .4], [-.17, .7], [-.08, .93], [-.02, 1], [.04, .9], [.1, .62], [.16, .32], [.22, .11], [.3, 0]] };
// how far a shimmer has come, 0 to 1, a time dt after it set off
const shimmerAt = dt => (dt <= 0 || SHIMMER.reach <= 0 ? 0 : 1 - Math.pow(1 - Math.pow(Math.min(1, dt / SHIMMER.len), 1.35), 3));
// What lies on a raised piece's face while a shimmer is `f` of its way: two layers of its background, the light over
// the pane's tint. The tint is `tintA` strong where no light falls and gives way to the light where it does.
function glare(g, f, e, tintA, gloss) {
  const S = SHIMMER, at = -S.lead + (S.reach + S.lead) * f, pos = d => ((at + d) * 100).toFixed(2) + '%';
  const layer = (c, a) => `linear-gradient(${S.angle}deg,${S.shine.map(([d, L]) => `${rgba(c, a(L))} ${d == null ? '0' : pos(d)}`).join(',')})`;
  return layer(g.lit[0], L => g.lit[1] * L * e) + ',' + gloss + ',' + layer(g.tint[0], L => tintA * (1 - L));
}
const rgba = (c, a) => `rgb(${c} / ${a.toFixed(3)})`;
const lifts = [];
function lift(el, t0, t1, o = {}) {   // o.shimmer: when a shimmer sets off across the piece
  if (!LIFT.h || !ANGLES) return;
  let rec = lifts.find(l => l.el === el);
  if (!rec) { rec = { el, kind: o.kind || 'card', spans: [], shimmers: [], on: false, box: THROW.on ? boxOf(el) : null }; lifts.push(rec); if (rec.box) THROWERS.push(rec); }
  rec.spans.push({ t0, t1, h: o.h ?? LIFT.h, up: o.up ?? LIFT.up, down: o.down ?? LIFT.down });
  if (o.shimmer != null) rec.shimmers.push(o.shimmer);
}
function buildLifts() {
  const clamp = v => Math.min(1, Math.max(0, v)), px = v => v.toFixed(2) + 'px';
  fx('lifts', 0, 0, (p, t) => {
    const pose = POSE_FIXED || poseAt(t);
    for (const l of lifts) {
      let h = 0;
      for (const s of l.spans) h = Math.max(h, s.h * Math.min(E.io(clamp((t - s.t0) / s.up)), 1 - E.io(clamp((t - s.t1) / s.down))));
      const st = l.el.style;
      l.thrown = null;
      if (h < .02) {
        if (l.on) {
          l.on = false; st.translate = st.scale = st.zIndex = st.textShadow = '';
          for (const k of ['--lsh', '--lbg', '--lface', '--lds']) st.removeProperty(k);
          l.el.classList.remove('lift-on');
        }
        continue;
      }
      const v = liftVec(pose, pose.tx, pose.ty, h), dx = v.dx, dy = Math.min(v.dy, -LIFT.lean * h / pose.s);
      const e = h / LIFT.h, g = GLASS[l.kind], bx = -dx / v.k, by = -dy / v.k;   // (bx, by): from the raised face back to where the piece stood
      const sx = bx + LIFT.light[0] * h, sy = by + LIFT.light[1] * h;          // (sx, sy): from the face to its shadow on the page
      // the face: its hairline and the light on its far edge, a border of 1px (in --lsh); under them, as layers of the
      // piece's own background (--lbg): the light of a shimmer where it has come, the gloss, and the pane's tint
      let sh = `inset 0 0 0 1px ${rgba(g.edge[0], g.edge[1] * e)},inset 0 1px 0 ${rgba('255 255 255', g.rim * e)}`;
      const sw = Math.max(0, ...l.shimmers.map(s => shimmerAt(t - s)));
      const tintA = (g.tint[1] + g.dim * Math.min(1, sw / .3)) * e, tint = rgba(g.tint[0], tintA);
      const gloss = `linear-gradient(180deg,${rgba('255 255 255', g.gloss[0] * e)} 0,${rgba('255 255 255', g.gloss[1] * e)} 50%,${rgba('255 255 255', 0)} 100%)`;
      st.setProperty('--lbg', sw > 0 ? glare(g, sw, e, tintA, gloss) : `${gloss},linear-gradient(${tint},${tint})`);
      // the pane's edge: the part of the way back to the page that the pane's own thickness takes up
      const q = Math.min(1, LIFT.pane / h);
      const kap = WALL3D ? liftVec(pose, pose.tx, pose.ty, Math.max(0, h - LIFT.pane)).k / v.k : 1;   // the pane's lower face beside its upper one (see paneEdge)
      sh += ',' + paneEdge(g, bx * q, by * q, 1, false, WALL3D ? { kap, w: l.el.offsetWidth, h: l.el.offsetHeight } : null);
      // its two shadows on the page, kept close under it: they spread about twice as far at first (the user: "reduce teh
      // spread on teh shadowsn", and of the field being typed in: "reduce shadow spread on tell us about your bsuiness clip")
      // In the scene's light the piece throws its shadow along that light (THROW), and these two are `keep` of
      // themselves where it stands in a shaft; in the shade they are as they were.
      const amb = l.box ? 1 - (1 - THROW.keep) * lightOn(t, l.box) : 1;
      sh += `,${px(sx * .5)} ${px(sy * .5)} ${px(1.5 + h * .1)} 0 ${rgba('8 20 56', .2 * e * amb)},${px(sx * .85)} ${px(sy * .85)} ${px(3 + h * .4)} 0 ${rgba('8 20 56', .14 * e * amb)}`;
      if (l.box) {   // where it stands, for the shadow it throws, and its face as the camera sees it
        const b = l.box, sf = shiftOf(l.el), fw = b.w * v.k, fh = b.h * v.k;
        l.thrown = { x: b.x + sf.x, y: b.y + sf.y, w: b.w, h: b.h, rad: b.rad, z: h, thick: Math.min(LIFT.pane, h), a: sf.o,
          hole: faceOutline({ x: b.x + sf.x + dx + (b.w - fw) / 2, y: b.y + sf.y + dy + (b.h - fh) / 2, w: fw, h: fh, rad: b.rad * v.k }, pose, 0, 1) };
      }
      l.on = true;
      st.translate = `${px(dx)} ${px(dy)}`; st.scale = v.k.toFixed(5); st.zIndex = 3;
      st.setProperty('--lsh', sh);
      st.setProperty('--lface', (1 - (1 - g.face) * e).toFixed(3));
      const ts = `${px(bx * .4 + h * .04)} ${px(by * .4 + h * .1)} ${px(1 + h * .1)} ${rgba(g.text[0], g.text[1] * e)}`;
      st.textShadow = ts; st.setProperty('--lds', `drop-shadow(${ts})`);
      l.el.classList.add('lift-on');
    }
  });
}
function actBuild(items) {
  const T0 = T_R, wirewin = $('#wirewin'), P = id => $('#' + id);
  if (!Q.has('stagger') && !ANGLES) {
    wirewin.style.zIndex = 2;                               // the linework stays on top of the window until it is replaced
    tw(realwin, { opacity: [0, 1] }, T0, FADE_ALL, E.io);
    tw(P('winshadow'), { opacity: [0, 1] }, T0, FADE_ALL, E.io);
    tw(wirewin, { opacity: [1, 0] }, T0, FADE_ALL, E.io);
    return T0 + FADE_ALL;
  }
  if (!Q.has('stagger')) {
    const tIn = buildRise(T0);
    tw(realwin, { opacity: [0, 1] }, T0 + RISE.page, RISE.pageLen, E.io);
    tw(P('winshadow'), { opacity: [0, 1] }, T0 + RISE.page, RISE.pageLen, E.io);
    tw(wirewin, { opacity: [1, 0] }, T0 + RISE.page, RISE.pageLen, E.io);
    buildMac(T0 + RISE.page, RISE.pageLen);
    return tIn;
  }
  wirewin.style.zIndex = 2;                                 // the linework stays on top of the window until it is replaced
  // PACE scales every delay and every fade of the staggered build-in together, so the rhythm stays the same at any
  // speed: 1 is the original pacing, lower is faster. ?pace= overrides it while tuning.
  const PACE = +(Q.get('pace') ?? .55), at = dt => T0 + dt * PACE, len = d => d * PACE;
  tw(realwin, { opacity: [0, 1] }, T0, len(.4), E.io);
  tw(P('winshadow'), { opacity: [0, 1] }, T0, len(.5), E.io);
  tw(wirewin, { '--inv': [0, 1] }, T0, len(.4), E.io);

  // browser: the outline and labels hand over to the real chrome as its surface arrives; the lights and address bar follow
  ['oA', 'oB', 'tabL', 'tabR', 'barLine'].forEach(id => tw(P(id), { opacity: [1, 0] }, at(.1), len(.3), E.io));
  tw(P('ctext'), { opacity: [1, 0] }, T0, len(.3), E.io);
  tw(P('lock'), { opacity: [1, 0] }, T0, len(.3), E.io);
  $$('#chrome .ico').forEach(n => tw(n, { opacity: [1, 0] }, at(.4), len(.25), E.io));
  // Every component fades in exactly where it stands: nothing travels, slides or scales. Its placeholder fades out
  // over the same moment, so one turns into the other on the spot.
  const DUR = len(.45);
  const fadeIn = (el, t) => { el._tin = t; tw(el, { opacity: [0, 1] }, t, DUR, E.io); };
  const fadeOut = (el, t) => tw(el, { opacity: [1, 0] }, t, DUR, E.io);

  // browser: the window buttons, then the address field
  const wireDots = $$('#dots circle');
  $$('#rchrome .rdot').forEach((d, i) => { const t = at(.24 + i * .06); fadeIn(d, t); fadeOut(wireDots[i], t); });
  fadeIn(P('rurlbg'), at(.3));
  ['urlT', 'urlB'].forEach(id => fadeOut(P(id), at(.3)));

  // page: the sidebar panel is one of the window's surfaces; its contents and the main column come in one by one
  P('sidebar')._tin = at(.3);
  fadeIn($('.brand'), at(.4));
  fadeIn(P('pill'), at(.48));
  $$('.step').forEach((row, i) => fadeIn(row, at(.52 + i * .05)));
  fadeIn($('.progress'), at(.85));
  [['#s0 .logo', .5], ['#s0 h1', .58], ['#s0 .lede', .66], ['#optA', .76], ['#optB', .86], ['#s0 .chkrow', .96], ['#s0 .actions', 1.04]]
    .forEach(([sel, dt]) => fadeIn($(sel), at(dt)));
  $$('.rv').forEach(el => { if (el._tin == null) fadeIn(el, at(.6)); });

  items.forEach(it => {
    const host = it.src.closest('.rv') || it.src.closest('#pill') || it.src.closest('#sidebar');
    fadeOut(it.e, host ? host._tin : at(.3));
  });
  const tIn = at(1.04) + DUR + len(.04);
  tw(wirewin, { opacity: [1, 0] }, tIn, 0);
  return tIn;
}

// Number wave. A glowing, undulating front made of flickering digits rises from the bottom of the frame to the top and
// washes over everything; the real window is unveiled beneath it as it passes. Returns the time the window is fully in.
const WAVE = { lead: 90, tail: 320, amp: 44, cw: 11, ch: 17, font: 13, rate: 14, strip: 3 };   // sizes in screen px
function actWave() {
  const cv = $('#wave'), ctx = cv.getContext('2d');
  cv.width = W; cv.height = H;
  const s = cam1.s, wx0 = cam1.x - s, wy0 = cam1.y - s, wx1 = wx0 + (VW + 2) * s, wy1 = wy0 + (HT + 2) * s;   // the real window on screen
  const A = WAVE.amp, yFrom = H + WAVE.lead + A + 10, yTo = -(WAVE.tail + A + 10), TAU = 2 * Math.PI;
  const ease = u => .45 * u + .55 * u * u * (3 - 2 * u);
  const base = t => yFrom + (yTo - yFrom) * ease(Math.min(1, Math.max(0, (t - T_R) / D_R)));
  // the crest: two swells of different length drifting in opposite directions, so it rolls as it climbs
  const front = (x, t) => base(t) + A * (.62 * Math.sin(TAU * (x / W * .85 + .22 * t) + 1.1) + .38 * Math.sin(TAU * (x / W * 2.2 - .5 * t) + .4));
  const whenAbove = (x, y) => { for (let t = T_R; t < T_R + D_R; t += 1 / 240) if (front(x, t) <= y) return t; return T_R + D_R; };
  let tDone = T_R;
  for (let x = wx0; x <= wx1; x += 12) tDone = Math.max(tDone, whenAbove(x, wy0 - 4));

  // one column of the wave's glow, top to bottom: a faint halo ahead of the crest, a white crest, then a body that
  // runs pink to violet to blue as it thins out. Drawn once, then stamped along the crest every frame.
  const L = WAVE.lead + WAVE.tail, strip = document.createElement('canvas'); strip.width = 1; strip.height = L;
  const sc = strip.getContext('2d'), g = sc.createLinearGradient(0, 0, 0, L), at = d => (WAVE.lead + d) / L;
  [[-WAVE.lead, '255,255,255', 0], [-WAVE.lead * .45, '255,255,255', .1], [-9, '255,255,255', .5], [0, '255,255,255', .97], [12, '255,255,255', .92],
    [WAVE.tail * .11, '241,167,255', .74], [WAVE.tail * .36, '150,120,255', .5], [WAVE.tail * .7, '80,110,255', .2], [WAVE.tail, '80,110,255', 0]]
    .forEach(([d, rgb, a]) => g.addColorStop(at(d), `rgba(${rgb},${a})`));
  sc.fillStyle = g; sc.fillRect(0, 0, 1, L);

  const hash = (a, b) => { let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const cols = Math.ceil(W / WAVE.cw), rows = Math.ceil(H / WAVE.ch), cells = [];
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const x = i * WAVE.cw + WAVE.cw / 2, y = j * WAVE.ch + WAVE.ch / 2;
    cells.push({ i, x, y, id: j * cols + i, seed: hash(i + 91, j + 17), inWin: x >= wx0 && x <= wx1 && y >= wy0 && y <= wy1 });
  }
  const mix = (a, b, k) => `${Math.round(a[0] + (b[0] - a[0]) * k)},${Math.round(a[1] + (b[1] - a[1]) * k)},${Math.round(a[2] + (b[2] - a[2]) * k)}`;
  const VIOLET = [108, 60, 255], BLUE = [4, 82, 249], WHITE = [255, 255, 255], PINK = [241, 190, 255], INK = '38,30,170';
  const crest = new Float32Array(cols);

  fx('reveal', 0, 0, (p, t) => {
    // unveil the window below the crest
    if (t < T_R) { realwin.style.visibility = 'hidden'; realwin.style.clipPath = 'none'; }
    else if (t >= tDone) { realwin.style.visibility = 'visible'; realwin.style.clipPath = 'none'; }
    else {
      let pts = '', any = false;
      for (let x = wx0; x <= wx1 + 10; x += 10) {
        const ly = Math.min(HT + 3, Math.max(-1, (front(x, t) + 3 - cam1.y) / s + 1));
        if (ly < HT + 3) any = true;
        pts += `${((x - cam1.x) / s + 1).toFixed(2)}px ${ly.toFixed(2)}px,`;
      }
      realwin.style.visibility = any ? 'visible' : 'hidden';
      realwin.style.clipPath = `polygon(${pts}${VW + 3}px ${HT + 3}px,-1px ${HT + 3}px)`;
    }
    if (t < T_R || t >= T_R + D_R) { cv.style.display = 'none'; return; }
    cv.style.display = '';
    ctx.clearRect(0, 0, W, H);
    for (let x = 0; x < W; x += WAVE.strip) ctx.drawImage(strip, x, front(x + WAVE.strip / 2, t) - WAVE.lead, WAVE.strip, L);
    for (let i = 0; i < cols; i++) crest[i] = front(i * WAVE.cw + WAVE.cw / 2, t);
    const tick = Math.floor(t * WAVE.rate);
    ctx.font = `${WAVE.font}px Inconsolata, monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const c of cells) {
      const d = c.y - crest[c.i];                   // below the crest is positive: the wave has already passed
      if (d < -WAVE.lead || d > WAVE.tail) continue;
      let rgb, a;
      if (d < -8) {                                 // spray ahead of the crest
        const k = Math.pow(1 + d / WAVE.lead, 1.6);
        if (c.seed > k * .9) continue;
        rgb = '255,255,255'; a = .2 + .8 * k;
      } else if (d <= 16) {                         // on the bright crest itself: dark digits on light
        if (c.seed > .93) continue;
        rgb = INK; a = .88;
      } else {                                      // the body trailing behind, thinning out
        const k = Math.pow(1 - d / WAVE.tail, 1.25);
        if (c.seed > k * 1.2 + .02) continue;
        rgb = c.inWin ? mix(BLUE, VIOLET, k) : mix(PINK, WHITE, k); a = .25 + .7 * k;
      }
      ctx.fillStyle = `rgba(${rgb},${(a * (.6 + .4 * hash(c.id, tick))).toFixed(3)})`;
      ctx.fillText(Math.floor(hash(c.id + 7919, tick + Math.floor(c.seed * 5)) * 10), c.x, c.y);
    }
  });
  // each piece of UI settles into place as the crest passes it
  $$('.rv').forEach(el => {
    const b = rect(el), ta = whenAbove(cam1.x + (b.x + Math.min(b.w, 240) / 2) * s, cam1.y + (b.y + CH + b.h / 2) * s);
    tw(el, { opacity: [0, 1], y: [10, 0] }, ta - .02, .5, E.out);
  });
  const tMid = whenAbove((wx0 + wx1) / 2, (wy0 + wy1) / 2);
  tw($('#winshadow'), { opacity: [0, 1] }, tMid, tDone - tMid, E.io);
  tw($('#wirewin'), { opacity: [1, 0] }, tDone, 0);
  return tDone;
}

// Number pulse. A ring of flickering digits expands from the middle of the window; the real window appears inside it,
// and the ring carries on a little past the window's edge before it fades. Returns the time the window is fully in.
const PULSE = { pad: 200, cw: 11, ch: 17, font: 13, lead: 130, tail: 90, echo: 200, safe: 60, power: 2.2, rate: 14 };   // sizes in screen px
function actPulse() {
  const s = cam1.s, pad = PULSE.pad, cv = $('#pulse'), ctx = cv.getContext('2d');
  const pw = Math.round((VW + 2 * pad) * s), ph = Math.round((HT + 2 * pad) * s);   // canvas pixels = screen pixels at the wide shot
  cv.width = pw; cv.height = ph;
  cv.style.cssText = `left:${-pad}px;top:${-pad}px;width:${VW + 2 * pad}px;height:${HT + 2 * pad}px`;
  const ox = pw / 2, oy = ph / 2;
  const corner = Math.hypot(VW / 2, HT / 2) * s;            // ring radius that contains the whole window
  const rEnd = corner + pad * s * .85;
  const ease = u => 1 - Math.pow(1 - u, PULSE.power), inverse = v => 1 - Math.pow(1 - v, 1 / PULSE.power);
  const radius = t => rEnd * ease(Math.min(1, Math.max(0, (t - T_R) / D_R)));
  const timeAt = r => T_R + D_R * inverse(Math.min(1, r / rEnd));
  const tDone = timeAt(corner + 50);                          // the front (ragged by up to 35px) has cleared every corner

  const hash = (a, b) => { let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const smooth = (x, y) => {   // value noise, so the front of the ring is ragged rather than a perfect circle
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };
  const cells = [], cols = Math.ceil(pw / PULSE.cw), rows = Math.ceil(ph / PULSE.ch);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = i * PULSE.cw + PULSE.cw / 2, y = j * PULSE.ch + PULSE.ch / 2, wx = x / s - pad, wy = y / s - pad;
    cells.push({ x, y, dist: Math.hypot(x - ox, y - oy) + (smooth(i / 7, j / 5) - .5) * 70, seed: hash(i + 91, j + 17), id: j * cols + i,
      inWin: wx >= 0 && wx <= VW && wy >= 0 && wy <= HT });
  }

  // The window comes in one character cell at a time: everything well inside the ring is in (one circle), and the
  // cells along the ragged front are added individually, so the edge of the UI is made of digit-sized blocks.
  const winCells = cells.filter(c => c.inWin).map(c => Object.assign(c, {
    d0: Math.hypot(c.x - ox, c.y - oy),
    box: `M${((c.x - PULSE.cw / 2) / s - pad + 1).toFixed(2)} ${((c.y - PULSE.ch / 2) / s - pad + 1).toFixed(2)}h${(PULSE.cw / s + .05).toFixed(2)}v${(PULSE.ch / s + .05).toFixed(2)}h${(-PULSE.cw / s - .05).toFixed(2)}Z`,
  }));
  const WHITE = '214,240,255', BLUE = '0,202,151';   // the customer's accent, a green
  fx('reveal', 0, 0, (p, t) => {
    const r = radius(t);
    if (t < T_R) { realwin.style.visibility = 'hidden'; realwin.style.clipPath = 'none'; }
    else if (t >= tDone) { realwin.style.visibility = 'visible'; realwin.style.clipPath = 'none'; }
    else {
      const inner = Math.max(0, r - PULSE.safe), ri = inner / s, cx = VW / 2 + 1, cy = HT / 2 + 1;
      // the circle is wound clockwise like the cell boxes, so where they overlap the areas add up instead of cancelling
      let path = ri > 0 ? `M${(cx - ri).toFixed(2)} ${cy}a${ri.toFixed(2)} ${ri.toFixed(2)} 0 1 1 ${(2 * ri).toFixed(2)} 0a${ri.toFixed(2)} ${ri.toFixed(2)} 0 1 1 ${(-2 * ri).toFixed(2)} 0Z` : '';
      for (const c of winCells) if (c.dist < r && c.d0 >= inner - 14) path += c.box;
      realwin.style.visibility = 'visible'; realwin.style.clipPath = `path('${path}')`;
    }
    const rampIn = (t - (T_R - .18)) / .18, life = (t - T_R) / D_R;
    if (rampIn <= 0 || life >= 1) { cv.style.display = 'none'; return; }
    cv.style.display = '';
    const fade = Math.min(1, rampIn) * Math.min(1, (1 - life) / .22), tick = Math.floor(t * PULSE.rate);
    ctx.clearRect(0, 0, pw, ph);
    ctx.font = `${PULSE.font}px Inconsolata, monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const c of cells) {
      const d = c.dist - r;
      let k, a;
      if (d > 0) {                                   // ahead of the front, over the wireframe: digits thin out with distance
        if (d > PULSE.lead) continue;
        k = Math.pow(1 - d / PULSE.lead, 1.5);
        if (c.seed > k * 1.4 + .03) continue;
        a = .3 + .7 * k;
      } else if (d > -PULSE.tail) {                  // just behind it, on cells that have turned into UI
        k = Math.pow(1 + d / PULSE.tail, 1.4);
        if (c.seed > k * 1.5 + .03) continue;
        a = .25 + .75 * k;
      } else {                                       // a fainter echo ring following through the UI
        k = 1 - Math.abs(d + PULSE.echo) / 34;
        if (k <= 0 || c.seed > k * .55) continue;
        a = .5 * k;
      }
      ctx.fillStyle = `rgba(${c.inWin && d <= 0 ? BLUE : WHITE},${(fade * a * (.55 + .45 * hash(c.id, tick))).toFixed(3)})`;
      ctx.fillText(Math.floor(hash(c.id + 7919, tick + Math.floor(c.seed * 5)) * 10), c.x, c.y);
    }
  });
  // each piece of UI settles into place as the ring reaches it
  $$('.rv').forEach(el => {
    const b = rect(el), ta = timeAt(Math.hypot(b.x + b.w / 2 - VW / 2, b.y + CH + b.h / 2 - HT / 2) * s + 10);
    tw(el, { opacity: [0, 1], y: [10, 0] }, ta - .05, .5, E.out);
  });
  const tHalf = timeAt(corner * .5);
  tw($('#winshadow'), { opacity: [0, 1] }, tHalf, tDone - tHalf, E.io);
  tw($('#wirewin'), { opacity: [1, 0] }, tDone, 0);
  return tDone;
}

// One diagonal sweep colours in the whole window, browser chrome and page together, over the wireframe beneath it.
function act3() {
  fx('reveal', T_R, D_R, p => {
    if (p <= 0) { realwin.style.visibility = 'hidden'; return; }
    realwin.style.visibility = 'visible';
    let m = 'none';
    if (p < 1) { const rv = p * (1 + SOFT); m = `linear-gradient(${ANG}deg,#000 ${((rv - SOFT) * 100).toFixed(3)}%,transparent ${(rv * 100).toFixed(3)}%)`; }
    realwin.style.webkitMaskImage = m; realwin.style.maskImage = m;
  }, E.io);
  // each piece of UI settles into place just as the sweep reaches it
  $$('.rv').forEach(el => {
    const r = rect(el), pc = projWin(r.x + Math.min(r.w, 240) / 2, r.y + r.h / 2);
    const ta = T_R + ioInverse(Math.min(1, Math.max(0, (pc + SOFT * .5) / (1 + SOFT)))) * D_R;
    tw(el, { opacity: [0, 1], y: [12, 0] }, ta - .06, .55, E.out);
  });
  tw($('#winshadow'), { opacity: [0, 1] }, T_R + D_R * .3, D_R * .7, E.io);
  tw($('#wirewin'), { opacity: [1, 0] }, T_R + D_R, 0);
  return T_R + D_R;
}

// cursor
const cur = { el: $('#cursor'), x: 0, y: 0, free: 0 };
function curTo(x, y, tArr, dur) {
  const t0 = Math.max(cur.free, tArr - dur);
  tw(cur.el, { x: [cur.x, x], y: [cur.y, y] }, t0, Math.max(.12, tArr - t0), E.io);
  cur.x = x; cur.y = y; cur.free = tArr + .24;
}
function click(el, tArr, o = {}) {
  const r = rect(el), x = r.x + r.w * (o.fx ?? .5) + (o.dx ?? 0), y = r.y + r.h * (o.fy ?? .5) + (o.dy ?? 0) + (o.low ? 9 : 0);
  const d = Math.hypot(x - cur.x, y - cur.y);
  curTo(x, y, tArr, o.dur ?? Math.min(.8, Math.max(.4, d / 800)));
  const tc = tArr + .08;
  tw(cur.el, { s: [1, .84] }, tc - .06, .08, E.out); tw(cur.el, { s: [.84, 1] }, tc + .04, .18, E.out);
  const rp = document.createElement('div'); rp.className = 'rip'; rp.style.left = (x - 20) + 'px'; rp.style.top = (y - 20) + 'px';
  $('#clicks').appendChild(rp);
  tw(rp, { opacity: [0, 0] }, -1, 0); tw(rp, { opacity: [.9, 0], s: [.35, 1.25] }, tc, .45, E.out);
  return tc;
}
function press(btn, tc) { tw(btn, { '--press': [0, 1] }, tc - .02, .07, E.out); tw(btn, { '--press': [1, 0] }, tc + .08, .2, E.out); }

const texted = new Set();
function swapText(el, text, t) {
  if (!texted.has(el)) { texted.add(el); const init = el.textContent; fx(el, -1, 0, () => { el.textContent = init; }); }
  tw(el, { opacity: [1, 0] }, t, .12, E.in);
  fx(el, t + .12, 0, () => { el.textContent = text; });
  tw(el, { opacity: [0, 1] }, t + .13, .22, E.out);
}

function typeInto(f, text, t0, cps = 32, keep = '') {
  const tx = $('.tx', f), ca = $('.caret', f), d = text.length / cps;
  tw(f, { '--focus': [0, 1] }, t0, .12); tw(ca, { opacity: [0, 1] }, t0, 0);
  fx(tx, -1, 0, () => { tx.textContent = keep; });
  fx(tx, t0 + .1, d, p => { tx.textContent = text.slice(0, Math.round(p * text.length)); });
  for (let i = 0; i < text.length; i++) if (text[i] !== ' ') cue('key', t0 + .1 + (i + .5) / text.length * d, { i });
  const te = t0 + .1 + d + .1;
  tw(f, { '--focus': [1, 0] }, te, .12); tw(ca, { opacity: [1, 0] }, te, 0);
  return te;
}

function flow(T) {
  const R = id => $('#' + id);
  const rows = $$('.step'), pill = R('pill'), bar = R('progBar'), stepText = R('stepText');
  const screens = $$('.screen'), stepOf = [0, 1, 1, 1, 2, 3, 4, 5, 6];
  const PW = [50, 101, 151, 201, 252, 302, 324];
  let at = 0;

  function setStep(k, t) {
    const p = k - 1;
    tw(rows[p], { '--act': [1, 0] }, t, .22, E.io);
    tw(rows[p], { '--done': [0, 1] }, t + .1, .24, E.out);
    tw($('.d', rows[p]), { s: [.4, 1] }, t + .1, .36, E.back);
    if (k < 6) { tw(rows[k], { '--act': [0, 1] }, t + .06, .26, E.io); tw(pill, { y: [STEP_Y[p], STEP_Y[k]] }, t, .44, E.io); }
    else tw(pill, { opacity: [1, 0] }, t, .25, E.io);
    tw(bar, { width: [PW[p] + 'px', PW[k] + 'px'] }, t, .6, E.io);
    swapText(stepText, k < 6 ? `Step ${k + 1} of 6` : 'All 6 steps complete', t);
  }
  function go(n, t) {
    const o = screens[at], s = screens[n];
    MARKS['s' + at] = +(t - .2).toFixed(3);
    tw(o, { opacity: [1, 0], x: [0, -18] }, t, .2, E.in);
    tw(s, { opacity: [0, 1] }, t + .16, 0);
    const items = $$('.r', s);
    items.forEach((el, i) => { const ti = t + .18 + i * .05; el._tin = ti; tw(el, { opacity: [0, 1], y: [16, 0] }, ti, .46, E.out); });
    if (stepOf[n] !== stepOf[at]) setStep(stepOf[n], t + .05);
    at = n;
    return t + .18 + items.length * .05 + .2;
  }
  // scroll far enough to bring the button into view, stopping where the logo and heading are whole or gone, never sliced by the top edge
  const scrollFor = n => {
    const c = $('#s' + n + ' .content');
    let S = Math.max(0, Math.round(c.offsetHeight + 350 - (VH - 20)));
    if (!S) return 0;
    const lg = rect($('.logo', c)), h = rect($('h1', c));
    const sliced = r => r.y - S < 10 && r.y + r.h - S > 10;
    if (sliced(lg) || sliced(h) || (h.y - S >= 10 && h.y - S < 24)) S = Math.round(h.y - 28);
    return S;
  };

  // cursor enters
  const a0 = rect(R('optA'));
  cur.x = Math.min(VW - 90, a0.x + a0.w + 120); cur.y = a0.y + a0.h + 170;
  tw(cur.el, { opacity: [0, 1] }, T, .3, E.out);

  // 0 · Welcome: pick "Registered business", continue
  let tc = click(R('optA'), T + .85, { fx: .56, fy: .52 });
  tw(R('optA'), { '--sel': [0, 1] }, tc, .24, E.out);
  tc = click(R('b0'), tc + .62, { fx: .58, low: 1 }); press(R('b0'), tc);
  T = go(1, tc + .14);

  // 1 · Mobile number and date of birth
  let a = T - .25;
  a = typeInto(R('fPhone'), '+1 (214) 555-0111', a, 36);
  a = typeInto(R('fDob'), '04 / 12 / 1986', a + .12, 36);
  tc = click(R('b1'), a + .42, { fx: .64, low: 1 }); press(R('b1'), tc);
  T = go(2, tc + .14);

  // 2 · One-time code
  a = T - .1;
  $$('#otp .dg').forEach((d, i) => {
    const ti = a + i * .14;
    tw(d, { '--focus': [0, 1] }, ti - .1, .08);
    tw(d.firstElementChild, { opacity: [0, 1], s: [.5, 1] }, ti, .24, E.back);
    tw(d, { '--focus': [1, 0] }, ti + .12, .12);
  });
  tc = click(R('b2'), a + 5 * .14 + .42, { fx: .58, low: 1 }); press(R('b2'), tc);
  T = go(3, tc + .14);

  // 3 · Autofilled identity
  $$('#found .kv img').forEach((im, i) => tw(im, { opacity: [0, 1], s: [.3, 1] }, R('found')._tin + .32 + i * .11, .32, E.back));
  tc = click(R('b3'), T + .8, { fx: .7, low: 1 }); press(R('b3'), tc);
  T = go(4, tc + .14);

  // 4 · ID + selfie on the phone: each step resolves, then the card settles to "all done"
  const tr = $$('#s4 .tr');
  const ok = (row, t) => { tw(row, { '--ok': [0, 1] }, t, .26, E.out); tw($('.succ', row), { s: [.8, 1] }, t, .3, E.back); };
  const c4 = rect($('#s4 .content'));
  curTo(c4.x + c4.w + 46, c4.y + c4.h * .56, T + .15, .7);   // cursor waits off to the side while the phone does the work
  const t1 = T + .6; ok(tr[0], t1); tw(tr[1], { '--on': [0, 1] }, t1 + .12, .26);
  const t2 = t1 + .68; ok(tr[1], t2); tw(tr[2], { '--on': [0, 1] }, t2 + .12, .26);
  const t3 = t2 + .68; ok(tr[2], t3);
  const t4 = t3 + .32;
  const y0 = rect(R('b4')).y;
  R('hcard').style.height = '106px'; R('tl').style.marginTop = '16px'; R('nophone').style.height = '0px'; R('nophone').style.marginTop = '0px';
  const dy4 = rect(R('b4')).y - y0;
  R('hcard').style.height = ''; R('tl').style.marginTop = ''; R('nophone').style.height = ''; R('nophone').style.marginTop = '';
  tw(R('hcard'), { height: ['156px', '106px'] }, t4, .5, E.io);
  tw(R('layA'), { opacity: [1, 0] }, t4, .2, E.in);
  tw(R('layB'), { opacity: [0, 1] }, t4 + .18, .3, E.out);
  tw(R('illoDone'), { s: [.5, 1] }, t4 + .18, .45, E.back);
  tw(R('tl'), { marginTop: ['24px', '16px'] }, t4, .5, E.io);
  tw(R('nophone'), { opacity: [1, 0] }, t4, .2, E.in);
  tw(R('nophone'), { height: ['18px', '0px'], marginTop: ['12px', '0px'] }, t4, .5, E.io);
  tw(R('b4'), { '--dis': [1, 0] }, t4 + .25, .3, E.out);
  MARKS.s4qr = +(t1 - .1).toFixed(3);
  tc = click(R('b4'), t4 + .95, { dy: dy4, fx: .58, low: 1 }); press(R('b4'), tc);
  T = go(5, tc + .14);

  // 5 · Business details
  a = T - .3;
  a = typeInto(R('fName'), 'Brightline Freight LLC', a, 50);
  a = typeInto(R('fAddr'), '2201 Commerce St, Dallas, TX 75201', a + .08, 58);
  a = typeInto(R('fUnit'), 'Suite 410', a + .08, 46);
  a = typeInto(R('fEin'), '84-3920175', a + .08, 46);
  tc = click(R('b5'), a + .4, { fx: .58, low: 1 }); press(R('b5'), tc);
  T = go(6, tc + .14);

  // 6 · Owners
  const S6 = scrollFor(6);
  tc = click(R('fOwn'), T + .4, { fx: .32 });
  const te = typeInto(R('fOwn'), '55', tc, 8, '0');
  tc = click(R('cbCtl'), te + .38);
  tw(R('cbCtl'), { '--chk': [0, 1] }, tc, .18, E.out);
  let ts = tc + .3;
  if (S6 > 0) { tw(R('c6'), { y: [0, -S6] }, ts, .7, E.io); ts += .5; }
  tc = click(R('b6'), ts + .4, { dy: -S6, fx: .58, low: 1 }); press(R('b6'), tc);
  T = go(7, tc + .14);

  // 7 · Review: scroll to the attestation, certify, submit
  const S7 = scrollFor(7), dS = S7 > 400 ? 1.3 : .95;
  a = T + .2;
  MARKS.s7top = +a.toFixed(3);
  if (S7 > 0) { tw(R('c7'), { y: [0, -S7] }, a, dS, E.io); a += dS; }
  tc = click(R('cbCert'), a + .32, { dy: -S7 });
  tw(R('cbCert'), { '--chk': [0, 1] }, tc, .18, E.out);
  tc = click(R('b7'), tc + .58, { dy: -S7, fx: .58, low: 1 }); press(R('b7'), tc);
  T = go(8, tc + .14);

  // 8 · Submitted
  tw(cur.el, { opacity: [1, 0] }, T + .5, .4, E.io);
  MARKS.s8 = +(T + 1.2).toFixed(3);
  return T + 2.5;
}

// A line of focus that follows the action: [time, the window's y in focus, blur as a share of the shot's own] keys,
// eased from one to the next.
const focusKeys = (x, keys) => t => {
  let i = 0; while (i < keys.length - 2 && t >= keys[i + 1][0]) i++;
  const a = keys[i], b = keys[i + 1], u = E.io(Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0]))));
  return { x, y: a[1] + (b[1] - a[1]) * u, gain: a[2] + (b[2] - a[2]) * u };
};
// Shift a shot's pulled line of focus so that at time t it runs through the shot's own focal point (fx, fy), the one its
// canvas frame sets. The film then matches that frame at that moment and keeps the same offset from whatever the line
// follows for the rest of the shot.
const pinFocus = (sh, t) => {
  const f = sh.focus(t), q = project(poseOf(sh, (t - sh.t0) / (sh.t1 - sh.t0)), f.x, f.y);
  sh.focusOff = { x: sh.fx * W - q.x, y: sh.fy * H - q.y };
};
// The window y, at window x, that a shot's own line of focus runs through as the shot begins.
function focusedY(sh, x) {
  const p = poseOf(sh, 0), gx = -Math.tan(p.ry * DEG) / Math.cos(p.rx * DEG), gy = Math.tan(p.rx * DEG);
  if (!gx && !gy) return p.ty;                     // square-on: everything is at one depth
  const side = y => { const q = project(p, x, y); return gx * (q.x - p.fx * W) + gy * (q.y - p.fy * H); };   // which side of the line (x, y) is on
  let lo = p.ty - 600, hi = p.ty + 600;
  if (side(lo) * side(hi) > 0) return p.ty;        // the line does not cross this stretch of the page: stay on the camera's own point
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (side(lo) * side(m) <= 0) hi = m; else lo = m; }
  return (lo + hi) / 2;
}
let refocus = () => {};   // set by shortFlow: works the lines of focus out again after a shot's camera changes

// The short flow. Once the UI is in, and with the camera still sliding down the page, the welcome screen is used:
// "Registered business" is picked and Continue pressed (by a round cursor on this screen; on the later screens a ring
// spreads from each point touched). As the screen changes
// the film cuts to the close angle, where the ID check runs on the phone while the page follows it step by step.
// Continue is pressed again, the film cuts to the other side, and the business's details are typed in. Continue is
// pressed a last time and the last screen comes on under the same camera. Then the window fades away,
// leaving the backdrop to the closing cards.
function shortFlow() {
  const R = id => $('#' + id);
  const pop = (el, t, from = .8, d = .4) => tw(el, { s: [from, 1] }, t, d, E.back);
  const tap = (el, t, ax = .5, ay = .5, cls = '') => {
    const r = rect(el), rp = document.createElement('div');
    rp.className = 'rip' + cls; rp.style.left = (r.x + r.w * ax - 20) + 'px'; rp.style.top = (r.y + r.h * ay - 20) + 'px';
    R('clicks').appendChild(rp);
    tw(rp, { opacity: [0, 0] }, -1, 0); tw(rp, { opacity: [.9, 0], s: [.35, 1.6] }, t, .5, E.out);
  };

  // The welcome screen, in the cards shot's view. Once the UI lies flat a round cursor comes in from the lower right,
  // goes to "Registered business" and presses it, stays there for WELCOME.wait, then goes to Continue and presses that.
  // It lies on the page like the rings its presses send out, so it is seen at the page's angle and in its focus. The
  // points pressed are beside the words, not on them.
  const T = T_LINES, tSel = T + WELCOME.sel, tBtn = T + WELCOME.btn, tGo = T + WELCOME.go;
  const optA = R('optA'), b0 = R('b0');
  const spot = (el, ax, ay) => { const r = rect(el); return { x: r.x + r.w * ax, y: r.y + r.h * ay }; };
  const A_AT = [.72, .5], B_AT = [.62, .5], pA = spot(optA, ...A_AT), pB = spot(b0, ...B_AT), p0 = { x: pB.x + 200, y: pB.y + 60 };
  const dot = document.createElement('div'), tLeave = tSel + WELCOME.wait;
  // its look (see .dot in styles.css): ?pointer=white is the white disc it was; ?dotc=r:g:b, ?dota= and ?dotp= try other fills
  const POINTER = { white: Q.get('pointer') === 'white', c: qv('dotc', [24, 32, 48]), a: qn('dota', .3), p: qn('dotp', .1) };
  dot.className = 'dot' + (POINTER.white ? ' white' : '');
  dot.style.setProperty('--dc', POINTER.c.join(' ')); dot.style.setProperty('--da', POINTER.a); dot.style.setProperty('--dp', POINTER.p);
  R('clicks').appendChild(dot);
  tw(dot, { opacity: [0, 1] }, tSel - 1.3, .4, E.out);
  // The pointer moves the way a hand moves one: it sets off quickly and slows all the way in, along a path that bows
  // a little to one side, and it rests on its target for a moment before it presses. It used to run a straight line
  // at an even ease-in-out and press as it arrived (the user, 2026-11-13: "every time the cursor moves, there should
  // be more realistic movement. Rather than a linear movement. For example, it should move maybe gradually and then
  // press, but do what is probably best and keep it the same time length"). Each move takes the time it took, from
  // setting off to the press: `rest` of that is the pause on the target, `bow` how far the path leaves the straight
  // line at its middle, as a share of the way.
  const reach = u => 1 - Math.pow(1 - Math.pow(u, 1.8), 3), rest = .17;   // fastest a little over a third of the way through its time
  const glide = (a, b, t0, t1, bow) => {
    const d = t1 - rest - t0, len = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
    tw(dot, { x: [a.x, b.x], y: [a.y, b.y] }, t0, d, reach);
    tw(dot, { '--bx': [0, nx * len * bow], '--by': [0, ny * len * bow] }, t0, d, u => Math.sin(Math.PI * reach(u)));
  };
  glide(p0, pA, tSel - 1.25, tSel, .07);
  glide(pA, pB, tLeave, tBtn, -.06);
  for (const t of [tSel, tBtn]) {   // a press: it shrinks and darkens (--p), then lets go
    tw(dot, { s: [1, .78], '--p': [0, 1] }, t - .06, .08, E.out); tw(dot, { s: [.78, 1], '--p': [1, 0] }, t + .06, .2, E.out);
  }
  tw(dot, { opacity: [1, 0] }, tGo, .18, E.in);
  cue('click', tSel); cue('select', tSel + .07); cue('ready', tSel + .4); cue('click', tBtn); cue('leave', tGo);
  tap(optA, tSel, ...A_AT, ' g'); tw(optA, { '--sel': [0, 1] }, tSel + .05, .3, E.out);   // ' g': the ring of a press is gray here, like the cursor
  tap(b0, tBtn, ...B_AT, ' g'); press(b0, tBtn + .05);
  // What is in use stands above the page (see lift). The card stands up once it has been pressed, and stays up,
  // picked, until the screen has gone. Continue cannot be pressed until a card is picked: it is grey until then,
  // and once the card is picked it comes alive and stands up, until it is pressed down (the user, 2026-11-12, of a
  // take in which the card rose as the cursor came over it and Continue was blue from the start: "registered
  // businss should only popup after press. continued should be disabled until its selected, the popuped"). A
  // shimmer crosses each as it comes up.
  // Coming alive and standing up are one move: the button's colour follows its height, over the same time and at
  // the same pace (`alive`, with the time its lift starts). It used to turn its colour first, flat on the page,
  // mostly before it began to rise (the user, 2026-11-16, with a still of it green and not yet up: "Continue
  // button, color, background color, and the way it pops up should happen at the same time rather than
  // separately"). ?alive=before is that take: `before` is when its colour set off and how long it took.
  const ALIVE_BEFORE = Q.get('alive') === 'before';
  const alive = (btn, tUp, before) => (ALIVE_BEFORE ? tw(btn, { '--dis': [1, 0] }, before[0], before[1], E.out) : tw(btn, { '--dis': [1, 0] }, tUp, LIFT.up, E.io));
  alive(b0, tSel + .34, [tSel + .1, .3]);
  lift(optA, tSel + .02, tGo + .3, { shimmer: tSel + .14 });
  lift(b0, tSel + .34, tBtn - .02, { kind: 'blue', down: .14, shimmer: tSel + .46 });
  tw(R('s0'), { opacity: [1, 0], x: [0, -18] }, tGo, .22, E.in);   // the welcome content leaves...

  // ...and on the cut to the close angle the ID check's parts rise in one after another
  const tCut = SHOT.flow.t0, sv = R('sv');
  tw(sv, { opacity: [0, 1] }, tCut, 0); cue('cut', tCut);
  $$('.r', sv).forEach((el, i) => { el._tin = tCut + .04 + i * .06; tw(el, { opacity: [0, 1], y: [16, 0] }, el._tin, .5, E.out); cue('row', el._tin, { i }); });

  // the sidebar: two steps are done and the third is now the current one
  const rows = $$('.step'), done = (row, t) => { tw(row, { '--done': [0, 1] }, t, .24, E.out); tw($('.d', row), { s: [.4, 1] }, t, .36, E.back); };
  tw(rows[0], { '--act': [1, 0] }, tGo, .22, E.io); done(rows[0], tGo + .1); done(rows[1], tGo + .24);
  tw(rows[2], { '--act': [0, 1] }, tGo + .3, .26, E.io);
  tw(R('pill'), { y: [STEP_Y[0], STEP_Y[2]] }, tGo, .6, E.io);
  tw(R('progBar'), { width: ['50px', '151px'] }, tGo, .7, E.io);
  swapText(R('stepText'), 'Step 3 of 6', tGo);

  // The ID check. While a step is in progress its line runs down toward the next one; when it succeeds, its badge
  // turns over and the next step lights up. The card above changes with the stage.
  const [r1, r2, r3] = [R('vr1'), R('vr2'), R('vr3')];
  const start = (row, t) => { tw(row, { '--on': [0, 1] }, t, .28, E.out); pop($('.vc', row), t, .78); pop($('.prog', row), t + .06, .85, .34); };
  const succeed = (row, t) => { tw(row, { '--ok': [0, 1] }, t, .26, E.out); pop($('.succ', row), t, .8, .36); pop($('.vc', row), t, .9, .36); };
  const line = (row, t0, t1) => tw($('.vcn i', row), { '--fill': [0, 1] }, t0, t1 - t0, E.io);
  // The status card's picture builds itself as it appears, each in its own way and with no bounce: its blue shape
  // comes up first, the grey one slides out from behind it, then its details arrive one after another (the phone's
  // speaker and button, the ID's head, shoulders and two lines, which grow from their left ends) and a tick draws
  // on along its length. Each used to pop in whole, a little past its size and back (the user, 2026-11-12, with
  // stills of the three: "can u animate each icon on appearance better").
  const illoIn = (id, t) => {
    const q = c => $(`#${id} .ill ${c}`), main = q('.i-main'), back = q('.i-back'), chk = q('.i-chk');
    tw(main, { opacity: [0, 1] }, t, .2, E.out); tw(main, { '--sx': [.84, 1], '--sy': [.84, 1], '--ty': [id === 'vA' ? 5 : 0, 0] }, t, .36, E.out);
    tw(back, { opacity: [0, 1] }, t + .1, .2, E.out);
    tw(back, { '--tx': [{ vA: -10, vB: -8, vC: -9 }[id], 0], '--ty': [{ vA: 0, vB: -10, vC: 9 }[id], 0] }, t + .1, .38, E.out);
    [['.i-a', .16], ['.i-b', .22]].forEach(([c, d]) => { const el = q(c); if (el) { tw(el, { opacity: [0, 1] }, t + d, .2, E.out); tw(el, { '--sx': [.6, 1], '--sy': [.6, 1] }, t + d, .28, E.out); } });
    [['.i-l1', .26], ['.i-l2', .34]].forEach(([c, d]) => { const el = q(c); if (el) { tw(el, { opacity: [0, 1] }, t + d, 0); tw(el, { '--sx': [0, 1] }, t + d, .28, E.out); } });
    if (chk) { tw(chk, { opacity: [0, 1] }, t + .24, 0); tw(chk, { '--off': [1, 0] }, t + .24, .34, E.io); }
  };
  const card = (from, to, t) => { tw(from, { opacity: [1, 0] }, t, .2, E.in); tw(to, { opacity: [0, 1] }, t + .18, .3, E.out); illoIn(to.id, t + .18); };
  const tIn = r1._tin + .5, tB = tIn + 1.15, tC1 = tB + 1.2, tC2 = tC1 + 1;
  pop($('.vc', r1), r1._tin + .1, .7, .45);       // the first step's icon lands with a small bounce
  const phone = $('#vA .villo');                  // the phone lands, then buzzes once as the text arrives
  illoIn('vA', R('vcard')._tin + .1);
  [[0, -7, .08], [-7, 6, .12], [6, -4, .12], [-4, 0, .1]].reduce((t, [a, b, d]) => { tw(phone, { r: [a, b] }, t, d, E.io); return t + d; }, tIn + .15);
  line(r1, tIn + .1, tB);                         // link sent
  succeed(r1, tB); start(r2, tB + .12); card(R('vA'), R('vB'), tB + .1);
  line(r2, tB + .4, tC1);                         // the ID is being photographed
  succeed(r2, tC1); start(r3, tC1 + .12);         // then the selfie
  succeed(r3, tC2);
  cue('buzz', tIn + .15); cue('ok', tB, { i: 0 }); cue('ok', tC1, { i: 1 }); cue('ok', tC2, { i: 2 }); cue('done', tC2 + .36); cue('ready', tC2 + .66);
  card(R('vB'), R('vC'), tC2 + .15);              // all done: the button comes alive
  alive(R('bv'), tC2 + .6, [tC2 + .45, .35]);
  // the status card stands above the page while the check runs; once it is done the card comes down and Continue
  // comes alive as it stands up, until it is pressed
  lift(R('vcard'), tIn - .1, tC2 + .5, { kind: 'gray', shimmer: tIn + .05 });

  // Continue is pressed. As the screen changes the film cuts again, to the business details' own angle, and that
  // screen rises in. The sidebar moves on a step, and the details are typed in field by field.
  // Continue starts up at tC2 + .6 and has come up .36 s later (LIFT.up); it is pressed 1 s after that, once the
  // shine across it has long settled. It was pressed .24 s after it had come up (the user, 2026-11-12, with a still
  // of it just up, the shine still on its way: "after the conmtninue here , press 1s").
  const tBtn2 = tC2 + 1.97, tGo2 = tBtn2 + AFTER_PRESS, tCut2 = SHOT.biz.t0, tOut = SHOT.done.t1, s5 = R('s5');
  tap(R('bv'), tBtn2); press(R('bv'), tBtn2 + .05); cue('click', tBtn2); cue('leave', tGo2); cue('cut', tCut2);
  lift(R('bv'), tC2 + .6, tBtn2 - .02, { kind: 'blue', down: .14, shimmer: tC2 + .62 });
  tw(sv, { opacity: [1, 0], x: [0, -18] }, tGo2, .22, E.in);
  tw(s5, { opacity: [0, 1] }, tCut2, 0);
  $$('.r', s5).forEach((el, i) => { el._tin = tCut2 + .04 + i * .06; tw(el, { opacity: [0, 1], y: [16, 0] }, el._tin, .5, E.out); cue('row', el._tin, { i }); });
  tw(rows[2], { '--act': [1, 0] }, tGo2, .22, E.io); done(rows[2], tGo2 + .1);
  tw(rows[3], { '--act': [0, 1] }, tGo2 + .16, .26, E.io);
  tw(R('pill'), { y: [STEP_Y[2], STEP_Y[3]] }, tGo2, .5, E.io);
  tw(R('progBar'), { width: ['151px', '201px'] }, tGo2, .6, E.io);
  swapText(R('stepText'), 'Step 4 of 6', tGo2);
  const typed = [];   // when each field starts
  let a = R('fName')._tin + .45;
  for (const [id, text, cps] of [['fName', 'Brightline Freight LLC', 46], ['fAddr', '2201 Commerce St, Dallas, TX 75201', 56], ['fUnit', 'Suite 410', 40], ['fEin', '84-3920175', 40]]) {
    // the field being typed in stands above the form; it comes down as the next one comes up
    const t0 = a, te = typeInto(R(id), text, a, cps);
    lift(R(id), t0 - .04, te + .2, { up: .3 });
    typed.push(a); a = te + .1;
  }
  const tTyped = a;

  // Continue is pressed once more. As the screen changes the film goes over to the last screen's shot, whose view is
  // the same, and that screen rises in: the application is in (Figma 1088:27104). The sidebar runs on to its last
  // step, which is ticked and carries a chevron. The shot begins as the old screen has gone (BIZ_LEN).
  const ss = R('ss'), tBtn3 = tTyped + .9, tGo3 = tBtn3 + AFTER_PRESS, tCut3 = SHOT.done.t0;
  tap(R('b5'), tBtn3); press(R('b5'), tBtn3 + .05); cue('ready', tTyped + .01); cue('click', tBtn3); cue('leave', tGo3); cue('cut', tCut3); cue('success', tCut3 + .32);
  lift(R('b5'), tTyped - .05, tBtn3 - .02, { kind: 'blue', up: .3, down: .14, shimmer: tTyped + .02 });
  tw(s5, { opacity: [1, 0], x: [0, -18] }, tGo3, .22, E.in);
  tw(ss, { opacity: [0, 1] }, tCut3, 0);
  let tIn3 = tCut3;
  $$('.r', ss).forEach((el, i) => { el._tin = tCut3 + .04 + i * .07; tw(el, { opacity: [0, 1], y: [16, 0] }, el._tin, .5, E.out); tIn3 = el._tin + .5; cue('row', el._tin, { i }); });
  tw(rows[3], { '--act': [1, 0] }, tGo3, .22, E.io); done(rows[3], tGo3 + .1); done(rows[4], tGo3 + .22);
  tw(rows[5], { '--act': [0, 1], '--chev': [0, 1] }, tGo3 + .3, .26, E.io);
  tw(R('pill'), { y: [STEP_Y[3], STEP_Y[5]] }, tGo3, .6, E.io);
  tw(R('progBar'), { width: ['201px', '302px'] }, tGo3, .7, E.io);
  swapText(R('stepText'), 'Step 6 of 6', tGo3);
  // That screen holds, and then the window goes the way a UI goes in Linear's films: it dims out and loses focus in the
  // same moment, leaving the bare backdrop for the closing line.
  const tFade = tIn3 + SUBMIT.hold;
  tw(world, { opacity: [1, 0] }, tFade, SUBMIT.fade, E.io); cue('away', tFade, { d: SUBMIT.fade });
  fx('goes', tFade, SUBMIT.fade, p => { world.style.filter = p > 0 && p < 1 ? `blur(${(p * SUBMIT.blur).toFixed(2)}px)` : ''; }, E.in);
  // Both screens under this view are read as a whole, so its lens keeps the centre column sharp and blurs what is
  // around it (the user, of the first take of the last screen: "the blur should appear around the center ui. its a
  // little blurred up top"). The page's depth runs across the frame, far on the left and near on the right. The
  // sharp zone begins SUBMIT.pad beyond the column's far corner and stops SUBMIT.near of the column's depth short
  // of its near one, so the column's near corner goes soft, as the near side does in the still this angle is
  // after. Beyond the zone the blur grows SUBMIT.around times as fast as the shot's own.
  const corners = el => { const r = rect(el); return [0, 1].flatMap(i => [0, 1].map(j => [r.x + r.w * i, r.y + r.h * j + CH])); };   // a column's corners, as points of the window
  const columnLens = at => (t, p) => {
    const gx = -Math.tan(p.ry * DEG) / Math.cos(p.rx * DEG), gy = Math.tan(p.rx * DEG), gl = Math.hypot(gx, gy);
    if (p.square || gl < 1e-9) return null;
    const nx = gx / gl, ny = gy / gl, across = (x, y) => nx * (x - W / 2) + ny * (y - H / 2);   // px across the lens from the frame's centre, at right angles to the line of focus; more is nearer
    const ds = at.map(([x, y]) => { const q = project(p, x, y); return across(q.x, q.y); }), far = Math.min(...ds), near = Math.max(...ds);
    const lo = far - SUBMIT.pad, hi = near - SUBMIT.near * (near - far), d = (lo + hi) / 2;
    return { fx: .5 + nx * d / W, fy: .5 + ny * d / H, zone: (hi - lo) / 2, gain: p.gain * SUBMIT.around };
  };
  SHOT.biz.lens = columnLens(corners($('.content', s5)));
  SHOT.done.lens = columnLens(corners($('.content', ss)));

  // Focus follows the action. In the cards shot's view it starts where that shot's fixed line of focus was and goes to
  // each thing touched. Under the close camera it goes to whichever step is changing, and once the check is done the
  // lens stops down so that the whole column comes into focus; the line the canvas frame sets is where it sits while
  // the ID is in progress, the stage that frame shows (pinFocus). The business details and the last screen keep
  // their centre column sharp (columnLens, above).
  const X = 912, mid = el => { const r = rect(el); return r.y + r.h / 2 + CH; };   // mid: an element's middle, as a y of the window
  const yA = mid(optA), yBtn = mid(b0);
  if (Q.has('flowblur')) SHOT.flow.gain = qn('flowblur', SHOT.flow.gain);
  // The badges at the right of the ID check's rows lie further off than the rows' words, so the lens blurred them
  // while the words beside them were sharp (the user, 2026-11-12, of a still of it: "the blur should not cover the
  // right badges"). The lens leaves each row's badge sharp, with 12px round it.
  {
    const pad = 12, quads = [R('vr1'), R('vr2'), R('vr3')].map(row => {
      const rs = $$('.vbadge', row).map(rect), x0 = Math.min(...rs.map(r => r.x)) - pad, x1 = Math.max(...rs.map(r => r.x + r.w)) + pad, y0 = Math.min(...rs.map(r => r.y)) - pad + CH, y1 = Math.max(...rs.map(r => r.y + r.h)) + pad + CH;
      return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    });
    SHOT.flow.lens = (t, p) => ({ holes: sharpHoles(p, quads) });
  }
  SHOT.flow.focus = focusKeys(X, [[tCut, 566, 1], [tB - .1, 566, 1], [tB + .5, 673, 1], [tC1 - .1, 673, 1], [tC1 + .45, 740, 1], [tC2 + .1, 740, 1], [tC2 + .9, 700, .45], [tCut2, 700, .45]]);
  // What follows from the shots' cameras, worked out again whenever one changes (setShots): the reveal starts on the
  // cards shot's own line of focus, and the flow's line is pinned to the one its frame sets.
  // Once the UI lies flat the welcome screen's blur eases down to WELCOME.blur of the shot's own, and stays there
  // through the two presses to the cut (the user asked for a little less blur from there on, and later, of Continue
  // left soft while the card was picked: "u blurred too much of bottom here"). The line of focus is on the card
  // while it is picked, and goes to Continue as Continue comes alive and stands up, ahead of the cursor. One take
  // kept everything from the card to Continue sharp instead; the user took the pull back ("like beofre shift the
  // blur from the selection to continue"). The pull sets off .5 s after the press on the card and takes .5 s; it set
  // off after .3 (the user, 2026-11-12, with a still of the picked card sharp and Continue soft: "before
  // transitioning the blur here, wait 0.5s", "after press").
  refocus = () => {
    const opened = t => E.io(Math.min(1, Math.max(0, (t - T - 1.2 - DECODE_MORE) / .5)));
    const line = focusKeys(X, [[T, focusedY(SHOT.reveal, X), 1], [tSel - .2, yA, 1], [tSel + .5, yA, 1], [tSel + 1, yBtn, 1], [tCut, yBtn, 1]]);
    SHOT.reveal.focus = t => { const f = line(t); f.gain *= 1 - (1 - WELCOME.blur) * opened(t); return f; };
    pinFocus(SHOT.flow, tB + .6);
  };
  refocus();
  Object.assign(MARKS, { fSel: tSel + .45, fBtn: tBtn + .2, fGo: tGo + .12, fCut: tCut + .3, fA: tIn + .6, fB: tB + .7, fC1: tC1 + .6, fDone: tC2 + 1, fBtn2: tBtn2 + .2,
    fCut2: tCut2 + .3, fType1: typed[0] + .3, fType2: typed[1] + .45, fType4: typed[3] + .3, fBiz: tTyped + .2, fIn: tIn3 + .6, fOut: tOut - .25 });
}

// The closing card, on the backdrop alone: a line about the product.
const LINE_DRIFT = qn('linedrift', 12);   // how far the closing line travels down the frame while it is up, in px
function outro(T) {
  const R = id => $('#' + id);
  R('outro').style.display = 'block';
  // The line about the product, one line of type after the other. Each fades in where it stands, and the whole
  // card drifts down the frame at one steady pace from the moment it appears until it has gone: LINE_DRIFT px in
  // all, half of it above the frame's centre and half below (the user, 2026-11-12: "it can move y from top to bottom
  // but only a little just a teeny bit"). That is the only movement in it; the lines used to rise 18px as they came in.
  const t2 = T + .25, o2 = R('o2');
  tw(o2, { opacity: [0, 1] }, t2, 0);
  $$('.ol', o2).forEach((ln, i) => { tw(ln, { opacity: [0, 1] }, t2 + i * .14, .6, E.out); cue('text', t2 + i * .14, { i }); });
  // Upright type is set on whole pixel rows, so moved by a fraction of a pixel a frame it would tick down a row at a
  // time. The card is its own layer (will-change), which is moved as a picture, by fractions of a pixel.
  o2.style.willChange = 'transform';
  // Upright type is set on whole pixel rows, so at this pace it would tick down a row every quarter of a second. A
  // hundredth of a degree of turn, far too little to see, takes it off the rows, and it glides (0.06px a frame).
  tw(o2, { y: [-LINE_DRIFT / 2, LINE_DRIFT / 2], r: [.01, .01] }, t2, 3.2, E.lin);
  tw(o2, { opacity: [1, 0] }, t2 + 2.85, .35, E.in);
  Object.assign(MARKS, { o2: t2 + 1.5 });
}
// The film's clips as the canvas numbers them, in the film's real seconds: the cards shot and its reveal are one clip,
// and the closing card is one.
const CLIP_NAMES = { bar: 'Browser bar', side: 'Sidebar', cards: 'Option cards', flow: 'ID check', biz: 'Business details', done: 'Application is in', outro: 'Line about the product' };
function clipList() {
  const clips = [];
  for (const g of WARP || []) {
    if (g.key === 'reveal') { clips[clips.length - 1].end = g.r1; continue; }
    clips.push({ name: CLIP_NAMES[g.key] || g.key, start: g.r0, end: g.r1, shot: TWEAKED.includes(g.key) ? g.key : null });
  }
  return clips.map(c => ({ name: c.name, start: +c.start.toFixed(3), end: +c.end.toFixed(3), shot: c.shot }));
}
// A shot's camera in the terms of its frame's Tweaks on the canvas, which is also what the clip editor reads and sets.
// posX and posY are where in the frame the point the camera is on sits (on the canvas, where the window was dragged to).
const TWEAKED = ['bar', 'side', 'cards', 'flow', 'biz', 'done'];
const r2 = v => Math.round(v * 100) / 100;
const tweaksOf = sh => ({ cameraX: sh.a.tx, cameraY: sh.a.ty, moveX: r2(sh.b.tx - sh.a.tx), moveY: r2(sh.b.ty - sh.a.ty), posX: sh.ox, posY: sh.oy,
  focusX: r2(sh.fx * 100), focusY: r2(sh.fy * 100), depthBlur: sh.gain, rotateX: sh.rx, rotateY: sh.ry, rotateZ: sh.rz, scale: sh.s, perspective: sh.persp });
function setTweaks(sh, t) {
  const v = tweaksOf(sh);
  for (const k in v) if (t[k] !== null && t[k] !== '' && Number.isFinite(+t[k])) v[k] = +t[k];
  sh.a = { tx: v.cameraX, ty: v.cameraY }; sh.b = { tx: v.cameraX + v.moveX, ty: v.cameraY + v.moveY };
  sh.ox = v.posX; sh.oy = v.posY; sh.fx = v.focusX / 100; sh.fy = v.focusY / 100; sh.gain = Math.max(0, v.depthBlur);
  sh.rx = v.rotateX; sh.ry = v.rotateY; sh.rz = v.rotateZ; sh.s = v.scale || sh.s; sh.persp = v.perspective || sh.persp;
}
// How fast the page passes under a shot's camera: screen px a second, at the point of the window the camera is on. The
// film keeps this the same in every shot (the user's rule, 2026-11-11), so a shot's move and its length go together:
// INFO.speeds lists them, and a shot that is given a new length or a new move needs the other set to match.
const camSpeed = sh => {
  const du = 1e-3, p0 = poseOf(sh, 0), q = project(poseOf(sh, du), p0.tx, p0.ty);
  return Math.hypot(q.x - p0.ox, q.y - p0.oy) / (du * (sh.t1 - sh.t0) * sh.stretch);
};
let lastSeek = null;
// setShots({ flow: { scale: 2, focusY: 40 } }) re-frames shots while the page is open; the frame on screen follows.
window.setShots = map => {
  for (const k of TWEAKED) if (map && map[k] && SHOT[k]) setTweaks(SHOT[k], map[k]);
  carryOn(); refocus(); lensKey = null;
  if (lastSeek != null) window.seek(lastSeek);
};
function build() {
  buildGrain(); buildChrome(); buildRealChrome(); buildSteps();
  if (ANGLES) { buildUiFade(); buildLenses(); buildLight(); }
  buildLand();
  $('#clicks').style.cssText = 'position:absolute;left:0;top:0';
  const items = buildWire();
  if (ANGLES) { act1Angles(); act2Angles(items); } else { act1(); act2(items); }
  if (ANGLES && !Q.has('nobp')) (HUD ? buildHud : buildBlueprint)(items);
  buildTrails();
  if (HUD) buildDust();
  const reveals = { build: () => actBuild(items), wave: actWave, pulse: actPulse, sweep: act3 };
  const tIn = FLAT ? T_R + D_R : (reveals[REVEAL] || reveals.build)();   // when the real window is fully in
  if (SHORT) {   // no nine-screen walk-through and no cursor
    cur.el.style.display = 'none';
    const withFlow = ANGLES && FLOW, keep = withFlow ? ['s0', 'sv', 's5', 'ss'] : ['s0'];
    $$('.screen').forEach(sc => { if (!keep.includes(sc.id)) sc.style.display = 'none'; });
    // The canvas frames show the ID check and the business details in the middle of the page, like the welcome screen,
    // and their cameras are set against that; the product's own layout starts a tall column 175px down instead.
    if (withFlow) for (const id of ['sv', 's5', 'ss']) $('#' + id).style.padding = '0';
    // the 16:9 cut ends when its last shot does; the 3:4 cut at SHORT_LENGTH
    if (withFlow) { shortFlow(); buildLifts(); outro(SHOT.outro.t0); }
    DURATION = ANGLES ? toReal(SHOTS[SHOTS.length - 1].t1) : SHORT_LENGTH;
  } else DURATION = toReal(flow(tIn + .35));
  buildThrows();   // last: it reads where each raised piece stands, which the pieces' own effects set first
  const spins = $$('.spin');
  fx('spin', 0, 0, (p, t) => { for (const s of spins) s.style.transform = `rotate(${(t * 420) % 360}deg)`; });
  for (const rec of els.values()) for (const arr of rec.values()) arr.sort((a, b) => a.t0 - b.t0);
  for (const arr of fxs.values()) arr.sort((a, b) => a.t0 - b.t0);
  Object.assign(MARKS, { base: T_PB - .05, wire: T_R - .2, sweep: T_R + (tIn - T_R) * .5, ui: tIn + .35 });
  if (ANGLES) Object.assign(MARKS, { corner: SHOT.bar.t1 - .08, side: SHOT.side.t1 - .1, cards: SHOT.cards.t1 - .1, lines: T_R - .03, uiin: tIn + .1 });
}

window.seek = t => { lastSeek = t; const a = toAuthored(t); setCam(a); applyAll(a); };   // t is the film's real time
window.seekAsync = t => { window.seek(t); return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))); };
window.ready = (async () => {
  await Promise.all(['13px Inconsolata'].map(f => document.fonts.load(f)));
  await document.fonts.ready;
  await Promise.all($$('img').map(im => (im.decode ? im.decode().catch(() => {}) : 0)));
  // shots.json, beside this page, holds the shots as last set in the clip editor; there is none until one is set there
  // (?shots=<json> lays more over them for one render, and ?noshots ignores the file)
  const set = Q.has('noshots') ? {} : await fetch('shots.json', { cache: 'no-store' }).then(r => (r.ok ? r.json() : {})).catch(() => ({}));
  if (Q.has('shots')) for (const [k, v] of Object.entries(JSON.parse(Q.get('shots')))) set[k] = { ...set[k], ...v };
  build();
  await Promise.all($$('#rise img').map(im => (im.decode ? im.decode().catch(() => {}) : 0)));   // the hovering pieces' copies of the page's pictures
  window.setShots(set);
  if (DIALS.shots) window.setShots(DIALS.shots);   // the dials' own framing, over the shots as they stood
  await $('#grain').decode();
  const marks = Object.fromEntries(Object.entries(MARKS).map(([k, v]) => [k, +toReal(v).toFixed(3)]));   // reported in real time
  // the cues, in real time and in order (a stroke's or a move's length, `d`, in real time too)
  const cues = CUES.map(({ a, d, ...c }) => ({ ...c, t: +toReal(a).toFixed(4), ...(d != null ? { d: +(toReal(a + d) - toReal(a)).toFixed(4) } : {}) })).sort((x, y) => x.t - y.t);
  window.INFO = { W, H, duration: +DURATION.toFixed(3), marks, cues, format: FORMAT, cuts: WARP ? WARP.map(g => [g.key, +g.r1.toFixed(3)]) : [], clips: clipList(), tweaks: Object.fromEntries(TWEAKED.filter(k => SHOT[k]).map(k => [k, tweaksOf(SHOT[k])])),
    speeds: Object.fromEntries(SHOTS.filter(sh => sh.key !== 'outro').map(sh => [sh.key, +camSpeed(sh).toFixed(2)])) };
  if (LIGHT.on) window.INFO.light = lightReach();
  // the clip, in frames of the film and in its own seconds, and where each of its beats is in those seconds
  if (!FLOW) {
    const f = v => +v.toFixed(4), inF = Math.round(CLIP.start * 60), outF = Math.round(DURATION * 60), len = (outF - inF) / 60;
    const beat = v => v && { ...v, at: f(v.at), ...(v.duration != null ? { duration: f(v.duration) } : {}) };
    window.INFO.clip = { start: f(CLIP.start), in: inF, out: outF, length: f(len) };
    window.INFO.beats = { drawing: { at: 0, duration: f(CLIP.drawn) }, glass: (BEATS.glass || []).map(beat), page: beat(BEATS.page), lens: beat(BEATS.lens),
      alive: BEATS.alive && { at: f(BEATS.alive.at), duration: f(len - BEATS.alive.at) } };
  }
  if (Q.has('dump')) window.INFO.boxes = $$('#wire .ln, #wire .bar').map(e => { const b = e.getBBox(); return [e.getAttribute('class'), Math.round(b.x), Math.round(b.y + CH), Math.round(b.width), Math.round(b.height)]; });   // ?dump lists the wireframe's boxes in window coordinates
  window.seek(Q.has('t') ? +Q.get('t') : 0);
  return true;
})();
})();
