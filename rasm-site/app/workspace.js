/* Workspace UX revision (omar's handoff, 9 Dec 2026). Windows and web; phones keep their own
 * layout. Presentation only: every button below calls the command handler that already exists
 * (setTool, the Compare entry, the project library, the Measure / Stamp / Highlight menus, Sign),
 * so the document model, saving and undo are untouched.
 *
 * 1. Header: Open on the left; Find, Compare and Project library (labelled), Tools, Save as,
 *    Save and Settings on the right. My Library (books) is named "My books" so it is never taken
 *    for the project library.
 * 2. Tool strip in named groups: Navigate (Select, Pan), Annotate (Callout, Highlight, Pen, Text),
 *    Draw (Polyline, Polygon, Shapes), Review (Measure, Guide, Stamp), History (Undo, Redo, More).
 *    Highlight, Measure and Stamp are split buttons: one click uses the last safe choice, the
 *    chevron opens the menu. Redact and Sign live under More. New profiles start docked at the
 *    top with names; an existing profile keeps its layout (ui.js).
 * 3. Context strip beside the page: the tool in use and how to use it, its colour and weight,
 *    and the existing properties of the selected mark (#propBar) - never over the drawing.
 * 4. Quick tooltips (about 300 ms, at once on keyboard focus) from each button's title.
 */
'use strict';
const WS = { on: !PHONE && !TOUCH, lastMeas: 'len', lastStamp: null };
/* text goes into the page in English; the Arabic view translates it as it is added (applyLang) */
const wsT = s => s;

/* ---------- 1. header ---------- */
(function () {
  if (!WS.on) return;
  const hdr = document.querySelector('header'), tools = $('#bTools'), find = $('#bFind');
  const lab = (b, text) => { if (!b) return; b.classList.remove('ib'); b.classList.add('out', 'hlab'); if (!b.querySelector('.hl')) b.insertAdjacentHTML('beforeend', '<span class="hl">' + text + '</span>'); };
  /* Open sits at the left, after the app mark */
  const open = $('#bOpen'), brand = hdr.querySelector('.brand');
  if (open && brand) { brand.after(open); lab(open, 'Open'); }
  /* Compare: the same handler as Tools > Compare drawings, works without a document */
  if ($('#openCompare')) {
    const b = document.createElement('button'); b.id = 'hCompare'; b.type = 'button';
    b.title = 'Compare two drawings side by side or as a difference';
    b.setAttribute('aria-label', 'Compare');
    b.innerHTML = RI('compare-side-by-side');
    tools.before(b); lab(b, 'Compare');
    b.onclick = () => { $('#openCompare').onclick(); };
  }
  /* Undo and Redo, always in view beside Save, whatever happens to the tool strip */
  const save = $('#bSaveAs') || $('#bSave');
  for (const [id, ic, text, title] of [['Undo', 'undo', 'Undo', 'Undo (Ctrl+Z)'], ['Redo', 'redo', '', 'Redo (Ctrl+Y)']]) {
    const b = document.createElement('button'), src = $('#b' + id); b.id = 'h' + id; b.type = 'button'; b.className = 'ib doc'; b.title = title; b.setAttribute('aria-label', id);
    b.innerHTML = RI(ic); b.disabled = true; save.before(b); if (text) lab(b, text);
    b.onclick = () => src.onclick();
    new MutationObserver(() => { b.disabled = src.disabled; }).observe(src, { attributes: true, attributeFilter: ['disabled'] });
  }
  /* Project library: labelled, next to Compare */
  const refs = $('#bRefs');
  if (refs) { tools.before(refs); lab(refs, 'Project library'); }
  if (find) { const c = $('#hCompare') || refs || tools; c.before(find); }
  const lib = $('#bLib'); if (lib) { lib.title = 'My books: PDFs you read, with covers and the page you stopped on'; lib.setAttribute('aria-label', 'My books'); }
  const sv = $('#bSaveAs'); if (sv) sv.title = 'Save as: a new PDF file, the open file keeps its changes (Ctrl+Shift+S)';
})();

