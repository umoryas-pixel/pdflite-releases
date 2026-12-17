/* Document safety (brief R-01..R-04): what went wrong when a file cannot be opened or saved, the
 * dialogs that let the user recover (Locate / Retry / Save as), Save / Don't save / Cancel when
 * closing, the recovery notice, refresh that keeps the workspace, and a small local diagnostic
 * log the user can export (never sent anywhere by Rasm).
 * Loaded after app.js and uses its globals.
 */
'use strict';

/* ---------- what kind of error: the OS error codes Windows reports, and our own prefixes ---------- */
function osCode(s) { const m = /os error (\d+)/i.exec(String(s || '')); return m ? +m[1] : null; }
function errKind(e) {
  const s = String(e && typeof e === 'object' && 'message' in e ? e.message : e || '');
  const c = osCode(s);
  if (/CHANGED_OUTSIDE/.test(s)) return 'changed';
  if (/assword/i.test(s)) return 'password';
  if (c === 2 || c === 3 || /cannot find the (file|path)|No such file|not found/i.test(s)) return 'missing';
  if (c === 5 || /Access is denied|Permission denied/i.test(s)) return 'denied';
  if (c === 32 || c === 33 || /used by another process|open in another program|read-only/i.test(s)) return 'locked';
  if (c === 53 || c === 59 || c === 64 || c === 67 || c === 121 || c === 1231 || c === 1232 || /network/i.test(s)) return 'network';
  if (c === 21 || c === 1167 || /device is not ready|not connected/i.test(s)) return 'device';
  if (c === 362 || c === 357 || c === 388 || c === 389 || c === 395 || c === 396 || /cloud (file|sync)/i.test(s)) return 'cloud';
  if (c === 112 || c === 39 || /not enough space|No space left|disk full/i.test(s)) return 'full';
  if (c === 8 || c === 14 || /out of memory|allocation/i.test(s)) return 'memory';
  if (/not opened by you|Open it again with Open/i.test(s)) return 'grant';
  if (/Format|damaged|Not a PDF|Invalid|unfinished|Unexpected|corrupt|PdfiumLibraryInternalError|Parse/i.test(s)) return 'damaged';
  return 'other';
}
const ERR_TEXT = {
  missing: 'The file is not there any more. It may have been moved, renamed or deleted, or it was a temporary copy (for example an e-mail attachment).',
  denied: 'Windows did not allow Rasm to use this file. Check that you may open it, or copy it to a folder of yours.',
  locked: 'The file is open in another program or read-only. Close it there, or use Save as.',
  network: 'The network location cannot be reached. Check the connection or VPN, then try again.',
  device: 'The drive is not connected. Reconnect the USB drive or network drive, then try again.',
  cloud: 'The cloud copy is not available on this computer right now. Open OneDrive or SharePoint, make the file available offline, then try again.',
  full: 'The disk is full. Free some space or save to another drive.',
  memory: 'This computer ran out of memory. Close other documents and try again.',
  grant: 'Open the file again with Open or drag and drop.',
  damaged: 'The file is damaged or is not a PDF.',
  password: 'The file is protected with a password.',
  changed: 'This file was changed outside Rasm after you opened it.',
};
function friendlyErr(e) {
  const k = errKind(e);
  if (ERR_TEXT[k] && k !== 'other') return ERR_TEXT[k];
  const s = String(e && typeof e === 'object' && 'message' in e ? e.message : e || '');
  return s || 'Something went wrong. Please try again.';
}

/* ---------- local diagnostic log: bounded, private, exported only by the user ---------- */
const DIAG_KEY = 'rasm_diag', DIAG_MAX = 400;
let diagBuf = null;
function diagLoad() { if (!diagBuf) { try { diagBuf = JSON.parse(localStorage.getItem(DIAG_KEY) || '[]').map(diagSafe); } catch (e) { diagBuf = []; } } return diagBuf; }
let diagT = 0;
/* Only the operation, the kind of error and numbers go in: never file names, paths, user names,
   annotation text or document content. */
