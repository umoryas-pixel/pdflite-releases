/* Page display modes (brief V-01) and the manual Axis Guide (G-01).
 *
 * Axis Guide: two full-length lines at right angles (longitudinal and transverse) that cross at
 * an origin the user drags over the drawing's grid axes, and turn together around that point.
 * It lives in the page's own units, inside the page element, so it moves with pan, zoom and
 * window size exactly like the drawing. It is never markup: it is not in V.ann, is never saved
 * into the PDF, printed or exported, and is kept per document (view state, not document data).
 * Loaded after app.js and uses its globals.
 */
'use strict';

/* ---------- V-01: continuous / single page / two pages / two pages with cover ---------- */
const VIEW_MODES = [['cont', 'Continuous', 'Pages one after another', 'continuous'], ['single', 'Single page', 'One page at a time', 'single-page'], ['two', 'Two pages', 'Side by side', 'two-page'], ['cover', 'Two pages, cover first', 'First page on its own, like a book', 'two-page']];
try { V.view = PHONE ? 'cont' : (localStorage.getItem('rasm_view') || 'cont'); if (!VIEW_MODES.some(m => m[0] === V.view)) V.view = 'cont'; } catch (_) { V.view = 'cont'; }
let changingView=false;
function setView(m) {
  if (!VIEW_MODES.some(x => x[0] === m)) return;
  const keep = V.cur;
  V.view = m; try { localStorage.setItem('rasm_view', m); } catch (_) {}
  if (!V.doc) return;
  /* The old scroll position can briefly point into a different row while
     the layout is rebuilt. Follow only after restoring the chosen page. */
  changingView=true;
  try { fitScale(); build(); goTo(keep); upd(); }
  finally { changingView=false; }
  const guide=axgLoad();
  if(guide?.on&&!axgDrag&&axgFollow(guide)){axgSave();axgPaint();}
  diag('view', { m });
}
/* LIFE-01: turning to another page in single-page view drops a capture in progress (its page is
   no longer on screen, so it could only be finished blind) */
{ const _ss = showSingle; showSingle = function (n) {
  const c = pages(); if (c.length) { const k = Math.min(c.length, Math.max(1, n | 0)); if (k !== V.cur && typeof cancelCapture === 'function') cancelCapture(); }
  return _ss.apply(this, arguments);
}; }
/* the Page size menu (status bar) gets the display modes */
(function () {
  const b = $('#bFit'); if (!b || PHONE) return;
  const old = b.onclick;
  b.onclick = ev => {
    old.call(b, ev);
    const p = $('#pop'); if (p.hidden || !V.doc || p.querySelector('[data-view]')) return;
    const sep = document.createElement('div'); sep.className = 'sep';
    const first = p.querySelector('.sep');
    const frag = document.createDocumentFragment(); frag.appendChild(sep);
    for (const [k, t, h] of VIEW_MODES) {
      const x = document.createElement('button'); x.dataset.view = k;
      x.innerHTML = '<b>' + (V.view === k ? '✓ ' : '') + t + '</b><small>' + h + '</small>';
      frag.appendChild(x);
    }
    if (first) p.insertBefore(frag, first); else p.appendChild(frag);
  };
  $('#pop').addEventListener('click', e => { const x = e.target.closest('[data-view]'); if (!x) return; hidePop(); setView(x.dataset.view); });
})();
/* single page: the wheel turns the page at the top or bottom of a page */
let wheelTurn = 0, wheelLast = 0, wheelDy = 0, wheelSign = 0;
$('#viewer').addEventListener('wheel', e => {
  if (V.view !== 'single' || !V.doc || e.ctrlKey) return;
  const v = e.currentTarget, dy = e.deltaY, now = performance.now(), size = Math.abs(dy);
  /* one push turns one page: the tail of a touchpad push (close events, never growing) does not
     turn another, and neither does anything in the moment right after a turn */
  /* A dropped frame can delay the declining tail. Allow a longer gap only
     while the magnitude strictly decreases in the same direction. */
  const gap = now - wheelLast, sign = Math.sign(dy);
  const tail = sign === wheelSign && now - wheelTurn < 900 &&
    ((gap < 60 && size <= wheelDy) || (gap <= 130 && size < wheelDy));
  const fresh = now - wheelTurn < 220;
  wheelLast = now; wheelDy = size; wheelSign = sign;
  if (fresh) { e.preventDefault(); return; }
  if (tail) return;
  if (dy > 0 && v.scrollTop + v.clientHeight >= v.scrollHeight - 2 && V.cur < V.doc.numPages) { e.preventDefault(); goTo(V.cur + 1); wheelTurn = now; }
  else if (dy < 0 && v.scrollTop <= 0 && V.cur > 1) { e.preventDefault(); goTo(V.cur - 1); v.scrollTop = v.scrollHeight; wheelTurn = now; }
}, { passive: false });

