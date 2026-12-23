/* Rulers along the top and left of the page area: an option, off until the user turns it on (the
 * ruler button in the status bar, the page size menu, or Ctrl+K). Windows and web, not phones.
 *
 * Each page on screen is measured from its own top left corner, as it is shown (after rotation), in
 * mm, cm, inches or points, or in the drawing's own units when a scale is set for the page. The
 * position of the pointer is marked on both. Only a way of looking: nothing goes into the PDF.
 * Loaded after viewguide.js and uses its pgSize().
 */
'use strict';
(() => {
  if (PHONE) return;
  const SIZE = 24, MAJOR = 58, view = $('#viewer'), main = $('#main');
  const UNITS = { mm: 25.4 / 72, cm: 2.54 / 72, in: 1 / 72, pt: 1 }; // of one point
  const NAMES = { mm: 'Millimetres', cm: 'Centimetres', in: 'Inches', pt: 'Points', scale: 'Drawing scale' };
  const R = { on: false, unit: 'mm', at: null, raf: 0, name: '' };
  try { R.on = localStorage.getItem('rasm_rulers') === '1'; const u = localStorage.getItem('rasm_ruler_unit'); if (NAMES[u]) R.unit = u; } catch (_) {}
  const keep = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };

  const el = (tag, id) => { const e = document.createElement(tag); e.id = id; return e; };
  const top = el('canvas', 'rulTop'), left = el('canvas', 'rulLeft'), corner = el('button', 'rulUnit');
  top.className = left.className = 'rul'; top.setAttribute('aria-hidden', 'true'); left.setAttribute('aria-hidden', 'true');
  corner.type = 'button'; corner.title = 'Ruler units'; corner.setAttribute('aria-haspopup', 'menu');
  main.append(top, left, corner);

  /* the unit of page n: its factor from points and its name. Without a scale the drawing's own unit
     is not known, so the ruler says mm and measures the paper */
  function unitOf(n) {
    if (R.unit === 'scale') { const c = calFor(n); return c && c.k > 0 ? { k: c.k, name: c.unit } : { k: UNITS.mm, name: 'mm' }; }
    return { k: UNITS[R.unit], name: R.unit };
  }
  /* the distance between numbers: 1, 2 or 5 times a power of ten, never closer than MAJOR pixels */
  function steps(px) {
    const raw = MAJOR / px, p = 10 ** Math.floor(Math.log10(raw)), m = [1, 2, 5, 10].find(x => x * p >= raw * 0.999);
    return { step: m * p, parts: m === 2 ? 4 : m === 5 ? 5 : 10, dec: Math.max(0, -Math.floor(Math.log10(m * p) + 1e-9)) };
  }
  /* the pages on screen, going out from the current one */
  function shown() {
    const c = pages(), V0 = view.getBoundingClientRect(), out = [];
    const see = i => { const d = c[i]; if (!d) return false; const r = d.getBoundingClientRect(); if (!r.width || r.bottom <= V0.top || r.top >= V0.bottom) return false; out.push({ n: i + 1, r }); return true; };
    const cur = V.cur - 1; see(cur);
    for (const d of [1, -1]) for (let i = cur + d, miss = 0; i >= 0 && i < c.length && miss < 2; i += d) miss = see(i) ? 0 : miss + 1;
    return out;
  }
  function paper(cv, w, h) {
    const d = Math.max(1, window.devicePixelRatio || 1), W = Math.round(w * d), H = Math.round(h * d);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; cv.style.width = w + 'px'; cv.style.height = h + 'px'; }
    const x = cv.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, w, h); return x;
  }
  /* one page's part of a ruler. `at` turns a distance from the start of the ruler into a place on the
     canvas, `dir` is the way it runs there: the left ruler is drawn turned, so it runs backwards */
  function scale(x, from, len, pt, u, end, at, dir, C) {
    const px = len / (pt * u.k), { step, parts, dec } = steps(px), small = step / parts, x0 = Math.min(at(from), at(from + len));
    x.fillStyle = C.bg; x.fillRect(x0, 0, len, SIZE);
    x.save(); x.beginPath(); x.rect(x0 - 0.5, 0, len + 1, SIZE); x.clip();
    x.strokeStyle = C.tick; x.fillStyle = C.text; x.beginPath();
    const a = Math.max(0, Math.floor(-from / px / small)), b = Math.min(Math.ceil(pt * u.k / small), Math.ceil((end - from) / px / small));
    for (let i = a; i <= b; i++) {
      const q = Math.round(at(from + i * small * px)) + 0.5 * dir, h = i % parts === 0 ? 12 : parts % 2 === 0 && i % (parts / 2) === 0 ? 8 : 5;
      x.moveTo(q, SIZE); x.lineTo(q, SIZE - h);
    }
    x.stroke(); x.textAlign = dir > 0 ? 'left' : 'right';
    for (let i = Math.floor(a / parts); i * parts <= b; i++) x.fillText((i * step).toFixed(dec), at(from + i * step * px) + 3 * dir, 10);
    x.restore();
  }
  function pointer(x, at, value, end, C) {
    x.strokeStyle = x.fillStyle = C.acc; x.beginPath(); x.moveTo(at, 0); x.lineTo(at, SIZE); x.stroke();
    const w = x.measureText(value).width + 8, l = at + 4 + w > end ? at - 4 - w : at + 4;
    x.fillRect(l, 1, w, 13); x.fillStyle = '#fff'; x.fillText(value, l + 4, 11);
  }
  function draw() {
    R.raf = 0;
    if (!R.on || !V.doc || document.body.classList.contains('home')) return;
    const box = view.getBoundingClientRect(), w = view.clientWidth, h = view.clientHeight; if (!w || !h) return;
    const X = view.offsetLeft, Y = view.offsetTop;
    top.style.left = X + 'px'; top.style.top = Y - SIZE + 'px'; left.style.left = X - SIZE + 'px'; left.style.top = Y + 'px';
    corner.style.left = X - SIZE + 'px'; corner.style.top = Y - SIZE + 'px';
    const css = getComputedStyle(document.documentElement), v = k => css.getPropertyValue(k).trim();
    const C = { bg: v('--bg'), tick: v('--mut'), text: v('--fg'), acc: v('--acc') };
    const list = shown(), t = paper(top, w, SIZE), l = paper(left, SIZE, h);
    for (const x of [t, l]) { x.font = '10px "Segoe UI",Tahoma,Arial,sans-serif'; x.lineWidth = 1; x.textBaseline = 'alphabetic'; x.direction = 'ltr'; x.textAlign = 'left'; }
    l.translate(0, h); l.rotate(-Math.PI / 2); // the left ruler reads upwards: along = h - distance from the top
    /* the pages beside each other in the row under the pointer, or in the current one, share the top ruler */
    const over = R.at && list.find(p => R.at.x >= p.r.left && R.at.x <= p.r.right && R.at.y >= p.r.top && R.at.y <= p.r.bottom);
    const here = over || list.find(p => p.n === V.cur) || list[0];
    for (const p of list) if (Math.abs(p.r.top - here.r.top) < 2) scale(t, p.r.left - box.left, p.r.width, pgSize(p.n)[0], unitOf(p.n), w, d => d, 1, C);
    const rows = [];
    for (const p of [here, ...list]) if (p && !rows.some(r => Math.abs(r.r.top - p.r.top) < 2)) rows.push(p);
    for (const p of rows) scale(l, p.r.top - box.top, p.r.height, pgSize(p.n)[1], unitOf(p.n), h, d => h - d, -1, C);
    if (over) {
      const u = unitOf(over.n), [pw, ph] = pgSize(over.n), fx = (R.at.x - over.r.left) / over.r.width, fy = (R.at.y - over.r.top) / over.r.height;
      const num = (f, pt, len) => (f * pt * u.k).toFixed(Math.min(4, Math.max(0, Math.ceil(Math.log10(len / (pt * u.k))))));
      pointer(t, R.at.x - box.left, num(fx, pw, over.r.width), w, C);
      pointer(l, h - (R.at.y - box.top), num(fy, ph, over.r.height), h, C);
    }
    const u = here ? unitOf(here.n).name : R.unit;
    if (R.name !== u) corner.textContent = R.name = u; // the Arabic view translates it
  }
  const soon = () => { if (R.on && !R.raf) R.raf = requestAnimationFrame(draw); };

  function show(on) {
    R.on = on; keep('rasm_rulers', on ? '1' : '0');
    const n = V.cur; document.body.classList.toggle('rulers', on);
    button.classList.toggle('on', on); button.setAttribute('aria-pressed', String(on));
    if (V.doc) { const old = V.scale; relayout(); if (old !== V.scale) goTo(n); } // Fit width leaves room for them
    soon();
  }
  function unit(u) { R.unit = u; keep('rasm_ruler_unit', u); soon(); }
  window.RasmRulers = { toggle: () => show(!R.on), get on() { return R.on; } };

  /* where it is turned on and off */
  const button = el('button', 'bRulers'); button.type = 'button'; button.className = 'ib doc';
  button.title = 'Rulers around the page: show or hide'; button.setAttribute('aria-label', 'Rulers');
  button.innerHTML = icon('<path d="M3 3H21V8H8V21H3ZM12 3V5.5M16 3V5.5M3 12H5.500M3 16H5.500"/>'.replace(/500/g, '5'));
  $('#bFit').after(button); button.onclick = () => show(!R.on);
  { const old = $('#bFit').onclick; $('#bFit').onclick = function (e) {
    old.call(this, e); const p = $('#pop'); if (p.hidden || !V.doc || p.querySelector('[data-rul]')) return;
    p.insertAdjacentHTML('beforeend', '<div class="sep"></div><button data-rul="1"><b>' + (R.on ? '✓ ' : '') + 'Rulers</b><small>Along the top and left of the page</small></button>');
  }; }
  corner.onclick = () => {
    if (!$('#pop').hidden) { hidePop(); return; }
    const cal = V.doc && calFor(V.cur);
    showPop(corner, Object.keys(NAMES).map(k => '<button data-ru="' + k + '"><b>' + (R.unit === k ? '✓ ' : '') + NAMES[k] + '</b>' +
      (k === 'scale' ? '<small>' + (cal ? 'Real lengths, from the scale set for this page' : 'Set the scale first, with Measure') + '</small>' : '') + '</button>').join('') +
      '<div class="sep"></div><button data-rul="1"><b>Hide the rulers</b></button>');
  };
  $('#pop').addEventListener('click', e => {
    const u = e.target.closest('[data-ru]'), r = e.target.closest('[data-rul]'); if (!u && !r) return;
    hidePop(); if (r) show(!R.on); else unit(u.dataset.ru);
  });

  /* what moves the pages under them */
  view.addEventListener('scroll', soon, { passive: true });
  addEventListener('pointermove', e => { if (!R.on) return; R.at = e.target instanceof Element && e.target.closest('#viewer') ? { x: e.clientX, y: e.clientY } : null; soon(); }, { passive: true });
  new ResizeObserver(soon).observe(view);
  new MutationObserver(soon).observe(main, { attributes: true, attributeFilter: ['style', 'data-dock'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', soon);
  { const b = build; build = function () { b.apply(this, arguments); soon(); }; }
  { const z = zoomStep; zoomStep = function () { z.apply(this, arguments); soon(); }; }
  { const m = mark; mark = function () { m.apply(this, arguments); soon(); }; }
  if (R.on) show(true);

  Object.assign(AR, {
    'Rulers': 'المسطرتان', 'Rulers around the page: show or hide': 'مسطرتان حول الصفحة: إظهار أو إخفاء', 'Along the top and left of the page': 'أعلى الصفحة ويسارها', 'Hide the rulers': 'إخفاء المسطرتين',
    'Ruler units': 'وحدة المسطرة', 'Millimetres': 'ملّيمتر', 'Centimetres': 'سنتيمتر', 'Inches': 'بوصة', 'Points': 'نقطة', 'Drawing scale': 'مقياس الرسم',
    'Real lengths, from the scale set for this page': 'الأطوال الحقيقية حسب مقياس هذه الصفحة', 'Set the scale first, with Measure': 'اضبط المقياس أولًا من أداة القياس',
  });
})();
