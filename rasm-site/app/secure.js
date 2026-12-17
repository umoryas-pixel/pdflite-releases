/* Redaction, cropping and passwords. Loaded after app.js and pages.js; uses their globals.
 *
 * Redaction is real: every page with a redaction box is redrawn as a picture with the boxes
 * painted black, so the text, images and hidden layers under the boxes are gone from the file
 * (not just covered). The rest of that page's text can no longer be selected; OCR can bring
 * it back. Pages without boxes are not touched.
 */
'use strict';
(function () {
  const ICR = '<rect x="4" y="9" width="16" height="6" rx="1" class="f"/><rect x="4" y="9" width="16" height="6" rx="1"/><path d="M4 5h9M4 19h12"/>';
  const b = document.querySelector('#mk [data-tool="redact"]');
  if (b) b.innerHTML = icon(ICR) + '<span class="lb">' + b.textContent.trim() + '</span>';
  const tb = document.querySelector('#tools .tt [data-t="protect"]');
  TI.protect = '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>';
  TD.protect = ['Password', 'Lock a PDF with a password (AES-256), or take the password off one you can open.'];
  if (tb) tb.innerHTML = icon(TI.protect) + '<span>' + tb.textContent.trim() + '</span>';
})();

/* ---------- redaction ---------- */
function redactUi() {
  const n = V.ann.filter(a => a.type === 'redact').length;
  if (n) toast(n + ' area' + (n > 1 ? 's' : '') + ' marked for redaction', 0, { label: 'Apply redactions', fn: applyRedactions });
  else toast('');
}

/* F-07: redacted pages are drawn at up to 300 dpi (a picture of at most 48 MP, so an A0 drawing
   still gets about 175 dpi; it was 4096 px, about 85 dpi on A0). The engine draws big pages in
   strips of at most 16 MP, the most it draws in one go. */
const REDACT_DPI = 300, REDACT_MAX_PX = 48e6, REDACT_MAX_SIDE = 16000;
async function renderShown(n, dpi) {
  const W = pageW(n), H = pageH(n);
  let s = dpi / 72;
  s = Math.min(s, REDACT_MAX_SIDE / Math.max(W, H), Math.sqrt(REDACT_MAX_PX / (W * H)));
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(W * s)); c.height = Math.max(1, Math.round(H * s));
  const x = c.getContext('2d', { alpha: false, willReadFrequently: true }); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  if (V.native) {
    const rows = Math.max(1, Math.floor(16e6 / c.width));
    for (let y = 0; y < c.height; y += rows) {
      const h = Math.min(rows, c.height - y);
      const bmp = await rawBitmap(await inv('pdf_tile', { page: n - 1, scale: s, x: 0, y, w: c.width, h }));
      x.drawImage(bmp, 0, y); bmp.close();
    }
  } else {
    const pg = await V.doc.getPage(n), vp = pg.getViewport({ scale: s });
    await pg.render({ canvasContext: x, viewport: vp }).promise;
  }
  return { c, x, s, W, H };
}

/* The redacted page picture: lossless (Flate, RGB) when that is not much bigger than JPEG, which
   is the case for drawings and text; JPEG for photos and scans. Rows go through the compressor
   a strip at a time, so the whole page is never held twice as raw pixels. */