/* ---------- G-01: Axis Guide ---------- */
const AXG = { key: null, g: null, panel: null };
const axgKey = () => V.src ? 'axg:' + tkey(V.src) : null;
function axgLoad() {
  const k = axgKey(); if (k === AXG.key) return AXG.g;
  AXG.key = k; AXG.g = null;
  try { const g = k && JSON.parse(localStorage.getItem(k) || 'null'); if (g && g.p >= 1 && isFinite(g.x) && isFinite(g.y) && isFinite(g.a)) AXG.g = g; } catch (_) {}
  return AXG.g;
}
function axgSave() { const k = axgKey(); if (!k) return; try { AXG.g ? localStorage.setItem(k, JSON.stringify(AXG.g)) : localStorage.removeItem(k); } catch (_) {} }
const pgSize = n => V.sizes ? V.sizes[n - 1] : [V.base.width, V.base.height];
const norm180 = a => { a = ((a % 180) + 180) % 180; return a > 90 ? a - 180 : a; }; /* the cross looks the same every 90°, but keep -90..90 for the box */
const fmtA = a => (Math.round(a * 10) / 10).toFixed(1);

/* the middle of the part of page n that is on screen, in page units */
function visibleMid(n) {
  const [w, h] = pgSize(n), d = pages()[n - 1]; if (!d) return [w / 2, h / 2];
  const r = d.getBoundingClientRect(), v = $('#viewer').getBoundingClientRect();
  const l = Math.max(r.left, v.left), t = Math.max(r.top, v.top), rr = Math.min(r.right, v.right), b = Math.min(r.bottom, v.bottom);
  if (rr <= l || b <= t) return [w / 2, h / 2];
  return [((l + rr) / 2 - r.left) / r.width * w, ((t + b) / 2 - r.top) / r.height * h];
}
function axgPlace(n) {
  if (!V.doc) return;
  n = n || V.cur; const [x, y] = visibleMid(n);
  AXG.g = Object.assign({ a: 0, lock: false, hx: false, hy: false }, AXG.g || {}, { on: true, p: n, x, y });
  axgSave(); axgPaint(); axgPanel();
}
function axgPaint() {
  document.querySelectorAll('#viewer .axg').forEach(e => e.remove());
  const g = axgLoad();
  if (!g || !g.on || !V.doc || g.p > V.doc.numPages) { axgPanelSync(); return; }
  const d = pages()[g.p - 1]; if (!d) return;
  const [w, h] = pgSize(g.p), L = 2 * Math.hypot(w, h), r = 7 / V.scale, R = Math.min(60 / V.scale, Math.max(w, h) / 3);
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg');
  s.setAttribute('class', 'axg' + (g.lock ? ' lock' : '')); s.setAttribute('viewBox', '0 0 ' + w + ' ' + h); s.setAttribute('preserveAspectRatio', 'none');
  s.setAttribute('aria-label', 'Axis guide');
  const ln = (cls, x1, y1, x2, y2) => '<line class="' + cls + '" x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '"/>';
  let inner = '<g transform="rotate(' + g.a + ' ' + g.x + ' ' + g.y + ')">';
  if (!g.hx) inner += ln('hit', g.x - L, g.y, g.x + L, g.y) + ln('ax ax-x', g.x - L, g.y, g.x + L, g.y);
  if (!g.hy) inner += ln('hit', g.x, g.y - L, g.x, g.y + L) + ln('ax ax-y', g.x, g.y - L, g.x, g.y + L);
  if (!g.lock) inner += '<line class="arm" x1="' + g.x + '" y1="' + g.y + '" x2="' + (g.x + R) + '" y2="' + g.y + '"/><circle class="rot" cx="' + (g.x + R) + '" cy="' + g.y + '" r="' + r + '"><title>Drag to turn the guide (Shift: steps of 15°)</title></circle>';
  inner += '<circle class="org" cx="' + g.x + '" cy="' + g.y + '" r="' + r + '"><title>Drag to move the guide</title></circle></g>';
  s.innerHTML = inner; d.appendChild(s);
  axgPanelSync();
}
/* page units under the pointer */
/* (from the page element, which stays while the guide's own drawing is replaced on every move) */
function axgPt(e) { const d = pages()[AXG.g.p - 1], b = d.getBoundingClientRect(), [w, h] = pgSize(AXG.g.p); return [(e.clientX - b.left) / b.width * w, (e.clientY - b.top) / b.height * h]; }
let axgDrag = null;
document.addEventListener('pointerdown', e => {
  const t = e.target; if (!(t instanceof Element)) return;
  const svg = t.closest && t.closest('svg.axg'); if (!svg || !AXG.g || AXG.g.lock) return;
  const kind = t.classList.contains('rot') ? 'rot' : (t.classList.contains('org') || t.classList.contains('hit') || t.classList.contains('ax')) ? 'move' : null;
  if (!kind) return;
  e.preventDefault(); e.stopPropagation();
  const [px, py] = axgPt(e);
  axgDrag = { kind, dx: AXG.g.x - px, dy: AXG.g.y - py, id: e.pointerId, key: AXG.key, orig: Object.assign({}, AXG.g) };
  document.body.classList.add('axg-drag');
}, true);
/* the viewer's own mouse handlers (markup, crop, text selection) never see a guide drag */
document.addEventListener('mousedown', e => { if (e.target instanceof Element && e.target.closest('svg.axg') && !(AXG.g && AXG.g.lock)) { const c = e.target.classList; if (c.contains('rot') || c.contains('org') || c.contains('hit') || c.contains('ax')) { e.stopPropagation(); e.preventDefault(); } } }, true);
/* LIFE-01: Esc (or a lost pointer) puts the guide back where the drag started; a drag never
   carries over to another document's guide */
