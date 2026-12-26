/* Compare drawings, enhanced viewer (brief C-01), with the Axis Guide inside it (G-02).
 * Windows app only (the button and dialog are removed on phones and in the web app).
 *
 * Coordinates (RC3.2 CMP-02). Each sheet lives in its own page space: PDF points with the origin
 * at the top left, page rotation already applied (pdf.js viewport at scale 1). Both sheets are
 * placed in one common scene by their own layer transform, and the scene is shown through the
 * view of the pane:
 *   screen = View · Layer_i · page_i
 * View (V) = zoom + pan of a pane (shared by both panes while "Sync" is on in Side by side).
 * Layer_i (L) = move, turn (about the sheet's centre) and, only when explicitly allowed, scale,
 * one for the Original and one for the Revised. "Both" changes V only, so the relative alignment
 * never changes; "Original" / "Revised" change only that layer, in scene units (points), so the
 * other drawing stays where it is. Wheel, pinch and zoom buttons change V only; layer scale is
 * changed only by the explicit alignment controls.
 *
 * Session (CMP-01). What the user chose (the file references, pages, mode, view, alignment,
 * guide, layer selection, opacity, sync) is the session and survives closing the dialog. The
 * heavy part (PDF documents, pictures, render tasks, timers) is released on close and rebuilt on
 * reopening, from the same file (checked by SHA-256: a changed or missing file is reported with
 * Retry / Change file, never silently replaced) or from the snapshot taken by "Use open file".
 * Every load gets its generation before anything asynchronous starts, so a late read or render
 * of a closed, replaced or reset session can never touch the current one. The file controls are
 * drawn from that state only (renderFiles), never from separate CSS flags.
 *
 * Rendering. Each sheet is drawn once as a whole-sheet picture (longest side 2000 px) that
 * moves instantly with pan, zoom and layer moves (CSS transform). That picture is only a stand-in:
 * made smaller by the browser it loses the thin lines of a drawing, made larger it is blurred. So a
 * moment after the zoom stops, the sheet is drawn again for the exact pixels of the screen, larger
 * or smaller (see "exact pictures"), and that picture is kept while the view only moves. The
 * difference has its own exact picture in the same way. Nothing is ever written into
 * either PDF: alignment, guide and difference are view state of this dialog only.
 *
 * Comments. The marks of a file open in a tab are drawn over its sheet, unsaved ones too, straight
 * from the tab. A comment made here (cloud, text, callout, highlight) is an ordinary mark of the file
 * it is drawn on, Original or Revised: it is added with addAnn() to that file's tab, which is brought
 * on screen behind this dialog (a file from the computer is opened in a tab first), so undo, the
 * recovery copy and Save work as for any other mark, and a PDF changes only when the user saves.
 */