function diag(op, info) {
  try {
    const b = diagLoad(), e = { t: new Date().toISOString(), op };
    Object.assign(e, diagSafe(info));
    e.tabs = typeof TABS !== 'undefined' ? TABS.length : 0;
    b.push(e); if (b.length > DIAG_MAX) b.splice(0, b.length - DIAG_MAX);
    clearTimeout(diagT); diagT = setTimeout(() => { try { localStorage.setItem(DIAG_KEY, JSON.stringify(diagBuf)); } catch (_) {} }, 500);
  } catch (_) {}
}
/* IA-04: the log keeps only structured, allowlisted values: numbers, true/false, and short
   code words (an error kind, an operation, an OS error code). Any other text, which could hold
   a path, a file or user name or document content, is replaced by its category (the JS error
   type, or "text"). The same filter runs when the log is stored and again when it is exported,
   so entries written by older versions are cleaned too. */
const DIAG_TOKEN = /^[A-Za-z0-9._:-]{1,32}$/;
/* F-15: a short word is kept only under keys whose values the app itself chooses (an error
   kind, an OS code, a mode, a tool). Under any other key (an error message, for one) a word
   such as a project or file name could slip through, so there only the JS error type is kept. */
const DIAG_CODE_KEYS = new Set(['k', 'os', 'via', 'role', 'why', 'mode', 'how', 'tool', 'd', 'm', 'side', 'st', 's', 'sole', 'op', 't']);
function diagValue(v, key) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean') return v;
  if (typeof v !== 'string') return null;
  if ((key == null || DIAG_CODE_KEYS.has(key)) && DIAG_TOKEN.test(v) && !/\.(pdf|png|jpe?g|tiff?|docx?|xlsx?|dwg|txt|zip)$/i.test(v)) return v;
  if (/^(?:Abort|NotFound|NotAllowed|NotReadable|Security|Quota|Timeout|Network|Data|Encoding|Invalid[A-Za-z]*)Error$|^parse$/.test(v)) return v;
  const m = /^\s*(?:Uncaught\s+)?([A-Z][A-Za-z]*Error)\b/.exec(v);
  return m ? m[1] : 'text';
}
function diagSafe(info) {
  const o = {};
  for (const k in info || {}) { if (!/^[A-Za-z0-9_]{1,16}$/.test(k)) continue; const v = diagValue(info[k], k); if (v != null) o[k] = v; }
  return o;
}
/* only for the system line of the report (the browser engine's own text, no user data) */
function diagClean(s) {
  return String(s).slice(0, 200)
    .replace(/[A-Za-z]:\\[^\s"'|]*/g, '<path>')
    .replace(/\\\\[^\s"'|]+/g, '<network path>')
    .replace(/\/(?:home|Users|storage|data|mnt|tmp|var)\/[^\s"'|]*/g, '<path>')
    .replace(/[^\s"'|\\/]+\.pdf\b/gi, '<file>.pdf');
}
async function exportDiag() {
  let ver = '?'; try { ver = await T.app.getVersion(); } catch (e) {}
  const log = diagLoad(), lines = [
    'Rasm diagnostic report', 'Created: ' + new Date().toISOString(), 'Version: ' + ver,
    'System: ' + diagClean(navigator.userAgent), 'Language: ' + LANG, 'Engine: ' + (T ? (V.noNative ? 'pdf.js (native engine unavailable)' : 'native') : 'browser'),
    'Open tabs: ' + TABS.length + ', unsaved: ' + TABS.filter(tabDirty).length,
    '', 'This report holds no file names, paths, user names, drawing content or markup text.', 'Rasm does not send it anywhere: you decide whom to give it to.', '',
    'Recent operations (oldest first):'];
  for (const e of log) { const { t, op, ...rest } = e; lines.push(diagValue(String(t)) + '  ' + diagValue(String(op)) + '  ' + JSON.stringify(diagSafe(rest))); }
  const text = lines.join('\r\n') + '\r\n', name = 'Rasm-diagnostics-' + new Date().toISOString().slice(0, 10) + '.txt';
  try {
    if (T) {
      const p = await inv('pick_save', { name, label: 'Text', ext: 'txt' }); if (!p) return;
      await T.core.invoke('write_file', await rawBody(new TextEncoder().encode(text)), { headers: { path: encodeURIComponent(p) } });
      toast('Diagnostic report saved', 3000);
    } else {
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }
  } catch (e) { toast('Could not save the report: ' + friendlyErr(e), 5000); }
}
addEventListener('error', e => diag('js.error', { msg: String(e.message || '').slice(0, 120), line: e.lineno }));
addEventListener('unhandledrejection', e => diag('js.reject', { msg: String(e.reason && e.reason.message || e.reason || '').slice(0, 120) }));

/* ---------- small in-app dialogs (never window.confirm, which blocks the app) ---------- */
function askChoice(title, msg, buttons, extra) {
  return new Promise(res => {
    const d = document.createElement('dialog'); d.className = 'ask';
    d.innerHTML = '<h3></h3><p class="note"></p>' + (extra ? '<p class="note ask-x" data-keep></p>' : '') + '<div class="row"><span class="grow"></span></div>';
    d.querySelector('h3').textContent = title; d.querySelector('.note').textContent = msg;
    if (extra) d.querySelector('.ask-x').textContent = extra;
    const row = d.querySelector('.row');
    let done = false;
    const fin = v => { if (done) return; done = true; try { d.close(); } catch (_) {} d.remove(); res(v); };
    for (const b of buttons) {
      const el = document.createElement('button'); el.textContent = b.label; if (b.pri) el.className = 'pri';
      el.onclick = () => { if (b.keep) { b.keep(el); return; } fin(b.v); };
      if (b.left) row.insertBefore(el, row.firstChild); else row.appendChild(el);
    }
    d.addEventListener('cancel', ev => { ev.preventDefault(); fin('cancel'); });
    document.body.appendChild(d); d.showModal();
    const p = d.querySelector('button.pri'); if (p) p.focus();
  });
}
function askUnsaved(names) {
  const one = names.length === 1;
  return askChoice(one ? 'Save changes?' : 'Save changes to ' + names.length + ' documents?',
    one ? 'Do you want to save the changes you made to “' + names[0] + '”?' : 'These documents have unsaved changes: ' + names.join(', '),
    [{ label: 'Cancel', v: 'cancel' }, { label: 'Don\'t save', v: 'discard' }, { label: 'Save', v: 'save', pri: true }]);
}
function askChanged(name) {
  return askChoice('File changed outside Rasm', '“' + name + '” was changed by another program or person after you opened it. Saving now replaces their version with yours.',
    [{ label: 'Cancel', v: 'cancel' }, { label: 'Save as…', v: 'saveas', pri: true }, { label: 'Replace it', v: 'overwrite' }]);
}
/* Could not open: says what happened and offers what can really be done. Returns 'retry',
   'forget', {path} (Locate) or 'cancel'. */
async function openFailed(f, err, o) {
  const k = errKind(err), isRecent = !!(f && f._path && recents().some(x => x.path === f._path));
  const raw = String(err && err.message || err || '');
  const btns = [{ label: 'Cancel', v: 'cancel' }];
  if (isRecent && (k === 'missing' || k === 'damaged')) btns.push({ label: 'Remove from Recent', v: 'forget' });
  btns.push({ label: 'Copy details', keep: async el => { try { await navigator.clipboard.writeText('Rasm ' + (k || '') + ' | ' + diagClean(raw) + ' | ' + new Date().toISOString()); el.textContent = trStr('Copied') || 'Copied'; } catch (_) {} }, left: true });
  if (k !== 'damaged' && k !== 'password') btns.push({ label: 'Retry', v: 'retry' });
  if (T && (k === 'missing' || k === 'device' || k === 'network' || k === 'cloud' || k === 'denied')) btns.push({ label: 'Locate file…', v: 'locate', pri: true });
  else btns[btns.length - 1].pri = true;
  const extra = (o && o.kept ? 'Your unsaved changes in this tab are kept. ' : '') + (f && f.name ? f.name : '');
  const a = await askChoice('Could not open this PDF', friendlyErr(err), btns, extra);
  if (a !== 'locate') return a;
  try { const p = await inv('pick_pdf'); return p ? { path: p } : 'cancel'; } catch (e) { toast(errMsg(e), 4000); return 'cancel'; }
}
function forgetRecent(p) {
  if (!p) return;
  try { localStorage.recent = JSON.stringify(recents().filter(x => x.path !== p)); } catch (_) {}
  showRecent();
}

/* ---------- unsaved changes and recovery drafts ---------- */
const draftHasChanges = m => !!(m && ((m.ann && m.ann.length) || (m.pages && m.pages.length) || (m.form && Object.keys(m.form).length) || (m.cal && (m.cal.def || Object.keys(m.cal.pages || {}).length))));
/* Don't save: drop the recovery draft of a tab, so the changes do not come back next time.
   RC2-03: returns true only once the draft is really gone; on a failure (access denied, file
   locked) the tab keeps its unsaved changes and the caller stops (nothing is reported as done). */
async function discardDraft(t) {
  const f = t.f;
  if (t === curTab) { clearTimeout(pst); pst = 0; }
  /* IA-02: the delete waits behind any draft write still on its way, so that write cannot
     re-create the draft after it was thrown away */
  const k = mkKey(f);
  let why = null;
  const del = async () => {
    try {
      if (T && f._path) await inv('mk_save', { path: f._path, json: '' });
      else if (k) localStorage.removeItem(k);
      return k ? mkDone(k, true) : true;
    } catch (e) { why = e; diag('discard.fail', { k: errKind(e) }); return false; }
  };
  const ok = k ? await mkEnq(k, del) : await del();
  if (!ok) {
    toast('Could not discard the changes to ' + f.name + ': ' + friendlyErr(why) + ' They are still kept.', 8000);
    return false;
  }
  try { setRotMap(f, {}); } catch (_) {}
  if (t === curTab) V.dirty = false; else if (t.snap) t.snap.dirty = false;
  diag('discard', {});
  syncUnsaved();
  return true;
}
async function discardRecovered(f) {
  const a = await askChoice('Discard restored changes?', 'The unsaved changes from your last session are deleted and the file opens as it is on disk. This cannot be undone.',
    [{ label: 'Cancel', v: 'cancel' }, { label: 'Discard', v: 'ok', pri: true }]);
  if (a !== 'ok' || V.src !== f || !curTab) return;
  if (!(await discardDraft(curTab))) return;
  const wp = V.workPath; curTab.snap = null;
  if (T) await inv('pdf_forget', { key: tkey(f) }).catch(() => {});
  if (await openDoc(f, undefined, { reload: 1 })) { if (wp && wp !== V.workPath) inv('drop_made', { path: wp }).catch(() => {}); toast('Restored changes discarded', 2500); }
}
let unsavedSent = null;
/* RC2-02/03: the window asks before closing while anything is unsaved or still being written:
   documents, recovery drafts (on their way, or failed), the project library */
function syncUnsaved() {
  const on = !!(V.dirty || TABS.some(t => t !== curTab && t.snap && t.snap.dirty) || mkQ.size || mkFail.size || (typeof rlUnsaved === 'function' && RL.data && rlUnsaved()));
  if (on === unsavedSent || !T) return;
  unsavedSent = on; inv('set_unsaved', { on }).catch(() => { unsavedSent = null; });
}
/* IA-03: one gate for everything that ends the session (closing the window, installing an
   update). Every open document with unsaved changes, on screen or in another tab, is saved or
   deliberately left unsaved; the drafts and the project library are on disk before it says yes.
   Cancel, or any failure, keeps the user in the workspace with nothing lost. */
async function unsavedGate() {
  const dirty = TABS.filter(tabDirty);
  if (dirty.length || V.dirty) {
    const a = await askUnsaved(dirty.length ? dirty.map(t => t.name) : [V.src ? V.src.name : 'Document']);
    if (a === 'cancel') return false;
    if (a === 'discard') { for (const t of (dirty.length ? dirty : [curTab]).filter(Boolean)) if (!(await discardDraft(t))) return false; diag('gate.discard', { n: dirty.length }); }
    if (a === 'save') {
      for (const t of dirty) {
        if (t !== curTab) { await openTab(t.f); if (curTab !== t) return false; }
        if (!(await saveInPlace())) return false; /* failed or cancelled */
      }
      if (!dirty.length && !(await saveInPlace())) return false;
      diag('gate.save', { n: dirty.length });
    }
  }
  if ((await flushDraft()) === false && (V.dirty || TABS.some(tabDirty))) return false;
  /* a recovery draft whose last write or delete failed: never pass it off as safe */
  if (mkFail.size) {
    const a = await askChoice('A recovery copy was not written', 'Rasm could not write or delete the recovery copy of an open document, so your last changes or your choice not to keep them may not be remembered next time.',
      [{ label: 'Cancel', v: 'cancel' }, { label: 'Close anyway', v: 'go' }]);
    if (a !== 'go') return false;
    diag('gate.draftfail', {});
  }
  /* RC2-02: the project library must be on disk too; a failure stops here, with Retry */
  if (typeof rlIdle === 'function' && RL.data) {
    while (!(await rlIdle())) {
      const a = await askChoice('The project library is not saved', 'Your last changes to the project library could not be written to disk. If you leave now they are lost.',
        [{ label: 'Cancel', v: 'cancel' }, { label: 'Leave without them', v: 'go' }, { label: 'Retry', v: 'retry', pri: true }]);
      if (a === 'retry') { await rlSave(); continue; }
      if (a !== 'go') return false;
      diag('gate.libdrop', {}); break;
    }
  }
  return true;
}
/* the window's X (desktop): Rust holds the close while something is unsaved and asks the page */
let closeAsking = false;
async function onCloseRequest() {
  inv('close_ack').catch(() => {});
  if (closeAsking) return;
  closeAsking = true;
  try {
    if (!(await unsavedGate())) return;
    await inv('close_now');
  } finally { closeAsking = false; }
}
if (T && T.event && !ANDROID) T.event.listen('close-requested-dirty', onCloseRequest);
/* web app: the browser's own question when leaving with unsaved changes */
if (!T) addEventListener('beforeunload', e => { if (V.dirty || TABS.some(tabDirty)) { e.preventDefault(); e.returnValue = ''; } });

/* ---------- refresh keeps the workspace (U-01): F5 / Ctrl+R redraw, never reload the app ---------- */
document.addEventListener('keydown', e => {
  const k = e.key;
  if (!(k === 'F5' || ((e.ctrlKey || e.metaKey) && (k === 'r' || k === 'R')))) return;
  if (!T) { if (V.doc && (V.dirty || TABS.some(tabDirty))) { /* the browser asks via beforeunload */ } return; }
  e.preventDefault();
  if (!V.doc) return;
  const sl = viewer.scrollLeft, st = viewer.scrollTop;
  V.cache.clear(); fitScale(); build(); viewer.scrollLeft = sl; viewer.scrollTop = st;
  setTimeout(() => { if (V.doc) { paintAnnAll(); viewer.scrollLeft = sl; viewer.scrollTop = st; } }, 60);
  toast('Refreshed', 1200);
}, true);

/* ---------- Help & support: export a diagnostic report ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest('#pop [data-set="diag"]'); if (!b) return;
  e.stopImmediatePropagation(); hidePop(); exportDiag();
}, true);
(function addMenu() {
  const s = $('#bSet'); if (!s) return;
  const old = s.onclick;
  s.onclick = ev => {
    old.call(s, ev);
    const p = $('#pop'); if (p.hidden || p.querySelector('[data-set="diag"]')) return;
    const b = document.createElement('button'); b.dataset.set = 'diag';
    b.innerHTML = '<b>Report a problem</b><small>Save a diagnostic report (no file names or content)</small>';
    p.appendChild(b);
  };
})();

/* ---------- Arabic ---------- */
(function () {
  const add = {
    'Save changes?': 'حفظ التغييرات؟', 'Don\'t save': 'عدم الحفظ', 'Replace it': 'استبداله', 'Save as…': 'حفظ باسم…',
    'File changed outside Rasm': 'تغيّر الملف خارج رسم', 'Could not open this PDF': 'تعذّر فتح ملف PDF', 'Locate file…': 'تحديد موقع الملف…', 'Retry': 'إعادة المحاولة',
    'Remove from Recent': 'إزالته من الأخيرة', 'Copy details': 'نسخ التفاصيل', 'Copied': 'تم النسخ', 'Discard': 'تجاهل', 'Discard them': 'تجاهلها',
    'Discard restored changes?': 'تجاهل التغييرات المستعادة؟', 'Restored changes discarded': 'تم تجاهل التغييرات المستعادة', 'Refreshed': 'تم التحديث',
    'Report a problem': 'الإبلاغ عن مشكلة', 'Save a diagnostic report (no file names or content)': 'حفظ تقرير تشخيصي (بلا أسماء ملفات ولا محتوى)', 'Diagnostic report saved': 'تم حفظ التقرير التشخيصي',
    'Unsaved changes from your last session were restored.': 'استُعيدت تغييرات لم تُحفظ من جلستك السابقة.',
    'The unsaved changes from your last session are deleted and the file opens as it is on disk. This cannot be undone.': 'ستُحذف التغييرات غير المحفوظة من جلستك السابقة ويُفتح الملف كما هو على القرص. لا يمكن التراجع عن ذلك.',
    'That file is a different version, so it opens in its own tab. The markup stays with the missing file.': 'هذا الملف نسخة مختلفة، لذا يُفتح في تبويب مستقل، وتبقى التعليقات مع الملف المفقود.',
    'Your unsaved changes in this tab are kept.': 'تغييراتك غير المحفوظة في هذا التبويب محفوظة.',
    [ERR_TEXT.missing]: 'الملف لم يعد موجودًا في مكانه؛ ربما نُقل أو أُعيدت تسميته أو حُذف، أو كان نسخة مؤقتة (كمرفق بريد إلكتروني).',
    [ERR_TEXT.denied]: 'لم يسمح ويندوز لرسم باستخدام هذا الملف. تأكد من صلاحيتك لفتحه، أو انسخه إلى مجلد خاص بك.',
    [ERR_TEXT.locked]: 'الملف مفتوح في برنامج آخر أو للقراءة فقط. أغلقه هناك أو استخدم «حفظ باسم».',
    [ERR_TEXT.network]: 'تعذّر الوصول إلى موقع الشبكة. تحقق من الاتصال أو الشبكة الخاصة ثم أعد المحاولة.',
    [ERR_TEXT.device]: 'محرك الأقراص غير متصل. أعد توصيل وحدة USB أو محرك الشبكة ثم أعد المحاولة.',
    [ERR_TEXT.cloud]: 'النسخة السحابية غير متاحة على هذا الجهاز الآن. افتح OneDrive أو SharePoint واجعل الملف متاحًا دون اتصال ثم أعد المحاولة.',
    [ERR_TEXT.full]: 'القرص ممتلئ. أفرغ بعض المساحة أو احفظ في محرك آخر.',
    [ERR_TEXT.memory]: 'نفدت ذاكرة الجهاز. أغلق مستندات أخرى ثم أعد المحاولة.',
    [ERR_TEXT.damaged]: 'الملف تالف أو ليس ملف PDF.',
    [ERR_TEXT.changed]: 'تغيّر هذا الملف خارج رسم بعد أن فتحته.',
  };
  for (const k in add) if (!(k in AR)) AR[k] = add[k];
  ARP.push(
    [/^Do you want to save the changes you made to “(.+)”\?$/, 'هل تريد حفظ التغييرات التي أجريتها على «$1»؟'],
    [/^Save changes to (\d+) documents\?$/, 'حفظ التغييرات في $1 مستندات؟'],
    [/^These documents have unsaved changes: (.+)$/, 'في هذه المستندات تغييرات غير محفوظة: $1'],
    [/^“(.+)” was changed by another program or person after you opened it\. Saving now replaces their version with yours\.$/, 'تغيّر «$1» ببرنامج آخر أو شخص آخر بعد أن فتحته. الحفظ الآن يستبدل نسختهم بنسختك.'],
    [/^Could not save: (.+) Your file was not changed\.$/, (m, a) => 'تعذّر الحفظ: ' + (AR[a] || a) + ' لم يتغير ملفك.'],
    [/^Could not open this PDF: (.+)$/, (m, a) => 'تعذّر فتح ملف PDF: ' + (AR[a] || a)],
    [/^Saved to disk, but Rasm could not show the saved file again: (.+)$/, (m, a) => 'حُفظ الملف على القرص، لكن تعذّر على رسم عرضه مجددًا: ' + (AR[a] || a)],
  );
})();
