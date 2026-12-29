/* Edit text (brief M-04, omar 12 Dec 2026: "an easy, simple way to edit the writing directly,
 * like PDFgear, that never causes problems in Rasm").
 *
 * How it works, kept deliberately simple and safe:
 * - The Edit text tool: click a line of the PDF's own text. Rasm finds that line (the letters on
 *   the same baseline, up to a wide gap such as the next table column), reads how it is drawn
 *   (font size, font, bold/italic, colour, baseline: Rust `pdf_text_style`) and opens a box over
 *   it with the same text, size and colour. Enter (or clicking elsewhere) keeps the change, Esc
 *   cancels. Arabic and other right-to-left lines keep their right edge and direction.
 * - The change is a mark of its own kind ('tedit'): a box in the colour of the page behind the
 *   line (sampled from the picture of the page) that hides the old words, and the new words drawn
 *   at the old baseline in a matching font. Undo, Redo, Delete (which brings the old words back),
 *   unsaved-changes tracking and saving all go through the paths every other mark already uses,
 *   so the PDF's own content is never rewritten and can never be broken by an edit.
 * - On save it is written like the other marks: a locked, printable annotation whose appearance
 *   is the box with the new words, so every PDF reader shows and prints the new text, and Rasm
 *   turns it back into an editable change when the file is opened again.
 * - Inside Rasm, copying, Select all and Find see the new words, not the hidden ones.
 * Limits (said plainly to the user in the hint): the old words stay in the file under the box
 * (use Redact to remove words for good); rotated text and scanned pages (no text layer) are not
 * edited. The tool is on Windows only (omar: keep the phone app lean); edits made on Windows still
 * show on the phone.
 */
'use strict';
const TE = { cur: null, hide: new WeakSet() };
const teOk = c => /^#[0-9a-f]{6}$/i.test(c || '') ? c : '#000000';
const teRtl = s => { const m = /[A-Za-zÀ-ɏͰ-ϿЀ-ӿ]|[֐-ࣿיִ-﷿ﹰ-ﻼ]/.exec(s || ''); return !!m && /[֐-ࣿיִ-﷿ﹰ-ﻼ]/.test(m[0]); };
/* a PDF font name (ABCDEF+TimesNewRomanPS-BoldMT) -> CSS families, the closest installed font first */
const TE_KNOWN = [[/times/i, 'Times New Roman'], [/arial|helvetica|liberationsans/i, 'Arial'], [/calibri/i, 'Calibri'], [/cambria/i, 'Cambria'],
  [/courier/i, 'Courier New'], [/tahoma/i, 'Tahoma'], [/verdana/i, 'Verdana'], [/segoe/i, 'Segoe UI'], [/georgia/i, 'Georgia'], [/garamond/i, 'Garamond'],
  [/traditional ?arabic/i, 'Traditional Arabic'], [/simplified ?arabic/i, 'Simplified Arabic'], [/arabic ?typesetting/i, 'Arabic Typesetting'],
  [/sakkal/i, 'Sakkal Majalla'], [/andalus/i, 'Andalus'], [/aldhabi/i, 'Aldhabi'], [/urdu ?typesetting/i, 'Urdu Typesetting'], [/dubai/i, 'Dubai'],
  [/noto ?naskh/i, 'Noto Naskh Arabic'], [/noto ?sans ?arabic/i, 'Noto Sans Arabic'], [/amiri/i, 'Amiri'], [/cairo/i, 'Cairo'], [/tajawal/i, 'Tajawal']];
