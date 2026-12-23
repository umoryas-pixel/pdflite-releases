/* Drawing and review tools (brief M-01..M-04):
 * - Polyline (open) and Polygon (closed): click to add points, double-click or Enter to finish,
 *   Backspace takes the last point back, Esc cancels. "Close shape" turns a polyline into a polygon.
 * - Fill, hatch, fill opacity and dashed lines on closed shapes (rect, ellipse, polygon). An open
 *   polyline never gets a fill: it encloses no area until it is closed.
 * - Every point of a polyline, polygon or measurement can be dragged after drawing; the measured
 *   value is worked out again from the page coordinates and the scale, never from the screen.
 * - Measurement ends (dots, arrows, ticks) and label size, separate from the measured value.
 * - Callouts: a handle moves the whole callout; Esc during any drag puts the mark back.
 * - Crop no longer stays armed after its menu is dismissed (it took over the next drag, which is
 *   how moving a callout "became crop").
 * - A properties bar for the selected mark shows only the settings that apply to it.
 * Loaded after app.js and uses its globals.
 */
'use strict';

SH.polyline = ['Polyline', RASM_ICONS.polyline];
SH.polygon = ['Polygon', RASM_ICONS.polygon];
SH.cloud = ['Cloud', RASM_ICONS.cloud];
Object.assign(MKT, { poly: 'Polyline', meas: 'Measurement' });
const POLY_TOOLS = ['polyline', 'polygon'];
const M2 = { draft: null, op: null, clip: 0 };
const HATCHES = [['diag', 'Diagonal'], ['back', 'Diagonal (other way)'], ['cross', 'Cross-hatch'], ['horiz', 'Horizontal'], ['vert', 'Vertical'], ['grid', 'Grid']];
const isClosed = a => a.type === 'rect' || a.type === 'ellipse' || (a.type === 'poly' && a.closed && a.pts.length > 2);
const safeC = c => /^#[0-9a-f]{3,8}$/i.test(c || '') ? c : '#222';