async function pagePicture(pdf, c, x) {
  const jpg = new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92))).arrayBuffer());
  let flate = null;
  if (typeof CompressionStream === 'function') {
    const cs = new CompressionStream('deflate'), wr = cs.writable.getWriter(), out = new Response(cs.readable).arrayBuffer();
    const rows = Math.max(1, Math.floor(4e6 / c.width)), lim = jpg.length * 1.5;
    for (let y = 0; y < c.height; y += rows) {
      const h = Math.min(rows, c.height - y), d = x.getImageData(0, y, c.width, h).data, rgb = new Uint8Array(c.width * h * 3);
      for (let i = 0, j = 0; i < d.length; i += 4, j += 3) { rgb[j] = d[i]; rgb[j + 1] = d[i + 1]; rgb[j + 2] = d[i + 2]; }
      await wr.write(rgb);
    }
    await wr.close(); flate = new Uint8Array(await out); if (flate.length > lim) flate = null;
  }
  if (!flate) return { img: await pdf.embedJpg(jpg), kind: 'jpeg' };
  const raw = PDFRawStream.of(pdf.context.obj({ Type: 'XObject', Subtype: 'Image', Width: c.width, Height: c.height, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'FlateDecode', Length: flate.length }), flate);
  return { ref: pdf.context.register(raw), kind: 'flate' };
}
function drawPicture(np, pic, W, H) {
  if (pic.img) { np.drawImage(pic.img, { x: 0, y: 0, width: W, height: H }); return; }
  const { pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject } = PDFLib;
  const name = np.node.newXObject('RdImg', pic.ref);
  np.pushOperators(pushGraphicsState(), concatTransformationMatrix(W, 0, 0, H, 0, 0), drawObject(name), popGraphicsState());
}

let redacting = false;
/* LIFE-01: what is applied is exactly what was confirmed. The boxes, the document and its
   revision are taken when the question is asked; if any of them changed meanwhile (another tab,
   an undo, a box added or moved) nothing is redacted. The work runs as a document transaction
   (docTx): it waits for saves and tab switches, and nothing can be edited until it ends. */
