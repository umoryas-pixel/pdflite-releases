// Excel inline strings preserve literal notes, including strings beginning with "=".
function reviewWorkbook(rows) {
  const sheetNS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const packageNS = 'http://schemas.openxmlformats.org/package/2006';
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
  const xmlText = value => String(value).replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const cells = rows.map((row, i) => '<row r="'+(i+1)+'">'+row.map(value =>
    typeof value === 'number' ? '<c><v>'+value+'</v></c>' :
      '<c t="inlineStr"><is><t xml:space="preserve">'+xmlText(value)+'</t></is></c>').join('')+'</row>').join('');
  const rel = (target, kind) => '<Relationships xmlns="'+packageNS+'/relationships"><Relationship Id="r1" Type="'+office+'/'+kind+'" Target="'+target+'"/></Relationships>';
  const parts = {
    '[Content_Types].xml': '<Types xmlns="'+packageNS+'/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="'+type+'sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="'+type+'worksheet+xml"/></Types>',
    '_rels/.rels': rel('xl/workbook.xml','officeDocument'),
    'xl/workbook.xml': '<workbook xmlns="'+sheetNS+'" xmlns:r="'+office+'"><sheets><sheet name="Markups" sheetId="1" r:id="r1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': rel('worksheets/sheet1.xml','worksheet'),
    'xl/worksheets/sheet1.xml': '<worksheet xmlns="'+sheetNS+'"><sheetData>'+cells+'</sheetData></worksheet>'
  };
  return makeZip(Object.entries(parts).map(([name,xml])=>({name,data:new TextEncoder().encode(xml)})));
}

(() => {
  // Windows app only: on phones and the web app the button is removed.
  if (!WINDOWS) { $('#openCompare')?.remove(); $('#compareDialog')?.remove(); return; }
  const dialog = $('#compareDialog'), sheets = $('#reviewSheets'), status = $('#reviewStatus');
  const sides = ['original','revised'].map(name => ({
    file: $('#'+name+'File'), page: $('#'+name+'Page'), doc: null, version: 0
  }));
  let revision = 0;
  const renders = new Set();
  function cancelDraw() {
    ++revision;
    for (const task of renders) task.cancel();
    renders.clear();
  }
  async function draw() {
    cancelDraw();
    const current = revision;
    sheets.replaceChildren();
    if (sides.some(side => !side.doc)) return;
    try {
      const pages = await Promise.all(sides.map(side => {
        if (!side.page.checkValidity() || !side.page.value) throw Error(LANG==='ar'?'تحقق من رقم الصفحة':'Check the page number');
        return side.doc.getPage(side.page.valueAsNumber);
      }));
      if (current !== revision) return;
      const sizes = pages.map(page => page.getViewport({scale:1}));
      const extent = Math.max(...sizes.flatMap(size => [size.width,size.height]));
      const scale = Math.min(2,1600/extent);
      const width = Math.ceil(Math.max(...sizes.map(size=>size.width))*scale);
      const height = Math.ceil(Math.max(...sizes.map(size=>size.height))*scale);
      const canvases = await Promise.all(pages.map(async page => {
        const canvas = document.createElement('canvas');
        canvas.width=width; canvas.height=height;
        const task = page.render({canvasContext:canvas.getContext('2d'),viewport:page.getViewport({scale})});
        renders.add(task);
        try { await task.promise; }
        finally { renders.delete(task); }
        return canvas;
      }));
      if (current === revision) {sheets.replaceChildren(...canvases);status.textContent='';}
    } catch(error) {if(current===revision)status.textContent=String(error.message||error);}
  }
  function mode() {
    const overlay = $('#compareMode').value === 'overlay';
    sheets.classList.toggle('overlay',overlay);
    $('#opacityLabel').hidden=!overlay;
    sheets.style.setProperty('--opacity',$('#reviewOpacity').valueAsNumber/100);
  }
  for (const side of sides) {
    side.page.onchange=draw;
    side.file.onchange=async () => {
      cancelDraw();
      const version = ++side.version;
      sheets.replaceChildren();
      side.doc?.destroy(); side.doc=null;
      side.page.value=1;side.page.disabled=true;
      const file=side.file.files[0];
      if (!file) return;
      try {
        const doc=await pj().getDocument({data:new Uint8Array(await file.arrayBuffer())}).promise;
        if (version!==side.version) {await doc.destroy();return;}
        side.doc=doc;side.page.max=doc.numPages;side.page.disabled=false;
        await draw();
      } catch(error) {if(version===side.version)status.textContent=String(error.message||error);}
    };
  }
  $('#openCompare').onclick=()=>{if(licLocked)return;status.textContent='Choose two PDF files';dialog.showModal();};
  $('#closeCompare').onclick=()=>dialog.close();
  $('#compareMode').onchange=mode;$('#reviewOpacity').oninput=mode;
  dialog.onclose=()=>{
    cancelDraw();sheets.replaceChildren();
    for(const side of sides){++side.version;side.doc?.destroy();side.doc=null;side.file.value='';side.page.value=1;side.page.disabled=true;}
  };
  sides.forEach(side=>side.page.disabled=true);mode();
})();
