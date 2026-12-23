/* More Tools for Windows and the desktop web app (phones keep the short list):
 *  - Header & footer: any text (Arabic too) at the top or bottom of pages, with {page}, {pages},
 *    {date} and {file}, plus Bates numbers (PREFIX000001) for legal and company records.
 *  - Remove hidden data: document properties, XMP metadata, scripts and automatic actions,
 *    attached files, comment author names and earlier saved versions, before a PDF is shared.
 *  - Many files at once: Compress, Watermark, Header & footer and Remove hidden data take
 *    several PDFs and save the results in one ZIP.
 *  - Ctrl+K finds any tool or command by name (English or Arabic); Tools remember the options
 *    you chose last time.
 * Loaded last among the Tools scripts; wraps renderTools and the Tools button like secure.js.
 */
'use strict';
(function () {
  const add = {
    'Header & footer': 'الترويسة والتذييل', 'Remove hidden data': 'إزالة البيانات المخفية',
    'Add text at the top or bottom of pages, and Bates numbers.': 'أضف نصاً أعلى الصفحات أو أسفلها، وترقيم Bates.',
    'Clean a PDF before you share it: properties, scripts, attachments and earlier versions.': 'نظّف ملف PDF قبل مشاركته: الخصائص والشيفرات والمرفقات والنسخ السابقة.',
    'Header text (optional)': 'نص الترويسة (اختياري)', 'Footer text (optional)': 'نص التذييل (اختياري)',
    'Left': 'يسار', 'Centre': 'وسط', 'Right': 'يمين', 'Text size': 'حجم النص',
    'Bates numbers': 'ترقيم Bates', 'Prefix, e.g. ACME-': 'البادئة، مثل ACME-', 'Start at': 'ابدأ من', 'Digits': 'عدد الخانات',
    'Bates: bottom right': 'Bates: أسفل اليمين', 'Bates: bottom left': 'Bates: أسفل اليسار', 'Bates: top right': 'Bates: أعلى اليمين',
    'You can use {page}, {pages}, {date} and {file} in the text.': 'يمكنك استخدام {page} و{pages} و{date} و{file} في النص.',
    'Document properties and XMP metadata (author, title, software, dates)': 'خصائص المستند وبيانات XMP (المؤلف والعنوان والبرنامج والتواريخ)',
    'Scripts and automatic actions (JavaScript, launch, submit)': 'الشيفرات والإجراءات التلقائية (JavaScript والتشغيل والإرسال)',
    'Attached files': 'الملفات المرفقة', 'Names of comment authors': 'أسماء كاتبي التعليقات',
    'Earlier saved versions and unused data are always removed.': 'تُزال دائماً النسخ المحفوظة سابقاً والبيانات غير المستخدمة.',
    'Add to PDF': 'إضافة إلى PDF', 'Clean PDF': 'تنظيف PDF', 'Type a header, a footer or tick Bates numbers': 'اكتب ترويسة أو تذييلاً أو فعّل ترقيم Bates',
    'Choose at least one thing to remove': 'اختر شيئاً واحداً على الأقل لإزالته',
    'This PDF has a password. Remove it first (Tools, Password).': 'هذا الملف محمي بكلمة مرور. أزلها أولاً (الأدوات، كلمة المرور).',
    'Nothing hidden was found. The copy has no earlier versions or unused data.': 'لم يُعثر على بيانات مخفية. والنسخة خالية من النسخ السابقة والبيانات غير المستخدمة.',
    'Removed:': 'أُزيل:', 'document properties': 'خصائص المستند', 'XMP metadata': 'بيانات XMP', 'scripts and actions': 'شيفرات وإجراءات',
    'attached files': 'ملفات مرفقة', 'author names': 'أسماء مؤلفين', 'earlier versions and unused data': 'نسخ سابقة وبيانات غير مستخدمة',
    'Add more PDF files (results are saved in one ZIP)': 'أضف ملفات PDF أخرى (تُحفظ النتائج في ملف ZIP واحد)',
    'Save all in one ZIP': 'حفظ الكل في ملف ZIP واحد', 'Find a tool or command': 'ابحث عن أداة أو أمر', 'No match': 'لا نتائج',
    'Open a PDF': 'فتح ملف PDF', 'Save': 'حفظ', 'Save as…': 'حفظ باسم…', 'Print': 'طباعة', 'Find in document': 'بحث في المستند',
    'Compare drawings': 'مقارنة الرسومات', 'Scan to PDF': 'مسح ضوئي إلى PDF', 'License and updates': 'الترخيص والتحديثات',
    'Keyboard shortcuts': 'اختصارات لوحة المفاتيح', 'Change language': 'تغيير اللغة', 'Pages panel': 'لوحة الصفحات',
    'Find tools (Ctrl+K)': 'البحث عن الأدوات (Ctrl+K)', 'Already small': 'صغير أصلاً', 'skipped': 'تُرك',
    'All pages': 'كل الصفحات',
    // LIFE-01: one Tools run at a time, bound to the document it started on
    'Wait until the current task finishes.': 'انتظر حتى تنتهي المهمة الحالية.',
    'The open document changed while the tool was running, so nothing was made from it. Run the tool again.': 'تغيّر المستند المفتوح أثناء عمل الأداة، فلم يُنشأ منه شيء. شغّل الأداة مرة أخرى.',
    // what's new in 0.10.0
    'Merge: see every page, choose which pages of each file to use and where they go, then drag, turn or leave out pages.': 'الدمج: شاهد كل الصفحات، واختر الصفحات المطلوبة من كل ملف وموضعها، ثم اسحبها أو دوّرها أو استبعدها.',
    'Split, Rotate, Delete and more: click the pages you want instead of typing numbers.': 'التقسيم والتدوير والحذف وغيرها: انقر الصفحات المطلوبة بدلاً من كتابة أرقامها.',
    'New tools: Header and footer with Bates numbers (Arabic text too), and Remove hidden data before you share a PDF.': 'أدوات جديدة: الترويسة والتذييل مع ترقيم Bates (والنص العربي أيضاً)، وإزالة البيانات المخفية قبل مشاركة الملف.',
    'Compress, Watermark, Header and footer and Remove hidden data now take many files at once and save one ZIP.': 'الضغط والعلامة المائية والترويسة وإزالة البيانات المخفية تعمل الآن على ملفات كثيرة دفعة واحدة وتحفظها في ملف ZIP واحد.',
    'Ctrl+K finds any tool. Tools remember your last options.': 'Ctrl+K يجد أي أداة، والأدوات تتذكّر آخر خياراتك.',
    'Copying text and text from scans now keep the right order.': 'نسخ النص والنص المستخرج من المسح الضوئي يحافظان الآن على الترتيب الصحيح.',
    'For companies: settings IT can enforce, and a per-machine installer.': 'للشركات: إعدادات تفرضها إدارة تقنية المعلومات، ومُثبّت لكل الأجهزة.',
  };
  for (const k in add) if (!(k in AR)) AR[k] = add[k];
  ARP.push(
    [/^File (\d+) of (\d+)…$/, 'الملف $1 من $2…'],
    [/^(\d+) files? done, saved in one ZIP\.$/, 'أُنجزت $1 ملفات وحُفظت في ملف ZIP واحد.'],
    [/^(\d+) pages? numbered, last number (.+)\.$/, 'رُقّمت $1 صفحات، وآخر رقم $2.'],
  );

  /* ---------- Tools: two new tabs ---------- */
  const HF = !PHONE;
  if (HF) {
    TI.hf = '<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M8 7h8M8 17h5"/>';
    TI.clean = '<path d="M4 20h16"/><path d="m6 16 8.5-8.5a2.1 2.1 0 0 1 3 3L9 19H6z"/><path d="M13 6l5 5"/>';
    TD.hf = ['Header & footer', 'Add text at the top or bottom of pages, and Bates numbers.'];
    TD.clean = ['Remove hidden data', 'Clean a PDF before you share it: properties, scripts, attachments and earlier versions.'];
    const mk = document.querySelector('#tools .tt [data-t="mark"]');
    mk.insertAdjacentHTML('afterend', '<button data-t="hf">' + icon(TI.hf) + '<span>Header &amp; footer</span></button><button data-t="clean">' + icon(TI.clean) + '<span>Remove hidden data</span></button>');
    const pos = (id, sel) => '<select id="' + id + '" aria-label="Place"><option value="l">Left</option><option value="c"' + (sel === 'c' ? ' selected' : '') + '>Centre</option><option value="r"' + (sel === 'r' ? ' selected' : '') + '>Right</option></select>';
    $('#tlvl').insertAdjacentHTML('beforebegin',
      '<div id="thfbox" hidden>' +
      '<div class="row"><input id="hfTop" type="text" maxlength="120" placeholder="Header text (optional)">' + pos('hfTopPos', 'c') + '</div>' +
      '<div class="row"><input id="hfBot" type="text" maxlength="120" placeholder="Footer text (optional)">' + pos('hfBotPos', 'c') + '</div>' +
      '<div class="row"><label><input type="checkbox" id="hfBates"> <span>Bates numbers</span></label><input id="hfPre" type="text" maxlength="24" placeholder="Prefix, e.g. ACME-"><label class="ml" for="hfStart">Start at</label><input id="hfStart" type="number" min="0" value="1" aria-label="Start at"><label class="ml" for="hfDig">Digits</label><input id="hfDig" type="number" min="1" max="12" value="6" aria-label="Digits" title="Digits">' +
      '</div><div class="row"><select id="hfBpos"><option value="br">Bates: bottom right</option><option value="bl">Bates: bottom left</option><option value="tr">Bates: top right</option></select><select id="hfSize" aria-label="Text size"><option value="8">8 pt</option><option value="10" selected>10 pt</option><option value="12">12 pt</option><option value="14">14 pt</option></select></div><p class="note">You can use {page}, {pages}, {date} and {file} in the text.</p>' +
      '</div>' +
      '<div id="tclbox" hidden>' +
      '<label><input type="checkbox" id="clMeta" checked> <span>Document properties and XMP metadata (author, title, software, dates)</span></label>' +
      '<label><input type="checkbox" id="clJs" checked> <span>Scripts and automatic actions (JavaScript, launch, submit)</span></label>' +
      '<label><input type="checkbox" id="clAtt" checked> <span>Attached files</span></label>' +
      '<label><input type="checkbox" id="clAuth" checked> <span>Names of comment authors</span></label>' +
      '<p class="note">Earlier saved versions and unused data are always removed.</p></div>');
  }
  if (LANG === 'ar') trTree(document.body);

  /* ---------- several files at once ---------- */
  const BATCH = ['compress', 'mark', 'hf', 'clean'];
  const batchOn = () => !PHONE && BATCH.includes(tt);
  ONEFILE.push('hf', 'clean');
  const _addTools = addTools;
  addTools = function (fl) {
    if (tWait()) return;
    if (!batchOn()) return _addTools(fl);
    const n = [...fl].filter(f => isPdf(f.name));
    tfiles = tfiles.concat(n); renderTools(); $('#tmsg').textContent = '';
  };
  $('#tdrop').onclick = async () => {
    if (!batchOn() || !T || !tfiles.length || tJob) return pickForTools();
    try { const ps = await inv('pick_pdfs'); if (ps && ps.length && !tJob) addTools(ps.map(p => ({ name: base(p), _path: p }))); }
    catch (e) { $('#tmsg').textContent = 'Error: ' + errMsg(e); }
  };

  /* ---------- renderTools ---------- */
  const _render = renderTools;
  renderTools = function () {
    _render();
    const many = batchOn() && tfiles.length > 1;
    if (HF) {
      $('#thfbox').hidden = tt !== 'hf'; $('#tclbox').hidden = tt !== 'clean';
      if (tt === 'hf') { $('#trange').hidden = false; $('#trange').placeholder = 'Pages to mark (empty = all pages), e.g. 1-3, 5'; $('#tgo').textContent = 'Add to PDF'; }
      if (tt === 'clean') { $('#trange').hidden = true; $('#tgo').textContent = 'Clean PDF'; }
      if (tt === 'hf' || tt === 'clean') { $('#tlvl').hidden = true; $('#tgo').disabled = !tfiles.length; }
    }
    if (batchOn() && tfiles.length) $('#tdrop').textContent = 'Add more PDF files (results are saved in one ZIP)';
    if (many) { $('#trange').hidden = true; $('#trange').value = ''; $('#tgo').textContent = 'Save all in one ZIP'; }
    if (tJob) $('#tgo').disabled = true; // a run is in progress: never a second one
  };

  /* ---------- header & footer ---------- */
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const fill = (s, v) => s.replace(/\{(page|pages|date|file)\}/g, (_, k) => v[k]);
  // WinAnsi text is written as real text; other text (Arabic) is drawn as a sharp picture
  const winAnsi = (font, s) => { try { font.encodeText(s); return /^[\x20-\x7e -ÿ]*$/.test(s); } catch (e) { return false; } };
  async function textPng(pdf, s, size) {
    const k = 4, c = document.createElement('canvas'), x = c.getContext('2d'), f = (size * k) + 'px "Segoe UI", Tahoma, Arial, sans-serif';
    x.font = f; const w = Math.ceil(x.measureText(s).width) + 4 * k, h = Math.ceil(size * 1.5 * k);
    c.width = w; c.height = h; x.font = f; x.fillStyle = '#333'; x.textBaseline = 'middle'; x.direction = /[֐-ࣿ]/.test(s) ? 'rtl' : 'ltr';
    x.textAlign = x.direction === 'rtl' ? 'right' : 'left'; x.fillText(s, x.direction === 'rtl' ? w - 2 * k : 2 * k, h / 2);
    const b = await new Promise(r => c.toBlob(r, 'image/png')), img = await pdf.embedPng(new Uint8Array(await b.arrayBuffer()));
    return { img, w: w / k, h: h / k };
  }
  /* like putText: a picture placed by its anchor in page-as-shown coordinates, on turned pages too */
  function putImg(pg, t, ax, ay, align) {
    const g = pageGeom(pg), sx = ax - (align === 'c' ? t.w / 2 : align === 'r' ? t.w : 0), sy = ay - t.h * 0.3;
    let X, Y; if (g.r === 0) { X = sx; Y = sy; } else if (g.r === 90) { X = g.w - sy; Y = sx; } else if (g.r === 180) { X = g.w - sx; Y = g.h - sy; } else { X = sy; Y = g.h - sx; }
    pg.drawImage(t.img, { x: g.cb.x + X, y: g.cb.y + Y, width: t.w, height: t.h, rotate: degrees(g.r) });
  }
  async function writeText(pdf, pg, font, s, size, ax, ay, align) {
    if (!s) return;
    if (winAnsi(font, s)) putText(pg, font, s, size, ax, ay, 0, align, rgb(.2, .2, .2), 1);
    else putImg(pg, await textPng(pdf, s, size), ax, ay, align);
  }
  window.rasmWriteLine = writeText;
  async function runHf(f) {
    const top = $('#hfTop').value.trim(), bot = $('#hfBot').value.trim(), bates = $('#hfBates').checked;
    if (!top && !bot && !bates) throw Error('Type a header, a footer or tick Bates numbers');
    const d = await PDFDocument.load(await tbytes(f), { ignoreEncryption: true }), total = d.getPageCount();
    if (d.isEncrypted) throw Error('This PDF has a password. Remove it first (Tools, Password).');
    const idx = $('#trange').value.trim() ? parseRanges($('#trange').value, total) : d.getPageIndices();
    const font = await d.embedFont(StandardFonts.Helvetica), size = +$('#hfSize').value, m = 36;
    const pre = $('#hfPre').value, dig = Math.max(1, Math.min(12, parseInt($('#hfDig').value, 10) || 6));
    let num = Math.max(0, parseInt($('#hfStart').value, 10) || 0), last = '';
    const X = (g, a) => a === 'l' ? m : a === 'r' ? g.dw - m : g.dw / 2;
    for (const i of idx) {
      const pg = d.getPage(i), g = pageGeom(pg), v = { page: i + 1, pages: total, date: today(), file: f.name.replace(/\.pdf$/i, '') };
      const ta = $('#hfTopPos').value, ba = $('#hfBotPos').value;
      await writeText(d, pg, font, fill(top, v), size, X(g, ta), g.dh - 24, ta);
      await writeText(d, pg, font, fill(bot, v), size, X(g, ba), 20, ba);
      if (bates) {
        last = pre + String(num++).padStart(dig, '0');
        const bp = $('#hfBpos').value, by = bp === 'tr' ? g.dh - 24 - (top && ta === 'r' ? size * 1.6 : 0) : 20 + (bot && ((bp === 'br' && ba === 'r') || (bp === 'bl' && ba === 'l')) ? size * 1.6 : 0);
        await writeText(d, pg, font, last, size, bp === 'bl' ? m : g.dw - m, by, bp === 'bl' ? 'l' : 'r');
      }
    }
    await save(await d.save({ useObjectStreams: true }), f.name.replace(/\.pdf$/i, '') + (bates ? '-bates' : '-header') + '.pdf');
    return '<b>Done.</b> ' + (bates ? idx.length + (idx.length === 1 ? ' page' : ' pages') + ' numbered, last number ' + esc(last) + '.' : idx.length + (idx.length === 1 ? ' page' : ' pages') + ' updated.');
  }

  /* ---------- remove hidden data ---------- */
  const BAD_ACTIONS = ['JavaScript', 'Launch', 'SubmitForm', 'ImportData', 'ResetForm', 'RichMediaExecute', 'Rendition', 'GoToE'];
  async function cleanPdf(bytes, o) {
    const { PDFDict, PDFArray, PDFName: N, PDFRef, PDFStream } = PDFLib;
    let d;
    try { d = await PDFDocument.load(bytes, { updateMetadata: false }); }
    catch (e) { if (/encrypt/i.test(e && e.message)) throw Error('This PDF has a password. Remove it first (Tools, Password).'); throw e; }
    const ctx = d.context, cat = d.catalog, found = [], n = { meta: 0, xmp: 0, js: 0, att: 0, auth: 0 };
    const look = v => v instanceof PDFRef ? ctx.lookup(v) : v;
    const dictOf = o => o instanceof PDFStream ? o.dict : o instanceof PDFDict ? o : null;
    if (o.meta) {
      if (ctx.trailerInfo.Info) { const info = look(ctx.trailerInfo.Info); if (info instanceof PDFDict && info.keys().length) n.meta++; ctx.trailerInfo.Info = undefined; }
    }
    const names = look(cat.get(N.of('Names')));
    if (o.js) {
      ['OpenAction', 'AA'].forEach(k => { if (cat.has(N.of(k))) { cat.delete(N.of(k)); n.js++; } });
      if (names instanceof PDFDict && names.has(N.of('JavaScript'))) { names.delete(N.of('JavaScript')); n.js++; }
    }
    if (o.att) {
      if (names instanceof PDFDict && names.has(N.of('EmbeddedFiles'))) { names.delete(N.of('EmbeddedFiles')); n.att++; }
      if (cat.has(N.of('AF'))) cat.delete(N.of('AF'));
      if (cat.has(N.of('Collection'))) cat.delete(N.of('Collection'));
    }
    const isBad = v => { const a = dictOf(look(v)); const s = a && a.get(N.of('S')); return !!s && BAD_ACTIONS.includes(String(s).replace(/^\//, '')); };
    for (const [, obj] of ctx.enumerateIndirectObjects()) {
      const dc = dictOf(obj); if (!dc) continue;
      if (o.meta && dc.has(N.of('Metadata'))) { dc.delete(N.of('Metadata')); n.xmp++; }
      if (o.meta && dc.has(N.of('PieceInfo'))) dc.delete(N.of('PieceInfo'));
      if (o.js) {
        if (dc.has(N.of('AA'))) { dc.delete(N.of('AA')); n.js++; }
        for (const k of ['A', 'Next']) if (dc.has(N.of(k)) && isBad(dc.get(N.of(k)))) { dc.delete(N.of(k)); n.js++; }
      }
      const sub = dc.get(N.of('Subtype')), st = sub ? String(sub).replace(/^\//, '') : '';
      if (o.auth && st && st !== 'Widget' && dc.has(N.of('T')) && dc.has(N.of('Rect'))) { dc.delete(N.of('T')); n.auth++; }
    }
    if (o.att) d.getPages().forEach(pg => {
      const a = look(pg.node.get(N.of('Annots'))); if (!(a instanceof PDFArray)) return;
      for (let i = a.size() - 1; i >= 0; i--) { const an = dictOf(look(a.get(i))); if (an && String(an.get(N.of('Subtype'))) === '/FileAttachment') { a.remove(i); n.att++; } }
    });
    if (names instanceof PDFDict && !names.keys().length) cat.delete(N.of('Names'));
    const before = [...ctx.enumerateIndirectObjects()].length;
    dropUnreachable(d);
    const unused = before - [...ctx.enumerateIndirectObjects()].length;
    if (n.meta) found.push('document properties'); if (n.xmp) found.push('XMP metadata'); if (n.js) found.push('scripts and actions');
    if (n.att) found.push('attached files'); if (n.auth) found.push('author names');
    const out = await d.save({ useObjectStreams: true });
    const hadHistory = (() => { let c = 0; for (let i = 0; i + 4 < bytes.length; i++) if (bytes[i] === 37 && bytes[i + 1] === 37 && bytes[i + 2] === 69 && bytes[i + 3] === 79 && bytes[i + 4] === 70 && ++c > 1) return true; return false; })();
    if (unused > 0 || hadHistory) found.push('earlier versions and unused data');
    return { out, found };
  }
  async function runClean(f) {
    const o = { meta: $('#clMeta').checked, js: $('#clJs').checked, att: $('#clAtt').checked, auth: $('#clAuth').checked };
    if (!Object.values(o).some(Boolean)) throw Error('Choose at least one thing to remove');
    const bytes = f.cur ? await bakedOrWork() : await tbytes(f);
    const r = await cleanPdf(bytes, o);
    await save(r.out, f.name.replace(/\.pdf$/i, '') + '-clean.pdf');
    return r.found.length ? '<b>Done.</b> <span>Removed:</span> ' + r.found.map(s => '<span>' + s + '</span>').join(', ') : 'Nothing hidden was found. The copy has no earlier versions or unused data.';
  }
  // the open document with its markup when there is any, so cleaning does not lose it
  const bakedOrWork = async () => { tCheck(); return (V.ann && V.ann.length && typeof bakedBytes === 'function') ? await bakedBytes() : await tbytes({ cur: true }); };
  window.rasmClean = cleanPdf; // for tests

  /* ---------- the Tools button ---------- */
  const _go = $('#tgo').onclick;
  async function one(e) {
    if (tt !== 'hf' && tt !== 'clean') return _go(e);
    const msg = $('#tmsg');
    if (licLocked) return;
    $('#tgo').disabled = true; msg.textContent = 'Working…'; lastSaved = null;
    try {
      const h = await (tt === 'hf' ? runHf : runClean)(tfiles[0]);
      msg.innerHTML = h; useOne();
      if (lastSaved && !batching) { msg.insertAdjacentHTML('beforeend', '<div style="margin-top:10px"><button id="tOpen" class="pri">Open file</button></div>'); $('#tOpen').onclick = () => { $('#tools').close(); openSaved(lastSaved); }; }
    } catch (err) { const s = errMsg(err); msg.textContent = s === 'Save cancelled' ? '' : 'Error: ' + s; }
  }
  let batching = false;
  async function batch(e) {
    if (!(batchOn() && tfiles.length > 1)) return one(e);
    const msg = $('#tmsg'), files = tfiles.slice(), outs = [], skipped = [], realSave = save;
    batching = true; $('#trange').value = '';
    save = async (bytes, name, ft) => { if (ft && ft.ext !== 'pdf') return realSave(bytes, name, ft); outs.push({ name, data: new Uint8Array(bytes) }); return { path: null, name, bytes: null }; };
    try {
      for (let i = 0; i < files.length; i++) {
        tfiles = [files[i]]; const had = outs.length;
        await one(e);
        if (outs.length === had) skipped.push(files[i].name + ': ' + ($('#tmsg').textContent.replace(/^Error: /, '') || 'skipped'));
        msg.textContent = 'File ' + (i + 1) + ' of ' + files.length + '…';
      }
    } finally { save = realSave; tfiles = files; batching = false; }
    try {
      if (!outs.length) throw Error(skipped.join(' · ') || 'Nothing to save');
      const seen = new Map();
      outs.forEach(o => { const k = o.name.toLowerCase(), c = seen.get(k) || 0; seen.set(k, c + 1); if (c) o.name = o.name.replace(/\.pdf$/i, '') + '-' + (c + 1) + '.pdf'; });
      $('#tgo').disabled = true;
      await save(makeZip(outs), tt + '-files.zip', { ext: 'zip', label: 'ZIP archive', mime: 'application/zip' });
      msg.innerHTML = '<b>Done.</b> ' + outs.length + (outs.length === 1 ? ' file' : ' files') + ' done, saved in one ZIP.' + (skipped.length ? '<br><small>' + skipped.map(esc).join('<br>') + '</small>' : '');
    } catch (err) { const s = errMsg(err); msg.textContent = s === 'Save cancelled' ? '' : 'Error: ' + s; }
  }
  /* LIFE-01: every Tools run starts here (the wrappers above and in organize.js, secure.js and
     app.js run inside): one at a time, as a job bound to the document on screen (tJob). The button
     stays disabled until the job ends, whatever an inner step does, and is drawn again after
     success, failure or a cancelled save alike. */
  $('#tgo').onclick = async e => {
    if (tJob) return;
    const job = tJobStart();
    try { await batch(e); } finally { tJobEnd(job); }
  };

  /* ---------- Tools remember their options ---------- */
  const KEEP = ['tlvl', 'tfmt', 'tang', 'timg', 'mkFmt', 'mkPos', 'mkSty', 'tlang', 'hfTopPos', 'hfBotPos', 'hfBpos', 'hfSize', 'hfDig', 'hfPre', 'mkNum', 'clMeta', 'clJs', 'clAtt', 'clAuth'];
  try {
    const s = JSON.parse(localStorage.getItem('rasm.tools') || '{}');
    KEEP.forEach(id => { const el = document.getElementById(id); if (!el || !(id in s)) return; if (el.type === 'checkbox') el.checked = !!s[id]; else if (el.tagName !== 'SELECT' || [...el.options].some(o => o.value === s[id])) el.value = s[id]; });
  } catch (e) { }
  $('#tools').addEventListener('change', e => {
    if (!KEEP.includes(e.target.id)) return;
    try { const s = JSON.parse(localStorage.getItem('rasm.tools') || '{}'); s[e.target.id] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; localStorage.setItem('rasm.tools', JSON.stringify(s)); } catch (err) { }
  });

  /* ---------- Ctrl+K: find a tool or command ---------- */
  if (PHONE) return;
  const dlg = document.createElement('dialog'); dlg.id = 'cmdk';
  dlg.innerHTML = '<input id="cmdkIn" type="search" placeholder="Find a tool or command" aria-label="Find a tool or command" autocomplete="off"><ul id="cmdkList" role="listbox"></ul>';
  document.body.appendChild(dlg);
  const click = id => () => { const b = document.getElementById(id); if (b && !b.disabled) b.click(); };
  const needDoc = f => () => { if (V.doc) f(); else toast('Open a PDF first', 2500); };
  const CMDS = () => [
    ['Open a PDF', click('bOpen'), 'Ctrl+O'],
    ...(window.RasmDesk?.commands() || []),
    ...['merge', 'split', 'compress', 'rotate', 'delete', 'images', 'toimg', 'mark', 'hf', 'clean', 'ocr', 'protect'].filter(t => TD[t]).map(t => [TD[t][0], () => showTools(t), '']),
    ['Scan to PDF', () => window.scanOpen && scanOpen(), ''],
    ['Compare drawings', click('openCompare'), ''],
    ['Save', needDoc(click('bSave')), 'Ctrl+S'], ['Save as…', needDoc(click('bSaveAs')), 'Ctrl+Shift+S'],
    ['Print', needDoc(click('bPrint')), 'Ctrl+P'], ['Find in document', needDoc(click('bFind')), 'Ctrl+F'],
    ['Pages panel', needDoc(click('bSide')), 'Ctrl+B'],
    ['Rulers', needDoc(click('bRulers')), ''],
    ['License and updates', () => { licUI(); $('#dLic').showModal(); }, ''],
    ['Keyboard shortcuts', () => $('#dHelp').showModal(), '?'],
    ['Change language', () => { applyLang(LANG === 'ar' ? 'en' : 'ar'); }, ''],
  ];
  let list = [], at = 0;
  const norm = s => String(s).toLowerCase().replace(/[ً-ٟ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
  function show() {
    const q = norm($('#cmdkIn').value.trim());
    list = CMDS().filter(c => !q || norm(c[0]).includes(q) || norm(AR[c[0]] || '').includes(q));
    at = Math.min(at, Math.max(0, list.length - 1));
    $('#cmdkList').innerHTML = list.length ? list.map((c, i) => '<li role="option" data-i="' + i + '"' + (i === at ? ' class="on" aria-selected="true"' : '') + '><span>' + esc(c[0]) + '</span>' + (c[2] ? '<kbd>' + c[2] + '</kbd>' : '') + '</li>').join('') : '<li class="none">No match</li>';
  }
  function run(i) { const c = list[i]; if (!c) return; dlg.close(); document.querySelectorAll('dialog[open]').forEach(d => { if (d.id === 'tools') d.close(); }); setTimeout(c[1], 0); }
  window.openCmdk = () => { if (dlg.open) return; $('#cmdkIn').value = ''; at = 0; show(); dlg.showModal(); $('#cmdkIn').focus(); };
  $('#cmdkIn').addEventListener('input', () => { at = 0; show(); });
  $('#cmdkIn').addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); at = Math.min(list.length - 1, at + 1); show(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); at = Math.max(0, at - 1); show(); }
    else if (e.key === 'Enter') { e.preventDefault(); run(at); }
  });
  $('#cmdkList').addEventListener('click', e => { const li = e.target.closest('[data-i]'); if (li) run(+li.dataset.i); });
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  window.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.code === 'KeyK' || e.key.toLowerCase() === 'k') && !document.querySelector('dialog.rd[open]')) { e.preventDefault(); e.stopPropagation(); openCmdk(); }
  }, true);
  $('#bTools').title = 'Compress, merge, split and more';
  const tn = document.querySelector('#tools .tn');
  if (tn) { const b = document.createElement('button'); b.id = 'tFind'; b.className = 'ghost'; b.textContent = 'Find tools (Ctrl+K)'; b.onclick = openCmdk; tn.after(b); }
})();