const redactSig = bs => bs.map(a => a.id + ':' + a.p + ':' + a.r.join(',') + ':' + (a.rc || '')).sort().join('|');
async function applyRedactions() {
  const boxes = V.ann.filter(a => a.type === 'redact');
  if (!boxes.length || redacting || !V.doc) return;
  const doc0 = V.doc, src0 = V.src, rev0 = V.rev, sig0 = redactSig(boxes);
  const pgs = [...new Set(boxes.map(a => a.p))].sort((a, b) => a - b);
  redacting = true;
  let ok;
  try {
    ok = await askChoice('Apply redactions?', 'The text, pictures and drawings under ' + boxes.length + ' box(es) on ' + pgs.length + ' page(s) are removed for good. Those pages become pictures, so their other text can no longer be selected or searched until you run Text from scan. Your file on disk changes only when you save.',
      [{ label: 'Cancel', v: 'cancel' }, { label: 'Apply redactions', v: 'ok', pri: true }], (LANG === 'ar' && AR[REDACT_ALSO]) || REDACT_ALSO);
  } finally { redacting = false; }
  if (ok !== 'ok' || redacting) return;
  const same = () => V.doc === doc0 && V.src === src0 && V.rev === rev0 && redactSig(V.ann.filter(a => a.type === 'redact')) === sig0;
  if (!same()) { toast(V.doc !== doc0 || V.src !== src0 ? 'Another document is open now. Nothing was redacted.' : 'The redaction areas changed. Nothing was redacted: check them and apply again.', 6000); return; }
  redacting = true;
  try {
    const done = await docTx(src => src === src0 && same() ? redactNow(boxes, pgs, doc0) : false);
    if (done === false && V.src === src0) toast('The redaction areas changed. Nothing was redacted: check them and apply again.', 6000);
  } finally { redacting = false; }
}
async function redactNow(boxes, pgs, doc0) {
  toast('Redacting…', 0);
  const ids = new Set(boxes.map(a => a.id)), ocrOld = V.ocr ? JSON.stringify(V.ocr) : null;
  const gone = () => { if (V.doc !== doc0) throw Error('another document was opened'); };
  try {
    const base = await workBytes(), pdf = await PDFDocument.load(base, { ignoreEncryption: true });
    if (pdf.isEncrypted) throw Error('remove the password first (Tools, Password)');
    gone();
    const refMap = new Map(), ocrCut = [], hitAnn = new Set();
    for (const n of pgs) {
      const { c, x, s, W, H } = await renderShown(n, REDACT_DPI);
      gone();
      // black or white (brief M-05): only the colour differs, the content goes either way
      boxes.filter(a => a.p === n).forEach(a => { x.fillStyle = a.rc === 'w' ? '#fff' : '#000'; x.fillRect(a.r[0] * s, (H - a.r[3]) * s, (a.r[2] - a.r[0]) * s, (a.r[3] - a.r[1]) * s); });
      const pic = await pagePicture(pdf, c, x);
      c.width = c.height = 0;
      const oldPg = pdf.getPage(n - 1), oldRef = oldPg.ref;
      oldWidgets(oldPg, hitAnn);
      pdf.removePage(n - 1);
      const np = pdf.insertPage(n - 1, [W, H]);
      refMap.set(oldRef, np.ref);
      drawPicture(np, pic, W, H);
      ocrCut.push(n);
    }
    replaceRefs(pdf, refMap);
    redactScrub(pdf, new Set(refMap.values()), hitAnn);
    dropUnreachable(pdf);
    const out = new Uint8Array(await pdf.save({ useObjectStreams: false }));
    gone();
    // OCR words under the boxes go too (only once the new pages are certain)
    for (const n of ocrCut) {
      const o = V.ocr && V.ocr.pages && V.ocr.pages[n];
      if (o && o.words) o.words = o.words.filter(w => !boxes.some(a => a.p === n && w.b[0] < a.r[2] && w.b[2] > a.r[0] && w.b[1] < a.r[3] && w.b[3] > a.r[1]));
    }
    // ...and from the copy kept between sessions, so they cannot come back on the next open
    if (ocrCut.length && V.ocr && typeof ocrSave === 'function') ocrSave();
    await reopenBytes(out, pgs[0]);
    /* the boxes and the page operation are recorded only once the redacted pages are shown */
    V.ann = V.ann.filter(a => !(a.type === 'redact' && ids.has(a.id)));
    V.pageOps = (V.pageOps || []).concat([{ k: 'raster', pages: pgs, bytes: true }]);
    pgs.forEach(paintAnn); paintAnnAll(); V.dirty = true; persist(); updateHistoryUi(); setTool('select');
    toast('Redacted · Save to keep it', 4000);
    return true;
  } catch (e) {
    if (ocrOld && V.doc === doc0 && V.ocr && JSON.stringify(V.ocr) !== ocrOld) V.ocr = JSON.parse(ocrOld);
    toast('Could not redact: ' + (e && e.message || e), 5000);
    return null;
  }
}

/* F-02: what else goes when pages are redacted. Information about a page is not only drawn on it:
   a document can repeat it in places the picture does not replace. The policy, in full:
   - form fields: every field with a widget on a redacted page is removed from the form, with all
     of its widgets (also those on other pages) and its value; XFA form data is removed;
   - annotations: everything that was on a redacted page goes with the old page (comments, links,
     widgets, attachments); file-attachment annotations are removed from every page;
   - bookmarks that open a redacted page are removed (their sub-bookmarks move up a level), and
     so are named destinations that point at a redacted page;
   - document-wide: attachments (EmbeddedFiles, associated files), document JavaScript and open
     actions that run scripts, XMP metadata (document and pages), the structure tree / tagging
     (ActualText, Alt; it described the old pages and cannot be trusted after rasterising) and
     the document properties' text (title, author, subject, keywords, creator, producer, custom
     entries; only the dates stay).
   Pages without boxes keep their text, links and annotations. Named in the confirm dialog. */
const REDACT_ALSO = 'Also removed from the whole file: form fields on these pages, bookmarks that open these pages, attachments, scripts, document properties (title, author…), XMP metadata and accessibility tags.';
(function () {
  if (typeof AR === 'object' && !(REDACT_ALSO in AR)) AR[REDACT_ALSO] = 'ويُحذف أيضًا من الملف كله: حقول النماذج في هذه الصفحات، والإشارات المرجعية التي تفتح هذه الصفحات، والمرفقات، والبرامج النصية، وخصائص المستند (العنوان، المؤلف…)، وبيانات XMP الوصفية، ووسوم إمكانية الوصول.';
})();