/* ---------- 2. grouped tool strip ---------- */
const WS_GROUPS = [
  ['Navigate', ['select', 'pan']],
  ['Annotate', ['edtext', 'callout', 'hl', 'pen', 'text']],
  ['Draw', ['polyline', 'polygon', 'cloud', '#bShape']],
  ['Review', ['#bMeas', '#bGuide', '#bStamp']],
  ['History', ['#bUndo', '#bRedo', '#bMore']],
];
function wsBtn(tool, icon, label, title) {
  const b = document.createElement('button'); b.type = 'button'; b.dataset.tool = tool; b.title = title;
  b.innerHTML = RI(icon) + '<span class="lb">' + label + '</span>';
  b.onclick = () => setTool(tool);
  return b;
}
function wsSplit(main, label, open) {
  /* the chevron of a split button: opens the menu of the button beside it */
  const c = document.createElement('button'); c.type = 'button'; c.className = 'chev';
  c.title = label; c.setAttribute('aria-label', label); c.setAttribute('aria-haspopup', 'menu');
  c.innerHTML = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>';
  c.onclick = e => { e.stopPropagation(); if (!$('#pop').hidden && $('#pop')._from === main) { hidePop(); return; } open(); $('#pop')._from = main; };
  main.after(c); main.classList.add('split');
  return c;
}
(function () {
  if (!WS.on) return;
  const mk = $('#mk'), q = s => s[0] === '#' ? $(s) : mk.querySelector('[data-tool="' + s + '"]');
  /* new direct tools: Pan, Polyline, Polygon */
  mk.querySelector('[data-tool="select"]').after(wsBtn('pan', 'pan', 'Pan', 'Pan: drag to move around the page (also Space + drag or the middle mouse button)'));
  const sh = $('#bShape');
  sh.before(wsBtn('polyline', 'polyline', 'Polyline', 'Polyline: click points, double-click or Enter to finish'));
  sh.before(wsBtn('polygon', 'polygon', 'Polygon', 'Polygon: click corners, click the first point, double-click or Enter to close'));
  sh.before(wsBtn('cloud', 'cloud', 'Cloud', 'Cloud: drag a box, the revision cloud is drawn around it'));
  sh.title = 'Shapes: line, arrow, rectangle, ellipse';
  /* More: Redact and Sign, by name */
  const more = document.createElement('button'); more.id = 'bMore'; more.type = 'button'; more.title = 'More tools: Redact and sign';
  more.setAttribute('aria-haspopup', 'menu');
  more.innerHTML = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/></svg><span class="lb">More</span>';
  const red = mk.querySelector('[data-tool="redact"]'), sign = $('#bSign'), lock = $('#bLock');
  for (const b of [red, sign, lock]) if (b) b.classList.add('wsHidden');
  more.onclick = e => {
    if (!$('#pop').hidden && $('#pop')._from === more) { hidePop(); return; }
    showPop(more, '<div role="menu">' + (window.RasmDesk ? '<button data-desk="home" role="menuitem">Quick actions <small>Ctrl+K</small></button>' : '') + '<button data-ws="redact" role="menuitem">' + icon(RASM_ICONS.redact) + wsT('Redact') + ' <small>' + wsT('draw boxes, then Apply to remove for good') + '</small></button>' +
      '<button data-ws="sign" role="menuitem">' + icon(IC.sign || RASM_ICONS['edit-text']) + wsT('Visual signature') + ' <small>' + wsT('draw, type or add an image only') + '</small></button>' +
      ($('#bLock') ? '<button data-ws="lock" role="menuitem">' + icon(RASM_ICONS.protect) + wsT('Digital signature with certificate') + ' <small>' + wsT('sign a copy and detect later changes') + '</small></button>' : '') + '</div>');
    $('#pop')._from = more;
  };
  /* rebuild the order in groups (the elements move; their handlers stay) */
  const tail = $('#mk .sep') || null;
  const frag = document.createDocumentFragment();
  for (const [name, items] of WS_GROUPS) {
    const g = document.createElement('span'); g.className = 'mkg'; g.dataset.g = name; g.setAttribute('aria-hidden', 'true'); g.textContent = wsT(name);
    frag.appendChild(g);
    for (const it of items) { const el = it === '#bMore' ? more : q(it); if (el) frag.appendChild(el); }
  }
  const head = $('#mkHide');
  head.after(frag);
  if (red) more.after(red);
  if (sign) more.after(sign);
  if (lock) more.after(lock);
  if (tail) for (const s of mk.querySelectorAll('.sep')) s.remove();
  /* split buttons */
  const bh = mk.querySelector('[data-tool="hl"]');
  bh.title = 'Highlight (H). The arrow beside it chooses Underline (U) or Strikethrough (S)';
  bh.onclick = () => { hidePop(); setTool(TM[V.tool] ? V.tool : lastTM); };
  wsSplit(bh, 'Highlight options', () => showPop(bh, Object.keys(TM).map(k => '<button data-tm="' + k + '">' + icon(TM[k][1]) + TM[k][0] + '</button>').join('')));
  const ms = $('#bMeas'), msMenu = ms.onclick;
  ms.title = 'Measure length (the arrow beside it: area, count, set scale)';
  ms.onclick = () => { hidePop(); setTool(WS.lastMeas); };
  wsSplit(ms, 'Measure options', () => msMenu({ currentTarget: ms }));
  const st = $('#bStamp'), stMenu = st.onclick;
  st.title = 'Stamp: place the last stamp again, or choose one (the arrow beside it)';
  st.onclick = () => { hidePop(); if (!V.doc) return; if (!WS.lastStamp) { stMenu({ currentTarget: st }); $('#pop')._from = st; return; } const s = WS.lastStamp; s.img ? useStampImg(s.img) : startPending(mkStamp(s.t, s.c)); };
  wsSplit(st, 'Stamp options', () => stMenu({ currentTarget: st }));
})();
/* the last measuring mode (never Set scale) and the last stamp, for the split buttons */
{ const _st = setTool; setTool = function (t) { if (['len', 'area', 'count'].includes(t)) WS.lastMeas = t; _st.apply(this, arguments); wsCtx(); }; }
{ const _ms = mkStamp; mkStamp = function (t, c) { WS.lastStamp = { t, c }; return _ms.apply(this, arguments); }; }
{ const _us = useStampImg; useStampImg = function (u) { WS.lastStamp = { img: u }; return _us.apply(this, arguments); }; }
document.addEventListener('click', e => {
  const b = e.target.closest('#pop [data-ws]'); if (!b) return;
  e.stopImmediatePropagation(); hidePop();
  if (b.dataset.ws === 'redact') setTool('redact');
  else if (b.dataset.ws === 'sign') $('#bSign').onclick();
  else if (b.dataset.ws === 'lock') $('#bLock').click();
}, true);
/* the button of the tool in use shows it, also inside More */
{ const _st = setTool; setTool = function (t) { _st.apply(this, arguments); const m = $('#bMore'); if (m) m.classList.toggle('on', t === 'redact'); }; }

