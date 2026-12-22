/* Workspace (brief U-01) and the new internal icon shapes (U-02). Windows and web; phones keep
 * their own docked layout. Loaded after every file that builds toolbar buttons.
 *
 * U-02: icons from the brief's Appendix A (RASM_ICONS, 24x24, 1.6 rounded strokes, currentColor)
 * are mapped to existing commands by command key (tool name, shape kind, button role), never by
 * guessing element ids for new behaviour. The command handlers are untouched. Commands without
 * a brief icon (Sign, Open, Settings, Find, Tools...) keep their familiar symbol.
 *
 * U-01: the markup tool strip can be docked at the top, bottom, left or right edge of the
 * workspace (a flush strip that the drawing never slides under) or left floating as before.
 * Dragging its grip to an edge docks it there. Icon size (compact 16 / standard 20 / large 32)
 * and labels are settings. Everything is remembered and "Reset toolbar" restores the defaults.
 */
'use strict';
const RI = id => '<svg class="ic ri" viewBox="0 0 24 24" aria-hidden="true">' + RASM_ICONS[id] + '</svg>';
/* command -> brief icon id */
const ICON_FOR = {
  tool: { select: 'select', hl: 'highlight', pen: 'freehand', text: 'text-box', edtext: 'edit-text', callout: 'callout', redact: 'redact' },
  shape: { line: 'line', arrow: 'arrow', rect: 'rectangle', ellipse: 'ellipse', polyline: 'polyline', polygon: 'polygon', cloud: 'cloud' },
  button: { '#bShape': 'rectangle', '#bMeas': 'dimension', '#bStamp': 'stamp', '#bUndo': 'undo', '#bRedo': 'redo', '#bPrint': 'print', '#bSave': 'save', '#bZm': 'zoom-out', '#bZp': 'zoom-in', '#bGuide': 'axis-guide', '#openCompare': 'compare-side-by-side' },
  ic: { select: 'select', hl: 'highlight', pen: 'freehand', text: 'text-box', callout: 'callout', meas: 'dimension', stamp: 'stamp', shape: 'rectangle' },
};
function applyIcons() {
  /* the command tables first, so every later redraw (tool switch, shape choice) uses the new shapes */
  for (const [k, id] of Object.entries(ICON_FOR.ic)) if (k in IC) IC[k] = RASM_ICONS[id];
  for (const [k, id] of Object.entries(ICON_FOR.shape)) if (SH[k]) SH[k][1] = RASM_ICONS[id];
  if (TM.hl) TM.hl[1] = RASM_ICONS.highlight;
  const put = (b, id) => {
    if (!b) return;
    const old = b.querySelector('svg.ic');
    const tmp = document.createElement('span'); tmp.innerHTML = RI(id);
    if (old) old.replaceWith(tmp.firstChild); else b.prepend(tmp.firstChild);
    b.dataset.icon = id;
  };
  for (const [t, id] of Object.entries(ICON_FOR.tool)) put(document.querySelector('#mk [data-tool="' + t + '"]'), id);
  for (const [q, id] of Object.entries(ICON_FOR.button)) put($(q), id);
  /* the Shapes button shows the shape in use */
  if (SH[V.tool]) put($('#bShape'), ICON_FOR.shape[V.tool] || 'rectangle');
}
applyIcons();
/* the shapes menu and the highlight menu are drawn from SH/TM, so they already use the new
   shapes; mark those menu icons with the brief stroke as well */
new MutationObserver(() => { for (const s of document.querySelectorAll('#pop svg.ic:not(.ri)')) { const b = s.closest('[data-sh],[data-tm]'); if (b) s.classList.add('ri'); } })
  .observe($('#pop'), { childList: true, subtree: true });

/* ---------- U-01: dock, icon size, labels ---------- */
/* Workspace handoff: a new profile starts with the recommended layout (top, standard, names).
   A profile that used Rasm before keeps what it had (floating, icons only, unless it chose
   otherwise); the recommended layout is one click away (Reset to recommended layout). */