/* remembers the annotations (and so the form widgets) of a page about to be replaced */
function oldWidgets(pg, set) {
  const an = pg.node.lookup(PDFLib.PDFName.of('Annots'));
  if (!(an instanceof PDFLib.PDFArray)) return;
  for (let i = 0; i < an.size(); i++) { set.add(an.get(i)); const o = an.lookup(i); if (o) set.add(o); }
}

function redactScrub(pdf, redPages, hitAnn) {
  const { PDFName, PDFDict, PDFArray, PDFRef, PDFString, PDFHexString } = PDFLib;
  const N = PDFName.of, ctx = pdf.context, cat = pdf.catalog;
  const L = v => v instanceof PDFRef ? ctx.lookup(v) : v;
  const hit = (v, o) => hitAnn.has(v) || (o && hitAnn.has(o));
  const txt = k => k instanceof PDFName ? k.decodeText() : (k instanceof PDFString || k instanceof PDFHexString) ? k.decodeText() : null;
  const isPage = v => v instanceof PDFRef && redPages.has(v);

  /* ---- form fields ---- */
  const goneW = new Set(), allUnder = (v, acc) => {
    const o = L(v); if (!(o instanceof PDFDict)) return; acc.add(v); acc.add(o);
    const k = o.lookup(N('Kids')); if (k instanceof PDFArray) for (let i = 0; i < k.size(); i++) allUnder(k.get(i), acc);
  };
  // true when the node must go: it or one of its widgets was on a redacted page
  const prune = v => {
    const o = L(v); if (!(o instanceof PDFDict)) return false;
    if (hit(v, o) || (o.get(N('P')) && isPage(o.get(N('P'))) && o.lookup(N('Subtype')) === N('Widget'))) { allUnder(v, goneW); return true; }
    const k = o.lookup(N('Kids')); if (!(k instanceof PDFArray) || !k.size()) return false;
    const fieldKids = [];
    for (let i = 0; i < k.size(); i++) { const c = k.lookup(i); fieldKids.push(c instanceof PDFDict && c.get(N('T')) !== undefined); }
    if (fieldKids.some(x => x)) { // kids are fields: drop the hit ones, the node only if none is left
      for (let i = k.size() - 1; i >= 0; i--) if (prune(k.get(i))) k.remove(i);
      if (!k.size()) { allUnder(v, goneW); return true; }
      return false;
    }
    // kids are this field's widgets: one on a redacted page takes the whole field (and its value)
    for (let i = 0; i < k.size(); i++) { const c = k.get(i), co = L(c); if (hit(c, co) || (co instanceof PDFDict && isPage(co.get(N('P'))))) { allUnder(v, goneW); return true; } }
    return false;
  };
  const af = cat.lookup(N('AcroForm'));
  if (af instanceof PDFDict) {
    const f = af.lookup(N('Fields'));
    if (f instanceof PDFArray) for (let i = f.size() - 1; i >= 0; i--) if (prune(f.get(i))) f.remove(i);
    const co = af.lookup(N('CO'));
    if (co instanceof PDFArray) for (let i = co.size() - 1; i >= 0; i--) if (goneW.has(co.get(i))) co.remove(i);
    af.delete(N('XFA'));
    if (!(f instanceof PDFArray) || !f.size()) cat.delete(N('AcroForm'));
  }

  /* ---- annotations on the pages that stay ---- */
  for (const pg of pdf.getPages()) {
    const nd = pg.node;
    nd.delete(N('Metadata')); nd.delete(N('PieceInfo')); nd.delete(N('AF'));
    const an = nd.lookup(N('Annots'));
    if (!(an instanceof PDFArray)) continue;
    for (let i = an.size() - 1; i >= 0; i--) {
      const v = an.get(i), o = an.lookup(i);
      const par = o instanceof PDFDict ? o.get(N('Parent')) : null;
      if (goneW.has(v) || goneW.has(o) || (par && goneW.has(par)) || (o instanceof PDFDict && o.lookup(N('Subtype')) === N('FileAttachment'))) an.remove(i);
    }
    if (!an.size()) nd.delete(N('Annots'));
  }

  /* ---- named destinations ---- */
  const named = new Map();
  const destPage = (d, depth = 0) => {
    d = L(d); if (!d || depth > 8) return null;
    if (d instanceof PDFArray) return d.size() ? d.get(0) : null;
    if (d instanceof PDFDict) {
      return d.get(N('D')) ? destPage(d.get(N('D')), depth + 1) : null; // {D: [...]} or a GoTo action
    }
    const t = txt(d); return t != null && named.has(t) ? destPage(named.get(t), depth + 1) : null;
  };
  const names = cat.lookup(N('Names'));
  const walkTree = (node, fn, depth = 0) => {
    node = L(node); if (!(node instanceof PDFDict) || depth > 32) return;
    const nm = node.lookup(N('Names'));
    if (nm instanceof PDFArray) fn(nm);
    const k = node.lookup(N('Kids'));
    if (k instanceof PDFArray) for (let i = 0; i < k.size(); i++) walkTree(k.get(i), fn, depth + 1);
  };
  const dests = names instanceof PDFDict ? names.get(N('Dests')) : null, oldDests = cat.lookup(N('Dests'));
  if (dests) walkTree(dests, nm => { for (let i = 0; i + 1 < nm.size(); i += 2) { const t = txt(nm.lookup(i)); if (t != null) named.set(t, nm.get(i + 1)); } });
  if (oldDests instanceof PDFDict) oldDests.entries().forEach(([k, v]) => named.set(k.decodeText(), v));
  const deadName = new Set([...named.keys()].filter(t => isPage(destPage(named.get(t)))));
  if (dests) walkTree(dests, nm => { for (let i = nm.size() - 2; i >= 0; i -= 2) if (deadName.has(txt(nm.lookup(i)))) { nm.remove(i + 1); nm.remove(i); } });
  if (oldDests instanceof PDFDict) oldDests.entries().forEach(([k]) => { if (deadName.has(k.decodeText())) oldDests.delete(k); });

  /* ---- bookmarks ---- */
  const outl = cat.lookup(N('Outlines'));
  if (outl instanceof PDFDict) {
    const seen = new Set();
    const read = first => { const out = []; let v = first; while (v instanceof PDFRef && !seen.has(v)) { seen.add(v); const o = ctx.lookup(v); if (!(o instanceof PDFDict)) break; out.push({ v, o, kids: read(o.get(N('First'))) }); v = o.get(N('Next')); } return out; };
    const dead = it => {
      const d = it.o.get(N('Dest')), a = it.o.lookup(N('A'));
      if (d && isPage(destPage(d))) return true;
      if (d) { const t = txt(L(d)); if (t != null && deadName.has(t)) return true; }
      if (a instanceof PDFDict && a.lookup(N('S')) === N('GoTo')) { const p = a.get(N('D')), t = txt(L(p)); if (isPage(destPage(p)) || (t != null && deadName.has(t))) return true; }
      return false;
    };
    const keep = list => list.flatMap(it => { it.kids = keep(it.kids); it.o.delete(N('SE')); return dead(it) ? it.kids : [it]; });
    const link = (pv, po, list) => { // returns the number of visible descendants
      ['First', 'Last'].forEach(k => po.delete(N(k)));
      let vis = 0;
      list.forEach((it, i) => {
        it.o.set(N('Parent'), pv); it.o.delete(N('Prev')); it.o.delete(N('Next'));
        if (i) it.o.set(N('Prev'), list[i - 1].v);
        if (i < list.length - 1) it.o.set(N('Next'), list[i + 1].v);
        const c0 = it.o.lookup(N('Count')), open = !(c0 && c0.asNumber && c0.asNumber() < 0);
        const sub = link(it.v, it.o, it.kids);
        if (it.kids.length) it.o.set(N('Count'), ctx.obj(open ? sub : -it.kids.length)); else it.o.delete(N('Count'));
        vis += 1 + (open ? sub : 0);
      });
      if (list.length) { po.set(N('First'), list[0].v); po.set(N('Last'), list[list.length - 1].v); }
      return vis;
    };
    const top = keep(read(outl.get(N('First')))), ov = cat.get(N('Outlines'));
    if (!top.length) cat.delete(N('Outlines'));
    else { const n = link(ov, outl, top); outl.set(N('Count'), ctx.obj(n)); }
  }

  /* ---- attachments, scripts, tagging, metadata ---- */
  if (names instanceof PDFDict) {
    ['EmbeddedFiles', 'JavaScript'].forEach(k => names.delete(N(k)));
    if (!names.keys().length) cat.delete(N('Names'));
  }
  const oa = cat.lookup(N('OpenAction'));
  if (oa instanceof PDFDict && oa.lookup(N('S')) !== N('GoTo')) cat.delete(N('OpenAction'));
  ['AF', 'AA', 'Metadata', 'StructTreeRoot', 'MarkInfo', 'PieceInfo', 'SpiderInfo', 'Threads', 'Collection'].forEach(k => cat.delete(N(k)));
  const info = L(ctx.trailerInfo.Info);
  if (info instanceof PDFDict) info.keys().forEach(k => { if (!['CreationDate', 'ModDate', 'Trapped'].includes(k.decodeText())) info.delete(k); });
}

