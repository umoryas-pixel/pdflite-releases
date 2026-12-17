/* Direct save for the PDF tools (brief V-02): a tool run on the open document (compress, rotate,
 * delete pages, page numbers and watermark, header and footer, remove hidden data) can write its
 * result into that file instead of a new one. The result is made in Rasm's working folder first,
 * checked to be a whole PDF, and only then moved over the original (the same safe path as
 * Ctrl+S, with the same "changed outside Rasm" question); the original is untouched if anything
 * fails. Several inputs, split parts and new compositions always go to a new file.
 * Loaded last (after the tools that call save() and nativeOne()).
 */
'use strict';

const DIRECT_TOOLS = ['compress', 'rotate', 'delete', 'mark', 'hf', 'clean'];
let tSelf = null;
let directOk = () => !!(T && DIRECT_TOOLS.includes(tt) && tfiles.length === 1 && tfiles[0].cur && V.doc && V.src && canSaveInPlace());
const tdestPref = () => { try { return localStorage.getItem('rasm_tdest') === 'self' ? 'self' : 'new'; } catch (_) { return 'new'; } };

(function () {
  const go = $('#tgo'); if (!go) return;
  const box = document.createElement('div'); box.id = 'tdest'; box.hidden = true; box.setAttribute('role', 'radiogroup'); box.setAttribute('aria-label', 'Where to save');
  box.innerHTML = '<label><input type="radio" name="tdest" value="self"> <span>Save into this file</span></label><label><input type="radio" name="tdest" value="new"> <span>Save as a new file…</span></label>';
  $('#tOptions').append(box);
  box.addEventListener('change', e => { if (e.target.name === 'tdest') try { localStorage.setItem('rasm_tdest', e.target.value); } catch (_) {} });
  const sync = () => {
    const ok = directOk(); box.hidden = !ok;
    if (ok) { const v = tdestPref(); box.querySelector('input[value="' + v + '"]').checked = true; }
  };
  const _rt = renderTools; renderTools = function () { _rt.apply(this, arguments); sync(); };
  /* every tool button of the panel ends in renderTools; also the panel opening */
  document.addEventListener('click', e => { if (e.target.closest('#tools .tt [data-t]')) setTimeout(sync, 0); }, true);

  const _go = go.onclick;
  go.onclick = async function (ev) {
    const self = directOk() && box.querySelector('input[value="self"]').checked;
    if (self && V.dirty) {
      $('#tmsg').innerHTML = '';
      const a = await askChoice('Save your changes first', 'This file has markup or changes that are not saved yet. Save them into the file first, then the tool is applied to it.', [{ label: 'Cancel', v: 'cancel' }, { label: 'Save and continue', v: 'save', pri: true }]);
      if (a !== 'save' || !(await saveInPlace())) return;
      tfiles = docEntry(); renderTools();
    }
    /* RC2-01: writing over the open file is a document transaction: it waits its turn, is bound
       to this document and the revision just saved, and nothing can be edited while it runs */
    const ctx = self ? { src: V.src, rev: V.rev, done: false } : null, me = this;
    try {
      if (self) await docTx(src => { if (src !== ctx.src) return false; ctx.rev = V.rev; tSelf = ctx; return _go.call(me, ev); });
      else { tSelf = null; await _go.call(this, ev); }
    }
    finally {
      const s = ctx; tSelf = null;
      if (s && s.done) {
        lastSaved = null; const o = $('#tOpen'); if (o) o.parentElement.remove();
        $('#tmsg').insertAdjacentHTML('beforeend', '<p class="note">Saved into ' + esc(s.src.name) + '.</p>');
        diag('tool.direct', { tool: tt });
      }
    }
  };
})();

/* writes the tool's result over the open file and shows it again */
async function directCommit(run) {
  const s = tSelf, path = s.src._path;
  for (let force = false; ;) {
    try { await run(force); break; }
    catch (e) {
      if (errKind(e) === 'changed' && !force) { const a = await askChanged(s.src.name); if (a === 'overwrite') { force = true; continue; } throw Error('Save cancelled'); }
      throw Error(friendlyErr(e) + ' Your file was not changed.');
    }
  }
  s.done = true; tSelf = null; /* anything after this (a second output) goes the normal way */
  if (V.src === s.src && V.rev === s.rev) { setRotMap(s.src, {}); V.dirty = false; if (curTab) curTab.snap = null; await reloadSaved(s.src, V.workPath); }
  else if (V.src === s.src) {
    /* never expected (the transaction blocks edits): newer changes stay unsaved and on screen */
    diag('tool.newer', {}); toast('The tool was applied to the file. Changes made while it ran are kept as unsaved.', 8000);
  } else {
    /* another document is on screen: the tool's file is shown again from disk when its tab opens */
    const t = TABS.find(x => x.f === s.src); if (t && t.snap) { t.snap.wp = null; t.snap.rb = null; if (t.snap.rev === s.rev) t.snap.dirty = false; }
  }
  lastSaved = null;
  return { path, name: s.src.name, bytes: null };
}
{
  const _save = save;
  save = async function (bytes, name, ft) {
    if (tSelf && (!ft || ft.ext === 'pdf')) {
      const path = tSelf.src._path, b = new Uint8Array(bytes);
      return directCommit(force => T.core.invoke('save_in_place', b, { headers: { path: encodeURIComponent(path), force: force ? '1' : '0' } }));
    }
    return _save.apply(this, arguments);
  };
  const _one = nativeOne;
  nativeOne = async function (job) {
    if (tSelf) {
      const r = await inv('pdf_make', { jobs: [job] }), made = r[0][0], path = tSelf.src._path;
      await directCommit(force => inv('save_file_in_place', { from: made, path, force }));
      inv('drop_made', { path: made }).catch(() => {});
      return r[0][1];
    }
    return _one.apply(this, arguments);
  };
}

(function () {
  const add = {
    'Save into this file': 'الحفظ في هذا الملف نفسه', 'Save as a new file…': 'الحفظ في ملف جديد…', 'Where to save': 'مكان الحفظ',
    'Save your changes first': 'احفظ تغييراتك أولًا', 'Save and continue': 'حفظ ثم متابعة',
    'This file has markup or changes that are not saved yet. Save them into the file first, then the tool is applied to it.': 'في هذا الملف تعليقات أو تغييرات لم تُحفظ بعد. احفظها في الملف أولًا، ثم تُطبَّق الأداة عليه.',
  };
  for (const k in add) if (!(k in AR)) AR[k] = add[k];
  ARP.push([/^Saved into (.+)\.$/, 'حُفظت النتيجة في $1.']);
})();
