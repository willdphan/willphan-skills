  // ---- shot 3, the UI: its frame, measures off its sides, a note on its title, its glass pieces measured
  // (generic: it reads only #ui, its first word and the glass pieces; write your own marks for your UI's parts)
  {
    const t = SHOT.cards.t0, P = box('#ui'), first = $('#ui [data-wf="text"]'), h = first ? box('#ui [data-wf="text"]') : null;
    const glass = [...document.querySelectorAll('#ui [id]')].filter(e => e.offsetWidth && e.id !== 'ui').slice(0, 4).map(e => box('#' + e.id));
    // the floor: under the UI's two sides and its middle, carried the length of the page; its top and foot across;
    // lines of larger dots beside and below
    floorLine(P.x, P.y, true, t + .05, 1.1); floorLine(P.r, P.y, true, t + .1, 1.1); floorLine(P.cx, P.y, true, t + .15, 1.1);
    floorLine(P.cx, P.y, false, t + .2, .9); floorLine(P.cx, P.b, false, t + 1.2, .9);
    floorLine(P.r + 150, P.y, true, t + .02, 1.1, 'dT'); floorLine(P.x - 150, P.y, true, t + .04, 1.1, 'dT'); floorLine(P.cx, P.b + 90, false, t + .3, 1.1, 'dT');
    // the UI's width above it; its height down its left side
    const yd = P.y - 16, lx = P.x - 18;
    thin(`M${P.x} ${P.y - 4}V${yd - 6}M${P.r} ${P.y - 4}V${yd - 6}`, t + .35);
    dim(P.x, yd, P.r, yd, { t: t + .4, d: .5, name: 'WIDTH', hi: true });
    thin(`M${P.x - 4} ${P.y}H${lx - 6}M${P.x - 4} ${P.b}H${lx - 6}`, t + .5);
    dim(lx, P.y, lx, P.b, { t: t + .55, d: .9, name: 'HEIGHT', unit: '', at: 'left' });
    // the first words: a note off their right end, at their size
    if (h) note([[h.r + 6, h.cy], [P.r + 40, h.y - 20], [P.r + 48, h.y - 20]], ['TYPE ' + fig(parseFloat(getComputedStyle(first).fontSize), 1), 'HEADING'], { t: t + .7, d: .3 });
    // each glass piece: its width under it, a cross on the first
    glass.forEach((g, i) => dim(g.x, g.b + 8, g.r, g.b + 8, { t: t + .9 + .12 * i, d: .2, unit: '', micro: true, at: 'after' }));
    if (glass[0]) cross(glass[0].cx, glass[0].cy, t + .8, 3, false);
    // a count off the left side, its squares under it; the corner's radius; a row of dashes under the near corner
    const fx0 = P.x - 210, fy0 = P.cy;
    type(gOver, { class: 'h-lab', x: fx0, y: fy0 }, 'UI = ' + document.querySelectorAll('#ui [data-wf]').length + ' PARTS', t + 1, .3);
    type(gOver, { class: 'h-lab h-sub', x: fx0, y: fy0 + 13 }, glass.length + ' RAISED', t + 1.25, .25);
    squares(fx0, fy0 + 27, 6, 3, t + 1.4);
    label(P.r + 30, P.y + 12, 'RADIUS ' + fig(parseFloat(getComputedStyle($('#ui')).borderTopLeftRadius), 1), t + .5, { cls: 'mi' });
    dashes(P.x + 30, P.b + 22, [12, 4, 4, 18, 7, 4], t + 1.3);
  }