/* ---------- crop ---------- */
$('#bCrop').onclick = () => { if (!V.doc) return; setTool('crop'); toast('Drag a box around the part of the page to keep', 3500); };
function cropAsk(n, r) {
  const d = pages()[n - 1]; if (!d) return;
  V._crop = { n, r };
  V.ann.push({ id: -7, type: 'cropbox', p: n, r }); paintAnn(n); V.ann = V.ann.filter(a => a.id !== -7);
  showPop($('#bCrop'), '<div class="pmenu"><button data-crop="one">Crop page ' + n + '</button><button data-crop="all">Crop all ' + V.doc.numPages + ' pages the same</button><button data-crop="no">Cancel</button></div>');
}
$('#pop').addEventListener('click', e => {
  const b = e.target.closest('[data-crop]'); if (!b) return; hidePop();
  const c = V._crop; V._crop = null; setTool('select'); if (!c) return;
  if (b.dataset.crop === 'no') { paintAnn(c.n); return; }
  const pages = b.dataset.crop === 'all' ? 'all' : [c.n];
  pageEdit({ k: 'crop', pages, r: c.r.map(v => Math.round(v * 100) / 100) }, pages === 'all' ? 'Pages cropped' : 'Page ' + c.n + ' cropped');
});

/* ---------- passwords (Tools > Password) ---------- */
const pwMode = () => (document.querySelector('input[name="tpwm"]:checked') || {}).value || 'add';
let pwBusy = false, pwGen = 0;
const PW_LONG = 'The password is too long: a PDF password can have at most 127 bytes (127 Latin letters or digits, about 63 Arabic letters). Use a shorter one.';
const _renderTools = renderTools;
renderTools = function () {
  _renderTools();
  const on = tt === 'protect', add = pwMode() === 'add';
  $('#tpwbox').hidden = !on;
  if (!on) return;
  $('#tlvl').hidden = true;
  $('#tpw2').hidden = !add; $('#tpwlim').hidden = !add;
  $('#tpw1').placeholder = add ? 'New password' : 'Current password';
  const useOpen = !tfiles.length && V.doc;
  $('#tpwnote').textContent = !T ? 'Passwords are available in the Windows app.' : useOpen ? 'No file chosen: this uses the open PDF "' + V.src.name + '", with your markup.' : '';
  $('#tgo').textContent = add ? 'Add password' : 'Remove password';
  $('#tgo').disabled = !T || !(tfiles.length || V.doc) || pwBusy;
};
/* LIFE-01: a password is never kept for the next time: the fields are emptied when the panel
   closes and when Add / Remove is switched, so an old password is never reused by mistake */
