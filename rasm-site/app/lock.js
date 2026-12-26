/* Lock after signing (Rasm for Windows).
 *
 * "Lock" finishes a document: every mark (the signature, stamps, notes) is drawn into the page
 * itself, so nothing can be moved, copied out or deleted on its own, and the file is then sealed
 * with a digital signature that allows no changes (a certification signature, see sign.rs).
 * Any later change, in Rasm or any other program, shows the signature as broken; Acrobat and
 * other readers also refuse to edit a document certified this way.
 *
 * When a signed PDF is opened, Rasm checks its signatures and shows who signed it and whether
 * it is still exactly as signed. A signed document is opened locked: tools that change it are
 * off. "Edit a copy" lifts the lock for a copy saved under a new name; the signed file itself
 * is never written over.
 *
 * The signer is a personal certificate Rasm makes on this computer, or a certificate file
 * (.pfx/.p12) from a certificate authority or a company. The key is kept encrypted to the
 * Windows account. Phones open signed files as before (lean app); locking is Windows only.
 */
'use strict';
(function () {
  const APP = !!(T && !PHONE);
  const ar = () => LANG === 'ar';
  const add = {
    'A drawing, typed name or image adds a visual mark only.': 'الرسم أو الكتابة أو الصورة تضيف توقيعاً مرئياً فقط.',
    'Digital signature': 'توقيع رقمي',
    'Sign a copy with a digital certificate': 'توقيع نسخة بشهادة رقمية',
    'Sign PDF with a certificate': 'توقيع PDF بشهادة رقمية',
    'Save a signed copy that reveals later changes. Your marks and form entries become part of the pages. The original stays separate.': 'احفظ نسخة موقّعة تكشف أي تعديل لاحق. تُدمج التعليقات وبيانات النموذج في صفحات النسخة، ويبقى الأصل منفصلاً.',
    'Review this certificate and save under a new name.': 'راجع بيانات الشهادة واحفظ النسخة باسم جديد.',
    'Set up your signing certificate': 'إعداد شهادة التوقيع',
    'Use a document signing certificate or create a self-signed one on this PC.': 'استخدم شهادة لتوقيع المستندات، أو أنشئ شهادة ذاتية على هذا الجهاز.',
    'Self-signed': 'شهادة ذاتية', 'Import certificate': 'استيراد شهادة',
    'Your name (as it should appear)': 'اسمك (كما تريد أن يظهر)', 'Email (optional)': 'البريد الإلكتروني (اختياري)',
    'Organisation (optional)': 'الجهة (اختياري)', 'Create certificate': 'إنشاء الشهادة',
    'Choose .pfx or .p12 file…': 'اختر ملف ‎.pfx أو ‎.p12…', 'Certificate password': 'كلمة مرور الشهادة', 'Use this certificate': 'استخدام هذه الشهادة',
    'A personal certificate is made and kept on this computer only. Readers such as Acrobat detect any change to the document, but show the signer\'s identity as not verified by an authority.': 'تُنشأ الشهادة الشخصية وتُحفظ على هذا الحاسوب وحده. تكشف البرامج مثل Acrobat أي تعديل على المستند، لكنها تعرض هوية الموقّع على أنها غير موثّقة من جهة معتمدة.',
    'Acrobat checks the certificate chain and validity. Importing a file alone does not establish trust.': 'يتحقق Acrobat من صلاحية الشهادة وسلسلة الثقة لدى المستلم. استيراد الملف وحده لا يضمن توثيق الهوية.',
    'Change certificate': 'تغيير الشهادة', 'Remove certificate': 'حذف الشهادة',
    'Reason (optional)': 'السبب (اختياري)', 'Approved and signed': 'تمت الموافقة والتوقيع',
    'Sign and save a copy…': 'توقيع وحفظ نسخة…', 'Cancel': 'إلغاء',
    'Making your certificate…': 'جارٍ إنشاء شهادتك…', 'Signing…': 'جارٍ التوقيع…',
    'Digitally signed copy saved. Open it to review the signature.': 'حُفظت النسخة الموقّعة رقمياً. افتحها لمراجعة التوقيع.',
    'Open it': 'افتحه',
    'This document is signed and locked. Use "Edit a copy" to change a copy of it.': 'هذا المستند موقّع ومقفل. استخدم «تعديل نسخة» لتعديل نسخة منه.',
    'Edit a copy': 'تعديل نسخة', 'Details': 'التفاصيل',
    'Editing a copy. Save it as a new file: the signed document stays as it is.': 'تعدّل نسخة. احفظها ملفاً جديداً، ويبقى المستند الموقّع كما هو.',
    'This copy is unsigned. Use Digital signature to sign it.': 'هذه النسخة غير موقّعة. اختر «توقيع رقمي بشهادة» لتوقيعها.',
    'No signature image is needed. The digital signature appears in the PDF signatures panel.': 'صورة التوقيع اختيارية. يظهر التوقيع الرقمي في لوحة التوقيعات بقارئ PDF.',
    'Visual signature added. Sign with a certificate to detect later changes.': 'أُضيف التوقيع المرئي. وقّع بشهادة رقمية لكشف أي تعديل لاحق.',
    'Sign digitally…': 'توقيع رقمي…',
    'Enter your name': 'أدخل اسمك', 'Choose the certificate file': 'اختر ملف الشهادة',
    'Wrong password for this certificate file': 'كلمة مرور ملف الشهادة غير صحيحة',
    'This certificate has expired': 'انتهت صلاحية هذه الشهادة',
    'This document is already signed, so it cannot be locked again.': 'هذا المستند موقّع مسبقاً، فلا يمكن قفله مرة أخرى.',
    'This PDF has a password. Remove the password first, then lock it.': 'هذا الملف محمي بكلمة مرور. أزلها أولاً ثم اقفله.',
    'The email address can only use English letters': 'البريد الإلكتروني يقبل الحروف الإنجليزية فقط',
    'Signatures': 'التوقيعات', 'Close': 'إغلاق',
    'Lock after signing: your signature and markup become part of the page, and the document is sealed with a digital signature so nobody can change it unnoticed.': 'القفل بعد التوقيع: يصبح توقيعك وتعليقاتك جزءاً من الصفحة، ويُختم المستند بتوقيع رقمي فلا يستطيع أحد تعديله دون أن ينكشف.',
    'Signed PDFs open locked, showing who signed and whether the file is still exactly as signed.': 'تُفتح ملفات PDF الموقّعة مقفلة، مع بيان الموقّع وهل بقي الملف كما وُقّع تماماً.',
  };
  for (const k in add) if (!(k in AR)) AR[k] = add[k];

  /* ---------- the file to lock: everything drawn into the pages ---------- */
  async function flatBytes() {
    if (V.ann.some(a => a.type === 'redact')) throw Error('apply or remove the redaction boxes first (Redact tool)');
    const bytes = await workBytes();
    const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
    if (pdf.isEncrypted) throw Error('This PDF has a password. Remove the password first, then lock it.');
    if (V.ann.length) { await RasmAnnots.write(pdf, V.ann, annOpt()); RasmAnnots.flatten(pdf); }
    let so = {};
    if (typeof formDirty === 'function' && formDirty()) so = await formApply(pdf) || {};
    // form fields become plain page content too, so their values cannot be changed afterwards
    try { const form = pdf.getForm(); if (form.getFields().length) form.flatten(); }
    catch (e) { throw Error(ar() ? 'تعذّر تثبيت حقول النموذج في الصفحة' : 'the form fields could not be fixed into the page'); }
    // pdf-lib's flatten deletes the field widgets but leaves their entries in the pages' lists
    const { PDFName, PDFArray, PDFRef } = PDFLib;
    for (const pg of pdf.getPages()) {
      const arr = pg.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
      if (!arr) continue;
      for (let j = arr.size() - 1; j >= 0; j--) { const r = arr.get(j); if (r instanceof PDFRef && !pdf.context.lookup(r)) arr.remove(j); }
      if (!arr.size()) pg.node.delete(PDFName.of('Annots'));
    }
    return new Uint8Array(await pdf.save({ useObjectStreams: false, ...so }));
  }
  window.flatBytes = flatBytes;

  /* ---------- state of the open document ---------- */
  V.sig = null; V.locked = false; V.sigCopy = false;
  const fmtTime = m => {
    const r = /^D:(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?/.exec(m || '');
    if (!r) return '';
    const d = new Date(Date.UTC(+r[1], +r[2] - 1, +r[3], +(r[4] || 0), +(r[5] || 0), +(r[6] || 0)));
    try { return d.toLocaleString(ar() ? 'ar' : undefined, { dateStyle: 'medium', timeStyle: 'short' }); } catch (e) { return d.toISOString().slice(0, 16).replace('T', ' '); }
  };
  const esc2 = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function bar() {
    let b = $('#sigBar');
    if (!b) {
      b = document.createElement('div'); b.id = 'sigBar'; b.hidden = true; b.setAttribute('data-keep', '');
      // The viewer covers the main panel. Reserve a row outside it for the status and controls.
      b.setAttribute('role', 'status');
      $('#wrap').before(b);
      if (typeof ResizeObserver === 'function') new ResizeObserver(() => {
        if (V.doc && V.fit) relayout();
      }).observe(b);
    }
    return b;
  }

  /* Summary of a list from sign_info: the newest signature decides. */
  function sumUp(list) {
    if (!list || !list.length) return null;
    const last = list[list.length - 1];
    const certified = list.find(s => s.certified != null);
    const ok = list.every(s => s.intact) && last.whole;
    return { list, last, ok, certified: certified ? certified.certified : null, signer: (certified || last).name || '', selfSigned: !!(certified || last).selfSigned };
  }

  function showBar() {
    const b = bar(), s = V.sig;
    if (!s) { b.hidden = true; b.className = ''; document.body.classList.remove('sig-locked'); return; }
    const who = '<bdi>' + esc2(s.signer || (ar() ? 'غير معروف' : 'unknown')) + '</bdi>', when = fmtTime((s.certified != null ? s.list.find(x => x.certified != null) : s.last).time);
    let cls, msg, btns = '';
    if (!s.ok && !s.list.some(x => !x.intact && x.error === 'the document was changed after it was signed')) {
      cls = 'bad';
      msg = ar() ? 'تعذّر تأكيد سلامة النسخة الحالية بالكامل. راجع تفاصيل التوقيع.' : 'The full current document could not be verified. Review signature details.';
    } else if (!s.ok) {
      cls = 'bad';
      msg = ar() ? '⚠ عُدّل هذا المستند بعد أن وقّعه ' + who + '. التوقيع لم يعد صالحاً.' : '⚠ This document was changed after ' + who + ' signed it. The signature is no longer valid.';
    } else if (V.sigCopy) {
      cls = 'copy';
      msg = ar() ? 'تعدّل نسخة. احفظها ملفاً جديداً، ويبقى المستند الموقّع كما هو.' : 'Editing a copy. Save it as a new file: the signed document stays as it is.';
    } else {
      cls = 'ok';
      msg = ar() ? '🔒 موقّع ومقفل من ' + who + (when ? ' في ' + when : '') + '. التعديل مقفل في رسم.' : '🔒 Signed and locked by ' + who + (when ? ' on ' + when : '') + '. Editing disabled in Rasm.';
      if (s.selfSigned) msg += ar() ? ' (شهادة شخصية، الهوية غير موثّقة)' : ' (personal certificate, identity not verified)';
      else msg += ar() ? ' (لم يتحقق رسم من سلسلة الثقة)' : ' (certificate trust not checked by Rasm)';
      btns = '<button data-a="copy">' + (ar() ? 'تعديل نسخة' : 'Edit a copy') + '</button>';
    }
    b.className = cls; b.hidden = false;
    b.innerHTML = '<span class="m">' + msg + '</span>' + btns + '<button data-a="info">' + (ar() ? 'التفاصيل' : 'Details') + '</button>';
    document.body.classList.toggle('sig-locked', !!V.locked);
  }

  const copies = new Set(), ckey = f => f && (f._path || f.name);
  function applySig(list) {
    V.sig = sumUp(list); V.sigCopy = !!(V.sig && V.sig.ok && copies.has(ckey(V.src)));
    V.locked = !!(V.sig && V.sig.ok && !V.sigCopy);
    showBar();
  }
  window.applySig = applySig;

  async function checkSig(f) {
    if (!APP || !f) { applySig(null); return; }
    try {
      let list = [];
      if (f._path) list = await inv('sign_info', { path: f._path });
      else if (f.arrayBuffer && f.size < 300e6) list = await T.core.invoke('sign_info_bytes', await rawBody(new Uint8Array(await f.arrayBuffer())));
      if (V.src !== f) return; // another file was opened meanwhile
      applySig(list);
    } catch (e) { if (V.src === f) applySig(null); }
  }

  if (typeof openDoc === 'function') {
    const _open = openDoc;
    openDoc = async function (f, pwd, opts) {
      V.sig = null; V.locked = false; V.sigCopy = false; showBar();
      const r = await _open(f, pwd, opts);
      if (r) await checkSig(f);
      return r;
    };
  }

  const LOCKED = 'This document is signed and locked. Use "Edit a copy" to change a copy of it.';
  const blocked = () => { if (V.locked && V.doc) { toast(LOCKED, 4000); return true; } return false; };
  if (typeof setTool === 'function') {
    const _st = setTool;
    setTool = function (t) { if (t !== 'select' && t !== 'hand' && blocked()) t = 'select'; return _st(t); };
  }
  if (typeof startPending === 'function') { const _sp = startPending; startPending = function (o) { if (blocked()) return; return _sp(o); }; }
  if (typeof pageEdit === 'function') { const _pe = pageEdit; pageEdit = async function (op, label) { if (blocked()) return; return _pe(op, label); }; }
  if (typeof insertFromFile === 'function') { const _in = insertFromFile; insertFromFile = async function (a) { if (blocked()) return; return _in(a); }; }
  if (typeof rotatePage === 'function') { const _rp = rotatePage; rotatePage = async function (d) { if (blocked()) return; return _rp(d); }; }
  if (typeof addAnn === 'function') { const _aa = addAnn; addAnn = function (a) { if (V.locked) { blocked(); throw Error('locked'); } return _aa(a); }; }
  // buttons that open a tool's choices (signature, stamps, shapes, measure) and the form fields
  document.addEventListener('click', e => {
    if (!V.locked) return;
    if (e.target.closest('#bSign,#bStamp,#bShape,#bMeas,#bLock,#mk [data-tool]:not([data-tool="select"])')) { e.preventDefault(); e.stopImmediatePropagation(); blocked(); }
  }, true);
  for (const ev of ['pointerdown', 'mousedown', 'keydown', 'focusin']) {
    document.addEventListener(ev, e => {
      if (V.locked && e.target.closest && e.target.closest('.fm .ff')) { e.preventDefault(); e.stopImmediatePropagation(); if (e.target.blur) e.target.blur(); if (ev !== 'focusin') blocked(); }
    }, true);
  }
  // saving a signed file in place would rewrite it; a copy being edited is saved as a new file
  if (typeof saveInPlace === 'function') {
    const _sv = saveInPlace;
    saveInPlace = async function (force) {
      if (V.locked) { toast(ar() ? 'المستند موقّع ومقفل، ولا شيء لحفظه.' : 'This document is signed and locked. There is nothing to save.', 3500); return false; }
      if (V.sigCopy) return saveMarked();
      return _sv(force === true);
    };
    const b = $('#bSave'); if (b) b.onclick = () => saveInPlace();
  }
  if (typeof saveMarked === 'function') {
    const _sm = saveMarked;
    saveMarked = async function () {
      if (!V.locked || !V.src) return _sm();
      return docTx(async () => { try {
        const name = V.src.name.replace(/\.pdf$/i, '') + '-copy.pdf';
        if (T && V.src._path) {
          const p = await inv('pick_save', { name, label: 'PDF', ext: 'pdf' }); if (!p) return false;
          await inv('copy_out', { from: await exactPath(V.src), to: p }); lastSaved = { path: p, name: base(p), bytes: null };
        } else await save(await srcBytes(V.src), name);
        toast(ar() ? 'حُفظت نسخة مطابقة، والتوقيع فيها صالح.' : 'Saved an exact copy. Its signature is still valid.', 4000);
        return true;
      } catch (e) { toast((ar() ? 'تعذّر الحفظ: ' : 'Could not save: ') + (e && e.message || e), 5000); return false; } });
    };
    const b2 = $('#bSaveAs'); if (b2) b2.onclick = () => saveMarked();
  }

  bar().addEventListener('click', e => {
    const a = e.target.closest('button'); if (!a) return;
    if (a.dataset.a === 'copy') {
      V.locked = false; V.sigCopy = true; copies.add(ckey(V.src)); showBar();
      toast('This copy is unsigned. Use Digital signature to sign it.', 5000);
    } else if (a.dataset.a === 'info') showDetails();
  });

  function showDetails() {
    const s = V.sig; if (!s) return;
    let d = $('#dSigInfo');
    if (!d) { d = document.createElement('dialog'); d.id = 'dSigInfo'; d.setAttribute('data-keep', ''); document.body.appendChild(d); }
    const row = x => {
      const st = x.intact ? (x.whole ? (ar() ? '✓ سليم: الملف كما وُقّع' : '✓ Intact: the file is exactly as signed') : (ar() ? '✓ سليم، لكن أُضيفت تغييرات بعده' : '✓ Intact, but changes were added after it'))
        : (ar() ? '✗ غير صالح: ' : '✗ Not valid: ') + esc2(x.error || '');
      const idn = x.selfSigned ? (ar() ? 'شهادة شخصية (غير موثّقة من جهة معتمدة)' : 'Personal certificate (not verified by an authority)')
        : (ar() ? 'صادرة عن: ' : 'Issued by: ') + esc2(x.issuer || '');
      const lockTxt = x.certified === 1 ? (ar() ? 'مقفل: لا يُسمح بأي تعديل' : 'Locked: no changes allowed') : x.certified != null ? (ar() ? 'مُعتمد مع السماح ببعض التعديلات' : 'Certified, some changes allowed') : (ar() ? 'توقيع موافقة' : 'Approval signature');
      return '<div class="sgi"><b>' + esc2(x.name || '') + '</b>' + (x.email ? ' &lt;' + esc2(x.email) + '&gt;' : '') +
        '<div>' + fmtTime(x.time) + (x.reason ? ' · ' + esc2(x.reason) : '') + '</div><div>' + st + '</div><div>' + lockTxt + '</div><div class="mut">' + idn + '</div>' +
        (x.fingerprint ? '<div class="mut fp">SHA-256: ' + esc2(x.fingerprint.replace(/(.{4})/g, '$1 ').trim()) + '</div>' : '') + '</div>';
    };
    d.innerHTML = '<h3>' + (ar() ? 'التوقيعات' : 'Signatures') + ' <button data-x>✕</button></h3>' + s.list.map(row).join('') +
      '<p class="note">' + (ar() ? 'يفحص رسم سلامة التوقيع دون التحقق من سلسلة الثقة أو إلغاء الشهادة. راجع حالة الثقة في Acrobat، أو قارن بصمة الشهادة الذاتية مع الموقّع عبر قناة مستقلة.' : 'Rasm checks signature integrity. It does not check certificate trust or revocation. Check trust in Acrobat or confirm a self-signed fingerprint through an independent channel.') + '</p>';
    d.querySelector('[data-x]').onclick = () => d.close();
    d.showModal();
  }

  if (!APP) return;

  /* ---------- the Lock button and dialog (Windows app) ---------- */
  const signBtn = $('#bSign');
  if (signBtn) {
    const b = document.createElement('button');
    b.id = 'bLock'; b.textContent = 'Digital signature';
    b.title = 'Sign a copy with a digital certificate';
    signBtn.after(b);
    b.onclick = () => openLock();
    const visual = $('#dSign');
    const tip = document.createElement('p');
    tip.className = 'note';
    tip.textContent = 'A drawing, typed name or image adds a visual mark only.';
    const link = document.createElement('button');
    link.id = 'signWithCert'; link.type = 'button'; link.textContent = 'Sign digitally…';
    link.onclick = () => { visual.close(); b.click(); };
    tip.append(' ', link);
    visual.querySelector('h3').after(tip);
    if (ar()) trTree(tip);
  }
  if (typeof placePending === 'function') {
    const _pp = placePending;
    placePending = function (n, p) {
      const k = V.pending && V.pending.kind;
      const r = _pp(n, p);
      if (k === 'sig') toast('Visual signature added. Sign with a certificate to detect later changes.', 7000, { label: 'Sign digitally…', fn: openLock });
      return r;
    };
  }

  const st = document.createElement('style');
  st.textContent = `
#sigBar{display:flex;flex:none;flex-wrap:wrap;max-height:25vh;overflow:auto;align-items:center;gap:8px;padding:6px 12px;font-size:13px;border-bottom:1px solid var(--line)}
#sigBar .m{flex:1 1 240px;overflow-wrap:anywhere;unicode-bidi:plaintext}#sigBar button{padding:3px 10px;font-size:12px}
#sigBar.ok{background:var(--acc-t);color:var(--fg)}#sigBar.bad{background:#dc26261f;color:#b91c1c}#sigBar.copy{background:#f59e0b24}
@media(prefers-color-scheme:dark){#sigBar.bad{color:#fca5a5}}
body.sig-locked #mk [data-tool]:not([data-tool="select"]),body.sig-locked #bSign,body.sig-locked #bStamp,body.sig-locked #bShape,body.sig-locked #bMeas,body.sig-locked #bLock{opacity:.4}
body.sig-locked .fm .ff{pointer-events:none}
#dLock{width:min(520px,94vw);max-height:92vh;overflow:auto;overflow-wrap:anywhere}
#dLock .row{flex-wrap:wrap}#dLock .tt{margin:8px 0;grid-template-columns:repeat(2,minmax(0,1fr))}
#dLock .tt button{white-space:normal}#dLock .tt button.on{color:var(--acc);font-weight:600}
#dLock .note{line-height:1.55}#lkWho .trust{margin-top:5px;font-weight:600}
#dLock input[type=text],#dLock input[type=email],#dLock input[type=password]{width:100%;margin:4px 0}
#dLock .who{background:var(--soft);border:1px solid var(--line);border-radius:8px;padding:8px 10px;margin:8px 0;font-size:13px}
#dLock .who .mut,#dSigInfo .mut{color:var(--mut);font-size:12px}#dLock .err{color:#dc2626;min-height:1.4em;font-size:13px}
#dSigInfo{max-width:560px}#dSigInfo .sgi{border:1px solid var(--line);border-radius:8px;padding:8px 10px;margin:8px 0;font-size:13px;line-height:1.6}#dSigInfo .fp{font-family:monospace;direction:ltr;text-align:left}
`;
  document.head.appendChild(st);

  const dlg = document.createElement('dialog');
  dlg.id = 'dLock';
  dlg.innerHTML = `
<h3>Sign PDF with a certificate <button data-x>✕</button></h3>
<p class="note">Save a signed copy that reveals later changes. Your marks and form entries become part of the pages. The original stays separate.</p>
<section id="lkSetup" hidden>
  <h4 style="margin:10px 0 4px">Set up your signing certificate</h4>
  <p class="note">Use a document signing certificate or create a self-signed one on this PC.</p>
  <div class="tt"><button data-m="f" class="on" aria-pressed="true">Import certificate</button><button data-m="p" aria-pressed="false">Self-signed</button></div>
  <div id="lkP" hidden>
    <input type="text" id="lkName" placeholder="Your name (as it should appear)" maxlength="64">
    <input type="email" id="lkMail" placeholder="Email (optional)" maxlength="128" dir="ltr">
    <input type="text" id="lkOrg" placeholder="Organisation (optional)" maxlength="64">
    <p class="note">A personal certificate is made and kept on this computer only. Readers such as Acrobat detect any change to the document, but show the signer's identity as not verified by an authority.</p>
    <div class="row"><span class="grow"></span><button id="lkMake" class="pri">Create certificate</button></div>
  </div>
  <div id="lkF">
    <div class="row"><button id="lkPick">Choose .pfx or .p12 file…</button><span id="lkFn" class="note" data-keep dir="auto"></span></div>
    <input type="file" id="lkFile" accept=".pfx,.p12" hidden>
    <input type="password" id="lkPw" autocomplete="off" placeholder="Certificate password">
    <p class="note">Acrobat checks the certificate chain and validity. Importing a file alone does not establish trust.</p>
    <div class="row"><span class="grow"></span><button id="lkUse" class="pri">Use this certificate</button></div>
  </div>
</section>
<section id="lkGo" hidden>
  <div class="who" id="lkWho" data-keep></div>
  <div class="row"><button id="lkChange">Change certificate</button><button id="lkDel">Remove certificate</button></div>
  <input type="text" id="lkWhy" placeholder="Reason (optional)" maxlength="120">
  <p class="note" id="lkNoSig">No signature image is needed. The digital signature appears in the PDF signatures panel.</p>
  <p class="note">Review this certificate and save under a new name.</p>
  <div class="row"><span class="grow"></span><button data-x>Cancel</button><button id="lkLock" class="pri">Sign and save a copy…</button></div>
</section>
<div class="err" id="lkErr" data-keep></div>`;
  document.body.appendChild(dlg);
  if (LANG === 'ar') trTree(dlg);
  const q = s => dlg.querySelector(s);
  dlg.querySelectorAll('[data-x]').forEach(x => x.onclick = () => dlg.close());
  /* LIFE-01: the certificate password and the chosen certificate file are never kept for the
     next time the dialog opens */
  dlg.addEventListener('close', () => { q('#lkPw').value = ''; pfx = null; q('#lkFn').textContent = ''; });
  dlg.querySelectorAll('[data-m]').forEach(x => x.onclick = () => {
    setErr('');
    dlg.querySelectorAll('[data-m]').forEach(y => {
      y.classList.toggle('on', y === x);
      y.setAttribute('aria-pressed', String(y === x));
    });
    q('#lkP').hidden = x.dataset.m !== 'p'; q('#lkF').hidden = x.dataset.m !== 'f';
  });
  const errMsg = e => { const m = String(e && e.message || e); return (LANG === 'ar' && AR[m]) || m; };
  const setErr = e => { q('#lkErr').textContent = e ? errMsg(e) : ''; };
  let who = null, pfx = null;

  function showWho() {
    const w = who;
    const until = w.until ? new Date(w.until * 1000).toLocaleDateString(ar() ? 'ar' : undefined) : '';
    q('#lkWho').innerHTML = '<b>' + esc2(w.name) + '</b>' + (w.email ? ' &lt;' + esc2(w.email) + '&gt;' : '') + (w.org ? ' · ' + esc2(w.org) : '') +
      '<div class="mut">' + (w.selfSigned ? (ar() ? 'شهادة شخصية على هذا الحاسوب' : 'Personal certificate on this computer') : (ar() ? 'صادرة عن ' : 'Issued by ') + esc2(w.issuer)) +
      (until ? (ar() ? ' · تنتهي في ' : ' · expires ') + until : '') + '</div>' +
      '<div class="trust">' + (w.selfSigned
        ? (ar() ? 'شهادة ذاتية. لم تُوثّق جهة مستقلة هوية الموقّع.' : 'Self-signed. No independent identity verification.')
        : (ar() ? 'شهادة مستوردة. يحدّد قارئ المستلم مدى الثقة بها.' : 'Imported certificate. Trust depends on the recipient’s PDF reader.')) + '</div>';
  }
  function mode(setup) {
    q('#lkSetup').hidden = !setup; q('#lkGo').hidden = setup;
    if (setup) q('[data-m="f"]').click();
    else showWho();
    dlg.scrollTop = 0;
  }

  async function openLock() {
    if (!V.doc) return;
    if (V.locked) { blocked(); return; }
    if (V.sig && !V.sigCopy) { toast('This document is already signed, so it cannot be locked again.', 4000); return; }
    setErr('');
    if (!dlg.open) { q('#lkPw').value = ''; pfx = null; q('#lkFn').textContent = ''; }
    try { who = await inv('sign_identity'); } catch (e) { who = null; }
    const issue = who && who.error;
    if (issue) who = null;
    mode(!who);
    if (issue) setErr(issue);
    if (!who && !q('#lkName').value) q('#lkName').value = (typeof lsWho === 'function' && lsWho()) || '';
    q('#lkWhy').value = q('#lkWhy').value || (ar() ? 'تمت الموافقة والتوقيع' : 'Approved and signed');
    q('#lkNoSig').hidden = V.ann.some(a => a.kind === 'sig');
    dlg.showModal();
  }
  window.openLock = openLock;

  q('#lkMake').onclick = async () => {
    const name = q('#lkName').value.trim();
    if (!name) { setErr('Enter your name'); return; }
    setErr(''); q('#lkMake').disabled = true; toast('Making your certificate…', 0);
    try { who = await inv('sign_identity_create', { name, email: q('#lkMail').value.trim(), org: q('#lkOrg').value.trim() }); toast(''); mode(false); }
    catch (e) { toast(''); setErr(e); }
    q('#lkMake').disabled = false;
  };
  q('#lkPick').onclick = () => q('#lkFile').click();
  q('#lkFile').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; pfx = new Uint8Array(await f.arrayBuffer()); q('#lkFn').textContent = f.name; };
  q('#lkUse').onclick = async () => {
    if (!pfx) { setErr('Choose the certificate file'); return; }
    setErr(''); q('#lkUse').disabled = true;
    try {
      who = await T.core.invoke('sign_identity_import', await rawBody(pfx), { headers: { password: encodeURIComponent(q('#lkPw').value) } });
      q('#lkPw').value = ''; pfx = null; q('#lkFn').textContent = ''; mode(false);
    } catch (e) { setErr(e); }
    q('#lkUse').disabled = false;
  };
  q('#lkChange').onclick = () => { setErr(''); mode(true); };
  q('#lkDel').onclick = async () => {
    if (!confirm(ar() ? 'حذف شهادة التوقيع من هذا الحاسوب؟ المستندات الموقّعة سابقاً تبقى صالحة.' : 'Remove the signing certificate from this computer? Documents you already signed stay valid.')) return;
    try { await inv('sign_identity_remove'); who = null; mode(true); } catch (e) { setErr(e); }
  };
  let locking = false;
  q('#lkLock').onclick = async () => {
    if (locking || !V.src) return;
    setErr('');
    const src0 = V.src, nm = src0.name.replace(/\.pdf$/i, '').replace(/-(markup|copy)$/i, '');
    let p;
    locking = true; q('#lkLock').disabled = true;
    try { p = await inv('pick_save', { name: nm + '-signed.pdf', label: 'PDF', ext: 'pdf' }); } catch (e) { setErr(e); }
    if (!p) { locking = false; q('#lkLock').disabled = false; return; }
    toast('Signing…', 0);
    try {
      /* RC2-01: a document transaction like Save as: the signed file is a new copy, so the open
         file keeps its unsaved changes unless it cannot be saved where it is */
      const why = q('#lkWhy').value.trim();
      const done = await docTx(async src => {
        if (src !== src0) return false;
        const rev = V.rev, bytes = await flatBytes();
        await T.core.invoke('sign_lock', await rawBody(bytes), { headers: { to: encodeURIComponent(p), reason: encodeURIComponent(why) } });
        if (!canSaveInPlace() && V.src === src && V.rev === rev) V.dirty = false;
        return true;
      });
      if (!done) throw Error('Another document was opened before this one could be signed.');
      dlg.close();
      lastSaved = { path: p, name: base(p), bytes: null };
      updateSave();
      const saved = lastSaved;
      toast('Digitally signed copy saved. Open it to review the signature.', 10000, { label: 'Open it', fn: () => openSaved(saved) });
    } catch (e) { toast(''); setErr(e); }
    locking = false; q('#lkLock').disabled = false;
  };
})();