/* ---------- drawing on screen (and in exports, which draw the same SVG) ---------- */
function shapeSvgPath(a, ph) {
  const Y = y => f(ph - y);
  if (a.cloud && isClosed(a)) return RasmAnnots.cloudCurve(a, UN(a.p)).map((s, i) => i ? 'C' + s.map(p => f(p[0]) + ' ' + Y(p[1])).join(' ') : 'M' + f(s[0]) + ' ' + Y(s[1])).join('') + 'Z';
  if (a.type === 'rect') { const r = a.r; return 'M' + f(r[0]) + ' ' + Y(r[1]) + 'H' + f(r[2]) + 'V' + Y(r[3]) + 'H' + f(r[0]) + 'Z'; }
  if (a.type === 'ellipse') {
    const r = a.r, cx = (r[0] + r[2]) / 2, cy = ph - (r[1] + r[3]) / 2, rx = (r[2] - r[0]) / 2, ry = (r[3] - r[1]) / 2;
    return 'M' + f(cx - rx) + ' ' + f(cy) + 'a' + f(rx) + ' ' + f(ry) + ' 0 1 0 ' + f(2 * rx) + ' 0a' + f(rx) + ' ' + f(ry) + ' 0 1 0 ' + f(-2 * rx) + ' 0Z';
  }
  return a.pts.map((p, i) => (i ? 'L' : 'M') + f(p[0]) + ' ' + Y(p[1])).join('') + (a.closed ? 'Z' : '');
}
function shapeBoxOf(a) { if (a.r) return a.r; const xs = a.pts.map(p => p[0]), ys = a.pts.map(p => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; }
function filledEl(a, ph) {
  const U = UN(a.p), c = safeC(a.c), w = a.w || 1.5 * U, d = shapeSvgPath(a, ph);
  const dash = a.dash ? ' stroke-dasharray="' + f(Math.max(3, w * 4)) + ' ' + f(Math.max(2, w * 2.5)) + '"' : '';
  let o = '';
  if (isClosed(a)) {
    const fo = a.fo == null ? 0.25 : Math.max(0, Math.min(1, +a.fo));
    if (a.fill) o += '<path d="' + d + '" fill="' + safeC(a.fill) + '" fill-opacity="' + fo + '" stroke="none"/>';
    if (a.hatch) {
      const id = 'rh' + (++M2.clip), gap = Math.max(3 * U, (a.hg || 6) * U);
      const segs = RasmAnnots.hatchSegs(shapeBoxOf(a), a.hatch, gap).map(s => 'M' + f(s[0]) + ' ' + f(ph - s[1]) + 'L' + f(s[2]) + ' ' + f(ph - s[3])).join('');
      o += '<clipPath id="' + id + '"><path d="' + d + '"/></clipPath><path d="' + segs + '" clip-path="url(#' + id + ')" stroke="' + safeC(a.fill || a.c) + '" stroke-width="' + f(Math.max(0.4 * U, w * 0.45)) + '" fill="none"/>';
    }
    /* the inside is a place to grab only when filled */
    if (a.fill || a.hatch) o += '<path d="' + d + '" fill="rgba(0,0,0,0)" stroke="none" pointer-events="all"/>';
  }
  o += '<path d="' + d + '" fill="none" stroke="rgba(0,0,0,0)" stroke-width="' + f(Math.max(10 * U, w)) + '" pointer-events="stroke"/>';
  o += '<path d="' + d + '" fill="none" stroke="' + c + '" stroke-width="' + f(w) + '" stroke-linejoin="round" stroke-linecap="round"' + dash + ' pointer-events="stroke"/>';
  return o;
}
/* a length measurement with chosen ends and label size */
function measLenEl(a, ph) {
  const U = UN(a.p), c = safeC(a.c), w = a.w || 1.6 * U, Y = y => f(ph - y), [p, q] = a.pts, k = calFor(a.p);
  const ang = Math.atan2(q[1] - p[1], q[0] - p[0]), s = Math.max(7 * U, w * 4), ux = Math.cos(ang), uy = Math.sin(ang);
  let o = '<line x1="' + f(p[0]) + '" y1="' + Y(p[1]) + '" x2="' + f(q[0]) + '" y2="' + Y(q[1]) + '" stroke="rgba(0,0,0,0)" stroke-width="' + f(10 * U) + '" pointer-events="stroke"/>';
  o += '<line x1="' + f(p[0]) + '" y1="' + Y(p[1]) + '" x2="' + f(q[0]) + '" y2="' + Y(q[1]) + '" stroke="' + c + '" stroke-width="' + f(w) + '" stroke-linecap="round"/>';
  const end = (x, y, dir) => {
    if (a.ends === 'arrow') { const bx = x - dir * ux * s, by = y - dir * uy * s, px = -uy * s * 0.35, py = ux * s * 0.35; return '<polygon points="' + f(x) + ',' + Y(y) + ' ' + f(bx + px) + ',' + Y(by + py) + ' ' + f(bx - px) + ',' + Y(by - py) + '" fill="' + c + '"/>'; }
    if (a.ends === 'tick') { const t = s * 0.6, dx = (-uy + ux) * t * 0.7, dy = (ux + uy) * t * 0.7; return '<line x1="' + f(x - dx) + '" y1="' + Y(y - dy) + '" x2="' + f(x + dx) + '" y2="' + Y(y + dy) + '" stroke="' + c + '" stroke-width="' + f(w * 1.3) + '" stroke-linecap="round"/>'; }
    return '<circle cx="' + f(x) + '" cy="' + Y(y) + '" r="' + f(w * 1.2) + '" fill="' + c + '"/>';
  };
  o += end(p[0], p[1], -1) + end(q[0], q[1], 1);
  if (k) {
    const lab = fmtNum(dist(p, q) * k.k) + ' ' + k.unit, fs = (a.ls || 12) * U;
    o += '<text x="' + f((p[0] + q[0]) / 2) + '" y="' + Y((p[1] + q[1]) / 2 + 4 * U) + '" font-size="' + f(fs) + '" text-anchor="middle" font-weight="600" fill="' + c + '" stroke="#fff" stroke-width="' + f(fs / 4) + '" paint-order="stroke" font-family=\'' + FONT + '\'>' + esc(lab) + '</text>';
  }
  return o;
}
{
  const _annEl = annEl;
  annEl = function (a, ph) {
    let inner = null;
    if (a.type === 'poly' && a.pts && a.pts.length) inner = filledEl(a, ph);
    else if ((a.type === 'rect' || a.type === 'ellipse') && (a.fill || a.hatch || a.dash || a.cloud)) inner = filledEl(a, ph);
    else if (a.type === 'meas' && a.kind === 'len' && a.pts && a.pts.length === 2 && (a.ends || a.ls)) inner = measLenEl(a, ph);
    else if ((a.type === 'line' || a.type === 'arrow') && a.dash) {
      const w = a.w || 1.5 * UN(a.p);
      return _annEl(a, ph).replace(/(<line [^>]*stroke="(?!rgba)[^"]+"[^>]*stroke-linecap="round")/, '$1 stroke-dasharray="' + f(Math.max(3, w * 4)) + ' ' + f(Math.max(2, w * 2.5)) + '"');
    }
    if (inner == null) return _annEl(a, ph);
    return a.id > 0 ? '<g data-id="' + a.id + '">' + inner + '</g>' : '<g>' + inner + '</g>';
  };
  const _bbox = bboxOf;
  bboxOf = function (a) { if (a.type === 'poly' && a.pts && a.pts.length) { const b = shapeBoxOf(a), pad = (a.w || 1) / 2 + 2 * UN(a.p) + (a.cloud && isClosed(a) ? RasmAnnots.cloudOut(a, UN(a.p)) : 0); return [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad]; } return _bbox(a); };
  const _selEl = selEl;
  selEl = function (sel, ph) {
    let o = _selEl(sel, ph); const U = UN(sel.p), H = handU(U);
    const hnd = (k, x, y, cur) => { o += '<circle data-h="' + k + '" cx="' + f(x) + '" cy="' + f(ph - y) + '" r="' + f(5.5 * H) + '" fill="#fff" fill-opacity=".95" stroke="#2563eb" stroke-width="' + f(1.6 * U) + '" style="pointer-events:all;cursor:' + (cur || 'move') + '"/>'; };
    if ((sel.type === 'poly' || sel.type === 'meas') && sel.pts) sel.pts.forEach((p, i) => hnd('v' + i, p[0], p[1], 'crosshair'));
    if (sel.type === 'callout') {
      const b = bboxOf(sel), x = b[0] - 9 * U, y = b[3] + 9 * U;
      o += '<g data-h="all" style="pointer-events:all;cursor:move"><title>Move the whole callout</title><circle cx="' + f(x) + '" cy="' + f(ph - y) + '" r="' + f(7 * U) + '" fill="#2563eb"/><path d="M' + f(x - 4 * U) + ' ' + f(ph - y) + 'H' + f(x + 4 * U) + 'M' + f(x) + ' ' + f(ph - y - 4 * U) + 'V' + f(ph - y + 4 * U) + '" stroke="#fff" stroke-width="' + f(1.4 * U) + '"/></g>';
    }
    return o;
  };
  const _inner = annInner;
  annInner = function (n, exp) {
    let o = _inner(n, exp); if (exp) return o;
    const ph = pageH(n), U = UN(n), D = M2.draft;
    if (D && D.n === n) {
      const pts = D.pts.concat([D.cur]);
      o += annEl({ id: -1, type: 'poly', p: n, pts, closed: false, c: V.color, w: U * V.lw }, ph);
      if (D.pts.length > 2) o += '<circle cx="' + f(D.pts[0][0]) + '" cy="' + f(ph - D.pts[0][1]) + '" r="' + f(5 * U) + '" fill="#fff" stroke="#2563eb" stroke-width="' + f(1.5 * U) + '"><title>Click here to close the shape</title></circle>';
    }
    return o;
  };
}

/* ---------- polyline / polygon tool ---------- */
const polyClose = (D, p) => D.pts.length > 2 && dist(p, D.pts[0]) < 8 / V.scale;
function polyFinish(close) {
  const D = M2.draft; if (!D) return; M2.draft = null;
  /* LIFE-01: a shape started on another document is never finished on this one */
  if (D.doc !== V.doc) { if (V.doc) paintAnn(D.n); return; }
  const pts = D.pts.filter((p, i, a) => !i || dist(p, a[i - 1]) > 1.5 / V.scale), closed = !!(close || D.closed);
  if (pts.length < (closed ? 3 : 2)) { paintAnn(D.n); toast(closed ? 'A polygon needs at least 3 points' : 'A polyline needs at least 2 points', 2500); return; }
  const U = UN(D.n), a = addAnn({ type: 'poly', p: D.n, pts, closed, c: V.color, w: U * V.lw });
  setTool('select'); selectAnn(a.id);
}
function polyCancel() { const D = M2.draft; M2.draft = null; if (D && V.doc) paintAnn(D.n); }
/* a point being dragged goes back where it was (Esc, tool change, another document) */
/* (BUG-05: the history was never touched during the drag, so nothing is popped from it) */
function m2OpCancel() {
  const o = M2.op; M2.op = null; if (!o) return;
  editRestore(o);
  if (V.doc) paintAnn(o.n);
}
viewer.addEventListener('mousedown', e => {
  if (!POLY_TOOLS.includes(V.tool) || e.button !== 0 || !V.doc) return;
  const d = e.target.closest('.pg'); if (!d) return;
  e.preventDefault(); e.stopPropagation();
  if (M2.draft && M2.draft.doc !== V.doc) M2.draft = null;
  const n = +d.dataset.n, p = ptOf(e, d, n), D = M2.draft;
  if (D && D.n !== n) return; /* one page per shape */
  if (!D) { M2.draft = { n, pts: [p], cur: p, closed: V.tool === 'polygon', doc: V.doc }; paintAnn(n); return; }
  if (polyClose(D, p)) { polyFinish(true); return; }
  /* the second press of a double-click finishes (the dblclick event itself may never arrive:
     the preview under the pointer is redrawn between the two presses) */
  if (e.detail >= 2) { polyFinish(false); return; }
  D.pts.push(e.shiftKey ? snap45(D.pts[D.pts.length - 1], p) : p); paintAnn(n);
}, true);
viewer.addEventListener('dblclick', e => { if (M2.draft) { e.preventDefault(); e.stopPropagation(); polyFinish(false); } }, true);
const snap45 = (a, p) => { const dx = p[0] - a[0], dy = p[1] - a[1], t = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4, L = Math.hypot(dx, dy); return [a[0] + Math.cos(t) * L, a[1] + Math.sin(t) * L]; };
window.addEventListener('mousemove', e => {
  if (M2.draft && M2.draft.doc !== V.doc) M2.draft = null;
  if (M2.op && M2.op.doc !== V.doc) M2.op = null;
  const D = M2.draft;
  if (D) { const d = pages()[D.n - 1]; if (d) { const p = ptOf(e, d, D.n); D.cur = e.shiftKey ? snap45(D.pts[D.pts.length - 1], p) : p; paintAnn(D.n); } }
  const o = M2.op; if (!o) return;
  const d = pages()[o.n - 1]; if (!d) return;
  const p = ptOf(e, d, o.n), idx = V.ann.findIndex(a => a.id === o.id); if (idx < 0) return;
  o.moved = true; /* BUG-05: one history entry when the drag ends, not when it starts */
  V.ann[idx] = editMark(o.orig, o.e, o.p0, p, UN(o.n));
  paintAnn(o.n);
});
window.addEventListener('mouseup', () => { const o = M2.op; if (!o) return; M2.op = null; if (o.doc !== V.doc) return; editCommit(o); propSync(); });
/* point handles and the callout's move-all handle (before the viewer's own handler) */
viewer.addEventListener('mousedown', e => {
  if (e.button !== 0 || V.tool !== 'select') return;
  const h = e.target.closest('[data-h]'); if (!h || !/^(v\d+|all)$/.test(h.dataset.h)) return;
  const a = V.ann.find(x => x.id === V.selId), d = e.target.closest('.pg'); if (!a || !d) return;
  e.preventDefault(); e.stopPropagation();
  M2.op = { ...editBegin(h.dataset.h, a.p, ptOf(e, d, a.p), a), id: a.id };
}, true);
/* Esc: cancel the shape being drawn, or put back a mark being dragged */
document.addEventListener('keydown', e => {
  if (/INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || '')) return;
  const D = M2.draft;
  if (D) {
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); polyFinish(false); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); polyCancel(); return; }
    if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); e.stopPropagation(); if (D.pts.length > 1) { D.pts.pop(); paintAnn(D.n); } else polyCancel(); return; }
  }
  /* a mark being dragged (a point / move-all handle here, or a Select-tool edit op in app.js):
     it goes back as it was and both history stacks stay as they were (BUG-05). Only edit ops are
     looked at, so a crop or redaction rectangle is never mistaken for a mark (BUG-01). */
  if (e.key === 'Escape' && (M2.op || (V.op && V.op.k === 'edit'))) {
    e.preventDefault(); e.stopPropagation(); dropDrag(); return;
  }
}, true);
/* LIFE-01: whatever cancels a capture (Esc, a tool change, another document, another page)
   also drops a polyline / polygon being drawn and puts back a point being dragged */