function teFamily(name, serif, fixed) {
  const base = String(name || '').replace(/^[A-Z]{6}\+/, '').split(/[-,]/)[0].replace(/(PS|MT|PSMT)$/, '');
  let fam = null;
  for (const [re, f] of TE_KNOWN) if (re.test(base)) { fam = f; break; }
  let alt = '';
  if (!fam && /^[A-Za-z][A-Za-z0-9 ]{1,40}$/.test(base)) { fam = base; const sp = base.replace(/([a-z])([A-Z])/g, '$1 $2'); if (sp !== base) alt = "'" + sp + "',"; }
  const gen = fixed ? "'Courier New',monospace" : serif ? "'Times New Roman',serif" : FONT;
  return (fam ? "'" + fam.replace(/'/g, '') + "'," : '') + alt + gen;
}
const teFont = (a, px) => (a.i ? 'italic ' : '') + (a.b ? '700 ' : '400 ') + px + 'px ' + (a.fam || FONT);
let teCtx = null;
function teW(a) {
  try { if (!teCtx) teCtx = document.createElement('canvas').getContext('2d'); teCtx.font = teFont(a, 100); return teCtx.measureText(a.text || '').width * a.size / 100; }
  catch (e) { return String(a.text || '').length * a.size * 0.55; }
}
/* the whole area the change covers: the old line, and as far as the new words reach. It is filled
   with the page colour, so the picture saved for it has no see-through edge (no grey outline in
   other readers) */
function teBox(a) {
  const w = teW(a), x0 = a.rtl ? a.x - w : a.x;
  return [Math.min(a.r[0], x0 - a.size * 0.1), a.r[1], Math.max(a.r[2], x0 + w + a.size * 0.1), a.r[3]];
}
function teSvg(a, ph) {
  const r = teBox(a), Y = y => f(ph - y);
  let o = '<rect x="' + f(r[0]) + '" y="' + Y(r[3]) + '" width="' + f(r[2] - r[0]) + '" height="' + f(r[3] - r[1]) + '" fill="' + teOk(a.bg || '#ffffff') + '"/>';
  if (a.text) o += '<text x="' + f(a.x) + '" y="' + Y(a.y) + '" font-size="' + f(a.size) + '" fill="' + teOk(a.c) + '" font-family="' + esc(a.fam || FONT) + '"' +
    (a.b ? ' font-weight="700"' : '') + (a.i ? ' font-style="italic"' : '') + (a.rtl ? ' direction="rtl"' : '') + ' xml:space="preserve">' + esc(a.text) + '</text>';
  return o;
}

/* ---------- what Rasm reads from the page: the new words instead of the hidden ones ---------- */
const teOn = n => V.ann.filter(a => a.type === 'tedit' && a.p === n);
const teSig = n => { const e = teOn(n); return e.length ? JSON.stringify(e.map(a => [a.r, a.text])) : ''; };
const teIn = (r, c) => { const x = (c[1] + c[3]) / 2, y = (c[2] + c[4]) / 2; return x > r[0] && x < r[2] && y > r[1] && y < r[3]; };
function teApply(n, ch) {
  const eds = teOn(n);
  if (!eds.length) { const o = ch.slice(); o._te = ''; return o; }
  const out = [], done = new Set();
  const put = a => {
    done.add(a);
    const s = Array.from(a.text || ''), w = teW(a), x0 = a.rtl ? a.x - w : a.x, step = s.length ? w / s.length : 0;
    s.forEach((c, k) => { const l = a.rtl ? x0 + w - (k + 1) * step : x0 + k * step; out.push([c, l, a.r[1], l + step, a.r[3], 1]); });
  };
  for (const c of ch) {
    const a = c[3] > c[1] && c[4] > c[2] ? eds.find(e => teIn(e.r, c)) : null;
    if (!a) { out.push(c); continue; }
    if (!done.has(a)) put(a);
  }
  eds.forEach(a => { if (!done.has(a)) { out.push(['\n', 0, 0, 0, 0]); put(a); } });
  out._te = teSig(n);
  return out;
}
{
  const _pt = pageText;
  pageText = async function (n) { const c = V.cache.get(n); if (c && c._te !== teSig(n)) V.cache.delete(n); return _pt.apply(this, arguments); };
  const _rd = readPageText;
  readPageText = async function (n, doc) {
    const r = await _rd.apply(this, arguments);
    if (doc !== V.doc || !Array.isArray(r) || r._err) return r;
    if (r._te !== undefined && r._te === teSig(n)) return r;
    const o = teApply(n, r); V.cache.set(n, o); return o;
  };
}
/* Find: matches hidden under a change are left out, the changed words are found */
function teFind(q, hs) {
  const eds = V.ann.filter(a => a.type === 'tedit');
  if (!eds.length || !q) return hs;
  const keep = hs.filter(h => !eds.some(a => a.p === h[0] + 1 && teIn(a.r, h)));
  const k = nrm(q.trim());
  eds.forEach(a => { if (k && nrm(cleanText(a.text || '')).includes(k)) { const b = teBox(a); keep.push([a.p - 1, b[0], b[1], b[2], b[3]]); } });
  return keep.sort((x, y) => x[0] - y[0] || y[2] - x[2] || x[1] - y[1]);
}

/* ---------- finding the line under the pointer ---------- */
function teLine(ch, p) {
  const ok = c => c && !c[5] && c[3] - c[1] > 0 && c[4] - c[2] > 0 && !/^\s*$/.test(c[0]);
  let bi = -1, bd = 1e18;
  for (let i = 0; i < ch.length; i++) {
    const c = ch[i]; if (!ok(c)) continue;
    const h = c[4] - c[2], dx = p[0] < c[1] ? c[1] - p[0] : p[0] > c[3] ? p[0] - c[3] : 0, dy = p[1] < c[2] ? c[2] - p[1] : p[1] > c[4] ? p[1] - c[4] : 0;
    if (dy > h * 0.3 || dx > h * 2) continue;
    const d = dx + dy * 3; if (d < bd) { bd = d; bi = i; if (!d) break; }
  }
  if (bi < 0) return null;
  const ref = ch[bi], mid0 = (ref[2] + ref[4]) / 2;
  /* the line's letter height: a short letter (Arabic م, a comma) may be the one clicked */
  const hs = ch.filter(c => ok(c) && c[2] <= mid0 && c[4] >= mid0 && Math.abs(c[1] - ref[1]) < 40 * (ref[4] - ref[2] + 4)).map(c => c[4] - c[2]).sort((x, y) => x - y);
  const h0 = Math.max(ref[4] - ref[2], hs.length ? hs[Math.floor(hs.length * 0.75)] : 0);
  const band = [], gaps = [];
  for (let i = 0; i < ch.length; i++) {
    const c = ch[i]; if (!c || c[5]) continue;
    const h = c[4] - c[2], m = (c[2] + c[4]) / 2;
    /* small letters (Arabic ي م ع, a dot) are as much part of the line as tall ones; only much
       bigger text (a title above) is left out */
    if (ok(c)) { if (Math.abs(m - mid0) < 0.45 * Math.max(h, h0) && h < h0 * 2.2) band.push(i); }
    else if (/^[ \u00A0]$/.test(c[0]) && Math.abs(m - mid0) < 0.6 * h0) gaps.push(c[1]);
  }
  band.sort((x, y) => ch[x][1] - ch[y][1]);
  /* the run of letters around the one clicked, up to a gap wider than about one letter height */
  const at = band.indexOf(bi), G = h0 * 1.1;
  let lo = at, hi = at, R = ch[bi][3], L = ch[bi][1];
  while (hi + 1 < band.length && ch[band[hi + 1]][1] - R <= G) { hi++; R = Math.max(R, ch[band[hi]][3]); }
  while (lo - 1 >= 0 && L - ch[band[lo - 1]][3] <= G) { lo--; L = Math.min(L, ch[band[lo]][1]); }
  const cs = band.slice(lo, hi + 1).map(i => ch[i]);
  return { text: teVisual(cs, gaps, h0), r: [Math.min(...cs.map(c => c[1])), Math.min(...cs.map(c => c[2])), Math.max(...cs.map(c => c[3])), Math.max(...cs.map(c => c[4]))], ref };
}
/* The words of a line from where its letters are on the page, not from the order the PDF stores
   them in (PDFs often keep Arabic backwards, or one word backwards and the next not). Left to
   right on the page, a space where the PDF has one or the gap is wide, then read as the line
   reads: an Arabic line from the right, with runs of Latin letters and numbers kept left to right. */
const TE_R = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/, TE_L = /[A-Za-z0-9\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF\u0660-\u0669\u06F0-\u06F9]/;
function teVisual(cs, gaps, h0) {
  const v = cs.slice().sort((a, b) => (a[1] + a[3]) - (b[1] + b[3]));
  const vis = [];
  v.forEach((c, k) => {
    if (k) { const p = v[k - 1], gap = c[1] - p[3]; if (gap > 0.3 * h0 || (gap > 0.1 * h0 && gaps.some(x => x >= p[3] - 1 && x <= c[1] + 1))) vis.push(' '); }
    vis.push(cleanText(c[0]));
  });
  const nR = cs.filter(c => TE_R.test(c[0])).length, nL = cs.filter(c => /[A-Za-z]/.test(c[0])).length;
  let out = vis;
  if (nR > nL) {
    /* an Arabic line: right to left, but Latin words and numbers inside it stay left to right */
    out = vis.slice().reverse();
    for (let i = 0; i < out.length;) {
      if (!TE_L.test(out[i])) { i++; continue; }
      let j = i; while (j + 1 < out.length && (TE_L.test(out[j + 1]) || (/^[.,:/\-]$/.test(out[j + 1]) && j + 2 < out.length && TE_L.test(out[j + 2])))) j++;
      const run = out.slice(i, j + 1).reverse(); out.splice(i, run.length, ...run); i = j + 1;
    }
  } else if (nR) {
    /* an English line with Arabic words in it: each Arabic run reads from its right */
    for (let i = 0; i < out.length;) {
      if (!TE_R.test(out[i])) { i++; continue; }
      let j = i; while (j + 1 < out.length && (TE_R.test(out[j + 1]) || (out[j + 1] === ' ' && j + 2 < out.length && TE_R.test(out[j + 2])))) j++;
      const run = out.slice(i, j + 1).reverse(); out.splice(i, run.length, ...run); i = j + 1;
    }
  }
  return out.join('').replace(/\s+/g, ' ').trim();
}

/* the colour of the page behind the line: the most common colour along the edge of its box in
   the picture of the page (white when the picture is not there yet) */
function teBg(n, r) {
  try {
    const d = pages()[n - 1], c = d && d._c; if (!c || !c.width) return '#ffffff';
    const W = pageW(n), H = pageH(n), sx = c.width / W, sy = c.height / H, x = c.getContext('2d');
    const x0 = Math.max(0, Math.floor(r[0] * sx)), x1 = Math.min(c.width - 1, Math.ceil(r[2] * sx)), y0 = Math.max(0, Math.floor((H - r[3]) * sy)), y1 = Math.min(c.height - 1, Math.ceil((H - r[1]) * sy));
    if (x1 <= x0 || y1 <= y0) return '#ffffff';
    const cnt = new Map(), add = (px, py) => { const v = x.getImageData(px, py, 1, 1).data, k = ((v[0] >> 3) << 10) | ((v[1] >> 3) << 5) | (v[2] >> 3); const e = cnt.get(k); if (e) e.n++; else cnt.set(k, { n: 1, v: [v[0], v[1], v[2]] }); };
    const N = 24;
    for (let i = 0; i <= N; i++) { const px = Math.round(x0 + (x1 - x0) * i / N); add(px, y0); add(px, y1); }
    for (let i = 1; i < N / 2; i++) { const py = Math.round(y0 + (y1 - y0) * i / (N / 2)); add(x0, py); add(x1, py); }
    let best = null; cnt.forEach(e => { if (!best || e.n > best.n) best = e; });
    return '#' + best.v.map(v => v.toString(16).padStart(2, '0')).join('');
  } catch (e) { return '#ffffff'; }
}

/* ---------- the tool ---------- */
async function teDown(n, p) {
  if (TE.cur) TE.cur(true);
  if (!V.native) { toast('Edit text needs the Rasm app for Windows.', 4000); return; }
  const tk = txtTok();
  const hit = V.ann.find(a => a.type === 'tedit' && a.p === n && (() => { const b = teBox(a); return p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3]; })());
  if (hit) { teEdit(hit); return; }
  const ch = await pageText(n); if (!txtLive(tk)) return;
  if (!ch.length) { toast('This page has no text to edit (a scan?). Use Tools, Text from scan, first, or add a Text note.', 5000); return; }
  const L = teLine(ch, p);
  if (!L || !L.text) { toast('No text here. Click on a line of text to change it.', 3000); return; }
  let st = null;
  try { st = await inv('pdf_text_style', { page: n - 1, x: (L.ref[1] + L.ref[3]) / 2, y: (L.ref[2] + L.ref[4]) / 2 }); } catch (e) { st = null; }
  if (!txtLive(tk)) return;
  if (st && Math.abs(((st[8] % 360) + 360) % 360) > 1 && Math.abs(((st[8] % 360) + 360) % 360 - 360) > 1) { toast('Turned (rotated) text cannot be edited yet.', 4000); return; }
  const r = L.r, lh = r[3] - r[1];
  let size = st && st[0] > 0 ? st[0] : lh / 1.15;
  if (size < lh * 0.4 || size > lh * 2.5) size = lh / 1.15;
  let base = st && isFinite(st[7]) ? st[7] : NaN;
  if (!(base >= r[1] - 0.5 && base <= r[3])) base = r[1] + lh * 0.22;
  const col = st && st[6] ? '#' + st[6].map(v => (v & 255).toString(16).padStart(2, '0')).join('') : '#000000';
  const rtl = teRtl(L.text), pad = Math.max(0.4, lh * 0.04);
  const a = {
    type: 'tedit', p: n, r: [r[0] - pad, r[1] - pad, r[2] + pad, r[3] + pad], x: rtl ? r[2] : r[0], y: base,
    text: L.text, orig: L.text, size, c: col, fam: teFamily(st && st[1], st && st[4], st && st[5]), b: !!(st && st[2]), i: !!(st && st[3]), rtl,
    bg: teBg(n, [r[0] - pad, r[1] - pad, r[2] + pad, r[3] + pad]),
  };
  teOpen(a, null);
}
function teEdit(a) { selectAnn(null); teOpen({ ...a }, a); }
/* the box to type in, over the line, in the line's own size, font and colour */
let textEditNoticeShown=false;
function teOpen(a, old) {
  if(!textEditNoticeShown){
    textEditNoticeShown=true;
    toast(LANG==='ar'?'يبقى النص الأصلي قابلًا للاستخراج من ملف PDF. لإزالة بيانات حساسة استخدم التنقيح.':
      'The original text can still be extracted from the PDF. Use Redact to remove sensitive information.',8500);
  }
  const n = a.p, d = pages()[n - 1]; if (!d) return;
  const sc = V.scale, H = pageH(n), r = a.r;
  const inp = document.createElement('input'); inp.type = 'text'; inp.className = 'ted'; inp.value = a.text; inp.spellcheck = false;
  inp.dir = a.rtl ? 'rtl' : 'ltr'; inp.setAttribute('aria-label', 'Edit text');
  const h = (r[3] - r[1]) * sc;
  Object.assign(inp.style, { top: (H - r[3]) * sc + 'px', height: h + 'px', font: teFont(a, a.size * sc), color: teOk(a.c), background: teOk(a.bg || '#ffffff'), lineHeight: h + 'px' });
  const fit = () => {
    const w = Math.max((r[2] - r[0]) * sc, teW({ ...a, text: inp.value }) * sc + a.size * sc * 0.6);
    inp.style.width = w + 'px';
    inp.style.left = (a.rtl ? r[2] * sc - w : r[0] * sc) + 'px';
  };
  fit();
  /* the old words under the box are hidden while typing, as they will be after */
  if (old) TE.hide.add(old);
  const doc0 = V.doc, src0 = V.src;
  d.appendChild(inp); paintAnn(n);
  inp.focus(); inp.select();
  let done = false;
  const fin = ok => {
    if (done) return; done = true; TE.cur = null; if (old) TE.hide.delete(old);
    const t = inp.value.replace(/\s+/g, ' ').trim(); inp.remove();
    if (V.doc !== doc0 || V.src !== src0) return;
    if (!ok) { paintAnn(n); return; }
    if (old) {
      const i = V.ann.indexOf(old); if (i < 0) { paintAnn(n); return; }
      if (t === old.text) { paintAnn(n); return; }
      pushUndo();
      if (t === old.orig) V.ann.splice(i, 1); /* back to the words that were there: the change goes */
      else V.ann[i] = { ...old, text: t };
      changed(n); return;
    }
    if (t === a.text) { paintAnn(n); return; }
    addAnn({ ...a, text: t });
  };
  TE.cur = fin;
  inp.oninput = fit;
  inp.onblur = () => fin(true);
  inp.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); fin(false); } else if (e.key === 'Enter') { e.preventDefault(); fin(true); } };
  inp.onmousedown = e => e.stopPropagation();
}
/* a change being typed over is not drawn twice */
{ const _ae = annEl; annEl = function (a) { if (a && TE.hide.has(a)) return ''; return _ae.apply(this, arguments); }; }
/* leaving the tool or the document ends the typing (kept, like a text note) */
{ const _st = setTool; setTool = function () { if (TE.cur) TE.cur(true); return _st.apply(this, arguments); }; }

