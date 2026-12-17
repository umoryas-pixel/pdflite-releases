/* Project Reference Library (brief L-02) and the stamp library (L-01). Windows app only.
 *
 * A reference library per project for codes, specifications, contracts, drawings, forms and
 * stamps. Identity is by durable ids (never folder or file names): two projects may share a
 * title, two references a file name. A reference is either LINKED (the file stays where the user
 * keeps it) or a library COPY (Rasm keeps it in its data folder, out of reach of cache cleanup).
 * Every reference remembers the content identity of the revision that was added: opening one
 * whose file now holds different content asks first, it never opens another revision silently.
 * Storage, copies and backups are in Rust (refs.rs); this file is the page side.
 * Stamps are pictures: a copied signature or approval stamp is never presented as verified.
 */
'use strict';
const RL = { data: null, ready: null, q: Promise.resolve(), cat: 'all', q2: '', sel: null, status: new Map(), rev: 0, disk: 0, busy: 0 };
const RL_ON = !!T && !PHONE;
const RL_CATS = [['codes', 'Codes & Standards'], ['specs', 'Specifications'], ['contracts', 'Contracts'], ['drawings', 'Drawings & references'], ['forms', 'Forms & checklists']];
/* handoff icons for the fixed categories (shape only; the label stays) */
const RL_CAT_ICON = { codes: 'codes', specs: 'specifications', contracts: 'contracts', drawings: 'single-page', forms: 'text-box', fav: null };
const RL_STATUS = ['Current', 'Superseded', 'Draft', 'For review', 'Archived'];
const rid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const rlT = s => (LANG === 'ar' && AR[s]) || s;

function rlEmpty() {
  return { schema: 1, active: 'general', projects: [{ id: 'general', title: 'General', general: true, created: Date.now() }], refs: [], stamps: [], groups: [], recent: [], migrated: {} };
}
const RL_SCHEMA = 1;
function rlFix(d, keepSchema) {
  for (const k of ['projects', 'refs', 'stamps', 'groups', 'recent']) if (!Array.isArray(d[k])) d[k] = [];
  if (!d.migrated || typeof d.migrated !== 'object') d.migrated = {};
  if (!d.projects.some(p => p.id === 'general')) d.projects.unshift({ id: 'general', title: 'General', general: true, created: Date.now() });
  if (!d.projects.some(p => p.id === d.active)) d.active = 'general';
  if (!keepSchema) d.schema = RL_SCHEMA;
  return d;
}
async function rlLoad() {
  if (!RL_ON) return null;
  if (!RL.ready) RL.ready = (async () => {
    let d = null, t = null;
    RL.unread = false;
    /* LIFE-01: a library file that could not be READ (locked by another program, disk or
       permission error) is not replaced: nothing is saved over it in this session until it has
       been read. Opening the Project library again tries again. A file that was read but is not
       valid JSON is set aside by refs_save (library.unreadable-*.json) and a fresh one is used. */
    try { t = await inv('refs_load'); }
    catch (e) { RL.unread = true; diag('refs-load', { err: String(e && e.message || e).slice(0, 80) }); toast(rlT('The project library could not be read, so nothing is saved to it for now. Open the Project library again to try again.'), 8000); }
    if (t) { try { d = JSON.parse(t); } catch (e) { diag('refs-load', { err: 'parse' }); toast(rlT('The project library could not be read. A fresh one is used; the old file is kept.'), 6000); } }
    /* IA-09: the version is read before anything is changed. A library from a newer Rasm is
       shown read-only and never rewritten (nor are stamps moved into it). */
    const sch = d && typeof d === 'object' ? d.schema : undefined;
    RL.readOnly = typeof sch === 'number' && sch > RL_SCHEMA;
    if (RL.readOnly) { diag('refs-newer', { s: sch }); toast(rlT('This library was made by a newer version of Rasm. It opens read-only; update Rasm to change it.'), 8000); }
    d = rlFix(d && typeof d === 'object' ? d : rlEmpty(), RL.readOnly);
    RL.data = d;
    /* migration: stamps saved by earlier releases (browser storage, kept as they are) become
       General stamps with stable ids, once */
    if (!RL.readOnly && !RL.unread && !d.migrated.stampimgs) {
      const old = stampImgs();
      old.forEach((u, i) => d.stamps.push({ id: rid('s'), project: 'general', group: 'My stamps', name: rlT('Stamp') + ' ' + (i + 1), src: u, origin: 'migrated', added: Date.now() }));
      d.migrated.stampimgs = old.length || true;
      await rlSave();
    }
    return d;
  })();
  return RL.ready;
}
/* Saves the library; resolves true once it is on disk, false (with a message) when it is not.
   IA-08: nothing is reported as done, and no file is deleted, unless this says true.
   RC2-02: every save is a revision of the library. Until the newest one is on disk the library
   counts as unsaved (rlUnsaved): closing the window and installing an update stop and ask. */
function rlSave() {
  if (!RL.data) return Promise.resolve(false);
  if (RL.readOnly) { toast(rlT('This library was made by a newer version of Rasm. It opens read-only; update Rasm to change it.'), 6000); return Promise.resolve(false); }
  if (RL.unread) { toast(rlT('The project library could not be read, so nothing is saved to it for now. Open the Project library again to try again.'), 6000); return Promise.resolve(false); }
  const json = JSON.stringify(RL.data), rev = ++RL.rev;
  RL.busy++; rlSync();
  const p = RL.q.then(() => inv('refs_save', { json })).then(() => { RL.disk = Math.max(RL.disk, rev); return true; }, e => { toast(rlT('Could not save the project library') + ': ' + errMsg(e), 6000); diag('refs-save', { k: errKind(e) }); return false; })
    .then(ok => { RL.busy--; rlSync(); return ok; });
  RL.q = p;
  return p;
}
const rlUnsaved = () => !!(RL.editT || RL.busy || RL.disk < RL.rev);
function rlSync() { if (typeof syncUnsaved === 'function') syncUnsaved(); }
/* A change kept only if it reaches the disk: otherwise the library goes back to what is on
   disk (read again, so a change another save made meanwhile is not undone in memory). */
async function rlCommit(change) {
  const before = JSON.stringify(RL.data);
  change();
  if (await rlSave()) return true;
  /* nothing was written (library not read, or read-only): memory goes back to what it was */
  if (RL.unread || RL.readOnly) { RL.data = JSON.parse(before); rlSync(); return false; }
  let disk = null;
  try { const t = await inv('refs_load'); disk = t ? JSON.parse(t) : null; } catch (_) {}
  RL.data = disk && typeof disk === 'object' && Array.isArray(disk.refs) ? disk : JSON.parse(before);
  if (!RL.busy && !RL.editT) RL.disk = RL.rev; /* memory is the disk's state again */
  rlSync();
  return false;
}
/* close and update wait for the library (and a details edit still being typed); true only once
   everything changed in the library is on disk */
async function rlIdle() {
  if (RL.editT) { clearTimeout(RL.editT); RL.editT = 0; await rlSave(); }
  await RL.q;
  return !rlUnsaved();
}
const rlProj = (id = RL.data.active) => RL.data.projects.find(p => p.id === id);
const rlRefs = (pid = RL.data.active) => RL.data.refs.filter(r => r.project === pid);
const rlStamps = (pid = RL.data.active) => RL.data.stamps.filter(s => s.project === pid);
const rlGroups = (pid = RL.data.active) => RL.data.groups.filter(g => g.project === pid);
function rlCatName(c) { const f = RL_CATS.find(x => x[0] === c); if (f) return rlT(f[1]); const g = RL.data.groups.find(x => x.id === c); return g ? g.name : rlT('Other'); }

