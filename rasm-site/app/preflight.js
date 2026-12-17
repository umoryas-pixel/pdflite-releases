/* Local checks and deliberate copy exports. These signals support a human
   review. They never assert that a file is confidential, safe or authentic. */
'use strict';
if (window.RasmDesk) (D=>{
  const {dialog,el,tr,button,guard,protect,canExport}=D;
  const N=PDFName.of;
  function inspectPdf(pdf) {
    const {PDFDict,PDFStream}=PDFLib;
    let attachments=0,comments=0,widgets=0,meta=!!pdf.context.trailerInfo.Info,script=false;
    const fonts=new Set();
    for(const [,o] of pdf.context.enumerateIndirectObjects()){
      const a=o instanceof PDFStream?o.dict:o;
      if(!(a instanceof PDFDict))continue;
      const type=String(a.get(N('Type'))),sub=String(a.get(N('Subtype')));
      if(type==='/Metadata'||a.has(N('Metadata')))meta=true;
      if(type==='/EmbeddedFile')attachments++;
      if(a.has(N('JS'))||a.has(N('OpenAction'))||a.has(N('AA')))script=true;
      if(type==='/Font'&&sub!=='/Type0'&&sub!=='/Type3'){
        const fd=a.lookup(N('FontDescriptor'));
        if(!(fd instanceof PDFDict)||!['FontFile','FontFile2','FontFile3'].some(k=>fd.has(N(k))))fonts.add(String(a.get(N('BaseFont'))||sub).slice(1));
      }
    }
    for(const pg of pdf.getPages()){
      const a=pg.node.Annots();
      for(let i=0;a&&i<a.size();i++){
        const item=a.lookup(i);
        if(!(item instanceof PDFDict))continue;
        const kind=String(item.get(N('Subtype')));
        if(kind==='/Widget')widgets++;else if(!['/Link','/Popup'].includes(kind))comments++;
      }
    }
    return {attachments,comments,widgets,meta,script,fonts:[...fonts],signed:D.signed(pdf)};
  }
  function preflight() {
    const check=guard(),name=V.src.name;
    const {body,foot,action,close,d,msg}=dialog('rdCheck',tr('Prepare to share','تجهيز للمشاركة'),
      tr('A local review. Check findings manually. No files are sent.','مراجعة محلية. تحقّق من النتائج يدوياً. لا يرسل رسم أي ملفات.'));
    const report=el('div','rdReport'),choices=el('div','rdChoices');body.append(report,choices);
    const row=(key,k,value,flag=false)=>{
      const line=el('div',flag?'flag':'');line.dataset.issue=key;
      line.append(el('b','',k),el('span','',value));report.append(line);return line;
    };
    const active=()=>{check();if(!d.open)throw Error('Closed');};
    const go=(id,title,fn)=>choices.append(button(id,title,()=>{active();close();fn();}));
    const pending=V.ann.some(a=>a.type==='redact');
    row('file',name,tr('Pages ','الصفحات ')+V.doc.numPages+(V.dirty?tr(' · Unsaved changes',' · تغييرات غير محفوظة'):''),V.dirty);
    row('marks',tr('Rasm annotations','تعليقات رسم'),V.ann.length+(pending?tr(' · Redactions still pending',' · التنقيح لم يُطبّق') : ''),V.ann.length>0);
    if(!V.locked&&!licLocked){
      go('redact',pending?tr('Apply redactions','تطبيق التنقيح'):tr('Redact','تنقيح'),()=>pending?applyRedactions():setTool('redact'));
      if(!pending)go('compress',tr('Compress','ضغط'),()=>showTools('compress'));
    }
    const details=async()=>{
      const bytes=await workBytes();active();
      row('size',tr('Working PDF before new marks','حجم ملف العمل قبل إضافة التعليقات الجديدة'),kb(bytes.length));
      const pdf=await PDFDocument.load(bytes,{updateMetadata:false});active();
      const f=inspectPdf(pdf);
      row('metadata',tr('Properties or metadata','خصائص أو بيانات وصفية'),f.meta?tr('Present','موجودة'):tr('Not detected','لم تُكتشف'),f.meta);
      row('hidden',tr('Embedded files / automatic actions','ملفات مضمّنة / إجراءات تلقائية'),f.attachments+' / '+(f.script?tr('Detected','موجودة'):tr('Not detected','لم تُكتشف')),f.script||!!f.attachments);
      row('annotations',tr('PDF annotations / form widgets','تعليقات PDF / عناصر النموذج'),f.comments+' / '+f.widgets,!!(f.comments+f.widgets));
      row('fonts',tr('Fonts to check for embedding','خطوط يلزم مراجعة تضمينها'),f.fonts.join(' · ')||tr('No flags','لم يظهر تنبيه'),!!f.fonts.length);
      const signed=!!(f.signed||V.sig||V.locked);
      row('signed',tr('Signature indicators','مؤشرات التوقيع'),signed?tr('Check signature details in the signed document. Exporting a new PDF cannot preserve validation.','راجع تفاصيل التوقيع في المستند الموقّع. إنشاء نسخة معدلة لا يحافظ على صلاحية التوقيع.'):tr('No signature indicators detected','لم تُكتشف مؤشرات توقيع'),signed);
      if(!signed&&!licLocked&&!pending&&V.sec?.modify!==false){
        const flat=el('input'),clean=el('input');
        const option=(box,text)=>{const l=el('label','rdRow',text);box.type='checkbox';l.append(box);body.append(l);};
        option(flat,tr('Fix Rasm marks and form fields into the pages','تثبيت تعليقات رسم وحقول النموذج داخل الصفحات'));
        option(clean,tr('Clean properties, actions, attachments and author names','تنظيف الخصائص والإجراءات والمرفقات وأسماء المؤلفين'));
        body.append(el('p','rdNote',tr('External comments and visible text may remain. Open and check the exported copy.','قد تبقى التعليقات الخارجية والنصوص الظاهرة. افتح النسخة المصدرة وراجعها.')));
        foot.append(action('export',tr('Save a copy','حفظ نسخة'),async()=>{
          active();D.writable();protect();canExport();
          if(!flat.checked&&!clean.checked)throw Error(tr('Choose an option first.','اختر إجراء أولاً.'));
          let out=flat.checked?await flatBytes():await bakedBytes();active();
          if(clean.checked)out=(await rasmClean(out,{meta:true,att:true,auth:true,js:true})).out;
          active();await save(out,name.replace(/\.pdf$/i,'')+'-review.pdf');msg.textContent=tr('Copy saved. Verify it before sharing.','حُفظت النسخة. راجعها قبل المشاركة.');useOne();
        },'pri'));
      }
    };
    const status=row('visual',tr('Possible blank or repeated pages','صفحات يُحتمل أن تكون فارغة أو مكررة'),tr('Not checked','لم تُفحص بعد'));
    const scan=action('check',tr('Check pages','فحص الصفحات'),async()=>{
      active();protect();
      const seen=new Map(),blank=[],repeated=[];
      const summary=(a,b)=>{const items=[...a,...b];status.querySelector('span').textContent=items.join(' · ')||tr('No matches in the previews','لم تظهر حالات في المعاينات');status.classList.toggle('flag',!!items.length);};
      let pdf;
      try{
        if(!V.native)pdf=V.doc;
        for(let n=1;n<=V.doc.numPages;n++){
          active();msg.textContent=n+' / '+V.doc.numPages;
          const c=el('canvas'),w=pageW(n),h=pageH(n),k=220/Math.max(w,h);
          c.width=Math.max(1,Math.round(w*k));c.height=Math.max(1,Math.round(h*k));
          const x=c.getContext('2d',{willReadFrequently:true});x.fillStyle='white';x.fillRect(0,0,c.width,c.height);
          if(pdf){
            const pg=await pdf.getPage(n);active();
            const base=pg.getViewport({scale:1}),viewport=pg.getViewport({scale:220/Math.max(base.width,base.height)});
            c.width=Math.max(1,Math.round(viewport.width));c.height=Math.max(1,Math.round(viewport.height));
            await pg.render({canvasContext:x,viewport}).promise;
          }else{
            const bm=await rawBitmap(await inv('pdf_render',{page:n-1,width:Math.max(64,c.width),prio:0,raw:true}));
            try{x.drawImage(bm,0,0,c.width,c.height);}finally{bm.close();}
          }
          active();
          if(V.ann.some(a=>a.p===n)||V.form){continue;}
          const px=x.getImageData(0,0,c.width,c.height).data;
          let ink=0;for(let i=0;i<px.length;i+=4)if(Math.min(px[i],px[i+1],px[i+2])<238)ink++;
          if(ink<=1)blank.push(tr('Blank ','فارغة ')+n);
          else{
            const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',px))).join('.');
            const key=c.width+'x'+c.height+'-'+digest;
            if(seen.has(key))repeated.push(n+' ≈ '+seen.get(key));else seen.set(key,n);
          }
          if(n%10===0)await new Promise(r=>setTimeout(r,0));
        }
        active();summary(blank,repeated);msg.textContent=tr('Based on small previews. Pages with Rasm marks and documents with forms are excluded.','الفحص بمعاينات صغيرة ويستثني الصفحات التي عليها تعليقات رسم والمستندات ذات النماذج.');
      }finally{if(!d.open)msg.textContent='';}
    });
    if(!pending&&V.sec?.copy!==false&&!V.form)foot.append(scan);
    else status.querySelector('span').textContent=tr('Unavailable for this document state','غير متاح في حالة الملف الحالية');
    details().catch(()=>{if(d.open)msg.textContent=tr('Could not complete the checks. Do not assume the document is clear.','تعذّر إكمال الفحص. راجع المستند يدوياً.');});
  }
  function cleanScan(){
    const check=guard(),n=V.cur;
    protect(n);canExport();D.writable();
    if(V.form)throw Error(tr('Form document. Use a scan without interactive fields.','اختر مسحاً بلا حقول تفاعلية.'));
    const {body,d,foot,msg,action}=dialog('rdScan',tr('Straighten a scanned page','تعديل ميل صفحة ممسوحة'),
      tr('Exports this page as an image PDF. Text, links and layers become pixels. The open document is unchanged.','تُصدّر الصفحة الحالية كصورة داخل PDF. تصبح النصوص والروابط والطبقات جزءاً من الصورة. يبقى الأصل كما هو.'));
    const mode=el('select'),angle=el('input'),row=el('label','rdRow',tr('Tilt correction (°)','تصحيح الميل (°)')),preview=el('div','rdPreview'),canvas=el('canvas');
    for(const [k,a,b] of [['color','Original','الأصل'],['enh','Remove shadows','إزالة الظلال'],['gray','Grey','رمادي'],['bw','Black and white','أبيض وأسود']])mode.add(new Option(tr(a,b),k));
    mode.setAttribute('aria-label',tr('Filter','الفلتر'));angle.type='number';angle.min=-12;angle.max=12;angle.step=.1;angle.value=0;angle.dir='ltr';
    row.append(angle,mode);preview.append(canvas);body.append(row,preview);
    const [w,h]=D.sheetSize(n);
    let source,filtered;
    function draw(){
      if(!source)return;
      const a=Math.max(-12,Math.min(12,+angle.value||0))*Math.PI/180,co=Math.abs(Math.cos(a)),si=Math.abs(Math.sin(a));
      const s=Math.min(canvas.width/(co*canvas.width+si*canvas.height),canvas.height/(si*canvas.width+co*canvas.height));
      const x=canvas.getContext('2d');x.save();x.fillStyle='#fff';x.fillRect(0,0,canvas.width,canvas.height);
      x.translate(canvas.width/2,canvas.height/2);x.rotate(a);x.scale(s,s);x.drawImage(filtered,-canvas.width/2,-canvas.height/2);x.restore();
    }
    function update(){if(source){filtered=window.__scan.applyLook(source,mode.value);draw();}}
    angle.oninput=draw;mode.onchange=update;
    const out=action('save',tr('Export page','تصدير الصفحة'),async()=>{
      check();D.writable();protect(n);canExport();
      if(!angle.checkValidity())throw Error(tr('Use an angle from −12 to 12','اختر زاوية من −12 إلى 12'));
      const pdf=await PDFDocument.create(),pg=pdf.addPage([w,h]);
      const jpg=await pdf.embedJpg(canvas.toDataURL('image/jpeg',.96));pg.drawImage(jpg,{x:0,y:0,width:w,height:h});
      const data=await pdf.save();check();if(d.open)await save(data,V.src.name.replace(/\.pdf$/i,'')+'-p'+n+'-scan.pdf');
    },'pri');
    out.disabled=true;foot.append(out);
    D.render(n,[0,0,w,h],check).then(c=>{if(!d.open)return;source=c;canvas.width=c.width;canvas.height=c.height;update();out.disabled=false;}).catch(e=>{msg.textContent=e.message;});
  }
  D.add('share','Prepare to share','تجهيز للمشاركة',preflight,true,7);
  D.add('straight','Straighten a scanned page','تعديل ميل صفحة ممسوحة',cleanScan);
  D.menus.push((item,n,a)=>{if(!a)item('share','Prepare to share','تجهيز للمشاركة',()=>D.act('share'));});
})(window.RasmDesk);