const UI_DEF = { dock: 'top', ics: 'm', labels: true };
const UI_OLD = { dock: 'float', ics: 'm', labels: false };
let UI = { ...UI_DEF };
try {
  const kept = localStorage.getItem('rasm_ui');
  if (kept) Object.assign(UI, JSON.parse(kept));
  else {
    // decided once: a new profile keeps the recommended layout on its next launches too
    if (!FIRST_RUN) UI = { ...UI_OLD };
    localStorage.setItem('rasm_ui', JSON.stringify(UI));
  }
} catch (_) {}
if (!['s', 'm', 'l'].includes(UI.ics)) UI.ics = 'm';
UI.labels = UI.labels === true || UI.labels === 'true';
const DOCKS = ['top', 'bottom', 'left', 'right', 'float'];
if (!DOCKS.includes(UI.dock)) UI.dock = 'float';
function uiSave() { try { localStorage.setItem('rasm_ui', JSON.stringify(UI)); } catch (_) {} }
function uiApply(relay = true) {
  const mk = $('#mk'), main = $('#main');
  document.body.classList.remove('ics-s', 'ics-m', 'ics-l'); document.body.classList.add('ics-' + UI.ics);
  document.body.classList.toggle('mk-labels', !!UI.labels);
  if (TOUCH) { main.dataset.dock = 'float'; return; }
  main.dataset.dock = UI.dock;
  if (UI.dock !== 'float') {
    mk.style.transform = mk.style.bottom = mk.style.left = mk.style.top = '';
    mk.classList.toggle('v', UI.dock === 'left' || UI.dock === 'right');
  } else {
    let v = false; try { v = !!localStorage.mkv; } catch (_) {}
    mk.classList.toggle('v', v);
    try { const q = JSON.parse(localStorage.getItem('mkpos') || 'null'); if (q) { mk.style.transform = 'none'; mk.style.bottom = 'auto'; mk.style.left = q[0] + 'px'; mk.style.top = q[1] + 'px'; requestAnimationFrame(() => window.mkKeep?.()); } } catch (_) {}
  }
  const r = $('#mkRot'); if (r) r.textContent = mk.classList.contains('v') ? '↔' : '↕';
  dockSize();
  if (relay && typeof relayout === 'function') setTimeout(relayout, 0);
}
function dockSize() {
  const mk = $('#mk'), main = $('#main');
  main.style.setProperty('--mkh', mk.offsetHeight + 'px');
  main.style.setProperty('--mkw', mk.offsetWidth + 'px');
}
function setDock(d) { if (!DOCKS.includes(d)) return; UI.dock = d; uiSave(); uiApply(); diag('dock', { d }); }
function uiReset() {
  UI = { ...UI_DEF }; uiSave();
  try { localStorage.removeItem('mkpos'); localStorage.removeItem('mkv'); localStorage.removeItem('mkmin'); } catch (_) {}
  $('#mk').classList.remove('min');
  uiApply();
}
(function () {
  const mk = $('#mk'), gr = $('#mkGrip'), main = $('#main');
  if (window.ResizeObserver) new ResizeObserver(() => { const h = main.style.getPropertyValue('--mkh'), w = main.style.getPropertyValue('--mkw'); dockSize(); if (UI.dock !== 'float' && (h !== main.style.getPropertyValue('--mkh') || w !== main.style.getPropertyValue('--mkw')) && typeof relayout === 'function') relayout(); }).observe(mk);
  if (TOUCH) { uiApply(false); return; }
  /* the turn button: docked, it moves the strip to the neighbouring edge of the other direction */
  const rot = $('#mkRot');
  if (rot) rot.addEventListener('click', e => {
    if (UI.dock === 'float') return;
    e.stopImmediatePropagation();
    setDock({ top: 'left', left: 'top', bottom: 'right', right: 'bottom' }[UI.dock]);
  }, true);
  /* drag the grip: a docked strip comes loose; let go near an edge to dock it there */
  let dragging = false;
  gr.addEventListener('pointerdown', () => {
    dragging = true;
    if (UI.dock !== 'float') {
      const r = mk.getBoundingClientRect(), R = main.getBoundingClientRect();
      UI.dock = 'float'; uiSave(); main.dataset.dock = 'float';
      mk.style.transform = 'none'; mk.style.bottom = 'auto'; mk.style.left = (r.left - R.left) + 'px'; mk.style.top = (r.top - R.top) + 'px';
    }
  }, true);
  gr.addEventListener('pointerup', e => {
    if (!dragging) return; dragging = false;
    const R = main.getBoundingClientRect(), m = 24;
    const d = e.clientY - R.top < m ? 'top' : R.bottom - e.clientY < m ? 'bottom' : e.clientX - R.left < m ? 'left' : R.right - e.clientX < m ? 'right' : null;
    if (d) return setDock(d);
    window.mkKeep?.();
    if (typeof relayout === 'function') relayout();
  });
  gr.addEventListener('dblclick', () => { if (UI.dock !== 'float') setDock('float'); });
  uiApply(false);
})();