/* ---------- adding, opening, relinking ---------- */
async function rlAdd(paths, mode, cat) {
  const d = RL.data, pid = d.active, added = [];
  for (const p of paths) {
    const id = rid('r');
    let path = p, ident;
    try {
      if (mode === 'copy') [path, ident] = await inv('refs_copy', { path: p, project: pid, id });
      else ident = await inv('refs_link', { path: p });
    } catch (e) { toast(base(p) + ': ' + errMsg(e), 5000); continue; }
    const same = rlRefs(pid).find(r => r.ident === ident);
    if (same) {
      const v = await askChoice(rlT('Already in this project'), base(p) + ' — ' + same.title + (same.rev ? ' · ' + rlT('Rev') + ' ' + same.rev : ''), [{ label: rlT('Skip'), v: 0, pri: true }, { label: rlT('Add anyway'), v: 1 }]);
      if (!v) { if (mode === 'copy') inv('refs_forget', { path }).catch(() => {}); continue; }
    }
    const r = { id, project: pid, cat: cat || 'drawings', title: base(p).replace(/\.pdf$/i, ''), num: '', disc: '', rev: '', date: '', status: 'Current', tags: [], notes: '', mode, path, name: base(p), ident, added: Date.now(), fav: false };
    added.push(r);
  }
  if (!added.length) return added;
  if (!(await rlCommit(() => { RL.data.refs.push(...added); }))) {
    /* not kept: the copies made for it are not referenced by anything */
    for (const r of added) if (r.mode === 'copy') inv('refs_forget', { path: r.path }).catch(() => {});
    return [];
  }
  diag('refs-add', { n: added.length, mode });
  return added;
}
async function rlCheck(r) {
  try { const id = await inv('refs_check', { path: r.path }); const st = id === null ? 'missing' : (r.ident && id !== r.ident ? 'changed' : 'ok'); RL.status.set(r.id, st); return [st, id]; }
  catch (e) { RL.status.set(r.id, 'denied'); return ['denied', null]; }
}
async function rlOpen(r) {
  const [st, id] = await rlCheck(r);
  if (st === 'missing' || st === 'denied') {
    const v = await askChoice(rlT('Reference not found'), r.title + (r.rev ? ' · ' + rlT('Rev') + ' ' + r.rev : '') + ' — ' + rlT('The file is not where it was. It may have been moved, renamed or deleted.'), [{ label: rlT('Locate file…'), v: 'loc', pri: true }, { label: rlT('Retry'), v: 'retry' }, { label: rlT('Cancel'), v: 0 }], r.path);
    /* Retry: the drive or network share may be back */
    if (v === 'retry') { const x = RL.data.refs.find(q => q.id === r.id); return x ? rlOpen(x) : false; }
    if (v === 'loc' && await rlRelink(r)) return rlOpen(RL.data.refs.find(q => q.id === r.id) || r);
    rlRender();
    return false;
  }
  if (st === 'changed') {
    const v = await askChoice(rlT('This may be a different revision'), r.title + (r.rev ? ' · ' + rlT('Rev') + ' ' + r.rev : '') + ' — ' + rlT('The file has changed since it was added to the library. Check the revision before you rely on it.'),
      [{ label: rlT('Cancel'), v: 0 }, { label: rlT('Locate the right file…'), v: 'loc' }, { label: rlT('Use this file as the revision'), v: 'upd' }, { label: rlT('Open anyway'), v: 'open', pri: true }], r.path);
    if (!v) return false;
    if (v === 'loc') { if (await rlRelink(r)) return rlOpen(r); return false; }
    if (v === 'upd') {
      const rid_ = r.id;
      if (!(await rlCommit(() => { const x = RL.data.refs.find(q => q.id === rid_); x.ident = id; x.verified = Date.now(); }))) return false;
      r = RL.data.refs.find(q => q.id === rid_); RL.status.set(r.id, 'ok'); toast(rlT('Revision updated. Check the revision number in the details.'), 4000);
    }
  }
  { const x = RL.data.refs.find(q => q.id === r.id) || r; x.opened = Date.now(); }
  RL.data.recent = [r.id].concat(RL.data.recent.filter(x => x !== r.id)).slice(0, 30);
  await rlSave(); /* only the Recent list: opening goes ahead even if it could not be kept */
  $('#dRefs')?.close();
  setHome(false);
  await openNew({ name: r.name || base(r.path), _path: r.path });
  return true;
}
/* Locate a missing or wrong file. A file with different content is used only when the user says so. */
async function rlRelink(r) {
  const p = await inv('pick_pdf'); if (!p) return false;
  let path = p, ident;
  const old = r.path, copy = r.mode === 'copy';
  try {
    if (copy) [path, ident] = await inv('refs_copy', { path: p, project: r.project, id: rid('r') });
    else ident = await inv('refs_link', { path: p });
  } catch (e) { toast(errMsg(e), 5000); return false; }
  const dropNew = () => { if (copy && path !== old) inv('refs_forget', { path }).catch(() => {}); };
  if (r.ident && ident !== r.ident) {
    const v = await askChoice(rlT('Different content'), rlT('This file is not the revision that was added to the library.') + ' ' + r.title + (r.rev ? ' · ' + rlT('Rev') + ' ' + r.rev : ''), [{ label: rlT('Cancel'), v: 0, pri: true }, { label: rlT('Use it and update the revision'), v: 1 }], base(p));
    if (!v) { dropNew(); return false; }
  }
  /* IA-08: the new location is written first; the old library copy is deleted only after that */
  const id = r.id;
  if (!(await rlCommit(() => { const x = RL.data.refs.find(q => q.id === id); x.path = path; x.name = base(p); x.ident = ident; x.verified = Date.now(); }))) { dropNew(); rlRender(); return false; }
  if (copy && old && old !== path) inv('refs_forget', { path: old }).catch(() => {});
  RL.status.set(id, 'ok'); rlRender();
  toast(rlT('Reference relinked'), 2500);
  return true;
}
async function rlRemove(r) {
  const v = await askChoice(rlT('Remove from the library?'), r.title + ' — ' + (r.mode === 'copy' ? rlT('The library copy is deleted. The original file you added from is not touched.') : rlT('The file itself stays where it is.')), [{ label: rlT('Cancel'), v: 0 }, { label: rlT('Remove'), v: 1, pri: true }]);
  if (!v) return;
  const id = r.id, path = r.path, copy = r.mode === 'copy';
  if (!(await rlCommit(() => { RL.data.refs = RL.data.refs.filter(x => x.id !== id); RL.data.recent = RL.data.recent.filter(x => x !== id); }))) { rlRender(); return; }
  /* IA-08: the library copy goes only once the library no longer points to it; a linked
     original is never deleted */
  if (copy) await inv('refs_forget', { path }).catch(() => {});
  if (RL.sel === id) RL.sel = null;
  rlRender();
}
async function rlToCopy(r) {
  try { const [path, ident] = await inv('refs_copy', { path: r.path, project: r.project, id: r.id }); if (r.ident && ident !== r.ident) { await inv('refs_forget', { path }); toast(rlT('The file has changed since it was added; open it and check the revision first.'), 5000); return; }
    const id = r.id; if (!(await rlCommit(() => { const x = RL.data.refs.find(q => q.id === id); x.mode = 'copy'; x.path = path; }))) { inv('refs_forget', { path }).catch(() => {}); return; }
    rlRender(); toast(rlT('The library now keeps its own copy'), 2500); }
  catch (e) { toast(errMsg(e), 5000); }
}

