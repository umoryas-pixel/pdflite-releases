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