/* dropping a drag (Undo / Redo mid-drag, a lost window, Esc) covers a point being dragged too */
{ const _dd = dropDrag; dropDrag = function () { m2OpCancel(); return _dd.apply(this, arguments); }; }
{ const _cc = cancelCapture; cancelCapture = function () { polyCancel(); m2OpCancel(); return _cc.apply(this, arguments); }; }
/* before another document is shown (tab switch, open, close): nothing half-drawn, no scale
   question and no stamp waiting to be placed is carried over to it */
{ const _ot = openTab; openTab = function () {
  cancelCapture(); V.pending = null; $('#viewer').classList.remove('pend');
  if ($('#dScale').open) $('#dScale').close();
  return _ot.apply(this, arguments);
}; }
{ const _st = setTool; setTool = function (t) { _st.apply(this, arguments); propSync(); if (POLY_TOOLS.includes(t)) { const ic = $('#bShape .ic'); if (ic) ic.innerHTML = SH[t][1]; $('#bShape').classList.add('on'); toast(t === 'polygon' ? 'Click to add corners. Click the first point, double-click or press Enter to close it.' : 'Click to add points. Double-click or press Enter to finish. Backspace takes a point back.', 4000); } }; }

/* crop: dismissing its menu (a click elsewhere) ends crop, so the next drag is not a crop */
document.addEventListener('mousedown', e => {
  if (V.tool === 'crop' && V._crop && !e.target.closest('#pop')) { const c = V._crop; V._crop = null; setTool('select'); paintAnn(c.n); }
}, true);