function axgDragCancel(restore) {
  const dr = axgDrag; if (!dr) return false;
  axgDrag = null; document.body.classList.remove('axg-drag');
  if (restore && AXG.g && AXG.key === dr.key) { Object.assign(AXG.g, dr.orig); axgSave(); }
  axgPaint(); return true;
}
document.addEventListener('pointercancel', e => { if (axgDrag && e.pointerId === axgDrag.id) axgDragCancel(true); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && axgDrag) { e.preventDefault(); e.stopPropagation(); axgDragCancel(true); } }, true);
document.addEventListener('pointermove', e => {
  if (!axgDrag || e.pointerId !== axgDrag.id) return;
  if (axgDrag.key !== AXG.key || !AXG.g) { axgDragCancel(false); return; }
  const g = AXG.g, [px, py] = axgPt(e), [w, h] = pgSize(g.p);
  if (axgDrag.kind === 'move') { g.x = Math.min(w, Math.max(0, px + axgDrag.dx)); g.y = Math.min(h, Math.max(0, py + axgDrag.dy)); }
  else {
    let a = Math.atan2(py - g.y, px - g.x) * 180 / Math.PI;
    if (e.shiftKey) a = Math.round(a / 15) * 15;
    else { const n = Math.round(a / 90) * 90; if (Math.abs(a - n) < 0.6) a = n; } /* gentle pull to square */
    g.a = norm180(a);
  }
  axgPaintFast();
});
document.addEventListener('pointerup', e => {
  if (!axgDrag || e.pointerId !== axgDrag.id) return;
  if (axgDrag.key !== AXG.key) { axgDragCancel(false); return; }
  axgDrag = null; document.body.classList.remove('axg-drag'); axgSave(); axgPaint();
});
let axgRaf = 0;
function axgPaintFast() { cancelAnimationFrame(axgRaf); axgRaf = requestAnimationFrame(axgPaint); }