/* Polyline / Polygon have their own buttons: the Shapes button keeps the last plain shape */
{ const _st = setTool; setTool = function (t) {
  _st.apply(this, arguments);
  if (!WS.on) return;
  const sh = $('#bShape'); if (!sh) return;
  if (['polyline', 'polygon', 'cloud'].includes(t)) { sh.classList.remove('on'); const k = WS.lastShape || 'rect', ic = sh.querySelector('.ic'); if (ic && SH[k]) ic.innerHTML = SH[k][1]; }
  else if (SH[t]) WS.lastShape = t;
}; }

/* the strip never needs a scroll bar: when it is too long for the window, names go first
   (group names, then the less used tool names), the core tools keep theirs longest */
/* least needed names first; Select, Polyline, Polygon, Measure and Guide keep theirs longest */
const WS_DROP = ['#bRedo', '#bUndo', '#bMore', 'edtext', 'text', 'pen', 'callout', '#bStamp', 'pan', '#bShape', 'cloud', 'hl', '#bGuide', 'polygon', '#bMeas', 'polyline', 'select'];
function wsFit() {
  if (!WS.on) return;
  const mk = $('#mk'), b = document.body, q = s => s[0] === '#' ? $(s) : mk.querySelector('[data-tool="' + s + '"]');
  b.classList.remove('mk-fit1');
  const cl = q('cloud'); cl?.classList.remove('wsHidden');
  for (const el of mk.querySelectorAll('.nolb')) el.classList.remove('nolb');
  const dock = $('#main').dataset.dock;
  if (dock === 'top' || dock === 'bottom') {
    const over = () => mk.scrollWidth > mk.clientWidth + 1;
    for (const k of WS_DROP) { if (!over()) break; const el = q(k); if (el) el.classList.add('nolb'); if (k === '#bShape' && over()) b.classList.add('mk-fit1'); }
    if (over()) cl?.classList.add('wsHidden'); // no room even without names: Cloud is in the Shapes menu too
  }
  if (typeof dockSize === 'function') dockSize();
  wsOver();
}
/* UX-01: when the strip still does not fit (narrow window, vertical dock), it scrolls inside itself
   with a visible bar and faded edges that show more commands lie that way; the mouse wheel scrolls
   it, and a command reached by keyboard is brought into view. Nothing is ever out of reach. */