/* ---------- turning a mark into another shape ---------- */
const shapeKind = a => a.cloud ? 'cloud' : a.type === 'poly' ? (a.closed ? 'polygon' : 'polyline') : a.type;
/* what a mark can become; a pen stroke becomes the shape around it */
function turnKinds(a) {
  if (a.rects) return ['hl', 'ul', 'st'];
  if (a.type === 'line' || a.type === 'arrow') return ['line', 'arrow'];
  if (isClosed(a) || a.type === 'poly' && a.pts.length > 2) return ['rect', 'cloud', 'ellipse', 'polygon'].concat(a.type === 'poly' ? ['polyline'] : []);
  if (a.type === 'pen' && a.pts.length > 2) return ['rect', 'cloud', 'ellipse'];
  return [];
}
/* the same mark (id, colour, weight, dash, fill, place) with another outline */
function turned(a, k) {
  if (a.rects) { const b = { ...a, type: k }; if (k !== 'hl') delete b.o; return b; }
  if (k === 'line' || k === 'arrow') return { ...a, type: k };
  const { r, pts, closed, cloud, ...b } = a, box = r || shapeBoxOf(a);
  const own = a.type === 'poly' ? pts : null; // a polygon keeps its corners as a cloud and back
  if (k === 'rect' || k === 'ellipse') return { ...b, type: k, r: box.slice() };
  if (k === 'cloud') return own ? { ...b, type: 'poly', pts: own, closed: true, cloud: true } : { ...b, type: 'rect', cloud: true, r: box.slice() };
  if (k === 'polyline') return { ...b, type: 'poly', pts: own, closed: false };
  const cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2;
  return { ...b, type: 'poly', closed: true, pts: own || (a.type === 'ellipse'
    ? Array.from({ length: 12 }, (_, i) => { const t = i * Math.PI / 6; return [cx + Math.cos(t) * (box[2] - cx), cy + Math.sin(t) * (box[3] - cy)]; })
    : [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]]) };
}
function turnInto(a, k) {
  const i = V.ann.indexOf(a); if (i < 0 || shapeKind(a) === k || !turnKinds(a).includes(k)) return;
  pushUndo(); V.ann[i] = turned(a, k); changed(a.p); propSync();
}