'use strict';
(() => {
  if (!WINDOWS) { $('#openCompare')?.remove(); $('#compareDialog')?.remove(); return; }
  const dialog = $('#compareDialog'), sheets = $('#reviewSheets'), status = $('#reviewStatus');
  const T = s => {
    if (LANG !== 'ar' || !s) return s;
    if (AR[s]) return AR[s];
    for (const [re, fn] of ARP) { const m = s.match(re); if (m) return typeof fn === 'function' ? fn(...m) : s.replace(re, fn); }
    return s;
  };
  const TAURI = !!window.__TAURI__;
  const BASE_PX = 2000, NAMES = ['Original', 'Revised'], GCOL = ['#e11d48', '#2563eb'];
  const EXPAND = '<path d="M9 3H3V9M15 3H21V9M21 15V21H15M9 21H3V15M3 3L9 9M21 3L15 9M21 21L15 15M3 21L9 15"/>';
  const SHRINK = '<path d="M3 9H9V3M21 9H15V3M15 21V15H21M9 21V15H3M9 9L3 3M15 9L21 3M15 15L21 21M9 15L3 21"/>';
  const EYE = '<path d="M2 12C5 6.5 8.5 4.5 12 4.5S19 6.5 22 12C19 17.5 15.5 19.5 12 19.5S5 17.5 2 12Z"/><circle cx="12" cy="12" r="3"/>';
  const DPR = () => Math.max(1, window.devicePixelRatio || 1);
  const mk = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };
  const sides = ['original', 'revised'].map((name, i) => {
    const layer = mk('div', 'cmpLayer'); layer.dataset.side = i;
    const base = mk('canvas', 'base'); base.width = 0; base.height = 0; layer.append(base);
    /* st: empty | loading | ok | error | changed | idle (chosen, released on close, not loaded yet) */
    return { i, file: $('#' + name + 'File'), page: $('#' + name + 'Page'), doc: null, version: 0, rev: 0, pg: null, w: 0, h: 0, b: 1, base, detail: null, layer, task: null, dtask: null, name: '', last: 1, n: 0, desc: null, st: 'empty', err: '' };
  });
  const views = [{ k: 1, x: 0, y: 0 }, { k: 1, x: 0, y: 0 }];
  const lay = () => ({ dx: 0, dy: 0, rot: 0, sc: 1, lock: false });
  const C = { mode: 'pair', full: false, sync: true, fit: 'p', fitted: true, L: [lay(), lay()], how: 'none', layer: 'both', solo: null, act: 0, allowScale: false, pick: null, pickFrom: null, panes: [], diff: null, drag: null, filesOpen: true, gen: 0 };
  const G = { on: false, mode: 'shared', g: [null, null], lock: false, sel: 0 };
  const renders = new Set();
  const kill = d => { try { const r = typeof d?.destroy === 'function' ? d.destroy() : d?.loadingTask?.destroy?.(); r?.catch?.(() => {}); } catch (_) {} };
  const moved = a => a.dx !== 0 || a.dy !== 0 || a.rot !== 0 || a.sc !== 1;
  let detailT = 0, diffT = 0, diffRev = 0;
  const diffTasks = [];
  /* comments: the tool in hand, whether marks are shown, the tabs commented on in order (Undo goes
     back only over those, `redo` holds what it took back), comments on their way into their tab, the
     shape being drawn, the selected comment (side and id) and the text being typed */
  const N = { tool: null, show: true, done: [], redo: [], wait: [], sel: null, click: null, q: Promise.resolve(), op: null, ed: null, gen: 0 };

  /* ---------- toolbar and panels ---------- */
  const bar = $('#cmpBar');
  $('#compareMode').insertAdjacentHTML('afterend',
    '<span id="cmpLayers" role="radiogroup" aria-label="Move" hidden><span class="cmpLL">Move</span>' +
    '<button type="button" role="radio" data-l="both" title="Pan and zoom both drawings together; their alignment stays">Both</button>' +
    '<button type="button" role="radio" data-l="o" title="Drag or use the arrow keys to move only the Original"><i class="cmpDot t0"></i>Original<span class="cmpLk">' + icon(RASM_ICONS['lock-guide']) + '</span></button>' +
    '<button type="button" role="radio" data-l="r" title="Drag or use the arrow keys to move only the Revised"><i class="cmpDot t1"></i>Revised<span class="cmpLk">' + icon(RASM_ICONS['lock-guide']) + '</span></button></span>');
  bar.insertAdjacentHTML('beforeend',
    '<span class="cmpGrp"><button type="button" id="cmpOut" class="ib" title="Zoom out (−)">' + icon(RASM_ICONS['zoom-out']) + '</button>' +
    '<button type="button" id="cmpZv" aria-haspopup="menu" title="Choose a zoom level">100%</button><button type="button" id="cmpIn" class="ib" title="Zoom in (+)">' + icon(RASM_ICONS['zoom-in']) + '</button>' +
    '<button type="button" id="cmpFitP" class="ib" title="Fit page (0)">' + icon(RASM_ICONS['fit-page']) + '</button>' +
    '<button type="button" id="cmpFitW" class="ib" title="Fit width">' + icon(RASM_ICONS['fit-width']) + '</button>' +
    '<button type="button" id="cmpReset" title="Fit both drawings in the window; alignment is kept">Reset view</button></span>' +
    '<span class="cmpGrp"><button type="button" id="cmpPrev" class="ib" title="Previous page (Page Up)">‹</button><span id="cmpPgs"></span>' +
    '<button type="button" id="cmpNext" class="ib" title="Next page (Page Down)">›</button></span>' +
    '<span class="cmpGrp" id="cmpNotes" role="group" aria-label="Comment on the drawings">' +
    '<button type="button" class="ib" data-note="cloud" aria-pressed="false" title="Cloud: drag around the change">' + icon(RASM_ICONS.cloud) + '</button>' +
    '<button type="button" class="ib" data-note="text" aria-pressed="false" title="Text: click where it goes">' + icon(RASM_ICONS['text-box']) + '</button>' +
    '<button type="button" class="ib" data-note="callout" aria-pressed="false" title="Comment with an arrow: drag from the spot to where the text goes">' + icon(RASM_ICONS.callout) + '</button>' +
    '<button type="button" class="ib" data-note="hl" aria-pressed="false" title="Highlight: drag over an area">' + icon(IC.hl) + '</button>' +
    '<button type="button" class="ib" id="cmpUndo" title="Undo the last comment made here (Ctrl+Z)" disabled>' + icon(RASM_ICONS.undo) + '</button>' +
    '<button type="button" id="cmpShow" aria-pressed="true" title="Show or hide the comments of both files">' + icon(EYE) + '<span>Comments</span></button></span>' +
    '<label class="cmpChk" id="cmpSyncL" title="Pan, zoom and page changes move both drawings together"><input type="checkbox" id="cmpSync" checked> Sync</label>' +
    '<button type="button" id="cmpAlignB" aria-pressed="false">' + icon(RASM_ICONS['compare-align']) + '<span>Align</span></button>' +
    '<button type="button" id="cmpGuideB" aria-pressed="false">' + icon(RASM_ICONS['axis-guide']) + '<span>Guide</span></button>' +
    '<button type="button" id="cmpFilesB" aria-pressed="false" aria-expanded="true" aria-controls="cmpFiles" hidden>' + icon(RASM_ICONS['compare-side-by-side']) + '<span>Files</span></button>' +
    '<button type="button" id="cmpSwap" title="Original becomes Revised, and Revised becomes Original" hidden>⇄ <span>Swap</span></button>' +
    '<button type="button" id="cmpFull" aria-pressed="false" title="Full screen">' + icon(EXPAND) + '<span>Full screen</span></button>');
  const alignP = $('#cmpAlign'), guideP = $('#cmpGuide');
  alignP.innerHTML = '<b id="alHead">Align Revised to Original</b>' +
    '<label>Move X <input id="alX" type="number" step="any" value="0"> pt</label><label>Y <input id="alY" type="number" step="any" value="0"> pt</label>' +
    '<label>Turn <input id="alR" type="number" step="0.05" value="0"> °</label><label id="alSL" hidden>Scale <input id="alS" type="number" step="0.001" min="0.01" max="100" value="1"></label>' +
    '<button type="button" id="alPick">Align by 2 points</button>' +
    '<label class="cmpChk"><input type="checkbox" id="alScale"> Allow scale</label>' +
    '<label class="cmpChk"><input type="checkbox" id="alLock0"> Lock Original</label>' +
    '<label class="cmpChk"><input type="checkbox" id="alLock1"> Lock Revised</label>' +
    '<button type="button" id="alReset">Reset this layer</button><button type="button" id="alResetAll">Reset all alignment</button>' +
    '<small id="alNote">Alignment changes only this view. Neither PDF is changed. Arrow keys move the selected drawing by 1 pt (Shift: 10), [ and ] turn it by 0.1°.</small>';
  guideP.innerHTML = '<label class="cmpChk"><input type="checkbox" id="cgOn"> Show guide</label>' +
    '<select id="cgMode" aria-label="Guide placement"><option value="shared">Same guide on both (follows alignment)</option><option value="own">Separate guide on each drawing</option></select>' +
    '<label>Angle <input id="cgA" type="number" step="0.1" value="0" aria-label="Guide angle in degrees"> °</label>' +
    '<label class="cmpChk">' + icon(RASM_ICONS['lock-guide']) + '<input type="checkbox" id="cgLock"> Lock</label>' +
    '<button type="button" id="cgReset">Reset guide</button><small id="cgInfo"></small>';

  /* ---------- file controls: one row per drawing, drawn from the session state ---------- */
  const files = dialog.querySelector('.reviewFiles'); files.id = 'cmpFiles';
  const pageInputs = sides.map(s => s.page), fileInputs = sides.map(s => s.file);
  files.replaceChildren();
  sides.forEach((s, i) => {
    const row = mk('div', 'cmpFrow'); row.dataset.side = i;
    row.innerHTML = '<span class="cmpTag t' + i + '">' + NAMES[i] + '</span><span class="cmpFname"></span>' +
      '<span class="cmpPg"><span class="cmpPgL">Page</span><span class="cmpPgI"></span><span class="cmpCnt"></span></span>' +
      '<button type="button" class="cmpPick" data-side="' + i + '"></button>' +
      '<button type="button" class="cmpRetry" data-side="' + i + '" hidden>Retry</button>' +
      '<button type="button" class="cmpAccept" data-side="' + i + '" hidden>Use the new version</button>' +
      '<span class="cmpFerr" role="alert"></span>';
    row.querySelector('.cmpPgI').append(pageInputs[i]);
    fileInputs[i].hidden = true; fileInputs[i].tabIndex = -1; row.append(fileInputs[i]);
    files.append(row);
  });
  files.insertAdjacentHTML('beforeend', '<div class="cmpFfoot"><button type="button" id="cmpNew" title="Clear both files, the alignment and the guide">New comparison</button></div>');
  function renderFiles() {
    if (sides.some(s => s.st === 'error' || s.st === 'changed') && status.dataset.k === 'Reopening the comparison…') { status.dataset.k = ''; status.textContent = ''; }
    const both = sides.every(s => s.st === 'ok'), open = !both || C.filesOpen;
    dialog.classList.toggle('cmpFilesSet', both); dialog.classList.toggle('cmpFilesOpen', open); dialog.classList.toggle('cmpFold', !open);
    const fb = $('#cmpFilesB');
    fb.hidden = !both; fb.setAttribute('aria-expanded', String(open)); fb.setAttribute('aria-pressed', String(both && open));
    fb.title = T(open ? 'Hide the file choices' : 'Show the file choices');
    for (const s of sides) {
      const row = files.querySelector('.cmpFrow[data-side="' + s.i + '"]');
      const nm = row.querySelector('.cmpFname'), pick = row.querySelector('.cmpPick');
      nm.textContent = s.name || T('No file selected'); nm.title = s.name || ''; nm.classList.toggle('none', !s.name);
      row.querySelector('.cmpCnt').textContent = s.n ? '/ ' + s.n : '';
      row.querySelector('.cmpPg').hidden = !s.n;
      pick.textContent = T(s.desc ? 'Change file' : 'Select ' + NAMES[s.i] + ' PDF');
      pick.setAttribute('aria-label', T(s.desc ? 'Change the ' + NAMES[s.i] + ' file' : 'Select ' + NAMES[s.i] + ' PDF'));
      pick.classList.toggle('pri', !s.desc);
      if (TABS.length) { pick.append(' ▾'); pick.setAttribute('aria-haspopup', 'menu'); } else pick.removeAttribute('aria-haspopup');
      row.querySelector('.cmpRetry').hidden = !(s.st === 'error' && s.desc && s.desc.kind !== 'open');
      row.querySelector('.cmpAccept').hidden = s.st !== 'changed';
      row.querySelector('.cmpFerr').textContent = s.st === 'loading' ? T('Opening…') : s.err;
      row.classList.toggle('bad', s.st === 'error' || s.st === 'changed');
    }
    $('#cmpNew').hidden = !sides.some(s => s.desc); $('#cmpSwap').hidden = !both;
  }

  /* ---------- geometry ---------- */
  const viewOf = p => (C.sync ? views[0] : views[p]);
  /* in Side by side one drawing can fill the whole width (solo); the toolbar acts on the drawing
     shown alone, else on the last one touched when the two move separately */
  const solo = () => (C.mode === 'pair' ? C.solo : null);
  const main = () => solo() ?? (C.mode === 'pair' && !C.sync ? C.act : 0);
  const Vm = v => new DOMMatrix([v.k, 0, 0, v.k, v.x, v.y]);
  function Lm(i) {
    const a = C.L[i], s = sides[i], cx = s.w / 2, cy = s.h / 2;
    return new DOMMatrix().translate(a.dx + cx, a.dy + cy).rotate(a.rot).scale(a.sc).translate(-cx, -cy);
  }
  const paneOf = s => (C.mode === 'pair' ? s.i : 0);
  const Mside = (s, p) => Vm(viewOf(p)).multiply(Lm(s.i));
  /* the box (in scene units) that a sheet occupies */
  function boxOf(s) {
    const m = Lm(s.i), pts = [[0, 0], [s.w, 0], [0, s.h], [s.w, s.h]].map(([x, y]) => m.transformPoint({ x, y }));
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y), x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  function unionBox(list) {
    const bs = list.filter(s => s.w).map(boxOf); if (!bs.length) return null;
    const x = Math.min(...bs.map(b => b.x)), y = Math.min(...bs.map(b => b.y));
    return { x, y, w: Math.max(...bs.map(b => b.x + b.w)) - x, h: Math.max(...bs.map(b => b.y + b.h)) - y };
  }
  const local = (pane, e) => { const r = pane.getBoundingClientRect(); return { x: e.clientX - r.left - pane.clientLeft, y: e.clientY - r.top - pane.clientTop }; };
  /* the drawing the alignment controls act on: the selected layer, or the Revised with Both */
  let shown = false; // from opening until everything is put away
  const tgt = () => (C.layer === 'o' ? 0 : 1);

  /* ---------- panes ---------- */
  function layout() {
    N.ed?.(true); N.op = null; N.sel = null;
    const n = C.mode === 'pair' ? 2 : 1;
    sheets.className = 'cmp-' + C.mode; sheets.classList.toggle('overlay', C.mode !== 'pair');
    for (const s of sides) { s.layer.remove(); dropDetail(s); }
    C.diff?.remove(); dropDiffPic();
    C.panes = [];
    const panes = [];
    for (let p = 0; p < n; p++) {
      const pane = mk('div', 'cmpPane'); pane.dataset.p = p; pane.tabIndex = -1;
      const lab = mk('div', 'cmpLab');
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); g.setAttribute('class', 'cmpG');
      const m = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); m.setAttribute('class', 'cmpM'); m.setAttribute('aria-hidden', 'true');
      pane.append(lab, m, g);
      if (n === 2) {
        const t = mk('div', 'cmpTools');
        t.innerHTML = '<button type="button" data-z="0.8" title="Zoom out (−)">' + icon(RASM_ICONS['zoom-out']) + '</button><button type="button" data-z="1.25" title="Zoom in (+)">' + icon(RASM_ICONS['zoom-in']) + '</button><button type="button" data-solo></button>';
        pane.append(t);
      }
      panes.push(pane); C.panes.push(pane);
    }
    if (C.mode === 'pair') { panes[0].insertBefore(sides[0].layer, panes[0].firstChild); panes[1].insertBefore(sides[1].layer, panes[1].firstChild); }
    else if (C.mode === 'overlay') panes[0].insertBefore(sides[1].layer, panes[0].firstChild), panes[0].insertBefore(sides[0].layer, panes[0].firstChild);
    else { if (!C.diff) C.diff = mk('canvas', 'diff'); panes[0].insertBefore(C.diff, panes[0].firstChild); }
    sheets.replaceChildren(...panes); soloUI();
    $('#opacityLabel').hidden = C.mode !== 'overlay';
    $('#cmpLegend').hidden = C.mode !== 'diff';
    $('#cmpSyncL').title = T(C.mode === 'pair' ? 'Pan, zoom and page changes move both drawings together' : 'Page changes move both drawings together');
    if ($('#compareMode').value !== C.mode) $('#compareMode').value = C.mode;
    layerUI(); opacity(); labels(); drawMarks();
    if (C.fitted) fit(); else place();
    if (C.mode === 'diff') diffSoon(0);
  }
  function labels() {
    const pg = s => s.doc ? ' · ' + T('page') + ' ' + s.page.value + (s.name ? ' · ' + s.name : '') + (s.task ? ' · ' + T('Drawing…') : '') : '';
    C.panes.forEach((pane, p) => {
      const lab = pane.querySelector('.cmpLab');
      if (C.mode === 'pair') { lab.innerHTML = '<span class="cmpTag t' + p + '"></span>'; lab.firstChild.textContent = T(NAMES[p]); lab.append(pg(sides[p])); }
      else if (C.mode === 'overlay') { lab.innerHTML = '<span class="cmpTag t0"></span> + <span class="cmpTag t1"></span>'; lab.children[0].textContent = T('Original') + pg(sides[0]); lab.children[1].textContent = T('Revised') + pg(sides[1]) + ' · ' + $('#reviewOpacity').value + '%'; }
      else { lab.textContent = T('Difference'); }
    });
  }
  function soloUI() {
    const one = solo();
    sheets.classList.toggle('solo', one !== null); sheets.classList.toggle('free', !C.sync);
    C.panes.forEach((pane, p) => {
      pane.hidden = one !== null && one !== p;
      const b = pane.querySelector('[data-solo]'); if (!b) return;
      b.innerHTML = icon(one === null ? EXPAND : SHRINK); b.setAttribute('aria-pressed', String(one !== null));
      b.title = T(one === null ? 'Show only this drawing, larger' : 'Show both drawings'); b.setAttribute('aria-label', b.title);
    });
  }
  function setSolo(p) {
    if (C.pick) return; // the two-point alignment needs both drawings
    C.solo = p; soloUI();
    if (C.fitted) fit(); else place();
  }
  function opacity() { sides[1].layer.style.opacity = C.mode === 'overlay' ? $('#reviewOpacity').valueAsNumber / 100 : ''; }
  function dropTask(s) { s.dtask?.cancel(); s.dtask = null; s.dwant = null; }
  function dropDetail(s) { dropTask(s); s.detail?.remove(); s.detail = null; dropDiffPic(); }
  function dropDiffPic() { ++diffRev; for (const t of diffTasks.splice(0)) t.cancel(); C.diffWant = null; C.diffPic?.remove(); C.diffPic = null; }
  /* the Both / Original / Revised selector: shown in Overlay and Difference, state in text + aria */
  function layerUI() {
    const box = $('#cmpLayers'); box.hidden = C.mode === 'pair';
    const id = { both: 'both', o: 'o', r: 'r' };
    for (const b of box.querySelectorAll('button')) {
      const on = b.dataset.l === id[C.layer], i = b.dataset.l === 'o' ? 0 : b.dataset.l === 'r' ? 1 : -1;
      b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1;
      const lk = i >= 0 && C.L[i].lock; b.classList.toggle('locked', lk);
      if (i >= 0) b.title = T(lk ? NAMES[i] + ' is locked: it cannot be moved until you unlock it under Align' : 'Drag or use the arrow keys to move only the ' + NAMES[i]);
    }
    sheets.dataset.layer = C.mode === 'pair' ? '' : C.layer;
    alignInputs();
  }

  function place() {
    for (const s of sides) {
      if (!s.w || !s.layer.isConnected) continue;
      s.base.style.transform = Mside(s, paneOf(s)).scale(1 / s.b).toString();
    }
    if (C.mode === 'diff' && C.diff && C.diffBox) { const d = C.diffBox; C.diff.style.transform = Vm(viewOf(0)).scale(1 / d.r).translate(d.x0, d.y0).scale(1 / d.k).toString(); }
    for (const s of sides) if (s.detail) putPic(s.detail, Mside(s, paneOf(s)));
    if (C.diffPic) putPic(C.diffPic, Vm(viewOf(0)));
    const k = viewOf(main()).k;
    $('#cmpZv').textContent = Math.round(k * 100 / (96 / 72)) + '%';
    placeMarks(); drawGuides(); scheduleDetail();
  }
  /* fit: the view (never the alignment) so that both drawings, as aligned, are in the window */
  function fit(kind) {
    if (kind) C.fit = kind;
    C.fitted = true;
    const n = C.mode === 'pair' && !C.sync ? 2 : 1;
    for (let p = 0; p < n; p++) {
      const b = n === 2 ? unionBox([sides[p]]) : unionBox(sides);
      const pane = C.panes[n === 2 ? p : main()]; if (!b || !pane) continue;
      const W = pane.clientWidth, H = pane.clientHeight; if (!W || !H) continue;
      const v = views[p];
      v.k = Math.max(0.01, C.fit === 'w' ? (W - 16) / b.w : Math.min((W - 16) / b.w, (H - 16) / b.h));
      v.x = (W - b.w * v.k) / 2 - b.x * v.k;
      v.y = (C.fit === 'w' ? 8 : (H - b.h * v.k) / 2) - b.y * v.k;
    }
    place();
  }
  function zoomAt(f, p, pt) {
    const pane = C.panes[p]; if (!pane) return;
    const v = viewOf(p), c = pt || { x: pane.clientWidth / 2, y: pane.clientHeight / 2 };
    const k = Math.min(64, Math.max(0.01, v.k * f)); f = k / v.k;
    v.x = c.x - (c.x - v.x) * f; v.y = c.y - (c.y - v.y) * f; v.k = k;
    C.fitted = false; place();
  }

  /* ---------- rendering ---------- */
  async function drawSide(s) {
    s.task?.cancel(); s.task = null; dropDetail(s);
    const v = ++s.rev;
    if (N.ed?.side === s.i) N.ed(true);
    if (N.op?.s === s) N.op = null;
    if (N.sel?.s === s) N.sel = null;
    s.pg = null; drawMarks();
    if (!s.doc) return;
    if (!s.page.checkValidity() || !s.page.value) { status.textContent = T('Check the page number'); return; }
    try {
      const pg = await s.doc.getPage(s.page.valueAsNumber); if (v !== s.rev) return;
      /* comments inside the file itself are hidden by drawing the page without its annotations;
         a page with form fields keeps them, because its filled-in values are annotations too */
      s.am = N.show || (await pg.getAnnotations()).some(a => a.subtype === 'Widget') ? 1 : 0; if (v !== s.rev) return;
      const one = pg.getViewport({ scale: 1 });
      s.w = one.width; s.h = one.height;
      s.b = Math.min(4, BASE_PX / Math.max(s.w, s.h));
      const vp = pg.getViewport({ scale: s.b });
      s.base.width = Math.ceil(vp.width); s.base.height = Math.ceil(vp.height);
      const task = pg.render({ canvasContext: s.base.getContext('2d'), viewport: vp, annotationMode: s.am });
      s.task = task; renders.add(task);
      /* a heavy sheet takes seconds: it is in its place and seen while it is being drawn */
      labels(); if (C.fitted) fit(); else place();
      try { await task.promise; } finally { renders.delete(task); if (s.task === task) s.task = null; }
      if (v !== s.rev) return;
      s.pg = pg; s.last = s.page.valueAsNumber; pagesUI();
      if (sides.every(x => x.pg)) { if (/^(Choose two PDF files|Reopening the comparison…)$/.test(status.dataset.k || '')) say(''); }
      labels(); drawMarks();
      if (C.fitted) fit(); else place();
      if (C.mode === 'diff') diffSoon(0);
    } catch (e) {
      if (v === s.rev && !/cancel/i.test(String(e?.name) + String(e?.message))) say(String(e.message || e), true);
    }
  }
  /* ---------- pages ---------- */
  const wantOf = s => s.want ?? s.last;
  function pagesUI() {
    const list = C.sync || C.mode !== 'pair' ? sides : [sides[main()]], on = sides.some(s => s.doc);
    $('#cmpPgs').textContent = on ? list.map(s => (s.doc ? s.page.value + '/' + s.n : '–')).join(' · ') : '';
    $('#cmpPrev').disabled = !canStep(-1); $('#cmpNext').disabled = !canStep(1);
  }
  const stepSides = () => (C.sync ? sides : [sides[main()]]).filter(s => s.doc);
  const canStep = d => stepSides().some(s => wantOf(s) + d >= 1 && wantOf(s) + d <= s.n);
  /* `want` is the page a drawing would be on if it had that many: when one file is shorter it
     waits on its last page, and turning back keeps the same pairs of pages */
  function showPage(s, want) {
    s.want = want;
    const n = Math.min(s.n, Math.max(1, want));
    if (n !== +s.page.value || !s.pg) { s.page.value = n; drawSide(s); }
  }
  function step(d) { if (!canStep(d)) return; for (const s of stepSides()) showPage(s, wantOf(s) + d); pagesUI(); }

  function say(k, raw) { status.dataset.k = raw ? '' : k; status.textContent = raw ? k : T(k); }
  /* ---------- exact pictures: the sheets drawn for the pixels of the screen ---------- */
  /* A picture is a canvas with cv.M, the matrix from page units (for the difference: scene units) to
     its pixels. The whole sheet is drawn when that is not too large, so moving the view needs nothing
     new; else the part in the window with some room around it. */
  const PIC_MAX = 16e6, PIC_SIDE = 8192;
  const corners = (M, x0, y0, x1, y1) => {
    const q = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => M.transformPoint({ x, y })), xs = q.map(o => o.x), ys = q.map(o => o.y);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };
  const sameTurn = (A, B) => { const e = 1e-6 * Math.hypot(B.a, B.b); return ['a', 'b', 'c', 'd'].every(k => Math.abs(A[k] - B[k]) <= e); };
  /* shows a picture where the view is now; without a change of zoom it stays on whole pixels */
  function putPic(cv, M) {
    const d = DPR(), N = new DOMMatrix().scale(d).multiply(M), T = N.multiply(cv.M.inverse());
    if (sameTurn(cv.M, N)) { T.a = T.d = 1; T.b = T.c = 0; T.e = Math.round(T.e); T.f = Math.round(T.f); }
    cv.style.transform = new DOMMatrix().scale(1 / d).multiply(T).toString();
  }
  /* the picture needed for matrix M and a sheet with box b in a pane: { M, w, h }, or null if nothing
     of the sheet can be seen */
  function picWant(M, b, pane, max) {
    const d = DPR(), W = pane.clientWidth * d, H = pane.clientHeight * d; if (!W || !H) return null;
    const N = new DOMMatrix().scale(d).multiply(M), [x0, y0, x1, y1] = corners(N, ...b).map((v, i) => (i < 2 ? Math.floor(v) : Math.ceil(v)));
    const see = [Math.max(x0, 0), Math.max(y0, 0), Math.min(x1, W), Math.min(y1, H)]; if (see[2] <= see[0] || see[3] <= see[1]) return null;
    let box = [x0, y0, x1, y1];
    if ((x1 - x0) * (y1 - y0) > max || x1 - x0 > PIC_SIDE || y1 - y0 > PIC_SIDE) {
      const m = W * H * 2.25 <= max && Math.max(W, H) * 1.5 <= PIC_SIDE ? 0.25 : 0;
      box = [Math.max(x0, Math.floor(-W * m)), Math.max(y0, Math.floor(-H * m)), Math.min(x1, Math.ceil(W * (1 + m))), Math.min(y1, Math.ceil(H * (1 + m)))];
    }
    return { N, see, M: new DOMMatrix().translate(-box[0], -box[1]).multiply(N), w: box[2] - box[0], h: box[3] - box[1] };
  }
  /* does a picture (made or being made) already show all that `want` needs? */
  function picFits(pic, want) {
    if (!pic || !sameTurn(pic.M, want.N)) return false;
    const T = want.N.multiply(pic.M.inverse()), w = pic.w ?? pic.width, h = pic.h ?? pic.height;
    return T.e <= want.see[0] + 1 && T.f <= want.see[1] + 1 && T.e + w >= want.see[2] - 1 && T.f + h >= want.see[3] - 1;
  }
  /* draws a sheet into a canvas, on its own white page, so nothing below shines through the lines */
  function drawPic(s, want) {
    const cv = mk('canvas'); cv.width = want.w; cv.height = want.h; cv.M = want.M;
    const x = cv.getContext('2d'), m = want.M, t = [m.a, m.b, m.c, m.d, m.e, m.f];
    x.setTransform(...t); x.fillStyle = '#fff'; x.fillRect(0, 0, s.w, s.h); x.setTransform(1, 0, 0, 1, 0, 0);
    const task = s.pg.render({ canvasContext: x, viewport: s.pg.getViewport({ scale: 1 }), transform: t, background: 'rgba(0,0,0,0)', annotationMode: s.am });
    renders.add(task);
    return { cv, task, done: task.promise.then(() => true, () => false).finally(() => renders.delete(task)) };
  }
  function scheduleDetail() { clearTimeout(detailT); detailT = setTimeout(renderDetails, 150); }
  function renderDetails() { if (!dialog.open) return; if (C.mode === 'diff') diffDetail(); else for (const s of sides) sideDetail(s); }
  async function sideDetail(s) {
    const pane = s.pg && s.layer.isConnected && C.panes[paneOf(s)]; if (!pane) return;
    const want = picWant(Mside(s, paneOf(s)), [0, 0, s.w, s.h], pane, PIC_MAX);
    if (!want || picFits(s.detail, want)) { dropTask(s); return; }
    if (picFits(s.dwant, want)) return; // on its way
    dropTask(s);
    const d = drawPic(s, want); s.dtask = d.task; s.dwant = want;
    const ok = await d.done; if (s.dtask !== d.task) return;
    s.dtask = null; s.dwant = null;
    if (!ok || !s.layer.isConnected) return;
    d.cv.className = 'detail'; s.detail?.remove(); s.detail = d.cv; s.layer.append(d.cv); putPic(d.cv, Mside(s, paneOf(s)));
  }
  /* the difference: seen smaller than it was compared, every change keeps its colour however thin;
     seen larger, the two sheets are drawn and compared again at that size */
  async function diffDetail() {
    const D = C.diffBox, pane = C.panes[0]; if (!D || !C.diffCls || !pane || !sides.every(s => s.pg)) return;
    const b = [D.x0 / D.r, D.y0 / D.r, (D.x0 + C.diff.width / D.k) / D.r, (D.y0 + C.diff.height / D.k) / D.r];
    const want = picWant(Vm(viewOf(0)), b, pane, 8e6); if (!want || picFits(C.diffPic, want) || picFits(C.diffWant, want)) return;
    ++diffRev; for (const t of diffTasks.splice(0)) t.cancel();
    const tag = diffRev, q = want.N.a, f = q / (D.r * D.k); C.diffWant = want;
    let cv;
    if (f <= 1.02) { cv = mk('canvas'); cv.width = want.w; cv.height = want.h; paintDiff(cv, shrinkDiff(C.diffCls, C.diff.width, C.diff.height, f, want.w, want.h, want.M.e + b[0] * q, want.M.f + b[1] * q)); }
    else {
      const two = sides.map((s, i) => drawPic(s, { ...want, M: want.M.multiply(Lm(i)) })); diffTasks.push(...two.map(t => t.task));
      const ok = await Promise.all(two.map(t => t.done)); if (tag !== diffRev) return;
      diffTasks.length = 0;
      if (!ok.every(Boolean)) { C.diffWant = null; return; }
      const [A, B] = two.map(({ cv: c }) => { const x = c.getContext('2d'); x.globalCompositeOperation = 'destination-over'; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); return x.getImageData(0, 0, c.width, c.height).data; });
      cv = two[0].cv; paintDiff(cv, rasmDiff(A, B, want.w, want.h, Math.min(3, Math.max(1, Math.round(f)))).cls);
    }
    C.diffWant = null; cv.M = want.M; cv.className = 'sharp'; C.diffPic?.remove(); C.diffPic = cv; C.diff.after(cv); putPic(cv, Vm(viewOf(0)));
  }
  function paintDiff(cv, cls) {
    const x = cv.getContext('2d'), img = x.createImageData(cv.width, cv.height), o = new Uint32Array(img.data.buffer);
    for (let i = 0; i < o.length; i++) o[i] = DIFF_RGB[cls[i]];
    x.globalCompositeOperation = 'source-over'; x.putImageData(img, 0, 0);
  }

  /* ---------- difference (visual, pixel based) ---------- */
  function diffSoon(ms = 150) { clearTimeout(diffT); diffT = setTimeout(computeDiff, ms); }
  function computeDiff() {
    const a = sides[0], b = sides[1], leg = $('#cmpLegend');
    if (C.mode !== 'diff' || !C.diff) return;
    dropDiffPic(); C.diffCls = null;
    if (!a.pg || !b.pg) { leg.querySelector('.cmpN').textContent = ''; return; }
    /* both sheets go through their own layer onto one common grid (scene units × r pixels), the
       union of both as aligned (IA-11), so nothing that lies off the other sheet is cropped */
    const r = a.b, S = new DOMMatrix().scale(r);
    const Ma = S.multiply(Lm(0)).scale(1 / a.b), Mb = S.multiply(Lm(1)).scale(1 / b.b);
    const cs = (M, c) => [[0, 0], [c.width, 0], [0, c.height], [c.width, c.height]].map(([px, py]) => M.transformPoint(new DOMPoint(px, py)));
    const pa = cs(Ma, a.base), pb = cs(Mb, b.base), all = pa.concat(pb);
    const x0 = Math.floor(Math.min(...all.map(q => q.x))), y0 = Math.floor(Math.min(...all.map(q => q.y)));
    const x1 = Math.ceil(Math.max(...all.map(q => q.x))), y1 = Math.ceil(Math.max(...all.map(q => q.y)));
    const ax0 = Math.min(...pa.map(q => q.x)), ay0 = Math.min(...pa.map(q => q.y)), ax1 = Math.max(...pa.map(q => q.x)), ay1 = Math.max(...pa.map(q => q.y));
    const beyond = x0 < ax0 - 2 || y0 < ay0 - 2 || x1 > ax1 + 2 || y1 > ay1 + 2;
    const k = Math.min(1, Math.sqrt(30e6 / ((x1 - x0) * (y1 - y0))));
    const W = Math.max(1, Math.round((x1 - x0) * k)), H = Math.max(1, Math.round((y1 - y0) * k));
    const t = mk('canvas'); t.width = W; t.height = H;
    const x = t.getContext('2d', { willReadFrequently: true });
    const U = new DOMMatrix().scale(k).translate(-x0, -y0);
    x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
    x.setTransform(U.multiply(Mb)); x.drawImage(b.base, 0, 0); x.setTransform(1, 0, 0, 1, 0, 0);
    const B = x.getImageData(0, 0, W, H).data;
    x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.setTransform(U.multiply(Ma)); x.drawImage(a.base, 0, 0); x.setTransform(1, 0, 0, 1, 0, 0);
    const A = x.getImageData(0, 0, W, H).data;
    const res = rasmDiff(A, B, W, H, 1);
    C.diff.width = W; C.diff.height = H; C.diffBox = { x0, y0, k, r, beyond }; C.diff.dataset.box = JSON.stringify(C.diffBox);
    C.diffCls = res.cls; paintDiff(C.diff, res.cls);
    const pct = res.ink ? (100 * (res.removed + res.added) / res.ink) : 0;
    /* a share of changed ink pixels, not of lines: said so, with what it is not */
    const n = leg.querySelector('.cmpN');
    n.textContent = T('Changed ink pixels') + ': ' + (pct < 0.1 && pct > 0 ? '<0.1' : pct.toFixed(1)) + '% · ' + T('visual estimate') + (beyond ? ' · ' + T('the sheets differ in size or position; both are covered') : '');
    n.title = T('Pixels that differ between the two sheets as aligned, at screen resolution with a 1-pixel tolerance. It is a visual aid, not a CAD or engineering check.');
    place();
  }

  /* ---------- Axis Guide inside comparison (G-02) ---------- */
  function guideReset(i) {
    const s = sides[G.mode === 'shared' ? 0 : i]; if (!s.w) return null;
    return (G.g[i] = { x: s.w / 2, y: s.h / 2, a: 0 });
  }
  /* which guides a pane shows: [guide index, its page-space -> screen matrix]. The shared guide
     lives in the Original's page space (so it follows the Original layer, and through the
     alignment lands on the same features of the Revised); separate guides live on each sheet. */
  function guidesOf(p) {
    if (G.mode === 'shared') return [[0, Mside(sides[0], p)]];
    if (C.mode === 'pair') return [[p, Mside(sides[p], p)]];
    return [[0, Mside(sides[0], 0)], [1, Mside(sides[1], 0)]];
  }
  const guideM = (i, p) => guidesOf(p).find(g => g[0] === i)?.[1];
  function drawGuides() {
    C.panes.forEach((pane, p) => {
      const svg = pane.querySelector('svg.cmpG'); let h = '';
      if (C.pick) for (const [si, pts] of [[0, C.pick.P], [1, C.pick.Q]]) {
        if (C.mode === 'pair' && si !== p) continue;
        const M = Mside(sides[si], p);
        pts.forEach((q, n) => { const o = M.transformPoint(q); h += '<g class="cmpPt"><circle cx="' + o.x + '" cy="' + o.y + '" r="9"/><text x="' + (o.x + 12) + '" y="' + (o.y - 10) + '">' + (n + 1) + '</text></g>'; });
      }
      if (G.on) for (const [i, M] of guidesOf(p)) {
        const g = G.g[i] || guideReset(i); if (!g) continue;
        const r = g.a * Math.PI / 180, c = Math.cos(r), sn = Math.sin(r);
        const o = M.transformPoint({ x: g.x, y: g.y }), u = M.transformPoint({ x: g.x + c, y: g.y + sn }), w = M.transformPoint({ x: g.x - sn, y: g.y + c });
        const n1 = Math.hypot(u.x - o.x, u.y - o.y) || 1, n2 = Math.hypot(w.x - o.x, w.y - o.y) || 1;
        const ux = (u.x - o.x) / n1, uy = (u.y - o.y) / n1, vx = (w.x - o.x) / n2, vy = (w.y - o.y) / n2, L = 8000;
        const ln = (dx, dy) => '<line x1="' + (o.x - dx * L) + '" y1="' + (o.y - dy * L) + '" x2="' + (o.x + dx * L) + '" y2="' + (o.y + dy * L) + '"/>';
        h += '<g class="cmpAx' + (G.lock ? ' locked' : '') + '" style="color:' + GCOL[i] + '">' + ln(ux, uy) + ln(vx, vy) +
          '<circle class="org" data-h="o" data-g="' + i + '" cx="' + o.x + '" cy="' + o.y + '" r="7"><title>' + T('Drag to move the guide') + '</title></circle>' +
          (G.lock ? '' : '<circle class="rot" data-h="r" data-g="' + i + '" cx="' + (o.x + ux * 64) + '" cy="' + (o.y + uy * 64) + '" r="6"><title>' + T('Drag to turn the guide (Shift: steps of 15°)') + '</title></circle>') + '</g>';
      }
      svg.innerHTML = h;
    });
    const g = G.g[G.sel]; if (g && document.activeElement !== $('#cgA')) $('#cgA').value = +g.a.toFixed(2);
    const desc = i => { const a = C.L[i]; return T(NAMES[i]) + ': ' + T('turn') + ' ' + (+a.rot.toFixed(3)) + '°, ' + T('move') + ' ' + (+a.dx.toFixed(1)) + ', ' + (+a.dy.toFixed(1)) + ' pt' + (a.sc !== 1 ? ', ' + T('scale') + ' ' + (+a.sc.toFixed(4)) : ''); };
    const mv = [0, 1].filter(i => moved(C.L[i]));
    $('#cgInfo').textContent = G.mode === 'own' ? T('Each drawing has its own guide; alignment is not used.') :
      C.how === 'none' && !mv.length ? T('Not aligned: the guide assumes both sheets line up as they are. Align first, or use a separate guide on each drawing.') :
      T('Guide follows the alignment') + ' (' + T(C.how === 'none' ? 'manual' : C.how) + '): ' + (mv.length ? mv.map(desc).join(' · ') : T('no offset'));
  }

  /* ---------- alignment (layer transforms) ---------- */
  function alignInputs() {
    const i = tgt(), a = C.L[i];
    const f = (id, v, d) => { if (document.activeElement !== $(id)) $(id).value = +v.toFixed(d); };
    f('#alX', a.dx, 2); f('#alY', a.dy, 2); f('#alR', a.rot, 3); f('#alS', a.sc, 4);
    for (const id of ['#alX', '#alY', '#alR', '#alS']) $(id).disabled = a.lock;
    $('#alHead').textContent = T(i ? 'Align Revised to Original' : 'Align Original to Revised');
    $('#alLock0').checked = C.L[0].lock; $('#alLock1').checked = C.L[1].lock;
    $('#alReset').textContent = T('Reset ' + NAMES[i] + ' alignment');
  }
  /* change one layer; locks stop targeted moves (resets and New comparison are explicit) */
  function setLayer(i, patch, how, force) {
    const a = C.L[i];
    if (a.lock && !force) { say(NAMES[i] + ' is locked: it cannot be moved until you unlock it under Align'); return false; }
    Object.assign(a, patch);
    if (!(a.sc > 0) || !Number.isFinite(a.sc)) a.sc = 1;
    a.sc = Math.min(100, Math.max(0.01, a.sc));
    for (const k of ['dx', 'dy', 'rot']) if (!Number.isFinite(a[k])) a[k] = 0;
    C.how = how;
    if (!moved(C.L[0]) && !moved(C.L[1])) C.how = 'none';
    alignInputs(); place(); if (C.mode === 'diff') diffSoon();
    return true;
  }
  const resetLayers = which => { for (const i of which) Object.assign(C.L[i], { dx: 0, dy: 0, rot: 0, sc: 1 }); C.how = moved(C.L[0]) || moved(C.L[1]) ? C.how : 'none'; alignInputs(); place(); if (C.mode === 'diff') diffSoon(); };
  const PICK_T = ['Click point 1 on the Original', 'Click the same point 1 on the Revised', 'Click point 2 on the Original', 'Click the same point 2 on the Revised'];
  function pickStart() {
    if (!sides.every(s => s.pg)) { say('Choose two PDF files'); return; }
    const m = tgt(); if (C.L[m].lock) { say(NAMES[m] + ' is locked: it cannot be moved until you unlock it under Align'); return; }
    noteOff();
    C.pickFrom = C.mode;
    if (C.solo !== null) setSolo(null);
    if (C.mode !== 'pair') setMode('pair');
    C.pick = { P: [], Q: [], m }; pickSay(0);
    drawGuides();
  }
  /* reference and moving drawing named in every prompt */
  function pickSay(n) {
    const m = C.pick.m, side = n % 2, role = side === m ? 'moves' : 'stays';
    status.dataset.k = ''; status.textContent = T(PICK_T[n]) + ' (' + T(role) + ') ' + T('(Esc cancels)');
  }
  function pickEnd() { const from = C.pickFrom; C.pick = null; C.pickFrom = null; if (from && from !== C.mode) setMode(from); else drawGuides(); }
  function pickAt(p, pt) {
    const want = (C.pick.P.length + C.pick.Q.length) % 2;
    if (p !== want) { pickSay(C.pick.P.length + C.pick.Q.length); return; }
    const q = Mside(sides[p], p).inverse().transformPoint(pt);
    (p === 0 ? C.pick.P : C.pick.Q).push({ x: q.x, y: q.y });
    const n = C.pick.P.length + C.pick.Q.length;
    if (n < 4) { pickSay(n); drawGuides(); return; }
    const m = C.pick.m, ref = 1 - m, pts = [C.pick.P, C.pick.Q];
    /* the moving drawing's points go onto the reference points as they are placed in the scene */
    const R = pts[ref].map(q => Lm(ref).transformPoint(q));
    const al = rasmAlign2(R, pts[m], sides[m].w, sides[m].h, C.allowScale);
    pickEnd();
    if (!al) { say('The two points are too close together. Pick points far apart.'); return; }
    setLayer(m, al, '2 points'); say('Aligned by 2 points.');
    if (C.fitted) fit();
  }

  /* ---------- comments: marks of both files, and new ones on either ---------- */
  const NOTE_T = {
    cloud: 'Drag around the change. Esc ends.', text: 'Click where the text goes. Esc ends.',
    callout: 'Drag from the spot to where the text goes. Esc ends.', hl: 'Drag over an area. Esc ends.',
  };
  /* the drawing a comment made in pane p belongs to: the one in that pane, or with both in one pane
     the one selected above the drawings (the Revised with Both), which the message then names */
  const noteSide = p => sides[C.mode === 'pair' ? p : tgt()];
  function sayNote() {
    if (!N.tool) return;
    say(NOTE_T[N.tool]);
    if (C.mode !== 'pair') status.textContent += ' ' + T('Comments go to the ' + NAMES[tgt()] + '.');
  }
  /* the tab a side was taken from, while it is still open */
  const tabOf = s => (s.desc?.tab && TABS.includes(s.desc.tab) ? s.desc.tab : null);
  const unit = s => Math.max(s.w, s.h) / 850; // as UN() in app.js
  /* the app's own mark drawing asks V for the page size, the scale and the other marks: they are
     those of this sheet for the moment of the call, which never waits for anything */
  function asSheet(s, ann, cal, fn) {
    const keep = { sizes: V.sizes, ann: V.ann, cal: V.cal, sel: V.sel }, sizes = []; sizes[s.last - 1] = [s.w, s.h];
    Object.assign(V, { sizes, ann, cal, sel: null });
    try { return fn(); } finally { Object.assign(V, keep); }
  }
  const NOCAL = { def: null, pages: {} };
  const svgOf = (s, list, ann, cal) => asSheet(s, ann, cal, () => list.map(a => annEl(a, s.h)).join(''));
  /* the marks a tab holds now; while tabs are being switched V still holds the other file */
  const stateOf = s => { const t = tabOf(s); return t && (t === curTab && V.src === t.f ? V : t.snap); };
  /* the marks of the page shown, with the changes made here that have not reached the tab yet */
  function marksOf(s) {
    const st = stateOf(s), t = tabOf(s); let l = st ? st.ann.filter(a => a.p === s.last) : [];
    for (const w of N.wait) if (w.tab === t && w.a.p === s.last) {
      if (w.id == null) l.push({ id: -1, ...w.a }); else l = w.del ? l.filter(a => a.id !== w.id) : l.map(a => (a.id === w.id ? w.a : a));
    }
    return l;
  }
  const selMark = () => (N.sel && N.show && N.sel.s.pg && marksOf(N.sel.s).find(a => a.id === N.sel.id)) || null;
  function select(s, id) { N.sel = s ? { s, id } : null; drawSel(); }
  /* the frame and handles, sized for the zoom of the pane */
  function drawSel() {
    const a = N.op?.edit ? N.op.now : selMark();
    C.panes.forEach((pane, p) => pane.querySelectorAll('.cmpM>g.sel').forEach(g => {
      const s = sides[+g.dataset.m]; if (!a || s !== N.sel.s) { g.innerHTML = ''; return; }
      const M = Mside(s, p), st = stateOf(s); HK.scale = Math.hypot(M.a, M.b);
      try { g.innerHTML = asSheet(s, st.ann, st.cal, () => selEl(a, s.h)); } finally { HK.scale = 0; }
    }));
  }
  function drawMarks() {
    C.panes.forEach((pane, p) => {
      let h = '';
      for (const s of C.mode === 'pair' ? [sides[p]] : sides) {
        if (!s.pg) continue;
        const st = N.show && stateOf(s), list = st ? marksOf(s) : [];
        h += '<g data-m="' + s.i + '">' + (list.length ? svgOf(s, list, st.ann, st.cal) : '') + '</g><g data-m="' + s.i + '" class="new"></g><g data-m="' + s.i + '" class="sel"></g>';
      }
      pane.querySelector('svg.cmpM').innerHTML = h;
    });
    placeMarks(); noteUI();
  }
  function placeMarks() {
    C.panes.forEach((pane, p) => pane.querySelectorAll('.cmpM>g').forEach(g => g.setAttribute('transform', Mside(sides[+g.dataset.m], p).toString())));
    drawSel(); N.ed?.place();
  }
  function noteUI() {
    const on = sides.some(s => s.pg);
    for (const b of $('#cmpNotes').querySelectorAll('[data-note]')) { b.disabled = !on; b.setAttribute('aria-pressed', String(N.tool === b.dataset.note)); }
    $('#cmpUndo').disabled = !N.done.length;
    $('#cmpShow').setAttribute('aria-pressed', String(N.show));
    sheets.classList.toggle('noting', !!N.tool);
  }
  function noteOff(quiet) {
    N.gen++; N.ed?.(true); opDrop(); select(null);
    if (!N.tool) return;
    N.tool = null; noteUI(); if (!quiet) say('');
  }
  async function setNote(k) {
    if (N.tool === k) { noteOff(); return; }
    if (C.pick) pickEnd();
    noteOff(true);
    if (licLocked) { say(RO_MSG, true); return; }
    N.tool = k; const gen = N.gen; noteUI();
    if (!N.show) showNotes(true);
    if (!(await noteTab(gen))) { if (gen === N.gen) { N.tool = null; noteUI(); } return; }
    if (gen === N.gen) { noteUI(); sayNote(); }
  }
  /* both files need a tab for their comments. A file chosen from the computer, or whose tab was
     closed, is opened in one, and the comparison goes on from that tab with the same page and view */
  async function noteTab(gen) {
    for (const s of sides) {
      const d = s.desc, was = tabOf(s); if (!d || !s.pg || (was && sameTab(d, was))) continue;
      if (!was) {
        say('Opening the ' + NAMES[s.i] + ' in its tab…');
        const f = d.kind === 'path' ? { name: d.name, _path: d.path } : d.kind === 'file' ? d.file : d.f;
        const ok = f && await openTab(f, d.pwd);
        if (gen !== N.gen || s.desc !== d || !dialog.open) return false;
        if (!ok || !curTab) { say(NO_TAB(s.i)); return false; }
      }
      await useOpen(s, was || curTab, { page: s.last, resume: true });
      if (gen !== N.gen || !dialog.open) return false;
    }
    return sides.some(s => s.pg);
  }
  const NO_TAB = i => 'The ' + NAMES[i] + ' could not be opened in a tab, so comments cannot be added to it.';
  /* adding, undo and redo run one after another: each may first bring another tab on screen */
  const inTurn = fn => (N.q = N.q.then(fn).catch(e => diag('compare-note', { e: String(e?.message || e).slice(0, 80) })));
  const front = async tab => curTab === tab || (TABS.includes(tab) && await openTab(tab.f) && curTab === tab);
  /* a comment moved, resized or deleted here (del) changes in its tab as one step of its history */
  function noteChange(s, a, del) {
    const tab = tabOf(s), w = { a, tab, id: a.id, del }; N.wait.push(w); if (del) select(null); drawMarks();
    return toTab(w, s.i, () => {
      const i = V.ann.findIndex(x => x.id === a.id); if (i < 0) return;
      pushUndo(); if (del) V.ann.splice(i, 1); else V.ann[i] = a;
      if (V.selId === a.id) V.selId = null;
      changed(a.p);
    });
  }
  function noteAdd(a, tab, i) {
    const w = { a, tab }; N.wait.push(w); drawMarks();
    return toTab(w, i, () => { const n = addAnn(a); if (dialog.open && a.p === sides[i].last && SHAPES.has(a.type)) N.sel = { s: sides[i], id: n.id }; });
  }
  const SHAPES = new Set(['rect', 'hl', 'callout']); // a shape just made can be resized at once
  /* brings the tab forward, makes the change there and notes it for Undo */
  function toTab(w, i, change) {
    const { tab, a } = w;
    return inTurn(async () => {
      let no = '';
      try {
        if (!(await front(tab))) no = NO_TAB(i);
        else {
          if (V.locked) no = 'The ' + NAMES[i] + ' is signed and locked. Comments cannot be added to it.';
          else if (!licLocked) { change(); N.done.push(tab); N.redo = []; if (!dialog.open) goTo(a.p); }
        }
      } finally { N.wait.splice(N.wait.indexOf(w), 1); }
      if (!dialog.open) { if (no) toast(T(no), 5000); return; }
      drawMarks(); if (no) { noteOff(true); say(no); }
    });
  }
  const noteStep = back => inTurn(async () => {
    const from = back ? N.done : N.redo, tab = from[from.length - 1];
    if (!tab || !dialog.open || !(await front(tab)) || V.locked) return;
    from.pop(); (back ? N.redo : N.done).push(tab);
    if (back) undo(); else redo();
    drawMarks();
  });
  function showNotes(on) {
    N.show = on; if (!on) noteOff();
    drawMarks();
    for (const s of sides) if (s.pg) { // redrawn only when the page itself holds comments
      const v = s.rev;
      s.pg.getAnnotations().then(l => { if (v === s.rev && l.some(a => a.subtype !== 'Widget' && a.subtype !== 'Link')) drawSide(s); }).catch(() => {});
    }
  }
  /* a point of a pane as a point of the page of side s, in the marks' own coordinates (origin at the
     bottom left), kept on the sheet */
  function notePt(s, p, pt) {
    const q = Mside(s, p).inverse().transformPoint(pt);
    return [Math.min(s.w, Math.max(0, q.x)), s.h - Math.min(s.h, Math.max(0, q.y))];
  }
  function noteMark(o) {
    const s = o.s, U = unit(s), a = { p: s.last, c: V.color }, r = [Math.min(o.a[0], o.b[0]), Math.min(o.a[1], o.b[1]), Math.max(o.a[0], o.b[0]), Math.max(o.a[1], o.b[1])];
    if (o.k === 'cloud') return { ...a, type: 'rect', cloud: true, w: U * V.lw, r };
    if (o.k === 'hl') return hlNew({ ...a, type: 'hl', rects: [r] });
    return { ...a, id: -1, type: 'arrow', fx: o.b[0], fy: o.b[1], tx: o.a[0], ty: o.a[1] }; // callout, while it is drawn
  }
  function drawNew(s, a) {
    const g = sheets.querySelector('.cmpM>g.new[data-m="' + s.i + '"]'); if (!g) return;
    g.innerHTML = a ? svgOf(s, [{ id: -1, ...a }], [], NOCAL) : '';
  }
  /* gives up what is being drawn or dragged */
  function opDrop() { const o = N.op; if (!o) return; N.op = null; if (o.edit) drawMarks(); else drawNew(o.s, null); }
  /* a comment, or a handle of the selected one, pressed at pt: from here it is dragged */
  function editStart(e, p, pt) {
    if (licLocked) return false;
    const el = e.target.closest('.cmpM [data-h],.cmpM [data-id]'), g = el?.closest('[data-m]'); if (!g) return false;
    const h = el.closest('[data-h]')?.dataset.h, s = sides[+g.dataset.m];
    if (N.tool && !h) return false; // with a tool in hand a press on a comment starts a new one over it
    if (!h) select(s, +el.closest('[data-id]').dataset.id);
    const a = selMark(); if (!a) return false;
    const k = h ? (h === '1' ? 'resize' : h) : a.type === 'callout' && !e.shiftKey ? 'cbox' : 'move';
    N.op = { edit: k, s, p, a: notePt(s, p, pt), orig: a, now: a, x: e.clientX, y: e.clientY };
    return true;
  }
  function editMove(o, e) {
    if (o.now === o.orig && Math.hypot(e.clientX - o.x, e.clientY - o.y) < 3) return; // a click only selects
    const q = notePt(o.s, o.p, local(C.panes[o.p], e)), st = stateOf(o.s);
    o.now = asSheet(o.s, st.ann, st.cal, () => editMark(o.orig, o.edit, o.a, q, unit(o.s)));
    const g = C.panes[o.p].querySelector('.cmpM>g[data-m="' + o.s.i + '"] [data-id="' + o.orig.id + '"]'); // only this comment is redrawn
    if (g) g.outerHTML = svgOf(o.s, [o.now], st.ann, st.cal);
    drawSel();
  }
  /* a click, not a drag, inside a shape selects it, as in the tab */
  function clickEnd(e) {
    const c = N.click; N.click = null;
    if (!c || !N.show || licLocked || C.pick || Math.hypot(e.clientX - c.x, e.clientY - c.y) > 3) return;
    const pt = local(C.panes[c.p], e);
    for (const s of C.mode === 'pair' ? [sides[c.p]] : [...sides].reverse()) {
      const st = s.pg && stateOf(s), id = st && asSheet(s, st.ann, st.cal, () => markAround(s.last, notePt(s, c.p, pt)));
      if (id != null && id !== false) { select(s, id); return; }
    }
  }
  function noteEnd() {
    const o = N.op; N.op = null; if (!o) return;
    if (o.edit) { if (JSON.stringify(o.now) !== JSON.stringify(o.orig)) noteChange(o.s, o.now); return; }
    const s = o.s, U = unit(s);
    const far = Math.hypot(o.a[0] - o.b[0], o.a[1] - o.b[1]), w = Math.abs(o.a[0] - o.b[0]), h = Math.abs(o.a[1] - o.b[1]);
    if (o.k === 'text') { noteText(s, o.p, o.a); return; }
    if (o.k === 'callout') { noteText(s, o.p, far > 14 * U ? o.b : [Math.min(s.w - 60 * U, o.a[0] + 40 * U), Math.min(s.h, o.a[1] + 30 * U)], o.a); return; }
    drawNew(s, null);
    if (Math.min(w, h) > (o.k === 'hl' ? 2 : 4) * U) noteAdd(noteMark(o), tabOf(s), s.i);
  }
  /* the text of a note, typed right on the drawing: a click elsewhere or Ctrl+Enter adds it, Esc drops it */
  function noteText(s, p, at, tip) {
    const tab = tabOf(s), page = s.last, size = 14 * unit(s) * V.sz, pane = C.panes[p], c = V.color;
    const ta = mk('textarea', 'ed cmpEd'); ta.rows = 1; ta.dir = 'auto'; ta.placeholder = T('Write the comment, then click outside'); ta.setAttribute('aria-label', T('Comment text'));
    ta.style.color = c; pane.append(ta);
    let done = false;
    const fin = ok => {
      if (done) return; done = true; N.ed = null;
      const text = ta.value.trim(); ta.remove(); drawNew(s, null);
      if (!ok || !text) return;
      const a = { type: tip ? 'callout' : 'text', p: page, x: at[0], y: at[1], text, size, c };
      if (tip) { a.tx = tip[0]; a.ty = tip[1]; }
      noteAdd(a, tab, s.i);
    };
    fin.place = () => {
      const M = Mside(s, p), q = M.transformPoint({ x: at[0], y: s.h - at[1] }), k = Math.hypot(M.a, M.b);
      Object.assign(ta.style, { left: q.x + 'px', top: q.y + 'px', fontSize: Math.max(11, size * k) + 'px' });
    };
    ta.oninput = () => { ta.rows = ta.value.split('\n').length; };
    ta.onblur = () => fin(true);
    ta.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); fin(false); } else if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); fin(true); } };
    fin.side = s.i; N.ed = fin; fin.place(); ta.focus();
  }
  $('#cmpNotes').addEventListener('click', e => { const b = e.target.closest('[data-note]'); if (b) setNote(b.dataset.note); });
  $('#cmpUndo').onclick = () => noteStep(true);
  $('#cmpShow').onclick = () => showNotes(!N.show);

  /* ---------- pointer: pan, move a layer, guide handles, point picking ---------- */
  sheets.addEventListener('pointerdown', e => {
    const pane = e.target.closest('.cmpPane'); if (!pane || e.button > 1 || e.target.closest('.cmpTools,.cmpEd')) return;
    const p = +pane.dataset.p, pt = local(pane, e);
    touch(p);
    if (e.button === 1) { // the wheel button always moves the view, also while a layer is selected
      C.drag = { kind: 'pan', p, x: e.clientX, y: e.clientY };
      pane.setPointerCapture?.(e.pointerId); pane.classList.add('drag'); e.preventDefault(); return;
    }
    if (C.pick) { pickAt(C.mode === 'pair' ? p : -1, pt); e.preventDefault(); return; }
    if (N.ed) { N.ed(true); e.preventDefault(); return; } // a click outside the text only finishes it
    if (editStart(e, p, pt)) { pane.setPointerCapture?.(e.pointerId); pane.focus({ preventScroll: true }); e.preventDefault(); return; }
    if (N.sel) select(null);
    if (!N.tool && e.button === 0) N.click = { p, x: e.clientX, y: e.clientY };
    const ns = N.tool && noteSide(p);
    if (ns && ns.pg && tabOf(ns)) {
      const a = notePt(ns, p, pt); N.op = { k: N.tool, s: ns, p, a, b: a };
      pane.setPointerCapture?.(e.pointerId); e.preventDefault(); return;
    }
    const h = e.target.closest('[data-h]');
    if (h && !G.lock) { const i = +h.dataset.g; G.sel = i; C.drag = { kind: h.dataset.h, i, p }; }
    else if (C.mode !== 'pair' && C.layer !== 'both') {
      const i = C.layer === 'o' ? 0 : 1;
      if (C.L[i].lock) { say(NAMES[i] + ' is locked: it cannot be moved until you unlock it under Align'); e.preventDefault(); return; }
      C.drag = { kind: 'al', i, p, x: e.clientX, y: e.clientY };
    }
    else C.drag = { kind: 'pan', p, x: e.clientX, y: e.clientY };
    pane.setPointerCapture?.(e.pointerId); pane.classList.add('drag'); e.preventDefault();
  });
  sheets.addEventListener('pointermove', e => {
    if (N.op?.edit) { editMove(N.op, e); return; }
    if (N.op) { const o = N.op; o.b = notePt(o.s, o.p, local(C.panes[o.p], e)); if (o.k !== 'text') drawNew(o.s, noteMark(o)); return; }
    const d = C.drag; if (!d) return;
    const pane = C.panes[d.p]; if (!pane) return;
    if (d.kind === 'pan' || d.kind === 'al') {
      const dx = e.clientX - d.x, dy = e.clientY - d.y; d.x = e.clientX; d.y = e.clientY;
      const v = viewOf(d.p);
      if (d.kind === 'pan') { v.x += dx; v.y += dy; C.fitted = false; place(); }
      else setLayer(d.i, { dx: C.L[d.i].dx + dx / v.k, dy: C.L[d.i].dy + dy / v.k }, 'manual'); // screen delta -> scene units
      return;
    }
    const M = guideM(d.i, d.p), g = G.g[d.i]; if (!M || !g) return;
    const q = M.inverse().transformPoint(local(pane, e));
    if (d.kind === 'o') { g.x = q.x; g.y = q.y; }
    else { let a = Math.atan2(q.y - g.y, q.x - g.x) * 180 / Math.PI; if (e.shiftKey) a = Math.round(a / 15) * 15; g.a = a; }
    drawGuides();
  });
  const up = () => { if (C.drag) { C.panes.forEach(p => p.classList.remove('drag')); C.drag = null; } };
  sheets.addEventListener('pointerup', e => { if (N.op) noteEnd(); else { up(); clickEnd(e); } });
  sheets.addEventListener('pointercancel', () => { opDrop(); up(); });
  const touch = p => { if (C.act !== p) { C.act = p; place(); pagesUI(); } };
  sheets.addEventListener('click', e => {
    const b = e.target.closest('.cmpTools button'); if (!b) return;
    const p = +b.closest('.cmpPane').dataset.p; touch(p);
    if (b.dataset.z) zoomAt(+b.dataset.z, p); else setSolo(C.solo === null ? p : null);
  });
  /* double click: closer at that point, and back to the whole page when already closer */
  sheets.addEventListener('dblclick', e => {
    const pane = e.target.closest('.cmpPane'); if (!pane || C.pick || e.target.closest('.cmpTools,.cmpEd,[data-h],.cmpM [data-id]') || N.tool) return;
    if (C.fitted) zoomAt(2.5, +pane.dataset.p, local(pane, e)); else fit('p');
  });
  /* wheel / touchpad pinch (ctrl+wheel) zoom the common view only; never a layer */
  sheets.addEventListener('wheel', e => {
    const pane = e.target.closest('.cmpPane'); if (!pane) return;
    e.preventDefault(); touch(+pane.dataset.p);
    if (!e.ctrlKey && !e.metaKey && e.deltaMode === 0 && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.5) { // two-finger sideways swipe pans
      const v = viewOf(+pane.dataset.p); v.x -= e.deltaX; C.fitted = false; place(); return;
    }
    const dy = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
    zoomAt(Math.exp(-Math.max(-300, Math.min(300, dy)) * (e.ctrlKey ? 0.01 : 0.0015)), +pane.dataset.p, local(pane, e));
  }, { passive: false });

  /* ---------- keyboard ---------- */
  const onKey = e => {
    if (e.key === 'Escape' && !menu.hidden) { closeMenu(true); e.preventDefault(); return; }
    if (e.key === 'Escape' && C.pick) { pickEnd(); say(''); e.preventDefault(); return; }
    if (e.key === 'Escape' && N.op) { opDrop(); e.preventDefault(); return; }
    if (e.key === 'Escape' && selMark()) { select(null); e.preventDefault(); return; }
    if (e.key === 'Escape' && N.tool) { noteOff(); e.preventDefault(); return; }
    if (e.key === 'Escape' && C.full) { setFullCmp(false); e.preventDefault(); return; }
    if (e.key === 'F11') { setFullCmp(!C.full); e.preventDefault(); return; }
    if (!menu.hidden) return;
    if (!e.target.closest('input,select,textarea')) {
      /* these belong to the comments made here, never to the document behind the dialog */
      const k = /^Key[A-Z]$/.test(e.code || '') ? e.code.slice(3).toLowerCase() : e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'y')) { noteStep(k === 'z' && !e.shiftKey); e.preventDefault(); e.stopPropagation(); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { const a = !N.op && selMark(); if (a) noteChange(N.sel.s, a, true); e.preventDefault(); e.stopPropagation(); return; }
    }
    if (e.target.closest('input,select,textarea') || e.ctrlKey || e.altKey || e.metaKey) return;
    const layerKeys = !alignP.hidden || (C.mode !== 'pair' && C.layer !== 'both');
    if (e.key === '+' || e.key === '=') zoomAt(1.25, main());
    else if (e.key === '-') zoomAt(0.8, main());
    else if (e.key === 'PageDown') step(1);
    else if (e.key === 'PageUp') step(-1);
    else if (e.key === '0') fit('p');
    else if (layerKeys && /^Arrow/.test(e.key) && !e.target.closest('#cmpLayers')) {
      const s = e.shiftKey ? 10 : 1, k = e.key, i = tgt(), a = C.L[i];
      setLayer(i, { dx: a.dx + (k === 'ArrowLeft' ? -s : k === 'ArrowRight' ? s : 0), dy: a.dy + (k === 'ArrowUp' ? -s : k === 'ArrowDown' ? s : 0) }, 'manual');
    } else if (layerKeys && (e.key === '[' || e.key === ']')) setLayer(tgt(), { rot: C.L[tgt()].rot + (e.key === '[' ? -0.1 : 0.1) }, 'manual');
    else if (/^Arrow/.test(e.key) && !e.target.closest('#cmpLayers')) { // no layer selected: the arrows move the view
      const v = viewOf(main()), s = e.shiftKey ? 240 : 60, k = e.key;
      v.x += k === 'ArrowLeft' ? s : k === 'ArrowRight' ? -s : 0; v.y += k === 'ArrowUp' ? s : k === 'ArrowDown' ? -s : 0;
      C.fitted = false; place();
    } else return;
    e.preventDefault();
  };
  dialog.addEventListener('keydown', onKey);
  /* when the control in use went away (a text just finished, Undo with nothing left) the keys go to
     the page: they are still meant for the comparison, not for the document behind it */
  addEventListener('keydown', e => { if (dialog.open && e.target === document.body && document.querySelectorAll('dialog[open]').length === 1) onKey(e); }, true);

  /* ---------- controls ---------- */
  function setMode(m) { C.mode = m; if (!C.pickFrom) C.pick = null; layout(); pagesUI(); sayNote(); }
  $('#compareMode').onchange = () => { if (C.pick) pickEnd(); setMode($('#compareMode').value); };
  function setLayerSel(l) { C.layer = l; layerUI(); sayNote(); }
  $('#cmpLayers').onclick = e => { const b = e.target.closest('button[data-l]'); if (b) setLayerSel(b.dataset.l); };
  $('#cmpLayers').onkeydown = e => {
    const order = ['both', 'o', 'r'], k = e.key, n = order.indexOf(C.layer);
    const d = k === 'ArrowRight' || k === 'ArrowDown' ? 1 : k === 'ArrowLeft' || k === 'ArrowUp' ? -1 : 0;
    if (!d) return; e.preventDefault(); e.stopPropagation();
    const rtl = getComputedStyle(dialog).direction === 'rtl' && (k === 'ArrowRight' || k === 'ArrowLeft');
    setLayerSel(order[(n + (rtl ? -d : d) + 3) % 3]); $('#cmpLayers button.on')?.focus();
  };
  $('#reviewOpacity').oninput = () => { opacity(); labels(); };
  $('#cmpIn').onclick = () => zoomAt(1.25, main());
  $('#cmpOut').onclick = () => zoomAt(0.8, main());
  $('#cmpPrev').onclick = () => step(-1);
  $('#cmpNext').onclick = () => step(1);
  $('#cmpZv').onclick = () => openMenu($('#cmpZv'), [
    ...[25, 50, 75, 100, 150, 200, 400, 800].map(z => ({ t: z + '%', on: $('#cmpZv').textContent === z + '%', do: () => zoomAt(z / 75 / viewOf(main()).k, main()) })),
    { t: T('Fit page'), do: () => fit('p') }, { t: T('Fit width'), do: () => fit('w') }], T('Zoom level'));

  /* ---------- a small menu inside the dialog (open files, zoom levels) ---------- */
  const menu = mk('div'); menu.id = 'cmpMenu'; menu.hidden = true; menu.setAttribute('role', 'menu'); dialog.append(menu);
  let menuBtn = null;
  function closeMenu(focus) { if (menu.hidden) return; menu.hidden = true; menuBtn?.setAttribute('aria-expanded', 'false'); if (focus) menuBtn?.focus(); menuBtn = null; }
  function openMenu(btn, items, label, note) {
    const again = menuBtn === btn; closeMenu(); if (again) return;
    menu.replaceChildren(...items.map(it => {
      const b = mk('button'); b.type = 'button'; b.setAttribute('role', 'menuitemradio'); b.setAttribute('aria-checked', String(!!it.on)); b.tabIndex = -1;
      const n = mk('span', 'n'); n.textContent = it.t; n.dir = 'auto'; b.append(n);
      if (it.tag) { const g = mk('span', 'g'); g.textContent = it.tag; b.append(g); }
      if (it.sub) { const u = mk('small'); u.textContent = it.sub; u.dir = 'ltr'; b.append(u); b.title = it.sub; }
      b.onclick = () => { closeMenu(true); it.do(); };
      return b;
    }));
    if (note) { const p = mk('p'); p.textContent = note; menu.append(p); }
    menu.setAttribute('aria-label', label); menu.hidden = false; menuBtn = btn; btn.setAttribute('aria-expanded', 'true');
    const r = btn.getBoundingClientRect(), rtl = getComputedStyle(dialog).direction === 'rtl';
    menu.style.maxHeight = Math.max(120, innerHeight - r.bottom - 12) + 'px';
    menu.style.top = r.bottom + 4 + 'px';
    menu.style.left = Math.max(6, Math.min(rtl ? r.right - menu.offsetWidth : r.left, innerWidth - menu.offsetWidth - 6)) + 'px';
    (menu.querySelector('[aria-checked=true]') || menu.firstElementChild)?.focus();
  }
  menu.onkeydown = e => {
    const l = [...menu.querySelectorAll('button')], i = l.indexOf(document.activeElement), k = e.key;
    if (k === 'Tab') { closeMenu(true); e.preventDefault(); return; }
    const n = k === 'ArrowDown' ? i + 1 : k === 'ArrowUp' ? i - 1 : k === 'Home' ? 0 : k === 'End' ? l.length - 1 : null;
    if (n === null) return; e.preventDefault(); l[(n + l.length) % l.length].focus();
  };
  dialog.addEventListener('pointerdown', e => { if (!menu.hidden && !menu.contains(e.target) && !menuBtn?.contains(e.target)) closeMenu(); }, true);
  addEventListener('resize', () => closeMenu());

  /* ---------- full screen: the comparison takes the whole screen, only the toolbar stays ---------- */
  function setFullCmp(on) {
    if (C.full === on) return;
    C.full = on; closeMenu(); dialog.classList.toggle('cmpFs', on);
    const b = $('#cmpFull'); b.setAttribute('aria-pressed', String(on)); b.title = T(on ? 'Exit full screen' : 'Full screen');
    b.innerHTML = icon(on ? SHRINK : EXPAND) + '<span></span>'; b.lastChild.textContent = T(on ? 'Exit full screen' : 'Full screen');
    /* the window itself, unless the app was already in full screen (F11) before the comparison */
    const w = !FS && window.__TAURI__?.window?.getCurrentWindow?.();
    if (w) Promise.resolve(w.setFullscreen(on)).catch(e => diag('compare-full', { err: String(e).slice(0, 80) }));
  }
  $('#cmpFull').onclick = () => setFullCmp(!C.full);
  $('#cmpFitP').onclick = () => fit('p');
  $('#cmpFitW').onclick = () => fit('w');
  $('#cmpReset').onclick = () => fit('p');
  $('#cmpSync').onchange = () => { C.sync = $('#cmpSync').checked; if (!C.sync) views[1] = { ...views[0] }; else if (C.act === 1 || C.solo === 1) views[0] = { ...views[1] }; soloUI(); pagesUI(); if (C.fitted) fit(); else place(); };
  /* RC2 handoff: one settings panel open at a time, so the drawings keep most of the window */
  const toggle = panel => {
    const open = panel.hidden;
    alignP.hidden = guideP.hidden = true; panel.hidden = !open;
    $('#cmpAlignB').setAttribute('aria-pressed', String(!alignP.hidden));
    if (C.fitted) setTimeout(() => fit(), 0);
  };
  $('#cmpFilesB').onclick = () => { C.filesOpen = !C.filesOpen; renderFiles(); if (C.fitted) setTimeout(() => fit(), 0); };
  $('#cmpAlignB').onclick = () => toggle(alignP);
  /* the button is lit while the guide is on the drawings: pressed again it takes the guide away with
     its settings, and the guide comes back where it was */
  const setGuide = on => { G.on = on; $('#cgOn').checked = on; $('#cmpGuideB').setAttribute('aria-pressed', String(on)); drawGuides(); };
  $('#cmpGuideB').onclick = () => { setGuide(!G.on); if (guideP.hidden === G.on) toggle(guideP); };
  const num = (id, key) => { $(id).oninput = () => { const v = $(id).valueAsNumber; if (Number.isFinite(v) && (key !== 'sc' || v > 0)) setLayer(tgt(), { [key]: v }, 'manual'); }; };
  num('#alX', 'dx'); num('#alY', 'dy'); num('#alR', 'rot'); num('#alS', 'sc');
  $('#alScale').onchange = () => {
    C.allowScale = $('#alScale').checked; $('#alSL').hidden = !C.allowScale;
    if (!C.allowScale) for (const i of [0, 1]) if (C.L[i].sc !== 1) setLayer(i, { sc: 1 }, C.how === 'none' ? 'manual' : C.how, true);
  };
  for (const i of [0, 1]) $('#alLock' + i).onchange = () => { C.L[i].lock = $('#alLock' + i).checked; layerUI(); };
  $('#alPick').onclick = pickStart;
  $('#alReset').onclick = () => { if (C.pick) pickEnd(); resetLayers([tgt()]); };
  $('#alResetAll').onclick = () => { if (C.pick) pickEnd(); resetLayers([0, 1]); C.how = 'none'; drawGuides(); };
  $('#cgOn').onchange = () => setGuide($('#cgOn').checked);
  $('#cgMode').onchange = () => { G.mode = $('#cgMode').value; G.g = [null, null]; G.sel = 0; drawGuides(); };
  $('#cgLock').onchange = () => { G.lock = $('#cgLock').checked; drawGuides(); };
  $('#cgA').oninput = () => { const v = $('#cgA').valueAsNumber, g = G.g[G.sel]; if (g && Number.isFinite(v)) { g.a = v; drawGuides(); } };
  $('#cgReset').onclick = () => { G.g = [null, null]; drawGuides(); };

  /* ---------- files and the session ---------- */
  async function sha(bytes) {
    try { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join(''); }
    catch (_) { return 'n' + bytes.length; }
  }
  async function readDesc(d) {
    if (d.kind === 'path') return new Uint8Array(await inv('read_file', { path: d.path }));
    if (d.kind === 'file') return new Uint8Array(await d.file.arrayBuffer());
    if (!d.bytes) d.bytes = await d.snap; // the snapshot taken when "Use open file" was pressed
    return d.bytes.slice();               // pdf.js may take the buffer: give it a copy
  }
  /* load one side from a file reference. The generation is taken first, before any await */
  async function setSource(s, desc, opt = {}) {
    if (!opt.resume) noteOff(true);
    const version = ++s.version; ++s.rev;
    s.task?.cancel(); s.task = null; dropDetail(s);
    kill(s.doc); s.doc = null; s.pg = null; s.w = 0; s.n = 0;
    const replacing = !opt.resume && s.desc && s.desc !== desc;
    if (!opt.resume && status.dataset.k !== 'Choose two PDF files') say(''); // an older message no longer applies
    s.desc = desc; s.name = desc.name || ''; s.st = 'loading'; s.err = '';
    s.page.disabled = true; s.base.width = 0; s.base.height = 0;
    /* a new file on one side: the old alignment belongs to the old pair, so it is reset, visibly */
    if (replacing && (moved(C.L[0]) || moved(C.L[1]))) { resetLayers([0, 1]); C.how = 'none'; say('Alignment was reset because the ' + NAMES[s.i] + ' file changed.'); }
    if (replacing && G.mode === 'own') G.g[s.i] = null;
    renderFiles(); labels(); drawMarks();
    let bytes;
    try { bytes = await readDesc(desc); }
    catch (e) {
      if (version !== s.version) return;
      s.st = 'error'; s.err = (desc.name ? desc.name + ': ' : '') + T('The file could not be read. It may have been moved, renamed or deleted.') + ' (' + errMsg(e) + ')';
      diag('compare-read-fail', { side: s.i, err: String(e?.name || e) }); renderFiles(); return;
    }
    if (version !== s.version) return;
    if (desc.kind !== 'open') {
      const h = await sha(bytes); if (version !== s.version) return;
      if (desc.hash && desc.hash !== h && !opt.accept) {
        s.st = 'changed'; s.err = (desc.name ? desc.name + ': ' : '') + T('This file has changed since you chose it. Use the new version, or choose another file.');
        renderFiles(); return;
      }
      desc.hash = h;
    }
    try {
      const doc = await pj().getDocument({ data: bytes, password: desc.pwd }).promise;
      if (version !== s.version) { kill(doc); return; }
      s.doc = doc; s.n = doc.numPages; s.page.max = doc.numPages; s.page.disabled = false;
      const want = Math.max(1, Math.floor(opt.page || 1)), pg = Math.min(want, doc.numPages);
      if (want > doc.numPages) say(NAMES[s.i] + ': page ' + want + ' no longer exists; showing the last page.');
      s.page.value = pg; s.last = pg; s.want = pg;
      s.st = 'ok';
      if (sides.every(x => x.st === 'ok')) C.filesOpen = false; // both chosen: the choices fold away
      renderFiles();
      await drawSide(s);
    } catch (e) {
      if (version !== s.version) return;
      const pw = /password/i.test(String(e?.name) + String(e?.message));
      s.st = 'error'; s.err = (desc.name ? desc.name + ': ' : '') + (pw ? T('This PDF needs a password. Open it in Rasm, then choose it from the open files.') : String(e.message || e));
      diag('compare-fail', { side: s.i, err: String(e?.name || e) });
      renderFiles();
    }
  }
  /* release the heavy part of one side, keep what the user chose */
  function release(s) {
    ++s.version; ++s.rev;
    s.task?.cancel(); s.task = null; dropDetail(s);
    kill(s.doc); s.doc = null; s.pg = null; s.w = 0;
    s.base.width = 0; s.base.height = 0; s.page.disabled = true;
    if (s.st === 'ok' || s.st === 'loading') s.st = s.desc ? 'idle' : 'empty';
  }
  for (const s of sides) {
    s.page.onchange = () => {
      if (!s.page.checkValidity() || !s.page.value) { say('Check the page number'); return; }
      const delta = s.page.valueAsNumber - wantOf(s), o = sides[1 - s.i];
      s.want = s.page.valueAsNumber; drawSide(s);
      if (C.sync && delta && o.doc) showPage(o, wantOf(o) + delta);
      pagesUI();
    };
    /* a cancelled chooser changes nothing; the same file chosen again is loaded again */
    s.file.onchange = () => { const f = s.file.files[0]; if (f) setSource(s, { kind: 'file', file: f, name: f.name }); };
  }
  async function choose(s) {
    if (TAURI) {
      let p; try { p = await inv('pick_pdf'); } catch (e) { s.err = errMsg(e); renderFiles(); return; }
      if (p && dialog.open) setSource(s, { kind: 'path', path: p, name: base(p) });
      return;
    }
    s.file.value = ''; s.file.click();
  }
  /* a file open in Rasm, as it is there now (page changes included), whether its tab is the one
     on screen or another. The bytes are taken once, so closing the tab does not end the comparison */
  async function tabBytes(t) {
    const n = t.snap;
    if (n?.rb) return n.rb;
    return srcBytes(n?.wp ? { _path: n.wp } : t.f._path ? { _path: await exactPath(t.f) } : t.f);
  }
  /* the working copy a tab has now: a new one means its pages changed since the comparison read it */
  const copyOf = t => { const n = t === curTab ? { rb: V.rotBytes, wp: V.workPath } : t.snap || {}; return [n.rb || null, n.wp || null]; };
  const sameTab = (d, t) => { const c = copyOf(t); return !!d.copy && c[0] === d.copy[0] && c[1] === d.copy[1]; };
  function useOpen(s, t, opt) {
    const cur = !t || t === curTab;
    if (cur && !V.doc) return;
    t = t || curTab;
    const snap = (cur ? workBytes() : tabBytes(t)).then(x => x.slice());
    snap.catch(() => {});
    return setSource(s, { kind: 'open', key: t?.k, tab: t, f: t?.f, copy: t && copyOf(t), name: (cur ? V.src?.name : t.name) || '', pwd: (cur ? V.pwd : t.snap?.pwd) || undefined, snap }, opt);
  }
  /* the button of each drawing lists the files open in Rasm first; the computer comes last. After
     the first drawing is chosen the list for the second one opens by itself */
  function openFilesMenu(s) {
    const other = sides[1 - s.i], btn = files.querySelector('.cmpPick[data-side="' + s.i + '"]');
    openMenu(btn, TABS.map(t => ({
      t: t.name, sub: t.f._path || '', on: s.desc?.kind === 'open' && s.desc.key === t.k,
      tag: other.desc?.kind === 'open' && other.desc.key === t.k ? T(NAMES[other.i]) : t === curTab ? T('On screen') : '',
      do: () => { useOpen(s, t); if (!other.desc && TABS.length > 1) openFilesMenu(other); },
    })).concat({ t: T('Choose from this computer…'), do: () => choose(s) }), T('Files open in Rasm'));
  }
  files.addEventListener('click', e => {
    const b = e.target.closest('button[data-side]'); if (!b) return;
    const s = sides[+b.dataset.side];
    if (b.classList.contains('cmpPick')) { if (TABS.length) openFilesMenu(s); else choose(s); }
    else if (b.classList.contains('cmpRetry') && s.desc) setSource(s, s.desc, { page: +s.page.value || 1, resume: true });
    else if (b.classList.contains('cmpAccept') && s.desc) setSource(s, s.desc, { page: +s.page.value || 1, resume: true, accept: true });
  });
  async function newComparison() {
    const setup = moved(C.L[0]) || moved(C.L[1]) || (G.on && G.g.some(Boolean)) || C.L.some(a => a.lock);
    if (setup) {
      const v = await askChoice(T('Start a new comparison?'), T('Both files, the alignment and the guide of this comparison are cleared. Neither PDF is changed.'),
        [{ label: T('Cancel'), v: 'cancel' }, { label: T('New comparison'), v: 'new', pri: true }]);
      if (v !== 'new') return;
    }
    C.gen++;
    for (const s of sides) { release(s); s.desc = null; s.st = 'empty'; s.name = ''; s.err = ''; s.n = 0; s.page.value = 1; s.file.value = ''; }
    C.L = [lay(), lay()]; C.how = 'none'; C.layer = 'both'; C.pick = null; C.pickFrom = null; C.drag = null; C.fitted = true; C.filesOpen = true; C.solo = null; C.act = 0;
    G.g = [null, null]; G.sel = 0;
    views[0] = { k: 1, x: 0, y: 0 }; views[1] = { k: 1, x: 0, y: 0 };
    layout(); renderFiles(); pagesUI(); say('Choose two PDF files');
    files.querySelector('.cmpPick')?.focus();
  }
  $('#cmpNew').onclick = newComparison;
  new ResizeObserver(() => { if (!dialog.open) return; if (C.fitted) fit(); else place(); }).observe(sheets);

  $('#openCompare').onclick = () => {
    /* comparing is viewing: allowed after the trial ends (read-only mode) */
    putAway(); shown = true;
    dialog.showModal(); layout(); renderFiles(); pagesUI();
    const chosen = sides.filter(s => s.desc);
    if (!chosen.length) {
      say('Choose two PDF files');
      /* nothing chosen yet: start from what is open. Two files are compared at once, in tab order
         (Swap turns them round); one is taken as the Original; of more, the user picks */
      if (TABS.length > 2) openFilesMenu(sides[0]);
      else TABS.forEach((t, i) => useOpen(sides[i], t));
      return;
    }
    /* same app session: resume what was chosen, on the same pages, with the same view and setup */
    say(chosen.length === 2 ? 'Reopening the comparison…' : 'Choose two PDF files');
    for (const s of chosen) if (s.st !== 'ok') {
      const t = tabOf(s), opt = { page: +s.page.value || 1, resume: true };
      if (t && !sameTab(s.desc, t)) useOpen(s, t, opt); else setSource(s, s.desc, opt); // its pages were changed meanwhile: as they are now
    }
  };
  $('#cmpSwap').onclick = () => {
    const [a, b] = sides.map(s => s.desc), [pa, pb] = sides.map(s => +s.page.value || 1); if (!a || !b) return;
    if (C.pick) pickEnd();
    setSource(sides[0], b, { page: pb }); setSource(sides[1], a, { page: pa });
  };
  $('#closeCompare').onclick = () => dialog.close();
  /* the close event comes a moment after closing: opened again before it, the comparison is put
     away first, and the late event must not clear the new one */
  dialog.onclose = () => { if (!dialog.open) putAway(); };
  function putAway() {
    if (!shown) return; shown = false;
    noteOff(true); closeMenu(); setFullCmp(false);
    { const s = N.done.length && sides.find(s => tabOf(s) === N.done[N.done.length - 1]); // the tab shows the page just commented on
      if (s && tabOf(s) === curTab && V.doc) goTo(s.last); }
    N.done = []; N.redo = [];
    C.gen++; dropDiffPic(); clearTimeout(detailT); clearTimeout(diffT);
    for (const task of renders) task.cancel(); // each running render cancelled exactly once
    renders.clear();
    for (const s of sides) { s.task = null; s.dtask = null; release(s); }
    sheets.replaceChildren(); C.panes = []; C.diff = null; C.diffBox = null; C.diffCls = null;
    if (C.pick) { const from = C.pickFrom; C.pick = null; C.pickFrom = null; if (from) C.mode = from; }
    C.drag = null;
  }
  sides.forEach(s => (s.page.disabled = true));
  renderFiles(); alignInputs(); pagesUI();

  const add = {
    'Original': 'الأصلي', 'Revised': 'المعدَّل', 'Difference': 'الفرق', 'page': 'صفحة', 'Sync': 'مزامنة', 'Align': 'محاذاة', 'Guide': 'المحور',
    'Use open file': 'استخدام الملف المفتوح', 'Reset view': 'إعادة العرض', 'Zoom out (−)': 'تصغير (−)', 'Zoom in (+)': 'تكبير (+)', 'Fit page (0)': 'ملاءمة الصفحة (0)', 'Fit width': 'ملاءمة العرض',
    'Reset zoom and pan': 'إعادة التكبير والإزاحة', 'Pan, zoom and page changes move both drawings together': 'الإزاحة والتكبير وتغيير الصفحة تحرك المخططين معًا',
    'Align Revised to Original': 'محاذاة المعدَّل على الأصلي', 'Move X': 'إزاحة س', 'Turn': 'تدوير', 'Scale': 'مقياس', 'Align by 2 points': 'محاذاة بنقطتين', 'Allow scale': 'السماح بتغيير المقياس',
    'Drag moves Revised': 'السحب يحرك المعدَّل', 'In Overlay and Difference, dragging moves the Revised drawing instead of the view': 'في التراكب والفرق يحرك السحب المخطط المعدَّل بدل العرض', 'Reset alignment': 'إلغاء المحاذاة',
    'Alignment changes only this view. Neither PDF is changed. Arrow keys move the Revised by 1 pt (Shift: 10), [ and ] turn it by 0.1°.': 'المحاذاة تغيّر هذا العرض فقط ولا يتغير أيٌّ من الملفين. مفاتيح الأسهم تزيح المعدَّل نقطة واحدة (مع Shift: عشرًا)، و[ و] تديره 0.1°.',
    'Show guide': 'إظهار المحور', 'Guide placement': 'موضع المحور', 'Same guide on both (follows alignment)': 'محور واحد للمخططين (يتبع المحاذاة)', 'Separate guide on each drawing': 'محور مستقل لكل مخطط',
    'Angle': 'الزاوية', 'Lock': 'قفل', 'Reset guide': 'إعادة المحور', 'Side by side': 'جنبًا إلى جنب', 'Overlay': 'تراكب', 'Opacity': 'الشفافية', 'Compare drawings': 'مقارنة المخططات',
    'Each drawing has its own guide; alignment is not used.': 'لكل مخطط محوره الخاص، ولا تُستخدم المحاذاة.',
    'Not aligned: the guide assumes both sheets line up as they are. Align first, or use a separate guide on each drawing.': 'غير محاذى: يفترض المحور أن اللوحتين متطابقتان كما هما. حاذِ أولًا، أو استخدم محورًا مستقلًا لكل مخطط.',
    'Guide follows the alignment': 'المحور يتبع المحاذاة', '2 points': 'نقطتان', 'manual': 'يدوية', 'turn': 'تدوير', 'move': 'إزاحة', 'scale': 'مقياس',
    'Click point 1 on the Original': 'انقر النقطة 1 على الأصلي', 'Click the same point 1 on the Revised': 'انقر النقطة 1 نفسها على المعدَّل', 'Click point 2 on the Original': 'انقر النقطة 2 على الأصلي', 'Click the same point 2 on the Revised': 'انقر النقطة 2 نفسها على المعدَّل',
    '(Esc cancels)': '(Esc للإلغاء)', 'The two points are too close together. Pick points far apart.': 'النقطتان متقاربتان جدًا. اختر نقطتين متباعدتين.', 'Aligned by 2 points.': 'تمت المحاذاة بنقطتين.',
    'Differs': 'الاختلاف', 'of the drawn lines': 'من الخطوط المرسومة', 'Changed ink pixels': 'نقاط الحبر المتغيّرة', 'Files': 'الملفات', 'visual estimate': 'تقدير بصري', 'the sheets differ in size or position; both are covered': 'اللوحتان تختلفان في المقاس أو الموضع، والمقارنة تشملهما معًا',
    'Pixels that differ between the two sheets as aligned, at screen resolution with a 1-pixel tolerance. It is a visual aid, not a CAD or engineering check.': 'النقاط التي تختلف بين اللوحتين بعد المحاذاة، بدقة الشاشة وبسماحية نقطة واحدة. إنها عون بصري، لا تحقق هندسي أو مقارنة CAD.', 'Check the page number': 'تحقق من رقم الصفحة', 'Choose two PDF files': 'اختر ملفي PDF',
    'This PDF needs a password. Open it in Rasm, then choose it from the open files.': 'هذا الملف محمي بكلمة مرور. افتحه في رسم ثم اختره من الملفات المفتوحة.',
    'Red: only in Original (removed)': 'أحمر: في الأصلي فقط (محذوف)', 'Blue: only in Revised (added)': 'أزرق: في المعدَّل فقط (مضاف)', 'Grey: in both': 'رمادي: في الاثنين',
    'Visual pixel difference after alignment, not an engineering interpretation. Lines within 1 pixel count as unchanged.': 'فرق بصري بالبكسل بعد المحاذاة، وليس تفسيرًا هندسيًا. الخطوط التي تبعد بكسلًا واحدًا أو أقل تُعدّ غير متغيرة.',
    'Drag to move the guide': 'اسحب لتحريك المحور', 'Drag to turn the guide (Shift: steps of 15°)': 'اسحب لتدوير المحور (مع Shift: خطوات 15°)', 'Original PDF': 'الملف الأصلي', 'Revised PDF': 'الملف المعدَّل',
  };
  for (const k in add) if (!(k in AR)) AR[k] = add[k];
  const add2 = {
    'Move': 'تحريك', 'Both': 'الاثنان', 'Pan and zoom both drawings together; their alignment stays': 'إزاحة المخططين وتكبيرهما معًا مع بقاء المحاذاة',
    'Drag or use the arrow keys to move only the Original': 'اسحب أو استخدم مفاتيح الأسهم لتحريك الأصلي وحده', 'Drag or use the arrow keys to move only the Revised': 'اسحب أو استخدم مفاتيح الأسهم لتحريك المعدَّل وحده',
    'Original is locked: it cannot be moved until you unlock it under Align': 'الأصلي مقفل: لا يتحرك حتى تفتح قفله من «محاذاة»', 'Revised is locked: it cannot be moved until you unlock it under Align': 'المعدَّل مقفل: لا يتحرك حتى تفتح قفله من «محاذاة»',
    'Fit both drawings in the window; alignment is kept': 'ملاءمة المخططين في النافذة مع بقاء المحاذاة', 'Page changes move both drawings together': 'تغيير الصفحة يحرك المخططين معًا',
    'Align Original to Revised': 'محاذاة الأصلي على المعدَّل', 'Lock Original': 'قفل الأصلي', 'Lock Revised': 'قفل المعدَّل', 'Reset all alignment': 'إلغاء كل المحاذاة',
    'Reset Original alignment': 'إلغاء محاذاة الأصلي', 'Reset Revised alignment': 'إلغاء محاذاة المعدَّل', 'Reset this layer': 'إلغاء محاذاة هذه الطبقة',
    'Alignment changes only this view. Neither PDF is changed. Arrow keys move the selected drawing by 1 pt (Shift: 10), [ and ] turn it by 0.1°.': 'المحاذاة تغيّر هذا العرض فقط ولا يتغير أيٌّ من الملفين. مفاتيح الأسهم تزيح المخطط المختار نقطة واحدة (مع Shift: عشرًا)، و[ و] تديره 0.1°.',
    'Page': 'صفحة', 'No file selected': 'لم يُختر ملف', 'Select Original PDF': 'اختر الملف الأصلي', 'Select Revised PDF': 'اختر الملف المعدَّل', 'Change file': 'تغيير الملف',
    'Change the Original file': 'تغيير الملف الأصلي', 'Change the Revised file': 'تغيير الملف المعدَّل', 'Retry': 'إعادة المحاولة', 'Use the new version': 'استخدام النسخة الجديدة',
    'New comparison': 'مقارنة جديدة', 'Clear both files, the alignment and the guide': 'مسح الملفين والمحاذاة والمحور', 'Opening…': 'جارٍ الفتح…', 'Drawing…': 'جارٍ الرسم…',
    'Hide the file choices': 'إخفاء اختيار الملفات', 'Show the file choices': 'إظهار اختيار الملفات', 'Reopening the comparison…': 'جارٍ استئناف المقارنة…',
    'The file could not be read. It may have been moved, renamed or deleted.': 'تعذّرت قراءة الملف؛ ربما نُقل أو غُيّر اسمه أو حُذف.',
    'This file has changed since you chose it. Use the new version, or choose another file.': 'تغيّر هذا الملف منذ اخترته. استخدم النسخة الجديدة أو اختر ملفًا آخر.',
    'Alignment was reset because the Original file changed.': 'أُلغيت المحاذاة لأن الملف الأصلي تغيّر.', 'Alignment was reset because the Revised file changed.': 'أُلغيت المحاذاة لأن الملف المعدَّل تغيّر.',
    'Start a new comparison?': 'بدء مقارنة جديدة؟', 'Both files, the alignment and the guide of this comparison are cleared. Neither PDF is changed.': 'سيُمسح الملفان والمحاذاة والمحور في هذه المقارنة، ولا يتغير أيٌّ من الملفين.',
    'Cancel': 'إلغاء', 'moves': 'يتحرك', 'stays': 'ثابت', 'no offset': 'بلا إزاحة',
  };
  for (const k in add2) if (!(k in AR)) AR[k] = add2[k];
  const add3 = {
    'Choose from this computer…': 'اختيار ملف من الحاسوب…', 'Swap': 'تبديل', 'Original becomes Revised, and Revised becomes Original': 'يصبح الأصلي معدَّلًا والمعدَّل أصليًا', 'Files open in Rasm': 'الملفات المفتوحة في رسم', 'On screen': 'المعروض الآن',
    'Full screen': 'ملء الشاشة', 'Exit full screen': 'إنهاء ملء الشاشة', 'Zoom level': 'نسبة التكبير', 'Choose a zoom level': 'اختيار نسبة التكبير', 'Fit page': 'ملاءمة الصفحة',
    'Previous page (Page Up)': 'الصفحة السابقة (Page Up)', 'Next page (Page Down)': 'الصفحة التالية (Page Down)',
    'Show only this drawing, larger': 'عرض هذا المخطط وحده مكبَّرًا', 'Show both drawings': 'عرض المخططين معًا',
  };
  Object.assign(add3, {
    'Comments': 'التعليقات', 'Comment on the drawings': 'التعليق على المخططين', 'Comment text': 'نص التعليق', 'Write the comment, then click outside': 'اكتب التعليق ثم انقر خارجه',
    'Cloud: drag around the change': 'سحابة: اسحب حول التغيير', 'Text: click where it goes': 'نص: انقر موضعه',
    'Comment with an arrow: drag from the spot to where the text goes': 'تعليق بسهم: اسحب من الموضع إلى مكان النص', 'Highlight: drag over an area': 'تظليل: اسحب فوق مساحة',
    'Undo the last comment made here (Ctrl+Z)': 'تراجع عن آخر تعليق أضفته هنا (Ctrl+Z)', 'Show or hide the comments of both files': 'إظهار تعليقات الملفين أو إخفاؤها',
    'Drag around the change. Esc ends.': 'اسحب حول التغيير. Esc للإنهاء.', 'Click where the text goes. Esc ends.': 'انقر حيث تريد النص. Esc للإنهاء.',
    'Drag from the spot to where the text goes. Esc ends.': 'اسحب من الموضع إلى مكان النص. Esc للإنهاء.', 'Drag over an area. Esc ends.': 'اسحب فوق مساحة. Esc للإنهاء.',
    'Comments go to the Original.': 'تُضاف التعليقات إلى الأصلي.', 'Comments go to the Revised.': 'تُضاف التعليقات إلى المعدَّل.',
    'Opening the Original in its tab…': 'جارٍ فتح الأصلي في تبويبه…', 'The Original could not be opened in a tab, so comments cannot be added to it.': 'تعذّر فتح الأصلي في تبويب، فلا يمكن إضافة تعليقات إليه.',
    'The Original is signed and locked. Comments cannot be added to it.': 'الأصلي موقّع ومقفل، فلا يمكن إضافة تعليقات إليه.',
    'Opening the Revised in its tab…': 'جارٍ فتح المعدَّل في تبويبه…', 'The Revised could not be opened in a tab, so comments cannot be added to it.': 'تعذّر فتح المعدَّل في تبويب، فلا يمكن إضافة تعليقات إليه.',
    'The Revised is signed and locked. Comments cannot be added to it.': 'المعدَّل موقّع ومقفل، فلا يمكن إضافة تعليقات إليه.',
  });
  for (const k in add3) if (!(k in AR)) AR[k] = add3[k];
  /* per-side page messages built at run time */
  ARP.push([/^(Original|Revised): page (\d+) no longer exists; showing the last page\.$/, (m, s, n) => (s === 'Original' ? 'الأصلي' : 'المعدَّل') + ': الصفحة ' + n + ' لم تعد موجودة، فعُرضت الصفحة الأخيرة.']);
})();

