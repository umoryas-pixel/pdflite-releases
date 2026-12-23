/* Read-only mode after the trial ends (audit F-01, owner's decision for 1.0).
 *
 * While payments are off nobody can buy a licence, so an ended trial must never lock people out
 * of their documents. After the trial (licLocked, set by licUI in app.js) Rasm stays a PDF
 * reader: open, view, navigate, search, copy text, print and compare keep working. Every change
 * to a document is refused with one clear message (roBlock in app.js) instead of failing
 * silently: markup tools, moving or deleting marks, form filling, saving, page edits, the Tools
 * dialog operations, signing, locking, redaction and passwords.
 *
 * Nothing is lost: recovery drafts are still offered, and changes made before the trial ended
 * can still be saved from the licence window ("Save my work first", entitle.js).
 *
 * Loaded last, so these checks run before the ones other modules wrapped around the same
 * functions (lock.js does the same for signed documents).
 */
'use strict';
(function () {
  const VIEW_TOOLS = ['select', 'hand', 'pan'];
  Object.assign(AR, {
    'Your trial has ended. You can still open, read and print PDFs.': 'انتهت فترتك التجريبية. لا يزال بإمكانك فتح ملفات PDF وقراءتها وطباعتها.',
    'Your trial has ended. You can still open, read and print PDFs. If you have a license key, paste it below.': 'انتهت فترتك التجريبية. لا يزال بإمكانك فتح ملفات PDF وقراءتها وطباعتها. إن كان لديك مفتاح ترخيص فألصقه أدناه.',
    'Your trial has ended. You can still open, read and print PDFs. Buy a license to edit again: Rasm activates itself after payment.': 'انتهت فترتك التجريبية. لا يزال بإمكانك فتح ملفات PDF وقراءتها وطباعتها. اشترِ ترخيصاً لتعود إلى التعديل، وسيفعّل Rasm نفسه بعد الدفع.',
    'The buy link is not set up yet.': 'رابط الشراء غير مُعدّ بعد.'
  });
  ARP.push(
    [/^(\d+) days? left in your free trial\.$/, (m, d) => 'متبقٍ ' + d + (d == 1 ? ' يوم' : ' أيام') + ' في تجربتك المجانية.'],
    [/^Your license expired on (.+)\. You can still open, read and print PDFs\. Renew it, then paste the new key below\.$/, 'انتهى ترخيصك في $1. لا يزال بإمكانك فتح ملفات PDF وقراءتها وطباعتها. جدّده ثم ألصق المفتاح الجديد أدناه.']
  );

  /* tools: only the viewing ones */
  if (typeof setTool === 'function') {
    const _st = setTool;
    setTool = function (t) { const a = [...arguments]; if (!VIEW_TOOLS.includes(t) && roBlock()) a[0] = 'select'; return _st.apply(this, a); };
  }
  const gate = (name, thrower) => {
    const f = window[name]; if (typeof f !== 'function') return;
    window[name] = function () {
      if (roBlock()) { if (thrower) throw Error(RO_MSG); return; }
      return f.apply(this, arguments);
    };
  };
  /* every change of a mark goes through addAnn / pushUndo: refused there as a last guard */
  gate('addAnn', true); gate('pushUndo', true);
  ['startPending', 'delSel', 'openEditor', 'pageEdit', 'insertFromFile', 'rotatePage', 'applyRedactions', 'undo', 'redo', 'cropAsk'].forEach(n => gate(n));

  /* the Tools dialog: Run (merge, split, compress, password, OCR, header and footer…) */
  const go = $('#tgo');
  if (go) {
    const _go = go.onclick;
    go.onclick = function (e) {
      if (roBlock()) { const m = $('#tmsg'); if (m) m.textContent = RO_MSG; return; }
      return _go && _go.call(this, e);
    };
  }

  /* buttons that change the document or open the choices of a tool that does */
  const EDIT_BTNS = '#bSign,#bStamp,#bShape,#bMeas,#bLock,#bCrop,#bUndo,#bRedo,#hUndo,#hRedo,#bDel,#bRotL,#bRotR,' +
    '#mk [data-tool]:not([data-tool="select"]):not([data-tool="pan"]):not([data-tool="hand"]),[data-ws="redact"]';
  document.addEventListener('click', e => {
    if (!licLocked || !e.target.closest || !e.target.closest(EDIT_BTNS)) return;
    e.preventDefault(); e.stopImmediatePropagation(); roBlock();
  }, true);

  /* on the page: drawing, placing, moving, resizing or retyping a mark */
  for (const ev of ['mousedown', 'dblclick']) {
    window.addEventListener(ev, e => {
      if (!licLocked || !V.doc || !e.target.closest || !e.target.closest('#viewer .pg')) return;
      const view = VIEW_TOOLS.includes(V.tool) && !V.pending;
      if (view && !e.target.closest('[data-h],[data-id]')) return;
      e.preventDefault(); e.stopImmediatePropagation(); roBlock();
      if (!view) { V.pending = null; $('#viewer').classList.remove('pend'); if (!VIEW_TOOLS.includes(V.tool)) setTool('select'); }
    }, true);
  }
  /* form fields */
  for (const ev of ['pointerdown', 'mousedown', 'keydown', 'focusin']) {
    document.addEventListener(ev, e => {
      if (!licLocked || !e.target.closest || !e.target.closest('.fm .ff')) return;
      e.preventDefault(); e.stopImmediatePropagation(); if (e.target.blur) e.target.blur(); if (ev !== 'focusin') roBlock();
    }, true);
  }
  /* keyboard: paste, cut, delete, undo and redo of marks */
  document.addEventListener('keydown', e => {
    if (!licLocked || !V.doc) return;
    const t = e.target; if (t && (/INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable)) return;
    if (document.querySelector('dialog[open]')) return;
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if ((mod && ['v', 'x', 'z', 'y'].includes(k)) || (!mod && (k === 'delete' || k === 'backspace') && V.selId != null)) {
      e.preventDefault(); e.stopImmediatePropagation(); roBlock();
    }
  }, true);
})();