/* ---------- right-click menu: what fits the place that was clicked ---------- */
/* the inside of an unfilled shape is not a place to grab, but a click there means the shape:
   the smallest one around the point, unless text is selected or the shape covers most of the page */
function markAround(n, p) {
  if (V.sel && V.sel.n === n && V.sel.a !== V.sel.b) return null;
  const area = b => (b[2] - b[0]) * (b[3] - b[1]), max = pageW(n) * pageH(n) * 0.4;
  const l = V.ann.filter(a => a.p === n && (isClosed(a) || a.type === 'pen')).map(a => [a.id, bboxOf(a)])
    .filter(([, b]) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3] && area(b) < max).sort((x, y) => area(x[1]) - area(y[1]));
  return l.length ? l[0][0] : null;
}
/* a plain click inside a shape selects it, as a click on its outline does; a drag there still selects text */
{ let down = null;
  viewer.addEventListener('mousedown', e => { down = e.button === 0 && V.tool === 'select' && !V.pending ? [e.clientX, e.clientY] : null; }, true);
  viewer.addEventListener('click', e => {
    const d = e.target.closest('.pg'), at = down; down = null;
    if (!at || !d || e.detail > 1 || V.tool !== 'select' || V.selId != null || Math.hypot(e.clientX - at[0], e.clientY - at[1]) > 3 || e.target.closest('.an [data-id],a,input,select,textarea,button,svg.axg')) return;
    const n = +d.dataset.n, id = markAround(n, ptOf(e, d, n)); if (id != null) selectAnn(id);
  });
}
/* while a shape is being drawn: how to end it */
function drawMenu(item) {
  const D = M2.draft; if (!D || D.doc !== V.doc) return false;
  const live = fn => () => { if (M2.draft === D) fn(); };
  if (D.pts.length > 1) item('finish', 'Finish shape', 'إنهاء الشكل', live(() => polyFinish(false)));
  if (D.pts.length > 2 && !D.closed) item('close', 'Close shape', 'إغلاق الشكل', live(() => polyFinish(true)));
  if (D.pts.length > 1) item('back', 'Take back the last point', 'حذف النقطة الأخيرة', live(() => { D.pts.pop(); paintAnn(D.n); }));
  item('cancel', 'Cancel the shape', 'إلغاء الشكل', live(polyCancel));
  return true;
}
const markCopy = a => { const { id, ts, ...b } = JSON.parse(JSON.stringify(a)); return b; };
function markAdd(b) { const a = addAnn(b); if (V.tool !== 'select') setTool('select'); selectAnn(a.id); return a; }
function markMenu(item, row, n, a, ok) {
  const cur = () => ok() ? V.ann.find(x => x.id === a.id) : null, on = fn => () => { const x = cur(); if (x) fn(x); };
  const AR_K = { rect: 'مستطيل', cloud: 'سحابة', ellipse: 'دائرة / قطع ناقص', polygon: 'مضلع', polyline: 'خط متعدد', line: 'خط', arrow: 'سهم', hl: 'تظليل', ul: 'تسطير', st: 'شطب' };
  const kinds = turnKinds(a), now = shapeKind(a);
  if (kinds.length) row('turn', 'Turn into', 'تحويل إلى', kinds.map(k => ({ k, en: k === 'ellipse' ? 'Circle / ellipse' : (SH[k] || TM[k])[0], ar: AR_K[k], icon: (SH[k] || TM[k])[1], on: k === now, fn: on(x => turnInto(x, k)) })));
  if (a.type !== 'img' && a.type !== 'redact' && a.type !== 'tedit') row('col', 'Colour', 'اللون', PAL.map(c => ({ k: c, en: c, ar: c, on: a.c === c, fn: on(() => setColor(c)) })));
  if (LINED.test(a.type)) row('lw', 'Line thickness', 'سماكة الخط', [1, 2, 3, 4, 6, 8].map(w => ({ k: w, en: w + ' pt', ar: w + ' نقطة', html: lwSample(w), on: Math.abs(a.w / UN(a.p) - w) < 0.05, fn: on(() => setLw(w)) })));
  if (isClosed(a)) item('fill', a.fill ? 'Remove fill' : 'Fill with colour', a.fill ? 'إزالة التعبئة' : 'تعبئة باللون', on(x => setProp('fill', x.fill ? null : x.c)));
  if (a.type !== 'tedit' && a.type !== 'redact') {
    item('dup', 'Duplicate', 'تكرار', on(x => { const d = 14 * UN(n); markAdd(markCopy(moveAnn(x, d, -d))); }));
    item('copymark', 'Copy mark', 'نسخ العلامة', () => { M2.mark = markCopy(a); toast('Mark copied. Right-click where it goes and choose Paste mark here.', 3500); });
  }
  if (V.ann.some(x => x.p === n && x.id !== a.id)) {
    const to = front => on(x => { pushUndo(); V.ann = V.ann.filter(y => y !== x); if (front) V.ann.push(x); else V.ann.unshift(x); changed(n); });
    item('front', 'Bring to front', 'إحضار إلى الأمام', to(true)); item('behind', 'Send to back', 'إرسال إلى الخلف', to(false));
  }
}
function pageMarkMenu(item, n, pos) {
  if (V.tool !== 'select') item('seltool', 'Stop drawing (Select tool)', 'إنهاء الرسم (أداة التحديد)', () => setTool('select'));
  if (M2.mark) item('pastemark', 'Paste mark here', 'لصق العلامة هنا', () => {
    const a = { ...JSON.parse(JSON.stringify(M2.mark)), p: n }, b = bboxOf({ ...a, id: -1 });
    markAdd({ ...moveAnn(a, pos[0] - (b[0] + b[2]) / 2, pos[1] - (b[1] + b[3]) / 2), p: n });
  });
  item('cloudhere', 'Draw a cloud', 'رسم سحابة', () => setTool('cloud'));
  item('rot', 'Rotate this page', 'تدوير هذه الصفحة', () => { goTo(n); pageMenuAct('rr', n); });
}
/* one order for every source of items (this file, app.js, the quick actions), with lines between groups */
const MENU_GROUPS = [['finish', 'close', 'back', 'cancel'], ['seltool'], ['copy', 'highlight', 'underline', 'strike', 'lookup', 'convert', 'inspect', 'url', 'openlink'],
  ['edit', 'turn', 'col', 'lw', 'fill'], ['dup', 'copymark', 'pin-note', 'front', 'behind'], ['pastemark', 'new', 'cloudhere'], ['sel', 'all', 'smart', 'pin'], ['find', 'ocr', 'rot'], ['share', 'actions'], ['delete']];