const pwClear = () => { $('#tpw1').value = ''; $('#tpw2').value = ''; };
$('#tools').addEventListener('close', () => { pwGen++; pwClear(); });
/* (the close event comes a moment later: opening again empties the fields at once too) */
{ const _show = showTools; showTools = function () { if (!$('#tools').open) { pwClear(); if (pwBusy) pwGen++; } return _show.apply(this, arguments); }; }
$('#tpwbox').addEventListener('change', e => { if (e.target.name === 'tpwm') { pwClear(); $('#tmsg').textContent = ''; renderTools(); } });

const _go = $('#tgo').onclick;
$('#tgo').onclick = async e => {
  if (tt !== 'protect') return _go(e);
  if (pwBusy) return;
  const msg = $('#tmsg'), add = pwMode() === 'add', pw = $('#tpw1').value, gen = pwGen;
  if (!pw) { msg.textContent = 'Enter the password.'; return; }
  if (add && pw !== $('#tpw2').value) { msg.textContent = 'The two passwords are not the same.'; return; }
  /* F-03/F-12: a PDF password counts its first 127 bytes (UTF-8 after SASLprep); pdfium (this
     app's viewer, Chrome, Edge) does not cut it, so a longer one is refused here, before any work */
  if (add && new TextEncoder().encode(pw.normalize('NFKC')).length > 127) { msg.textContent = PW_LONG; return; }
  $('#tgo').disabled = true; msg.textContent = 'Working…'; lastSaved = null; pwBusy = true;
  try {
    let bytes, name;
    if (tfiles.length) { bytes = new Uint8Array(await tfiles[0].arrayBuffer()); name = tfiles[0].name; }
    else { bytes = add ? await bakedBytes() : await srcBytes(V.src); name = V.src.name; }
    const enc = encodeURIComponent;
    const out = add
      ? await inv('pdf_protect', bytes, { headers: { user: enc(pw), owner: '', printcopy: $('#tpwpc').checked ? '0' : '1' } })
      : await inv('pdf_unlock', bytes, { headers: { password: enc(pw) } });
    const r = await save(out, name.replace(/\.pdf$/i, '') + (add ? '-protected' : '-unlocked') + '.pdf');
    pwClear();
    /* the panel was closed (or reopened) meanwhile: the result is reported, never into a new session */
    if (gen !== pwGen) { toast((add ? 'Password added' : 'Password removed') + ' · ' + ((r && r.name) || name), 5000); return; }
    msg.innerHTML = add ? '<b>Done.</b> The copy asks for the password when it is opened. Keep the password safe: it cannot be recovered.' : '<b>Done.</b> The copy opens without a password.';
    if (lastSaved) { msg.insertAdjacentHTML('beforeend', '<div style="margin-top:10px"><button id="tOpen" class="pri">Open file</button></div>'); $('#tOpen').onclick = () => { $('#tools').close(); openSaved(lastSaved); }; }
  } catch (err) {
    const s = String(err && err.message || err);
    if (gen !== pwGen) { if (s !== 'Save cancelled') toast('Could not finish: ' + s, 6000); return; }
    msg.textContent = s === 'Save cancelled' ? '' : 'Could not finish: ' + s;
  } finally { pwBusy = false; if ($('#tools').open) renderTools(); else $('#tgo').disabled = false; }
};
