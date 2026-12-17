/* Page grid in Tools (Windows and desktop web; phones keep the plain lists).
 *
 * Merge: every page of every file as a thumbnail. Each file can give only some pages
 * ("1-3, 7") and can go at the start, at the end or after a page of the files above it.
 * Pages can then be dragged into any order, turned or left out before merging.
 *
 * Split, Rotate, Delete, PDF to images, Watermark and Text from scan: click pages instead of
 * typing their numbers. The page box and the grid stay in step both ways.
 *
 * Loaded after app.js, pages.js and secure.js; wraps renderTools and the Tools button the same
 * way secure.js does.
 */
'use strict';
(function () {
  if (typeof PHONE !== 'undefined' && PHONE) return;

  const add = {
    'Select all': 'تحديد الكل', 'Clear': 'مسح التحديد', 'Turn left': 'تدوير لليسار', 'Turn right': 'تدوير لليمين',
    'Leave out': 'استبعاد', 'Put back': 'إرجاع', 'Reset order': 'إعادة الترتيب الأصلي', 'Bigger thumbnails': 'صور مصغّرة أكبر', 'Smaller thumbnails': 'صور مصغّرة أصغر',
    'All pages': 'كل الصفحات', 'Pages': 'الصفحات', 'Place': 'الموضع', 'At the end': 'في النهاية', 'At the start': 'في البداية', 'After page…': 'بعد الصفحة…',
    'Page number': 'رقم الصفحة', 'Loading pages…': 'جارٍ تحميل الصفحات…',
    'This file has a password. Remove it first (Tools, Password).': 'هذا الملف محمي بكلمة مرور. أزلها أولاً (الأدوات، كلمة المرور).',
    'Could not read this file.': 'تعذّرت قراءة هذا الملف.',
    'Click pages to choose them. Shift+click picks a run of pages.': 'انقر الصفحات لاختيارها. Shift مع النقر يختار مجموعة متتالية.',
    'Drag pages to change the order. Click to select, then turn or leave out.': 'اسحب الصفحات لتغيير ترتيبها. انقر للتحديد ثم دوّر أو استبعد.',
    'Move earlier': 'نقل للأمام', 'Move later': 'نقل للخلف',
    'Merge PDFs': 'دمج ملفات PDF',
    'Add files, choose which pages of each to use and where they go, then drag pages into any order.': 'أضف الملفات، واختر الصفحات المطلوبة من كل ملف وموضعها، ثم اسحب الصفحات لترتيبها كما تشاء.',
    'Every page was left out. Put some back first.': 'استُبعدت كل الصفحات. أرجع بعضها أولاً.',
    'Add at least 2 files': 'أضف ملفين على الأقل', 'Move up': 'نقل لأعلى', 'Remove': 'إزالة',
    'left out': 'مستبعدة', 'Pages to use, e.g. 1-3, 7 (empty = all)': 'الصفحات المطلوبة، مثل 1-3، 7 (فارغ = الكل)',
  };
  for (const k in add) if (!(k in AR)) AR[k] = add[k];
  ARP.push(
    [/^(\d+) of (\d+) pages chosen$/, 'اختيرت $1 من $2 صفحة'],
    [/^(\d+) pages? in the merged file$/, 'عدد صفحات الملف المدمج: $1'],
    [/^(\d+) pages? from (\d+) files? merged\.$/, 'دُمجت $1 صفحة من $2 ملفات.'],
    [/^(.+): out of range$/, '$1: خارج النطاق'],
  );
  if (LANG === 'ar') trTree(document.body);

  TD.merge = ['Merge PDFs', 'Add files, choose which pages of each to use and where they go, then drag pages into any order.'];
  const PAGETOOLS = ['split', 'rotate', 'delete', 'toimg', 'mark', 'ocr', 'hf'];
  const COLORS = 6;

  /* ---------- markup ---------- */
  const grid = document.createElement('div');
  grid.id = 'tgrid'; grid.hidden = true;
  grid.innerHTML = '<div class="gbar"><span id="ginfo" aria-live="polite"></span><span class="gsp"></span>' +
    '<button data-g="all" class="p">Select all</button><button data-g="none" class="p">Clear</button>' +
    '<button data-g="rl" class="m ib" title="Turn left" aria-label="Turn left">' + icon('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>') + '</button>' +
    '<button data-g="rr" class="m ib" title="Turn right" aria-label="Turn right">' + icon('<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>') + '</button>' +
    '<button data-g="prev" class="m">Move earlier</button><button data-g="next" class="m">Move later</button>' +
    '<button data-g="out" class="m">Leave out</button><button data-g="reset" class="m">Reset order</button>' +
    '<button data-g="size" class="ib" title="Bigger thumbnails" aria-label="Bigger thumbnails">' + icon('<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>') + '</button></div>' +
    '<p class="note" id="ghelp"></p><div id="gpages" role="listbox" aria-multiselectable="true"></div>';
  $('#tOptions').append(grid);
  $('#trange').dir = 'ltr'; // "1-3, 5" reads the same in Arabic
  const gp = $('#gpages');

  /* ---------- per-file page source: page count and thumbnails ---------- */
  // f._g: promise of {n, thumb(p, w) -> blob URL}. The open document uses the engine (Windows) or
  // the pdf.js document already open; other files get their own pdf.js document.
  function source(f) {
    if (f._g && f._gdoc === (f.cur ? V.doc : 1)) return f._g;
    // the open document changed under this entry (tab switch, reload): its pictures are of the old one
    if (f._g && f.cur) dropThumbs(f);
    f._gdoc = f.cur ? V.doc : 1;
    f._g = (async () => {
      if (f.cur) {
        if (!V.doc) throw Error('Open a PDF first');
        if (V.native) return { n: V.doc.numPages, thumb: async (p, w) => URL.createObjectURL(new Blob([await inv('pdf_render', { page: p, width: w, prio: 0 })], { type: 'image/png' })) };
        const d = V.doc; return { n: d.numPages, doc: d, thumb: (p, w) => pjThumb(d, p, w) };
      }
      if (f._path && T && !V.noNative) {
        // the engine reads only the pages it shows, so a 1 GB drawing set is never loaded here
        const peek = async (p, w) => new Uint8Array(await inv('pdf_peek', { path: f._path, page: p, width: w }));
        const first = await peek(0, 64), n = new DataView(first.buffer, first.byteOffset, 4).getUint32(0, true);
        return { n, thumb: async (p, w) => URL.createObjectURL(new Blob([(await peek(p, w)).subarray(4)], { type: 'image/jpeg' })) };
      }
      const d = await pj().getDocument({ data: await srcBytes(f) }).promise;
      return { n: d.numPages, doc: d, own: true, thumb: (p, w) => pjThumb(d, p, w) };
    })();
    f._g.catch(e => { f._err = e && (e.name === 'PasswordException' || /password/i.test(String(e.message || e))) ? 'This file has a password. Remove it first (Tools, Password).' : 'Could not read this file.'; });
    return f._g;
  }
  async function pjThumb(d, p, w) {
    const pg = await d.getPage(p + 1), v1 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: w / v1.width });
    const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    await pg.render({ canvasContext: x, viewport: vp }).promise;
    const b = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.8)); c.width = c.height = 0;
    return URL.createObjectURL(b);
  }
  function dropThumbs(f) { if (f._th) { f._th.forEach(u => u.then(x => URL.revokeObjectURL(x)).catch(() => { })); f._th = null; } }
  function forget(f) {
    dropThumbs(f);
    if (f._g && !f.cur) f._g.then(s => s.own && s.doc.destroy && s.doc.destroy()).catch(() => { });
    f._g = null;
  }

  /* ---------- state ---------- */
  // order: [{id, f, p, rot, out}] = the pages of the merged file (merge) or of the one file.
  // gen: the newest grid build (an older one that finishes later is dropped); seen: every file whose
  // pages were drawn, so their picture URLs and pdf.js copies are let go when they leave Tools
  const G = { order: [], sel: new Set(), anchor: null, mode: '', uid: 0, big: false, ready: Promise.resolve(), key: '', gen: 0, seen: new Set() };
  const docIds = new WeakMap(); let docSeq = 0;
  const docId = d => { if (!d) return 0; if (!docIds.has(d)) docIds.set(d, ++docSeq); return docIds.get(d); };
  const fileNo = f => tfiles.indexOf(f);
  const letter = i => String.fromCharCode(65 + (i % 26));

  /* Builds the merge order from the files, each one's page list and where it goes. Turned and
     left-out pages stay that way; a hand-made order is rebuilt. */
  async function buildMerge(gen = ++G.gen) {
    const files = tfiles.slice(), info = await Promise.all(files.map(f => source(f).catch(() => null)));
    if (gen !== G.gen || files.some((f, i) => f !== tfiles[i]) || files.length !== tfiles.length) return;
    const order = [];
    files.forEach((f, i) => {
      const s = info[i]; f._bad = '';
      if (!s) return;
      f._n = s.n;
      let pages = [...Array(s.n).keys()];
      if (f._rng && f._rng.trim()) { try { pages = parseRanges(f._rng, s.n); } catch (e) { f._bad = errMsg(e); } }
      const items = pages.map(p => ({ id: ++G.uid, f, p, rot: (f._rot && f._rot[p]) || 0, out: !!(f._off && f._off.has(p)) }));
      let at = order.length;
      if (i > 0 && f._at === 'start') at = 0;
      else if (i > 0 && f._at === 'after') at = Math.max(0, Math.min(order.length, parseInt(f._after, 10) || 0));
      order.splice(at, 0, ...items);
    });
    G.order = order; G.sel.clear(); G.anchor = null;
    paint(); rowNotes();
  }
  async function buildOne(gen = ++G.gen) {
    const f = tfiles[0] || (tt === 'ocr' && V.doc ? docEntry()[0] || { name: V.src.name, cur: true, _src: V.src } : null);
    if (!f) { G.order = []; paint(); return; }
    if (tt === 'ocr' && !f.cur) f.cur = true;
    let s; try { s = await source(f); } catch (e) { if (gen === G.gen) { G.order = []; paint(); } return; }
    if (gen !== G.gen) return; // a newer build (another tool, file or document) took over
    G.order = [...Array(s.n).keys()].map(p => ({ id: ++G.uid, f, p, rot: 0, out: false }));
    G.sel = new Set(fromRange()); paint();
  }
  function rebuild() {
    G.ready = (G.mode === 'merge' ? buildMerge() : buildOne()).then(() => prune(), e => { $('#tmsg').textContent = 'Error: ' + errMsg(e); });
    return G.ready;
  }

  /* ---------- page box <-> selection (one-file tools) ---------- */
  function fromRange() {
    const v = $('#trange').value.trim(), n = G.order.length, out = new Set();
    if (!v || !n) return out;
    for (const part of v.split(',')) {
      const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/); if (!m) continue;
      const a = Math.max(1, +m[1]), b = Math.min(n, +(m[2] || m[1]));
      for (let i = a; i <= b; i++) out.add(G.order[i - 1].id);
    }
    return out;
  }
  function toRange() {
    const nums = G.order.map((it, i) => G.sel.has(it.id) ? i + 1 : 0).filter(Boolean), r = [];
    for (let i = 0; i < nums.length;) { let j = i; while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++; r.push(j > i ? nums[i] + '-' + nums[j] : String(nums[i])); i = j + 1; }
    $('#trange').value = r.join(', ');
    $('#trange').dispatchEvent(new Event('input'));
  }

  /* ---------- drawing the grid ---------- */
  let io = null;
  function paint() {
    if (io) io.disconnect();
    const merge = G.mode === 'merge', tw = merge ? (G.big ? 220 : 140) : (G.big ? 150 : 96);
    gp.style.setProperty('--tw', tw + 'px');
    gp.classList.toggle('merge', merge);
    const fr = document.createDocumentFragment();
    G.order.forEach((it, k) => {
      const d = document.createElement('div'), fi = fileNo(it.f);
      d.className = 'gp' + (G.sel.has(it.id) ? ' on' : '') + (it.out ? ' out' : '');
      d.dataset.id = it.id; d.tabIndex = 0; d.setAttribute('role', 'option'); d.setAttribute('aria-selected', G.sel.has(it.id));
      d.innerHTML = '<div class="im"><i style="transform:rotate(' + it.rot + 'deg)"></i></div><span>' +
        (merge && tfiles.length > 1 ? '<b class="fb c' + (fi % COLORS) + '" title="' + esc(it.f.name) + '">' + letter(fi) + '</b>' : '') +
        '<bdi>' + (merge ? (it.p + 1) : (k + 1)) + '</bdi></span>' + (it.out ? '<small>left out</small>' : '');
      fr.appendChild(d);
    });
    gp.innerHTML = ''; gp.appendChild(fr);
    io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { io.unobserve(e.target); draw(e.target); } }), { root: gp, rootMargin: '200px' });
    [...gp.children].forEach(c => io.observe(c));
    info();
  }
  const item = id => G.order.find(it => it.id === +id);
  function draw(d) {
    const it = item(d.dataset.id); if (!it) return;
    const f = it.f, w = G.big ? 440 : 280;
    f._th = f._th || new Map(); G.seen.add(f);
    const key = it.p + ':' + w;
    if (!f._th.has(key)) f._th.set(key, source(f).then(s => s.thumb(it.p, w)));
    const map = f._th;
    // pictures let go meanwhile (Tools closed, file left): their URL is no longer valid
    map.get(key).then(u => { if (f._th !== map) return; const i = d.querySelector('.im i'); if (i && !i.firstChild) { const im = new Image(); im.alt = ''; im.src = u; i.appendChild(im); } }).catch(() => { });
  }
  function info() {
    const merge = G.mode === 'merge', n = G.order.length;
    let t = '';
    if (merge) t = n ? G.order.filter(it => !it.out).length + (G.order.filter(it => !it.out).length === 1 ? ' page' : ' pages') + ' in the merged file' : '';
    else if (n) t = G.sel.size + ' of ' + n + ' pages chosen';
    $('#ginfo').textContent = t;
    $('#ghelp').textContent = merge ? 'Drag pages to change the order. Click to select, then turn or leave out.' : 'Click pages to choose them. Shift+click picks a run of pages.';
    grid.querySelectorAll('.m').forEach(b => b.hidden = !merge);
    const out = grid.querySelector('[data-g="out"]'), sel = G.order.filter(it => G.sel.has(it.id));
    out.textContent = sel.length && sel.every(it => it.out) ? 'Put back' : 'Leave out';
    grid.querySelectorAll('[data-g="rl"],[data-g="rr"],[data-g="out"],[data-g="prev"],[data-g="next"]').forEach(b => b.disabled = !G.sel.size);
    const sz = grid.querySelector('[data-g="size"]'); sz.title = sz.ariaLabel = G.big ? 'Smaller thumbnails' : 'Bigger thumbnails';
  }
  function select(id, e) {
    const ids = G.order.map(it => it.id), merge = G.mode === 'merge';
    if (e.shiftKey && G.anchor != null && ids.includes(G.anchor)) {
      const a = ids.indexOf(G.anchor), b = ids.indexOf(id);
      if (merge && !(e.ctrlKey || e.metaKey)) G.sel.clear();
      ids.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(x => G.sel.add(x));
    } else if (merge && !(e.ctrlKey || e.metaKey)) {
      const only = G.sel.size === 1 && G.sel.has(id); G.sel.clear(); if (!only) G.sel.add(id); G.anchor = id;
    } else { G.sel.has(id) ? G.sel.delete(id) : G.sel.add(id); G.anchor = id; }
    gp.querySelectorAll('.gp').forEach(d => { const on = G.sel.has(+d.dataset.id); d.classList.toggle('on', on); d.setAttribute('aria-selected', on); });
    if (!merge) toRange();
    info();
  }
  gp.addEventListener('click', e => { const d = e.target.closest('.gp'); if (d) select(+d.dataset.id, e); });
  gp.addEventListener('keydown', e => {
    const d = e.target.closest('.gp'); if (!d) return;
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); select(+d.dataset.id, e); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && G.mode === 'merge' && G.sel.size) { e.preventDefault(); act('out'); }
    else if ((e.ctrlKey || e.metaKey) && (e.key === 'ArrowRight' || e.key === 'ArrowLeft') && G.mode === 'merge') { e.preventDefault(); nudge(((e.key === 'ArrowRight') !== (document.dir === 'rtl')) ? 1 : -1); }
    else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const s = (e.key === 'ArrowRight') !== (document.dir === 'rtl') ? d.nextElementSibling : d.previousElementSibling; if (s) { e.preventDefault(); s.focus(); } }
  });

  /* remember turns and left-out pages on the file, so a rebuild (new page list) keeps them */
  function keep(it) {
    const f = it.f; f._rot = f._rot || {}; f._off = f._off || new Set();
    if (it.rot) f._rot[it.p] = it.rot; else delete f._rot[it.p];
    it.out ? f._off.add(it.p) : f._off.delete(it.p);
  }
  function act(g) {
    const sel = G.order.filter(it => G.sel.has(it.id));
    if (g === 'all') { G.sel = new Set(G.order.map(it => it.id)); if (G.mode !== 'merge') toRange(); paint(); return; }
    if (g === 'none') { G.sel.clear(); if (G.mode !== 'merge') toRange(); paint(); return; }
    if (g === 'size') { G.big = !G.big; paint(); return; }
    if (g === 'reset') { tfiles.forEach(f => { f._rot = {}; f._off = new Set(); }); rebuild(); return; }
    if (!sel.length) return;
    if (g === 'rl' || g === 'rr') sel.forEach(it => { it.rot = (((it.rot + (g === 'rl' ? -90 : 90)) % 360) + 360) % 360; keep(it); });
    if (g === 'prev' || g === 'next') { nudge(g === 'prev' ? -1 : 1); return; }
    if (g === 'out') { const back = sel.every(it => it.out); sel.forEach(it => { it.out = !back; keep(it); }); }
    paint();
  }
  grid.querySelector('.gbar').addEventListener('click', e => { const b = e.target.closest('[data-g]'); if (b) act(b.dataset.g); });

  /* Drag to reorder (merge) with the pointer, not HTML5 drag and drop: in the Windows app the
     window takes drag and drop for files dropped from Explorer, so HTML5 drags never arrive.
     Moves the page under the pointer, or every selected page if it is one of them. */
  let drag = null, justDragged = false;
  const clearMarks = () => gp.querySelectorAll('.db,.da').forEach(x => x.classList.remove('db', 'da'));
  const spotAt = (x, y) => {
    const el = document.elementFromPoint(x, y), d = el && el.closest && el.closest('#gpages .gp'); if (!d) return null;
    const r = d.getBoundingClientRect(), right = x > r.left + r.width / 2; return { d, after: document.dir === 'rtl' ? !right : right };
  };
  function moveTo(moving, target, after) {
    if (moving.has(target)) return false;
    const picked = G.order.filter(it => moving.has(it.id)), rest = G.order.filter(it => !moving.has(it.id));
    let at = rest.findIndex(it => it.id === target); if (at < 0) return false; if (after) at++;
    rest.splice(at, 0, ...picked); G.order = rest; return true;
  }
  gp.addEventListener('pointerdown', e => {
    if (G.mode !== 'merge' || e.button !== 0) return;
    const d = e.target.closest('.gp'); if (!d) return;
    drag = { id: +d.dataset.id, x: e.clientX, y: e.clientY, on: false, pid: e.pointerId };
  });
  gp.addEventListener('pointermove', e => {
    if (!drag) return;
    if (!drag.on) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
      drag.on = true; drag.moving = G.sel.has(drag.id) ? new Set(G.sel) : new Set([drag.id]);
      try { gp.setPointerCapture(drag.pid); } catch (err) { }
      gp.querySelectorAll('.gp').forEach(x => { if (drag.moving.has(+x.dataset.id)) x.classList.add('drag'); });
      const im = gp.querySelector('.gp[data-id="' + drag.id + '"] img');
      drag.ghost = document.createElement('div'); drag.ghost.className = 'gghost';
      drag.ghost.innerHTML = (im ? '<img src="' + im.src + '" alt="">' : '') + (drag.moving.size > 1 ? '<b>' + drag.moving.size + '</b>' : '');
      document.body.appendChild(drag.ghost);
    }
    e.preventDefault();
    drag.ghost.style.left = (e.clientX + 12) + 'px'; drag.ghost.style.top = (e.clientY + 12) + 'px';
    clearMarks(); const s = spotAt(e.clientX, e.clientY); if (s && !drag.moving.has(+s.d.dataset.id)) s.d.classList.add(s.after ? 'da' : 'db');
    // scroll the grid when the pointer is near its top or bottom edge
    const r = gp.getBoundingClientRect();
    if (e.clientY < r.top + 30) gp.scrollTop -= 14; else if (e.clientY > r.bottom - 30) gp.scrollTop += 14;
  });
  function endDrag(e, drop) {
    if (!drag) return;
    const dd = drag; drag = null; clearMarks();
    if (dd.ghost) dd.ghost.remove();
    gp.querySelectorAll('.drag').forEach(x => x.classList.remove('drag'));
    if (!dd.on) return;
    justDragged = true; setTimeout(() => { justDragged = false; }, 0);
    const s = drop && spotAt(e.clientX, e.clientY);
    if (s && moveTo(dd.moving, +s.d.dataset.id, s.after)) paint();
  }
  gp.addEventListener('pointerup', e => endDrag(e, true));
  gp.addEventListener('pointercancel', e => endDrag(e, false));
  gp.addEventListener('click', e => { if (justDragged) { e.stopPropagation(); e.preventDefault(); } }, true);
  gp.addEventListener('dragstart', e => e.preventDefault()); // no native drag of the thumbnails

  /* move the selected pages one place earlier or later (buttons, Ctrl+arrows) */
  function nudge(dir) {
    if (!G.sel.size) return;
    const o = G.order, idx = o.map((it, i) => G.sel.has(it.id) ? i : -1).filter(i => i >= 0);
    if (dir < 0 ? idx[0] === 0 : idx[idx.length - 1] === o.length - 1) return;
    (dir < 0 ? idx : idx.slice().reverse()).forEach(i => { const j = i + dir; [o[i], o[j]] = [o[j], o[i]]; });
    paint();
    const f = gp.querySelector('.gp.on'); if (f) { f.focus({ preventScroll: true }); f.scrollIntoView({ block: 'nearest' }); }
  }

  /* ---------- merge: page list and place for each file ---------- */
  function rows() {
    const lis = $('#tlist').children;
    tfiles.forEach((f, i) => {
      const li = lis[i]; if (!li || li.querySelector('.mrow')) return;
      if (tfiles.length > 1) li.querySelector('span').insertAdjacentHTML('beforebegin', '<b class="fb c' + (i % COLORS) + '">' + letter(i) + '</b>');
      const r = document.createElement('div'); r.className = 'mrow';
      r.innerHTML = '<label class="ml">Pages</label><input data-mr="' + i + '" dir="ltr" type="text" inputmode="numeric" placeholder="All pages" title="Pages to use, e.g. 1-3, 7 (empty = all)" aria-label="Pages" value="' + esc(f._rng || '') + '">' +
        (i > 0 ? '<label class="ml">Place</label><select data-ma="' + i + '" aria-label="Place"><option value="end">At the end</option><option value="start">At the start</option><option value="after">After page…</option></select>' +
          '<input data-mn="' + i + '" type="number" min="0" step="1" aria-label="Page number" value="' + esc(f._after || '') + '"' + (f._at === 'after' ? '' : ' hidden') + '>' : '') +
        '<small class="mnote" data-mt="' + i + '"></small>';
      // the list re-renders on any click (its ✕ and ↑ buttons); keep clicks in these boxes to themselves
      r.addEventListener('click', e => e.stopPropagation());
      li.appendChild(r);
      const s = r.querySelector('select'); if (s) s.value = f._at || 'end';
    });
    rowNotes();
  }
  function rowNotes() {
    tfiles.forEach((f, i) => {
      const n = $('#tlist').querySelector('[data-mt="' + i + '"]'); if (!n) return;
      n.textContent = f._err || f._bad || (f._n ? f._n + (f._n === 1 ? ' page' : ' pages') : '');
      n.classList.toggle('bad', !!(f._err || f._bad));
    });
  }
  let soon = 0;
  $('#tlist').addEventListener('input', e => {
    const t = e.target, i = +(t.dataset.mr ?? t.dataset.ma ?? t.dataset.mn), f = tfiles[i]; if (!f) return;
    if (t.dataset.mr != null) f._rng = t.value;
    if (t.dataset.ma != null) { f._at = t.value; const n = $('#tlist').querySelector('[data-mn="' + i + '"]'); n.hidden = t.value !== 'after'; if (!n.hidden) n.focus(); }
    if (t.dataset.mn != null) f._after = t.value;
    clearTimeout(soon); soon = setTimeout(rebuild, 350);
  });
  // the list's own ✕ and ↑ buttons: keep each file's choices, forget removed files
  $('#tlist').addEventListener('click', e => { if (tJob) return; if (e.target.dataset.x != null) { const f = tfiles[+e.target.dataset.x]; if (f) forget(f); } }, true);
  // files that left Tools (another tool chosen, the open document changed, Explorer replaced the
  // list): their picture URLs and their own pdf.js copies go. Never while a run uses them.
  function prune() {
    if (tJob) return;
    const keep = new Set(tfiles); G.order.forEach(it => keep.add(it.f));
    G.seen.forEach(f => { if (!keep.has(f)) { forget(f); G.seen.delete(f); } });
  }

  /* ---------- hooking into Tools ---------- */
  const on = () => tt === 'ocr' && ocrImage ? false : tt === 'merge' ? tfiles.length > 0 : tfiles.length <= 1 && PAGETOOLS.includes(tt) && (tt !== 'split' || $('#tsplit').value === 'range') && (tfiles.length > 0 || (tt === 'ocr' && !!V.doc));
  const _render = renderTools;
  renderTools = function () {
    _render();
    const show = on(), mode = tt === 'merge' ? 'merge' : 'one';
    grid.hidden = !show; $('#tools').classList.toggle('wide', show);
    // Merge: the pages take most of the window, the files sit in compact one-line rows above
    $('#tools').classList.toggle('mergeview', show && tt === 'merge');
    if (!show) { G.order = []; G.key = ''; G.gen++; prune(); return; }
    prune();
    if (mode === 'merge') { rows(); $('#tdrop').classList.add('slim'); }
    const key = tt + '|' + tfiles.map(f => f.cur ? 'cur' + docId(V.doc) : f.name + (f._path || f.size || '')).join('|') + '|' + docId(V.doc) + ':' + (V.doc ? V.doc.numPages : 0);
    if (key !== G.key || mode !== G.mode) { G.mode = mode; G.key = key; if (mode === 'merge') $('#ginfo').textContent = 'Loading pages…'; rebuild(); }
    else if (mode === 'merge') rowNotes();
  };
  $('#trange').addEventListener('input', e => {
    if (!e.isTrusted || G.mode !== 'one' || grid.hidden) return;
    G.sel = new Set(fromRange());
    gp.querySelectorAll('.gp').forEach(d => { const o = G.sel.has(+d.dataset.id); d.classList.toggle('on', o); d.setAttribute('aria-selected', o); });
    info();
  });
  $('#tsplit').addEventListener('change', () => renderTools());
  // Tools closed: the pictures go (they come back on reopen) and so do the pdf.js copies of picked
  // files, unless a run still uses them: then when it ends (tjobend) if Tools is still closed
  function release() {
    G.seen.forEach(f => tJob ? dropThumbs(f) : forget(f)); if (!tJob) G.seen.clear();
    tfiles.forEach(f => tJob ? dropThumbs(f) : forget(f));
    G.key = ''; G.gen++;
    if (io) { io.disconnect(); io = null; }
  }
  $('#tools').addEventListener('close', release);
  $('#tools').addEventListener('tjobend', () => { if (!$('#tools').open) release(); });

  /* ---------- merging in the chosen order ---------- */
  const _go = $('#tgo').onclick;
  $('#tgo').onclick = async e => {
    if (tt !== 'merge' || licLocked) return _go(e);
    const msg = $('#tmsg');
    if (usesLeft() <= 0) { msg.innerHTML = '<b>Daily free limit reached.</b> Unlock unlimited use to continue.'; return; }
    $('#tgo').disabled = true; msg.textContent = 'Working…'; lastSaved = null;
    const doneMsg = h => { msg.innerHTML = h; if (lastSaved) { msg.insertAdjacentHTML('beforeend', '<div style="margin-top:10px"><button id="tOpen" class="pri">Open file</button></div>'); $('#tOpen').onclick = () => { $('#tools').close(); openSaved(lastSaved); }; } };
    try {
      if (tfiles.length < 2) throw Error('Add at least 2 files');
      if (G.mode !== 'merge' || !G.order.length) { G.mode = 'merge'; await buildMerge(); } else await G.ready;
      const bad = tfiles.find(f => f._err || f._bad); if (bad) throw Error(bad.name + ': ' + (bad._err || bad._bad));
      const order = G.order.filter(it => !it.out);
      if (!order.length) throw Error('Every page was left out. Put some back first.');
      const used = new Set(order.map(it => it.f)).size;
      const rebuilt = await mergeOrder(order, msg);
      doneMsg('<b>Done.</b> ' + order.length + (order.length === 1 ? ' page' : ' pages') + ' from ' + used + (used === 1 ? ' file' : ' files') + ' merged.' +
        (rebuilt.length ? '<br><small>' + rebuilt.map(esc).join(', ') + ' had an unusual structure, so ' + (rebuilt.length > 1 ? 'those pages were' : 'its pages were') + ' rebuilt as images (text in them is no longer selectable).</small>' : ''));
      useOne();
    } catch (err) { const s = errMsg(err); msg.textContent = s === 'Save cancelled' ? '' : 'Error: ' + s; }
    if (!tJob) renderTools(); // otherwise the run's owner (extras.js) draws the button when it ends
  };

  /* order: [{f, p, rot}] -> one PDF, by the engine when it can read every file, else pdf-lib */
  async function mergeOrder(order, msg) {
    if (tnative()) {
      const pieces = [], turns = [];
      order.forEach((it, k) => {
        const last = pieces[pieces.length - 1];
        if (last && last._f === it.f) last.pages.push(it.p);
        else pieces.push(Object.assign({ _f: it.f, pages: [it.p] }, tpiece(it.f)));
        if (it.rot) turns.push([k, it.rot]);
      });
      pieces.forEach(p => delete p._f);
      await nativeOne({ name: 'merged.pdf', pieces, turns });
      return [];
    }
    const out = await PDFDocument.create(), copied = new Map(), rebuilt = [], forms = [];
    for (const f of new Set(order.map(it => it.f))) {
      const want = [...new Set(order.filter(it => it.f === f).map(it => it.p))];
      try {
        const d = await PDFDocument.load(await tbytes(f), { ignoreEncryption: true, throwOnInvalidObject: false });
        const pgs = await out.copyPages(d, want); copied.set(f, new Map(want.map((p, i) => [p, pgs[i]])));
        forms.push(d);
      } catch (e1) { copied.set(f, null); rebuilt.push(f.name); }
    }
    for (const it of order) {
      const m = copied.get(it.f); let pg;
      if (m) { pg = m.get(it.p); m.delete(it.p); }
      if (!pg) { // unusual structure (or the same page twice): draw it as a picture
        msg.textContent = 'Working… repairing ' + it.f.name;
        if (it.f.cur) tCheck();
        const s = await source(it.f), d = s.doc || await pj().getDocument({ data: (await tbytes(it.f)).slice(0) }).promise;
        const p = await d.getPage(it.p + 1), v1 = p.getViewport({ scale: 1 }), sc = Math.min(2.2, 4000 / Math.max(v1.width, v1.height)), vp = p.getViewport({ scale: sc });
        const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
        const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
        await p.render({ canvasContext: x, viewport: vp }).promise;
        const jb = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.88)), img = await out.embedJpg(new Uint8Array(await jb.arrayBuffer()));
        pg = out.addPage([v1.width, v1.height]); pg.drawImage(img, { x: 0, y: 0, width: v1.width, height: v1.height }); c.width = c.height = 0;
        if (s.doc !== d && d.destroy) d.destroy();
      } else out.addPage(pg);
      if (it.rot) pg.setRotation(degrees(((pg.getRotation().angle + it.rot) % 360 + 360) % 360));
    }
    mergeForms(out, forms);
    await save(await out.save({ useObjectStreams: true }), 'merged.pdf');
    return rebuilt;
  }

  /* F-06: copyPages brings the pages' form widgets (and, through /Parent, their fields) but not
     the catalog's /AcroForm, so other readers showed dead fields. The fields of the merged pages
     are listed in a new /AcroForm. Policy: fields keep working and keep their values; a field
     whose top-level name is already used by another file is renamed "name_2", "name_3"… (two
     fields with one name would share one value); widgets of pages that were left out are dropped
     from their fields. The files' default form resources (fonts) and appearance flag come along.
     XFA forms are not carried over (only their AcroForm part). */
  function mergeForms(out, srcs) {
    const { PDFName, PDFDict, PDFArray, PDFRef, PDFString, PDFBool, PDFObjectCopier } = PDFLib;
    const N = PDFName.of, ctx = out.context, L = v => v instanceof PDFRef ? ctx.lookup(v) : v;
    // every widget now on a page of the merged file, and the top-level field each belongs to
    const onPage = new Set(), roots = [];
    for (const pg of out.getPages()) {
      const an = pg.node.lookup(N('Annots')); if (!(an instanceof PDFArray)) continue;
      for (let i = 0; i < an.size(); i++) {
        const v = an.get(i), o = an.lookup(i);
        if (!(o instanceof PDFDict) || o.lookup(N('Subtype')) !== N('Widget')) continue;
        onPage.add(v); onPage.add(o);
        let r = v, ro = o, guard = 0;
        while (ro.get(N('Parent')) instanceof PDFRef && guard++ < 32) { r = ro.get(N('Parent')); ro = ctx.lookup(r); if (!(ro instanceof PDFDict)) break; }
        if (ro instanceof PDFDict && r instanceof PDFRef && !roots.includes(r)) roots.push(r);
      }
    }
    if (!roots.length) return;
    // drop widgets that are not on any page (their pages were left out), and fields left empty
    const prune = v => {
      const o = L(v); if (!(o instanceof PDFDict)) return false;
      const k = o.lookup(N('Kids'));
      if (!(k instanceof PDFArray) || !k.size()) return o.lookup(N('Subtype')) === N('Widget') ? onPage.has(v) || onPage.has(o) : true;
      for (let i = k.size() - 1; i >= 0; i--) if (!prune(k.get(i))) k.remove(i);
      return k.size() > 0;
    };
    const used = new Set(), fields = [];
    for (const r of roots) {
      if (!prune(r)) continue;
      const o = ctx.lookup(r), t = o.lookup(N('T'));
      if (t && t.decodeText) {
        const name = t.decodeText(); let nm = name, k = 2;
        while (used.has(nm)) nm = name + '_' + k++;
        used.add(nm); if (nm !== name) o.set(N('T'), PDFString.of(nm));
      }
      fields.push(r);
    }
    if (!fields.length) return;
    const af = ctx.obj({}); af.set(N('Fields'), ctx.obj(fields));
    let need = false, da = null; const dr = ctx.obj({});
    for (const d of srcs) {
      const sa = d.catalog.lookup(N('AcroForm')); if (!(sa instanceof PDFDict)) continue;
      if (sa.lookup(N('NeedAppearances')) === PDFBool.True) need = true;
      const cp = PDFObjectCopier.for(d.context, ctx);
      if (!da && sa.get(N('DA'))) da = cp.copy(sa.get(N('DA')));
      const sdr = sa.lookup(N('DR')); if (!(sdr instanceof PDFDict)) continue;
      sdr.entries().forEach(([k, v]) => {
        const sub = d.context.lookup(v), mine = dr.lookup(k);
        if (sub instanceof PDFDict && (!mine || mine instanceof PDFDict)) {
          const tgt = mine || ctx.obj({}); if (!mine) dr.set(k, tgt);
          sub.entries().forEach(([k2, v2]) => { if (!tgt.get(k2)) tgt.set(k2, cp.copy(v2)); });
        } else if (!mine) dr.set(k, cp.copy(v));
      });
    }
    if (dr.keys().length) af.set(N('DR'), dr);
    if (da) af.set(N('DA'), da);
    if (need) af.set(N('NeedAppearances'), PDFBool.True);
    out.catalog.set(N('AcroForm'), ctx.register(af));
  }

  window.rasmGrid = G; // for tests
})();