/* Two-point alignment: the similarity (turn + move, scale only when allowed) that takes the
 * Revised points Q1,Q2 onto the Original points P1,P2, expressed as the dialog's parameters
 * (move dx,dy; turn about the Revised sheet's centre; scale). Null when points are too close. */
function rasmAlign2(P, Q, w, h, allowScale) {
  const dP = { x: P[1].x - P[0].x, y: P[1].y - P[0].y }, dQ = { x: Q[1].x - Q[0].x, y: Q[1].y - Q[0].y };
  const lP = Math.hypot(dP.x, dP.y), lQ = Math.hypot(dQ.x, dQ.y);
  if (lP < 2 || lQ < 2) return null;
  const r = Math.atan2(dP.y, dP.x) - Math.atan2(dQ.y, dQ.x), s = allowScale ? lP / lQ : 1, c = Math.cos(r) * s, n = Math.sin(r) * s;
  const R = q => ({ x: c * q.x - n * q.y, y: n * q.x + c * q.y });
  const rq = R(Q[0]), t = { x: P[0].x - rq.x, y: P[0].y - rq.y };
  const ctr = { x: w / 2, y: h / 2 }, rc = R(ctr);
  let rot = r * 180 / Math.PI; rot = ((rot + 540) % 360) - 180;
  return { dx: t.x - ctr.x + rc.x, dy: t.y - ctr.y + rc.y, rot, sc: s };
}

