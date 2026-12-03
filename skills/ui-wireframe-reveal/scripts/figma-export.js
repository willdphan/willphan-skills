// Exports one Figma frame as the JSON that scripts/figma_to_page.py turns into the clip's page.
// Run it whole through the Figma connector's use_figma, with FRAME_ID set to the frame's node id ("432:40999"). It
// only reads. It returns { frame, nodes, rasters }:
//   frame   the frame's name, size, fills, strokes, radius, effects
//   nodes   every visible layer inside it, in paint order, each with its parent's index, its box relative to the
//           frame, and what it shows: fills, strokes, radius, effects, opacity; for text, its words and type (by
//           styled segment); for an icon (a vector, or a small group or frame of vectors only) its SVG, and nothing
//           under it
//   rasters the ids of the layers the page shows as pictures: image fills, and icons whose SVG is longer than
//           SVG_MAX (dense vector art such as a punched tape). Fetch each with get_screenshot (contentsOnly) and save
//           it beside build.py as <id with "-" for ":">.png
// Nothing here is chosen: the converter makes every decision, by rule, so the same frame gives the same clip.
const FRAME_ID = '432:40999';
const ICON_MAX = 64;            // a group or frame of vectors only, no larger than this, is one icon
const SVG_MAX = 6000;           // an icon's SVG longer than this is shown as a picture (rasters)

const frame = await figma.getNodeByIdAsync(FRAME_ID);
if (!frame) throw new Error('no node ' + FRAME_ID);
const isPicture = n => 'fills' in n && n.fills !== figma.mixed && n.fills.some(p => p.type === 'IMAGE' && p.visible !== false);
// a pasted screenshot (an image fill, alone or as a frame's only layer) has no layers to read: take the road for a
// picture (SKILL.md §7b), with get_screenshot of this node as the picture
if (isPicture(frame) || ('children' in frame && frame.children.length === 1 && isPicture(frame.children[0])))
  throw new Error('a picture, not layers: ' + FRAME_ID + ' (' + frame.name + ', ' + Math.round(frame.width) + ' x ' + Math.round(frame.height) + '). Rebuild it by hand from get_screenshot (SKILL.md 7b)');
if (!('children' in frame)) throw new Error('not a frame: ' + FRAME_ID);
const F = frame.absoluteBoundingBox;
const r2 = v => Math.round(v * 100) / 100;
const hex = c => '#' + [c.r, c.g, c.b].map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
const paint = p => {
  if (p.visible === false) return null;
  const o = { type: p.type, opacity: r2(p.opacity ?? 1) };
  if (p.type === 'SOLID') o.color = hex(p.color);
  else if (p.type.startsWith('GRADIENT')) { o.stops = p.gradientStops.map(s => ({ at: r2(s.position), color: hex(s.color), a: r2(s.color.a) })); o.transform = p.gradientTransform.map(row => row.map(r2)); }
  else if (p.type === 'IMAGE') { o.hash = p.imageHash; o.scaleMode = p.scaleMode; }
  return o;
};
const paints = ps => (ps === figma.mixed || !ps ? [] : ps.map(paint).filter(Boolean));
const effects = n => ('effects' in n ? n.effects.filter(e => e.visible !== false).map(e => ({ type: e.type, color: e.color ? hex(e.color) : null, a: e.color ? r2(e.color.a) : null,
  x: r2(e.offset?.x ?? 0), y: r2(e.offset?.y ?? 0), radius: r2(e.radius ?? 0), spread: r2(e.spread ?? 0) })) : []);