/* Settings > Toolbar */
function uiMenu(btn) {
  const opt = (k, v, label) => '<button data-ui="' + k + '" data-v="' + v + '" class="' + (String(UI[k]) === String(v) ? 'on' : '') + '">' + label + '</button>';
  showPop(btn, '<div class="uiMenu"><b>Toolbar position</b><div class="uiRow">' +
    opt('dock', 'top', 'Top') + opt('dock', 'bottom', 'Bottom') + opt('dock', 'left', 'Left') + opt('dock', 'right', 'Right') + opt('dock', 'float', 'Floating') + '</div>' +
    '<b>Icon size</b><div class="uiRow">' + opt('ics', 's', 'Compact') + opt('ics', 'm', 'Standard') + opt('ics', 'l', 'Large') + '</div>' +
    '<b>Labels</b><div class="uiRow">' + opt('labels', 'false', 'Icons only') + opt('labels', 'true', 'Icons and names') + '</div>' +
    '<button data-ui="reset" class="uiReset">Reset to recommended layout</button><small>You can also drag the toolbar by its grip to any edge.</small></div>');
}
document.addEventListener('click', e => {
  const b = e.target.closest('#pop [data-ui]'); if (!b) return;
  e.stopImmediatePropagation(); e.preventDefault();
  const k = b.dataset.ui;
  if (k === 'reset') uiReset();
  else if (k === 'dock') setDock(b.dataset.v);
  else { UI[k] = k === 'labels' ? b.dataset.v === 'true' : b.dataset.v; uiSave(); uiApply(); }
  if (k !== 'reset') { for (const x of document.querySelectorAll('#pop [data-ui="' + k + '"]')) x.classList.toggle('on', x === b); }
  else hidePop();
}, true);
document.addEventListener('click', e => {
  const b = e.target.closest('#pop [data-set="ui"]'); if (!b) return;
  e.stopImmediatePropagation(); uiMenu($('#bSet'));
}, true);
(function () {
  const s = $('#bSet'); if (!s || TOUCH) return;
  const old = s.onclick;
  s.onclick = ev => {
    old.call(s, ev);
    const p = $('#pop'); if (p.hidden || p.querySelector('[data-set="ui"]')) return;
    const b = document.createElement('button'); b.dataset.set = 'ui';
    b.innerHTML = '<b>Toolbar</b><small>Position, icon size and labels</small>';
    const d = p.querySelector('[data-set="diag"]'); d ? d.before(b) : p.appendChild(b);
  };
})();

(function () {
  const add = {
    'Toolbar': 'شريط الأدوات', 'Position, icon size and labels': 'الموضع وحجم الأيقونات والأسماء', 'Toolbar position': 'موضع شريط الأدوات',
    'Top': 'أعلى', 'Bottom': 'أسفل', 'Left': 'يسار', 'Right': 'يمين', 'Floating': 'عائم', 'Icon size': 'حجم الأيقونات', 'Compact': 'مدمج', 'Standard': 'عادي', 'Large': 'كبير',
    'Labels': 'الأسماء', 'Icons only': 'أيقونات فقط', 'Icons and names': 'أيقونات وأسماء', 'Reset toolbar': 'إعادة شريط الأدوات للوضع الافتراضي',
    'You can also drag the toolbar by its grip to any edge.': 'يمكنك أيضًا سحب الشريط من مقبضه إلى أي حافة.',
    'Safer files: a file that cannot be opened or saved is reported plainly with Locate and Retry, never a false Saved, and closing asks Save, Don\'t save or Cancel.': 'ملفات أكثر أمانًا: كل ملف يتعذر فتحه أو حفظه يُبلَّغ عنه بوضوح مع «تحديد موقع الملف» و«إعادة المحاولة»، فلا تظهر «تم الحفظ» كذبًا، ويسألك الإغلاق: حفظ أم عدم الحفظ أم إلغاء.',
    'Compare drawings: zoom, pan, sync, two-point alignment, a difference view, and the axis guide inside the comparison.': 'مقارنة المخططات: تكبير وإزاحة ومزامنة، ومحاذاة بنقطتين، وعرض للفرق، والمحور الإرشادي داخل المقارنة.',
    'Drawing tools: polyline and polygon with fill and hatch, editable measurement points, black or white redaction.': 'أدوات الرسم: خط متعدد ومضلع مع تعبئة وتظليل، ونقاط قياس قابلة للتعديل، وتنقيح بالأسود أو الأبيض.',
    'Page views (single, continuous, two pages), an axis guide, direct save for tools, and a toolbar you can dock on any edge.': 'أوضاع عرض الصفحات (صفحة واحدة، متصل، صفحتان)، ومحور إرشادي، وحفظ مباشر للأدوات، وشريط أدوات يُثبَّت على أي حافة.',
    'Project library for codes, specifications, contracts and drawings, kept per project, with your stamps.': 'مكتبة مراجع للأكواد والمواصفات والعقود والمخططات، منفصلة لكل مشروع، ومعها أختامك.',
  };
  for (const k in add) if (!(k in AR)) AR[k] = add[k];
})();