function menuGroups(m) {
  const of = k => { const i = MENU_GROUPS.findIndex(g => g.includes(k)); return i < 0 ? MENU_GROUPS.length - 1.5 : i + MENU_GROUPS[i].indexOf(k) / 100; };
  const l = [...m.children].map((e, i) => [of(e.dataset.a), i, e]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  m.replaceChildren(); let last = null;
  for (const [g, , e] of l) { const q = Math.floor(g); if (last !== null && q !== last) { const h = document.createElement('hr'); h.setAttribute('role', 'separator'); m.appendChild(h); } last = q; m.appendChild(e); }
}

/* ---------- properties of the selected mark (only what applies to it) ---------- */
function setProp(k, v) {
  const idx = V.ann.findIndex(x => x.id === V.selId); if (idx < 0) return;
  const a = V.ann[idx]; if (a[k] === v) return;
  pushUndo(); const b = { ...a }; if (v == null || v === '' || v === false) delete b[k]; else b[k] = v; V.ann[idx] = b; changed(a.p); propSync();
}
function propBar() {
  let p = $('#propBar'); if (p) return p;
  p = document.createElement('div'); p.id = 'propBar'; p.setAttribute('role', 'toolbar'); p.setAttribute('aria-label', 'Properties of the selected mark'); p.hidden = true;
  $('#main').appendChild(p);
  p.addEventListener('mousedown', e => e.stopPropagation());
  p.addEventListener('change', e => {
    const t = e.target, k = t.dataset.p; if (!k) return;
    if (k === 'turn') { turnInto(V.ann.find(x => x.id === V.selId), t.value); return; }
    if (k === 'fillmode') { const m = t.value; const a = V.ann.find(x => x.id === V.selId); if (!a) return;
      pushUndo(); const idx = V.ann.indexOf(a), b = { ...a }; delete b.fill; delete b.hatch;
      if (m === 'solid' || m === 'both') b.fill = a.fill || a.c || '#2563eb';
      if (m === 'hatch' || m === 'both') b.hatch = a.hatch || 'diag';
      V.ann[idx] = b; changed(a.p); propSync(); return; }
    if (k === 'fo') return setProp('fo', Math.round(+t.value) / 100);
    if (k === 'hlo') { const o = Math.max(10, Math.min(100, Math.round(+t.value) || 38)) / 100; V.hlo = o; return setProp('o', Math.abs(o - 0.38) < 0.001 ? null : o); }
    if (k === 'mtype') { const a = V.ann.find(x => x.id === V.selId); if (!a || a.type === t.value) return; pushUndo(); const b = { ...a, type: t.value }; if (t.value !== 'hl') delete b.o; V.ann[V.ann.indexOf(a)] = b; changed(a.p); propSync(); return; }
    if (k === 'ls') return setProp('ls', Math.max(6, Math.min(48, +t.value || 12)));
    if (k === 'dash') return setProp('dash', t.value === 'dash');
    setProp(k, t.value);
  });
  p.addEventListener('input', e => {
    if (e.target.dataset.p === 'fo') { const o = p.querySelector('.fov'); if (o) o.textContent = e.target.value + '%'; }
    /* a highlight's opacity shows on the page while the slider moves; one Undo step when it is let go */
    if (e.target.dataset.p === 'hlo') { const v = +e.target.value, o = p.querySelector('.hlov'); if (o) o.textContent = v + '%';
      const a = V.ann.find(x => x.id === V.selId); if (a && a.type === 'hl') { const d = pages()[a.p - 1], g = d && d.querySelector('.an [data-id="' + a.id + '"]'); if (g) g.querySelectorAll('rect').forEach(r => r.setAttribute('fill-opacity', String(v / 100))); } }
  });
  p.addEventListener('click', e => {
    const b = e.target.closest('[data-a]'); if (!b) return; const a = V.ann.find(x => x.id === V.selId); if (!a) return;
    if (b.dataset.a === 'close') { if (a.type === 'poly' && a.pts.length > 2) setProp('closed', !a.closed); else toast('A polygon needs at least 3 points', 2500); }
    if (b.dataset.a === 'edit') openEditor(a.p, null, a);
  });
  return p;
}
function propSync() {
  const p = propBar(), a = V.tool === 'select' && V.selId != null ? V.ann.find(x => x.id === V.selId) : null;
  const kinds = ['rect', 'ellipse', 'poly', 'line', 'arrow', 'meas', 'text', 'callout', 'hl', 'ul', 'st'];
  if (!a || !kinds.includes(a.type) || PHONE) { p.hidden = true; return; }
  const sel = (k, opts, v) => '<select data-p="' + k + '">' + opts.map(([val, lab]) => '<option value="' + val + '"' + (val === v ? ' selected' : '') + '>' + lab + '</option>').join('') + '</select>';
  let h = '<b class="pbt">' + (a.cloud ? 'Cloud' : a.type === 'poly' ? (a.closed ? 'Polygon' : 'Polyline') : (MKT[a.type] || a.type)) + '</b>';
  const tk = turnKinds(a); if (tk.length && !a.rects) h += '<label>Shape ' + sel('turn', tk.map(k => [k, SH[k][0]]), shapeKind(a)) + '</label>';
  if (a.type === 'poly') h += '<button data-a="close" class="' + (a.closed ? 'on' : '') + '" title="Join the last point to the first">' + (a.closed ? 'Open shape' : 'Close shape') + '</button>';
  if (isClosed(a)) {
    const mode = a.fill && a.hatch ? 'both' : a.fill ? 'solid' : a.hatch ? 'hatch' : 'none';
    h += '<label>Fill ' + sel('fillmode', [['none', 'None'], ['solid', 'Solid'], ['hatch', 'Hatch'], ['both', 'Solid + hatch']], mode) + '</label>';
    if (a.fill || a.hatch) h += '<label class="pcol" title="Fill colour"><input type="color" data-p="fill" value="' + (/^#[0-9a-f]{6}$/i.test(a.fill || '') ? a.fill : (/^#[0-9a-f]{6}$/i.test(a.c) ? a.c : '#2563eb')) + '"></label>';
    if (a.hatch) h += '<label>Pattern ' + sel('hatch', HATCHES, a.hatch) + '</label>';
    if (a.fill) { const fo = Math.round((a.fo == null ? 0.25 : a.fo) * 100); h += '<label>Opacity <input type="range" min="5" max="100" step="5" data-p="fo" value="' + fo + '"><span class="fov">' + fo + '%</span></label>'; }
  } else if (a.type === 'poly') h += '<span class="pnote">No fill: the shape is open</span>';
  if (['rect', 'ellipse', 'poly', 'line', 'arrow'].includes(a.type)) h += '<label>Line ' + sel('dash', [['solid', 'Solid'], ['dash', 'Dashed']], a.dash ? 'dash' : 'solid') + '</label>';
  if (a.type === 'meas' && a.kind === 'len') {
    h += '<label>Ends ' + sel('ends', [['dot', 'Dots'], ['arrow', 'Arrows'], ['tick', 'Ticks']], a.ends || 'dot') + '</label>';
    h += '<label>Label size <input type="number" min="6" max="48" step="1" data-p="ls" value="' + (a.ls || 12) + '"></label>';
    const k = calFor(a.p); if (k && a.pts.length === 2) h += '<span class="pnote"><bdi>' + esc(fmtNum(dist(a.pts[0], a.pts[1]) * k.k) + ' ' + k.unit) + '</bdi></span>';
  }
  if (a.rects) {
    h += '<label>Kind ' + sel('mtype', [['hl', 'Highlight'], ['ul', 'Underline'], ['st', 'Strikethrough']], a.type) + '</label>';
    if (a.type === 'hl') { const o = Math.round(hlOp(a) * 100); h += '<label>Opacity <input type="range" min="10" max="100" step="5" data-p="hlo" value="' + o + '"><span class="hlov">' + o + '%</span></label>'; }
    h += '<span class="pnote">Drag a corner to resize, drag inside to move</span>';
  }
  if (a.type === 'text' || a.type === 'callout') h += '<button data-a="edit" title="Edit the text (or double-click it)">Edit text</button>';
  if (p.dataset.h !== h) { p.innerHTML = h; p.dataset.h = h; }
  p.hidden = false;
}
{ const _sel = selectAnn; selectAnn = function () { _sel.apply(this, arguments); propSync(); }; }
{ const _u = undo, _r = redo; undo = function () { _u.apply(this, arguments); propSync(); }; redo = function () { _r.apply(this, arguments); propSync(); }; $('#bUndo').onclick = () => undo(); $('#bRedo').onclick = () => redo(); }
{ const _cd = closeDoc; closeDoc = function () { M2.draft = null; M2.op = null; V.draft = null; V.op = null; V.pending = null; V.calDraft = null; if ($('#dScale').open) $('#dScale').close(); _cd.apply(this, arguments); propSync(); }; }

(function () {
  const add = {
    'Cloud': 'سحابة', 'Shape': 'الشكل', 'Mark copied. Right-click where it goes and choose Paste mark here.': 'نُسخت العلامة. انقر بالزر الأيمن في موضعها الجديد واختر «لصق العلامة هنا».',
    'Polyline': 'خط متعدد', 'Polygon': 'مضلع', 'Measurement': 'قياس', 'Close shape': 'إغلاق الشكل', 'Open shape': 'فتح الشكل', 'Join the last point to the first': 'وصل النقطة الأخيرة بالأولى',
    'Fill': 'التعبئة', 'None': 'بلا', 'Solid': 'مصمتة', 'Hatch': 'تهشير', 'Solid + hatch': 'مصمتة مع تهشير', 'Fill colour': 'لون التعبئة', 'Pattern': 'النمط', 'Opacity': 'الشفافية',
    'Diagonal': 'مائل', 'Diagonal (other way)': 'مائل (الاتجاه الآخر)', 'Cross-hatch': 'متقاطع', 'Horizontal': 'أفقي', 'Vertical': 'عمودي', 'Grid': 'شبكة',
    'Line': 'الخط', 'Dashed': 'متقطع', 'Ends': 'الأطراف', 'Dots': 'نقاط', 'Arrows': 'أسهم', 'Ticks': 'شرطات', 'Label size': 'حجم النص', 'Edit text': 'تحرير النص', 'Edit the text (or double-click it)': 'تحرير النص (أو انقر عليه نقرًا مزدوجًا)',
    'No fill: the shape is open': 'لا تعبئة: الشكل مفتوح', 'Kind': 'النوع', 'Highlight': 'تظليل', 'Underline': 'تسطير', 'Strikethrough': 'شطب', 'Drag a corner to resize, drag inside to move': 'اسحب زاوية لتغيير الحجم، واسحب من الداخل للتحريك', 'Properties of the selected mark': 'خصائص العلامة المحددة', 'Move the whole callout': 'تحريك التعليق كاملًا', 'Click here to close the shape': 'انقر هنا لإغلاق الشكل',
    'A polygon needs at least 3 points': 'المضلع يحتاج إلى 3 نقاط على الأقل', 'A polyline needs at least 2 points': 'الخط المتعدد يحتاج إلى نقطتين على الأقل',
    'Click to add corners. Click the first point, double-click or press Enter to close it.': 'انقر لإضافة الزوايا. انقر على النقطة الأولى أو انقر نقرًا مزدوجًا أو اضغط Enter لإغلاقه.',
    'Click to add points. Double-click or press Enter to finish. Backspace takes a point back.': 'انقر لإضافة النقاط. انقر نقرًا مزدوجًا أو اضغط Enter للإنهاء، وBackspace يحذف آخر نقطة.',
  };
  for (const k in add) if (!(k in AR)) AR[k] = add[k];
})();