/* the small guide panel: angle, nudge, square, lock, which lines, move here, remove */
function axgPanel() {
  if (!AXG.panel) {
    const p = document.createElement('div'); p.id = 'axgPanel'; p.setAttribute('role', 'toolbar'); p.setAttribute('aria-label', 'Axis guide');
    p.innerHTML = '<span class="axt">' + icon(RASM_ICONS['axis-guide']) + '<b>Axis guide</b></span>' +
      '<button data-g="l" title="Turn left 0.5° (Shift: 5°)">↺</button><label class="axa"><input id="axgA" type="number" step="0.1" min="-90" max="90" aria-label="Guide angle in degrees">°</label><button data-g="r" title="Turn right 0.5° (Shift: 5°)">↻</button>' +
      '<button data-g="sq" title="Back to horizontal and vertical">0°</button>' +
      '<button data-g="lock" title="Lock the guide so it cannot be moved by mistake"></button>' +
      '<button data-g="hx" title="Show or hide the longitudinal line">—</button><button data-g="hy" title="Show or hide the transverse line">|</button>' +
      '<button data-g="here" title="Put the guide in the middle of the page on screen">Move here</button>' +
      '<button data-g="hide" title="Hide the guide (it stays where it is)">Hide</button><button data-g="rm" title="Remove the guide">✕</button>';
    $('#main').appendChild(p); AXG.panel = p;
    p.addEventListener('click', e => {
      const b = e.target.closest('[data-g]'); if (!b || !AXG.g) return; const g = AXG.g, st = e.shiftKey ? 5 : 0.5;
      switch (b.dataset.g) {
        case 'l': g.a = norm180(g.a - st); break;
        case 'r': g.a = norm180(g.a + st); break;
        case 'sq': g.a = 0; break;
        case 'lock': g.lock = !g.lock; break;
        case 'hx': g.hx = !g.hx; if (g.hx && g.hy) g.hy = false; break;
        case 'hy': g.hy = !g.hy; if (g.hx && g.hy) g.hx = false; break;
        case 'here': { const [x, y] = visibleMid(V.cur); g.p = V.cur; g.x = x; g.y = y; break; }
        case 'hide': g.on = false; break;
        case 'rm': AXG.g = null; break;
      }
      axgSave(); axgPaint();
    });
    p.querySelector('#axgA').addEventListener('change', e => { if (!AXG.g) return; const v = parseFloat(e.target.value); if (isFinite(v)) { AXG.g.a = norm180(v); axgSave(); axgPaint(); } });
  }
  axgPanelSync();
}
function axgPanelSync() {
  const p = AXG.panel, g = AXG.g; const show = !!(p && g && g.on && V.doc);
  if (p) p.hidden = !show;
  const btn = $('#bGuide'); if (btn) { btn.classList.toggle('on', !!(g && g.on && V.doc)); btn.setAttribute('aria-pressed', g && g.on ? 'true' : 'false'); }
  if (!show) return;
  const a = p.querySelector('#axgA'); if (document.activeElement !== a) a.value = fmtA(g.a);
  const lk = p.querySelector('[data-g="lock"]'); lk.textContent = g.lock ? 'Unlock' : 'Lock'; lk.classList.toggle('on', g.lock);
  p.querySelector('[data-g="hx"]').classList.toggle('off', !!g.hx); p.querySelector('[data-g="hy"]').classList.toggle('off', !!g.hy);
}
/* the toolbar button: show the guide (placing it on the page on screen the first time), or hide it */
(function () {
  const meas = $('#bMeas'); if (!meas || PHONE) return;
  const b = document.createElement('button'); b.id = 'bGuide'; b.title = 'Axis guide: two lines at right angles to line up with the drawing\'s grid axes. Not printed or saved.';
  b.innerHTML = icon(RASM_ICONS['axis-guide']) + '<span class="lb">Guide</span>';
  meas.after(b);
  b.onclick = () => {
    if (!V.doc) return;
    const g = axgLoad();
    if (g && g.on) { g.on = false; axgSave(); axgPaint(); return; }
    if (g && g.p <= V.doc.numPages) { g.on = true; axgFollow(g); axgSave(); axgPaint(); axgPanel(); return; }
    axgPlace(V.cur);
  };
})();
/* 1.0.5: the guide goes with the page you are on: on another page of a multi-page file it takes
   the same spot and angle there (sheets of a set share their grid), kept inside the page */