/* what a pixel of the difference is: white, light line, dark line, removed, added (the larger the
   more it matters), and its colour as a little-endian RGBA number */
const DIFF_RGB = new Uint32Array([0xffffffff, 0xffc8c8c8, 0xff969696, 0xff2626dc, 0xffeb6325]);
/* a smaller picture (w x h, the first one's corner at ox, oy) of classes cw x ch at scale f: each
   pixel shows the most important of those under it, so no thin line and no change is lost */
function shrinkDiff(cls, cw, ch, f, w, h, ox, oy) {
  const o = new Uint8Array(w * h), X = new Int32Array(cw);
  for (let x = 0; x < cw; x++) { const v = Math.floor((x + 0.5) * f + ox); X[x] = v < 0 || v >= w ? -1 : v; }
  for (let y = 0; y < ch; y++) {
    const v = Math.floor((y + 0.5) * f + oy); if (v < 0 || v >= h) continue;
    for (let x = 0, i = y * cw, q = v * w; x < cw; x++, i++) { const c = cls[i]; if (c && X[x] >= 0 && o[q + X[x]] < c) o[q + X[x]] = c; }
  }
  return o;
}

/* Pixel difference of two RGBA images of the same size. Ink = darker than a threshold, which the
 * light grey of background lines passes too. A pixel
 * inked in only one image counts as changed only when the other has no ink within `tol` pixels,
 * which absorbs anti-aliasing and sub-pixel misregistration. Returns the coloured picture. */