(function () {
  const css = document.createElement('style');
  css.textContent = '.pg input.ted{position:absolute;z-index:6;margin:0;padding:0 1px;border:0;outline:1.5px dashed #2563eb;outline-offset:1px;box-sizing:border-box;white-space:pre}' +
    '#viewer.t-edtext .pg{cursor:text}';
  document.head.appendChild(css);
  const b = document.querySelector('#mk [data-tool="edtext"]');
  if (PHONE) { if (b) b.remove(); return; }
  Object.assign(AR, {
    'Edit text': 'تعديل النص',
    'Edit text: click a line of the PDF\'s own text, change it, press Enter': 'تعديل النص: انقر سطرًا من نص الملف نفسه، وعدّله، ثم اضغط Enter',
    'Enter saves the change. Esc cancels. The original text remains in the PDF. Use Redact for sensitive information.': 'اضغط Enter لتثبيت التعديل أو Esc للإلغاء. يبقى النص الأصلي داخل ملف PDF. استخدم التنقيح للمعلومات الحساسة.',
    'Edit text needs the Rasm app for Windows.': 'تعديل النص يحتاج إلى تطبيق رسم على ويندوز.',
    'This page has no text to edit (a scan?). Use Tools, Text from scan, first, or add a Text note.': 'لا نص قابلًا للتعديل في هذه الصفحة (هل هي ممسوحة ضوئيًا؟). استعمل أولًا الأدوات ثم «نص من صورة ممسوحة»، أو أضف ملاحظة نصية.',
    'No text here. Click on a line of text to change it.': 'لا نص هنا. انقر على سطر من النص لتعديله.',
    'Turned (rotated) text cannot be edited yet.': 'لا يمكن بعدُ تعديل النص المائل أو المدوَّر.',
    'Text edit': 'تعديل نص',
  });
})();