const radius = n => {
  if (!('cornerRadius' in n)) return null;
  if (n.cornerRadius !== figma.mixed) return r2(n.cornerRadius);
  return [n.topLeftRadius, n.topRightRadius, n.bottomRightRadius, n.bottomLeftRadius].map(r2);
};
const vectorish = n => ['VECTOR', 'BOOLEAN_OPERATION', 'STAR', 'POLYGON', 'LINE', 'ELLIPSE', 'RECTANGLE'].includes(n.type);
const isIcon = n => {
  if (['VECTOR', 'BOOLEAN_OPERATION', 'STAR', 'POLYGON'].includes(n.type)) return true;
  if (!['GROUP', 'FRAME', 'INSTANCE', 'COMPONENT'].includes(n.type) || !('findAll' in n)) return false;
  const b = n.absoluteBoundingBox; if (!b || b.width > ICON_MAX || b.height > ICON_MAX) return false;
  const kids = n.findAll(() => true).filter(k => k.visible !== false);
  return kids.length > 0 && kids.every(k => vectorish(k) || k.type === 'GROUP' || k.type === 'FRAME') && kids.some(k => k.type === 'VECTOR' || k.type === 'BOOLEAN_OPERATION' || k.type === 'ELLIPSE' || k.type === 'LINE');
};

const nodes = [], rasters = [];
async function walk(n, parent) {
  if (n.visible === false) return;
  const b = n.absoluteRenderBounds && n.type !== 'TEXT' ? n.absoluteBoundingBox : n.absoluteBoundingBox;
  if (!b) return;
  const o = { i: nodes.length, parent, id: n.id, type: n.type, name: n.name, x: r2(b.x - F.x), y: r2(b.y - F.y), w: r2(b.width), h: r2(b.height),
    opacity: r2('opacity' in n ? n.opacity : 1), rotation: r2('rotation' in n ? n.rotation : 0) };
  if ('fills' in n) o.fills = paints(n.fills);
  if ('strokes' in n && n.strokes.length) { o.strokes = paints(n.strokes); o.strokeWeight = n.strokeWeight === figma.mixed ? r2(n.strokeTopWeight ?? 1) : r2(n.strokeWeight); o.strokeAlign = n.strokeAlign; o.dash = n.dashPattern?.length ? n.dashPattern.map(r2) : null; }
  const rad = radius(n); if (rad !== null) o.radius = rad;
  const fx = effects(n); if (fx.length) o.effects = fx;
  if ('clipsContent' in n) o.clips = n.clipsContent;
  if ((o.fills || []).some(p => p.hash)) rasters.push(n.id);
  nodes.push(o);
  if (n.type === 'TEXT') {
    o.text = n.characters;
    o.align = n.textAlignHorizontal; o.valign = n.textAlignVertical; o.autoResize = n.textAutoResize;
    o.segments = n.getStyledTextSegments(['fontName', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'fills', 'textCase', 'textDecoration']).map(s => ({
      start: s.start, end: s.end, family: s.fontName.family, style: s.fontName.style, weight: s.fontWeight, size: r2(s.fontSize),
      lineHeight: s.lineHeight.unit === 'AUTO' ? null : { unit: s.lineHeight.unit, value: r2(s.lineHeight.value) },
      letterSpacing: { unit: s.letterSpacing.unit, value: r2(s.letterSpacing.value) }, fills: paints(s.fills), textCase: s.textCase, decoration: s.textDecoration }));
    return;
  }
  if (isIcon(n) || (n.type === 'ELLIPSE' && n.arcData && (n.arcData.endingAngle - n.arcData.startingAngle < 6.28 || n.arcData.innerRadius > 0))) {
    o.icon = true;
    try { o.svg = await n.exportAsync({ format: 'SVG_STRING', svgOutlineText: true, svgIdAttribute: false }); }
    catch (e) { o.svg = null; o.icon = false; }      // (nothing visible to export: kept as a box, if it shows anything)
    if (o.svg && o.svg.length > SVG_MAX) { o.svg = null; o.raster = true; rasters.push(n.id); }
    return;
  }
  if ('children' in n) for (const k of n.children) await walk(k, o.i);
}
for (const k of frame.children) await walk(k, -1);
return {
  frame: { id: frame.id, name: frame.name, w: r2(F.width), h: r2(F.height), fills: paints(frame.fills), strokes: 'strokes' in frame ? paints(frame.strokes) : [], strokeWeight: frame.strokeWeight === figma.mixed ? 1 : r2(frame.strokeWeight ?? 0),
    radius: radius(frame), effects: effects(frame), clips: frame.clipsContent },
  nodes, rasters,
};