function rasmDiff(A, B, W, H, tol) {
  const N = W * H, ma = new Uint8Array(N), mb = new Uint8Array(N), cls = new Uint8Array(N);
  for (let i = 0, j = 0; i < N; i++, j += 4) {
    const a = A[j] * 3 + A[j + 1] * 6 + A[j + 2], b = B[j] * 3 + B[j + 1] * 6 + B[j + 2];
    ma[i] = a < 2300 ? 1 : 0; mb[i] = b < 2300 ? 1 : 0; cls[i] = Math.min(a, b) < 1700 ? 2 : 1;
  }
  const dil = m => {
    if (!tol) return m;
    const h = new Uint8Array(N), o = new Uint8Array(N);
    for (let y = 0; y < H; y++) for (let x = 0, r = y * W; x < W; x++) {
      let v = 0; for (let d = -tol; d <= tol && !v; d++) { const xx = x + d; if (xx >= 0 && xx < W) v = m[r + xx]; } h[r + x] = v;
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let v = 0; for (let d = -tol; d <= tol && !v; d++) { const yy = y + d; if (yy >= 0 && yy < H) v = h[yy * W + x]; } o[y * W + x] = v;
    }
    return o;
  };
  const da = dil(ma), db = dil(mb);
  let removed = 0, added = 0, ink = 0;
  for (let i = 0; i < N; i++) {
    if (!ma[i] && !mb[i]) { cls[i] = 0; continue; }
    ink++;
    if (ma[i] && !db[i]) { cls[i] = 3; removed++; } else if (mb[i] && !da[i]) { cls[i] = 4; added++; }
  }
  return { cls, removed, added, ink };
}