function axgFollow(g) {
  if (changingView || !g || !V.doc || g.p === V.cur || V.cur > V.doc.numPages) return false;
  /* only once its page has left the screen: zooming or scrolling within that page never moves it */
  const d = pages()[g.p - 1]; if (d) { const r = d.getBoundingClientRect(), v = $('#viewer').getBoundingClientRect(); if (r.bottom > v.top && r.top < v.bottom && r.right > v.left && r.left < v.right) return false; }
  const [w, h] = pgSize(V.cur); g.p = V.cur; g.x = Math.min(w, Math.max(0, g.x)); g.y = Math.min(h, Math.max(0, g.y)); return true;
}
{ const _mark = mark; mark = function () { _mark.apply(this, arguments); const g = V.doc && axgLoad(); if (g && g.on && !axgDrag && axgFollow(g)) { axgSave(); axgPaint(); } }; }
/* every redraw of the pages (zoom, open, tab switch, view mode) puts the guide back */
{ const _build = build; build = function () { _build.apply(this, arguments); const k = AXG.key; AXG.key = null; axgPaint(); if (axgDrag && AXG.key !== k) axgDragCancel(false); if (axgDrag) axgDrag.key = AXG.key; if (AXG.g && AXG.g.on) axgPanel(); }; }
{ const _close = closeDoc; closeDoc = function () { axgDrag = null; document.body.classList.remove('axg-drag'); _close.apply(this, arguments); AXG.key = null; AXG.g = null; axgPanelSync(); }; }

(function () {
  const add = {
    'Continuous': 'متصل', 'Pages one after another': 'الصفحات متتالية', 'Single page': 'صفحة واحدة', 'One page at a time': 'صفحة في كل مرة',
    'Two pages': 'صفحتان', 'Side by side': 'جنبًا إلى جنب', 'Two pages, cover first': 'صفحتان والغلاف منفرد', 'First page on its own, like a book': 'الصفحة الأولى وحدها كغلاف الكتاب',
    'Axis guide': 'محور الإرشاد', 'Guide': 'المحور', 'Lock': 'قفل', 'Unlock': 'فك القفل', 'Move here': 'انقله هنا', 'Hide': 'إخفاء',
    'Axis guide: two lines at right angles to line up with the drawing\'s grid axes. Not printed or saved.': 'محور الإرشاد: خطان متعامدان لمطابقة محاور شبكة المخطط. لا يُطبع ولا يُحفظ في الملف.',
    'Turn left 0.5° (Shift: 5°)': 'تدوير لليسار 0.5° (مع Shift: ‏5°)', 'Turn right 0.5° (Shift: 5°)': 'تدوير لليمين 0.5° (مع Shift: ‏5°)',
    'Back to horizontal and vertical': 'إعادته أفقيًا وعموديًا', 'Lock the guide so it cannot be moved by mistake': 'قفل المحور حتى لا يتحرك خطأً',
    'Show or hide the longitudinal line': 'إظهار الخط الطولي أو إخفاؤه', 'Show or hide the transverse line': 'إظهار الخط العرضي أو إخفاؤه',
    'Put the guide in the middle of the screen': 'وضع المحور في منتصف الصفحة المعروضة', 'Put the guide in the middle of the page on screen': 'وضع المحور في منتصف الصفحة المعروضة', 'Hide the guide (it stays where it is)': 'إخفاء المحور (يبقى في مكانه)', 'Remove the guide': 'إزالة المحور',
    'Drag to turn the guide (Shift: steps of 15°)': 'اسحب لتدوير المحور (مع Shift: خطوات 15°)', 'Drag to move the guide': 'اسحب لتحريك المحور', 'Guide angle in degrees': 'زاوية المحور بالدرجات',
  };
  for (const k in add) if (!(k in AR)) AR[k] = add[k];
})();