/* ---------- projects, backup ---------- */
async function rlNewProject() {
  const t = await rlPrompt(rlT('New project'), rlT('Project name'), ''); if (!t) return;
  const p = { id: rid('p'), title: t, created: Date.now() };
  RL.data.projects.push(p); RL.data.active = p.id; RL.cat = 'all'; RL.sel = null;
  await rlSave(); rlRender();
}
function rlPrompt(title, label, val) {
  return new Promise(res => {
    const d = document.createElement('dialog'); d.className = 'ask';
    d.innerHTML = '<h3></h3><label class="note"><span></span><input type="text" maxlength="120"></label><div class="row"><span class="grow"></span><button data-v="0">Cancel</button><button class="pri" data-v="1">OK</button></div>';
    d.querySelector('h3').textContent = title; d.querySelector('span').textContent = label;
    const inp = d.querySelector('input'); inp.value = val || '';
    const fin = ok => { const v = inp.value.trim(); d.close(); d.remove(); res(ok && v ? v : null); };
    d.querySelectorAll('button').forEach(b => b.onclick = () => fin(b.dataset.v === '1'));
    inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); fin(true); } };
    d.oncancel = e => { e.preventDefault(); fin(false); };
    document.body.appendChild(d); d.showModal(); inp.focus(); inp.select();
  });
}
async function rlExport() {
  const d = RL.data, p = rlProj(); if (!p) return;
  const refs = rlRefs(p.id).map(r => ({ ...r })), files = [];
  for (const r of refs) if (r.mode === 'copy') { r.arc = 'files/' + p.id + '/' + r.id + '/' + (r.name || base(r.path)); files.push([r.path, r.arc]); }
  const doc = { schema: 1, kind: 'rasm-library-backup', exported: new Date().toISOString(), projects: [p], refs, stamps: rlStamps(p.id), groups: rlGroups(p.id) };
  let to; try { to = await inv('pick_save', { name: (p.title || 'project').replace(/[\\/:*?"<>|]+/g, '-') + ' - library.zip', label: 'Rasm library backup', ext: 'zip' }); } catch (e) { toast(errMsg(e), 5000); return; }
  if (!to) return;
  try { await inv('refs_export', { to, json: JSON.stringify(doc), files }); }
  catch (e) { toast(rlT('Backup failed') + ': ' + errMsg(e), 6000); return; }
  const linked = refs.filter(r => r.mode !== 'copy').length;
  toast(rlT('Library backup saved') + (linked ? ' · ' + linked + ' ' + rlT('linked references point to files outside the backup; on another computer use Locate.') : ''), linked ? 8000 : 3000);
  diag('refs-export', { refs: refs.length, copies: files.length });
}
/* merges a backup as new projects: ids that already exist are renewed, nothing is replaced */
function rlMerge(doc, dir) {
  const d = RL.data, sep = dir.includes('\\') ? '\\' : '/', pmap = {}, used = new Set([...d.projects.map(p => p.id), ...d.refs.map(r => r.id), ...d.stamps.map(s => s.id), ...d.groups.map(g => g.id)]);
  const fresh = (id, pre) => (id && !used.has(id) ? id : rid(pre));
  const out = { projects: 0, refs: 0, copies: 0, linked: 0, stamps: 0 };
  for (const p of doc.projects || []) {
    if (!p || p.id === 'general' && !(doc.refs || []).some(r => r.project === 'general')) continue;
    const id = p.id === 'general' ? rid('p') : fresh(p.id, 'p');
    pmap[p.id] = id; used.add(id);
    d.projects.push({ ...p, id, general: false, title: p.id === 'general' ? rlT('General') + ' (' + rlT('imported') + ')' : p.title, archived: false, imported: Date.now() });
    out.projects++;
  }
  const gmap = {};
  for (const g of doc.groups || []) if (pmap[g.project]) { const id = fresh(g.id, 'g'); used.add(id); gmap[g.id] = id; d.groups.push({ ...g, id, project: pmap[g.project] }); }
  for (const r of doc.refs || []) {
    if (!pmap[r.project]) continue;
    const id = fresh(r.id, 'r'); used.add(id);
    const n = { ...r, id, project: pmap[r.project], cat: gmap[r.cat] || r.cat };
    if (r.mode === 'copy') { if (!r.arc) continue; n.path = dir + sep + r.arc.slice(6).split('/').join(sep); out.copies++; } else out.linked++;
    delete n.arc; d.refs.push(n); out.refs++;
  }
  for (const s of doc.stamps || []) if (pmap[s.project]) { const id = fresh(s.id, 's'); used.add(id); d.stamps.push({ ...s, id, project: pmap[s.project], group: s.group }); out.stamps++; }
  const first = Object.values(pmap)[0]; if (first) d.active = first;
  return out;
}
async function rlImport() {
  let res; try { res = await inv('refs_import'); } catch (e) { toast(rlT('Import failed') + ': ' + errMsg(e), 6000); return; }
  if (!res) return;
  let doc; try { doc = JSON.parse(res[0]); } catch (_) { toast(rlT('Import failed'), 5000); return; }
  const o = rlMerge(doc, res[1]);
  await rlSave(); RL.cat = 'all'; RL.sel = null; rlRender();
  let missing = 0; for (const r of rlRefs().filter(r => r.mode !== 'copy')) { const [st] = await rlCheck(r); if (st !== 'ok') missing++; }
  toast(rlT('Imported') + ': ' + o.refs + ' ' + rlT('references') + ', ' + o.stamps + ' ' + rlT('stamps') + (missing ? ' · ' + missing + ' ' + rlT('linked files are not on this computer: use Locate.') : ''), missing ? 8000 : 3500);
  rlRender();
}

/* ---------- the dialog ---------- */
/* a menu inside the dialog (the app's shared menu sits under a modal dialog) */
function rlMenu(btn, html) {
  const d = $('#dRefs'); let m = d.querySelector('.rfMenu');
  if (m && m._for === btn) { m.remove(); return; }
  m?.remove();
  m = document.createElement('div'); m.className = 'rfMenu'; m.setAttribute('role', 'menu'); m.innerHTML = html; m._for = btn;
  d.appendChild(m);
  const r = btn.getBoundingClientRect(), D = d.getBoundingClientRect();
  m.style.top = (r.bottom - D.top + 4) + 'px';
  m.style.left = Math.max(8, Math.min(r.right - D.left - m.offsetWidth, D.width - m.offsetWidth - 8)) + 'px';
  m.querySelector('button')?.focus();
}
function rlDialog() {
  let d = $('#dRefs'); if (d) return d;
  d = document.createElement('dialog'); d.id = 'dRefs';
  d.innerHTML = '<header><span class="rfIc">' + icon(RASM_ICONS['project-library']) + '</span><h2>Project library</h2>' +
    '<select id="rfProj" aria-label="Project"></select><button id="rfPm" class="ib" title="Project options" aria-label="Project options">⋯</button><span class="grow"></span><button id="rfX" aria-label="Close">✕</button></header>' +
    '<div class="rfBar"><input id="rfQ" type="search" placeholder="Search title, number, tags or revision" aria-label="Search the library"><button id="rfAdd" class="pri">+ Add documents…</button></div>' +
    '<nav id="rfTabs" role="tablist" aria-label="Categories"></nav>' +
    '<div class="rfMain"><div id="rfList" role="list"></div><aside id="rfEdit" hidden></aside></div>' +
    '<p class="note rfFoot">Linked: the file stays where you keep it. Library copy: Rasm keeps its own copy. Rasm checks the revision before opening.</p>';
  document.body.appendChild(d);
  $('#rfX').onclick = () => d.close();
  d.addEventListener('close', () => d.querySelector('.rfMenu')?.remove());
  $('#rfProj').onchange = async () => { RL.data.active = $('#rfProj').value; RL.cat = 'all'; RL.sel = null; await rlSave(); rlRender(); };
  $('#rfQ').oninput = () => { RL.q2 = $('#rfQ').value; rlRender(); };
  $('#rfAdd').onclick = rlAddFlow;
  $('#rfPm').onclick = e => {
    const p = rlProj();
    rlMenu(e.currentTarget, '<button data-rp="new"><b>New project</b></button>' + (p.general ? '' : '<button data-rp="ren"><b>Rename project</b></button><button data-rp="arc"><b>' + (p.archived ? 'Bring back from archive' : 'Archive project') + '</b><small>Hidden from the list, nothing is deleted</small></button>') +
      '<div class="sep"></div><button data-rp="exp"><b>Back up this project…</b><small>References, stamps and library copies in one ZIP</small></button><button data-rp="imp"><b>Import a backup…</b><small>Comes in as a new project; nothing is replaced</small></button>');
  };
  $('#rfTabs').onclick = e => { const b = e.target.closest('[data-cat]'); if (b) { RL.cat = b.dataset.cat; RL.sel = null; rlRender(); } else if (e.target.closest('[data-newgroup]')) rlNewGroup(); };
  $('#rfList').onclick = e => {
    const row = e.target.closest('[data-id]'); if (!row) return;
    const r = RL.data.refs.find(x => x.id === row.dataset.id), s = RL.data.stamps.find(x => x.id === row.dataset.id);
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (s) { if (a === 'use') { d.close(); useStampImg(s.src); } else if (a === 'ren') rlStampRename(s); else if (a === 'del') rlStampDelete(s); else if (a === 'grp') rlStampGroup(s); return; }
    if (!r) return;
    if (a === 'fav') { r.fav = !r.fav; rlSave(); rlRender(); }
    else if (a === 'open') rlOpen(r);
    else if (a === 'more') rlMenu(e.target.closest('button'), '<button data-ra="edit" data-r="' + r.id + '"><b>Details</b></button><button data-ra="loc" data-r="' + r.id + '"><b>Locate file…</b><small>Point to the file again</small></button>' + (r.mode === 'copy' ? '' : '<button data-ra="copy" data-r="' + r.id + '"><b>Keep a library copy</b><small>Rasm keeps its own copy of this revision</small></button>') + '<div class="sep"></div><button data-ra="rm" data-r="' + r.id + '"><b>Remove from library</b></button>');
    else { RL.sel = r.id; rlRender(); }
  };
  $('#rfList').ondblclick = e => { const row = e.target.closest('[data-id]'); const r = row && RL.data.refs.find(x => x.id === row.dataset.id); if (r) rlOpen(r); };
  return d;
}
document.addEventListener('click', async e => {
  const m = document.querySelector('#dRefs .rfMenu');
  if (m && !e.target.closest('.rfMenu') && e.target !== m._for && !m._for.contains(e.target)) m.remove();
  const b = e.target.closest('#dRefs .rfMenu [data-rp],#dRefs .rfMenu [data-ra]'); if (!b) return;
  e.stopImmediatePropagation(); b.closest('.rfMenu').remove();
  const k = b.dataset.rp, p = rlProj();
  if (k === 'new') rlNewProject();
  else if (k === 'ren') { const t = await rlPrompt(rlT('Rename project'), rlT('Project name'), p.title); if (t) { p.title = t; await rlSave(); rlRender(); } }
  else if (k === 'arc') { p.archived = !p.archived; await rlSave(); rlRender(); }
  else if (k === 'exp') rlExport();
  else if (k === 'imp') rlImport();
  const r = b.dataset.r && RL.data.refs.find(x => x.id === b.dataset.r); if (!r) return;
  if (b.dataset.ra === 'edit') { RL.sel = r.id; rlRender(); }
  else if (b.dataset.ra === 'loc') rlRelink(r);
  else if (b.dataset.ra === 'copy') rlToCopy(r);
  else if (b.dataset.ra === 'rm') rlRemove(r);
}, true);

async function rlAddFlow() {
  if (RL.cat === 'stamps') { $('#stFile').click(); return; }
  let ps; try { ps = await inv('pick_pdfs'); } catch (e) { toast(errMsg(e), 4000); return; }
  if (!ps || !ps.length) return;
  const mode = await askChoice(rlT('Add to') + ' ' + (rlProj().title), ps.length === 1 ? base(ps[0]) : ps.length + ' ' + rlT('files'),
    [{ label: rlT('Cancel'), v: 0 }, { label: rlT('Copy into the library'), v: 'copy' }, { label: rlT('Link (keep the file where it is)'), v: 'link', pri: true }],
    rlT('A link uses no extra space but breaks if the file is moved. A library copy stays with the project and goes into backups.'));
  if (!mode) return;
  const cat = RL_CATS.some(c => c[0] === RL.cat) || rlGroups().some(g => g.id === RL.cat) ? RL.cat : 'drawings';
  const added = await rlAdd(ps, mode, cat);
  if (added.length) { RL.sel = added[0].id; rlRender(); toast(added.length + ' ' + rlT('added to') + ' ' + rlProj().title, 2500); }
}
async function rlNewGroup() {
  const t = await rlPrompt(rlT('New group'), rlT('Group name'), ''); if (!t) return;
  const g = { id: rid('g'), project: RL.data.active, name: t };
  RL.data.groups.push(g); RL.cat = g.id; await rlSave(); rlRender();
}
function rlMatch(r, q) {
  if (!q) return true;
  const hay = [r.title, r.num, r.rev, r.disc, r.status, (r.tags || []).join(' '), r.name, rlCatName(r.cat)].join(' ').toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every(w => hay.includes(w));
}
function rlRender() {
  const d = $('#dRefs'); if (!d || !RL.data) return;
  const D = RL.data, pid = D.active, live = D.projects.filter(p => !p.archived), arc = D.projects.filter(p => p.archived);
  $('#rfProj').innerHTML = live.map(p => '<option value="' + esc(p.id) + '">' + esc(p.general ? rlT('General') : p.title) + '</option>').join('') +
    (arc.length ? '<optgroup label="' + esc(rlT('Archived')) + '">' + arc.map(p => '<option value="' + esc(p.id) + '">' + esc(p.title) + '</option>').join('') + '</optgroup>' : '');
  $('#rfProj').value = pid;
  const refs = rlRefs(pid), st = rlStamps(pid), groups = rlGroups(pid);
  const cnt = c => c === 'all' ? refs.length : c === 'fav' ? refs.filter(r => r.fav).length : c === 'recent' ? D.recent.filter(id => refs.some(r => r.id === id)).length : c === 'stamps' ? st.length : refs.filter(r => r.cat === c).length;
  const tabs = [['all', 'All'], ['fav', '★ Favourites'], ['recent', 'Recent'], ...RL_CATS, ...groups.map(g => [g.id, g.name, 1]), ['stamps', 'Stamps']];
  $('#rfTabs').innerHTML = tabs.map(([k, t, own]) => '<button role="tab" data-cat="' + esc(k) + '" aria-selected="' + (RL.cat === k) + '"' + (RL.cat === k ? ' class="on"' : '') + '>' + (RL_CAT_ICON[k] && typeof RI === 'function' ? RI(RL_CAT_ICON[k]) : '') + (own ? '<span data-keep>' + esc(t) + '</span>' : '<span>' + t + '</span>') + ' <small data-keep>' + cnt(k) + '</small></button>').join('') + '<button data-newgroup title="Add your own group">+ Group</button>';
  $('#rfAdd').textContent = RL.cat === 'stamps' ? rlT('+ Import stamp image…') : rlT('+ Add documents…');
  const list = $('#rfList');
  if (RL.cat === 'stamps') { rlRenderStamps(list, st); $('#rfEdit').hidden = true; return; }
  let rows = RL.cat === 'all' ? refs : RL.cat === 'fav' ? refs.filter(r => r.fav) : RL.cat === 'recent' ? D.recent.map(id => refs.find(r => r.id === id)).filter(Boolean) : refs.filter(r => r.cat === RL.cat);
  rows = rows.filter(r => rlMatch(r, RL.q2));
  if (RL.cat !== 'recent') rows = rows.slice().sort((a, b) => (+!!b.fav - +!!a.fav) || String(a.num || a.title).localeCompare(String(b.num || b.title), undefined, { numeric: true }));
  const badge = r => { const s = RL.status.get(r.id); return s === 'missing' || s === 'denied' ? '<span class="rfS bad">' + rlT('File not found') + '</span>' : s === 'changed' ? '<span class="rfS warn">' + rlT('Changed on disk') + '</span>' : ''; };
  list.innerHTML = rows.length ? rows.map(r => '<div class="rfRow' + (RL.sel === r.id ? ' sel' : '') + '" role="listitem" data-id="' + esc(r.id) + '" tabindex="0">' +
    '<button class="rfFav' + (r.fav ? ' on' : '') + '" data-a="fav" title="Favourite" aria-label="Favourite" aria-pressed="' + !!r.fav + '">★</button>' +
    '<div class="rfInfo"><b data-keep>' + esc(r.title) + '</b><small><span class="rfMode ' + (r.mode === 'copy' ? 'cp' : 'ln') + '">' + rlT(r.mode === 'copy' ? 'Library copy' : 'Linked') + '</span>' +
    (r.num ? ' <span data-keep>' + esc(r.num) + '</span>' : '') + (r.rev ? ' · ' + rlT('Rev') + ' <span data-keep>' + esc(r.rev) + '</span>' : '') + (r.disc ? ' · <span data-keep>' + esc(r.disc) + '</span>' : '') +
    ' · ' + esc(rlCatName(r.cat)) + (r.status && r.status !== 'Current' ? ' · ' + rlT(r.status) : '') + (r.tags && r.tags.length ? ' · <span data-keep>#' + r.tags.map(esc).join(' #') + '</span>' : '') + '</small>' + badge(r) + '</div>' +
    '<button data-a="open" class="rfOpen">Open</button><button data-a="more" class="ib" aria-label="More">⋯</button></div>').join('')
    : '<p class="lempty">' + (refs.length ? rlT('Nothing matches.') : rlT('No documents in this project yet. Add codes, specifications, contracts or drawings you are allowed to use; they stay on this computer.')) + '</p>';
  rlRenderEdit();
  /* availability, a few at a time, without blocking the list */
  (async () => { for (const r of rows.slice(0, 60)) { if (RL.status.has(r.id)) continue; await rlCheck(r); const el = list.querySelector('[data-id="' + CSS.escape(r.id) + '"] .rfInfo'); if (el && !el.querySelector('.rfS')) el.insertAdjacentHTML('beforeend', badge(r)); } })();
}
function rlRenderEdit() {
  const a = $('#rfEdit'), r = RL.data.refs.find(x => x.id === RL.sel && x.project === RL.data.active);
  if (!r) { a.hidden = true; return; }
  a.hidden = false;
  const cats = [...RL_CATS, ...rlGroups().map(g => [g.id, g.name])];
  a.innerHTML = '<h3>Details</h3>' +
    '<label>Title<input data-f="title"></label><label>Document number<input data-f="num"></label>' +
    '<div class="rf2"><label>Revision<input data-f="rev"></label><label>Date<input data-f="date" type="date"></label></div>' +
    '<label>Category<select data-f="cat">' + cats.map(([k, t]) => '<option value="' + esc(k) + '">' + esc(RL_CATS.some(c => c[0] === k) ? rlT(t) : t) + '</option>').join('') + '</select></label>' +
    '<div class="rf2"><label>Discipline<input data-f="disc" list="rfDiscs"></label><label>Status<select data-f="status">' + RL_STATUS.map(s => '<option value="' + s + '">' + rlT(s) + '</option>').join('') + '</select></label></div>' +
    '<datalist id="rfDiscs">' + ['Architectural', 'Structural', 'Mechanical', 'Electrical', 'Plumbing', 'Civil', 'Fire protection', 'General'].map(x => '<option value="' + x + '">').join('') + '</datalist>' +
    '<label>Tags<input data-f="tags" placeholder="comma separated"></label><label>Notes<textarea data-f="notes" rows="3"></textarea></label>' +
    '<p class="note rfWhere"></p><div class="row"><button data-x="loc">Locate file…</button><span class="grow"></span><button data-x="open" class="pri">Open</button></div>';
  for (const el of a.querySelectorAll('[data-f]')) {
    const f = el.dataset.f; el.value = f === 'tags' ? (r.tags || []).join(', ') : (r[f] || (f === 'status' ? 'Current' : ''));
    el.oninput = el.onchange = () => {
      r[f] = f === 'tags' ? el.value.split(',').map(s => s.trim()).filter(Boolean) : el.value;
      clearTimeout(RL.editT); RL.editT = setTimeout(() => { RL.editT = 0; rlSave(); if (f === 'cat') rlRender(); }, 400); rlSync();
    };
  }
  a.querySelector('.rfWhere').textContent = (r.mode === 'copy' ? rlT('Library copy') : rlT('Linked file')) + ': ' + r.path;
  a.querySelector('[data-x="loc"]').onclick = () => rlRelink(r);
  a.querySelector('[data-x="open"]').onclick = () => rlOpen(r);
}

/* ---------- L-01 stamps ---------- */
function rlRenderStamps(list, st) {
  const q = RL.q2.toLowerCase();
  const all = st.concat(RL.data.active === 'general' ? [] : rlStamps('general').map(s => ({ ...s, _gen: true })));
  const rows = all.filter(s => !q || (s.name + ' ' + (s.group || '')).toLowerCase().includes(q));
  const groups = [...new Set(rows.map(s => (s._gen ? rlT('General') + ' · ' : '') + (s.group || rlT('My stamps'))))];
  list.innerHTML = '<p class="note">' + rlT('Stamps are pictures. A copied signature or approval stamp is not a verified digital signature.') + '</p>' +
    (rows.length ? groups.map(g => '<h4 data-keep>' + esc(g) + '</h4><div class="rfStamps">' + rows.filter(s => ((s._gen ? rlT('General') + ' · ' : '') + (s.group || rlT('My stamps'))) === g).sort((a, b) => a.name.localeCompare(b.name)).map(s =>
      '<div class="rfStamp" data-id="' + esc(s.id) + '"><button data-a="use" title="Place on the page"><img alt="" src="' + esc(s.src) + '"></button><span data-keep>' + esc(s.name) + '</span>' +
      (s._gen ? '' : '<span class="rfSa"><button data-a="ren" title="Rename">✎</button><button data-a="grp" title="Move to group">⇄</button><button data-a="del" title="Delete">✕</button></span>') + '</div>').join('') + '</div>').join('')
      : '<p class="lempty">' + rlT('No stamps yet. Import a stamp picture, or open a PDF and use Extract stamp in the Stamp menu.') + '</p>');
}
async function rlAddStamp(o) {
  await rlLoad(); if (!RL.data) return null;
  const s = { id: rid('s'), project: o.project || RL.data.active, group: o.group || 'My stamps', name: o.name || rlT('Stamp'), src: o.src, origin: o.origin || 'upload', added: Date.now(), note: o.note || '' };
  /* IA-08: a stamp counts as kept only once the library is on disk */
  if (!(await rlCommit(() => { RL.data.stamps.push(s); }))) return null;
  return s;
}
async function rlStampRename(s) { const t = await rlPrompt(rlT('Rename stamp'), rlT('Name'), s.name); if (t) { s.name = t; await rlSave(); rlRender(); } }
async function rlStampGroup(s) { const t = await rlPrompt(rlT('Move to group'), rlT('Group name'), s.group || ''); if (t) { s.group = t; await rlSave(); rlRender(); } }
async function rlStampDelete(s) {
  const v = await askChoice(rlT('Delete stamp?'), s.name, [{ label: rlT('Cancel'), v: 0 }, { label: rlT('Delete'), v: 1, pri: true }]);
  if (!v) return; RL.data.stamps = RL.data.stamps.filter(x => x !== s); await rlSave(); rlRender();
}
/* the Stamp menu: project and General stamps from the library, search, Manage, Extract */
if (RL_ON) {
  const oldHtml = stampHtml;
  stampHtml = function () {
    const base = oldHtml().replace(/<div class="note">My stamps<\/div>[\s\S]*?(?=<button data-up>)/, '');
    if (!RL.data) { rlLoad().then(() => { const p = $('#pop'); if (!p.hidden && p.querySelector('[data-up]')) p.innerHTML = stampHtml(); }); return base; }
    const own = rlStamps(), gen = RL.data.active === 'general' ? [] : rlStamps('general');
    const sb = s => '<button class="rfPs" data-ls="' + esc(s.id) + '" title="' + esc(s.name) + '"><img alt="" src="' + esc(s.src) + '"></button>';
    const lib = (own.length || gen.length ? (own.length > 8 || gen.length > 8 ? '<input type="search" id="rfStQ" placeholder="Search stamps">' : '') +
      (own.length ? '<div class="note" data-keep>' + esc(rlProj().general ? rlT('General') : rlProj().title) + '</div><div class="rfPsRow">' + own.map(sb).join('') + '</div>' : '') +
      (gen.length ? '<div class="note">' + rlT('General') + '</div><div class="rfPsRow">' + gen.map(sb).join('') + '</div>' : '') : '');
    return base.replace('<button data-up>', lib + '<button data-up>') + '<button data-x-extract>' + icon(RASM_ICONS['extract-stamp']) + rlT('Extract stamp from this page…') + '</button><button data-x-manage>' + icon(RASM_ICONS['project-library']) + rlT('Manage stamps…') + '</button>';
  };
  document.addEventListener('click', e => {
    const b = e.target.closest('#pop [data-ls],#pop [data-x-extract],#pop [data-x-manage]'); if (!b) return;
    e.stopImmediatePropagation(); hidePop();
    if (b.dataset.ls) { const s = RL.data.stamps.find(x => x.id === b.dataset.ls); if (s) useStampImg(s.src); }
    else if (b.hasAttribute('data-x-extract')) extractStart();
    else { RL.cat = 'stamps'; rlShow(); }
  }, true);
  document.addEventListener('input', e => {
    if (e.target.id !== 'rfStQ') return;
    const q = e.target.value.toLowerCase();
    for (const b of document.querySelectorAll('#pop [data-ls]')) { const s = RL.data.stamps.find(x => x.id === b.dataset.ls); b.hidden = !!q && !(s.name + ' ' + s.group).toLowerCase().includes(q); }
  });
  /* uploads go into the active project's stamps (and stay in the old list for older releases) */
  const st = $('#stFile');
  st.onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const im = await loadImg(URL.createObjectURL(f)), k = Math.min(1, 800 / Math.max(im.width, im.height)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k)); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      if (!/png|webp|gif/i.test(f.type) || !hasAlpha(c)) rmWhite(c);
      const t = trimCanvas(c); if (!t) { toast('That image looks empty'); return; }
      const u = t.toDataURL('image/png');
      await rlAddStamp({ src: u, name: f.name.replace(/\.[a-z0-9]+$/i, ''), origin: 'upload', group: 'My stamps' });
      if ($('#dRefs')?.open) rlRender(); else useStampImg(u);
    } catch (err) { toast('Could not read that image'); }
  };
}
/* a picture that already has see-through parts keeps them as they are */
function hasAlpha(c) { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 16) if (d[i] < 250) return true; return false; }

/* Extract stamp: drag a box on the page. A Rasm stamp or picture under the box is taken as it is
   (exact picture, transparency kept); a PDF Stamp annotation snaps the box to its own rectangle;
   otherwise the box is captured from the page. Always previewed before it is kept. */
let EXT = null;
function extractStart() {
  if (!V.doc) { toast(rlT('Open a PDF first')); return; }
  setTool('select');
  EXT = { on: true, doc: V.src };
  $('#viewer').classList.add('extracting');
  toast(rlT('Drag a box around the stamp on the page (Esc cancels)'), 5000);
}
function extractStop() { EXT = null; $('#viewer').classList.remove('extracting'); document.querySelector('.extBox')?.remove(); }
/* LIFE-01: another tool, a tab switch or a closed document ends extracting (they reset the
   viewer's class); a later click or Esc is then not taken as an extract box */
const extLive = () => { if (EXT && (!V.doc || EXT.doc !== V.src || V.tool !== 'select' || !$('#viewer').classList.contains('extracting'))) extractStop(); return !!EXT; };
document.addEventListener('keydown', e => { if (e.key === 'Escape' && extLive()) { extractStop(); toast(''); e.stopPropagation(); } }, true);
document.addEventListener('pointerdown', e => {
  if (!extLive() || !EXT.on) return;
  const pg = e.target.closest('#viewer .pg'); if (!pg) return;
  e.preventDefault(); e.stopPropagation();
  const r = pg.getBoundingClientRect(), box = document.createElement('div'); box.className = 'extBox'; pg.appendChild(box);
  EXT.pg = pg; EXT.x0 = e.clientX - r.left; EXT.y0 = e.clientY - r.top; EXT.box = box;
  const mv = ev => { const x = ev.clientX - r.left, y = ev.clientY - r.top; Object.assign(box.style, { left: Math.min(x, EXT.x0) + 'px', top: Math.min(y, EXT.y0) + 'px', width: Math.abs(x - EXT.x0) + 'px', height: Math.abs(y - EXT.y0) + 'px' }); EXT.x1 = x; EXT.y1 = y; };
  const up = () => { removeEventListener('pointermove', mv, true); removeEventListener('pointerup', up, true); if (EXT && EXT.box === box) extractFinish(r); else box.remove(); };
  addEventListener('pointermove', mv, true); addEventListener('pointerup', up, true);
}, true);
async function extractFinish(R) {
  const from = EXT.doc, n = +EXT.pg.dataset.n, W = pageW(n), H = pageH(n), sx = W / R.width, sy = H / R.height;
  if (EXT.x1 == null || Math.abs(EXT.x1 - EXT.x0) < 6 || Math.abs(EXT.y1 - EXT.y0) < 6) { extractStop(); toast(rlT('Drag a larger box')); return; }
  let rc = [Math.min(EXT.x0, EXT.x1) * sx, Math.min(EXT.y0, EXT.y1) * sy, Math.max(EXT.x0, EXT.x1) * sx, Math.max(EXT.y0, EXT.y1) * sy];
  extractStop();
  const area = b => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
  const inter = (a, b) => area([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]);
  /* 1. a Rasm picture mark (stamp, image) */
  const im = V.ann.filter(a => a.p === n && a.type === 'img' && a.src).map(a => [a, inter(rc, [a.x, a.y, a.x + a.w, a.y + a.h]) / Math.max(1, a.w * a.h)]).sort((x, y) => y[1] - x[1])[0];
  if (im && im[1] > 0.6) return extractPreview({ src: im[0].src, how: 'mark', name: im[0].label || (im[0].kind === 'stamp' ? rlT('Stamp') : rlT('Picture')) });
  /* 2. a PDF Stamp annotation */
  let name = '';
  try {
    const doc = await hiDoc(), page = await doc.getPage(n), vp = page.getViewport({ scale: 1 }), anns = await page.getAnnotations();
    const k = W / vp.width;
    const hit = anns.filter(a => a.subtype === 'Stamp' && a.rect).map(a => { const p1 = vp.convertToViewportPoint(a.rect[0], a.rect[1]), p2 = vp.convertToViewportPoint(a.rect[2], a.rect[3]); const b = [Math.min(p1[0], p2[0]) * k, Math.min(p1[1], p2[1]) * k, Math.max(p1[0], p2[0]) * k, Math.max(p1[1], p2[1]) * k]; return [a, b, inter(rc, b) / Math.max(1, area(b))]; }).sort((x, y) => y[2] - x[2])[0];
    if (hit && hit[2] > 0.5) { rc = hit[1]; name = String(hit[0].titleObj?.str || hit[0].contentsObj?.str || hit[0].name || '').replace(/^#/, '').slice(0, 60); }
    /* 3. capture the box from the page, sharp */
    const scale = Math.min(6, Math.max(2, 900 / Math.max(rc[2] - rc[0], rc[3] - rc[1]) * k)) / k;
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round((rc[2] - rc[0]) / k * scale)); c.height = Math.max(1, Math.round((rc[3] - rc[1]) / k * scale));
    const view = page.getViewport({ scale, offsetX: -rc[0] / k * scale, offsetY: -rc[1] / k * scale });
    await page.render({ canvasContext: c.getContext('2d'), viewport: view }).promise;
    /* the document changed while the page was drawn: what was drawn may be from another file */
    if (V.src !== from) return;
    extractPreview({ canvas: c, how: hit && hit[2] > 0.5 ? 'annot' : 'box', name: name || rlT('Stamp') });
  } catch (e) { if (V.src === from) toast(rlT('Could not capture that part of the page') + ': ' + errMsg(e), 5000); }
}
function extractPreview(o) {
  const d = document.createElement('dialog'); d.className = 'ask extDlg';
  const groups = [...new Set((RL.data ? rlStamps() : []).map(s => s.group).concat(['My stamps']))];
  d.innerHTML = '<h3>Extract stamp</h3><p class="note extHow"></p><div class="extPrev"><canvas></canvas></div>' +
    (o.canvas ? '<label class="row"><input type="checkbox" id="exW" checked> Make the white background see-through</label>' : '') +
    '<label class="note">Name<input type="text" id="exN" maxlength="80"></label><label class="note">Group<input type="text" id="exG" list="exGl"></label><datalist id="exGl">' + groups.map(g => '<option value="' + esc(g) + '">').join('') + '</datalist>' +
    '<p class="note">Stamps are pictures. A copied signature or approval stamp is not a verified digital signature.</p>' +
    '<div class="row"><span class="grow"></span><button data-v="0">Cancel</button><button class="pri" data-v="1">Keep stamp</button></div>';
  d.querySelector('.extHow').textContent = rlT(o.how === 'mark' ? 'Taken from the stamp picture itself.' : o.how === 'annot' ? 'Snapped to the PDF stamp annotation under your box.' : 'Captured from the box you drew. Only what is inside the box is kept.');
  const cv = d.querySelector('canvas'), src = o.canvas;
  const paint = async () => {
    if (src) { cv.width = src.width; cv.height = src.height; const x = cv.getContext('2d'); x.clearRect(0, 0, cv.width, cv.height); x.drawImage(src, 0, 0); if (d.querySelector('#exW')?.checked) rmWhite(cv); }
    else { const im = await loadImg(o.src); cv.width = im.width; cv.height = im.height; cv.getContext('2d').drawImage(im, 0, 0); }
  };
  document.body.appendChild(d); d.showModal(); paint();
  d.querySelector('#exN').value = o.name || ''; d.querySelector('#exG').value = 'My stamps';
  d.querySelector('#exW')?.addEventListener('change', paint);
  let busy = false;
  d.querySelectorAll('button[data-v]').forEach(b => b.onclick = async () => {
    if (busy) return;
    if (b.dataset.v !== '1') { d.close(); d.remove(); return; }
    let out = cv; if (src) { const t = trimCanvas(cv); if (!t) { toast(rlT('Nothing to keep in that box')); return; } out = t; }
    /* one stamp per Keep (a double click does not add two); if it could not be saved the
       preview stays open so it can be kept again or cancelled */
    busy = true; d.querySelectorAll('button[data-v]').forEach(x => x.disabled = true);
    const s = await rlAddStamp({ src: out.toDataURL('image/png'), name: d.querySelector('#exN').value.trim() || rlT('Stamp'), group: d.querySelector('#exG').value.trim() || 'My stamps', origin: 'extract-' + o.how });
    busy = false; d.querySelectorAll('button[data-v]').forEach(x => x.disabled = false);
    if (!s) return;
    d.close(); d.remove();
    toast(rlT('Stamp kept in') + ' ' + (rlProj().general ? rlT('General') : rlProj().title), 3000);
    diag('stamp-extract', { how: o.how });
  });
  d.oncancel = e => { if (busy) { e.preventDefault(); return; } d.remove(); };
}

/* ---------- entry points: header button, Ctrl+Shift+L ---------- */
async function rlShow() {
  if (!RL_ON) return;
  /* LIFE-01: reopening tries a library that could not be read again (unless something is
     still being saved), and checks the files again so a found or lost file shows as it is now */
  if (RL.unread && !rlUnsaved() && !$('#dRefs')?.open) { RL.ready = null; RL.data = null; }
  await rlLoad();
  if (!$('#dRefs')?.open) RL.status.clear();
  const d = rlDialog(); rlRender();
  if (!d.open) d.showModal();
}
(function () {
  if (!RL_ON) return;
  const b = document.createElement('button'); b.id = 'bRefs'; b.className = 'ib'; b.title = 'Project library (Ctrl+Shift+L)'; b.setAttribute('aria-label', 'Project library');
  b.innerHTML = RI('project-library'); b.dataset.icon = 'project-library';
  $('#bOpen')?.before(b);
  b.onclick = rlShow;
  document.addEventListener('keydown', e => { if (e.ctrlKey && e.shiftKey && !e.altKey && (e.key === 'L' || e.key === 'l')) { e.preventDefault(); rlShow(); } });
  rlLoad();
})();

(function () {
  const add = {
    'Project library': 'مكتبة مراجع المشروع', 'Project library (Ctrl+Shift+L)': 'مكتبة مراجع المشروع (Ctrl+Shift+L)', 'General': 'عام', 'Archived': 'المؤرشفة', 'Project': 'المشروع', 'Project options': 'خيارات المشروع',
    'Search title, number, tags or revision': 'ابحث بالعنوان أو الرقم أو الوسوم أو الإصدار', 'Search the library': 'البحث في المكتبة', '+ Add documents…': '+ إضافة مستندات…', '+ Import stamp image…': '+ استيراد صورة ختم…',
    'All': 'الكل', '★ Favourites': '★ المفضلة', 'Recent': 'الأحدث', 'Codes & Standards': 'الأكواد والمعايير', 'Specifications': 'المواصفات', 'Contracts': 'العقود', 'Drawings & references': 'المخططات والمراجع', 'Forms & checklists': 'النماذج وقوائم التحقق', 'Stamps': 'الأختام', 'Other': 'أخرى',
    '+ Group': '+ مجموعة', 'Add your own group': 'أضف مجموعة خاصة', 'Linked': 'مرتبط', 'Library copy': 'نسخة في المكتبة', 'Linked file': 'ملف مرتبط', 'Rev': 'إصدار', 'Open': 'فتح', 'More': 'المزيد', 'Favourite': 'مفضل',
    'File not found': 'الملف غير موجود', 'Changed on disk': 'تغيّر على القرص', 'Nothing matches.': 'لا نتائج مطابقة.',
    'No documents in this project yet. Add codes, specifications, contracts or drawings you are allowed to use; they stay on this computer.': 'لا مستندات في هذا المشروع بعد. أضف الأكواد والمواصفات والعقود والمخططات المصرّح لك باستخدامها، وتبقى على هذا الحاسوب.',
    'Linked: the file stays where you keep it. Library copy: Rasm keeps its own copy. Rasm checks the revision before opening.': 'المرتبط: يبقى الملف حيث تحفظه. نسخة المكتبة: يحتفظ رسم بنسخته الخاصة. ويتحقق رسم من الإصدار قبل الفتح.',
    'Details': 'التفاصيل', 'Title': 'العنوان', 'Document number': 'رقم المستند', 'Revision': 'الإصدار', 'Date': 'التاريخ', 'Category': 'التصنيف', 'Discipline': 'التخصص', 'Status': 'الحالة', 'Tags': 'الوسوم', 'Notes': 'ملاحظات', 'comma separated': 'مفصولة بفواصل',
    'Current': 'ساري', 'Superseded': 'ملغى بإصدار أحدث', 'Draft': 'مسودة', 'For review': 'للمراجعة', 'Locate file…': 'تحديد موقع الملف…', 'Point to the file again': 'الإشارة إلى الملف من جديد',
    'Keep a library copy': 'الاحتفاظ بنسخة في المكتبة', 'Rasm keeps its own copy of this revision': 'يحتفظ رسم بنسخته من هذا الإصدار', 'Remove from library': 'إزالة من المكتبة',
    'New project': 'مشروع جديد', 'Rename project': 'إعادة تسمية المشروع', 'Project name': 'اسم المشروع', 'Archive project': 'أرشفة المشروع', 'Bring back from archive': 'إعادته من الأرشيف', 'Hidden from the list, nothing is deleted': 'يُخفى من القائمة ولا يُحذف شيء',
    'Back up this project…': 'نسخ احتياطي لهذا المشروع…', 'References, stamps and library copies in one ZIP': 'المراجع والأختام ونسخ المكتبة في ملف ZIP واحد', 'Import a backup…': 'استيراد نسخة احتياطية…', 'Comes in as a new project; nothing is replaced': 'تُضاف مشروعًا جديدًا ولا يُستبدل شيء',
    'Add to': 'إضافة إلى', 'files': 'ملفات', 'Copy into the library': 'نسخ إلى المكتبة', 'Link (keep the file where it is)': 'ربط (يبقى الملف في مكانه)',
    'A link uses no extra space but breaks if the file is moved. A library copy stays with the project and goes into backups.': 'الربط لا يشغل مساحة إضافية لكنه ينقطع إذا نُقل الملف. أما نسخة المكتبة فتبقى مع المشروع وتدخل في النسخ الاحتياطي.',
    'added to': 'أضيفت إلى', 'Already in this project': 'موجود في هذا المشروع', 'Skip': 'تخطٍّ', 'Add anyway': 'إضافته على أي حال',
    'Reference not found': 'المرجع غير موجود', 'The file is not where it was. It may have been moved, renamed or deleted.': 'الملف ليس في مكانه؛ ربما نُقل أو أعيدت تسميته أو حُذف.',
    'This may be a different revision': 'قد يكون هذا إصدارًا مختلفًا', 'The file has changed since it was added to the library. Check the revision before you rely on it.': 'تغيّر الملف منذ إضافته إلى المكتبة. تحقق من الإصدار قبل الاعتماد عليه.',
    'Locate the right file…': 'تحديد الملف الصحيح…', 'Use this file as the revision': 'اعتماد هذا الملف إصدارًا', 'Open anyway': 'الفتح على أي حال', 'Revision updated. Check the revision number in the details.': 'حُدّث الإصدار. راجع رقم الإصدار في التفاصيل.',
    'Different content': 'محتوى مختلف', 'This file is not the revision that was added to the library.': 'هذا الملف ليس الإصدار الذي أضيف إلى المكتبة.', 'Use it and update the revision': 'استخدامه وتحديث الإصدار', 'Reference relinked': 'أعيد ربط المرجع',
    'Remove from the library?': 'إزالته من المكتبة؟', 'The library copy is deleted. The original file you added from is not touched.': 'تُحذف نسخة المكتبة، ولا يُمس الملف الأصلي الذي أضيف منه.', 'The file itself stays where it is.': 'يبقى الملف نفسه في مكانه.', 'Remove': 'إزالة',
    'The library now keeps its own copy': 'أصبحت المكتبة تحتفظ بنسختها الخاصة', 'The file has changed since it was added; open it and check the revision first.': 'تغيّر الملف منذ إضافته؛ افتحه وتحقق من الإصدار أولًا.',
    'Library backup saved': 'حُفظت النسخة الاحتياطية للمكتبة', 'linked references point to files outside the backup; on another computer use Locate.': 'مراجع مرتبطة تشير إلى ملفات خارج النسخة الاحتياطية؛ استخدم «تحديد موقع الملف» على الحاسوب الآخر.',
    'Backup failed': 'تعذّر النسخ الاحتياطي', 'Import failed': 'تعذّر الاستيراد', 'Imported': 'تم الاستيراد', 'references': 'مراجع', 'stamps': 'أختام', 'imported': 'مستورد', 'linked files are not on this computer: use Locate.': 'ملفات مرتبطة غير موجودة على هذا الحاسوب: استخدم «تحديد موقع الملف».',
    'New group': 'مجموعة جديدة', 'Group name': 'اسم المجموعة', 'Name': 'الاسم', 'Group': 'المجموعة', 'Stamp': 'ختم', 'Picture': 'صورة', 'My stamps': 'أختامي',
    'Stamps are pictures. A copied signature or approval stamp is not a verified digital signature.': 'الأختام صور. والتوقيع أو ختم الاعتماد المنسوخ ليس توقيعًا رقميًا موثقًا.',
    'No stamps yet. Import a stamp picture, or open a PDF and use Extract stamp in the Stamp menu.': 'لا أختام بعد. استورد صورة ختم، أو افتح ملف PDF واستخدم «استخراج ختم» من قائمة الأختام.',
    'Rename stamp': 'إعادة تسمية الختم', 'Move to group': 'نقل إلى مجموعة', 'Delete stamp?': 'حذف الختم؟', 'Delete': 'حذف', 'Rename': 'إعادة تسمية', 'Place on the page': 'وضعه على الصفحة',
    'Search stamps': 'البحث في الأختام', 'Extract stamp from this page…': 'استخراج ختم من هذه الصفحة…', 'Manage stamps…': 'إدارة الأختام…', 'Extract stamp': 'استخراج ختم',
    'Open a PDF first': 'افتح ملف PDF أولًا', 'Drag a box around the stamp on the page (Esc cancels)': 'اسحب مربعًا حول الختم على الصفحة (Esc للإلغاء)', 'Drag a larger box': 'اسحب مربعًا أكبر',
    'Could not capture that part of the page': 'تعذّر التقاط هذا الجزء من الصفحة', 'Make the white background see-through': 'جعل الخلفية البيضاء شفافة', 'Keep stamp': 'الاحتفاظ بالختم',
    'The project library could not be read, so nothing is saved to it for now. Open the Project library again to try again.': 'تعذّرت قراءة مكتبة المشروع، لذا لن يُحفظ فيها شيء حاليًا. افتح مكتبة المشروع مرة أخرى لإعادة المحاولة.',
    'Storage is full — remove a saved signature': 'التخزين ممتلئ — احذف توقيعاً محفوظاً',
    'Taken from the stamp picture itself.': 'أُخذ من صورة الختم نفسها.', 'Snapped to the PDF stamp annotation under your box.': 'ضُبط على حدود تعليق الختم في الملف تحت المربع.', 'Captured from the box you drew. Only what is inside the box is kept.': 'التُقط من المربع الذي رسمته، ولا يُحفظ إلا ما بداخله.',
    'Nothing to keep in that box': 'لا شيء يُحفظ في هذا المربع', 'Stamp kept in': 'حُفظ الختم في', 'Could not save the project library': 'تعذّر حفظ مكتبة المشروع', 'This library was made by a newer version of Rasm. It opens read-only; update Rasm to change it.': 'أُنشئت هذه المكتبة بإصدار أحدث من رسم، فهي تُفتح للقراءة فقط؛ حدّث رسم لتعديلها.',
    'The project library could not be read. A fresh one is used; the old file is kept.': 'تعذّرت قراءة مكتبة المشروع؛ تُستخدم مكتبة جديدة ويُحتفظ بالملف القديم.',
  };
  for (const k in add) if (!(k in AR)) AR[k] = add[k];
})();