function wsOver() {
  const mk = $('#mk'); if (!mk) return;
  const v = mk.classList.contains('v'), over = v ? mk.scrollHeight > mk.clientHeight + 1 : mk.scrollWidth > mk.clientWidth + 1;
  mk.classList.toggle('mk-over', over);
  const pos = v ? mk.scrollTop : Math.abs(mk.scrollLeft), max = v ? mk.scrollHeight - mk.clientHeight : mk.scrollWidth - mk.clientWidth;
  mk.classList.toggle('mk-more-s', over && pos > 2); mk.classList.toggle('mk-more-e', over && pos < max - 2);
}
if (WS.on) {
  const mk = $('#mk');
  mk.addEventListener('scroll', wsOver, { passive: true });
  mk.addEventListener('wheel', e => {
    if (!mk.classList.contains('mk-over') || mk.classList.contains('v') || e.ctrlKey) return;
    const d = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX; if (!d) return;
    mk.scrollLeft += (getComputedStyle(mk).direction === 'rtl' ? -d : d); e.preventDefault();
  }, { passive: false });
  mk.addEventListener('focusin', e => { if (mk.classList.contains('mk-over')) e.target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); });
}
if (WS.on) {
  addEventListener('resize', () => requestAnimationFrame(wsFit));
  { const _ua = uiApply; uiApply = function () { _ua.apply(this, arguments); requestAnimationFrame(wsFit); }; }
  { const _al = applyLang; applyLang = function () { _al.apply(this, arguments); setTimeout(wsFit, 60); }; }
  requestAnimationFrame(wsFit);
  /* the context strip already says how to use the tool: no second copy of it in a toast */
  const _t = toast; toast = function (m) { if (m && $('#ctx') && !$('#ctx').hidden && Object.values(WS_HINT).includes(m)) return; return _t.apply(this, arguments); };
}

/* Pan: drag the page with the left button; it only scrolls the viewer (like Space + drag) */
(function () {
  if (!WS.on) return;
  const v = $('#viewer'); let d = null;
  v.addEventListener('mousedown', e => {
    if (V.tool !== 'pan' || e.button !== 0 || !V.doc) return;
    e.preventDefault(); e.stopImmediatePropagation();
    d = { x: e.clientX, y: e.clientY, l: v.scrollLeft, t: v.scrollTop }; v.classList.add('panning');
  }, true);
  addEventListener('mousemove', e => { if (!d) return; v.scrollLeft = d.l - (e.clientX - d.x); v.scrollTop = d.t - (e.clientY - d.y); });
  addEventListener('mouseup', () => { if (d) { d = null; v.classList.remove('panning'); } });
})();

/* ---------- 3. context strip ---------- */
const WS_HINT = {
  select: 'Click a mark to select it, drag to move it. Drag over text to select text.',
  pan: 'Drag to move around the page. Space + drag works with any tool.',
  hl: 'Drag over text, or drag a box over an area.', ul: 'Drag over text to underline it.', st: 'Drag over text to strike it through.',
  pen: 'Draw freehand. Release to finish the stroke.',
  text: 'Click where the note goes, then type. Esc cancels.',
  edtext: 'Enter saves the change. Esc cancels. The original text remains in the PDF. Use Redact for sensitive information.',
  callout: 'Click the point to comment on, drag to where the box goes, then type.',
  polyline: 'Click to add points. Double-click or press Enter to finish. Backspace takes a point back.',
  polygon: 'Click to add corners. Click the first point, double-click or press Enter to close it.',
  line: 'Drag from start to end.', arrow: 'Drag from the tail to the tip.', rect: 'Drag a box.', ellipse: 'Drag a box around the ellipse.', cloud: 'Drag a box: the cloud is drawn around it. Right-click any shape to turn it into another.',
  len: 'Click two points to measure a length.', area: 'Click the corners of the area, double-click to finish.', count: 'Click each item to count it.',
  cal: 'Draw along a length you know, then enter it.',
  redact: 'Draw boxes over what to remove, then Apply. Nothing is removed until you Apply.',
};
const WS_NAME = { select: 'Select', pan: 'Pan', hl: 'Highlight', ul: 'Underline', st: 'Strikethrough', pen: 'Pen', text: 'Text', callout: 'Callout', edtext: 'Edit text', polyline: 'Polyline', polygon: 'Polygon', line: 'Line', arrow: 'Arrow', rect: 'Rectangle', ellipse: 'Ellipse', cloud: 'Cloud', len: 'Measure length', area: 'Measure area', count: 'Count', cal: 'Set scale', redact: 'Redact' };
function wsCtxEl() {
  let c = $('#ctx'); if (c) return c;
  c = document.createElement('div'); c.id = 'ctx'; c.setAttribute('role', 'toolbar'); c.setAttribute('aria-label', 'Tool and mark properties');
  c.innerHTML = '<b class="ctxName"></b><span class="ctxProps"></span><span class="ctxSel"></span><span class="ctxHint"></span>';
  $('#main').appendChild(c);
  /* the colour and weight controls move here from the tool strip (same buttons, same handlers) */
  const props = c.querySelector('.ctxProps'), sw = $('#mk .swg'), sz = $('#bSz');
  if (sw) { sw.insertAdjacentHTML('beforebegin', ''); props.appendChild(sw); }
  if (sz) { const l = document.createElement('span'); l.className = 'ctxSz'; l.innerHTML = '<span class="ctxSzL"></span>'; l.appendChild(sz); props.appendChild(l);
    for (const [d, sign, title] of [[-1, '\u2212', 'Thinner or smaller'], [1, '+', 'Thicker or larger']]) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'ctxStep'; b.dataset.d = d; b.textContent = sign; b.title = title; b.setAttribute('aria-label', title);
      b.onclick = () => stepSz(d); if (d < 0) sz.before(b); else sz.after(b);
    } }
  /* the selected mark's own properties (markup2.js) sit in the strip, never over the page */
  const pb = typeof propBar === 'function' ? propBar() : null; if (pb) c.querySelector('.ctxSel').appendChild(pb);
  return c;
}
function wsCtx() {
  if (!WS.on) return;
  const c = wsCtxEl(), t = V.tool, a = V.selId != null ? V.ann.find(x => x.id === V.selId) : null;
  c.hidden = !V.doc;
  document.body.classList.toggle('has-ctx', !!V.doc);
  const name = a && t === 'select' ? null : wsT(WS_NAME[t] || t);
  c.querySelector('.ctxName').textContent = name || '';
  c.querySelector('.ctxName').hidden = !name;
  const hint = a && t === 'select' ? '' : wsT(WS_HINT[t] || '');
  c.querySelector('.ctxHint').textContent = hint;
  const textual = (a && (a.type === 'text' || a.type === 'callout')) || (!a && (t === 'text' || t === 'callout'));
  const l = c.querySelector('.ctxSzL'); if (l) l.textContent = wsT(textual ? 'Text size (pt)' : lineMode() ? 'Line weight (pt)' : 'Size'); syncSz();
  const sz = $('#bSz'); if (sz) sz.title = wsT(a ? 'Size of the selected mark' : 'Size of new marks') + (lineMode() ? '' : ' (' + szMin + '–' + szMax + ')');
  /* a highlight, underline or strikethrough has no line weight: its size is set by its corners */
  const lw = c.querySelector('.ctxSz'); if (lw) lw.hidden = a ? !!a.rects : (t === 'hl' || t === 'ul' || t === 'st');
  const none = t === 'pan' || t === 'select' && !a || t === 'cal' || t === 'redact' || t === 'edtext' || a && a.type === 'tedit';
  c.querySelector('.ctxProps').hidden = none;
  if (typeof dockSize === 'function') requestAnimationFrame(wsCtxSize);
  if (V.doc && !WS.fitted) { WS.fitted = true; requestAnimationFrame(wsFit); }
  if (!V.doc) WS.fitted = false;
}
function wsCtxSize() { const c = $('#ctx'); $('#main').style.setProperty('--ctxh', c && !c.hidden ? c.offsetHeight + 'px' : '0px'); window.mkKeep?.(); }
if (WS.on) {
  { const _sel = selectAnn; selectAnn = function () { _sel.apply(this, arguments); wsCtx(); }; }
  { const _b = build; build = function () { _b.apply(this, arguments); wsCtx(); }; }
  { const _cd = closeDoc; closeDoc = function () { _cd.apply(this, arguments); wsCtx(); }; }
  wsCtxEl(); wsCtx();
  if (window.ResizeObserver) new ResizeObserver(() => { wsCtxSize(); }).observe($('#ctx'));
}

/* ---------- 4. quick tooltips ---------- */
(function () {
  if (!WS.on) return;
  const tip = document.createElement('div'); tip.id = 'qtip'; tip.setAttribute('role', 'tooltip'); tip.hidden = true; document.body.appendChild(tip);
  let tm = 0, cur = null;
  const text = el => el.dataset.tip || el.getAttribute('title') || '';
  const show = el => {
    if (el.getAttribute('title')) { el.dataset.tip = el.getAttribute('title'); el.removeAttribute('title'); }
    const t = wsT(text(el)); if (!t || !el.isConnected) return;
    tip.textContent = t; tip.hidden = false; cur = el;
    const r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    let x = Math.max(6, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 6)), y = r.bottom + 6;
    if (y + h > innerHeight - 4) y = r.top - h - 6;
    if (el.closest('#mk.v')) { x = r.right + 8 + w > innerWidth ? r.left - w - 8 : r.right + 8; y = Math.max(6, r.top + r.height / 2 - h / 2); }
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  };
  const hide = () => { clearTimeout(tm); tip.hidden = true; if (cur && cur.dataset.tip && !cur.getAttribute('title')) cur.setAttribute('title', cur.dataset.tip); cur = null; };
  const target = e => e.target.closest && e.target.closest('header button, #mk button, #ctx button, #bar button, .tabs button');
  document.addEventListener('pointerover', e => { const el = target(e); if (!el || el === cur) return; hide(); if (e.buttons) return; tm = setTimeout(() => show(el), 300); });
  document.addEventListener('pointerout', e => { const el = target(e); if (el && !el.contains(e.relatedTarget)) hide(); });
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); }, true);
  document.addEventListener('focusin', e => { const el = target(e); hide(); if (el && el.matches(':focus-visible')) show(el); });
  document.addEventListener('focusout', hide);
  addEventListener('blur', hide);
})();

(function () {
  const add = {
    'Open': 'فتح', 'Compare': 'مقارنة', 'Project library': 'مكتبة المشروع', 'Compare two drawings side by side or as a difference': 'قارن رسمتين جنبًا إلى جنب أو بعرض الفرق',
    'My books: PDFs you read, with covers and the page you stopped on': 'كتبي: ملفات PDF التي تقرؤها، بأغلفتها والصفحة التي توقفت عندها', 'My books': 'كتبي',
    'Save as: a new PDF file, the open file keeps its changes (Ctrl+Shift+S)': 'حفظ باسم: ملف PDF جديد، ويبقى الملف المفتوح بتغييراته (Ctrl+Shift+S)',
    'Navigate': 'تنقّل', 'Annotate': 'تعليق', 'Draw': 'رسم', 'Review': 'مراجعة', 'History': 'السجل',
    'Pan': 'تحريك', 'Polyline': 'خط متعدد', 'Polygon': 'مضلع', 'More': 'المزيد', 'Redact': 'تنقيح', 'Sign': 'توقيع',
    'Pan: drag to move around the page (also Space + drag or the middle mouse button)': 'تحريك: اسحب للتنقل في الصفحة (وكذلك المسافة مع السحب أو زر الفأرة الأوسط)',
    'Polyline: click points, double-click or Enter to finish': 'خط متعدد: انقر النقاط، ثم انقر نقرًا مزدوجًا أو اضغط Enter للإنهاء',
    'Polygon: click corners, click the first point, double-click or Enter to close': 'مضلع: انقر الزوايا، ثم انقر النقطة الأولى أو انقر نقرًا مزدوجًا أو اضغط Enter للإغلاق',
    'More tools: Redact and sign': 'أدوات أخرى للتنقيح والتوقيع', 'Digital signature with certificate': 'توقيع رقمي بشهادة', 'Visual signature': 'توقيع مرئي', 'sign a copy and detect later changes': 'وقّع نسخة تكشف أي تعديل لاحق', 'draw boxes, then Apply to remove for good': 'ارسم مربعات ثم اضغط «تطبيق» للإزالة النهائية', 'draw, type or add an image only': 'رسم أو كتابة أو صورة فقط',
    'Highlight (H). The arrow beside it chooses Underline (U) or Strikethrough (S)': 'تظليل (H). السهم بجانبه يختار التسطير (U) أو الشطب (S)',
    'Highlight options': 'خيارات التظليل', 'Measure options': 'خيارات القياس', 'Stamp options': 'خيارات الختم',
    'Measure length (the arrow beside it: area, count, set scale)': 'قياس الطول (السهم بجانبه: المساحة، العد، ضبط المقياس)',
    'Stamp: place the last stamp again, or choose one (the arrow beside it)': 'ختم: ضع آخر ختم مرة أخرى، أو اختر ختمًا (السهم بجانبه)',
    'Shapes: line, arrow, rectangle, ellipse': 'أشكال: خط، سهم، مستطيل، قطع ناقص',
    'Select': 'تحديد', 'Highlight': 'تظليل', 'Underline': 'تسطير', 'Strikethrough': 'شطب', 'Pen': 'قلم', 'Text': 'نص', 'Callout': 'تعليق بسهم', 'Line': 'خط', 'Arrow': 'سهم', 'Rectangle': 'مستطيل', 'Ellipse': 'قطع ناقص',
    'Measure length': 'قياس الطول', 'Measure area': 'قياس المساحة', 'Count': 'عدّ', 'Set scale': 'ضبط المقياس',
    'Click a mark to select it, drag to move it. Drag over text to select text.': 'انقر علامة لتحديدها واسحبها لتحريكها. اسحب فوق النص لتحديده.',
    'Drag to move around the page. Space + drag works with any tool.': 'اسحب للتنقل في الصفحة. المسافة مع السحب تعمل مع أي أداة.',
    'Drag over text, or drag a box over an area.': 'اسحب فوق النص، أو ارسم مربعًا فوق منطقة.', 'Drag over text to underline it.': 'اسحب فوق النص لتسطيره.', 'Drag over text to strike it through.': 'اسحب فوق النص لشطبه.',
    'Draw freehand. Release to finish the stroke.': 'ارسم بحرية، وارفع الإصبع أو الزر لإنهاء الخط.', 'Click where the note goes, then type. Esc cancels.': 'انقر موضع الملاحظة ثم اكتب. Esc للإلغاء.',
    'Click the point to comment on, drag to where the box goes, then type.': 'انقر النقطة المعلَّق عليها، واسحب إلى موضع المربع، ثم اكتب.',
    'Drag from start to end.': 'اسحب من البداية إلى النهاية.', 'Drag from the tail to the tip.': 'اسحب من الذيل إلى الرأس.', 'Drag a box.': 'ارسم مربعًا.', 'Drag a box around the ellipse.': 'ارسم مربعًا حول القطع الناقص.',
    'Click two points to measure a length.': 'انقر نقطتين لقياس الطول.', 'Click the corners of the area, double-click to finish.': 'انقر زوايا المساحة، ثم انقر نقرًا مزدوجًا للإنهاء.', 'Click each item to count it.': 'انقر كل عنصر لعدّه.',
    'Draw along a length you know, then enter it.': 'ارسم على طول معروف لديك ثم أدخله.',
    'Draw boxes over what to remove, then Apply. Nothing is removed until you Apply.': 'ارسم مربعات فوق ما تريد إزالته ثم اضغط «تطبيق». لا يُزال شيء قبل التطبيق.',
    'Cloud': 'سحابة', 'Cloud: drag a box, the revision cloud is drawn around it': 'سحابة: ارسم مربعًا فتُرسم سحابة المراجعة حوله', 'Drag a box: the cloud is drawn around it. Right-click any shape to turn it into another.': 'ارسم مربعًا فتُرسم السحابة حوله. انقر أي شكل بالزر الأيمن لتحويله إلى شكل آخر.',
    'Undo': 'تراجع', 'Redo': 'إعادة', 'Undo (Ctrl+Z)': 'تراجع (Ctrl+Z)', 'Redo (Ctrl+Y)': 'إعادة (Ctrl+Y)', 'Size': 'الحجم', 'Thinner or smaller': 'أرقّ أو أصغر', 'Thicker or larger': 'أسمك أو أكبر', 'Thinner line': 'خط أرقّ', 'Thicker line': 'خط أسمك', 'Line thickness': 'سماكة الخط',
    'Text size': 'حجم النص', 'Line weight': 'سماكة الخط', 'Text size (pt)': 'حجم النص (نقطة)', 'Line weight (pt)': 'سماكة الخط (نقطة)', 'Size of the selected mark': 'حجم العلامة المحددة', 'Size of new marks': 'حجم العلامات الجديدة',
    'Tool and mark properties': 'الأداة وخصائص العلامة', 'Reset to recommended layout': 'استعادة التخطيط الموصى به',
  };
  for (const k in add) if (!(k in AR)) AR[k] = add[k];
})();
